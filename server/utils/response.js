import { StatusCodes } from 'http-status-codes'

// Mọi phản hồi của API đi qua các hàm này để có chung một khung:
//   thành công: { success: true, ...nội dung }      thất bại: { success: false, message }
//
//   ok(res, data)                 -> { success, data }
//   okPaged(res, data, pagination)-> { success, data, pagination }
//   okMessage(res, message)       -> { success, message }
//   send(res, body)               -> { success, ...body }   (phản hồi có trường riêng: user, accessToken, message + data...)
//   noContent(res)                -> 204 không body
//   fail(res, status, message)    -> { success: false, message }
export const ok = (res, data, status = StatusCodes.OK) =>
  res.status(status).json({ success: true, data })

export const okPaged = (res, data, pagination, status = StatusCodes.OK) =>
  res.status(status).json({ success: true, data, pagination })

export const okMessage = (res, message, status = StatusCodes.OK) =>
  res.status(status).json({ success: true, message })

export const send = (res, body, status = StatusCodes.OK) =>
  res.status(status).json({ success: true, ...body })

export const noContent = (res) => res.status(StatusCodes.NO_CONTENT).end()

export const fail = (res, status, message) => res.status(status).json({ success: false, message })
