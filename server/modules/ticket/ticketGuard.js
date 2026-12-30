import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import { isAdminUser } from '#domain/financeRules.js'
import { formatVND } from '#utils/format.js'
import Ticket from './Ticket.js'
import TicketMessage from './TicketMessage.js'

export const isServiceTicketRequired = () => process.env.REQUIRE_SERVICE_TICKET === 'true'

const TICKET_TYPE_LABELS = {
  PROJECT_CREATE: 'Tạo dự án mới',
  SERVICE_ADD: 'Thêm gói dịch vụ',
  SERVICE_RENEW: 'Gia hạn gói dịch vụ',
  SERVICE_CANCEL: 'Hủy / bỏ hủy gói dịch vụ',
}

const httpError = (statusCode, message) => {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

const buildActionFilter = (expectedAction) => {
  if (!expectedAction) return {}
  return { 'payload.action': expectedAction }
}

const checkActionCompatibility = (ticket, expectedAction) => {
  if (!expectedAction) return
  const ticketAction = ticket.payload?.action
  if (ticketAction !== expectedAction) {
    const msg =
      expectedAction === 'UNDO_CANCEL'
        ? 'Ticket này không phải yêu cầu bỏ hủy gói nên không dùng được để bỏ hủy.'
        : 'Ticket này không phải yêu cầu hủy gói nên không dùng được để hủy.'
    throw httpError(StatusCodes.BAD_REQUEST, msg)
  }
}

const toMultisetKey = (list, keyFn) =>
  list
    .map(keyFn)
    .sort()
    .join('|')

const formatItemList = (items = [], idField = 'packageId') => {
  if (items.length === 0) return '(trống)'
  return items
    .map((entry) => {
      const label = entry?.packageName || String(entry?.[idField] || 'Gói')
      const duration = entry?.duration !== undefined ? `×${Number(entry.duration)}` : ''
      return `${label}${duration ? ` ${duration}` : ''}`
    })
    .join(', ')
}

const inspectTicketOperationDiff = (ticket, expectedType, expectedAction, operation) => {
  if (!operation) return { diffs: [], errorMessage: null }
  const payload = ticket.payload && typeof ticket.payload === 'object' ? ticket.payload : null
  const diffs = []
  let errorMessage = null

  if (expectedType === 'PROJECT_CREATE') {
    if (!payload) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket tạo dự án mới thiếu thông tin đề xuất.')
    }
    const approvedFee = Math.round(Number(payload.websiteDevFee ?? 0))
    const actualFee = Math.round(Number(operation.websiteDevFee ?? 0))
    if (approvedFee !== actualFee) {
      errorMessage = errorMessage || 'Phí làm web thực tế không khớp với ticket tạo dự án đã duyệt.'
      diffs.push(`Phí làm web: ${formatVND(approvedFee)} → ${formatVND(actualFee)}`)
    }
    if (payload.discount !== undefined) {
      const approvedDiscount = Math.round(Number(payload.discount ?? 0))
      const actualDiscount = Math.round(Number(operation.discount ?? 0))
      if (approvedDiscount !== actualDiscount) {
        errorMessage = errorMessage || 'Giảm giá thực tế không khớp với ticket tạo dự án đã duyệt.'
        diffs.push(`Giảm giá: ${formatVND(approvedDiscount)} → ${formatVND(actualDiscount)}`)
      }
    }
    const ticketItems = Array.isArray(payload.items) ? payload.items : []
    const actualItems = Array.isArray(operation.items) ? operation.items : []
    const keyFn = (entry) => `${String(entry?.packageId || '')}:${Number(entry?.duration ?? 0)}`
    if (
      ticketItems.length !== actualItems.length ||
      toMultisetKey(ticketItems, keyFn) !== toMultisetKey(actualItems, keyFn)
    ) {
      errorMessage =
        errorMessage ||
        'Danh sách gói dịch vụ hoặc thời lượng không khớp với ticket tạo dự án đã duyệt.'
      diffs.push(
        `Gói dịch vụ: [${formatItemList(ticketItems, 'packageId')}] → [${formatItemList(actualItems, 'packageId')}]`
      )
    }
    return { diffs, errorMessage }
  }

  if (expectedType === 'SERVICE_ADD') {
    const ticketItems = Array.isArray(payload?.items) ? payload.items : []
    const actualItems = Array.isArray(operation.items) ? operation.items : []
    if (ticketItems.length === 0) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket thêm gói không có danh sách gói được duyệt.')
    }
    const keyFn = (entry) => `${String(entry?.packageId || '')}:${Number(entry?.duration ?? 0)}`
    if (
      ticketItems.length !== actualItems.length ||
      toMultisetKey(ticketItems, keyFn) !== toMultisetKey(actualItems, keyFn)
    ) {
      errorMessage = 'Danh sách gói dịch vụ hoặc thời lượng thêm mới không khớp với ticket đã duyệt.'
      diffs.push(
        `Gói thêm mới: [${formatItemList(ticketItems, 'packageId')}] → [${formatItemList(actualItems, 'packageId')}]`
      )
    }
    return { diffs, errorMessage }
  }

  if (expectedType === 'SERVICE_RENEW') {
    const ticketItems = Array.isArray(payload?.items) ? payload.items : []
    const actualItems = Array.isArray(operation.items) ? operation.items : []
    if (ticketItems.length === 0) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket gia hạn không có danh sách gói được duyệt.')
    }
    const keyFn = (entry) => `${String(entry?.itemId || '')}:${Number(entry?.duration ?? 0)}`
    if (
      ticketItems.length !== actualItems.length ||
      toMultisetKey(ticketItems, keyFn) !== toMultisetKey(actualItems, keyFn)
    ) {
      errorMessage = 'Gói dịch vụ hoặc thời lượng gia hạn không khớp với ticket đã duyệt.'
      diffs.push(
        `Gói gia hạn: [${formatItemList(ticketItems, 'itemId')}] → [${formatItemList(actualItems, 'itemId')}]`
      )
    }
    return { diffs, errorMessage }
  }

  if (expectedType === 'SERVICE_CANCEL') {
    // Khóa cứng action (CANCEL/UNDO_CANCEL) — kể cả Admin cũng không được ghi đè lệch loại hành động
    checkActionCompatibility(ticket, expectedAction)
    const ticketItems = Array.isArray(payload?.items) ? payload.items : []
    if (ticketItems.length === 0) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket hủy / bỏ hủy không có gói được duyệt.')
    }
    const targetItemId = String(operation.itemId || '')
    if (!ticketItems.some((entry) => String(entry?.itemId || '') === targetItemId)) {
      errorMessage =
        'Gói dịch vụ đang thao tác không nằm trong danh sách gói của ticket đã duyệt.'
      diffs.push(
        `Gói thao tác: [${formatItemList(ticketItems, 'itemId')}] → [${operation.packageName || targetItemId}]`
      )
    }
  }

  return { diffs, errorMessage }
}

// Kiểm tra ticket trước khi thực thi thao tác dự án / gói dịch vụ.
// PM / nhân viên thường luôn bị khóa chặt theo đúng thông tin đã duyệt trong ticket.
// Riêng Admin có thể truyền overrideTicket=true + overrideReason bắt buộc để ghi đè phần chi tiết
// (không bao giờ được vượt qua khóa cứng: type, customerId, projectId, action, APPROVED, chưa dùng).
export const validateTicketForExecution = async ({
  ticketId,
  expectedType,
  customerId,
  projectId = null,
  expectedAction = null,
  operation = null,
  actorUser = null,
  overrideTicket = false,
  overrideReason = '',
  required = isServiceTicketRequired(),
  session = null,
}) => {
  const hasTicketId = ticketId !== undefined && ticketId !== null && String(ticketId).trim() !== ''
  if (!hasTicketId) {
    if (required) {
      const label = TICKET_TYPE_LABELS[expectedType] || expectedType
      throw httpError(
        StatusCodes.BAD_REQUEST,
        `Thao tác này bắt buộc phải chọn ticket "${label}" đã được duyệt.`
      )
    }
    return null
  }

  const normalizedId = String(ticketId).trim()
  if (!mongoose.isValidObjectId(normalizedId)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Mã ticket không hợp lệ.')
  }

  const query = Ticket.findById(normalizedId)
  if (session) query.session(session)
  const ticket = await query
  if (!ticket) {
    throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy ticket.')
  }

  if (ticket.type !== expectedType) {
    throw httpError(
      StatusCodes.BAD_REQUEST,
      `Loại ticket không khớp. Thao tác này yêu cầu ticket ${TICKET_TYPE_LABELS[expectedType] || expectedType}.`
    )
  }

  if (String(ticket.customerId) !== String(customerId)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Ticket này không thuộc khách hàng của dự án.')
  }

  if (projectId && String(ticket.projectId || '') !== String(projectId)) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Ticket này không thuộc dự án đang thao tác.')
  }

  checkActionCompatibility(ticket, expectedAction)

  if (ticket.usedAt || ticket.status === 'DONE') {
    throw httpError(StatusCodes.CONFLICT, 'Ticket này đã được sử dụng và không thể dùng lại.')
  }

  if (ticket.status !== 'APPROVED') {
    throw httpError(
      StatusCodes.BAD_REQUEST,
      'Ticket chưa ở trạng thái đã duyệt nên chưa thể thực hiện thao tác.'
    )
  }

  if (
    (expectedType === 'SERVICE_ADD' || expectedType === 'SERVICE_RENEW') &&
    ticket.payload?.invoiceId
  ) {
    throw httpError(
      StatusCodes.CONFLICT,
      `Ticket này đã được duyệt và xuất hóa đơn ${ticket.payload.invoiceNumber || ''}. Hệ thống sẽ tự động thực thi khi hóa đơn được thanh toán.`
    )
  }

  const { diffs, errorMessage } = inspectTicketOperationDiff(
    ticket,
    expectedType,
    expectedAction,
    operation
  )
  if (diffs.length > 0) {
    if (!overrideTicket) {
      throw httpError(StatusCodes.BAD_REQUEST, errorMessage)
    }
    if (!isAdminUser(actorUser)) {
      throw httpError(
        StatusCodes.FORBIDDEN,
        'Chỉ quản trị viên mới được phép ghi đè thông tin đã duyệt trong ticket.'
      )
    }
    const trimmedReason = typeof overrideReason === 'string' ? overrideReason.trim().slice(0, 500) : ''
    if (!trimmedReason) {
      throw httpError(
        StatusCodes.BAD_REQUEST,
        'Vui lòng nhập lý do khi ghi đè thông tin đã duyệt trong ticket.'
      )
    }
    ticket.$locals = ticket.$locals || {}
    ticket.$locals.ticketOverride = {
      reason: trimmedReason,
      diffs,
    }
  }

  return ticket
}

// Tiêu thụ ticket nguyên tử trong cùng transaction với thao tác dự án / gói dịch vụ:
// đảm bảo mỗi ticket APPROVED chỉ được dùng ĐÚNG MỘT LẦN kể cả khi gửi song song.
export const consumeTicketAtomically = async ({
  ticketId,
  expectedType,
  customerId,
  projectId = null,
  expectedAction = null,
  usedForType,
  usedForId,
  setProjectId = null,
  actorUser = null,
  summary,
  override = null,
  session,
  now = new Date(),
}) => {
  if (!ticketId) return null

  const filter = {
    _id: ticketId,
    type: expectedType,
    customerId,
    status: 'APPROVED',
    usedAt: null,
    ...(projectId ? { projectId } : {}),
    ...buildActionFilter(expectedAction),
  }

  const update = {
    $set: {
      status: 'DONE',
      completedBy: actorUser?._id ?? null,
      completedAt: now,
      usedAt: now,
      usedForType,
      usedForId,
      lastActivityAt: now,
      ...(setProjectId ? { projectId: setProjectId } : {}),
    },
    // Tăng __v để các thao tác .save() đồng thời đang giữ bản đọc cũ (optimisticConcurrency) bị từ chối thay vì ghi đè DONE
    $inc: { __v: 1 },
  }

  const consumed = await Ticket.findOneAndUpdate(filter, update, {
    session,
    returnDocument: 'after',
  })

  if (!consumed) {
    throw httpError(
      StatusCodes.CONFLICT,
      'Ticket không còn hiệu lực hoặc đã được sử dụng bởi thao tác khác.'
    )
  }

  const messages = [
    {
      ticketId: consumed._id,
      authorType: 'system',
      authorName: 'Hệ thống',
      body: summary || 'Ticket đã được thực thi và hoàn tất.',
      isInternalNote: false,
    },
  ]

  // Ghi vết chênh lệch khi Admin ghi đè vào ghi chú nội bộ để không lộ thảo luận nội bộ sang portal khách
  if (override && Array.isArray(override.diffs) && override.diffs.length > 0) {
    messages.push({
      ticketId: consumed._id,
      authorType: 'user',
      authorUserId: actorUser?._id ?? null,
      authorName: actorUser?.displayName || 'Quản trị viên',
      body:
        `[Ghi đè thông tin đã duyệt]\n` +
        `Lý do: ${override.reason}\n` +
        `Chênh lệch:\n- ${override.diffs.join('\n- ')}`,
      isInternalNote: true,
    })
  }

  await TicketMessage.create(messages, { session, ordered: true })

  return consumed
}
