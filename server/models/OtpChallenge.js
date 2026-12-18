import mongoose from 'mongoose'

// Một "lượt xác thực 2 bước" đang chờ: tạo sau khi mật khẩu đúng, xóa ngay khi OTP đúng (dùng 1 lần).
const otpChallengeSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // SHA-256 của challengeToken (token ngẫu nhiên trả về client, client gửi lại khi nhập OTP)
    tokenHash: { type: String, required: true, unique: true },
    // HMAC của OTP, không lưu OTP thô
    otpHash: { type: String, required: true },
    expiresAt: { type: Date, required: true }, // OTP hết hạn sau 60s
    attempts: { type: Number, default: 0 }, // số lần nhập sai/đã thử
    resendCount: { type: Number, default: 0 },
    resendAvailableAt: { type: Date, required: true },
  },
  { timestamps: true }
)

// Mongo dọn document 5 phút sau khi OTP hết hạn (TTL monitor chạy mỗi ~60s nên KHÔNG dựa vào nó để kiểm tra hạn,
// code luôn so sánh expiresAt với thời gian hiện tại). Giữ thêm 5 phút để người dùng còn bấm "Gửi lại mã".
otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 300 })

const OtpChallenge = mongoose.model('OtpChallenge', otpChallengeSchema)

export default OtpChallenge