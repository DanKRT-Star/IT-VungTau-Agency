// Công nợ của một hóa đơn ĐÃ THANH TOÁN = tổng mới nhất (theo phiếu điều chỉnh cuối) - số tiền đã thu.
// Dương: khách còn phải trả thêm. Âm: phải hoàn lại cho khách. Các phiếu tăng / giảm tự bù nhau.
// Hóa đơn chưa thanh toán trả về null (được tính là chưa thu toàn bộ, không qua số dư này).
export const computeInvoiceBalance = ({ invoice, adjustments = [], settlements = [] }) => {
  if (invoice.paymentStatus !== 'PAID') return null
  const ordered = [...adjustments].sort(
    (a, b) =>
      new Date(a.issuedAt) - new Date(b.issuedAt) || String(a._id).localeCompare(String(b._id))
  )
  const latestTotal = ordered.length ? ordered[ordered.length - 1].after.total : invoice.total
  // Dữ liệu cũ: phiếu tăng từng được đánh dấu "đã thu" riêng lẻ thì tính là tiền đã thu
  const legacyCollected = ordered
    .filter((adj) => adj.paymentStatus === 'PAID' && adj.delta.total > 0)
    .reduce((sum, adj) => sum + adj.delta.total, 0)
  const settled = settlements.reduce((sum, item) => sum + item.amount, 0)
  return Math.round(latestTotal - invoice.total - legacyCollected - settled)
}

// Lần thu / hoàn gần nhất còn hiệu lực (chưa bị đảo ngược, bản thân không phải dòng đảo ngược)
export const findReversibleSettlement = (settlements = []) => {
  const reversed = new Set(settlements.map((s) => String(s.reversalOf ?? '')))
  return (
    [...settlements]
      .sort(
        (a, b) =>
          new Date(a.createdAt) - new Date(b.createdAt) || String(a._id).localeCompare(String(b._id))
      )
      .reverse()
      .find((s) => !s.reversalOf && !reversed.has(String(s._id))) ?? null
  )
}
