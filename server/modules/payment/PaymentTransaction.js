import mongoose from 'mongoose'

const paymentTransactionSchema = new mongoose.Schema(
  {
    provider: { type: String, enum: ['SEPAY'], default: 'SEPAY' },
    // Khóa idempotency: SePay retry cùng giao dịch sẽ không bao giờ xử lý lặp
    providerTxId: { type: String, required: true, unique: true, trim: true },
    vnMonthKey: { type: String, required: true, index: true },
    transferType: { type: String, enum: ['in', 'out'], default: 'in' },
    transferAmount: { type: Number, required: true, min: 0 },
    gateway: { type: String, default: '', trim: true },
    accountNumber: { type: String, default: '', trim: true },
    subAccount: { type: String, default: '', trim: true },
    referenceCode: { type: String, default: '', trim: true },
    content: { type: String, default: '', trim: true },
    extractedCode: { type: String, default: '', trim: true },
    transactionDate: { type: Date, default: null },
    status: {
      type: String,
      enum: ['MATCHED', 'MISMATCH', 'UNMATCHED', 'ALREADY_PAID'],
      required: true,
      index: true,
    },
    note: { type: String, default: '', trim: true, maxlength: 500 },
    intentId: { type: mongoose.Schema.Types.ObjectId, ref: 'PaymentIntent', default: null },
    invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null, index: true },
    invoiceNumber: { type: String, default: '', trim: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    resolvedAt: { type: Date, default: null },
    resolveNote: { type: String, default: '', trim: true, maxlength: 500 },
    rawPayload: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true }
)

paymentTransactionSchema.index({ vnMonthKey: 1, transferType: 1 })
paymentTransactionSchema.index({ status: 1, createdAt: -1, _id: -1 })

const PaymentTransaction = mongoose.model('PaymentTransaction', paymentTransactionSchema)

export default PaymentTransaction
