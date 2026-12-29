import { StatusCodes } from 'http-status-codes'
import { asyncHandler } from '#utils/asyncHandler.js'
import { fail, ok } from '#utils/response.js'
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notificationService.js'

const principalOf = (req) =>
  req.customer
    ? { recipientType: 'customer', recipientId: req.customer._id }
    : { recipientType: 'user', recipientId: req.user._id }

export const getMyNotifications = asyncHandler(async (req, res) => {
  const result = await listNotifications({
    ...principalOf(req),
    limit: req.query.limit,
    before: req.query.before,
    unreadOnly: req.query.unreadOnly === 'true',
  })
  return ok(res, result)
})

export const readMyNotification = asyncHandler(async (req, res) => {
  const result = await markNotificationRead({
    id: req.params.id,
    ...principalOf(req),
  })
  if (!result) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy thông báo.')
  return ok(res, result)
})

export const readAllMyNotifications = asyncHandler(async (req, res) => {
  const result = await markAllNotificationsRead(principalOf(req))
  return ok(res, result)
})
