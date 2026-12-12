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
    targetCount: { type: Number, required: true, min: 1, max: 10000 },
    unitLabel: { type: String, default: 'bài', trim: true, maxlength: 30 },
    assignees: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
    startDate: { type: Date, default: Date.now },
    endDate: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
)

recurringTargetSchema.index({ isActive: 1, frequency: 1 })
recurringTargetSchema.index({ assignees: 1 })

export default mongoose.model('RecurringTarget', recurringTargetSchema)