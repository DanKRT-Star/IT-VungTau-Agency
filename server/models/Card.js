import mongoose from 'mongoose'

const taskItemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    isDone: { type: Boolean, default: false },
    assigneeId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    completedAt: { type: Date, default: null },
    // Người bấm hoàn thành (dùng cho KPI, vì mọi người được gán vào thẻ đều tick được task của nhau)
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
)

const cardSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true,
    },
    boardId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Board',
      required: true,
    },
    columnId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    // HTML do trình soạn thảo tạo ra (đã làm sạch ở backend); thẻ cũ là văn bản thuần
    description: { type: String, default: '', maxlength: 50000 },
    deadline: { type: Date, default: null },
    // Ước lượng khối lượng (giờ) do admin / PM nhập, dùng để tính KPI có trọng số
    estimate: { type: Number, default: null, min: 0, max: 1000 },
    // Mốc hoàn thành: đặt khi thẻ vào cột isDone, xóa khi rời khỏi. completedAssignees là bản chụp
    // những người được gán tại thời điểm xong, để KPI không đổi khi sau này đổi người trong thẻ
    completedAt: { type: Date, default: null },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    completedAssignees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Bỏ cột khỏi "hoàn thành" thì cất mốc vào đây để bật lại không mất lịch sử
    previousCompletion: { type: mongoose.Schema.Types.Mixed, default: null },
    // Thẻ đã có công việc hoàn thành bị "xóa" chỉ được ẩn đi, để KPI quá khứ còn nguyên
    archivedAt: { type: Date, default: null },
    order: { type: Number, required: true },
    assignees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    tasks: { type: [taskItemSchema], default: [] },
    // Task đã hoàn thành bị "xóa" được chuyển vào đây: ẩn khỏi thẻ nhưng vẫn tính KPI
    archivedTasks: { type: [taskItemSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, optimisticConcurrency: true }
)

cardSchema.index({ boardId: 1, columnId: 1, order: 1 })
// Truy vấn KPI: thẻ hoàn thành của một người trong một kỳ
cardSchema.index({ completedAssignees: 1, completedAt: -1 })
cardSchema.index({ workspaceId: 1, completedAt: -1 })
cardSchema.index({ 'tasks.completedAt': -1 })
cardSchema.index({ 'archivedTasks.completedAt': -1 })

// Mặc định ẩn thẻ đã lưu trữ; truy vấn KPI dùng .setOptions({ withArchived: true })
cardSchema.pre(
  [
    'find',
    'findOne',
    'countDocuments',
    'distinct',
    'updateOne',
    'updateMany',
    'findOneAndUpdate',
    'findOneAndDelete',
    'deleteOne',
    'deleteMany',
  ],
  function () {
    if (!this.getOptions().withArchived) this.where({ archivedAt: null })
  }
)

cardSchema.pre('aggregate', function () {
  if (!this.options?.withArchived) {
    this.pipeline().unshift({ $match: { archivedAt: null } })
  }
})

const Card = mongoose.model('Card', cardSchema)

export default Card