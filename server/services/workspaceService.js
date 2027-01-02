import Workspace from '#models/Workspace.js'
import User from '#models/User.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import CardComment from '#models/CardComment.js'
import { ensureBoard } from '#domain/board.js'
import { canManageWorkspace } from '#domain/workspaceAccess.js'

// Hàm dùng chung cho các controller của workspace và cho phía dự án (tạo dự án kèm workspace...).

// Chỉ lấy thông tin tối thiểu của dự án liên kết: KHÔNG có giá, tài chính, lịch sử
export const LINKED_PROJECT_SELECT = 'projectName status deadline customerId archivedAt'

// Dùng với .populate(): lấy dự án liên kết kèm tên khách hàng
export const linkedProjectPopulate = {
  path: 'projectId',
  select: LINKED_PROJECT_SELECT,
  populate: { path: 'customerId', select: 'fullName' },
}

// `project` là dự án đã populate (hoặc null). Dự án đã lưu trữ coi như không còn liên kết.
export const serializeLinkedProject = (project) => {
  if (!project || typeof project !== 'object' || !project.projectName || project.archivedAt) {
    return null
  }
  return {
    _id: project._id,
    projectName: project.projectName,
    status: project.status,
    deadline: project.deadline ?? null,
    customerName: project.customerId?.fullName || '',
  }
}

// Đóng khoảng liên kết dự án đang mở (tạo bản ghi cũ nếu workspace trước đây chưa có lịch sử)
export const closeWorkspaceProjectLink = (workspace, now = new Date()) => {
  const history = Array.isArray(workspace.projectLinkHistory)
    ? workspace.projectLinkHistory
    : (workspace.projectLinkHistory = [])
  const currentProjectId = workspace.projectId
  let closedOpen = false
  for (const entry of history) {
    if (!entry.unlinkedAt) {
      entry.unlinkedAt = now
      closedOpen = true
    }
  }
  if (!closedOpen && currentProjectId) {
    history.push({
      projectId: currentProjectId,
      linkedAt: workspace.createdAt || now,
      unlinkedAt: now,
    })
  }
  if (currentProjectId) {
    workspace.formerProjectId = currentProjectId
  }
}

export const openWorkspaceProjectLink = (workspace, nextProjectId, now = new Date()) => {
  if (!Array.isArray(workspace.projectLinkHistory)) workspace.projectLinkHistory = []
  workspace.projectLinkHistory.push({
    projectId: nextProjectId,
    linkedAt: now,
    unlinkedAt: null,
  })
}

// Tạo workspace + (tùy chọn) lead + bảng mặc định. Không dùng transaction nên tự dọn nếu lỗi giữa chừng.
export const createWorkspaceWithLead = async ({
  name,
  description = '',
  projectId = null,
  leadId = null,
  createdBy = null,
}) => {
  const now = new Date()
  const workspace = await Workspace.create({
    name,
    description,
    projectId,
    createdBy,
    projectLinkHistory: projectId ? [{ projectId, linkedAt: now, unlinkedAt: null }] : [],
  })
  try {
    if (leadId) {
      await WorkspaceMember.create({
        workspaceId: workspace._id,
        userId: leadId,
        role: 'LEAD',
        addedBy: createdBy,
      })
    }
    await ensureBoard(workspace._id, createdBy)
  } catch (error) {
    await Promise.all([
      WorkspaceMember.deleteMany({ workspaceId: workspace._id }),
      Board.deleteMany({ workspaceId: workspace._id }),
      Workspace.deleteOne({ _id: workspace._id }),
    ])
    throw error
  }
  return workspace
}

export const getWorkspaceMembersList = async (workspaceId, { includeEmail = true } = {}) => {
  const rows = await WorkspaceMember.find({ workspaceId })
    .populate('userId', 'displayName username email role isActive')
    .sort({ createdAt: 1 })
    .lean()

  if (!includeEmail) {
    for (const row of rows) if (row.userId) delete row.userId.email
  }

  return rows.map((row) => ({
    _id: row._id,
    role: row.role,
    createdAt: row.createdAt,
    user: row.userId,
  }))
}

// Kĩ thuật phụ trách dự án phải vào được workspace liên kết: thêm (hoặc nâng) thành Lead
export const ensureProjectLeadMember = async (workspaceId, leadId, actorId = null) => {
  if (!leadId || !(await User.exists({ _id: leadId, isActive: true, permissions: 'project.lead' }))) return
  await WorkspaceMember.updateOne(
    { workspaceId, userId: leadId },
    { $set: { role: 'LEAD' }, $setOnInsert: { addedBy: actorId } },
    { upsert: true }
  )
}

// Workspace đang liên kết với dự án (null nếu chưa có). Dùng cho GET /projects/:id
export const getLinkedWorkspace = (projectId) =>
  Workspace.findOne({ projectId, archivedAt: null }).select('name').lean()

// Gỡ liên kết mọi workspace khỏi dự án (gọi khi lưu trữ / xóa dự án)
export const detachWorkspacesFromProject = async (projectId, session = null) => {
  const query = Workspace.find({ projectId })
  if (session) query.session(session)
  const workspaces = await query
  const now = new Date()
  for (const workspace of workspaces) {
    closeWorkspaceProjectLink(workspace, now)
    workspace.projectId = null
    await workspace.save(session ? { session } : undefined)
  }
}

// Thẻ có công việc đã hoàn thành (cả thẻ hoặc ÍT NHẤT MỘT task).
// Phải dùng $elemMatch: 'tasks.completedAt': { $ne: null } chỉ khớp khi KHÔNG task nào còn null.
export const completedWorkFilter = (workspaceId) => ({
  workspaceId,
  $or: [
    { completedAt: { $ne: null } },
    { tasks: { $elemMatch: { completedAt: { $ne: null } } } },
    { 'archivedTasks.0': { $exists: true } },
  ],
})

// Xóa workspace cùng bảng, thẻ, bình luận, thành viên.
// Nếu có thẻ đã có công việc hoàn thành thì giữ các thẻ đó (và bảng) ở dạng lưu trữ cho KPI.
export const deleteWorkspaceCascade = async (workspaceId, session = null) => {
  const opts = session ? { session } : {}

  // Khóa nguyên tử workspace (chưa lưu trữ) và Board để không đua với createCard/moveCard/delete song song
  const workspace = await Workspace.findOneAndUpdate(
    { _id: workspaceId, archivedAt: null },
    { $inc: { __v: 1 } },
    { ...opts, returnDocument: 'after' }
  )
  if (!workspace) {
    throw Object.assign(new Error('Không tìm thấy workspace'), { statusCode: 404 })
  }
  await Board.findOneAndUpdate({ workspaceId }, { $inc: { __v: 1 } }, opts)

  // Thẻ đã có công việc hoàn thành là dữ liệu KPI: lưu trữ thay vì xóa
  const kept = await Card.find(completedWorkFilter(workspaceId))
    .setOptions({ withArchived: true })
    .select('_id')
    .session(session)
    .lean()
  const keptIds = kept.map((card) => card._id)

  await CardComment.deleteMany({ workspaceId, cardId: { $nin: keptIds } }, opts)
  await Card.deleteMany({ workspaceId, _id: { $nin: keptIds } }, opts)
  await WorkspaceMember.deleteMany({ workspaceId }, opts)

  if (keptIds.length === 0) {
    await Board.deleteMany({ workspaceId }, opts)
    await Workspace.deleteOne({ _id: workspaceId, archivedAt: null }, opts)
    return
  }
  const now = new Date()
  await Card.updateMany(
    { _id: { $in: keptIds }, archivedAt: null },
    { $set: { archivedAt: now } },
    { ...opts, timestamps: false }
  )
  closeWorkspaceProjectLink(workspace, now)
  workspace.projectId = null
  workspace.archivedAt = now
  await workspace.save(opts)
}

// Thông tin workspace + danh sách thành viên cho một người xem cụ thể
export const loadWorkspaceMeta = async (workspaceId, user, role) => {
  const [workspace, memberRows] = await Promise.all([
    Workspace.findById(workspaceId).populate(linkedProjectPopulate).lean(),
    WorkspaceMember.find({ workspaceId })
      .populate('userId', 'displayName username role isActive')
      .sort({ createdAt: 1 })
      .lean(),
  ])
  if (!workspace) return null

  const members = memberRows
    .filter((row) => row.userId && row.userId.isActive !== false)
    .map((row) => ({
      memberId: String(row._id),
      userId: String(row.userId._id),
      displayName: row.userId.displayName,
      username: row.userId.username,
      role: row.role,
    }))

  const leadRow = members.find((member) => member.role === 'LEAD')

  return {
    _id: workspace._id,
    name: workspace.name,
    description: workspace.description || '',
    project: serializeLinkedProject(workspace.projectId),
    lead: leadRow
      ? { _id: leadRow.userId, displayName: leadRow.displayName, username: leadRow.username }
      : null,
    memberCount: members.length,
    myRole: role,
    canManage: canManageWorkspace(user, role),
    createdAt: workspace.createdAt,
    updatedAt: workspace.updatedAt,
    members,
  }
}
