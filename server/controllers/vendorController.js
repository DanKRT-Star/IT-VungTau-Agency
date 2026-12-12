import { StatusCodes } from 'http-status-codes'
import Vendor from '#models/Vendor.js'
import { fail } from '#utils/response.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'

const VENDOR_AUDIT_FIELDS = ['name', 'taxCode', 'address', 'supporterId', 'serviceIds']

const populateVendor = (query) =>
  query.populate('supporterId', 'fullName phone email').populate('serviceIds', 'name code')

const createVendor = async (req, res, next) => {
  try {
    const created = await Vendor.create(req.body)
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
    const previous = await populateVendor(Vendor.findById(req.params.id))
    const vendor = await populateVendor(
      Vendor.findByIdAndUpdate(req.params.id, req.body, {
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
          VENDOR_AUDIT_FIELDS.filter((field) =>
            Object.prototype.hasOwnProperty.call(req.body, field)
          )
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
    const vendor = await Vendor.findByIdAndDelete(req.params.id)
    if (!vendor) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy nhà cung cấp')
    }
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