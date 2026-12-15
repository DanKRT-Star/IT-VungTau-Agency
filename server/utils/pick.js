// Chỉ lấy các trường được phép từ body (chống mass assignment).
// Body không phải object thường (null, mảng, chuỗi...) được coi như rỗng.
export const pick = (source, fields) => {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return {}
  return Object.fromEntries(
    fields.filter((field) => Object.hasOwn(source, field)).map((field) => [field, source[field]])
  )
}
