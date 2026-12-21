import test from 'node:test'
import assert from 'node:assert/strict'
import { formatLog, redact } from '../utils/logger.js'

test('formatLog: ghép chuỗi, gộp object vào meta, đưa Error vào meta.error', () => {
  const now = new Date('2026-01-02T03:04:05.000Z')
  const error = new Error('hỏng')
  const entry = formatLog('error', ['[Mô-đun] lỗi gửi mail', 'chi tiết', { projectId: 'p1' }, error], now)
  assert.equal(entry.time, '2026-01-02T03:04:05.000Z')
  assert.equal(entry.level, 'error')
  assert.equal(entry.msg, '[Mô-đun] lỗi gửi mail chi tiết')
  assert.equal(entry.projectId, 'p1')
  assert.equal(entry.error.message, 'hỏng')
  assert.ok(entry.error.stack)
})

test('formatLog: chỉ có Error thì dùng message làm msg', () => {
  assert.equal(formatLog('error', [new Error('boom')]).msg, 'boom')
})

test('redact: che khóa nhạy cảm ở mọi cấp, giữ nguyên phần còn lại', () => {
  const result = redact({
    user: 'a',
    password: '123',
    nested: { accessToken: 'x', cccd: '079123456789', ok: 1 },
    list: [{ otp: '111111', name: 'n' }],
  })
  assert.equal(result.user, 'a')
  assert.equal(result.password, '[REDACTED]')
  assert.equal(result.nested.accessToken, '[REDACTED]')
  assert.equal(result.nested.cccd, '[REDACTED]')
  assert.equal(result.nested.ok, 1)
  assert.equal(result.list[0].otp, '[REDACTED]')
  assert.equal(result.list[0].name, 'n')
})
