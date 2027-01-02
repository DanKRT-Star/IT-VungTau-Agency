import { inspect } from 'node:util'

// Logger gọn, không phụ thuộc thư viện ngoài.
//  - Production: mỗi dòng một JSON ({ time, level, msg, ...meta }) để Render / công cụ log đọc và lọc được.
//  - Dev: dòng chữ dễ đọc.
//  - Mức log chọn bằng LOG_LEVEL = debug | info | warn | error (mặc định: info ở production, debug ở dev).
//  - Tự che các khóa nhạy cảm (mật khẩu, token, cookie, OTP...) nếu lỡ đưa vào meta.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }
const SENSITIVE_KEY = /pass(word)?|token|secret|authorization|cookie|otp|cccd|taxcode/i
const MAX_DEPTH = 4

const isProduction = () => process.env.NODE_ENV === 'production'

const currentThreshold = () => {
  const configured = String(process.env.LOG_LEVEL ?? '').toLowerCase()
  if (configured in LEVELS) return LEVELS[configured]
  return isProduction() ? LEVELS.info : LEVELS.debug
}

export const redact = (value, depth = 0) => {
  if (value == null || typeof value !== 'object') return value
  if (depth >= MAX_DEPTH) return '[…]'
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redact(item, depth + 1))
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) ? '[REDACTED]' : redact(item, depth + 1),
    ])
  )
}

const serializeError = (error) => ({
  name: error.name,
  message: error.message,
  ...(error.code ? { code: error.code } : {}),
  stack: error.stack,
})

// Cho phép gọi như console: logger.error('[Mô-đun] nội dung', error, { projectId })
export const formatLog = (level, args, now = new Date()) => {
  const messageParts = []
  const meta = {}
  for (const arg of args) {
    if (arg instanceof Error) {
      meta.error = serializeError(arg)
      if (messageParts.length === 0) messageParts.push(arg.message)
    } else if (arg !== null && typeof arg === 'object') {
      Object.assign(meta, redact(arg))
    } else if (arg !== undefined) {
      messageParts.push(String(arg))
    }
  }
  return { time: now.toISOString(), level, msg: messageParts.join(' '), ...meta }
}

const render = (entry) => {
  if (isProduction()) return JSON.stringify(entry)
  const { time, level, msg, ...meta } = entry
  const extra = Object.keys(meta).length > 0 ? ` ${inspect(meta, { depth: 4, breakLength: 120 })}` : ''
  return `${time} ${level.toUpperCase().padEnd(5)} ${msg}${extra}`
}

const write = (level, args) => {
  if (LEVELS[level] < currentThreshold()) return
  const line = `${render(formatLog(level, args))}\n`
  ;(LEVELS[level] >= LEVELS.warn ? process.stderr : process.stdout).write(line)
}

const logger = {
  debug: (...args) => write('debug', args),
  info: (...args) => write('info', args),
  warn: (...args) => write('warn', args),
  error: (...args) => write('error', args),
}

export default logger
