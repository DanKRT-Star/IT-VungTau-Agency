import mongoose from 'mongoose'

// Phiếu điều chỉnh hóa đơn: khi dự án bị sửa tiền / gói mà hóa đơn gốc ĐÃ THANH TOÁN (PAID),
// hóa đơn gốc giữ nguyên, phần chênh lệch được ghi ở đây. Chênh lệch có thể âm (giảm) hoặc dương (tăng).
const totalsSchema = new mongoose.Schema(
  {
    subtotal: { type: Number, required: true },
    discountAmount: { type: Number, required: true },
    vatAmount: { type: Number, required: true },
    total: { type: Number, required: true },
  },
  { _id: false }
)

const adjustmentItemSchema = new mongoose.Schema(
  {
    lineId: { type: String, default: null },
    periodStart: { type: Date, default: null },
    periodEnd: { type: Date, default: null },
    description: { type: String, default: '' },
    quantity: { type: Number, default: 0 },
    unit: { type: String, default: '' },
    unitPrice: { type: Number, default: 0 },
    vatRate: { type: Number, default: 0 },
    subtotal: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    vatAmount: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
  },
  { _id: false }
)

const invoiceAdjustmentSchema = new mongoose.Schema(
  {
    adjustmentNumber: { type: String, required: true, unique: true },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, index: true },
    invoiceNumber: { type: String, required: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    projectName: { type: String, default: '', trim: true },
    // Giống Invoice.leadId: dùng để phân quyền xem
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    issuedAt: { type: Date, required: true, default: Date.now },
    reason: { type: String, default: '', trim: true, maxlength: 500 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    before: { type: totalsSchema, required: true },
    after: { type: totalsSchema, required: true },
    delta: { type: totalsSchema, required: true },
    // Nội dung hóa đơn sau điều chỉnh (để đối chiếu)
    afterItems: { type: [adjustmentItemSchema], default: [] },
    // Snapshot các dòng sổ cái thuần chưa VAT tương ứng với trạng thái `after`
    // (dùng để chỉ ghi ADJUSTMENT doanh thu / giá vốn khi khách đã thanh toán / được hoàn chênh lệch)
    hasLedgerSnapshot: { type: Boolean, default: false },
    afterLedgerLines: { type: [mongoose.Schema.Types.Mixed], default: [] },
    // Chỉ có ý nghĩa khi delta.total > 0 (khách còn phải trả thêm)
    paymentStatus: { type: String, enum: ['UNPAID', 'PAID'], default: 'UNPAID' },
    paidAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

// Bất biến: chỉ thêm, không sửa / xóa (cả ở tầng document lẫn query)
invoiceAdjustmentSchema.pre('save', function () {
  if (!this.isNew) throw new Error('Phiếu điều chỉnh là bất biến, không được sửa.')
})
const immutableAdjustment = () => {
  throw new Error('Phiếu điều chỉnh là bất biến, không được sửa hoặc xóa.')
}
invoiceAdjustmentSchema.pre(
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
  immutableAdjustment
)
invoiceAdjustmentSchema.pre('deleteOne', { document: true, query: false }, immutableAdjustment)

const InvoiceAdjustment = mongoose.model('InvoiceAdjustment', invoiceAdjustmentSchema)

export default InvoiceAdjustment
