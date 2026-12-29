const PORTAL_STAFF_ROLES = new Set(['pm', 'sales'])

const formatSupportStaff = (staffList = [], { includeContact = false, portal = false } = {}) =>
  staffList
    .filter((user) => user && typeof user === 'object' && 'displayName' in user)
    .filter((user) => !portal || PORTAL_STAFF_ROLES.has(user.role))
    .map((user) => ({
      _id: user._id,
      displayName: user.displayName || user.username || 'Nhân viên hỗ trợ',
      role: user.role,
      ...(includeContact
        ? {
            phone: user.phone || '',
            email: user.email || '',
          }
        : {}),
    }))

export const toChatMessageDto = (message) => ({
  _id: message._id,
  conversationId: message.conversationId,
  senderType: message.senderType,
  senderId:
    message.senderType === 'customer' ? message.senderCustomerId : message.senderUserId,
  senderName: message.senderName,
  senderRole: message.senderRole || null,
  body: message.body,
  readBy: (message.readBy || []).map((r) => ({
    principalType: r.principalType,
    principalId: r.principalId,
    readAt: r.readAt,
  })),
  createdAt: message.createdAt,
})

// DTO tin nhắn cho khách hàng: không lộ ObjectId nội bộ hay vai trò admin của nhân viên
export const toPortalChatMessageDto = (message) => ({
  _id: message._id,
  conversationId: message.conversationId,
  senderType: message.senderType,
  senderId: message.senderType === 'customer' ? message.senderCustomerId : null,
  senderName: message.senderName,
  senderRole:
    message.senderType === 'customer'
      ? 'customer'
      : PORTAL_STAFF_ROLES.has(message.senderRole)
        ? message.senderRole
        : 'support',
  body: message.body,
  readBy: (message.readBy || []).map((r) => ({
    principalType: r.principalType,
    principalId: r.principalType === 'customer' ? r.principalId : null,
    readAt: r.readAt,
  })),
  createdAt: message.createdAt,
})

// DTO cho khách hàng: tuyệt đối không trả username nhân viên, mật khẩu băm, ghi chú nội bộ hay dữ liệu nhạy cảm
export const toPortalConversationDto = (conversation, customer, unreadCount = 0) => ({
  _id: conversation._id,
  lastMessageText: conversation.lastMessageText || '',
  lastMessageAt: conversation.lastMessageAt ?? null,
  lastMessageSenderName: conversation.lastMessageSenderName || '',
  lastMessageSenderType: conversation.lastMessageSenderType ?? null,
  unreadCount,
  participants: [
    {
      _id: customer._id,
      displayName: customer.fullName,
      role: 'customer',
    },
    ...formatSupportStaff(customer.supportStaffIds || [], { portal: true }),
  ],
  hasAssignedSupport:
    Array.isArray(customer.supportStaffIds) && customer.supportStaffIds.length > 0,
})

// DTO cho nhân viên nội bộ
export const toStaffConversationDto = (conversation, customer, unreadCount = 0) => ({
  _id: conversation ? conversation._id : null,
  customer: {
    _id: customer._id,
    fullName: customer.fullName,
    phone: customer.phone || '',
    customerType: customer.customerType || 'individual',
    portalEnabled: Boolean(customer.portalEnabled),
    username: customer.username || '',
  },
  supportStaff: formatSupportStaff(customer.supportStaffIds || [], { includeContact: true }),
  lastMessageText: conversation?.lastMessageText || '',
  lastMessageAt: conversation?.lastMessageAt ?? null,
  lastMessageSenderName: conversation?.lastMessageSenderName || '',
  lastMessageSenderType: conversation?.lastMessageSenderType ?? null,
  unreadCount,
})
