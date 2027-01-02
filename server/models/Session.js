import mongoose from 'mongoose'

export const PRINCIPAL_TYPES = ['user', 'customer']

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    principalType: {
      type: String,
      enum: PRINCIPAL_TYPES,
      default: 'user',
      required: true,
      index: true,
    },
    // SHA-256 của refresh token (token gốc chỉ nằm trong cookie, không lưu trong DB)
    refreshToken: { type: String, required: true, unique: true },
    // Hash của token ngay trước lần xoay gần nhất, để request song song còn dùng được trong khoảng ân hạn
    previousRefreshToken: { type: String, default: null, index: true },
    rotatedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
)

sessionSchema.index({ userId: 1, principalType: 1 })
// Tự xóa session khi tới expiresAt
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const Session = mongoose.model('Session', sessionSchema)

export default Session
