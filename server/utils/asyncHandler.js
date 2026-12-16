import { StatusCodes } from 'http-status-codes'
import { fail } from '#utils/response.js'

// Bọc handler async: lỗi tự chuyển sang error handler, khỏi viết try/catch + next(error) ở từng hàm.
// conflictMessage: nếu có, lỗi ghi đồng thời (Mongoose VersionError) trả 409 kèm thông báo này.
export const asyncHandler =
  (handler, { conflictMessage } = {}) =>
  async (req, res, next) => {
    try {
      await handler(req, res, next)
    } catch (error) {
      if (conflictMessage && error?.name === 'VersionError') {
        return fail(res, StatusCodes.CONFLICT, conflictMessage)
      }
      next(error)
    }
  }
