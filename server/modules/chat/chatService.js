import mongoose from 'mongoose'
import sanitizeHtml from 'sanitize-html'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import User from '#models/User.js'
import { hasPermission } from '#domain/permissions.js'
import {
  chatCustomerRoom,
  chatRoom,
  emitToRoom,
  evictUsersFromChat,
  principalRoom,
} from '#modules/realtime/socketHub.js'
import { notifyCustomer, notifyUsers } from '#modules/notification/notificationService.js'
import Conversation from './Conversation.js'
import ChatMessage from './ChatMessage.js'
import { toChatMessageDto, toPortalChatMessageDto } from './chatDto.js'

export const MAX_CHAT_MESSAGE_LENGTH = 2000
export const SUPPORT_POPULATE = 'displayName username role phone email permissions isActive'

const httpError = (statusCode, message) => {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

// Giải mã các HTML entity cơ bản do sanitize-html tạo ra khi loại thẻ HTML;
// tin nhắn được hiển thị dưới dạng văn bản thuần (React tự escape khi render).
const unescapeBasicEntities = (text) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&')

// Lọc toàn bộ thẻ HTML để chống XSS trong tin nhắn chat realtime
export const sanitizeChatBody = (raw) => {
  if (typeof raw !== 'string') return { error: 'Nội dung tin nhắn không hợp lệ.' }
  const cleaned = unescapeBasicEntities(
    sanitizeHtml(raw, {
      allowedTags: [],
      allowedAttributes: {},
    })
  )
    .replace(/\r\n/g, '\n')
    .trim()
  if (!cleaned) return { error: 'Vui lòng nhập nội dung tin nhắn.' }
  if (cleaned.length > MAX_CHAT_MESSAGE_LENGTH) {
    return { error: `Tin nhắn tối đa ${MAX_CHAT_MESSAGE_LENGTH} ký tự.` }
  }
  return { value: cleaned }
}

export const ensureConversationForCustomer = async (customerId) =>
  Conversation.findOneAndUpdate(
    { customerId },
    { $setOnInsert: { customerId } },
    { upsert: true, returnDocument: 'after' }
  )

// Quyền vào phòng chat tính trực tiếp từ Customer.supportStaffIds hiện tại (hoặc customer.view_all cho admin)
export const canAccessConversation = (principal, customerDoc) => {
  if (!principal || !customerDoc) return false
  if (principal.type === 'customer') {
    return String(customerDoc._id) === String(principal.id)
  }
  if (principal.type === 'user') {
    if (!hasPermission(principal, 'customer.view')) return false
    if (hasPermission(principal, 'customer.view_all')) return true
    const staffIds = customerDoc.supportStaffIds || []
    return staffIds.some((entry) => String(entry?._id ?? entry) === String(principal.id))
  }
  return false
}

export const loadAuthorizedConversation = async (conversationId, principal) => {
  if (!mongoose.isValidObjectId(conversationId)) {
    throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy cuộc trò chuyện.')
  }
  const conversation = await Conversation.findById(conversationId)
  if (!conversation) {
    throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy cuộc trò chuyện.')
  }
  const customer = await Customer.findById(conversation.customerId).populate(
    'supportStaffIds',
    SUPPORT_POPULATE
  )
  if (!customer) {
    throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng của cuộc trò chuyện.')
  }
  if (!canAccessConversation(principal, customer)) {
    throw httpError(StatusCodes.FORBIDDEN, 'Bạn không có quyền truy cập cuộc trò chuyện này.')
  }
  return { conversation, customer }
}

export const countUnreadMessages = async (conversationIds, principal) => {
  if (!conversationIds || conversationIds.length === 0) return new Map()
  const principalObjectId = new mongoose.Types.ObjectId(String(principal.id))
  const senderField = principal.type === 'customer' ? 'senderCustomerId' : 'senderUserId'

  const rows = await ChatMessage.aggregate([
    {
      $match: {
        conversationId: { $in: conversationIds.map((id) => new mongoose.Types.ObjectId(String(id))) },
        $or: [
          { senderType: { $ne: principal.type } },
          { [senderField]: { $ne: principalObjectId } },
        ],
        readBy: {
          $not: {
            $elemMatch: {
              principalType: principal.type,
              principalId: principalObjectId,
            },
          },
        },
      },
    },
    { $group: { _id: '$conversationId', count: { $sum: 1 } } },
  ])
  return new Map(rows.map((r) => [String(r._id), r.count]))
}

export const listConversationMessages = async ({
  conversationId,
  before,
  limit = 30,
  portal = false,
}) => {
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 30))
  const filter = { conversationId }
  if (before) {
    if (mongoose.isValidObjectId(before)) {
      const cursorMsg = await ChatMessage.findOne({ _id: before, conversationId })
        .select('createdAt _id')
        .lean()
      if (cursorMsg) {
        filter.$or = [
          { createdAt: { $lt: cursorMsg.createdAt } },
          { createdAt: cursorMsg.createdAt, _id: { $lt: cursorMsg._id } },
        ]
      }
    } else {
      const parsed = new Date(before)
      if (!Number.isNaN(parsed.getTime())) {
        filter.createdAt = { $lt: parsed }
      }
    }
  }

  const rows = await ChatMessage.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(safeLimit + 1)
    .lean()

  const hasMore = rows.length > safeLimit
  const slice = hasMore ? rows.slice(0, safeLimit) : rows
  slice.reverse()

  const toDto = portal ? toPortalChatMessageDto : toChatMessageDto
  return {
    messages: slice.map(toDto),
    hasMore,
    nextCursor: hasMore && slice.length > 0 ? String(slice[0]._id) : null,
  }
}

export const sendChatMessage = async ({ conversationId, principal, rawBody }) => {
  const sanitized = sanitizeChatBody(rawBody)
  if (sanitized.error) {
    throw httpError(StatusCodes.BAD_REQUEST, sanitized.error)
  }

  const { conversation, customer } = await loadAuthorizedConversation(conversationId, principal)
  const now = new Date()

  const message = await ChatMessage.create({
    conversationId: conversation._id,
    senderType: principal.type,
    senderUserId: principal.type === 'user' ? principal.id : null,
    senderCustomerId: principal.type === 'customer' ? principal.id : null,
    senderName: principal.displayName,
    senderRole: principal.type === 'customer' ? 'customer' : principal.role || null,
    body: sanitized.value,
    readBy: [
      {
        principalType: principal.type,
        principalId: principal.id,
        readAt: now,
      },
    ],
  })

  const snippet = sanitized.value.slice(0, 200)
  // Cập nhật nguyên tử chỉ khi tin nhắn mới hơn hoặc bằng lastMessageAt hiện tại để tránh ghi đè ngược khi gửi song song
  const updatedConv =
    (await Conversation.findOneAndUpdate(
      {
        _id: conversation._id,
        $or: [{ lastMessageAt: null }, { lastMessageAt: { $lte: message.createdAt } }],
      },
      {
        $set: {
          lastMessageText: snippet,
          lastMessageAt: message.createdAt,
          lastMessageSenderName: message.senderName,
          lastMessageSenderType: message.senderType,
        },
      },
      { returnDocument: 'after' }
    ).lean()) || conversation

  const messageDto = toChatMessageDto(message)
  const portalMessageDto = toPortalChatMessageDto(message)
  emitToRoom(chatRoom(conversation._id), 'chat:message', {
    conversationId: String(conversation._id),
    message: messageDto,
  })
  emitToRoom(chatCustomerRoom(conversation._id), 'chat:message', {
    conversationId: String(conversation._id),
    message: portalMessageDto,
  })

  // Thông báo danh sách hội thoại realtime cho khách và toàn bộ Sales/PM đang phụ trách
  const updatePayload = {
    conversationId: String(conversation._id),
    customerId: String(customer._id),
    lastMessageText: updatedConv.lastMessageText,
    lastMessageAt: updatedConv.lastMessageAt,
    lastMessageSenderName: updatedConv.lastMessageSenderName,
    lastMessageSenderType: updatedConv.lastMessageSenderType,
    senderType: principal.type,
    senderId: principal.type === 'customer' ? String(principal.id) : null,
  }
  emitToRoom(principalRoom('customer', customer._id), 'chat:updated', updatePayload)
  const activeSupportStaff = (customer.supportStaffIds || []).filter((staff) =>
    staff && typeof staff === 'object' && 'isActive' in staff
      ? staff.isActive !== false && hasPermission(staff, 'customer.view')
      : true
  )
  const staffUpdatePayload = { ...updatePayload, senderId: String(principal.id) }
  for (const staff of activeSupportStaff) {
    emitToRoom(principalRoom('user', staff._id ?? staff), 'chat:updated', staffUpdatePayload)
  }

  if (principal.type === 'customer') {
    await notifyUsers(activeSupportStaff, {
      type: 'CHAT_MESSAGE',
      title: `Tin nhắn mới từ ${customer.fullName}`,
      body: sanitized.value,
      link: `/chat?customerId=${customer._id}`,
    })
  } else {
    if (customer.portalEnabled !== false) {
      await notifyCustomer(customer._id, {
        type: 'CHAT_MESSAGE',
        title: `${principal.displayName} đã nhắn tin`,
        body: sanitized.value,
        link: '/chat',
      })
    }
    await notifyUsers(
      activeSupportStaff,
      {
        type: 'CHAT_MESSAGE',
        title: `${principal.displayName} nhắn trong nhóm ${customer.fullName}`,
        body: sanitized.value,
        link: `/chat?customerId=${customer._id}`,
      },
      { excludeUserId: principal.id }
    )
  }

  return {
    message: principal.type === 'customer' ? portalMessageDto : messageDto,
    conversation: updatedConv,
  }
}

export const markConversationRead = async ({ conversationId, principal }) => {
  const { conversation } = await loadAuthorizedConversation(conversationId, principal)
  const principalObjectId = new mongoose.Types.ObjectId(String(principal.id))
  const senderField = principal.type === 'customer' ? 'senderCustomerId' : 'senderUserId'
  const readAt = new Date()

  // Dùng aggregation pipeline update trực tiếp trên collection để chống chèn trùng readBy khi đánh dấu đã đọc song song
  const result = await ChatMessage.collection.updateMany(
    {
      conversationId: conversation._id,
      $or: [
        { senderType: { $ne: principal.type } },
        { [senderField]: { $ne: principalObjectId } },
      ],
      readBy: {
        $not: {
          $elemMatch: {
            principalType: principal.type,
            principalId: principalObjectId,
          },
        },
      },
    },
    [
      {
        $set: {
          readBy: {
            $cond: [
              {
                $anyElementTrue: {
                  $map: {
                    input: { $ifNull: ['$readBy', []] },
                    as: 'r',
                    in: {
                      $and: [
                        { $eq: ['$$r.principalType', principal.type] },
                        { $eq: ['$$r.principalId', principalObjectId] },
                      ],
                    },
                  },
                },
              },
              { $ifNull: ['$readBy', []] },
              {
                $concatArrays: [
                  { $ifNull: ['$readBy', []] },
                  [{ principalType: principal.type, principalId: principalObjectId, readAt }],
                ],
              },
            ],
          },
        },
      },
    ]
  )

  if (result.modifiedCount > 0) {
    emitToRoom(chatRoom(conversation._id), 'chat:read', {
      conversationId: String(conversation._id),
      principalType: principal.type,
      principalId: String(principal.id),
      readAt: readAt.toISOString(),
    })
    emitToRoom(chatCustomerRoom(conversation._id), 'chat:read', {
      conversationId: String(conversation._id),
      principalType: principal.type,
      principalId: principal.type === 'customer' ? String(principal.id) : null,
      readAt: readAt.toISOString(),
    })
  }

  return { updatedCount: result.modifiedCount }
}

// Khi admin đổi người phụ trách khách hàng: ngắt quyền phòng chat ngay với Sales/PM cũ (trừ admin)
export const revokeRemovedSupportStaffFromChat = async (customerId, removedUserIds = []) => {
  if (!removedUserIds || removedUserIds.length === 0) return
  const conversation = await Conversation.findOne({ customerId }).select('_id').lean()
  if (!conversation) return

  const users = await User.find({ _id: { $in: removedUserIds } })
    .select('_id role permissions')
    .lean()
  const nonAdminRemoved = users
    .filter((user) => !hasPermission(user, 'customer.view_all'))
    .map((user) => user._id)

  if (nonAdminRemoved.length > 0) {
    await evictUsersFromChat(conversation._id, nonAdminRemoved)
  }
}
