import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import Invoice from '#models/Invoice.js'
import { computeInvoiceBalance } from '#domain/invoiceBalance.js'

const groupByInvoice = (docs) => {
  const map = new Map()
  for (const doc of docs) {
    const key = String(doc.invoiceId)
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(doc)
  }
  return map
}

// Map invoiceId -> số dư (chỉ hóa đơn đã thanh toán)
export const loadInvoiceBalances = async (invoices, session = null) => {
  const paid = invoices.filter((invoice) => invoice.paymentStatus === 'PAID')
  const balances = new Map()
  if (paid.length === 0) return balances

  const filter = { invoiceId: { $in: paid.map((invoice) => invoice._id) } }
  // Chạy lần lượt: một session của transaction không dùng song song được
  const adjustments = await InvoiceAdjustment.find(filter).session(session).lean()
  const settlements = await InvoiceSettlement.find(filter).session(session).lean()
  const adjustmentMap = groupByInvoice(adjustments)
  const settlementMap = groupByInvoice(settlements)

  for (const invoice of paid) {
    const key = String(invoice._id)
    balances.set(
      key,
      computeInvoiceBalance({
        invoice,
        adjustments: adjustmentMap.get(key),
        settlements: settlementMap.get(key),
      })
    )
  }
  return balances
}

// Map customerId -> số hóa đơn đã thanh toán còn chênh lệch chưa thu / chưa hoàn
export const countOpenBalancesByCustomer = async (customerIds, session = null) => {
  const invoiceIds = await InvoiceAdjustment.distinct('invoiceId', {
    customerId: { $in: customerIds },
  }).session(session)
  const counts = new Map()
  if (invoiceIds.length === 0) return counts
  const invoices = await Invoice.find({ _id: { $in: invoiceIds } })
    .select('customerId paymentStatus total')
    .session(session)
    .lean()
  const balances = await loadInvoiceBalances(invoices, session)
  for (const invoice of invoices) {
    if (!balances.get(String(invoice._id))) continue
    const key = String(invoice.customerId)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return counts
}
