import test from 'node:test'
import assert from 'node:assert/strict'
import Customer from '../models/Customer.js'
import { validateEnv } from '../utils/env.js'
import {
  REFRESH_TOKEN_TTL,
  SESSION_ABSOLUTE_TTL,
  nextSessionExpiry,
} from '../utils/refreshToken.js'

const DAY = 24 * 60 * 60 * 1000

test('nextSessionExpiry: trượt thêm hạn refresh nhưng không vượt hạn tuyệt đối của phiên', () => {
  const created = new Date('2026-01-01T00:00:00.000Z')

  const early = new Date(created.getTime() + 2 * DAY)
  assert.equal(nextSessionExpiry(created, early).getTime(), early.getTime() + REFRESH_TOKEN_TTL)

  const late = new Date(created.getTime() + 25 * DAY)
  assert.equal(
    nextSessionExpiry(created, late).getTime(),
    created.getTime() + SESSION_ABSOLUTE_TTL
  )
})

test('validateEnv: thiếu biến bắt buộc thì báo lỗi, đủ thì chỉ trả cảnh báo', () => {
  assert.throws(() => validateEnv({ MONGO_URI: 'mongodb://x' }), /ACCESS_TOKEN_SECRET/)
  const { warnings } = validateEnv({ MONGO_URI: 'mongodb://x', ACCESS_TOKEN_SECRET: 'short' })
  assert.ok(warnings.some((w) => w.includes('32 ký tự')))
  const ok = validateEnv({ MONGO_URI: 'mongodb://x', ACCESS_TOKEN_SECRET: 'a'.repeat(40) })
  assert.deepEqual(ok.warnings, [])
})

test('Customer.email chỉ nhận đúng một địa chỉ', () => {
  const check = (email) => new Customer({ email }).validateSync(['email'])
  assert.equal(check('khach@example.com'), undefined)
  for (const bad of ['a@x.com, b@y.com', 'a@x.com;b@y.com', 'a b@x.com', 'khong-hop-le', '<a@x.com>']) {
    assert.ok(check(bad)?.errors?.email, `phải từ chối: ${bad}`)
  }
})
