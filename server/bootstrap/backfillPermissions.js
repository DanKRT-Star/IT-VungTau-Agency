import User from '#models/User.js'
import JobLock from '#models/JobLock.js'
import { ROLE_PRESETS, SUPER_ROLE } from '#domain/permissions.js'
import logger from '#utils/logger.js'

const TICKET_MIGRATION_ID = 'migration:ticket-permissions-v1'
const TICKET_BACKFILL_BY_ROLE = {
  pm: ['ticket.view', 'ticket.create', 'ticket.manage', 'ticket.approve_service'],
  sales: ['ticket.view', 'ticket.create', 'ticket.manage'],
}

// Tài khoản tạo trước khi có hệ thống quyền chưa có User.permissions: điền theo mẫu role của họ.
// Chạy mỗi lần khởi động, idempotent: chỉ đụng tới tài khoản CHƯA có trường permissions, nên quyền
// đã chỉnh tay không bao giờ bị ghi đè khi mẫu role thay đổi về sau.
export const backfillUserPermissions = async () => {
  let modified = 0
  for (const [role, preset] of Object.entries(ROLE_PRESETS)) {
    const permissions = role === SUPER_ROLE ? [] : preset.permissions // admin toàn quyền theo role, không cần danh sách
    const result = await User.updateMany(
      { role, permissions: { $exists: false } },
      { $set: { permissions } }
    )
    modified += result.modifiedCount ?? 0
  }

  // Bổ sung quyền ticket mặc định một lần duy nhất cho tài khoản pm / sales cũ đã có mảng permissions
  const alreadyMigrated = await JobLock.exists({ _id: TICKET_MIGRATION_ID })
  if (!alreadyMigrated) {
    for (const [role, perms] of Object.entries(TICKET_BACKFILL_BY_ROLE)) {
      const res = await User.updateMany(
        { role, permissions: { $exists: true } },
        { $addToSet: { permissions: { $each: perms } } }
      )
      modified += res.modifiedCount ?? 0
    }
    try {
      await JobLock.create({
        _id: TICKET_MIGRATION_ID,
        owner: 'system',
        lockedUntil: new Date('9999-12-31T23:59:59.999Z'),
      })
    } catch (error) {
      if (error?.code !== 11000) throw error
    }
  }

  if (modified > 0) {
    logger.info(`[Permissions] Đã điền quyền theo mẫu role cho ${modified} tài khoản cũ.`)
  }
  return modified
}
