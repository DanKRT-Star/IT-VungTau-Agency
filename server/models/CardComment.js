import mongoose from 'mongoose'

const cardCommentSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
      index: true,
    },
    cardId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Card',
      required: true,
      index: true,
    },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // Lưu vai trò trong workspace tại thời điểm gửi để hiển thị badge (Admin / PM / Thành viên)
    authorProjectRole: {
      type: String,
      enum: ['ADMIN', 'LEAD', 'MEMBER'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
  },
  { timestamps: true }
)

cardCommentSchema.index({ cardId: 1, createdAt: 1 })

const CardComment = mongoose.model('CardComment', cardCommentSchema)

export default CardComment