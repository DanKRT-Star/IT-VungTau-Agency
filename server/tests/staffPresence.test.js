import assert from 'node:assert/strict'
import test from 'node:test'
import { resolvePresencePeriod, STAFF_INACTIVITY_TIMEOUT_MS } from '../utils/staffPresence.js'

test('keeps a recently active period online until its inactivity timeout', () => {
  const lastActivityAt = new Date('2026-12-07T01:00:00.000Z')
  const snapshot = resolvePresencePeriod(
    { lastActivityAt, endedAt: null, endReason: null },
    new Date(lastActivityAt.getTime() + STAFF_INACTIVITY_TIMEOUT_MS - 1)
  )

  assert.deepEqual(snapshot, { endedAt: null, endReason: null, isOnline: true })
})

test('marks an unclosed period offline at the five-minute inactivity boundary', () => {
  const lastActivityAt = new Date('2026-12-07T01:00:00.000Z')
  const snapshot = resolvePresencePeriod(
    { lastActivityAt, endedAt: null, endReason: null },
    new Date(lastActivityAt.getTime() + STAFF_INACTIVITY_TIMEOUT_MS)
  )

  assert.equal(snapshot.endedAt.toISOString(), '2026-12-07T01:05:00.000Z')
  assert.equal(snapshot.endReason, 'timeout')
  assert.equal(snapshot.isOnline, false)
})

test('preserves an explicit logout time instead of the inactivity boundary', () => {
  const lastActivityAt = new Date('2026-12-07T01:00:00.000Z')
  const endedAt = new Date('2026-12-07T01:02:00.000Z')
  const snapshot = resolvePresencePeriod(
    { lastActivityAt, endedAt, endReason: 'logout' },
    new Date('2026-12-07T01:03:00.000Z')
  )

  assert.deepEqual(snapshot, { endedAt, endReason: 'logout', isOnline: false })
})
