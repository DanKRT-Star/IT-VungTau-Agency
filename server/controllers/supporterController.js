import { StatusCodes } from 'http-status-codes'
import Supporter from '#models/Supporter.js'
import Vendor from '#models/Vendor.js'
import { fail } from '#utils/response.js'
import { pick } from '#utils/pick.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'

const SUPPORTER_AUDIT_FIELDS = ['fullName', 'phone', 'email', 'note']
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Email không bắt buộc: để trống thì bỏ qua, có nhập thì phải đúng định dạng
const validateOptionalEmail = (payload) => {
  if (!Object.hasOwn(payload, 'email')) return null
  if (payload.email == null || payload.email === '') {
    payload.email = ''
    return null
  }
  if (typeof payload.email !== 'string' || !EMAIL_PATTERN.test(payload.email.trim())) {
    return 'Email không hợp lệ'
  }
  return null
}

const createSupporter = async (req, res, next) => {
  try {
    const payload = pick(req.body, SUPPORTER_AUDIT_FIELDS)
    const emailError = validateOptionalEmail(payload)
    if (emailError) return fail(res, StatusCodes.BAD_REQUEST, emailError)
    const supporter = await Supporter.create(payload)
    await recordAuditLog({
      req,
      action: 'SUPPORTER_CREATE',
      targetType: 'Supporter',
      targetId: supporter._id,
      targetName: supporter.fullName,
      summary: `Tạo người hỗ trợ "${supporter.fullName}"`,
      details: { changes: getAuditChanges(null, supporter, SUPPORTER_AUDIT_FIELDS) },
    })
    return res.status(StatusCodes.CREATED).json({
      success: true,
      data: supporter,
    })
  } catch (error) {
    next(error)
  }
}

const getSupporters = async (req, res, next) => {
  try {
    const supporters = await Supporter.find().sort({ createdAt: -1 })
    return res.status(StatusCodes.OK).json({
      success: true,
      data: supporters,
    })
  } catch (error) {
    next(error)
  }
}

const updateSupporter = async (req, res, next) => {
  try {
    const payload = pick(req.body, SUPPORTER_AUDIT_FIELDS)
    if (Object.keys(payload).length === 0) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần cập nhật')
    }

    const emailError = validateOptionalEmail(payload)
    if (emailError) return fail(res, StatusCodes.BAD_REQUEST, emailError)

    const previous = await Supporter.findById(req.params.id)
    if (!previous) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy người hỗ trợ')
    }
    const supporter = await Supporter.findByIdAndUpdate(req.params.id, payload, {
      new: true,
      runValidators: true,
    })
    if (!supporter) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy người hỗ trợ')
    }
    await recordAuditLog({
      req,
      action: 'SUPPORTER_UPDATE',
      targetType: 'Supporter',
      targetId: supporter._id,
      targetName: supporter.fullName,
      summary: `Cập nhật người hỗ trợ "${supporter.fullName}"`,
      details: {
        changes: getAuditChanges(
          previous,
          supporter,
          SUPPORTER_AUDIT_FIELDS.filter((field) => Object.hasOwn(payload, field))
        ),
      },
    })
    return res.status(StatusCodes.OK).json({
      success: true,
      data: supporter,
    })
  } catch (error) {
    next(error)
  }
}

const deleteSupporter = async (req, res, next) => {
  try {
    const supporter = await Supporter.findById(req.params.id)
    if (!supporter) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy người hỗ trợ')
    }

    // Không xóa khi còn nhà cung cấp đang gắn với người này
    const vendorCount = await Vendor.countDocuments({ supporterId: supporter._id })
    if (vendorCount > 0) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        `Không thể xóa: người hỗ trợ đang phụ trách ${vendorCount} nhà cung cấp. Hãy đổi người hỗ trợ của các nhà cung cấp này trước.`
      )
    }

    await supporter.deleteOne()
    await recordAuditLog({
      req,
      action: 'SUPPORTER_DELETE',
      targetType: 'Supporter',
      targetId: supporter._id,
      targetName: supporter.fullName,
      summary: `Xóa người hỗ trợ "${supporter.fullName}"`,
      details: { changes: getAuditChanges(supporter, null, SUPPORTER_AUDIT_FIELDS) },
    })
    return res.status(StatusCodes.OK).json({
      success: true,
      message: 'Đã xóa người hỗ trợ',
    })
  } catch (error) {
    next(error)
  }
}

export { createSupporter, getSupporters, updateSupporter, deleteSupporter }
