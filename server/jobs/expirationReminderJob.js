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
import { voidUncollectedInvoices } from '#services/invoiceVoidService.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { APP_TIMEZONE, VN_OFFSET_MS } from '#utils/time.js'
import logger from '#utils/logger.js'
import { runWithJobLock } from '#utils/jobLock.js'

const MS_PER_DAY = 1000 * 60 * 60 * 24

const toVnCalendarDayMs = (date) => {
  const shifted = new Date(new Date(date).getTime() + VN_OFFSET_MS)
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate())
}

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

  // Ngắt mạch tách riêng theo loại email (tạm dừng vs nhắc hạn khách) để lỗi vĩnh viễn ở vài địa chỉ
  // không chặn email của nhóm khác hoặc email tổng hợp công ty.
  const MAIL_FAILURE_LIMIT = 3
  const createMailBreaker = (label) => {
    let failures = 0
    return {
      isDown: () => failures >= MAIL_FAILURE_LIMIT,
      record: (ok) => {
        failures = ok ? 0 : failures + 1
        if (failures === MAIL_FAILURE_LIMIT) {
          logger.error(
            `[Nhắc hạn] Gửi mail (${label}) lỗi ${MAIL_FAILURE_LIMIT} lần liên tiếp, bỏ qua nhóm này trong lượt quét này`
          )
        }
      },
    }
  }
  const pauseMailBreaker = createMailBreaker('tạm dừng')
  const customerMailBreaker = createMailBreaker('nhắc khách')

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
      const daysRemaining = Math.round(
        (toVnCalendarDayMs(endDate) - toVnCalendarDayMs(now)) / MS_PER_DAY
      )
      const cancelling = item.cancelAtEnd || project.status === 'CANCELLED'

      // Gói đã EXPIRED từ trước: nếu đã báo hủy muộn thì chuyển CANCELLED (không ghi CHURN lần 2); ngược lại vẫn gom vào bảng tổng hợp
      if (item.status === 'EXPIRED') {
        if (cancelling) {
          item.status = 'CANCELLED'
          stats.cancelled++
          project.history.push({
            summary: `Gói ${item.packageName} đã hết hạn và được hủy`,
            changes: [
              {
                detail: `Gói đã quá hạn ngày ${endDate.toLocaleDateString('vi-VN', { timeZone: APP_TIMEZONE })} và được chuyển sang trạng thái đã hủy theo yêu cầu`,
                reason: item.cancelReason || '',
              },
            ],
          })
          changed = true
        } else {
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
          // Mốc 0: gửi 1 lần thông báo gói vừa hết hạn (kể cả dự án COMPLETED / PAUSED thủ công không chuyển sang PAUSED mới)
          pending.push({
            project,
            item,
            daysRemaining,
            dueMilestone: 0,
            alreadyNotified: hasSentMilestone(item, 0),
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
      if (ledgerEvents.length > 0 || transition?.to === 'CANCELLED') {
        // Trạng thái gói (EXPIRED/CANCELLED), sự kiện CHURN và hủy hóa đơn chưa thu khi tự hủy dự án phải nguyên tử
        await mongoose.connection.transaction(async (session) => {
          await project.save({ session })
          if (ledgerEvents.length > 0) {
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
          }
          if (transition?.to === 'CANCELLED') {
            await voidUncollectedInvoices({
              project,
              customerName: project.customerId?.fullName,
              now,
              session,
            })
          }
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
      } else if (pauseMailBreaker.isDown()) {
        stats.pausedMailSkipped++
      } else {
        try {
          await sendProjectPausedEmail({ customer: project.customerId, project, expiredItems })
          pauseMailBreaker.record(true)
          stats.pausedMailed++
        } catch (error) {
          pauseMailBreaker.record(false)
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
    if (customerMailBreaker.isDown()) {
      stats.skippedMailDown += triggers.length
      continue
    }

    entries.sort((a, b) => a.daysRemaining - b.daysRemaining)

    try {
      await sendCustomerExpiringSummaryEmail({ customer, entries })
      customerMailBreaker.record(true)
    } catch (error) {
      customerMailBreaker.record(false)
      stats.failed++
      console.error(
        `[Nhắc hạn] Lỗi gửi mail tổng hợp (${customer.fullName}, ${entries.length} gói):`,
        error.message
      )
      continue // không ghi mốc nhắc -> lần quét sau thử lại
    }

    stats.sent++
    stats.sentItems += triggers.length

    // Gửi xong mới ghi mốc nhắc, mỗi dự án save một lần.
    // Nếu dự án bị sửa/gia hạn song song (VersionError), cập nhật nguyên tử bằng $push để không gửi trùng lần sau.
    const triggersByProject = new Map()
    for (const entry of triggers) {
      const key = String(entry.project._id)
      if (!triggersByProject.has(key)) {
        triggersByProject.set(key, { project: entry.project, entries: [] })
      }
      triggersByProject.get(key).entries.push(entry)
    }

    for (const { project, entries: projectEntries } of triggersByProject.values()) {
      for (const entry of projectEntries) {
        entry.item.reminders.push({
          milestone: entry.dueMilestone,
          sentAt: now,
          sentTo: customer.email,
        })
        if (entry.dueMilestone === 30) entry.item.reminder30SentAt = now
      }
      let saved = false
      try {
        await project.save()
        saved = true
      } catch (error) {
        if (error?.name === 'VersionError') {
          try {
            const ops = projectEntries.map((entry) => ({
              updateOne: {
                filter: { _id: project._id, 'serviceItems._id': entry.item._id },
                update: {
                  $push: {
                    'serviceItems.$.reminders': {
                      milestone: entry.dueMilestone,
                      sentAt: now,
                      sentTo: customer.email,
                    },
                  },
                  ...(entry.dueMilestone === 30
                    ? { $set: { 'serviceItems.$.reminder30SentAt': now } }
                    : {}),
                },
              },
            }))
            if (ops.length > 0) await Project.bulkWrite(ops)
            saved = true
          } catch (retryError) {
            console.error(
              `[Nhắc hạn] Mail đã gửi nhưng lưu lại mốc nhắc lỗi (${project.projectName}):`,
              retryError.message
            )
          }
        } else {
          console.error(
            `[Nhắc hạn] Mail đã gửi nhưng lưu mốc nhắc lỗi (${project.projectName}):`,
            error.message
          )
        }
      }
      if (saved) {
        for (const entry of projectEntries) entry.alreadyNotified = true
      }
    }
  }

  stats.companySummaryItems = expiringForCompany.length
  const companyEmail = process.env.COMPANY_ALERT_EMAIL?.trim()
  if (expiringForCompany.length > 0 && companyEmail) {
    expiringForCompany.sort((a, b) => a.daysRemaining - b.daysRemaining)
    try {
      await sendCompanyExpiringSummaryEmail({ to: companyEmail, items: expiringForCompany })
      stats.companySummarySent = 1
    } catch (error) {
      stats.companySummaryFailed = 1
      console.error('[Tổng hợp công ty] Lỗi gửi mail:', error.message)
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
