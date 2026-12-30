import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import { fail } from '#utils/response.js'
import { requirePermission } from '#middlewares/authMiddleware.js'
import { hasPermission } from '#domain/permissions.js'
import { asyncHandler } from '#utils/asyncHandler.js'
import { toIdString } from '#utils/ids.js'

// Vai trò của một người trong một dự án:
//   ADMIN  : người có quyền project.view_all (admin hệ thống), thấy mọi dự án
//   LEAD   : Kĩ thuật phụ trách dự án (Project.leadId)
//   null   : không liên quan đến dự án
// Dự án không còn danh sách thành viên: thành viên nằm ở Workspace (xem domain/workspaceAccess.js).

// Dùng cho danh sách: trả filter Mongo. Người có project.view_all thấy hết, người khác chỉ thấy dự án mình phụ trách,
// các vai trò khác không thấy dự án nào (họ làm việc trong workspace).
export const getProjectScope = async (user) => {
  if (hasPermission(user, 'project.view_all')) {
    return { filter: {}, memberProjectIds: new Set() }
  }
  return { filter: { leadId: user._id }, memberProjectIds: new Set() }
}

// Vai trò trong từng dự án của danh sách (đã lọc bằng getProjectScope nên thực tế chỉ còn ADMIN / LEAD)
export const roleFromScope = (user, project) => {
  if (hasPermission(user, 'project.view_all')) return 'ADMIN'
  if (project.leadId && toIdString(project.leadId) === String(user._id)) return 'LEAD'
  return null
}

// Middleware cho các route có :id là id dự án.
// allowedRoles mặc định cho mọi người có liên quan; truyền ['ADMIN', 'LEAD'] cho thao tác ghi.
export const requireProjectAccess = (allowedRoles = ['ADMIN', 'LEAD']) =>
  asyncHandler(async (req, res, next) => {
    if (!/^[0-9a-fA-F]{24}$/.test(String(req.params.id || ''))) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    }
    const project = await Project.findOne({ _id: req.params.id, archivedAt: null }).select(
      '_id leadId'
    )
    if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

    let role = null
    if (hasPermission(req.user, 'project.view_all')) {
      role = 'ADMIN'
    } else if (project.leadId && String(project.leadId) === String(req.user._id)) {
      role = 'LEAD'
    }

    // Không liên quan: trả 404 để không lộ việc dự án có tồn tại
    if (!role) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    if (!allowedRoles.includes(role)) {
      return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền thực hiện thao tác này')
    }

    req.projectAccess = { projectId: project._id, role }
    next()
  })

// Thao tác ghi trên dự án: cần quyền project.manage và (project.view_all hoặc là lead của dự án).
// Dùng trực tiếp làm middleware: router.put('/:id', requireProjectManager, handler)
export const requireProjectManager = [
  requirePermission('project.manage'),
  requireProjectAccess(['ADMIN', 'LEAD']),
]

// Vai trò trong dự án có quyền quản lý (xem toàn bộ, sửa, kéo thẻ tự do)
export const isManagerRole = (projectRole) => projectRole === 'ADMIN' || projectRole === 'LEAD'

// Có được quản lý dự án không: có project.manage và (xem được mọi dự án, hoặc là lead của dự án)
export const canManageProject = (user, isLead) =>
  hasPermission(user, 'project.manage') && (hasPermission(user, 'project.view_all') || Boolean(isLead))

// Serializer theo vai trò, dùng danh sách trường được phép (allowlist) thay vì xóa từng trường nhạy cảm,
// để thêm field mới vào model sau này không vô tình lộ ra cho member.
const MEMBER_SERVICE_ITEM_FIELDS = [
  '_id',
  'serviceId',
  'vendorId',
  'packageName',
  'duration',
  'durationUnit',
  'startDate',
  'endDate',
  'status',
]

const pickFields = (source, fields) =>
  Object.fromEntries(fields.filter((f) => f in source).map((f) => [f, source[f]]))

// `data` là object thường (đã toObject/withFinancials). ADMIN và LEAD thấy đầy đủ.
// Nếu muốn LEAD không thấy giá vốn/lợi nhuận thì tách thêm một nhánh ở đây.
export const serializeProject = (data, role) => {
  if (role === 'ADMIN' || role === 'LEAD') return data

  const customer =
    data.customerId && typeof data.customerId === 'object'
      ? { _id: data.customerId._id, fullName: data.customerId.fullName }
      : data.customerId

  return {
    _id: data._id,
    projectName: data.projectName,
    status: data.status,
    leadId: data.leadId,
    customerId: customer,
    serviceItems: (data.serviceItems || []).map((item) =>
      pickFields(item, MEMBER_SERVICE_ITEM_FIELDS)
    ),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  }
}

// Chặn thao tác khi dự án đang ở một trong các trạng thái blockedStatuses.
// Chạy SAU requireProjectAccess (dùng req.projectAccess.projectId).
const requireProjectStatusNotIn = (blockedStatuses, message) =>
  asyncHandler(async (req, res, next) => {
    const projectId = req.projectAccess?.projectId ?? req.params.id
    const project = await Project.findById(projectId).select('status archivedAt').lean()
    if (!project || project.archivedAt) {
      return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
    }
    if (blockedStatuses.includes(project.status)) {
      return fail(res, StatusCodes.BAD_REQUEST, message)
    }
    next()
  })

// Sửa thông tin / tiền của dự án: chỉ khi dự án chưa hoàn thành hoặc hủy (muốn sửa thì mở lại dự án trước)
export const requireProjectOpen = requireProjectStatusNotIn(
  ['COMPLETED', 'CANCELLED'],
  'Dự án đã hoàn thành hoặc hủy, không thể thực hiện thao tác chỉnh sửa. Hãy mở lại dự án trước khi sửa.'
)

// Thêm / gia hạn gói: dự án COMPLETED vẫn được (tên miền, hosting vẫn phải gia hạn sau bàn giao), chỉ chặn dự án đã hủy
export const requireProjectNotCancelled = requireProjectStatusNotIn(
  ['CANCELLED'],
  'Dự án đã hủy, không thể thêm hoặc gia hạn gói dịch vụ'
)
