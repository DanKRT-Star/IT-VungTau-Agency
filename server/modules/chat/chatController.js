import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { getCustomerScope } from '#domain/customerAccess.js'
import { hasPermission } from '#domain/permissions.js'
import { buildSearchRegex, readSearchQuery } from '#utils/pagination.js'
import { fail, ok } from '#utils/response.js'
import Conversation from './Conversation.js'
import { toPortalConversationDto, toStaffConversationDto } from './chatDto.js'
import {
  SUPPORT_POPULATE,
  countUnreadMessages,
  ensureConversationForCustomer,
  listConversationMessages,
  loadAuthorizedConversation,
  markConversationRead,
  sendChatMessage,
} from './chatService.js'

const staffPrincipalOf = (req) => ({
  type: 'user',
  _id: req.user._id,
  id: String(req.user._id),
  displayName: req.user.displayName || req.user.username,
  role: req.user.role,
  permissions: req.user.permissions,
})

const customerPrincipalOf = (req) => ({
  type: 'customer',
  id: String(req.customer._id),
  displayName: req.customer.fullName,
  role: 'customer',
})

// ---- API nội bộ (/api/v1/chat) ----

export const listStaffConversations = asyncHandler(async (req, res) => {
  const search = readSearchQuery(req.query.q)
  if (search.error) return fail(res, StatusCodes.BAD_REQUEST, search.error)

  const conditions = []
  if (!hasPermission(req.user, 'customer.view_all')) {
    conditions.push({ supportStaffIds: req.user._id })
  }
  const regex = buildSearchRegex(search.value)
  if (regex) {
    conditions.push({ $or: [{ fullName: regex }, { phone: regex }, { username: regex }] })
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {}
  const customers = await Customer.find(filter)
    .populate('supportStaffIds', SUPPORT_POPULATE)
    .sort({ updatedAt: -1 })
    .lean()

  const customerIds = customers.map((c) => c._id)
  const conversations =
    customerIds.length > 0
      ? await Conversation.find({ customerId: { $in: customerIds } }).lean()
      : []

  const convByCustomer = new Map(conversations.map((c) => [String(c.customerId), c]))
  const unreadMap = await countUnreadMessages(
    conversations.map((c) => c._id),
    staffPrincipalOf(req)
  )

  const items = customers.map((customer) => {
    const conv = convByCustomer.get(String(customer._id)) || null
    return toStaffConversationDto(conv, customer, conv ? unreadMap.get(String(conv._id)) || 0 : 0)
  })

  // Hội thoại có tin nhắn mới nhất lên đầu
  items.sort((a, b) => {
    const timeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0
    const timeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0
    if (timeA !== timeB) return timeB - timeA
    return a.customer.fullName.localeCompare(b.customer.fullName, 'vi')
  })

  return ok(res, items)
})

export const openOrCreateStaffConversation = asyncHandler(async (req, res) => {
  const { customerId } = req.body ?? {}
  if (!mongoose.isValidObjectId(customerId)) {
    return fail(res, StatusCodes.BAD_REQUEST, 'Mã khách hàng không hợp lệ.')
  }
  const customer = await Customer.findOne({
    _id: customerId,
    ...getCustomerScope(req.user),
  })
    .populate('supportStaffIds', SUPPORT_POPULATE)
    .lean()
  if (!customer) {
    return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng.')
  }

  const conversation = await ensureConversationForCustomer(customer._id)
  const unreadMap = await countUnreadMessages([conversation._id], staffPrincipalOf(req))
  return ok(res, toStaffConversationDto(conversation, customer, unreadMap.get(String(conversation._id)) || 0))
})

export const getStaffMessages = asyncHandler(async (req, res) => {
  const { conversation } = await loadAuthorizedConversation(req.params.id, staffPrincipalOf(req))
  const result = await listConversationMessages({
    conversationId: conversation._id,
    before: req.query.before,
    limit: req.query.limit,
  })
  return ok(res, result)
})

export const postStaffMessage = asyncHandler(async (req, res) => {
  const { message } = await sendChatMessage({
    conversationId: req.params.id,
    principal: staffPrincipalOf(req),
    rawBody: req.body?.body,
  })
  return ok(res, message, StatusCodes.CREATED)
})

export const markStaffConversationRead = asyncHandler(async (req, res) => {
  const result = await markConversationRead({
    conversationId: req.params.id,
    principal: staffPrincipalOf(req),
  })
  return ok(res, result)
})

// ---- API cổng khách hàng (/api/v1/portal/chat) ----

export const getPortalConversation = asyncHandler(async (req, res) => {
  const conversation = await ensureConversationForCustomer(req.customer._id)
  const unreadMap = await countUnreadMessages([conversation._id], customerPrincipalOf(req))
  return ok(
    res,
    toPortalConversationDto(conversation, req.customer, unreadMap.get(String(conversation._id)) || 0)
  )
})

export const getPortalMessages = asyncHandler(async (req, res) => {
  const conversation = await ensureConversationForCustomer(req.customer._id)
  const result = await listConversationMessages({
    conversationId: conversation._id,
    before: req.query.before,
    limit: req.query.limit,
    portal: true,
  })
  return ok(res, result)
})

export const postPortalMessage = asyncHandler(async (req, res) => {
  const conversation = await ensureConversationForCustomer(req.customer._id)
  const { message } = await sendChatMessage({
    conversationId: conversation._id,
    principal: customerPrincipalOf(req),
    rawBody: req.body?.body,
  })
  return ok(res, message, StatusCodes.CREATED)
})

export const markPortalConversationRead = asyncHandler(async (req, res) => {
  const conversation = await ensureConversationForCustomer(req.customer._id)
  const result = await markConversationRead({
    conversationId: conversation._id,
    principal: customerPrincipalOf(req),
  })
  return ok(res, result)
})
