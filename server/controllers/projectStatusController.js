import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import Invoice from '#models/Invoice.js'
import Customer from '#models/Customer.js'
import { restoreVoidedInvoices, voidUncollectedInvoices } from '#services/invoiceVoidService.js'
import { activateProjectItemsAndInitialLedger } from '#services/invoicePaymentService.js'
import { fail, ok } from '#utils/response.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { PROJECT_STATUSES, PROJECT_STATUS_LABELS, SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import { formatVnDateKey, parseDeadline } from '#utils/time.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { hasPermission } from '#domain/permissions.js'
import { normalizeHandoverUrl } from '#modules/review/reviewConstants.js'
import { notifyProjectHandover } from '#modules/review/reviewService.js'

const STATUS_TRANSITIONS = {
  DRAFT: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['PAUSED', 'COMPLETED', 'CANCELLED'],
  PAUSED: ['ACTIVE', 'CANCELLED'],
  COMPLETED: ['ACTIVE'],
  CANCELLED: ['ACTIVE'],
}

const REASON_REQUIRED_STATUSES = ['PAUSED', 'CANCELLED']
const PROJECT_CANCEL_ITEM_REASON = 'Dự án bị hủy'
const DRAFT_PROJECT_CANCEL_ITEM_REASON = 'Dự án chưa thanh toán đã bị hủy'
const LIVE_ITEM_STATUSES = ['ACTIVE', 'EXPIRING_SOON']

const markDraftItemsCancelledWithProject = (projectId, now, session) =>
  Project.updateOne(
    { _id: projectId },
    {
      $set: {
        'serviceItems.$[item].status': 'CANCELLED',
        'serviceItems.$[item].cancelAtEnd': false,
        'serviceItems.$[item].cancelRequestedAt': now,
        'serviceItems.$[item].cancelReason': DRAFT_PROJECT_CANCEL_ITEM_REASON,
      },
      $inc: { __v: 1 },
    },
    {
      session,
      arrayFilters: [{ 'item.status': { $in: ['PENDING_PAYMENT', ...LIVE_ITEM_STATUSES] } }],
    }
  )

const restoreDraftItemsCancelledWithProject = (projectId, session) =>
  Project.updateOne(
    { _id: projectId },
    {
      $set: {
        'serviceItems.$[item].status': 'PENDING_PAYMENT',
        'serviceItems.$[item].cancelAtEnd': false,
        'serviceItems.$[item].cancelRequestedAt': null,
        'serviceItems.$[item].cancelReason': '',
      },
      $inc: { __v: 1 },
    },
    {
      session,
      arrayFilters: [
        {
          'item.status': 'CANCELLED',
          'item.cancelReason': DRAFT_PROJECT_CANCEL_ITEM_REASON,
        },
      ],
    }
  )

const markItemsCancelledWithProject = (projectId, now, session) =>
  Project.updateOne(
    { _id: projectId },
    {
      $set: {
        'serviceItems.$[item].cancelAtEnd': true,
        'serviceItems.$[item].cancelRequestedAt': now,
        'serviceItems.$[item].cancelReason': PROJECT_CANCEL_ITEM_REASON,
      },
      $inc: { __v: 1 }, // optimisticConcurrency: để save() đang giữ bản cũ bị từ chối thay vì ghi đè
    },
    {
      session,
      arrayFilters: [
        { 'item.status': { $in: LIVE_ITEM_STATUSES }, 'item.cancelAtEnd': { $ne: true } },
      ],
    }
  )

const restoreItemsCancelledWithProject = (projectId, session) =>
  Project.updateOne(
    { _id: projectId },
    {
      $set: {
        'serviceItems.$[item].cancelAtEnd': false,
        'serviceItems.$[item].cancelRequestedAt': null,
        'serviceItems.$[item].cancelReason': '',
      },
      $inc: { __v: 1 },
    },
    {
      session,
      arrayFilters: [
        {
          'item.status': { $in: LIVE_ITEM_STATUSES },
          'item.cancelAtEnd': true,
          'item.cancelReason': PROJECT_CANCEL_ITEM_REASON,
        },
      ],
    }
  )

const updateProjectStatus = asyncHandler(async (req, res) => {
  const nextStatus = req.body?.status
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : ''
  if (!PROJECT_STATUSES.includes(nextStatus)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Trạng thái dự án không hợp lệ')
  }
  if (reason.length > 500) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Lý do tối đa 500 ký tự')
  }

  const current = await Project.findOne({
    _id: req.projectAccess.projectId,
    archivedAt: null,
  })
    .select('projectName status completedAt leadId completedLeadId customerId')
    .lean()
  if (!current) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

  if (current.status === nextStatus) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Dự án đã ở trạng thái này')
  }
  if (!STATUS_TRANSITIONS[current.status]?.includes(nextStatus)) {
    return fail(
      res,
      StatusCodes.BAD_REQUEST,
      `Không thể chuyển từ "${PROJECT_STATUS_LABELS[current.status]}" sang "${PROJECT_STATUS_LABELS[nextStatus]}"`
    )
  }
  const isReopen = current.status === 'COMPLETED' || current.status === 'CANCELLED'
  if (isReopen && !hasPermission(req.user, 'project.reopen')) {
    return fail(
      res,
      StatusCodes.FORBIDDEN,
      'Bạn không có quyền mở lại dự án đã hoàn thành hoặc đã hủy'
    )
  }
  if ((REASON_REQUIRED_STATUSES.includes(nextStatus) || isReopen) && !reason) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng nhập lý do')
  }

  const now = new Date()
  const completedAt =
    nextStatus === 'COMPLETED'
      ? now
      : current.status === 'COMPLETED'
        ? null
        : (current.completedAt ?? null)
  const completedLeadId =
    nextStatus === 'COMPLETED'
      ? (current.leadId ?? null)
      : current.status === 'COMPLETED'
        ? null
        : (current.completedLeadId ?? null)
  const fromLabel = PROJECT_STATUS_LABELS[current.status]

  let updated
  try {
    await mongoose.connection.transaction(async (session) => {
      // Khóa ghi document Project trước khi đọc hóa đơn để loại TOCTOU khi sửa tiền song song
      const locked = await Project.findOneAndUpdate(
        { _id: current._id, status: current.status, archivedAt: null },
        { $inc: { __v: 1 } },
        { returnDocument: 'after', session }
      )
      if (!locked) {
        const error = new Error('Trạng thái dự án vừa được người khác thay đổi, vui lòng tải lại')
        error.status = StatusCodes.CONFLICT
        throw error
      }

      // Còn hóa đơn nháp > 0 thì chỉ được kích hoạt bằng cách xác nhận thu tiền
      if (
        current.status === 'DRAFT' &&
        nextStatus === 'ACTIVE' &&
        (await Invoice.exists({
          projectId: current._id,
          paymentStatus: 'DRAFT',
          total: { $gt: 0 },
        }).session(session))
      ) {
        const error = new Error('Hãy xác nhận thu tiền hóa đơn để kích hoạt dự án')
        error.status = StatusCodes.CONFLICT
        throw error
      }

      // Mở lại dự án đã hủy mà hóa đơn trước đó còn là nháp (kể cả hóa đơn 0đ): về lại nháp để kích hoạt chuẩn chỉnh
      const hasVoidedDraft =
        current.status === 'CANCELLED' &&
        Boolean(
          await Invoice.exists({
            projectId: current._id,
            paymentStatus: 'VOID',
            statusBeforeVoid: 'DRAFT',
            voidedPermanently: { $ne: true },
          }).session(session)
        )
      const targetStatus = hasVoidedDraft ? 'DRAFT' : nextStatus
      const toLabel = PROJECT_STATUS_LABELS[targetStatus]

      locked.status = targetStatus
      locked.completedAt = completedAt
      locked.completedLeadId = completedLeadId
      locked.autoPaused = false
      locked.statusHistory.push({
        from: current.status,
        to: targetStatus,
        at: now,
        by: req.user._id,
        byName: req.user.displayName || '',
        reason,
      })
      locked.history.push({
        updatedBy: req.user?.displayName || SYSTEM_ACTOR_NAME,
        summary: 'Đổi trạng thái dự án',
        changes: [{ detail: `Trạng thái: ${fromLabel} → ${toLabel}`, reason }],
      })
      await locked.save({ session })
      updated = { status: locked.status, completedAt: locked.completedAt }

      let invoiceChanges = []
      if (nextStatus === 'CANCELLED' || current.status === 'CANCELLED') {
        const customer = await Customer.findById(current.customerId)
          .select('fullName')
          .session(session)
          .lean()
        const context = { project: current, customerName: customer?.fullName, now, session }
        if (nextStatus === 'CANCELLED') {
          if (current.status === 'DRAFT') {
            await markDraftItemsCancelledWithProject(current._id, now, session)
          } else {
            await markItemsCancelledWithProject(current._id, now, session)
          }
          invoiceChanges = await voidUncollectedInvoices(context)
        } else {
          if (targetStatus === 'DRAFT') {
            await restoreDraftItemsCancelledWithProject(current._id, session)
          }
          await restoreItemsCancelledWithProject(current._id, session)
          invoiceChanges = await restoreVoidedInvoices(context)
        }
      } else if (current.status === 'DRAFT' && targetStatus === 'ACTIVE') {
        // Hóa đơn nháp total === 0 (giảm giá 100% / không phí) tự chuyển PAID để không bị kẹt DRAFT khi dự án đã ACTIVE
        const zeroDrafts = await Invoice.find({
          projectId: current._id,
          paymentStatus: 'DRAFT',
          total: 0,
        }).session(session)
        for (const inv of zeroDrafts) {
          inv.paymentStatus = 'PAID'
          inv.paidAt = now
          await inv.save({ session })
        }
        const fullProject = await Project.findById(current._id).session(session)
        if (fullProject) {
          const itemsUpdated = await activateProjectItemsAndInitialLedger({
            project: fullProject,
            invoice: zeroDrafts[0] ?? null,
            actionDate: now,
            session,
          })
          if (itemsUpdated) await fullProject.save({ session })
        }
      }

      await recordAuditLog({
        req,
        session,
        action: 'PROJECT_STATUS_CHANGE',
        targetType: 'Project',
        targetId: current._id,
        targetName: current.projectName,
        summary: `Đổi trạng thái dự án "${current.projectName}": ${fromLabel} → ${toLabel}`,
        details: {
          from: current.status,
          to: targetStatus,
          reason,
          ...(invoiceChanges.length
            ? { [nextStatus === 'CANCELLED' ? 'voidedInvoices' : 'restoredInvoices']: invoiceChanges }
            : {}),
        },
      })
    })
  } catch (error) {
    if (error.status === StatusCodes.CONFLICT) return fail(res, error.status, error.message)
    throw error
  }
  return ok(res, {
    projectId: String(current._id),
    status: updated.status,
    completedAt: updated.completedAt,
  })
})

const updateProjectDeadline = asyncHandler(async (req, res) => {
  if (!Object.hasOwn(req.body || {}, 'deadline')) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Thiếu hạn bàn giao')
  }
  const parsed = parseDeadline(req.body.deadline)
  if (parsed.error) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Hạn bàn giao không hợp lệ')
  }
  const nextDeadline = parsed.value

  const current = await Project.findOne({
    _id: req.projectAccess.projectId,
    archivedAt: null,
  })
    .select('projectName deadline')
    .lean()
  if (!current) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

  const dayText = (value) => (value ? formatVnDateKey(value, '-') : 'chưa đặt')
  if (dayText(current.deadline) === dayText(nextDeadline)) {
    return ok(res, { projectId: String(current._id), deadline: current.deadline ?? null })
  }

  await Project.updateOne(
    { _id: current._id },
    {
      $set: { deadline: nextDeadline },
      $push: {
        history: {
          updatedBy: req.user?.displayName || SYSTEM_ACTOR_NAME,
          summary: 'Cập nhật hạn bàn giao',
          changes: [
            { detail: `Hạn bàn giao: ${dayText(current.deadline)} → ${dayText(nextDeadline)}` },
          ],
        },
      },
    }
  )

  await recordAuditLog({
    req,
    action: 'PROJECT_DEADLINE_UPDATE',
    targetType: 'Project',
    targetId: current._id,
    targetName: current.projectName,
    summary: `Cập nhật hạn bàn giao dự án "${current.projectName}": ${dayText(current.deadline)} → ${dayText(nextDeadline)}`,
    details: { from: current.deadline ?? null, to: nextDeadline },
  })

  return ok(res, { projectId: String(current._id), deadline: nextDeadline })
})

const updateProjectHandover = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
  }
  const project = await Project.findOne({ _id: req.params.id, archivedAt: null })
  if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

  const liveUrlRes = normalizeHandoverUrl(req.body?.liveUrl, 'Link website chính thức')
  if (liveUrlRes.error) return fail(res, StatusCodes.BAD_REQUEST, liveUrlRes.error)
  const previewUrlRes = normalizeHandoverUrl(req.body?.previewUrl, 'Link xem trước')
  if (previewUrlRes.error) return fail(res, StatusCodes.BAD_REQUEST, previewUrlRes.error)
  const docsUrlRes = normalizeHandoverUrl(req.body?.docsUrl, 'Link tài liệu hướng dẫn')
  if (docsUrlRes.error) return fail(res, StatusCodes.BAD_REQUEST, docsUrlRes.error)

  const summary =
    typeof req.body?.summary === 'string'
      ? req.body.summary.trim().slice(0, 2000)
      : project.handover?.summary || ''
  const publicProgressEnabled =
    typeof req.body?.publicProgressEnabled === 'boolean'
      ? req.body.publicProgressEnabled
      : project.handover?.publicProgressEnabled !== false
  const readyForAcceptance = Boolean(req.body?.readyForAcceptance)

  if (readyForAcceptance && project.status === 'DRAFT') {
    return fail(
      res,
      StatusCodes.CONFLICT,
      'Dự án chưa thanh toán hóa đơn ban đầu, chưa thể gửi bàn giao nghiệm thu.'
    )
  }

  const now = new Date()
  const deliveredByName = req.user?.displayName || req.user?.username || SYSTEM_ACTOR_NAME
  const setFields = {
    'handover.summary': summary,
    'handover.liveUrl': liveUrlRes.value,
    'handover.previewUrl': previewUrlRes.value,
    'handover.docsUrl': docsUrlRes.value,
    'handover.publicProgressEnabled': publicProgressEnabled,
  }
  if (readyForAcceptance) {
    setFields['handover.deliveredAt'] = now
    setFields['handover.deliveredBy'] = req.user._id
    setFields['handover.deliveredByName'] = deliveredByName
    setFields['handover.acceptanceStatus'] = 'AWAITING_ACCEPTANCE'
  }

  const updated = await Project.findOneAndUpdate(
    { _id: project._id },
    {
      $set: setFields,
      $push: {
        history: {
          updatedBy: deliveredByName,
          summary: readyForAcceptance ? 'Gửi bàn giao nghiệm thu cho khách hàng' : 'Cập nhật thông tin bàn giao',
          changes: [{ detail: summary || 'Đã cập nhật link/thông tin bàn giao' }],
        },
      },
      $inc: { __v: 1 },
    },
    { returnDocument: 'after' }
  ).lean()

  await recordAuditLog({
    req,
    action: 'PROJECT_HANDOVER_UPDATE',
    targetType: 'Project',
    targetId: updated._id,
    targetName: updated.projectName,
    summary: readyForAcceptance
      ? `Gửi bàn giao nghiệm thu dự án "${updated.projectName}"`
      : `Cập nhật thông tin bàn giao dự án "${updated.projectName}"`,
    details: {
      liveUrl: liveUrlRes.value,
      previewUrl: previewUrlRes.value,
      docsUrl: docsUrlRes.value,
      publicProgressEnabled,
      readyForAcceptance,
    },
  })

  if (readyForAcceptance) {
    await notifyProjectHandover(updated, deliveredByName)
  }

  return ok(res, { projectId: String(updated._id), handover: updated.handover })
})

export { updateProjectStatus, updateProjectDeadline, updateProjectHandover }