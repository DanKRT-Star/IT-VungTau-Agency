// Chỉ chấp nhận liên kết http(s): chặn javascript:, data:, file:... trước khi lưu vào DB
const MAX_URL_LENGTH = 1000

// Trả về { value } (chuỗi đã chuẩn hóa, rỗng nếu không nhập) hoặc { error }
export const normalizeHttpUrl = (input, { maxLength = MAX_URL_LENGTH } = {}) => {
  if (input === undefined || input === null || input === '') return { value: '' }
  if (typeof input !== 'string') return { error: 'Liên kết không hợp lệ' }
  const raw = input.trim()
  if (!raw) return { value: '' }
  if (raw.length > maxLength) return { error: `Liên kết tối đa ${maxLength} ký tự` }

  let url
  try {
    url = new URL(raw)
  } catch {
    return { error: 'Liên kết không hợp lệ (cần bắt đầu bằng http:// hoặc https://)' }
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    return { error: 'Liên kết chỉ được dùng http:// hoặc https://' }
  }
  const normalized = url.toString()
  if (normalized.length > maxLength) return { error: `Liên kết tối đa ${maxLength} ký tự` }
  return { value: normalized }
}
