import mongoose from 'mongoose'

const invoiceItemSchema = new mongoose.Schema(
  {
    lineId: { type: String, default: null },
    description: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, default: 'gói' },
    unitPrice: { type: Number, required: true, min: 0 },
    vatRate: { type: Number, default: 0, min: 0, max: 100 },
    subtotal: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    vatAmount: { type: Number, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    periodStart: { type: Date, default: null },
    periodEnd: { type: Date, default: null },
  },
  { _id: false }
)

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true },
    projectId: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
    // Kĩ thuật phụ trách dự án tại thời điểm xuất hóa đơn (snapshot, dùng để phân quyền xem khi dự án đã bị xóa)
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    sourceType: { type: String, enum: ['SALE', 'RENEWAL'], required: true },
    issuedAt: { type: Date, required: true, default: Date.now },
    customerName: { type: String, required: true, trim: true },
    customerPhone: { type: String, default: '', trim: true },
    customerEmail: { type: String, default: '', trim: true },
    customerAddress: { type: String, default: '', trim: true },
    projectName: { type: String, required: true, trim: true },
    items: { type: [invoiceItemSchema], required: true },
    subtotal: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    vatAmount: { type: Number, default: 0, min: 0 },
    total: { type: Number, required: true, min: 0 },
    // DRAFT: hóa đơn nháp của dự án chờ thu tiền. VOID: đã hủy cùng dự án hoặc do hủy ticket khi chưa thu.
    paymentStatus: { type: String, enum: ['DRAFT', 'UNPAID', 'PAID', 'VOID'], default: 'UNPAID', index: true },
    voidedAt: { type: Date, default: null },
    statusBeforeVoid: { type: String, enum: ['DRAFT', 'UNPAID', null], default: null },
    voidedPermanently: { type: Boolean, default: false },
    paidAt: { type: Date, default: null },
    // Gắn với ticket SERVICE_RENEW / SERVICE_ADD đã duyệt: khi hóa đơn PAID sẽ tự động thực thi đúng một lần
    sourceTicketId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', default: null, index: true },
    pendingAction: { type: mongoose.Schema.Types.Mixed, default: null },
    appliedAt: { type: Date, default: null },
    // Tăng mỗi lần thu / hoàn chênh lệch để hai thao tác đồng thời không cùng ghi
    settlementSeq: { type: Number, default: 0 },
  },
  { timestamps: true }
)

// Lưu snapshot trạng thái gốc khi đọc từ DB / sau khi lưu để pre('save') kiểm tra đúng trạng thái đã bền vững
const rememberOriginalInvoiceState = (doc) => {
  doc.$locals = doc.$locals || {}
  doc.$locals.originalPaymentStatus = doc.paymentStatus
  doc.$locals.originalVoidedPermanently = Boolean(doc.voidedPermanently)
  doc.$locals.originalAppliedAt = doc.appliedAt ?? null
}
invoiceSchema.post('init', rememberOriginalInvoiceState)
invoiceSchema.post('save', rememberOriginalInvoiceState)

// Hóa đơn bất biến: sau khi tạo chỉ cho đổi trạng thái thanh toán theo hướng hợp lệ.
// Hóa đơn CHƯA thanh toán được phép đính chính khi sửa dự án / khách hàng (allowProjectCorrection).
// Hóa đơn ĐÃ thanh toán (PAID) không bao giờ được sửa nội dung hay chuyển ngược: phải lập phiếu điều chỉnh (InvoiceAdjustment).
invoiceSchema.pre('save', function () {
  if (this.isNew) return
  const originalStatus = this.$locals?.originalPaymentStatus
  const originalVoidedPermanently = Boolean(this.$locals?.originalVoidedPermanently)
  const originalAppliedAt = this.$locals?.originalAppliedAt ?? null

  if (originalStatus === 'PAID' && this.paymentStatus !== 'PAID') {
    throw new Error('Hóa đơn đã thanh toán, không được chuyển sang trạng thái khác.')
  }
  if (
    originalVoidedPermanently &&
    (!this.voidedPermanently || this.paymentStatus !== 'VOID')
  ) {
    throw new Error('Hóa đơn đã hủy vĩnh viễn, không được khôi phục.')
  }
  if (originalAppliedAt && this.isModified('appliedAt')) {
    throw new Error('Hóa đơn đã thực thi hành động chờ, không được thay đổi appliedAt.')
  }

  const allowed = new Set([
    'paymentStatus',
    'paidAt',
    'voidedAt',
    'statusBeforeVoid',
    'voidedPermanently',
    'appliedAt',
    'updatedAt',
  ])
  const illegal = this.modifiedPaths().filter((p) => !allowed.has(p))
  if (illegal.length === 0) return

  const lockedByPayment =
    originalStatus === 'PAID' ||
    (originalStatus === undefined && this.paymentStatus === 'PAID' && !this.isModified('paymentStatus'))
  if (this.$locals?.allowProjectCorrection && !lockedByPayment && !originalVoidedPermanently) return

  throw new Error(
    lockedByPayment
      ? `Hóa đơn đã thanh toán, không được sửa (hãy lập phiếu điều chỉnh): ${illegal.join(', ')}`
      : originalVoidedPermanently
        ? `Hóa đơn đã hủy vĩnh viễn, không được sửa: ${illegal.join(', ')}`
        : `Hóa đơn bất biến, không được sửa: ${illegal.join(', ')}`
  )
})

// Chặn cập nhật/xóa trực tiếp ở tầng query & document (trừ khóa ghi settlementSeq của lockInvoice)
const BLOCKED_INVOICE_QUERY_OPS = [
  'updateMany',
  'findOneAndUpdate',
  'findOneAndDelete',
  'deleteOne',
  'deleteMany',
  'replaceOne',
  'findOneAndReplace',
]
invoiceSchema.pre(BLOCKED_INVOICE_QUERY_OPS, { query: true, document: false }, function () {
  throw new Error('Hóa đơn bất biến, không được cập nhật hoặc xóa trực tiếp bằng query.')
})
invoiceSchema.pre(['deleteOne', 'updateOne'], { document: true, query: false }, function () {
  throw new Error('Hóa đơn bất biến, không được xóa hoặc updateOne trực tiếp trên document.')
})
invoiceSchema.pre('updateOne', { query: true, document: false }, function () {
  const update = this.getUpdate() || {}
  const keys = Object.keys(update)
  const allowedTop = keys.every((k) => k === '$inc' || k === '$set')
  const incKeys = Object.keys(update.$inc || {})
  const setKeys = Object.keys(update.$set || {})
  const onlySeqInc = incKeys.length === 1 && update.$inc.settlementSeq === 1
  const onlyUpdatedAt = setKeys.every((k) => k === 'updatedAt')
  if (!allowedTop || !onlySeqInc || !onlyUpdatedAt) {
    throw new Error('Hóa đơn bất biến, chỉ được tăng settlementSeq qua lockInvoice.')
  }
})

invoiceSchema.index({ issuedAt: -1, createdAt: -1, _id: -1 })
invoiceSchema.index({ leadId: 1, issuedAt: -1, createdAt: -1, _id: -1 })
invoiceSchema.index({ paymentStatus: 1, issuedAt: -1, createdAt: -1, _id: -1 })
invoiceSchema.index({ customerId: 1, paymentStatus: 1 })

const Invoice = mongoose.model('Invoice', invoiceSchema)

export default Invoice
