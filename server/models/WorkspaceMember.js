import mongoose from 'mongoose'

// Thành viên của workspace (thay cho ProjectMember). Lead cũng là một dòng ở đây (role = LEAD),
// nên không còn trường hợp "lead không có bản ghi thành viên".
const workspaceMemberSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workspace', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['LEAD', 'MEMBER', 'VIEWER'], default: 'MEMBER' },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
)

workspaceMemberSchema.index({ workspaceId: 1, userId: 1 }, { unique: true })
workspaceMemberSchema.index({ userId: 1 })

const WorkspaceMember = mongoose.model('WorkspaceMember', workspaceMemberSchema)

export default WorkspaceMember
