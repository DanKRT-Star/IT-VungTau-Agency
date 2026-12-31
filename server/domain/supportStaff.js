import User from '#models/User.js'

// Nhân viên phụ trách khách hàng (nhân sự của công ty): đúng 1 PM + 1 nhân viên kinh doanh
export const SUPPORT_STAFF_ROLES = ['pm', 'sales']
export const SUPPORT_STAFF_MESSAGE =
  'Cần chọn đúng 1 PM và 1 nhân viên kinh doanh phụ trách khách hàng.'

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/

// Frontend có thể gửi lại mảng đã populate ([{ _id, displayName }]) nên đưa về mảng id
export const toIdList = (value) =>
  Array.isArray(value)
    ? value.map((item) => (item && typeof item === 'object' && item._id ? item._id : item))
    : value

export const sameIdSet = (a, b) =>
  Array.isArray(a) &&
  Array.isArray(b) &&
  a.length === b.length &&
  a.map(String).sort().join('|') === b.map(String).sort().join('|')

// Trả về { error } hoặc { ids, users }
export const validateSupportStaff = async (input) => {
  const list = toIdList(input)
  if (!Array.isArray(list) || list.length !== SUPPORT_STAFF_ROLES.length) {
    return { error: SUPPORT_STAFF_MESSAGE }
  }
  const ids = list.map(String)
  if (!ids.every((id) => OBJECT_ID_PATTERN.test(id))) {
    return { error: 'Nhân viên phụ trách không hợp lệ.' }
  }
  if (new Set(ids).size !== ids.length) return { error: SUPPORT_STAFF_MESSAGE }

  const users = await User.find({ _id: { $in: ids } })
    .select('displayName role isActive')
    .lean()
  if (users.length !== ids.length) return { error: 'Không tìm thấy nhân viên phụ trách.' }
  if (users.some((user) => !user.isActive)) {
    return { error: 'Nhân viên phụ trách đã bị vô hiệu hóa.' }
  }
  const roles = users.map((user) => user.role).sort()
  if (roles.join('|') !== [...SUPPORT_STAFF_ROLES].sort().join('|')) {
    return { error: SUPPORT_STAFF_MESSAGE }
  }
  return { ids, users }
}