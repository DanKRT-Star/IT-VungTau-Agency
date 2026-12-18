import 'dotenv/config'
import app from './app.js'
import connectDB from '#config/db.js'
import { startExpirationReminderJob } from '#jobs/expirationReminderJob.js'
import { cleanupLegacyBoardIndexes } from '#utils/board.js'
import { ensureInitialAdmin } from '#utils/seedAdmin.js'
import { backfillUserPermissions } from '#utils/backfillPermissions.js'

const PORT = process.env.PORT || 5000

const startServer = async () => {
  try {
    await connectDB()
    await cleanupLegacyBoardIndexes().catch((err) => {
      console.warn('[Board] Không thể đồng bộ index boards:', err.message)
    })
    await ensureInitialAdmin()
    // Phải chạy trước app.listen: các truy vấn chọn Lead lọc theo User.permissions
    await backfillUserPermissions()
    startExpirationReminderJob()
    app.listen(PORT, () => {
      console.log(`[Server] Chạy tại http://localhost:${PORT}`)
    })
  } catch (error) {
    console.error('[Server] Không thể khởi động:', error.message)
    process.exit(1)
  }
}

startServer()