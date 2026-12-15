import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import ProjectMember from '#models/ProjectMember.js'
import { fail } from '#utils/response.js'

// Vai trò của một người trong một dự án:
//   ADMIN  : admin hệ thống, thấy và làm mọi thứ
//   LEAD   : PM phụ trách dự án (Project.leadId)
//   MEMBER : được lead mời (ProjectMember.role = MEMBER hoặc VIEWER)
//   null   : không liên quan đến dự án

// Dùng cho danh sách: trả filter Mongo + tập id dự án mà user là member
export const getProjectScope = async (user) => {
  if (user.role === 'admin') {
    return { filter: {}, memberProjectIds: new Set() }
  }
  const rows = await ProjectMember.find({ userId: user._id }).select('projectId').lean()
  const ids = rows.map((r) => r.projectId)
  return {
    filter: { $or: [{ leadId: user._id }, { _id: { $in: ids } }] },
    memberProjectIds: new Set(ids.map(String)),
  }
}

// leadId có thể là ObjectId hoặc document đã populate (populate('leadId') trong projectController)
const idOf = (value) => String(value?._id ?? value ?? '')

// Vai trò trong từng dự án của danh sách (đã lọc bằng getProjectScope nên không có null)
export const roleFromScope = (user, project) => {
  if (user.role === 'admin') return 'ADMIN'
  if (project.leadId && idOf(project.leadId) === String(user._id)) return 'LEAD'
  return 'MEMBER'
}

// Dự án ở các trạng thái này thì bảng công việc (cột, thẻ, task) chỉ được xem, không được sửa.
// Admin mở lại dự án (PATCH /:id/status) để tiếp tục chỉnh sửa.
export const LOCKED_PROJECT_STATUSES = ['COMPLETED', 'CANCELLED']

// Middleware cho các route có :id là id dự án.
// allowedRoles mặc định cho mọi người có liên quan; truyền ['ADMIN', 'LEAD'] cho thao tác ghi.
export const requireProjectAccess =
  (allowedRoles = ['ADMIN', 'LEAD', 'MEMBER']) =>
  async (req, res, next) => {
    try {
      if (!mongoose.isValidObjectId(req.params.id)) {
        return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
      }
      const project = await Project.findOne({ _id: req.params.id, archivedAt: null }).select(
        '_id leadId status'
      )
      if (!project) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')

      let role = null
      if (req.user.role === 'admin') {
        role = 'ADMIN'
      } else if (project.leadId && String(project.leadId) === String(req.user._id)) {
        role = 'LEAD'
      } else {
        const membership = await ProjectMember.exists({
          projectId: project._id,
          userId: req.user._id,
        })
        if (membership) role = 'MEMBER'
      }

      // Không liên quan: trả 404 để không lộ việc dự án có tồn tại
      if (!role) return fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy dự án')
      if (!allowedRoles.includes(role)) {
        return fail(res, StatusCodes.FORBIDDEN, 'Bạn không có quyền thực hiện thao tác này')
      }

      req.projectAccess = { projectId: project._id, role, status: project.status }
      next()
    } catch (error) {
      next(error)
    }
  }

// Đặt SAU requireProjectAccess trên các route ghi của bảng công việc
export const requireProjectOpen = (req, res, next) => {
  const status = req.projectAccess?.status
  if (LOCKED_PROJECT_STATUSES.includes(status)) {
    const label = status === 'COMPLETED' ? 'đã hoàn thành' : 'đã bị hủy'
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Dự án ${label} nên bảng công việc bị khóa. Admin có thể mở lại dự án để tiếp tục chỉnh sửa.`
    )
  }
  next()
}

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