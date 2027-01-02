import mongoose from 'mongoose'

const paymentIntentSchema = new mongoose.Schema(
  {
    invoiceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Invoice',
      required: true,
      index: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    paymentCode: { type: String, required: true, unique: true, trim: true, uppercase: true },
    paymentKind: { type: String, enum: ['INVOICE', 'BALANCE'], required: true },
    expectedAmount: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ['PENDING', 'PAID', 'SUPERSEDED'],
      default: 'PENDING',
      index: true,
    },
    paidAt: { type: Date, default: null },
    providerTxId: { type: String, default: null },
  },
  { timestamps: true }
)

paymentIntentSchema.index({ invoiceId: 1, status: 1, paymentKind: 1 })
paymentIntentSchema.index(
  { invoiceId: 1, paymentKind: 1 },
  {
    name: 'uniq_pending_payment_intent_per_invoice_kind',
    unique: true,
    partialFilterExpression: { status: 'PENDING' },
  }
)

const PaymentIntent = mongoose.model('PaymentIntent', paymentIntentSchema)

export default PaymentIntent
