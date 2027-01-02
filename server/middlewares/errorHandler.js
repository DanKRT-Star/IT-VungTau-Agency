import { StatusCodes } from 'http-status-codes'
import logger from '#utils/logger.js'
import { fail } from '#utils/response.js'

// Message mặc định của Mongoose là tiếng Anh ("Path `x` is required."), không trả ra client.
// Chỉ giữ message do mình tự đặt trong schema (vd "CCCD phải gồm 12 chữ số").
const MONGOOSE_DEFAULT_MESSAGE = /^(Path `|`|Cast to |Validator failed)/

const sendError = fail

const getValidationMessage = (error) => {
  const custom = Object.values(error.errors || {})
    .map((item) => item?.message)
    .find((message) => message && !MONGOOSE_DEFAULT_MESSAGE.test(message))
  return custom || 'Dữ liệu không hợp lệ'
}

export const errorHandler = (err, req, res, next) => {
  if (res.headersSent) return next(err)

  if (err.name === 'ValidationError') {
    return sendError(res, StatusCodes.BAD_REQUEST, getValidationMessage(err))
  }
  // Hai người sửa cùng một tài liệu (mảng nhúng) cùng lúc
  if (err.name === 'VersionError') {
    return sendError(
      res,
      StatusCodes.CONFLICT,
      'Dữ liệu vừa được người khác thay đổi, vui lòng tải lại trang'
    )
  }
  if (err.name === 'CastError') {
    return sendError(res, StatusCodes.BAD_REQUEST, 'Dữ liệu không hợp lệ')
  }
  // Vi phạm unique index (username, email, phone, ...)
  if (err.code === 11000) {
    return sendError(res, StatusCodes.CONFLICT, 'Dữ liệu bị trùng với bản ghi đã có')
  }
  // Lỗi từ express.json()
  if (err.type === 'entity.parse.failed') {
    return sendError(res, StatusCodes.BAD_REQUEST, 'Dữ liệu gửi lên không phải JSON hợp lệ')
  }
  if (err.type === 'entity.too.large') {
    return sendError(res, StatusCodes.REQUEST_TOO_LONG, 'Dữ liệu gửi lên quá lớn')
  }

  const candidate = err.statusCode || err.status
  const status =
    Number.isInteger(candidate) && candidate >= 400 && candidate < 600
      ? candidate
      : StatusCodes.INTERNAL_SERVER_ERROR
  if (status >= 500) logger.error(`[Error] ${req.method} ${req.originalUrl}`, err)
  return sendError(res, status, status >= 500 ? 'Lỗi máy chủ. Vui lòng thử lại sau.' : err.message)
}
