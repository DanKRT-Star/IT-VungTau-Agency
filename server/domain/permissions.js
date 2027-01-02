// Hệ thống phân quyền theo "quyền" (permission) thay cho role cố định.
//
// - PERMISSION_GROUPS: danh mục quyền, dùng cho cả backend (kiểm tra) lẫn frontend (vẽ checkbox).
// - ROLE_PRESETS: role chỉ còn là MẪU. Khi tạo nhân sự, chọn role sẽ điền sẵn danh sách quyền của mẫu,
//   admin chỉnh tick thêm/bớt rồi lưu. Sau đó quyền thật nằm ở User.permissions, không đọc lại từ role.
//   Muốn thêm một mẫu mới (vd "accountant") chỉ cần thêm một entry vào ROLE_PRESETS.
// - Admin (role 'admin') luôn có mọi quyền "hành động", không lưu danh sách, không thể bị khóa quyền.
// - Quyền loại "trait" (đặc tính) mô tả người đó LÀ AI chứ không phải được LÀM GÌ (vd có thể làm Lead dự án,
//   có KPI, được chấm công). Admin không tự động có các quyền này, khớp hành vi cũ (admin không là lead, không có KPI).
//
// File này không import gì khác để model và middleware dùng chung mà không bị import vòng.

const action = (key, label, description, meta = {}) => ({
  key,
  label,
  description,
  ...(meta.requires?.length ? { requires: meta.requires } : {}),
  ...(meta.recommends?.length ? { recommends: meta.recommends } : {}),
})
const trait = (key, label, description) => ({ key, label, description, trait: true })

export const PERMISSION_GROUPS = [
  {
    key: 'staff',
    label: 'Nhân sự & tài khoản',
    permissions: [
      action('staff.view', 'Xem danh sách nhân sự', 'Xem nhân sự đang hoạt động để chọn người phụ trách.'),
      action(
        'staff.manage',
        'Tạo / sửa / vô hiệu hóa tài khoản',
        'Chỉ cấp được những quyền mà chính mình đang có và không sửa được tài khoản có quyền cao hơn mình.',
        { requires: ['staff.view'] }
      ),
      action(
        'staff.reset_password',
        'Đặt lại mật khẩu nhân sự',
        'Đặt mật khẩu mới cho nhân sự (không cần mật khẩu cũ) và đăng xuất mọi thiết bị của họ. Không áp dụng cho tài khoản có quyền cao hơn mình.',
        { requires: ['staff.view'] }
      ),
      action('kpi.view_all', 'Xem & xuất KPI của mọi nhân sự', undefined, { requires: ['staff.view'] }),
      action('presence.view_all', 'Xem lịch sử hiện diện của nhân sự', undefined, {
        requires: ['staff.view'],
      }),
    ],
  },
  {
    key: 'self',
    label: 'Đặc tính cá nhân',
    permissions: [
      trait('presence.track', 'Được theo dõi hiện diện (chấm công)', 'Phiên đăng nhập được ghi nhận thời gian làm việc.'),
      trait('kpi.view_own', 'Có KPI và xem KPI của mình'),
    ],
  },
  {
    key: 'customer',
    label: 'Khách hàng',
    permissions: [
      action('customer.view', 'Xem khách hàng'),
      action('customer.manage', 'Tạo / sửa khách hàng', undefined, {
        requires: ['customer.view'],
        recommends: ['customer.view_all'],
      }),
      action('customer.delete', 'Xóa khách hàng', undefined, {
        requires: ['customer.view'],
        recommends: ['customer.view_all'],
      }),
      action('customer.view_all', 'Xem mọi khách hàng', 'Không có quyền này thì chỉ thấy khách hàng được gán phụ trách.', {
        requires: ['customer.view'],
      }),
      action(
        'customer.account_manage',
        'Quản lý tài khoản cổng khách hàng',
        'Cấp tài khoản đăng nhập cổng khách hàng, đặt lại mật khẩu và khóa / mở khóa tài khoản.',
        { requires: ['customer.view'] }
      ),
    ],
  },
  {
    key: 'project',
    label: 'Dự án',
    permissions: [
      action('project.view', 'Xem danh sách dự án'),
      action('project.create', 'Tạo dự án', undefined, {
        requires: ['project.view'],
        recommends: ['customer.view', 'service.view', 'vendor.view'],
      }),
      action('project.manage', 'Sửa dự án, trạng thái, hạn, dịch vụ, gia hạn', 'Áp dụng cho dự án mình làm Lead, hoặc mọi dự án nếu có quyền "Xem mọi dự án".', {
        requires: ['project.view'],
        recommends: ['customer.view', 'service.view', 'vendor.view', 'project.view_all'],
      }),
      action('project.delete', 'Xóa dự án', undefined, {
        requires: ['project.view'],
        recommends: ['project.view_all'],
      }),
      action('project.reopen', 'Mở lại dự án đã hoàn thành / hủy', undefined, {
        requires: ['project.view'],
      }),
      action('project.run_reminders', 'Chạy thủ công nhắc hạn dịch vụ', undefined, {
        requires: ['project.view'],
      }),
      action('project.view_all', 'Xem mọi dự án', 'Không có quyền này thì chỉ thấy dự án mình làm Lead.', {
        requires: ['project.view'],
      }),
      action('project.assign_lead', 'Chọn / đổi người phụ trách (Lead) dự án', undefined, {
        requires: ['project.view', 'staff.view'],
      }),
      trait('project.lead', 'Có thể làm Lead dự án / workspace', 'Xuất hiện trong danh sách chọn Lead.'),
    ],
  },
  {
    key: 'workspace',
    label: 'Workspace & chỉ tiêu',
    permissions: [
      action('workspace.manage', 'Quản lý workspace, bảng công việc, thành viên', 'Áp dụng cho workspace mình làm Lead, hoặc mọi workspace nếu có quyền "Toàn quyền mọi workspace".', {
        recommends: ['project.view', 'staff.view'],
      }),
      action('workspace.access_all', 'Toàn quyền trên mọi workspace', 'Không cần là thành viên; kéo thẻ tự do như quản trị viên.'),
      action('target.manage', 'Tạo / sửa / xóa chỉ tiêu'),
    ],
  },
  {
    key: 'catalog',
    label: 'Dịch vụ & đối tác',
    permissions: [
      action('service.view', 'Xem dịch vụ'),
      action('service.manage', 'Tạo / sửa dịch vụ và gói', undefined, { requires: ['service.view'] }),
      action('service.delete', 'Xóa dịch vụ và gói', undefined, { requires: ['service.view'] }),
      action('vendor.view', 'Xem nhà cung cấp'),
      action('vendor.manage', 'Tạo / sửa nhà cung cấp', undefined, {
        requires: ['vendor.view'],
        recommends: ['supporter.view'],
      }),
      action('vendor.delete', 'Xóa nhà cung cấp', undefined, { requires: ['vendor.view'] }),
      action('supporter.view', 'Xem người hỗ trợ của nhà cung cấp'),
      action('supporter.manage', 'Tạo / sửa người hỗ trợ của nhà cung cấp', undefined, {
        requires: ['supporter.view'],
      }),
      action('supporter.delete', 'Xóa người hỗ trợ của nhà cung cấp', undefined, {
        requires: ['supporter.view'],
      }),
    ],
  },
  {
    key: 'finance',
    label: 'Tài chính',
    permissions: [
      action('invoice.view', 'Xem hóa đơn', undefined, { recommends: ['finance.view_all'] }),
      action('invoice.update_payment', 'Cập nhật trạng thái thanh toán hóa đơn', undefined, {
        requires: ['invoice.view'],
        recommends: ['finance.view_all', 'ticket.view'],
      }),
      action('stats.view', 'Xem thống kê tổng quan', undefined, {
        requires: ['invoice.view'],
        recommends: [
          'finance.view_all',
          'ticket.view',
          'service.view',
          'customer.view',
          'vendor.view',
          'project.view',
        ],
      }),
      action(
        'finance.view_all',
        'Xem toàn bộ hóa đơn & thống kê',
        'Không có quyền này thì chỉ thấy hóa đơn, giao dịch SePay và thống kê của dự án mình làm Lead.',
        { requires: ['invoice.view'] }
      ),
    ],
  },
  {
    key: 'ticket',
    label: 'Ticket & yêu cầu khách hàng',
    permissions: [
      action(
        'ticket.view',
        'Xem ticket',
        'Xem danh sách và trao đổi của ticket thuộc khách hàng hoặc dự án mình phụ trách.'
      ),
      action(
        'ticket.create',
        'Tạo ticket thay khách hàng',
        'Tạo ticket hộ khách hàng khi khách gọi điện hoặc nhắn tin.',
        {
          requires: ['ticket.view'],
          recommends: ['customer.view', 'project.view', 'service.view', 'vendor.view'],
        }
      ),
      action(
        'ticket.manage',
        'Xử lý & phản hồi ticket',
        'Chuyển trạng thái xem xét / cần bổ sung, ghi chú nội bộ và trả lời khách hàng.',
        { requires: ['ticket.view'] }
      ),
      action(
        'ticket.approve_service',
        'Duyệt ticket dịch vụ',
        'Duyệt hoặc từ chối ticket thêm, gia hạn, hủy gói của dự án mình phụ trách.',
        { requires: ['ticket.view'], recommends: ['ticket.view_all'] }
      ),
      action(
        'ticket.approve_profile',
        'Duyệt ticket đổi thông tin / dự án',
        'Duyệt hoặc từ chối yêu cầu đổi thông tin khách hàng và tạo dự án mới.',
        { requires: ['ticket.view'] }
      ),
      action(
        'ticket.view_all',
        'Xem mọi ticket',
        'Không có quyền này thì chỉ thấy ticket của khách hàng hoặc dự án mình phụ trách.',
        { requires: ['ticket.view'] }
      ),
    ],
  },
  {
    key: 'system',
    label: 'Hệ thống',
    permissions: [action('audit.view', 'Xem nhật ký hoạt động')],
  },
]

export const PERMISSIONS = PERMISSION_GROUPS.flatMap((group) => group.permissions.map((p) => p.key))
export const TRAIT_PERMISSIONS = PERMISSION_GROUPS.flatMap((group) =>
  group.permissions.filter((p) => p.trait).map((p) => p.key)
)
// Quyền hành động: admin có tất cả các quyền này
export const ACTION_PERMISSIONS = PERMISSIONS.filter((key) => !TRAIT_PERMISSIONS.includes(key))

// Mẫu role. Các mẫu staff được dựng để tái hiện CHÍNH XÁC ma trận quyền cũ (admin / pm / dev / sales).
export const ROLE_PRESETS = {
  admin: { label: 'Quản trị viên', permissions: [] }, // toàn quyền hành động, không lưu danh sách
  pm: {
    label: 'Project Manager',
    permissions: [
      'staff.view',
      'presence.track',
      'kpi.view_own',
      'customer.view',
      'customer.manage',
      'project.view',
      'project.create',
      'project.manage',
      'project.lead',
      'workspace.manage',
      'target.manage',
      'service.view',
      'service.manage',
      'vendor.view',
      'vendor.manage',
      'supporter.view',
      'supporter.manage',
      'invoice.view',
      'invoice.update_payment',
      'stats.view',
      'ticket.view',
      'ticket.create',
      'ticket.manage',
      'ticket.approve_service',
    ],
  },
  dev: {
    label: 'Developer',
    permissions: ['presence.track', 'kpi.view_own', 'project.view'],
  },
  sales: {
    label: 'Kinh doanh',
    permissions: [
      'presence.track',
      'staff.view',
      'customer.view',
      'customer.manage',
      'ticket.view',
      'ticket.create',
      'ticket.manage',
    ],
  },
}

export const SUPER_ROLE = 'admin'
export const ROLES = Object.keys(ROLE_PRESETS)
export const STAFF_ROLES = ROLES.filter((role) => role !== SUPER_ROLE) // nhân sự nội bộ (không gồm admin)

export const getRoleLabel = (role) => ROLE_PRESETS[role]?.label ?? role

export const getPresetPermissions = (role) => [...(ROLE_PRESETS[role]?.permissions ?? [])]

const isSuperAdmin = (user) => user?.role === SUPER_ROLE

// Danh sách quyền thực tế của một người.
// - admin: mọi quyền hành động
// - đã lưu User.permissions: dùng đúng danh sách đó (bỏ khóa không còn trong danh mục)
// - tài khoản cũ chưa migrate (permissions chưa có): tạm lấy theo mẫu role để không mất quyền
export const getEffectivePermissions = (user) => {
  if (!user) return []
  if (isSuperAdmin(user)) return [...ACTION_PERMISSIONS]
  const stored = user.permissions
  if (Array.isArray(stored)) return PERMISSIONS.filter((key) => stored.includes(key))
  return getPresetPermissions(user.role)
}

export const hasPermission = (user, permission) => getEffectivePermissions(user).includes(permission)

export const hasAllPermissions = (user, permissions) => {
  const effective = getEffectivePermissions(user)
  return permissions.every((key) => effective.includes(key))
}

export const hasAnyPermission = (user, permissions) => {
  const effective = getEffectivePermissions(user)
  return permissions.some((key) => effective.includes(key))
}

// Chuẩn hóa dữ liệu quyền từ client: mảng chuỗi, bỏ trùng, từ chối khóa lạ.
// Trả về { permissions } hoặc { error }
export const normalizePermissions = (input) => {
  if (!Array.isArray(input)) return { error: 'Danh sách quyền phải là một mảng.' }
  const cleaned = []
  for (const item of input) {
    if (typeof item !== 'string') return { error: 'Danh sách quyền không hợp lệ.' }
    const key = item.trim()
    if (!PERMISSIONS.includes(key)) return { error: `Quyền không tồn tại: ${key.slice(0, 60)}` }
    if (!cleaned.includes(key)) cleaned.push(key)
  }
  return { permissions: cleaned }
}

// Chống leo thang đặc quyền: chỉ được cấp quyền mà chính mình đang có (admin được cấp mọi quyền trong danh mục).
export const canGrantPermissions = (actor, permissions) => {
  if (isSuperAdmin(actor)) return { ok: true, missing: [] }
  const effective = getEffectivePermissions(actor)
  const missing = permissions.filter((key) => !effective.includes(key))
  return { ok: missing.length === 0, missing }
}

// Được quản lý (sửa / vô hiệu hóa) tài khoản `target` khi quyền của target không vượt quá quyền của mình.
export const canManageUser = (actor, target) => {
  if (isSuperAdmin(actor)) return true
  if (isSuperAdmin(target)) return false
  const mine = getEffectivePermissions(actor)
  return getEffectivePermissions(target).every((key) => mine.includes(key))
}

// Dữ liệu cho frontend: vẽ checkbox theo nhóm và tick sẵn khi chọn role.
export const getPermissionCatalog = () => ({
  groups: PERMISSION_GROUPS,
  presets: Object.fromEntries(
    STAFF_ROLES.map((role) => [
      role,
      { label: ROLE_PRESETS[role].label, permissions: getPresetPermissions(role) },
    ])
  ),
})