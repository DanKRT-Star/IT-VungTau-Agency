import mongoose from 'mongoose'

const supporterSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, default: '', trim: true, lowercase: true }, // không bắt buộc
    note: { type: String, default: '', trim: true },
  },
  { timestamps: true }
)

supporterSchema.index({ createdAt: -1, _id: -1 })

const Supporter = mongoose.model('Supporter', supporterSchema)

export default Supporter