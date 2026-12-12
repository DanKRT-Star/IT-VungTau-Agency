import 'dotenv/config'
import app from './app.js'
import connectDB from '#config/db.js'
import { startExpirationReminderJob } from '#jobs/expirationReminderJob.js'
import { ensureInitialAdmin } from '#utils/seedAdmin.js'

const PORT = process.env.PORT || 5000

const startServer = async () => {
  try {
    await connectDB()
    await ensureInitialAdmin()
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