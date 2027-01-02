import 'dotenv/config'
import http from 'node:http'
import mongoose from 'mongoose'
import app, { allowedOrigins } from './app.js'
import connectDB from '#config/db.js'
import { startExpirationReminderJob } from '#jobs/expirationReminderJob.js'
import { cleanupLegacyBoardIndexes } from '#domain/board.js'
import { ensureInitialAdmin } from '#bootstrap/seedAdmin.js'
import { backfillUserPermissions } from '#bootstrap/backfillPermissions.js'
import { validateEnv } from '#utils/env.js'
import { initSocketServer } from '#modules/realtime/socketServer.js'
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
    const httpServer = http.createServer(app)
    const io = initSocketServer(httpServer, { allowedOrigins })
    httpServer.listen(PORT, () => {
      logger.info(`[Server] Chạy tại http://localhost:${PORT}`)
    })

    let shuttingDown = false
    const shutdown = (signal) => {
      if (shuttingDown) return
      shuttingDown = true
      logger.info(`[Server] Nhận tín hiệu ${signal}, đang đóng kết nối...`)
      const forceTimer = setTimeout(() => {
        logger.error('[Server] Quá thời gian graceful shutdown, thoát cưỡng bức.')
        process.exit(1)
      }, 10_000)
      forceTimer.unref()

      io.close(() => {
        httpServer.close(async () => {
          await mongoose.connection.close().catch(() => {})
          clearTimeout(forceTimer)
          process.exit(0)
        })
      })
    }

    process.on('SIGTERM', () => shutdown('SIGTERM'))
    process.on('SIGINT', () => shutdown('SIGINT'))
    process.on('unhandledRejection', (reason) => {
      logger.error('[Server] Unhandled promise rejection:', reason)
    })
  } catch (error) {
    logger.error('[Server] Không thể khởi động:', error.message)
    process.exit(1)
  }
}

startServer()