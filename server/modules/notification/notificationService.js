import mongoose from 'mongoose'
import User from '#models/User.js'
import Customer from '#models/Customer.js'
import Project from '#models/Project.js'
import { emitToRoom, principalRoom } from '#modules/realtime/socketHub.js'
import logger from '#utils/logger.js'
import Notification from './Notification.js'

const safeRelativeLink = (link) => {
  if (typeof link !== 'string') return ''
  const trimmed = link.trim()
  return trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')
    ? trimmed.slice(0, 300)
    : ''
}

export const toNotificationDto = (doc) => ({
  _id: doc._id,
  type: doc.type,
  title: doc.title,
  body: doc.body || '',
  link: doc.link || '',
  readAt: doc.readAt ?? null,
  createdAt: doc.createdAt,
})

const truncate = (value, max) => {
  const s = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

const countUnread = (recipientType, recipientId) =>
  Notification.countDocuments({ recipientType, recipientId, readAt: null })

const insertAndEmit = async (entries) => {
  if (!Array.isArray(entries) || entries.length === 0) return []
  try {
    const docs = entries.map((entry) => ({
      recipientType: entry.recipientType,
      recipientId: new mongoose.Types.ObjectId(String(entry.recipientId)),
      type: entry.type,
      title: truncate(entry.title, 160),
      body: truncate(entry.body, 300),
      link: safeRelativeLink(entry.link),
      readAt: null,
    }))
    const created = await Notification.insertMany(docs, { ordered: false })
    await Promise.all(
      created.map(async (doc) => {
        const unreadCount = await countUnread(doc.recipientType, doc.recipientId)
        emitToRoom(principalRoom(doc.recipientType, doc.recipientId), 'notification:new', {
          notification: toNotificationDto(doc),
          unreadCount,
        })
      })
    )
    return created
  } catch (error) {
    logger.error('[Notification] Lỗi tạo / gửi thông báo:', error?.message || error)
    return []
  }
}

export const notifyUsers = async (userIds, payload, { excludeUserId = null } = {}) => {
  const exclude = excludeUserId ? String(excludeUserId) : null
  const uniqueIds = [
    ...new Set(
      (userIds || [])
        .map((id) => String(id?._id ?? id ?? ''))
        .filter((id) => mongoose.isValidObjectId(id) && id !== exclude)
    ),
  ]
  if (uniqueIds.length === 0) return []
  return insertAndEmit(
    uniqueIds.map((recipientId) => ({
      recipientType: 'user',
      recipientId,
      ...payload,
    }))
  )
}

export const notifyCustomer = async (customerId, payload) => {
  const id = String(customerId?._id ?? customerId ?? '')
  if (!mongoose.isValidObjectId(id)) return []
  return insertAndEmit([
    {
      recipientType: 'customer',
      recipientId: id,
      ...payload,
    },
  ])
}

export const findTicketStaffRecipients = async ({
  ticket,
  customer = null,
  project = null,
  includeProfileApprovers = false,
  includeInvoiceApprovers = false,
  invoiceLeadId = null,
  excludeUserId = null,
}) => {
  const ids = new Set()

  const custDoc =
    customer && Array.isArray(customer.supportStaffIds)
      ? customer
      : ticket?.customerId
        ? await Customer.findById(ticket.customerId?._id ?? ticket.customerId)
            .select('supportStaffIds')
            .lean()
        : null
  for (const sid of custDoc?.supportStaffIds || []) {
    ids.add(String(sid?._id ?? sid))
  }

  const projDoc =
    project && 'leadId' in project
      ? project
      : ticket?.projectId
        ? await Project.findById(ticket.projectId?._id ?? ticket.projectId)
            .select('leadId')
            .lean()
        : null
  if (projDoc?.leadId) {
    ids.add(String(projDoc.leadId?._id ?? projDoc.leadId))
  }

  if (includeProfileApprovers) {
    const approvers = await User.find({
      isActive: true,
      $or: [{ role: 'admin' }, { permissions: 'ticket.approve_profile' }],
    })
      .select('_id')
      .lean()
    for (const user of approvers) ids.add(String(user._id))
  }

  if (includeInvoiceApprovers) {
    if (invoiceLeadId) ids.add(String(invoiceLeadId?._id ?? invoiceLeadId))
    const invoiceApprovers = await User.find({
      isActive: true,
      $or: [
        { role: 'admin' },
        { permissions: { $all: ['invoice.update_payment', 'finance.view_all'] } },
      ],
    })
      .select('_id')
      .lean()
    for (const user of invoiceApprovers) ids.add(String(user._id))
  }

  if (excludeUserId) ids.delete(String(excludeUserId))
  if (ids.size === 0) return []
  const validIds = [...ids].filter((id) => mongoose.isValidObjectId(id))
  if (validIds.length === 0) return []
  const activeUsers = await User.find({ _id: { $in: validIds }, isActive: true })
    .select('_id')
    .lean()
  return activeUsers.map((u) => String(u._id))
}

export const listNotifications = async ({
  recipientType,
  recipientId,
  limit = 20,
  before = null,
  unreadOnly = false,
}) => {
  const safeLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20))
  const filter = {
    recipientType,
    recipientId: new mongoose.Types.ObjectId(String(recipientId)),
    ...(unreadOnly ? { readAt: null } : {}),
  }

  if (before && mongoose.isValidObjectId(before)) {
    const cursorDoc = await Notification.findOne({
      _id: before,
      recipientType,
      recipientId,
    })
      .select('createdAt _id')
      .lean()
    if (cursorDoc) {
      filter.$or = [
        { createdAt: { $lt: cursorDoc.createdAt } },
        { createdAt: cursorDoc.createdAt, _id: { $lt: cursorDoc._id } },
      ]
    }
  }

  const [rows, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit + 1)
      .lean(),
    countUnread(recipientType, recipientId),
  ])

  const hasMore = rows.length > safeLimit
  const slice = hasMore ? rows.slice(0, safeLimit) : rows

  return {
    items: slice.map(toNotificationDto),
    unreadCount,
    hasMore,
    nextCursor: hasMore && slice.length > 0 ? String(slice[slice.length - 1]._id) : null,
  }
}

export const markNotificationRead = async ({ id, recipientType, recipientId }) => {
  if (!mongoose.isValidObjectId(id)) return null
  const updated =
    (await Notification.findOneAndUpdate(
      { _id: id, recipientType, recipientId, readAt: null },
      { $set: { readAt: new Date() } },
      { returnDocument: 'after' }
    ).lean()) || (await Notification.findOne({ _id: id, recipientType, recipientId }).lean())
  if (!updated) return null

  const unreadCount = await countUnread(recipientType, recipientId)
  emitToRoom(principalRoom(recipientType, recipientId), 'notification:read', {
    notificationId: String(updated._id),
    readAt: updated.readAt,
    unreadCount,
  })
  return { notification: toNotificationDto(updated), unreadCount }
}

export const markAllNotificationsRead = async ({ recipientType, recipientId }) => {
  const readAt = new Date()
  const result = await Notification.updateMany(
    { recipientType, recipientId, readAt: null },
    { $set: { readAt } }
  )
  emitToRoom(principalRoom(recipientType, recipientId), 'notification:read_all', {
    readAt: readAt.toISOString(),
    unreadCount: 0,
  })
  return { updatedCount: result.modifiedCount, unreadCount: 0 }
}
