export const REVIEW_TARGET_TYPES = ['PROJECT', 'TICKET']

export const ACCEPTANCE_STATUSES = [
  'NONE',
  'AWAITING_ACCEPTANCE',
  'ACCEPTED',
  'REVISION_REQUESTED',
]

export const REVIEW_TAGS = [
  'Nhanh gọn',
  'Nhiệt tình',
  'Đúng yêu cầu',
  'Giao diện đẹp',
  'Chậm tiến độ',
  'Cần cải thiện giao tiếp',
  'Chưa đúng mong đợi',
]

const REVIEW_TAG_SET = new Set(REVIEW_TAGS)

export const normalizeReviewTags = (input) => {
  if (!Array.isArray(input)) return []
  const cleaned = []
  for (const raw of input) {
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim()
    if (REVIEW_TAG_SET.has(trimmed) && !cleaned.includes(trimmed)) {
      cleaned.push(trimmed)
    }
  }
  return cleaned.slice(0, REVIEW_TAGS.length)
}

export const normalizeHandoverUrl = (value, label = 'Đường dẫn') => {
  if (value === undefined || value === null || value === '') return { value: '' }
  if (typeof value !== 'string') return { error: `${label} không hợp lệ.` }
  const trimmed = value.trim()
  if (!trimmed) return { value: '' }
  if (trimmed.length > 500) return { error: `${label} tối đa 500 ký tự.` }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { error: `${label} chỉ chấp nhận http:// hoặc https://.` }
    }
    return { value: parsed.toString() }
  } catch {
    return { error: `${label} không đúng định dạng URL.` }
  }
}
