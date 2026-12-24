import cron from 'node-cron'
import mongoose from 'mongoose'
import Project from '#models/Project.js'
import Service from '#models/Service.js'
import {
  sendCompanyExpiringSummaryEmail,
  sendCustomerExpiringSummaryEmail,
  sendProjectPausedEmail,
} from '#services/emailService.js'
import { createChurnEvent } from '#utils/financials.js'
import { toIdString } from '#utils/ids.js'
import { pickRenewalPricing } from '#utils/renewalPricing.js'
import { recordLedgerEvents } from '#utils/ledger.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { APP_TIMEZONE, VN_OFFSET_MS } from '#utils/time.js'
import logger from '#utils/logger.js'
import { runWithJobLock } from '#utils/jobLock.js'

const MS_PER_DAY = 1000 * 60 * 60 * 24

// Các mốc nhắc (số ngày còn lại). Sắp tăng dần để tìm mốc gần nhất đã chạm tới.
const REMINDER_MILESTONES = [30, 15, 7, 3, 1]
const MILESTONES_ASC = [...REMINDER_MILESTONES].sort((a, b) => a - b)

// Cộng tháng theo LỊCH VIỆT NAM, không phụ thuộc múi giờ của server (Render chạy UTC), nên
// không lệch một ngày ở cuối tháng. Không tràn sang tháng sau: 31/01 + 1 tháng = 28/02 (hoặc 29/02).
const addMonths = (date, months) => {
  // Dời +7 giờ để getUTC* đọc ra ngày giờ Việt Nam (xem utils/time.js), tính xong dời ngược lại
  const shifted = new Date(new Date(date).getTime() + VN_OFFSET_MS)
  const day = shifted.getUTCDate()
  shifted.setUTCDate(1)
  shifted.setUTCMonth(shifted.getUTCMonth() + months)
  const lastDayOfMonth = new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 0)
  ).getUTCDate()
  shifted.setUTCDate(Math.min(day, lastDayOfMonth))
  return new Date(shifted.getTime() - VN_OFFSET_MS)
}

const calculateEndDate = (startDate, duration, durationUnit) => {
  const months = Number(duration) * (durationUnit === 'YEAR' ? 12 : 1)
  return addMonths(startDate, months)
}

// Mốc đang "đến hạn" = mốc nhỏ nhất mà số ngày còn lại đã chạm tới.
// VD còn 12 ngày -> mốc 15; còn 5 ngày -> mốc 7; còn 40 ngày -> null (chưa tới mốc nào).
// Chỉ gửi đúng mốc hiện tại, không gửi bù các mốc đã qua (tránh dồn nhiều mail một lúc).
const getDueMilestone = (daysRemaining) => MILESTONES_ASC.find((m) => daysRemaining <= m) ?? null

const hasSentMilestone = (item, milestone) =>
  (item.reminders || []).some((r) => r.milestone === milestone) ||
  // dữ liệu cũ: đã nhắc 30 ngày trước khi có mảng reminders
  (milestone === 30 && !!item.reminder30SentAt)

const hasAnyReminderSent = (item) => (item.reminders || []).length > 0 || !!item.reminder30SentAt

const processExpirationReminders = async () => {
  const now = new Date()
  const stats = {
    sent: 0, // số mail nhắc hạn gửi thành công (mỗi khách hàng 1 mail tổng hợp)
    sentItems: 0, // số gói được nhắc mốc mới trong các mail đó
    projectFailed: 0, // dự án xử lý lỗi, sẽ thử lại lần sau
    failed: 0, // số mail nhắc hạn gửi lỗi (sẽ thử lại ở lần quét sau)
    alreadySent: 0, // gói đã nhắc mốc hiện tại rồi
    notYet: 0, // gói còn hơn 30 ngày, chưa tới mốc nào
    noEmail: 0, // gói cần nhắc nhưng khách hàng không có email
    expired: 0, // gói vừa được chuyển sang hết hạn
    cancelled: 0, // gói đã báo hủy, đến hạn nên chuyển sang CANCELLED
    scheduledCancel: 0, // gói đã báo hủy, còn chạy đến hạn nên không nhắc
    paused: 0, // dự án vừa bị tạm dừng
    pausedMailed: 0, // mail báo tạm dừng gửi thành công
    pausedNoEmail: 0, // dự án tạm dừng nhưng khách chưa có email
    pausedMailFailed: 0, // mail báo tạm dừng gửi lỗi
    skippedMailDown: 0, // gói cần nhắc bị bỏ qua vì dịch vụ mail đang lỗi liên tục (thử lại ở lần quét sau)
    pausedMailSkipped: 0, // mail báo tạm dừng bị bỏ qua vì lý do trên
    resumed: 0, // dự án được bật lại ACTIVE
    autoCancelled: 0, // dự án tự chuyển CANCELLED
    companySummaryItems: 0, // số gói trong bảng tổng hợp gửi công ty
    companySummarySent: 0, // 1 nếu gửi mail tổng hợp công ty thành công
    companySummaryFailed: 0, // 1 nếu gửi mail tổng hợp công ty lỗi
    companySummarySkipped: 0, // 1 nếu bỏ qua vì chưa có COMPANY_ALERT_EMAIL hoặc mail đang down
  }

  // Ngắt mạch: gửi lỗi liên tục (SMTP bị chặn, sai mật khẩu...) thì ngừng gửi mail trong lượt quét này,
  // vẫn tiếp tục xử lý hết hạn / đổi trạng thái. Mốc nhắc chưa gửi sẽ được thử lại ở lần quét sau.
  const MAIL_FAILURE_LIMIT = 3
  let consecutiveMailFailures = 0
  const mailIsDown = () => consecutiveMailFailures >= MAIL_FAILURE_LIMIT
  const recordMailResult = (ok) => {
    consecutiveMailFailures = ok ? 0 : consecutiveMailFailures + 1
    if (consecutiveMailFailures === MAIL_FAILURE_LIMIT) {
      logger.error(
        `[Nhắc hạn] Gửi mail lỗi ${MAIL_FAILURE_LIMIT} lần liên tiếp, bỏ qua mail còn lại trong lượt quét này`
      )
    }
  }

  const expiringForCompany = []

  // customerId -> { customer, entries }: mọi gói sắp hết hạn / quá hạn của một khách, qua mọi dự án.
  // Cùng object entry được dùng cho cả mail khách và mail công ty.
  const customerBuckets = new Map()
  // Email nhắc hạn báo số tiền gia hạn theo giá hiện hành trong danh mục (đúng với số tiền sẽ tính khi gia hạn)
  const packagesByService = new Map(
    (await Service.find().select('packages').lean()).map((svc) => [
      String(svc._id),
      svc.packages || [],
    ])
  )
  const collectEntry = (entry) => {
    entry.renewalPricing = pickRenewalPricing(
      entry.item,
      packagesByService.get(toIdString(entry.item.serviceId))
    )
    expiringForCompany.push(entry)
    const customer = entry.project.customerId
    if (!customer) return
    const key = String(customer._id)
    if (!customerBuckets.has(key)) customerBuckets.set(key, { customer, entries: [] })
    customerBuckets.get(key).entries.push(entry)
  }

  const projects = await Project.find({
    archivedAt: null,
    // Mọi trạng thái dự án, kể cả DRAFT và PAUSED thủ công: gói của khách vẫn hết hạn thật.
    // CANCELLED được xử lý như đã báo hủy. EXPIRED có mặt để bắt dữ liệu cũ.
    'serviceItems.status': { $in: ['ACTIVE', 'EXPIRING_SOON', 'EXPIRED'] },
  })
    .populate('customerId')
    .populate('serviceItems.serviceId')

  const processProject = async (project) => {
    const pending = []
    const customerEmail = project.customerId?.email
    let changed = false
    const ledgerEvents = []

    for (const item of project.serviceItems) {
      if (!['ACTIVE', 'EXPIRING_SOON', 'EXPIRED'].includes(item.status)) continue

      const endDate = item.endDate
        ? new Date(item.endDate)
        : calculateEndDate(item.startDate, item.duration, item.durationUnit)
      const daysRemaining = Math.ceil((endDate.getTime() - now.getTime()) / MS_PER_DAY)
      const cancelling = item.cancelAtEnd || project.status === 'CANCELLED'

      // Gói đã EXPIRED từ trước: vẫn gom vào bảng tổng hợp nếu chưa hủy
      if (item.status === 'EXPIRED') {
        if (!cancelling) {
          pending.push({
            project,
            item,
            daysRemaining,
            dueMilestone: null,
            alreadyNotified: hasAnyReminderSent(item),
          })
        }
        continue
      }

      // Đã quá hạn lần đầu
      if (daysRemaining <= 0) {
        if (cancelling) {
          item.status = 'CANCELLED'
          ledgerEvents.push(createChurnEvent(item, project.customerId, endDate))
          stats.cancelled++
          project.history.push({
            summary: `Gói ${item.packageName} đã hết hạn và được hủy`,
            changes: [
              {
                detail: `Đến hạn ngày ${endDate.toLocaleDateString('vi-VN', { timeZone: APP_TIMEZONE })}, gói chuyển sang trạng thái đã hủy theo yêu cầu`,
                reason: item.cancelReason || '',
              },
            ],
          })
        } else {
          item.status = 'EXPIRED'
          ledgerEvents.push(createChurnEvent(item, project.customerId, endDate))
          stats.expired++
          pending.push({
            project,
            item,
            daysRemaining,
            dueMilestone: null,
            alreadyNotified: hasAnyReminderSent(item),
          })
        }
        changed = true
        continue
      }

      // Gói đã báo hủy thì chạy đến hạn, không nhắc gia hạn nữa
      if (cancelling) {
        stats.scheduledCancel++
        continue
      }

      const dueMilestone = getDueMilestone(daysRemaining)
      const shouldIncludeInSummary = item.status === 'EXPIRING_SOON' || dueMilestone !== null

      if (!shouldIncludeInSummary) {
        stats.notYet++
        continue
      }

      if (item.status === 'ACTIVE') {
        item.status = 'EXPIRING_SOON'
        changed = true
      }

      const alreadyNotified =
        dueMilestone !== null ? hasSentMilestone(item, dueMilestone) : hasAnyReminderSent(item)
      if (dueMilestone !== null && alreadyNotified) stats.alreadySent++

      // Việc gửi mail và ghi mốc nhắc được dời xuống bước gửi theo khách hàng bên dưới
      pending.push({ project, item, daysRemaining, dueMilestone, alreadyNotified })
    }

    const transition = applyAutoStatus(project, now)
    if (transition) changed = true

    if (changed) {
      if (ledgerEvents.length > 0) {
        // Trạng thái gói (EXPIRED/CANCELLED) và sự kiện CHURN phải cùng thành công hoặc cùng thất bại
        await mongoose.connection.transaction(async (session) => {
          await project.save({ session })
          await recordLedgerEvents(
            ledgerEvents,
            {
              projectId: project._id,
              projectName: project.projectName,
              leadId: project.leadId,
              customerName: project.customerId?.fullName, // customerId đã populate ở truy vấn trên
            },
            session
          )
        })
      } else {
        await project.save()
      }
    }

    pending.forEach(collectEntry)

    if (transition?.to === 'PAUSED') {
      stats.paused++
      const expiredItems = project.serviceItems.filter((i) => i.status === 'EXPIRED')
      if (!customerEmail) {
        stats.pausedNoEmail++
      } else if (mailIsDown()) {
        stats.pausedMailSkipped++
      } else {
        try {
          await sendProjectPausedEmail({ customer: project.customerId, project, expiredItems })
          recordMailResult(true)
          stats.pausedMailed++
        } catch (error) {
          recordMailResult(false)
          stats.pausedMailFailed++
          console.error(`[Tạm dừng] Lỗi gửi mail (${project.projectName}):`, error.message)
        }
      }
    } else if (transition?.to === 'ACTIVE') {
      stats.resumed++
    } else if (transition?.to === 'CANCELLED') {
      stats.autoCancelled++
    }
  }

  for (const project of projects) {
    try {
      await processProject(project)
    } catch (error) {
      stats.projectFailed++
      logger.error(`[Nhắc hạn] Lỗi xử lý dự án ${project.projectName}:`, error.message)
    }
  }

  // Mỗi khách hàng 1 mail tổng hợp (mọi dự án, mọi gói sắp hết hạn / quá hạn).
  // Chỉ gửi khi có ít nhất một gói vừa chạm mốc nhắc mới chưa được nhắc.
  for (const { customer, entries } of customerBuckets.values()) {
    const triggers = entries.filter((e) => e.dueMilestone !== null && !e.alreadyNotified)
    if (triggers.length === 0) continue

    if (!customer.email) {
      stats.noEmail += triggers.length
      continue
    }
    if (mailIsDown()) {
      stats.skippedMailDown += triggers.length
      continue
    }

    entries.sort((a, b) => a.daysRemaining - b.daysRemaining)

    try {
      await sendCustomerExpiringSummaryEmail({ customer, entries })
      recordMailResult(true)
    } catch (error) {
      recordMailResult(false)
      stats.failed++
      console.error(
        `[Nhắc hạn] Lỗi gửi mail tổng hợp (${customer.fullName}, ${entries.length} gói):`,
        error.message
      )
      continue // không ghi mốc nhắc -> lần quét sau thử lại
    }

    stats.sent++
    stats.sentItems += triggers.length

    // Gửi xong mới ghi mốc nhắc, mỗi dự án save một lần
    const touchedProjects = new Set()
    for (const entry of triggers) {
      entry.item.reminders.push({
        milestone: entry.dueMilestone,
        sentAt: now,
        sentTo: customer.email,
      })
      if (entry.dueMilestone === 30) entry.item.reminder30SentAt = now
      entry.alreadyNotified = true // để mail công ty bên dưới hiện "Đã nhắc"
      touchedProjects.add(entry.project)
    }
    for (const project of touchedProjects) {
      try {
        await project.save()
      } catch (error) {
        console.error(
          `[Nhắc hạn] Mail đã gửi nhưng lưu mốc nhắc lỗi (${project.projectName}):`,
          error.message
        )
      }
    }
  }

  stats.companySummaryItems = expiringForCompany.length
  const companyEmail = process.env.COMPANY_ALERT_EMAIL?.trim()
  if (expiringForCompany.length > 0 && companyEmail) {
    if (mailIsDown()) {
      stats.companySummarySkipped = 1
    } else {
      expiringForCompany.sort((a, b) => a.daysRemaining - b.daysRemaining)
      try {
        await sendCompanyExpiringSummaryEmail({ to: companyEmail, items: expiringForCompany })
        recordMailResult(true)
        stats.companySummarySent = 1
      } catch (error) {
        recordMailResult(false)
        stats.companySummaryFailed = 1
        console.error('[Tổng hợp công ty] Lỗi gửi mail:', error.message)
      }
    }
  } else if (expiringForCompany.length > 0 && !companyEmail) {
    stats.companySummarySkipped = 1
  }

  return stats
}

// Khóa để cron và nút chạy tay không gửi mail trùng
const runExpirationReminders = () =>
  runWithJobLock('expiration-reminders', 30 * 60 * 1000, processExpirationReminders)

const startExpirationReminderJob = () => {
  cron.schedule(
    '0 8 * * *',
    async () => {
      try {
        const run = await runExpirationReminders()
        logger.info('[Cron] Quét nhắc hạn xong:', run.locked ? 'bỏ qua, đang chạy' : run.result)
      } catch (error) {
        console.error('[Cron] Lỗi quét nhắc hạn:', error.message)
      }
    },
    { timezone: APP_TIMEZONE }
  )
}

export {
  startExpirationReminderJob,
  processExpirationReminders,
  runExpirationReminders,
  calculateEndDate,
  REMINDER_MILESTONES,
}
