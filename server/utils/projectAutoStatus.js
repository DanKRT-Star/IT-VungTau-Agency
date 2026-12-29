import { PROJECT_STATUS_LABELS, SYSTEM_ACTOR_NAME } from '#utils/constants.js'

const REASON = {
  PAUSE: 'Hệ thống: có gói dịch vụ đã hết hạn',
  RESUME: 'Hệ thống: không còn gói dịch vụ hết hạn',
  CANCEL: 'Hệ thống: tất cả gói dịch vụ đã hủy và dự án không có phí làm web',
}

// Tính trạng thái dự án nên chuyển sang dựa trên các gói. Trả null nếu không cần đổi.
// Chỉ tự động trên ACTIVE / PAUSED; DRAFT, COMPLETED, CANCELLED do người dùng quyết định.
export const resolveAutoStatus = (project) => {
  if (!['ACTIVE', 'PAUSED'].includes(project.status)) return null

  const items = project.serviceItems || []
  if (items.length === 0) return null

  if (items.every((i) => i.status === 'CANCELLED')) {
    if (!(Number(project.websiteDevFee) > 0)) {
      return { status: 'CANCELLED', autoPaused: false, reason: REASON.CANCEL }
    }
    // Dự án có phí làm web không tự hủy; nếu đang autoPaused vì gói cũ hết hạn nay đã hủy thì cho rơi xuống nhánh resume
  }

  if (items.some((i) => i.status === 'EXPIRED')) {
    return project.status === 'ACTIVE'
      ? { status: 'PAUSED', autoPaused: true, reason: REASON.PAUSE }
      : null
  }

  // Hết gói hết hạn: chỉ tự bật lại nếu chính hệ thống đã tạm dừng
  if (project.status === 'PAUSED' && project.autoPaused) {
    return { status: 'ACTIVE', autoPaused: false, reason: REASON.RESUME }
  }
  return null
}

// Sửa trực tiếp document (chưa save), người gọi tự save.
// Trả { from, to } nếu có đổi trạng thái, ngược lại null.
export const applyAutoStatus = (project, now = new Date()) => {
  const next = resolveAutoStatus(project)
  if (!next) return null

  const from = project.status
  project.status = next.status
  project.autoPaused = next.autoPaused
  project.statusHistory.push({
    from,
    to: next.status,
    at: now,
    by: null,
    byName: SYSTEM_ACTOR_NAME,
    reason: next.reason,
  })
  project.history.push({
    updatedBy: SYSTEM_ACTOR_NAME,
    summary: 'Tự động đổi trạng thái dự án',
    changes: [
      {
        detail: `Trạng thái: ${PROJECT_STATUS_LABELS[from]} → ${PROJECT_STATUS_LABELS[next.status]}`,
        reason: next.reason,
      },
    ],
  })
  return { from, to: next.status }
}