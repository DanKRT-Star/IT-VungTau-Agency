import mongoose from 'mongoose'

const { Schema } = mongoose

const recurringTargetSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 150 },
    category: {
      type: String,
      enum: ['CONTENT', 'VIDEO', 'SOCIAL', 'SEO', 'OTHER'],
      default: 'CONTENT',
    },
    frequency: {
      type: String,
      enum: ['WEEKLY', 'MONTHLY'],
      required: true,
    },
    targetCount: {
      type: Number,
      required: true,
      min: 1,
      max: 10000,
      validate: {
        validator: Number.isInteger,
        message: 'Chỉ tiêu phải là số nguyên',
      },
    },
    // Chốt chỉ tiêu của các kỳ đã qua khi sửa targetCount hoặc xóa lượt nộp cuối của kỳ đó
    lockedPeriodTargets: {
      type: [
        {
          _id: false,
          periodKey: { type: String, required: true, trim: true },
          targetCount: { type: Number, required: true, min: 1, max: 10000 },
        },
      ],
      default: [],
    },
    unitLabel: { type: String, default: 'bài', trim: true, maxlength: 30 },
    assignees: {
      type: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
      validate: {
        validator: (list) => Array.isArray(list) && list.length > 0,
        message: 'Cần chọn ít nhất một nhân sự phụ trách',
      },
    },
    startDate: { type: Date, default: Date.now },
    endDate: {
      type: Date,
      default: null,
      validate: {
        validator: function (val) {
          return !val || !this.startDate || val >= this.startDate
        },
        message: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu',
      },
    },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
)

recurringTargetSchema.index({ isActive: 1, frequency: 1 })
recurringTargetSchema.index({ assignees: 1 })

export default mongoose.model('RecurringTarget', recurringTargetSchema)