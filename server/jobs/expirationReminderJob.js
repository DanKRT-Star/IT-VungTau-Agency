import cron from 'node-cron'
import mongoose from 'mongoose'
import Project from '#models/Project.js'
import {
  sendCompanyExpiringSummaryEmail,
  sendExpirationEmail,
  sendProjectPausedEmail,
} from '#services/emailService.js'
import { createChurnEvent } from '#utils/financials.js'
import { recordLedgerEvents } from '#utils/ledger.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { APP_TIMEZONE, VN_OFFSET_MS } from '#utils/time.js'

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
const getDueMilestone = (daysRemaining) =>
  MILESTONES_ASC.find((m) => daysRemaining <= m) ?? null

const hasSentMilestone = (item, milestone) =>
  (item.reminders || []).some((r) => r.milestone === milestone) ||
  // dữ liệu cũ: đã nhắc 30 ngày trước khi có mảng reminders
  (milestone === 30 && !!item.reminder30SentAt)

const hasAnyReminderSent = (item) =>
  (item.reminders || []).length > 0 || !!item.reminder30SentAt

const processExpirationReminders = async () => {
  const now = new Date()
  const stats = {
    sent: 0, // số mail gửi thành công
    failed: 0, // số mail gửi lỗi (sẽ thử lại ở lần quét sau)
    alreadySent: 0, // gói đã nhắc mốc hiện tại rồi
    notYet: 0, // gói còn hơn 30 ngày, chưa tới mốc nào
    noEmail: 0, // khách hàng không có email
    expired: 0, // gói vừa được chuyển sang hết hạn
    cancelled: 0, // gói đã báo hủy, đến hạn nên chuyển sang CANCELLED
    scheduledCancel: 0, // gói đã báo hủy, còn chạy đến hạn nên không nhắc
    paused: 0, // dự án vừa bị tạm dừng
    pausedMailed: 0, // mail báo tạm dừng gửi thành công
    pausedNoEmail: 0, // dự án tạm dừng nhưng khách chưa có email
    pausedMailFailed: 0, // mail báo tạm dừng gửi lỗi
    skippedMailDown: 0, // mail nhắc hạn bỏ qua vì dịch vụ mail đang lỗi liên tục (thử lại ở lần quét sau)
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
      console.error(`[Nhắc hạn] Gửi mail lỗi ${MAIL_FAILURE_LIMIT} lần liên tiếp, bỏ qua mail còn lại trong lượt quét này`)
    }
  }

  const expiringForCompany = []

  const projects = await Project.find({
    archivedAt: null,
    $or: [
      {
        // COMPLETED: web đã bàn giao nhưng tên miền / hosting vẫn còn hạn nên phải tiếp tục nhắc gia hạn.
        // CANCELLED: các gói được xử lý như đã báo hủy (không nhắc, đến hạn thì chuyển CANCELLED).
        status: { $in: ['ACTIVE', 'COMPLETED', 'CANCELLED'] },
        // EXPIRED có mặt để bắt dữ liệu cũ: dự án ACTIVE nhưng đã có gói hết hạn
        'serviceItems.status': { $in: ['ACTIVE', 'EXPIRING_SOON', 'EXPIRED'] },
      },
      // Dự án bị hệ thống tạm dừng: quét tiếp để nhắc các gói còn lại và tự bật lại khi đủ điều kiện
      { status: 'PAUSED', autoPaused: true },
    ],
  }).populate('customerId')

  for (const project of projects) {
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

      // Gói đã EXPIRED từ trước: vẫn gom vào bảng tổng hợp công ty nếu chưa hủy
      if (item.status === 'EXPIRED') {
        if (!cancelling) {
          expiringForCompany.push({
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
          expiringForCompany.push({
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

      let alreadyNotified =
        dueMilestone !== null ? hasSentMilestone(item, dueMilestone) : hasAnyReminderSent(item)
      let sentInThisRun = false

      if (dueMilestone !== null) {
        if (alreadyNotified) {
          stats.alreadySent++
        } else if (!customerEmail) {
          stats.noEmail++
        } else if (mailIsDown()) {
          stats.skippedMailDown++
        } else {
          try {
            await sendExpirationEmail({
              customer: project.customerId,
              project,
              item,
              daysRemaining,
            })
            recordMailResult(true)
            item.reminders.push({ milestone: dueMilestone, sentAt: now, sentTo: customerEmail })
            if (dueMilestone === 30) item.reminder30SentAt = now
            stats.sent++
            changed = true
            sentInThisRun = true
            alreadyNotified = true
          } catch (error) {
            recordMailResult(false)
            stats.failed++
            console.error(
              `[Nhắc hạn] Lỗi gửi mail (${project.projectName} - ${item.packageName}, mốc ${dueMilestone} ngày):`,
              error.message
            )
          }
        }
      }

      expiringForCompany.push({
        project,
        item,
        daysRemaining,
        dueMilestone,
        alreadyNotified: alreadyNotified || sentInThisRun,
      })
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

const startExpirationReminderJob = () => {
  cron.schedule(
    '0 8 * * *',
    async () => {
      try {
        const stats = await processExpirationReminders()
        console.log('[Cron] Quét nhắc hạn xong:', stats)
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
  calculateEndDate,
  REMINDER_MILESTONES,
}