import mongoose from 'mongoose'

const invoiceItemSchema = new mongoose.Schema(
  {
    description: { type: String, required: true, trim: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, default: 'gói' },
    unitPrice: { type: Number, required: true, min: 0 },
    vatRate: { type: Number, default: 0, min: 0 },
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
    paymentStatus: { type: String, enum: ['UNPAID', 'PAID'], default: 'UNPAID', index: true },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
)

const Invoice = mongoose.model('Invoice', invoiceSchema)

export default Invoice
