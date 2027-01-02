const formatUserRef = (user) => {
  if (!user || typeof user !== 'object' || !('displayName' in user || 'username' in user)) {
    return null
  }
  return {
    _id: user._id,
    displayName: user.displayName || user.username || '',
    role: user.role,
  }
}

const formatPortalUserRef = (user) => {
  if (!user || typeof user !== 'object' || !('displayName' in user)) return null
  return {
    _id: user._id,
    displayName: user.displayName || 'Nhân viên hỗ trợ',
  }
}

export const toStaffTicketMessageDto = (message) => ({
  _id: message._id,
  ticketId: message.ticketId,
  authorType: message.authorType,
  authorName:
    message.authorType === 'user'
      ? message.authorUserId?.displayName || message.authorName
      : message.authorType === 'customer'
        ? message.authorCustomerId?.fullName || message.authorName
        : message.authorName || 'Hệ thống',
  authorRole: message.authorType === 'user' ? message.authorUserId?.role || null : null,
  body: message.body,
  isInternalNote: Boolean(message.isInternalNote),
  createdAt: message.createdAt,
})

export const toPortalTicketMessageDto = (message) => ({
  _id: message._id,
  ticketId: message.ticketId,
  authorType: message.authorType,
  authorName:
    message.authorType === 'user'
      ? message.authorUserId?.displayName || message.authorName || 'Nhân viên hỗ trợ'
      : message.authorType === 'customer'
        ? message.authorCustomerId?.fullName || message.authorName || 'Bạn'
        : message.authorName || 'Hệ thống',
  body: message.body,
  createdAt: message.createdAt,
})

export const toStaffTicketDto = (ticket, messages) => {
  const plain = typeof ticket.toObject === 'function' ? ticket.toObject() : ticket
  const customer =
    plain.customerId && typeof plain.customerId === 'object' && 'fullName' in plain.customerId
      ? {
          _id: plain.customerId._id,
          fullName: plain.customerId.fullName,
          phone: plain.customerId.phone || '',
          email: plain.customerId.email || '',
          customerType: plain.customerId.customerType,
          username: plain.customerId.username || '',
          supportStaffIds: plain.customerId.supportStaffIds || [],
        }
      : null

  const project =
    plain.projectId && typeof plain.projectId === 'object' && 'projectName' in plain.projectId
      ? {
          _id: plain.projectId._id,
          projectName: plain.projectId.projectName,
          status: plain.projectId.status,
          leadId: plain.projectId.leadId ?? null,
        }
      : null

  const createdByUser = formatUserRef(plain.createdByUserId)
  const createdByCustomer =
    plain.createdByCustomerId &&
    typeof plain.createdByCustomerId === 'object' &&
    'fullName' in plain.createdByCustomerId
      ? {
          _id: plain.createdByCustomerId._id,
          fullName: plain.createdByCustomerId.fullName,
        }
      : null

  const dto = {
    _id: plain._id,
    ticketNumber: plain.ticketNumber,
    type: plain.type,
    status: plain.status,
    title: plain.title,
    description: plain.description || '',
    payload: plain.payload ?? null,
    customer,
    project,
    createdByType: plain.createdByType,
    createdByUser,
    createdByCustomer,
    reviewedBy: formatUserRef(plain.reviewedBy),
    reviewedAt: plain.reviewedAt ?? null,
    reviewNote: plain.reviewNote || '',
    completedBy: formatUserRef(plain.completedBy),
    completedAt: plain.completedAt ?? null,
    usedAt: plain.usedAt ?? null,
    closedReason: plain.closedReason || '',
    lastActivityAt: plain.lastActivityAt,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  }

  if (Array.isArray(messages)) {
    dto.messages = messages.map(toStaffTicketMessageDto)
  }

  return dto
}

export const toPortalTicketDto = (ticket, messages) => {
  const plain = typeof ticket.toObject === 'function' ? ticket.toObject() : ticket
  const project =
    plain.projectId && typeof plain.projectId === 'object' && 'projectName' in plain.projectId
      ? {
          _id: plain.projectId._id,
          projectName: plain.projectId.projectName,
          status: plain.projectId.status,
        }
      : null

  const createdByDisplay =
    plain.createdByType === 'user'
      ? plain.createdByUserId?.displayName || 'Nhân viên hỗ trợ'
      : plain.createdByCustomerId?.fullName || 'Khách hàng'

  const dto = {
    _id: plain._id,
    ticketNumber: plain.ticketNumber,
    type: plain.type,
    status: plain.status,
    title: plain.title,
    description: plain.description || '',
    payload: plain.payload ?? null,
    project,
    createdBy: {
      type: plain.createdByType,
      displayName: createdByDisplay,
    },
    reviewedBy: formatPortalUserRef(plain.reviewedBy),
    reviewedAt: plain.reviewedAt ?? null,
    reviewNote: plain.reviewNote || '',
    completedBy: formatPortalUserRef(plain.completedBy),
    completedAt: plain.completedAt ?? null,
    closedReason: plain.closedReason || '',
    lastActivityAt: plain.lastActivityAt,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  }

  if (Array.isArray(messages)) {
    // Luôn lọc bỏ ghi chú nội bộ ở cả tầng DTO để phòng thủ nhiều lớp
    dto.messages = messages
      .filter((message) => !message.isInternalNote)
      .map(toPortalTicketMessageDto)
  }

  return dto
}
