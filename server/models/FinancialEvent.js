// models/FinancialEvent.js
// Sổ cái tài chính (append-only). Thay cho Project.financialEvents.
// KHÔNG ref cứng tới Project: dự án có thể bị xóa nhưng sổ cái vẫn còn.
import mongoose from 'mongoose'

const ObjectId = mongoose.Schema.Types.ObjectId

const lineSchema = new mongoose.Schema(
  {
    lineId: { type: String, required: true },
    serviceItemId: { type: String, default: null },
    kind: { type: String, enum: ['WEB', 'SERVICE'], required: true },
    serviceId: { type: ObjectId, ref: 'Service', default: null },
    vendorId: { type: ObjectId, ref: 'Vendor', default: null },
    packageId: { type: String, default: null },
    packageName: { type: String, default: '' },
    grossRevenue: { type: Number, required: true },
    revenue: { type: Number, required: true },
    cost: { type: Number, required: true },
    vatRate: { type: Number, default: 0, min: 0, max: 100 },
    discountGross: { type: Number, default: 0 },
    discountExVat: { type: Number, default: 0 },
    discountVat: { type: Number, default: 0 },
  },
  { _id: false }
)

const financialEventSchema = new mongoose.Schema(
  {
    // --- Snapshot tại thời điểm phát sinh (sống sót sau khi xóa dự án) ---
    projectId: { type: ObjectId, required: true, index: true },
    projectName: { type: String, required: true, trim: true },
    leadId: { type: ObjectId, ref: 'User', default: null }, // Kĩ thuật phụ trách LÚC phát sinh
    customerId: { type: ObjectId, ref: 'Customer', default: null },
    customerName: { type: String, default: '', trim: true },
    invoiceId: { type: ObjectId, ref: 'Invoice', default: null }, // SALE/RENEWAL/settlement có hóa đơn; CHURN thì null
    settlementId: { type: ObjectId, ref: 'InvoiceSettlement', default: null, index: true }, // Gắn với lần thu thêm / hoàn tiền chênh lệch
    supersedes: { type: ObjectId, ref: 'FinancialEvent', default: null, index: true }, // Trỏ về _id sự kiện gốc bị thay thế khi sửa dự án

    // Bút toán giảm / ghi lại doanh thu khi hủy / mở lại dự án còn hóa đơn chưa thu
    voidsInvoiceId: { type: ObjectId, ref: 'Invoice', default: null },

    // --- Giống financialEventSchema cũ trong Project.js ---
    eventType: { type: String, enum: ['SALE', 'RENEWAL', 'ADJUSTMENT', 'CHURN'], required: true },
    isInitial: { type: Boolean, default: false },
    occurredAt: { type: Date, required: true },
    serviceItemId: { type: String, default: null },
    previousEndDate: { type: Date, default: null },
    serviceId: { type: ObjectId, ref: 'Service', default: null },
    vendorId: { type: ObjectId, ref: 'Vendor', default: null },
    packageName: { type: String, default: '' },
    lines: { type: [lineSchema], default: [] },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
)

financialEventSchema.index({ occurredAt: -1 })
financialEventSchema.index({ leadId: 1, occurredAt: -1 })
financialEventSchema.index({ previousEndDate: 1 })
financialEventSchema.index({ eventType: 1, previousEndDate: -1 })

// ---- Bất biến (mức ứng dụng). Muốn chặn tuyệt đối: cấp cho user DB của app quyền insert/find, không cấp update/delete ----
const immutable = () => {
  throw new Error(
    'FinancialEvent là sổ cái bất biến: chỉ được thêm, không sửa/xóa. Muốn đính chính hãy thêm sự kiện ADJUSTMENT.'
  )
}
financialEventSchema.pre(
  [
    'updateOne',
    'updateMany',
    'replaceOne',
    'findOneAndUpdate',
    'findOneAndReplace',
    'findOneAndDelete',
    'deleteOne',
    'deleteMany',
  ],
  immutable
)
financialEventSchema.pre('deleteOne', { document: true, query: false }, immutable)
financialEventSchema.pre('save', function () {
  if (!this.isNew) immutable()
})

const FinancialEvent = mongoose.model('FinancialEvent', financialEventSchema)
export default FinancialEvent
