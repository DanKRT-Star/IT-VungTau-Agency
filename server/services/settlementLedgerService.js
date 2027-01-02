// Đối chiếu sổ cái khi phát sinh lần thu thêm / hoàn tiền chênh lệch (InvoiceSettlement)
// hoặc khi admin đảo ngược lần thu / hoàn tiền đó.
// Nguyên tắc:
// - Doanh thu / giá vốn chỉ được cập nhật bằng sự kiện ADJUSTMENT mới khi tiền thực sự đã thu thêm hoặc hoàn lại.
// - Luôn ghi vào thời điểm giao dịch thực tế (effectiveAt), không ghi đè kỳ quá khứ.
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import { getActiveProjectEvents, recordLedgerEvents } from '#domain/ledger.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'

const MONEY_FIELDS = [
  'grossRevenue',
  'revenue',
  'cost',
  'discountGross',
  'discountExVat',
  'discountVat',
]

const EPSILON = 1e-6

const sumLinesByLineId = (lines = []) => {
  const map = new Map()
  for (const line of lines) {
    if (!line?.lineId) continue
    const key = String(line.lineId)
    const existing = map.get(key)
    const next = {
      ...(existing || line),
      lineId: key,
    }
    for (const field of MONEY_FIELDS) {
      next[field] = Number(existing?.[field] || 0) + Number(line[field] || 0)
    }
    map.set(key, next)
  }
  return map
}

const computeLineDelta = (targetLines = [], bookedLines = []) => {
  const targetMap = sumLinesByLineId(targetLines)
  const bookedMap = sumLinesByLineId(bookedLines)
  const keys = new Set([...targetMap.keys(), ...bookedMap.keys()])
  const deltas = []

  for (const key of keys) {
    const target = targetMap.get(key)
    const booked = bookedMap.get(key)
    const base = target || booked
    const line = {
      lineId: key,
      serviceItemId: base.serviceItemId ?? null,
      kind: base.kind,
      serviceId: base.serviceId ?? null,
      vendorId: base.vendorId ?? null,
      packageId: base.packageId ?? null,
      packageName: base.packageName || '',
      vatRate: Number(base.vatRate || 0),
    }
    let changed = false
    for (const field of MONEY_FIELDS) {
      const value = Number(target?.[field] || 0) - Number(booked?.[field] || 0)
      line[field] = Math.abs(value) <= EPSILON ? 0 : value
      if (line[field] !== 0) changed = true
    }
    if (changed) deltas.push(line)
  }

  return deltas
}

// Đối chiếu trực tiếp dòng sổ cái của hóa đơn về snapshot đích (dùng khi điều chỉnh làm balance = 0
// hoặc khi chỉ đổi giá vốn trên hóa đơn đã có phiếu điều chỉnh).
export const reconcileLedgerLinesToTarget = async ({
  invoice,
  targetLines,
  customerName = '',
  effectiveAt = new Date(),
  settlementId = null,
  session,
}) => {
  if (!invoice || !Array.isArray(targetLines)) return null
  const activeEvents = await getActiveProjectEvents(invoice.projectId, session)
  const bookedInvoiceEvents = activeEvents.filter(
    (ev) => String(ev.invoiceId ?? '') === String(invoice._id) && ev.eventType !== 'CHURN'
  )
  const bookedLines = bookedInvoiceEvents.flatMap((ev) => ev.lines || [])
  const deltaLines = computeLineDelta(targetLines, bookedLines)
  if (deltaLines.length === 0) return null

  const [created] = await recordLedgerEvents(
    [
      {
        eventType: 'ADJUSTMENT',
        isInitial: false,
        occurredAt: effectiveAt,
        customerId: invoice.customerId ?? null,
        lines: deltaLines,
      },
    ],
    {
      projectId: invoice.projectId,
      projectName: invoice.projectName || '',
      leadId: invoice.leadId ?? null,
      customerName: customerName || invoice.customerName || '',
      invoiceId: invoice._id,
      ...(settlementId ? { settlementId } : {}),
    },
    session
  )
  return created || null
}

// Gọi SAU KHI đã lưu InvoiceSettlement mới trong cùng transaction.
// Chỉ ghi ADJUSTMENT khi số dư sau thu/hoàn về đúng 0 và phiếu điều chỉnh cuối có hasLedgerSnapshot.
export const reconcileLedgerOnSettlement = async ({
  invoice,
  settlement,
  customerName = '',
  effectiveAt = new Date(),
  session,
}) => {
  if (!invoice || !settlement || invoice.paymentStatus !== 'PAID') return null

  const newBalance = (await loadInvoiceBalances([invoice], session)).get(String(invoice._id)) ?? 0
  if (newBalance !== 0) return null

  const latestAdjustment = await InvoiceAdjustment.findOne({
    invoiceId: invoice._id,
  })
    .sort({ issuedAt: -1, _id: -1 })
    .session(session)
    .lean()
  if (!latestAdjustment?.hasLedgerSnapshot) return null

  return reconcileLedgerLinesToTarget({
    invoice,
    targetLines: latestAdjustment.afterLedgerLines || [],
    customerName: customerName || latestAdjustment.customerName || '',
    effectiveAt,
    settlementId: settlement._id,
    session,
  })
}

// Gọi SAU KHI đã lưu InvoiceSettlement đảo ngược trong cùng transaction.
export const reverseLedgerOnSettlementReversal = async ({
  invoice,
  reversalSettlement,
  reversedSettlementId,
  customerName = '',
  effectiveAt = new Date(),
  session,
}) => {
  if (!invoice || !reversalSettlement || !reversedSettlementId) return null

  const activeEvents = await getActiveProjectEvents(invoice.projectId, session)
  const targetEvents = activeEvents.filter(
    (ev) =>
      String(ev.invoiceId ?? '') === String(invoice._id) &&
      String(ev.settlementId ?? '') === String(reversedSettlementId) &&
      (ev.lines || []).length > 0
  )
  if (targetEvents.length === 0) return null

  const combinedLines = targetEvents.flatMap((ev) => ev.lines || [])
  const reversalLines = computeLineDelta([], combinedLines)
  if (reversalLines.length === 0) return null

  const [created] = await recordLedgerEvents(
    [
      {
        eventType: 'ADJUSTMENT',
        isInitial: false,
        occurredAt: effectiveAt,
        customerId: invoice.customerId ?? null,
        lines: reversalLines,
      },
    ],
    {
      projectId: invoice.projectId,
      projectName: invoice.projectName || targetEvents[0].projectName || '',
      leadId: targetEvents[0].leadId ?? invoice.leadId ?? null,
      customerName: customerName || invoice.customerName || targetEvents[0].customerName || '',
      invoiceId: invoice._id,
      settlementId: reversalSettlement._id,
    },
    session
  )
  return created || null
}
