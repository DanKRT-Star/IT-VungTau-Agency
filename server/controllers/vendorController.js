import { StatusCodes } from 'http-status-codes'
import Vendor from '#models/Vendor.js'
import Service from '#models/Service.js'
import Project from '#models/Project.js'
import { fail } from '#utils/response.js'
import { pick } from '#utils/pick.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'

const VENDOR_AUDIT_FIELDS = ['name', 'taxCode', 'address', 'supporterId', 'serviceIds']

const populateVendor = (query) =>
  query.populate('supporterId', 'fullName phone email').populate('serviceIds', 'name code')

// Mã số thuế xác định một doanh nghiệp nên không được trùng giữa các nhà cung cấp
const findDuplicateTaxCodeMessage = async (taxCode, ignoreId = null) => {
  if (typeof taxCode !== 'string' || !taxCode.trim()) return null
  const existing = await Vendor.findOne({
    taxCode: taxCode.trim(),
    ...(ignoreId ? { _id: { $ne: ignoreId } } : {}),
  })
    .select('name')
    .lean()
  return existing ? `Mã số thuế đã được dùng cho nhà cung cấp "${existing.name}".` : null
}

const createVendor = async (req, res, next) => {
  try {
    const payload = pick(req.body, VENDOR_AUDIT_FIELDS)
    const duplicateMessage = await findDuplicateTaxCodeMessage(payload.taxCode)
    if (duplicateMessage) return fail(res, StatusCodes.CONFLICT, duplicateMessage)
    const created = await Vendor.create(payload)
    const vendor = await populateVendor(Vendor.findById(created._id))
    await recordAuditLog({
      req,
      action: 'VENDOR_CREATE',
      targetType: 'Vendor',
      targetId: vendor._id,
      targetName: vendor.name,
      summary: `Tạo nhà cung cấp "${vendor.name}"`,
      details: {
        changes: getAuditChanges(null, vendor, VENDOR_AUDIT_FIELDS),
      },
    })
    return res.status(StatusCodes.CREATED).json({
      success: true,
      data: vendor,
    })
  } catch (error) {
    next(error)
  }
}

const getVendors = async (req, res, next) => {
  try {
    const vendors = await populateVendor(Vendor.find()).sort({ createdAt: -1 })
    return res.status(StatusCodes.OK).json({
      success: true,
      data: vendors,
    })
  } catch (error) {
    next(error)
  }
}

const getVendorById = async (req, res, next) => {
  try {
    const vendor = await populateVendor(Vendor.findById(req.params.id))
    if (!vendor) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
    }
    return res.status(StatusCodes.OK).json({
      success: true,
      data: vendor,
    })
  } catch (error) {
    next(error)
  }
}

const updateVendor = async (req, res, next) => {
  try {
    const payload = pick(req.body, VENDOR_AUDIT_FIELDS)
    if (Object.keys(payload).length === 0) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần cập nhật')
    }

    const previous = await populateVendor(Vendor.findById(req.params.id))
    if (!previous) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
    }
    if (Object.hasOwn(payload, 'taxCode')) {
      const duplicateMessage = await findDuplicateTaxCodeMessage(payload.taxCode, previous._id)
      if (duplicateMessage) return fail(res, StatusCodes.CONFLICT, duplicateMessage)
    }
    const vendor = await populateVendor(
      Vendor.findByIdAndUpdate(req.params.id, payload, {
        new: true,
        runValidators: true,
      })
    )
    if (!vendor) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
    }
    await recordAuditLog({
      req,
      action: 'VENDOR_UPDATE',
      targetType: 'Vendor',
      targetId: vendor._id,
      targetName: vendor.name,
      summary: `Cập nhật nhà cung cấp "${vendor.name}"`,
      details: {
        changes: getAuditChanges(
          previous,
          vendor,
          VENDOR_AUDIT_FIELDS.filter((field) => Object.hasOwn(payload, field))
        ),
      },
    })
    return res.status(StatusCodes.OK).json({
      success: true,
      data: vendor,
    })
  } catch (error) {
    next(error)
  }
}

const deleteVendor = async (req, res, next) => {
  try {
    const vendor = await Vendor.findById(req.params.id)
    if (!vendor) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
    }

    // Không xóa khi còn gói dịch vụ hoặc dự án (kể cả đã lưu trữ) tham chiếu tới nhà cung cấp này
    const [packageServiceCount, projectCount] = await Promise.all([
      Service.countDocuments({ 'packages.vendorId': vendor._id }),
      Project.countDocuments({ 'serviceItems.vendorId': vendor._id }),
    ])
    if (packageServiceCount > 0 || projectCount > 0) {
      const usedBy = [
        packageServiceCount > 0 && `${packageServiceCount} loại dịch vụ có gói của nhà cung cấp này`,
        projectCount > 0 && `${projectCount} dự án`,
      ].filter(Boolean)
      return fail(
        res,
        StatusCodes.CONFLICT,
        `Không thể xóa: nhà cung cấp đang được dùng bởi ${usedBy.join(' và ')}.`
      )
    }

    await vendor.deleteOne()
    await recordAuditLog({
      req,
      action: 'VENDOR_DELETE',
      targetType: 'Vendor',
      targetId: vendor._id,
      targetName: vendor.name,
      summary: `Xóa nhà cung cấp "${vendor.name}"`,
      details: { changes: getAuditChanges(vendor, null, VENDOR_AUDIT_FIELDS) },
    })
    return res.status(StatusCodes.OK).json({
      success: true,
      message: 'Đã xóa nhà cung cấp',
    })
  } catch (error) {
    next(error)
  }
}

export { createVendor, getVendors, getVendorById, updateVendor, deleteVendor }
