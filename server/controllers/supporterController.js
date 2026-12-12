import { StatusCodes } from 'http-status-codes'
import Supporter from '#models/Supporter.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'

const SUPPORTER_AUDIT_FIELDS = ['fullName', 'phone', 'email', 'note']

const createSupporter = async (req, res, next) => {
  try {
    const supporter = await Supporter.create(req.body)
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
    const previous = await Supporter.findById(req.params.id)
    const supporter = await Supporter.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    })
    if (!supporter) {
      return res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        message: 'Không tìm thấy người hỗ trợ',
      })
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
          SUPPORTER_AUDIT_FIELDS.filter((field) =>
            Object.prototype.hasOwnProperty.call(req.body, field)
          )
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
    const supporter = await Supporter.findByIdAndDelete(req.params.id)
    if (!supporter) {
      return res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        message: 'Không tìm thấy người hỗ trợ',
      })
    }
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