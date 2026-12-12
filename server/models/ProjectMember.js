import mongoose from 'mongoose'

// Thành viên được lead mời vào dự án. Lead nằm ở Project.leadId nên không cần bản ghi ở đây.
const projectMemberSchema = new mongoose.Schema(
  {
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['MEMBER', 'VIEWER'], default: 'MEMBER' },
    invitedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
)

// Một người chỉ xuất hiện một lần trong mỗi dự án
projectMemberSchema.index({ projectId: 1, userId: 1 }, { unique: true })
// Lấy nhanh "các dự án tôi tham gia"
projectMemberSchema.index({ userId: 1 })

const ProjectMember = mongoose.model('ProjectMember', projectMemberSchema)

export default ProjectMember