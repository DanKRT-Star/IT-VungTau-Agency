// Id có thể là ObjectId, chuỗi, hoặc document đã populate ({ _id, ... })

// Chuỗi id; rỗng nếu không có
export const toIdString = (value) =>
  String(value && typeof value === 'object' && value._id ? value._id : value || '')

// Giữ nguyên kiểu (ObjectId) để lưu vào DB; null nếu không có
export const refId = (value) =>
  value && typeof value === 'object' && value._id ? value._id : value || null

export const sameId = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)
