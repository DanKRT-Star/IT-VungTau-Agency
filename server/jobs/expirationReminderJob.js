import cron from 'node-cron'
import Project from '#models/Project.js'
import { sendExpirationEmail, sendProjectPausedEmail } from '#services/emailService.js'
import { createChurnEvent, ensureFinancialEvents } from '#utils/financials.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'

const MS_PER_DAY = 1000 * 60 * 60 * 24

// Các mốc nhắc (số ngày còn lại). Sắp tăng dần để tìm mốc gần nhất đã chạm tới.
const REMINDER_MILESTONES = [30, 15, 7, 3, 1]
const MILESTONES_ASC = [...REMINDER_MILESTONES].sort((a, b) => a - b)

// Cộng tháng nhưng không tràn sang tháng sau: 31/01 + 1 tháng = 28/02 (hoặc 29/02), không phải 03/03
const addMonths = (date, months) => {
  const result = new Date(date)
  const day = result.getDate()
  result.setDate(1)
  result.setMonth(result.getMonth() + months)
  const lastDayOfMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate()
  result.setDate(Math.min(day, lastDayOfMonth))
  return result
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
    resumed: 0, // dự án được bật lại ACTIVE
    autoCancelled: 0, // dự án tự chuyển CANCELLED
  }

  const projects = await Project.find({
    archivedAt: null,
    $or: [
      {
        status: 'ACTIVE',
        // EXPIRED có mặt để bắt dữ liệu cũ: dự án ACTIVE nhưng đã có gói hết hạn
        'serviceItems.status': { $in: ['ACTIVE', 'EXPIRING_SOON', 'EXPIRED'] },
      },
      // Dự án bị hệ thống tạm dừng: quét tiếp để nhắc các gói còn lại và tự bật lại khi đủ điều kiện
      { status: 'PAUSED', autoPaused: true },
    ],
  }).populate('customerId')

  for (const project of projects) {
    const customerEmail = project.customerId?.email
    let changed = ensureFinancialEvents(project)

    for (const item of project.serviceItems) {
      if (!['ACTIVE', 'EXPIRING_SOON'].includes(item.status)) continue

      const endDate = item.endDate
        ? new Date(item.endDate)
        : calculateEndDate(item.startDate, item.duration, item.durationUnit)
      const daysRemaining = Math.ceil((endDate.getTime() - now.getTime()) / MS_PER_DAY)

      // Đã quá hạn
      if (daysRemaining <= 0) {
        if (item.cancelAtEnd) {
          // Đã báo hủy từ trước: đến hạn thì hủy hẳn thay vì chuyển hết hạn
          item.status = 'CANCELLED'
          project.financialEvents.push(
            createChurnEvent(item, project.customerId, endDate)
          )
          stats.cancelled++
          project.history.push({
            summary: `Gói ${item.packageName} đã hết hạn và được hủy`,
            changes: [
              {
                detail: `Đến hạn ngày ${endDate.toLocaleDateString('vi-VN')}, gói chuyển sang trạng thái đã hủy theo yêu cầu`,
                reason: item.cancelReason || '',
              },
            ],
          })
        } else {
          item.status = 'EXPIRED'
          project.financialEvents.push(
            createChurnEvent(item, project.customerId, endDate)
          )
          stats.expired++
        }
        changed = true
        continue
      }

      // Gói đã báo hủy thì chạy đến hạn, không nhắc gia hạn nữa
      if (item.cancelAtEnd) {
        stats.scheduledCancel++
        continue
      }

      const dueMilestone = getDueMilestone(daysRemaining)
      if (dueMilestone === null) {
        stats.notYet++
        continue
      }

      // Vào cửa sổ nhắc thì đánh dấu sắp hết hạn
      if (item.status === 'ACTIVE') {
        item.status = 'EXPIRING_SOON'
        changed = true
      }

      if (hasSentMilestone(item, dueMilestone)) {
        stats.alreadySent++
        continue
      }

      if (!customerEmail) {
        stats.noEmail++
        continue
      }

      // Lỗi ở một gói không làm hỏng cả lượt quét
      try {
        await sendExpirationEmail({
          customer: project.customerId,
          project,
          item,
          daysRemaining,
        })
        item.reminders.push({ milestone: dueMilestone, sentAt: now, sentTo: customerEmail })
        if (dueMilestone === 30) item.reminder30SentAt = now
        stats.sent++
        changed = true
      } catch (error) {
        stats.failed++
        console.error(
          `[Nhắc hạn] Lỗi gửi mail (${project.projectName} - ${item.packageName}, mốc ${dueMilestone} ngày):`,
          error.message
        )
      }
    }

    // Tính lại trạng thái dự án từ các gói (tạm dừng / bật lại / hủy)
    const transition = applyAutoStatus(project, now)
    if (transition) changed = true

    if (changed) {
      await project.save()
    }

    if (transition?.to === 'PAUSED') {
      stats.paused++
      const expiredItems = project.serviceItems.filter((i) => i.status === 'EXPIRED')
      if (!customerEmail) {
        stats.pausedNoEmail++
      } else {
        // Gửi sau khi save thành công để không báo khách khi dự án chưa thật sự bị tạm dừng
        try {
          await sendProjectPausedEmail({ customer: project.customerId, project, expiredItems })
          stats.pausedMailed++
        } catch (error) {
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

  return stats
}

const runScan = async (label) => {
  try {
    const stats = await processExpirationReminders()
    console.log(`[${label}] Quét nhắc hạn xong:`, stats)
  } catch (error) {
    console.error(`[${label}] Lỗi quét nhắc hạn:`, error.message)
  }
}

const startExpirationReminderJob = () => {
  // 8:00 sáng giờ Việt Nam (server Render chạy giờ UTC nên phải khai báo múi giờ rõ ràng)
  cron.schedule('0 8 * * *', () => void runScan('Cron'), { timezone: 'Asia/Ho_Chi_Minh' })

  // Tùy chọn cho hosting tự ngủ (vd. Render gói free): quét bù mỗi lần server khởi động.
  // An toàn khi chạy lặp vì mỗi mốc nhắc của mỗi gói chỉ gửi một lần.
  if (process.env.RUN_REMINDER_ON_START === 'true') void runScan('Khởi động')
}

export {
  startExpirationReminderJob,
  processExpirationReminders,
  calculateEndDate,
  REMINDER_MILESTONES,
}