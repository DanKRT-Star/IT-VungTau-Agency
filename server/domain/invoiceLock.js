// All callers must use the same transaction/session. A write conflicts with
// concurrent payment, settlement and correction transactions.
import Invoice from '#models/Invoice.js'
export const lockInvoice = async (id, session, scope = {}) => {
  if (!session) throw new Error('Invoice lock requires a transaction')
  const result = await Invoice.updateOne({ _id: id, ...scope }, { $inc: { settlementSeq: 1 } }, { session })
  if (!result.matchedCount) return null
  return Invoice.findOne({ _id: id, ...scope }).session(session)
}
