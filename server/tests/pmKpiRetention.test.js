import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { buildPmKpi } from '../utils/staffKpi.js'
import { retentionOutcome, buildRenewedDueKeys } from '../utils/retention.js'
import { SYSTEM_ACTOR_NAME } from '../utils/constants.js'

const id = () => new mongoose.Types.ObjectId()
const from = new Date('2026-01-01T00:00:00.000Z')
const to = new Date('2026-02-01T00:00:00.000Z')
const pm = id()
const otherPm = id()
const itemA = String(id())
const itemB = String(id())

const kpi = (extra) =>
  buildPmKpi({
    from,
    to,
    now: to,
    projects: [],
    openCards: [],
    totalCards: 0,
    doneCardsCount: 0,
    teamCardsDone: 0,
    teamTasksDone: 0,
    ...extra,
  })

const due = (day) => new Date(`2026-01-${String(day).padStart(2, '0')}T00:00:00.000Z`)

test('PM KPI counts renewals and churn by due date, like the stats page', () => {
  const result = kpi({
    leadId: pm,
    ledgerEvents: [
      // gia hạn ngày 28/12 cho kỳ đáo hạn 10/01: tính vào kỳ 01/2026 theo ngày đáo hạn
      { eventType: 'RENEWAL', leadId: pm, serviceItemId: itemA, occurredAt: new Date('2025-12-28'), previousEndDate: due(10) },
      { eventType: 'CHURN', leadId: pm, serviceItemId: itemB, occurredAt: due(20), previousEndDate: due(20), lines: [] },
    ],
  })
  assert.equal(result.metrics.renewals, 1)
  assert.equal(result.metrics.churn, 1)
})

test('churn of a period that was renewed late is not counted, even when another PM renewed it', () => {
  const result = kpi({
    leadId: pm,
    ledgerEvents: [
      { eventType: 'CHURN', leadId: pm, serviceItemId: itemA, occurredAt: due(10), previousEndDate: due(10) },
      // gia hạn muộn do PM khác xử lý, cùng ngày đáo hạn
      { eventType: 'RENEWAL', leadId: otherPm, serviceItemId: itemA, occurredAt: new Date('2026-03-01'), previousEndDate: due(10) },
    ],
  })
  assert.equal(result.metrics.churn, 0)
  assert.equal(result.metrics.renewals, 0) // lần gia hạn đó thuộc PM khác
})

test('events of other PMs are not counted for this PM', () => {
  const result = kpi({
    leadId: pm,
    ledgerEvents: [
      { eventType: 'CHURN', leadId: otherPm, serviceItemId: itemA, occurredAt: due(5), previousEndDate: due(5) },
      { eventType: 'RENEWAL', leadId: otherPm, serviceItemId: itemB, occurredAt: due(6), previousEndDate: due(6) },
    ],
  })
  assert.equal(result.metrics.churn, 0)
  assert.equal(result.metrics.renewals, 0)
})

test('system-initiated cancel / pause is not held against the PM', () => {
  const at = due(15)
  const result = kpi({
    projects: [
      {
        status: 'CANCELLED',
        createdAt: from,
        statusHistory: [
          { to: 'PAUSED', at, by: null, byName: SYSTEM_ACTOR_NAME },
          { to: 'CANCELLED', at, by: null, byName: SYSTEM_ACTOR_NAME },
        ],
      },
      {
        status: 'CANCELLED',
        createdAt: from,
        statusHistory: [{ to: 'CANCELLED', at, by: id(), byName: 'Admin' }],
      },
    ],
    ledgerEvents: [],
  })
  assert.equal(result.metrics.cancelled, 1)
  assert.equal(result.metrics.paused, 0)
})

test('retentionOutcome is shared: same classification for stats and KPI', () => {
  const events = [
    { eventType: 'CHURN', serviceItemId: itemA, occurredAt: due(10), previousEndDate: due(10) },
    { eventType: 'RENEWAL', serviceItemId: itemA, occurredAt: due(20), previousEndDate: due(10) },
    { eventType: 'CHURN', serviceItemId: itemB, occurredAt: due(12), previousEndDate: due(12) },
  ]
  const keys = buildRenewedDueKeys(events)
  const inRange = (d) => d && new Date(d) >= from && new Date(d) < to
  assert.deepEqual(
    events.map((event) => retentionOutcome(event, keys, inRange)),
    [null, 'renewed', 'churned']
  )
})
