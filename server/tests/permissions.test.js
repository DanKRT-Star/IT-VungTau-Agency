import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ACTION_PERMISSIONS,
  PERMISSIONS,
  ROLE_PRESETS,
  STAFF_ROLES,
  TRAIT_PERMISSIONS,
  canGrantPermissions,
  canManageUser,
  getEffectivePermissions,
  getPermissionCatalog,
  getPresetPermissions,
  hasPermission,
  normalizePermissions,
} from '../utils/permissions.js'
import { requirePermission } from '../middlewares/authMiddleware.js'

const user = (role, permissions) => ({ role, ...(permissions ? { permissions } : {}) })

// Ma trận quyền CŨ (authorizeRole trong routes) viết lại thành: role -> các quyền mới phải có.
// Nếu có ai sửa mẫu role làm lệch hành vi cũ, test này sẽ báo.
const LEGACY_STAFF = {
  pm: [
    'staff.view', 'presence.track', 'kpi.view_own', 'customer.view', 'customer.manage',
    'project.view', 'project.create', 'project.manage', 'project.lead', 'workspace.manage',
    'target.manage', 'service.view', 'service.manage', 'vendor.view', 'vendor.manage',
    'supporter.view', 'supporter.manage', 'invoice.view', 'invoice.update_payment', 'stats.view',
    'ticket.view', 'ticket.create', 'ticket.manage', 'ticket.approve_service',
  ],
  dev: ['presence.track', 'kpi.view_own', 'project.view'],
  sales: [
    'presence.track', 'staff.view', 'customer.view', 'customer.manage',
    'ticket.view', 'ticket.create', 'ticket.manage',
  ],
}

test('mẫu role staff tái hiện đúng ma trận quyền cũ', () => {
  for (const role of STAFF_ROLES) {
    assert.deepEqual([...getPresetPermissions(role)].sort(), [...LEGACY_STAFF[role]].sort(), role)
  }
})

test('mọi quyền trong mẫu role đều tồn tại trong danh mục và không trùng', () => {
  for (const [role, preset] of Object.entries(ROLE_PRESETS)) {
    assert.equal(new Set(preset.permissions).size, preset.permissions.length, role)
    for (const key of preset.permissions) assert.ok(PERMISSIONS.includes(key), `${role}: ${key}`)
  }
  assert.equal(new Set(PERMISSIONS).size, PERMISSIONS.length)
})

test('admin có mọi quyền hành động nhưng không có quyền đặc tính (không làm lead, không KPI, không chấm công)', () => {
  const admin = user('admin')
  assert.deepEqual(getEffectivePermissions(admin).sort(), [...ACTION_PERMISSIONS].sort())
  for (const key of TRAIT_PERMISSIONS) assert.equal(hasPermission(admin, key), false, key)
  assert.equal(hasPermission(admin, 'staff.manage'), true)
  // admin không bị khóa quyền dù có lỡ lưu danh sách rỗng
  assert.equal(hasPermission(user('admin', []), 'audit.view'), true)
})

test('quyền thật lấy từ User.permissions, role chỉ là mẫu', () => {
  const customDev = user('dev', ['project.view', 'invoice.view'])
  assert.equal(hasPermission(customDev, 'invoice.view'), true)
  assert.equal(hasPermission(customDev, 'presence.track'), false) // có trong mẫu dev nhưng đã bị bỏ tick
  // quyền rỗng là hợp lệ, không rơi về mẫu role
  assert.deepEqual(getEffectivePermissions(user('pm', [])), [])
})

test('tài khoản cũ chưa migrate tạm dùng mẫu role', () => {
  assert.equal(hasPermission(user('pm'), 'project.manage'), true)
  assert.equal(hasPermission(user('dev'), 'project.manage'), false)
})

test('khóa quyền không còn trong danh mục bị bỏ qua', () => {
  assert.deepEqual(getEffectivePermissions(user('dev', ['project.view', 'legacy.removed'])), ['project.view'])
})

test('normalizePermissions: bỏ trùng, từ chối khóa lạ / sai kiểu', () => {
  assert.deepEqual(normalizePermissions([' project.view ', 'project.view']).permissions, ['project.view'])
  assert.ok(normalizePermissions(['no.such']).error)
  assert.ok(normalizePermissions('project.view').error)
  assert.ok(normalizePermissions([1]).error)
  assert.deepEqual(normalizePermissions([]).permissions, [])
})

test('chống leo thang: chỉ cấp được quyền mình đang có', () => {
  const manager = user('pm', ['staff.manage', 'project.view', 'customer.view'])
  assert.equal(canGrantPermissions(manager, ['project.view']).ok, true)
  const denied = canGrantPermissions(manager, ['project.view', 'audit.view', 'staff.manage', 'project.delete'])
  assert.equal(denied.ok, false)
  assert.deepEqual(denied.missing, ['audit.view', 'project.delete'])
  assert.equal(canGrantPermissions(user('admin'), PERMISSIONS).ok, true)
})

test('chống leo thang: không sửa được người có quyền cao hơn mình, không sửa admin', () => {
  const manager = user('pm', ['staff.manage', 'project.view'])
  assert.equal(canManageUser(manager, user('dev', ['project.view'])), true)
  assert.equal(canManageUser(manager, user('dev', ['project.view', 'audit.view'])), false)
  assert.equal(canManageUser(manager, user('admin')), false)
  assert.equal(canManageUser(user('admin'), user('pm', ['audit.view'])), true)
})

test('danh mục gửi cho frontend có đủ nhóm và mẫu của role staff (không có admin)', () => {
  const catalog = getPermissionCatalog()
  assert.deepEqual(Object.keys(catalog.presets).sort(), [...STAFF_ROLES].sort())
  const inGroups = catalog.groups.flatMap((g) => g.permissions.map((p) => p.key))
  assert.deepEqual(inGroups.sort(), [...PERMISSIONS].sort())
  assert.ok(catalog.groups.every((g) => g.label && g.permissions.every((p) => p.label)))
})

const run = (req, ...permissions) => {
  const out = { status: null, body: null, nextCalled: false }
  const res = { status(code) { out.status = code; return this }, json(body) { out.body = body; return this } }
  requirePermission(...permissions)(req, res, () => { out.nextCalled = true })
  return out
}

test('requirePermission: 401 khi chưa đăng nhập, 403 khi thiếu quyền, cho qua khi đủ TẤT CẢ quyền', () => {
  assert.equal(run({}, 'project.view').status, 401)
  const dev = { user: user('dev', ['project.view']) }
  const denied = run(dev, 'project.view', 'invoice.view')
  assert.equal(denied.status, 403)
  assert.equal(denied.nextCalled, false)
  assert.equal(run(dev, 'project.view').nextCalled, true)
  assert.equal(run({ user: user('admin') }, 'staff.manage', 'audit.view').nextCalled, true)
})
