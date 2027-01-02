// Chỉ http(s) mới được render thành liên kết bấm được (chặn javascript:, data:...).
export const isSafeHttpUrl = (value?: string | null): value is string => {
  if (!value) return false
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}
