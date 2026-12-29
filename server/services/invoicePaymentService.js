import Project from '#models/Project.js'
import Invoice from '#models/Invoice.js'
import { applyAutoStatus } from '#utils/projectAutoStatus.js'
import { PROJECT_STATUS_LABELS, SYSTEM_ACTOR_NAME } from '#utils/constants.js'

// Thu đủ các hóa đơn nháp (DRAFT) thì dự án chờ thanh toán tự chuyển sang đang hoạt động
export const activateDraftProject = async (invoice, user, session) => {
  // Khóa ghi document Project để loại write-skew khi 2 hóa đơn DRAFT được thanh toán song song
  const project = await Project.findOneAndUpdate(
    { _id: invoice.projectId, status: 'DRAFT', archivedAt: null },
    { $inc: { __v: 1 } },
    { session, returnDocument: 'after' }
  )
  if (!project) return
  const waiting = await Invoice.exists({
    projectId: project._id,
    paymentStatus: 'DRAFT',
    total: { $gt: 0 },
  }).session(session)
  if (waiting) return

  const now = new Date()
  const reason = `Đã thu tiền hóa đơn ${invoice.invoiceNumber}`
  project.status = 'ACTIVE'
  project.statusHistory.push({
    from: 'DRAFT',
    to: 'ACTIVE',
    at: now,
    by: user._id,
    byName: user.displayName || '',
    reason,
  })
  project.history.push({
    updatedBy: user.displayName || SYSTEM_ACTOR_NAME,
    summary: 'Đổi trạng thái dự án',
    changes: [
      {
        detail: `Trạng thái: ${PROJECT_STATUS_LABELS.DRAFT} → ${PROJECT_STATUS_LABELS.ACTIVE}`,
        reason,
      },
    ],
  })
  applyAutoStatus(project, now) // gói đã hết hạn trong lúc chờ thu thì tạm dừng
  await project.save({ session })
}
