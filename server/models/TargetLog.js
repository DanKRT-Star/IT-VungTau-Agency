import mongoose from 'mongoose'

const { Schema } = mongoose

const targetLogSchema = new Schema(
  {
    targetId: {
      type: Schema.Types.ObjectId,
      ref: 'RecurringTarget',
      required: true,
      index: true,
    },
    periodKey: { type: String, required: true, trim: true, index: true },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      max: 1000,
      default: 1,
      validate: {
        validator: Number.isInteger,
        message: 'Số lượng nộp phải là số nguyên',
      },
    },
    // Chỉ tiêu tại lúc nộp: đổi targetCount sau này không làm đổi % kỳ cũ
    targetCount: { type: Number, default: null },
    proofUrl: { type: String, trim: true, maxlength: 1000, default: '' },
    note: { type: String, trim: true, maxlength: 1000, default: '' },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
)

targetLogSchema.index({ targetId: 1, periodKey: 1, createdAt: -1 })

export default mongoose.model('TargetLog', targetLogSchema)