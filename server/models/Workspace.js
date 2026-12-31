import mongoose from 'mongoose'

// Workspace là thực thể độc lập với dự án:
//   • projectId = null  : workspace tự do, không gắn dự án nào
//   • projectId = <id>  : liên kết với đúng một dự án (mỗi dự án tối đa một workspace)
// Thành viên nằm ở WorkspaceMember, bảng công việc nằm ở Board (một Board / workspace).
const workspaceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: '', trim: true, maxlength: 1000 },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    archivedAt: { type: Date, default: null },
  },
  { timestamps: true }
)

// Unique chỉ áp dụng khi projectId là ObjectId, nên nhiều workspace độc lập (null) vẫn tạo được
workspaceSchema.index(
  { projectId: 1 },
  { unique: true, partialFilterExpression: { projectId: { $type: 'objectId' } } }
)
workspaceSchema.index({ archivedAt: 1, createdAt: -1, _id: -1 })

// Dự án từng liên kết trước khi workspace bị lưu trữ (giữ tương thích dữ liệu cũ)
workspaceSchema.add({
  formerProjectId: { type: mongoose.Schema.Types.ObjectId, default: null },
  // Lịch sử các khoảng thời gian liên kết dự án để KPI PM không đếm trùng khi đổi dự án
  projectLinkHistory: {
    type: [
      {
        _id: false,
        projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true },
        linkedAt: { type: Date, required: true },
        unlinkedAt: { type: Date, default: null },
      },
    ],
    default: [],
  },
})

const Workspace = mongoose.model('Workspace', workspaceSchema)

export default Workspace
