import test from 'node:test'
import assert from 'node:assert/strict'
import { computeInvoiceBalance, findReversibleSettlement } from '../utils/invoiceBalance.js'
import { getVnMonthKey, getVnMonthRange } from '../utils/kpiMonth.js'
import { buildPmKpi } from '../utils/staffKpi.js'

const invoice = { total: 10_000_000, paymentStatus: 'PAID' }
const adj = (day, total, delta, paymentStatus = 'UNPAID') => ({
  _id: String(day),
  issuedAt: new Date(Date.UTC(2026, 0, day)),
  after: { total },
  delta: { total: delta },
  paymentStatus,
})

test('phiếu tăng và phiếu giảm tự bù nhau', () => {
  const up = adj(1, 11_000_000, 1_000_000)
  const down = adj(2, 10_000_000, -1_000_000)
  assert.equal(computeInvoiceBalance({ invoice, adjustments: [up] }), 1_000_000)
  assert.equal(computeInvoiceBalance({ invoice, adjustments: [down, up] }), 0)
})

test('đã thu thêm rồi giảm thì phải hoàn; đã hoàn thì hết nợ', () => {
  const adjustments = [adj(1, 11_000_000, 1_000_000), adj(2, 10_000_000, -1_000_000)]
  const settlements = [{ amount: 1_000_000 }]
  assert.equal(computeInvoiceBalance({ invoice, adjustments, settlements }), -1_000_000)
  settlements.push({ amount: -1_000_000 })
  assert.equal(computeInvoiceBalance({ invoice, adjustments, settlements }), 0)
})

test('phiếu cũ đã đánh dấu thu được tính là đã thu; hóa đơn chưa trả không có số dư', () => {
  const adjustments = [adj(1, 11_000_000, 1_000_000, 'PAID')]
  assert.equal(computeInvoiceBalance({ invoice, adjustments }), 0)
  assert.equal(computeInvoiceBalance({ invoice: { total: 1, paymentStatus: 'UNPAID' } }), null)
})

test('chỉ hủy được lần thu / hoàn gần nhất còn hiệu lực', () => {
  const a = { _id: 'a', createdAt: new Date(1), amount: 5 }
  const b = { _id: 'b', createdAt: new Date(2), amount: -2 }
  const undoB = { _id: 'c', createdAt: new Date(3), amount: 2, reversalOf: 'b' }
  assert.equal(findReversibleSettlement([a, b])._id, 'b')
  assert.equal(findReversibleSettlement([a, b, undoB])._id, 'a')
  assert.equal(findReversibleSettlement([]), null)
})

test('nhận diện trọn tháng theo giờ Việt Nam', () => {
  const { from, to } = getVnMonthRange('2026-11')
  assert.equal(from.toISOString(), '2026-10-31T17:00:00.000Z')
  assert.equal(to.toISOString(), '2026-11-30T17:00:00.000Z')
  assert.equal(getVnMonthKey(from, to), '2026-11')
  assert.equal(getVnMonthKey(from, new Date(to.getTime() - 1)), null)
  assert.equal(getVnMonthRange('2026-13'), null)
})

test('dự án hoàn thành được tính cho PM lúc hoàn thành, không theo PM mới', () => {
  const done = { status: 'COMPLETED', completedAt: new Date('2026-11-10'), deadline: new Date('2026-11-20') }
  const base = {
    from: new Date('2026-11-01'),
    to: new Date('2026-12-01'),
    now: new Date('2026-12-02'),
    openCards: [],
    totalCards: 0,
    doneCardsCount: 0,
    teamCardsDone: 0,
    teamTasksDone: 0,
    ledgerEvents: [],
  }
  // PM mới: đang phụ trách nhưng không hoàn thành; PM cũ: ngược lại
  assert.equal(buildPmKpi({ ...base, projects: [done], completedProjects: [] }).metrics.completed, 0)
  assert.equal(buildPmKpi({ ...base, projects: [], completedProjects: [done] }).metrics.completed, 1)
})
