import mongoose from 'mongoose'

const sessionSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // SHA-256 của refresh token (token gốc chỉ nằm trong cookie, không lưu trong DB)
    refreshToken: { type: String, required: true, unique: true },
    // Hash của token ngay trước lần xoay gần nhất, để request song song còn dùng được trong khoảng ân hạn
    previousRefreshToken: { type: String, default: null, index: true },
    rotatedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
)

// Tự xóa session khi tới expiresAt
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const Session = mongoose.model('Session', sessionSchema)

export default Session