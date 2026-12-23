import express from 'express'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { StatusCodes } from 'http-status-codes'

import authRoutes from '#routes/authRoutes.js'
import customerRoutes from '#routes/customerRoutes.js'
import supporterRoutes from '#routes/supporterRoutes.js'
import vendorRoutes from '#routes/vendorRoutes.js'
import serviceRoutes from '#routes/serviceRoutes.js'
import projectRoutes from '#routes/projectRoutes.js'
import auditRoutes from '#routes/auditRoutes.js'
import statsRoutes from '#routes/statsRoutes.js'
import invoiceRoutes from '#routes/invoiceRoutes.js'
import workspaceRoutes from '#routes/workspaceRoutes.js'
import { protectedRoute } from '#middlewares/authMiddleware.js'
import { errorHandler } from '#middlewares/errorHandler.js'
import { securityHeaders } from '#middlewares/securityHeaders.js'
import { apiLimiter } from '#middlewares/rateLimiter.js'
import { fail } from '#utils/response.js'

const app = express()

// Số lớp proxy phía trước server: Render = 1; nếu đi qua Vercel rewrite thì thường là 2.
// Chỉnh bằng biến môi trường TRUST_PROXY_HOPS. Sai số này thì mọi người dùng bị coi là cùng một IP
// (rate limit chặn nhầm cả công ty, audit log ghi IP sai).
const proxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? '', 10)
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', Number.isInteger(proxyHops) && proxyHops >= 0 ? proxyHops : 1)
}

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((item) => item.trim().replace(/\/+$/, ''))
  .filter(Boolean)

app.disable('x-powered-by')
app.use(securityHeaders)

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true)
      if (allowedOrigins.includes(origin.replace(/\/+$/, ''))) return callback(null, true)
      const error = new Error('Origin không được phép truy cập API')
      error.statusCode = 403
      return callback(error)
    },
    credentials: true,
  })
)

app.use(express.json({ limit: '1mb' }))
// Express 5 để req.body là undefined khi request không có body: gán {} để controller destructure an toàn
app.use((req, res, next) => {
  req.body ??= {}
  next()
})
app.use(cookieParser())

app.get('/api/health', (req, res) => {
  return res.status(StatusCodes.OK).json({
    success: true,
    message: 'API đang hoạt động',
  })
})

// Public: signin / refresh / signout (me và users tự có protectedRoute bên trong)
app.use('/api/v1/auth', authRoutes)

// Mọi route nghiệp vụ phải đăng nhập
app.use('/api/v1/stats', protectedRoute, apiLimiter, statsRoutes)
app.use('/api/v1/customers', protectedRoute, apiLimiter, customerRoutes)
app.use('/api/v1/supporters', protectedRoute, apiLimiter, supporterRoutes)
app.use('/api/v1/vendors', protectedRoute, apiLimiter, vendorRoutes)
app.use('/api/v1/services', protectedRoute, apiLimiter, serviceRoutes)
app.use('/api/v1/projects', protectedRoute, apiLimiter, projectRoutes)
app.use('/api/v1/invoices', protectedRoute, apiLimiter, invoiceRoutes)
app.use('/api/v1/audit-logs', protectedRoute, apiLimiter, auditRoutes)
app.use('/api/v1/workspace', protectedRoute, apiLimiter, workspaceRoutes)

app.use('/api', (req, res) => fail(res, StatusCodes.NOT_FOUND, 'Không tìm thấy đường dẫn'))
app.use(errorHandler)

export default app