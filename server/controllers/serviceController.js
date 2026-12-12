import { StatusCodes } from 'http-status-codes'
import Service from '#models/Service.js'
import Project from '#models/Project.js'
import { fail } from '#utils/response.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'

const VENDOR_FIELDS = 'name taxCode'
const SERVICE_AUDIT_FIELDS = ['name', 'code', 'description', 'packages']
const PACKAGE_AUDIT_FIELDS = [
  'vendorId',
  'packageName',
  'costPrice',
  'sellingPrice',
  'vatRate',
  'unitPeriod',
]

const getPackageUsage = async () => {
  const rows = await Project.aggregate([
    { $unwind: '$serviceItems' },
    {
      $match: {
        'serviceItems.packageId': { $ne: null },
        'serviceItems.status': { $in: ['ACTIVE', 'EXPIRING_SOON'] },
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
    const created = await Service.create(req.body)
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
    const previous = await populateService(Service.findById(req.params.id))
    const service = await populateService(
      Service.findByIdAndUpdate(req.params.id, req.body, {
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
          SERVICE_AUDIT_FIELDS.filter((field) =>
            Object.prototype.hasOwnProperty.call(req.body, field)
          )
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
    const service = await Service.findByIdAndDelete(req.params.id)
    if (!service) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy loại dịch vụ')
    }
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
    service.packages.push(req.body)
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

    const beforePackage = pkg.toObject()
    Object.assign(pkg, req.body)
    const changes = getAuditChanges(
      beforePackage,
      pkg,
      PACKAGE_AUDIT_FIELDS.filter((field) =>
        Object.prototype.hasOwnProperty.call(req.body, field)
      )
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
    const removedPackage = service.packages.id(req.params.packageId)
    if (!removedPackage) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy gói dịch vụ')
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