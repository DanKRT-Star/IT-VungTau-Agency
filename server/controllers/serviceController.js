import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Service from '#models/Service.js'
import Vendor from '#models/Vendor.js'
import Project from '#models/Project.js'
import { fail } from '#utils/response.js'
import { pick } from '#utils/pick.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'

const VENDOR_FIELDS = 'name taxCode'
const SERVICE_AUDIT_FIELDS = ['name', 'code', 'description', 'packages']
// Gói dịch vụ chỉ được thêm / sửa / xóa qua các endpoint /packages riêng,
// để không ghi đè cả mảng làm mất _id mà dự án đang tham chiếu (packageId).
const SERVICE_EDITABLE_FIELDS = ['name', 'code', 'description']
const PACKAGE_AUDIT_FIELDS = [
  'vendorId',
  'packageName',
  'costPrice',
  'sellingPrice',
  'vatRate',
  'unitPeriod',
]
const IN_USE_ITEM_STATUSES = ['ACTIVE', 'EXPIRING_SOON']

const sanitizePackage = (rawPackage) => pick(rawPackage, PACKAGE_AUDIT_FIELDS)

const normalizeText = (value) => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
const idString = (value) => String(value?._id ?? value ?? '')

// Hai gói được coi là trùng khi cùng nhà cung cấp và cùng tên gói (không phân biệt hoa/thường, khoảng trắng thừa)
const isSamePackage = (a, b) =>
  !!a.vendorId &&
  !!b.vendorId &&
  idString(a.vendorId) === idString(b.vendorId) &&
  normalizeText(a.packageName) !== '' &&
  normalizeText(a.packageName) === normalizeText(b.packageName)

const findDuplicatePackage = (packages, candidate, ignoreId = null) =>
  packages.find(
    (pkg) =>
      (!ignoreId || idString(pkg._id) !== idString(ignoreId)) && isSamePackage(pkg, candidate)
  )

const duplicatePackageMessage = (candidate, serviceName) =>
  `Gói "${String(candidate.packageName).trim()}" của nhà cung cấp này đã tồn tại trong loại dịch vụ "${serviceName}".`

const normalizeCode = (value) => (typeof value === 'string' ? value.trim().toUpperCase() : '')

const findDuplicateCodeMessage = async (code, ignoreId = null) => {
  const normalized = normalizeCode(code)
  if (!normalized) return null
  const existing = await Service.findOne({
    code: normalized,
    ...(ignoreId ? { _id: { $ne: ignoreId } } : {}),
  })
    .select('name')
    .lean()
  return existing ? `Mã dịch vụ "${normalized}" đã được dùng cho loại dịch vụ "${existing.name}".` : null
}

const getPackageUsage = async () => {
  const rows = await Project.aggregate([
    // Dự án đã lưu trữ (xóa mềm) không còn được tính là đang dùng gói
    { $match: { archivedAt: null } },
    { $unwind: '$serviceItems' },
    {
      $match: {
        'serviceItems.packageId': { $ne: null },
        'serviceItems.status': { $in: IN_USE_ITEM_STATUSES },
      },
    },
    {
      $group: {
        _id: '$serviceItems.packageId',
        projects: { $addToSet: '$_id' },
      },
    },
    { $project: { projectCount: { $size: '$projects' } } },
  ])
  return new Map(rows.map((r) => [String(r._id), r.projectCount]))
}

// Số dự án (chưa lưu trữ) đang có gói này ở trạng thái đang dùng, cùng tiêu chí với getPackageUsage
const countProjectsUsingPackage = (packageId) =>
  Project.countDocuments({
    archivedAt: null,
    serviceItems: {
      $elemMatch: {
        packageId: new mongoose.Types.ObjectId(packageId),
        status: { $in: IN_USE_ITEM_STATUSES },
      },
    },
  })

const withUsage = (service, usage) => ({
  ...service,
  packages: (service.packages || []).map((pkg) => ({
    ...pkg,
    activeProjectCount: usage.get(String(pkg._id)) || 0,
  })),
})

const populateService = (query) => query.populate('packages.vendorId', VENDOR_FIELDS)

const createService = async (req, res, next) => {
  try {
    const payload = pick(req.body, SERVICE_EDITABLE_FIELDS)
    if (Array.isArray(req.body?.packages)) {
      payload.packages = req.body.packages.map(sanitizePackage)
    }
    const codeMessage = await findDuplicateCodeMessage(payload.code)
    if (codeMessage) return fail(res, StatusCodes.CONFLICT, codeMessage)
    if (Array.isArray(payload.packages)) {
      const seen = []
      for (const pkg of payload.packages) {
        if (findDuplicatePackage(seen, pkg)) {
          return fail(
            res,
            StatusCodes.CONFLICT,
            duplicatePackageMessage(pkg, String(payload.name ?? '').trim())
          )
        }
        seen.push(pkg)
      }
    }
    const created = await Service.create(payload)
    const service = await populateService(Service.findById(created._id))
    await recordAuditLog({
      req,
      action: 'SERVICE_CREATE',
      targetType: 'Service',
      targetId: service._id,
      targetName: service.name,
      summary: `Tạo loại dịch vụ "${service.name}"`,
      details: { changes: getAuditChanges(null, service, SERVICE_AUDIT_FIELDS) },
    })
    return res.status(StatusCodes.CREATED).json({
      success: true,
      data: service,
    })
  } catch (error) {
    next(error)
  }
}

const getServices = async (req, res, next) => {
  try {
    const [services, usage] = await Promise.all([
      populateService(Service.find()).sort({ createdAt: -1 }).lean(),
      getPackageUsage(),
    ])
    return res.status(StatusCodes.OK).json({
      success: true,
      data: services.map((s) => withUsage(s, usage)),
    })
  } catch (error) {
    next(error)
  }
}

const updateService = async (req, res, next) => {
  try {
    const payload = pick(req.body, SERVICE_EDITABLE_FIELDS)
    if (Object.keys(payload).length === 0) {
      return fail(
        res,
        StatusCodes.BAD_REQUEST,
        'Vui lòng cung cấp thông tin cần cập nhật (gói dịch vụ được quản lý riêng)'
      )
    }

    const previous = await populateService(Service.findById(req.params.id))
    if (!previous) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
    }
    if (Object.hasOwn(payload, 'code')) {
      const codeMessage = await findDuplicateCodeMessage(payload.code, previous._id)
      if (codeMessage) return fail(res, StatusCodes.CONFLICT, codeMessage)
    }
    const service = await populateService(
      Service.findByIdAndUpdate(req.params.id, payload, {
        new: true,
        runValidators: true,
      })
    )
    if (!service) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
    }
    await recordAuditLog({
      req,
      action: 'SERVICE_UPDATE',
      targetType: 'Service',
      targetId: service._id,
      targetName: service.name,
      summary: `Cập nhật loại dịch vụ "${service.name}"`,
      details: {
        changes: getAuditChanges(
          previous,
          service,
          SERVICE_EDITABLE_FIELDS.filter((field) => Object.hasOwn(payload, field))
        ),
      },
    })
    return res.status(StatusCodes.OK).json({
      success: true,
      data: service,
    })
  } catch (error) {
    next(error)
  }
}

const deleteService = async (req, res, next) => {
  try {
    const service = await Service.findById(req.params.id)
    if (!service) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
    }

    // Không xóa khi còn dự án (kể cả đã lưu trữ) dùng loại dịch vụ này
    const projectCount = await Project.countDocuments({ 'serviceItems.serviceId': service._id })
    if (projectCount > 0) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        `Không thể xóa: loại dịch vụ đang được dùng trong ${projectCount} dự án.`
      )
    }

    await service.deleteOne()
    // Gỡ loại dịch vụ khỏi danh sách dịch vụ của các nhà cung cấp để không còn tham chiếu treo
    await Vendor.updateMany({ serviceIds: service._id }, { $pull: { serviceIds: service._id } })

    await recordAuditLog({
      req,
      action: 'SERVICE_DELETE',
      targetType: 'Service',
      targetId: service._id,
      targetName: service.name,
      summary: `Xóa loại dịch vụ "${service.name}"`,
      details: { changes: getAuditChanges(service, null, SERVICE_AUDIT_FIELDS) },
    })
    return res.status(StatusCodes.OK).json({
      success: true,
      message: 'Đã xóa loại dịch vụ',
    })
  } catch (error) {
    next(error)
  }
}

const addServicePackage = async (req, res, next) => {
  try {
    const service = await Service.findById(req.params.id)
    if (!service) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
    }
    const newPackage = sanitizePackage(req.body)
    if (findDuplicatePackage(service.packages, newPackage)) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        duplicatePackageMessage(newPackage, service.name)
      )
    }
    service.packages.push(newPackage)
    await service.save()
    const addedPackage = service.packages[service.packages.length - 1]
    await service.populate('packages.vendorId', VENDOR_FIELDS)
    await recordAuditLog({
      req,
      action: 'SERVICE_PACKAGE_ADD',
      targetType: 'Service',
      targetId: service._id,
      targetName: `${service.name} / ${addedPackage.packageName}`,
      summary: `Thêm gói dịch vụ "${addedPackage.packageName}"`,
      details: {
        packageId: addedPackage._id,
        serviceId: service._id,
        changes: getAuditChanges(null, addedPackage, PACKAGE_AUDIT_FIELDS),
      },
    })
    return res.status(StatusCodes.CREATED).json({
      success: true,
      data: service,
    })
  } catch (error) {
    next(error)
  }
}

const updateServicePackage = async (req, res, next) => {
  try {
    const service = await Service.findById(req.params.id)
    if (!service) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
    }

    const pkg = service.packages.id(req.params.packageId)
    if (!pkg) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ')
    }

    const payload = sanitizePackage(req.body)
    if (Object.keys(payload).length === 0) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Vui lòng cung cấp thông tin cần cập nhật')
    }

    if (Object.hasOwn(payload, 'vendorId') || Object.hasOwn(payload, 'packageName')) {
      const nextPackage = {
        vendorId: payload.vendorId ?? pkg.vendorId,
        packageName: payload.packageName ?? pkg.packageName,
      }
      if (findDuplicatePackage(service.packages, nextPackage, pkg._id)) {
        return fail(
          res,
          StatusCodes.CONFLICT,
          duplicatePackageMessage(nextPackage, service.name)
        )
      }
    }

    const beforePackage = pkg.toObject()
    pkg.set(payload)
    const changes = getAuditChanges(
      beforePackage,
      pkg,
      PACKAGE_AUDIT_FIELDS.filter((field) => Object.hasOwn(payload, field))
    )
    await service.save()
    await service.populate('packages.vendorId', VENDOR_FIELDS)
    await recordAuditLog({
      req,
      action: 'SERVICE_PACKAGE_UPDATE',
      targetType: 'Service',
      targetId: service._id,
      targetName: `${service.name} / ${pkg.packageName}`,
      summary: `Cập nhật gói dịch vụ "${pkg.packageName}"`,
      details: { packageId: pkg._id, serviceId: service._id, changes },
    })

    return res.status(StatusCodes.OK).json({
      success: true,
      data: service,
    })
  } catch (error) {
    next(error)
  }
}

const removeServicePackage = async (req, res, next) => {
  try {
    const service = await Service.findById(req.params.id)
    if (!service) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
    }
    if (!mongoose.isValidObjectId(req.params.packageId)) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ')
    }
    const removedPackage = service.packages.id(req.params.packageId)
    if (!removedPackage) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ')
    }

    // Không xóa gói đang được dự án sử dụng
    const usingCount = await countProjectsUsingPackage(removedPackage._id)
    if (usingCount > 0) {
      return fail(
        res,
        StatusCodes.CONFLICT,
        `Không thể xóa: gói "${removedPackage.packageName}" đang được dùng trong ${usingCount} dự án.`
      )
    }

    service.packages = service.packages.filter(
      (pkg) => pkg._id.toString() !== req.params.packageId
    )
    await service.save()
    await service.populate('packages.vendorId', VENDOR_FIELDS)
    await recordAuditLog({
      req,
      action: 'SERVICE_PACKAGE_REMOVE',
      targetType: 'Service',
      targetId: service._id,
      targetName: `${service.name} / ${removedPackage.packageName}`,
      summary: `Xóa gói dịch vụ "${removedPackage.packageName}"`,
      details: {
        packageId: removedPackage._id,
        serviceId: service._id,
        changes: getAuditChanges(removedPackage, null, PACKAGE_AUDIT_FIELDS),
      },
    })
    return res.status(StatusCodes.OK).json({
      success: true,
      data: service,
    })
  } catch (error) {
    next(error)
  }
}

export {
  createService,
  getServices,
  updateService,
  deleteService,
  addServicePackage,
  updateServicePackage,
  removeServicePackage,
}
