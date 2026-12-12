import { StatusCodes } from 'http-status-codes'
import Project from '#models/Project.js'
import ProjectMember from '#models/ProjectMember.js'
import Board from '#models/Board.js'
import { getProjectScope } from '#utils/projectAccess.js'
import { ensureBoard, serializeBoard } from '#utils/board.js'

const sameId = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)

// GET /workspace/boards
// Danh sách bảng của các dự án mà người dùng được phép thấy (cùng phạm vi với GET /projects).
// Chỉ lấy thông tin tối thiểu của dự án: KHÔNG có giá, tài chính, lịch sử.
const listWorkspaceBoards = async (req, res, next) => {
  try {
    const { filter } = await getProjectScope(req.user)

    const projects = await Project.find({ archivedAt: null, ...filter })
      .select('projectName status customerId leadId createdAt')
      .populate('customerId', 'fullName')
      .populate('leadId', 'displayName username')
      .sort({ createdAt: -1 })
      .lean()

    const projectIds = projects.map((project) => project._id)

    const [boards, memberRows] = await Promise.all([
      Board.find({ projectId: { $in: projectIds } }),
      ProjectMember.find({ projectId: { $in: projectIds } })
        .select('projectId userId role')
        .lean(),
    ])

    const boardByProject = new Map(boards.map((board) => [String(board.projectId), board]))

    // Dự án cũ chưa có bảng: tạo bảng mặc định (idempotent, giống GET /projects/:id/board)
    const missing = projects.filter((project) => !boardByProject.has(String(project._id)))
    const created = await Promise.all(
      missing.map((project) => ensureBoard(project._id, req.user._id))
    )
    created.forEach((board) => board && boardByProject.set(String(board.projectId), board))

    // Số thành viên (không tính trùng lead) và vai trò của chính người đang xem trong từng dự án
    const leadOf = new Map(
      projects.map((project) => [String(project._id), project.leadId ? String(project.leadId._id) : null])
    )
    const memberCount = new Map()
    const myMemberRole = new Map()
    for (const row of memberRows) {
      const key = String(row.projectId)
      if (String(row.userId) !== leadOf.get(key)) {
        memberCount.set(key, (memberCount.get(key) || 0) + 1)
      }
      if (sameId(row.userId, req.user._id)) myMemberRole.set(key, row.role)
    }

    const isAdmin = req.user.role === 'admin'

    const data = projects.map((project) => {
      const key = String(project._id)
      const board = boardByProject.get(key)
      const isLead = !!project.leadId && sameId(project.leadId, req.user._id)

      return {
        _id: board?._id ?? null,
        projectId: project._id,
        projectName: project.projectName,
        projectStatus: project.status,
        customerName: project.customerId?.fullName || '',
        lead: project.leadId
          ? {
              _id: project.leadId._id,
              displayName: project.leadId.displayName,
              username: project.leadId.username,
            }
          : null,
        // Lead không có bản ghi ProjectMember nên cộng thêm 1
        memberCount: (memberCount.get(key) || 0) + (project.leadId ? 1 : 0),
        myRole: isLead ? 'LEAD' : isAdmin ? 'ADMIN' : myMemberRole.get(key) || 'MEMBER',
        // Khớp boardRoutes: authorizeRole('admin', 'pm') + (admin hoặc lead của dự án)
        canManage: isAdmin || (isLead && req.user.role === 'pm'),
        columns: board ? serializeBoard(board).columns : [],
        updatedAt: board?.updatedAt ?? null,
      }
    })

    return res.status(StatusCodes.OK).json({ success: true, data })
  } catch (error) {
    next(error)
  }
}

export { listWorkspaceBoards }