import crypto from 'crypto'

export const REFRESH_TOKEN_TTL = 14 * 24 * 60 * 60 * 1000

// Sau khi xoay token, token cũ vẫn dùng được trong khoảng ngắn này: trình duyệt hay gửi nhiều request
// refresh cùng lúc (nhiều tab) và chỉ request đầu tiên thắng cuộc đua xoay token.
export const REFRESH_GRACE_MS = 10 * 1000

export const generateRefreshToken = () => crypto.randomBytes(64).toString('hex')

// DB chỉ lưu SHA-256 của refresh token. Token đã là chuỗi ngẫu nhiên 512 bit nên không cần bcrypt.
export const hashRefreshToken = (token) =>
  crypto.createHash('sha256').update(String(token)).digest('hex')

// Điều kiện tìm session theo token hiện tại, hoặc token ngay trước đó nếu còn trong khoảng ân hạn
export const sessionTokenFilter = (token, now = new Date()) => {
  const tokenHash = hashRefreshToken(token)
  return {
    $or: [
      { refreshToken: tokenHash },
      {
        previousRefreshToken: tokenHash,
        rotatedAt: { $gt: new Date(now.getTime() - REFRESH_GRACE_MS) },
      },
    ],
  }
}
