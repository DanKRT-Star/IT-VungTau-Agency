import User from '#models/User.js'
import { hasPermission, SUPER_ROLE } from '#domain/permissions.js'

// Nhân viên phụ trách khách hàng (nhân sự của công ty):
// - 'pm'   : có quyền làm Lead dự án (project.lead)
// - 'sales': có quyền xem khách hàng (customer.view) và không phải Lead dự án
export const SUPPORT_STAFF_ROLES = ['pm', 'sales']
export const SUPPORT_STAFF_MESSAGE =
  'Cần chọn đúng 1 người phụ trách kĩ thuật (có quyền làm Lead dự án) và 1 nhân viên hỗ trợ khách hàng (có quyền Xem khách hàng).'

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/

// Xác định nhóm phụ trách khách hàng dựa trên quyền thực tế thay vì chức danh (role).
// Trả về 'pm' | 'sales' | null
export const getSupportStaffSlot = (user) => {
  if (!user || user.role === SUPER_ROLE || user.isActive === false) return null
  if (hasPermission(user, 'project.lead')) return 'pm'
  if (hasPermission(user, 'customer.view')) return 'sales'
  return null
}

export const toSupportStaffOption = (user) => ({
  _id: user._id,
  displayName: user.displayName,
  role: user.role,
  ...(user.phone ? { phone: user.phone } : {}),
  supportRole: getSupportStaffSlot(user),
})

// Gắn supportRole tính từ quyền và gỡ mảng permissions trước khi trả API
export const formatCustomerSupportStaff = (customer) => {
  if (!customer) return customer
  const plain = typeof customer.toObject === 'function' ? customer.toObject() : { ...customer }
  if (Array.isArray(plain.supportStaffIds)) {
    plain.supportStaffIds = plain.supportStaffIds.map((item) => {
      if (!item || typeof item !== 'object' || !('displayName' in item)) return item
      const supportRole = getSupportStaffSlot(item)
      const { permissions: _permissions, ...rest } = item
      return { ...rest, supportRole }
    })
  }
  return plain
}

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
    .select('displayName role permissions isActive')
    .lean()
  if (users.length !== ids.length) return { error: 'Không tìm thấy nhân viên phụ trách.' }
  if (users.some((user) => !user.isActive)) {
    return { error: 'Nhân viên phụ trách đã bị vô hiệu hóa.' }
  }
  const slots = users.map((user) => getSupportStaffSlot(user)).sort()
  if (slots.join('|') !== [...SUPPORT_STAFF_ROLES].sort().join('|')) {
    return { error: SUPPORT_STAFF_MESSAGE }
  }
  return { ids, users }
}