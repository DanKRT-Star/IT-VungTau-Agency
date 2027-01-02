// Bỏ các ký tự dễ nhầm (0/O, 1/l/I) vì admin thường đọc hoặc gõ lại mật khẩu cho nhân sự
const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%'

// Mật khẩu ngẫu nhiên dùng crypto (không dùng Math.random). 14 ký tự ~ 82 bit, thỏa giới hạn 8–72 byte của backend.
export const generatePassword = (length = 14): string => {
  const values = new Uint32Array(length)
  crypto.getRandomValues(values)
  return Array.from(values, (value) => PASSWORD_CHARS[value % PASSWORD_CHARS.length]).join('')
}