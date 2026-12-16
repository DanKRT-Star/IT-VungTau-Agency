// utils/ledger.js
import FinancialEvent from '#models/FinancialEvent.js'

// events: mảng object do createInitialSaleEvent / createServiceSaleEvent / createFinancialAdjustmentEvent /
// createRenewalEvent / createChurnEvent trả về (null sẽ bị bỏ qua).
// ctx: { projectId, projectName, leadId, customerName, invoiceId? }
// Nếu event đã có invoiceId riêng thì giữ nguyên, không bị ctx.invoiceId ghi đè.
export const buildLedgerDocs = (events, ctx) =>
  events.filter(Boolean).map(({ _id, ...event }) => ({
    ...event,
    projectId: ctx.projectId,
    projectName: ctx.projectName,
    leadId: ctx.leadId ?? null,
    customerName: ctx.customerName || '',
    invoiceId: event.invoiceId ?? ctx.invoiceId ?? null,
  }))

// Luôn truyền `session` để ghi sổ cái CÙNG transaction với thay đổi dự án / hóa đơn
export const recordLedgerEvents = async (events, ctx, session) => {
  const docs = buildLedgerDocs(events, ctx)
  if (docs.length === 0) return []
  return FinancialEvent.insertMany(docs, { session })
}
