import mongoose from 'mongoose'

// Một lần thu thêm / hoàn tiền chênh lệch của hóa đơn đã thanh toán (sau khi có phiếu điều chỉnh).
// amount > 0: đã thu thêm của khách; amount < 0: đã hoàn cho khách. Chỉ thêm, không sửa / xóa:
// ghi nhầm thì tạo một dòng đảo ngược (reversalOf).
const schema = new mongoose.Schema(
  {
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, index: true },
    invoiceNumber: { type: String, required: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    amount: {
      type: Number,
      required: true,
      validate: {
        validator: (v) => Number.isFinite(v) && v !== 0,
        message: 'Số tiền thu / hoàn chênh lệch phải khác 0',
      },
    },
    note: { type: String, default: '', trim: true, maxlength: 500 },
    // Thời điểm chuyển tiền / hoàn tiền thực tế (nếu khác lúc ghi nhận audit createdAt)
    occurredAt: { type: Date, default: null },
    reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: 'InvoiceSettlement', default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

schema.pre('save', function () {
  if (!this.isNew) throw new Error('Lần thu / hoàn tiền là bất biến, không được sửa.')
})
const immutableSettlement = () => {
  throw new Error('Lần thu / hoàn tiền là bất biến, không được sửa hoặc xóa.')
}
schema.pre(
  [
    'updateOne',
    'updateMany',
    'replaceOne',
    'findOneAndUpdate',
    'findOneAndReplace',
    'deleteOne',
    'deleteMany',
    'findOneAndDelete',
  ],
  immutableSettlement
)
schema.pre('deleteOne', { document: true, query: false }, immutableSettlement)

export default mongoose.model('InvoiceSettlement', schema)
