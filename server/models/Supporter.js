import mongoose from 'mongoose'

// Người hỗ trợ phía NHÀ CUNG CẤP (không phải nhân sự của mình, chỉ lưu thông tin liên hệ)
export const SUPPORTER_ROLES = ['pm', 'sales']

const supporterSchema = new mongoose.Schema(
  {
    role: { type: String, enum: SUPPORTER_ROLES, required: true }, // PM hoặc kinh doanh của nhà cung cấp
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, default: '', trim: true, lowercase: true }, // không bắt buộc
    note: { type: String, default: '', trim: true },
  },
  { timestamps: true }
)

supporterSchema.index({ createdAt: -1, _id: -1 })
supporterSchema.index({ role: 1, createdAt: -1, _id: -1 })

const Supporter = mongoose.model('Supporter', supporterSchema)

export default Supporter