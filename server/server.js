import 'dotenv/config'
import app from './app.js'
import connectDB from '#config/db.js'
import { startExpirationReminderJob } from '#jobs/expirationReminderJob.js'
import { cleanupLegacyBoardIndexes } from '#utils/board.js'
import { ensureInitialAdmin } from '#utils/seedAdmin.js'
import { backfillUserPermissions } from '#utils/backfillPermissions.js'
import { validateEnv } from '#utils/env.js'
import logger from '#utils/logger.js'

const PORT = process.env.PORT || 5000

const startServer = async () => {
  try {
    const { warnings } = validateEnv()
    warnings.forEach((message) => logger.warn(`[Env] ${message}`))
    await connectDB()
    await cleanupLegacyBoardIndexes().catch((err) => {
      logger.warn('[Board] Không thể đồng bộ index boards:', err.message)
    })
    await ensureInitialAdmin()
    // Phải chạy trước app.listen: các truy vấn chọn Lead lọc theo User.permissions
    await backfillUserPermissions()
    startExpirationReminderJob()
    app.listen(PORT, () => {
      logger.info(`[Server] Chạy tại http://localhost:${PORT}`)
    })
  } catch (error) {
    logger.error('[Server] Không thể khởi động:', error.message)
    process.exit(1)
  }
}

startServer()