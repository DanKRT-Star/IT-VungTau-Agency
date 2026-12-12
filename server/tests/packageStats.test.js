import assert from 'node:assert/strict'
import test from 'node:test'
import { addRecentPackageTransactions } from '../utils/packageStats.js'

const DAY = 24 * 60 * 60 * 1000

test('counts sale and renewal package activity in the rolling six-month window', () => {
  const now = new Date('2026-12-05T00:00:00.000Z')
  const sixMonthsAgo = new Date(now.getTime() - 183 * DAY)
  const counts = new Map()

  addRecentPackageTransactions(
    {
      eventType: 'SALE',
      occurredAt: new Date(now.getTime() - 120 * DAY),
      lines: [
        { kind: 'SERVICE', packageId: 'package-1' },
        { kind: 'WEB', packageId: 'not-a-service-package' },
        { kind: 'SERVICE', packageId: null },
      ],
    },
    sixMonthsAgo,
    now,
    counts
  )
  addRecentPackageTransactions(
    {
      eventType: 'RENEWAL',
      occurredAt: now,
      lines: [{ kind: 'SERVICE', packageId: 'package-1' }],
    },
    sixMonthsAgo,
    now,
    counts
  )
  addRecentPackageTransactions(
    {
      eventType: 'SALE',
      occurredAt: new Date(sixMonthsAgo.getTime() - 1),
      lines: [{ kind: 'SERVICE', packageId: 'package-1' }],
    },
    sixMonthsAgo,
    now,
    counts
  )

  assert.deepEqual([...counts.entries()], [['package-1', 2]])
})
