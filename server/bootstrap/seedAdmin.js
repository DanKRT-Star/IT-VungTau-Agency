import bcrypt from 'bcrypt'
import User from '#models/User.js'
import { BCRYPT_COST } from '#utils/constants.js'
import logger from '#utils/logger.js'

export const ensureInitialAdmin = async () => {
  try {
    const existingAdmin = await User.exists({ role: 'admin' })
    if (existingAdmin) return

    const rawPassword = process.env.SEED_ADMIN_PASSWORD
    // Chỉ dùng mật khẩu mặc định khi NODE_ENV được đặt rõ là development / test.
    // NODE_ENV trống hoặc giá trị khác (vd quên cấu hình trên server) thì bắt buộc có SEED_ADMIN_PASSWORD.
    const isLocalEnv = ['development', 'test'].includes(process.env.NODE_ENV)
    if (!rawPassword && !isLocalEnv) {
      logger.error('[Seed] Thiếu SEED_ADMIN_PASSWORD, bỏ qua việc tạo admin ban đầu.')
      return
    }
    const password = rawPassword || 'Admin@123456'

    const username = (process.env.SEED_ADMIN_USERNAME || 'admin').trim().toLowerCase()
    const email = (process.env.SEED_ADMIN_EMAIL || 'admin@internal.local').trim().toLowerCase()
    const displayName = (process.env.SEED_ADMIN_NAME || 'System Admin').trim()

    const duplicate = await User.findOne({ $or: [{ username }, { email }] })
    if (duplicate) {
      logger.warn(
        `Chưa có admin, nhưng "${duplicate.username}" đã tồn tại với role "${duplicate.role}". ` +
          'Hãy đổi SEED_ADMIN_USERNAME/EMAIL hoặc nâng quyền thủ công.'
      )
      return
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_COST)
    await User.create({
      username,
      email,
      hashedPassword,
      displayName,
      role: 'admin',
      isActive: true,
    })

    logger.info(`Đã khởi tạo tài khoản admin mặc định: "${username}".`)
  } catch (error) {
    logger.error('Lỗi khi seed tài khoản admin ban đầu:', error)
  }
}