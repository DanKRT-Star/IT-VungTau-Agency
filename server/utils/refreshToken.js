import crypto from 'crypto'

export const REFRESH_TOKEN_TTL = 14 * 24 * 60 * 60 * 1000
// Hạn tuyệt đối của một phiên tính từ lúc đăng nhập: dùng thường xuyên đến đâu cũng phải đăng nhập lại sau thời gian này
export const SESSION_ABSOLUTE_TTL = 30 * 24 * 60 * 60 * 1000

// Hạn mới của phiên khi xoay token: trượt thêm REFRESH_TOKEN_TTL nhưng không vượt hạn tuyệt đối
export const nextSessionExpiry = (sessionCreatedAt, now = new Date()) => {
  const sliding = now.getTime() + REFRESH_TOKEN_TTL
  const absolute = new Date(sessionCreatedAt ?? now).getTime() + SESSION_ABSOLUTE_TTL
  return new Date(Math.min(sliding, absolute))
}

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
