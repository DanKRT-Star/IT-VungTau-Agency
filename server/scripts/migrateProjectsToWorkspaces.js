// Chuyển dữ liệu cũ (board / thẻ / thành viên gắn với dự án) sang workspace.
//
// Chạy MỘT LẦN, TRƯỚC KHI deploy code mới (code mới khai báo unique index workspaceId trên boards,
// nếu boards cũ chưa có workspaceId thì không build được index):
//   node --env-file=.env src/scripts/migrateProjectsToWorkspaces.js --dry-run   # chỉ đếm, không ghi
//   node --env-file=.env src/scripts/migrateProjectsToWorkspaces.js             # chạy thật
//
// An toàn khi chạy lại (idempotent). KHÔNG xóa gì: ProjectMember và trường projectId cũ được giữ
// lại để bạn kiểm tra / rollback; cách dọn sau cùng nằm ở cuối file MIGRATION.md.
// Cần chỉnh phần kết nối DB bên dưới nếu app của bạn dùng biến môi trường khác.
import mongoose from 'mongoose'
import Project from '#models/Project.js'
import ProjectMember from '#models/ProjectMember.js'
import User from '#models/User.js'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Board from '#models/Board.js'
import Card from '#models/Card.js'
import CardComment from '#models/CardComment.js'

const DRY_RUN = process.argv.includes('--dry-run')
const log = (...args) => console.log(DRY_RUN ? '[dry-run]' : '[migrate]', ...args)

const uri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.DATABASE_URL
if (!uri) {
  console.error('Thiếu biến môi trường MONGODB_URI (hoặc MONGO_URI / DATABASE_URL)')
  process.exit(1)
}

const stats = { workspaces: 0, existingWorkspaces: 0, members: 0, boards: 0, cards: 0, comments: 0 }

const migrateProject = async (project, adminIds) => {
  let workspace = await Workspace.findOne({ projectId: project._id }).lean()
  if (workspace) {
    stats.existingWorkspaces += 1
  } else {
    stats.workspaces += 1
    if (!DRY_RUN) {
      // upsert để hai lần chạy song song cũng không tạo trùng (unique partial index trên projectId)
      workspace = await Workspace.findOneAndUpdate(
        { projectId: project._id },
        {
          $setOnInsert: {
            name: String(project.projectName || 'Workspace').slice(0, 100),
            description: '',
            createdBy: project.leadId ?? null,
            archivedAt: project.archivedAt ?? null,
          },
        },
        { upsert: true, new: true, lean: true }
      )
    }
  }
  const workspaceId = workspace?._id

  // Thành viên: ProjectMember -> WorkspaceMember, lead -> LEAD
  const rows = await ProjectMember.find({ projectId: project._id }).lean()
  const ops = []
  for (const row of rows) {
    if (adminIds.has(String(row.userId))) continue
    ops.push({
      updateOne: {
        filter: { workspaceId, userId: row.userId },
        update: {
          $setOnInsert: {
            role: row.role === 'VIEWER' ? 'VIEWER' : 'MEMBER',
            addedBy: row.invitedBy ?? null,
          },
        },
        upsert: true,
      },
    })
  }
  if (project.leadId && !adminIds.has(String(project.leadId))) {
    ops.push({
      updateOne: {
        filter: { workspaceId, userId: project.leadId },
        update: { $set: { role: 'LEAD' }, $setOnInsert: { addedBy: null } },
        upsert: true,
      },
    })
  }
  stats.members += ops.length
  if (!DRY_RUN && workspaceId && ops.length > 0) await WorkspaceMember.bulkWrite(ops)

  // Board / Card / CardComment: dùng collection gốc vì schema mới không còn trường projectId
  // (filter theo trường lạ qua Mongoose có thể bị bỏ qua và khớp nhầm mọi tài liệu).
  for (const [key, Model] of [
    ['boards', Board],
    ['cards', Card],
    ['comments', CardComment],
  ]) {
    const filter = { projectId: project._id, workspaceId: { $exists: false } }
    if (DRY_RUN || !workspaceId) {
      stats[key] += await Model.collection.countDocuments(filter)
    } else {
      const result = await Model.collection.updateMany(filter, { $set: { workspaceId } })
      stats[key] += result.modifiedCount
    }
  }
}

const main = async () => {
  await mongoose.connect(uri)
  log('Đã kết nối DB')

  const projects = await Project.find({}).select('projectName leadId archivedAt').lean()
  const adminIds = new Set(
    (await User.find({ role: 'admin' }).select('_id').lean()).map((user) => String(user._id))
  )
  log(`Số dự án: ${projects.length}`)

  for (const project of projects) await migrateProject(project, adminIds)

  // Bản ghi mồ côi (dự án đã bị xóa cứng khỏi DB): không có workspace để gắn
  const orphans = {
    boards: await Board.collection.countDocuments({ workspaceId: { $exists: false } }),
    cards: await Card.collection.countDocuments({ workspaceId: { $exists: false } }),
    comments: await CardComment.collection.countDocuments({ workspaceId: { $exists: false } }),
  }

  log('Kết quả:', stats)
  log('Chưa có workspaceId (mồ côi):', orphans)

  if (!DRY_RUN) {
    // syncIndexes: tạo index mới và bỏ index cũ không còn trong schema
    // (gồm unique projectId_1 trên boards, nếu còn thì Board thứ hai không có projectId sẽ bị trùng null)
    await Promise.all([
      Workspace.syncIndexes(),
      WorkspaceMember.syncIndexes(),
      Card.syncIndexes(),
      CardComment.syncIndexes(),
    ])
    if (orphans.boards === 0) {
      await Board.syncIndexes()
    } else {
      console.warn(
        `Còn ${orphans.boards} board mồ côi nên chưa sync index của boards. ` +
          'Hãy xóa các board đó (hoặc gắn workspaceId) rồi chạy lại script.'
      )
    }
    log('Đã đồng bộ index')
  }

  await mongoose.disconnect()
}

main().catch(async (error) => {
  console.error(error)
  await mongoose.disconnect().catch(() => {})
  process.exit(1)
})
