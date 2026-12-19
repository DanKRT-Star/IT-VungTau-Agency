import test from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import Project from '../models/Project.js'
import { isDuplicateRenewal } from '../services/projectService.js'
import {
  buildSupersededEventCopies,
  filterActiveEvents,
  findChurnEventsOfPeriod,
} from '../utils/ledger.js'
import { buildRenewedDueKeys, isChurnRenewedLater } from '../utils/retention.js'

const id = () => new mongoose.Types.ObjectId()
const D = (iso) => new Date(iso)

test('Project bật optimisticConcurrency để save() bản cũ bị VersionError', () => {
  assert.equal(Project.schema.options.optimisticConcurrency, true)
})

test('isDuplicateRenewal: cùng thời lượng trong vài giây là trùng, khác thời lượng hoặc đã lâu thì không', () => {
  const now = D('2026-06-01T10:00:10.000Z')
  const item = { renewals: [{ duration: 1, renewedAt: D('2026-06-01T10:00:08.000Z') }] }
  assert.equal(isDuplicateRenewal(item, 1, now), true)
  assert.equal(isDuplicateRenewal(item, 2, now), false)
  assert.equal(isDuplicateRenewal(item, 1, D('2026-06-01T10:01:00.000Z')), false)
  assert.equal(isDuplicateRenewal({ renewals: [] }, 1, now), false)
  assert.equal(isDuplicateRenewal({}, 1, now), false)
})

test('findChurnEventsOfPeriod chỉ lấy CHURN của đúng gói và đúng cuối kỳ', () => {
  const itemId = String(id())
  const E0 = D('2026-01-01T00:00:00.000Z')
  const E1 = D('2027-01-01T00:00:00.000Z')
  const churnE0 = { _id: id(), eventType: 'CHURN', serviceItemId: itemId, previousEndDate: E0 }
  const churnE1 = { _id: id(), eventType: 'CHURN', serviceItemId: itemId, previousEndDate: E1 }
  const otherItem = { _id: id(), eventType: 'CHURN', serviceItemId: String(id()), previousEndDate: E1 }
  const renewal = { _id: id(), eventType: 'RENEWAL', serviceItemId: itemId, previousEndDate: E1 }

  const found = findChurnEventsOfPeriod([churnE0, churnE1, otherItem, renewal], itemId, [E1, null])
  assert.deepEqual(found.map((e) => String(e._id)), [String(churnE1._id)])
  assert.deepEqual(findChurnEventsOfPeriod([churnE1], itemId, []), [])
})

test('hủy gia hạn: CHURN cuối kỳ bị thay bằng ADJUSTMENT rỗng nên không còn tính churn hai lần', () => {
  const itemId = String(id())
  const E0 = D('2026-01-01T00:00:00.000Z')
  const E1 = D('2027-01-01T00:00:00.000Z')
  const ctx = { projectId: id(), projectName: 'P', leadId: null, customerId: id(), customerName: 'C' }

  // gói hết hạn (churn E0) -> gia hạn -> hết hạn lần nữa (churn E1)
  const churnE0 = { _id: id(), eventType: 'CHURN', serviceItemId: itemId, previousEndDate: E0, lines: [], occurredAt: E0 }
  const renewal = { _id: id(), eventType: 'RENEWAL', serviceItemId: itemId, previousEndDate: E0, lines: [], occurredAt: D('2026-02-01') }
  const churnE1 = { _id: id(), eventType: 'CHURN', serviceItemId: itemId, previousEndDate: E1, lines: [], occurredAt: E1 }
  const ledger = [churnE0, renewal, churnE1]

  // Trước khi hủy: churn E0 được coi là "đã gia hạn bù", chỉ churn E1 là churn thật
  const before = filterActiveEvents(ledger)
  const keysBefore = buildRenewedDueKeys(before)
  assert.equal(isChurnRenewedLater(churnE0, keysBefore), true)
  assert.equal(isChurnRenewedLater(churnE1, keysBefore), false)

  // Hủy gia hạn: thay renewal + churn E1 bằng ADJUSTMENT rỗng (đúng như controller làm)
  const stale = findChurnEventsOfPeriod(before, itemId, [E1])
  const copies = [
    ...buildSupersededEventCopies([renewal], ctx, new Map([[String(renewal._id), { lines: [] }]])),
    ...buildSupersededEventCopies(stale, ctx, new Map(stale.map((e) => [String(e._id), { lines: [] }]))),
  ].map((c) => ({ ...c, _id: id(), eventType: 'ADJUSTMENT', previousEndDate: null, serviceItemId: null }))

  const after = filterActiveEvents([...ledger, ...copies])
  const churns = after.filter((e) => e.eventType === 'CHURN')
  assert.deepEqual(churns.map((e) => String(e._id)), [String(churnE0._id)], 'chỉ còn churn của hạn cũ')
  assert.equal(after.some((e) => e.eventType === 'RENEWAL'), false)
  // Churn hạn cũ trở lại là churn chưa được gia hạn bù
  assert.equal(isChurnRenewedLater(churnE0, buildRenewedDueKeys(after)), false)
  // Sổ cái gốc vẫn còn nguyên (chỉ thêm, không sửa)
  assert.equal(ledger.length, 3)
})
