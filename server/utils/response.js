import { StatusCodes } from 'http-status-codes'

// Định dạng phản hồi chung: { success, data } hoặc { success, message }.
// Phản hồi có thêm trường riêng (vd user, periods) thì tự viết res.status(...).json(...).
export const ok = (res, data, status = StatusCodes.OK) =>
  res.status(status).json({ success: true, data })

export const okMessage = (res, message, status = StatusCodes.OK) =>
  res.status(status).json({ success: true, message })

export const fail = (res, status, message) => res.status(status).json({ success: false, message })
