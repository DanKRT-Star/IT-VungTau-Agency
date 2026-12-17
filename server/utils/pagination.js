const VIETNAMESE_CHAR_GROUPS = {
  a: '[aàáảãạăằắẳẵặâầấẩẫậ]',
  e: '[eèéẻẽẹêềếểễệ]',
  i: '[iìíỉĩị]',
  o: '[oòóỏõọôồốổỗộơờớởỡợ]',
  u: '[uùúủũụưừứửữự]',
  y: '[yỳýỷỹỵ]',
  d: '[dđ]',
}

export const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const getAsString = (val) => (typeof val === 'string' ? val.trim() : '')

export const readSearchQuery = (rawQuery, maxLength = 100) => {
  const value = getAsString(rawQuery)
  if (value.length > maxLength) {
    return { error: `Từ khóa tìm kiếm không được vượt quá ${maxLength} ký tự` }
  }
  return { value }
}

// Tạo regex tìm kiếm tiếng Việt không phân biệt dấu và hoa/thường
export const buildSearchRegex = (rawQuery) => {
  const clean = getAsString(rawQuery)
  if (!clean) return null

  const folded = clean
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()

  const pattern = Array.from(folded)
    .map((ch) => VIETNAMESE_CHAR_GROUPS[ch] || escapeRegex(ch))
    .join('')

  return new RegExp(pattern, 'i')
}

export const parsePagination = (query = {}, { defaultPageSize = 20, maxPageSize = 100 } = {}) => {
  if (query.all === 'true' || query.all === '1') {
    return { all: true, page: 1, pageSize: null, skip: 0 }
  }

  const page = Number(query.page ?? 1)
  const pageSize = Number(query.pageSize ?? defaultPageSize)
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 100000 ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > maxPageSize
  ) {
    return { error: 'Thông tin phân trang không hợp lệ' }
  }

  return {
    all: false,
    page,
    pageSize,
    skip: (page - 1) * pageSize,
  }
}

export const buildPaginationMeta = ({ all, page, pageSize }, total) => {
  if (all) {
    return {
      page: 1,
      pageSize: total,
      total,
      totalPages: total > 0 ? 1 : 0,
    }
  }
  return {
    page,
    pageSize,
    total,
    totalPages: Math.ceil(total / pageSize),
  }
}
