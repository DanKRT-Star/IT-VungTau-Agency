import mongoose from 'mongoose'

const changeItemSchema = new mongoose.Schema(
  {
    detail: { type: String, required: true, trim: true },
    reason: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { _id: false }
)

const changeLogSchema = new mongoose.Schema(
  {
    updatedAt: { type: Date, default: Date.now },
    updatedBy: { type: String, default: 'Hệ thống', trim: true },
    summary: { type: String, required: true, trim: true },
    changes: {
      type: [changeItemSchema],
      default: [],
    },
  },
  { _id: true }
)

// Lịch sử các lần nhắc hạn của một gói: mỗi mốc (30/15/7/3/1 ngày) tối đa một bản ghi
const reminderLogSchema = new mongoose.Schema(
  {
    milestone: { type: Number, required: true }, // số ngày còn lại của mốc nhắc
    sentAt: { type: Date, required: true },
    sentTo: { type: String, default: '' }, // email đã gửi tới
  },
  { _id: false }
)

// Mỗi lần gia hạn lưu lại giá tại thời điểm gia hạn để tính tiền chính xác về sau
const renewalSchema = new mongoose.Schema({
  duration: { type: Number, required: true, min: 1 }, // số tháng / năm gia hạn thêm
  durationUnit: { type: String, enum: ['MONTH', 'YEAR'], required: true },
  costPrice: { type: Number, required: true, min: 0 }, // giá vốn / 1 đơn vị chu kỳ
  sellingPrice: { type: Number, required: true, min: 0 }, // giá bán / 1 đơn vị chu kỳ
  vatRate: { type: Number, default: 8, min: 0, max: 100 },
  renewedAt: { type: Date, default: Date.now },
  previousEndDate: { type: Date },
  newEndDate: { type: Date },
  // Yêu cầu hủy bị lần gia hạn này bỏ đi, để khôi phục nếu lần gia hạn bị xóa (nhập nhầm)
  previousCancelRequestedAt: { type: Date, default: null },
  previousCancelReason: { type: String, default: '' },
})

const projectServiceItemSchema = new mongoose.Schema({
  serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  packageId: { type: mongoose.Schema.Types.ObjectId, default: null },
  packageName: { type: String, required: true, trim: true },
  duration: { type: Number, required: true, min: 1 },
  durationUnit: { type: String, enum: ['MONTH', 'YEAR'], required: true },
  costPrice: { type: Number, required: true, min: 0 },
  sellingPrice: { type: Number, required: true, min: 0 },
  vatRate: { type: Number, default: 8, min: 0, max: 100 },
  // true: gói thuộc hóa đơn tạo dự án ban đầu (áp dụng giảm giá chung); false: gói mua thêm sau này (hóa đơn riêng)
  isInitial: { type: Boolean, default: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  status: {
    type: String,
    enum: ['PENDING_PAYMENT', 'ACTIVE', 'EXPIRING_SOON', 'EXPIRED', 'RENEWED', 'CANCELLED'],
    default: 'ACTIVE',
  },
  // Giữ lại để tương thích dữ liệu cũ (mốc 30 ngày)
  reminder30SentAt: { type: Date, default: null },
  reminders: { type: [reminderLogSchema], default: [] },
  // Hủy gói: vẫn chạy đến hết hạn, đến hạn thì chuyển CANCELLED (không nhắc hạn nữa)
  cancelAtEnd: { type: Boolean, default: false },
  cancelRequestedAt: { type: Date, default: null },
  cancelReason: { type: String, default: '', trim: true },
  // Các lần gia hạn (thời lượng gốc vẫn nằm ở `duration`)
  renewals: { type: [renewalSchema], default: [] },
})

const financialEventLineSchema = new mongoose.Schema(
  {
    lineId: { type: String, required: true },
    serviceItemId: { type: String, default: null },
    kind: { type: String, enum: ['WEB', 'SERVICE'], required: true },
    serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', default: null },
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
    packageId: { type: String, default: null },
    packageName: { type: String, default: '' },
    grossRevenue: { type: Number, required: true },
    revenue: { type: Number, required: true },
    cost: { type: Number, required: true },
    vatRate: { type: Number, default: 0 },
    discountGross: { type: Number, default: 0 },
    discountExVat: { type: Number, default: 0 },
    discountVat: { type: Number, default: 0 },
  },
  { _id: false }
)

const financialEventSchema = new mongoose.Schema({
  eventType: {
    type: String,
    enum: ['SALE', 'RENEWAL', 'ADJUSTMENT', 'CHURN'],
    required: true,
  },
  isInitial: { type: Boolean, default: false },
  occurredAt: { type: Date, required: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
  serviceItemId: { type: String, default: null },
  previousEndDate: { type: Date, default: null },
  serviceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', default: null },
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
  packageName: { type: String, default: '' },
  lines: { type: [financialEventLineSchema], default: [] },
})

// Lịch sử đổi trạng thái dự án (dùng cho KPI: hoàn thành / hủy / tạm dừng trong kỳ)
const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']
const statusChangeSchema = new mongoose.Schema(
  {
    from: { type: String, enum: PROJECT_STATUSES, required: true },
    to: { type: String, enum: PROJECT_STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    byName: { type: String, default: '', trim: true },
    reason: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { _id: false }
)

const handoverSchema = new mongoose.Schema(
  {
    summary: { type: String, default: '', trim: true, maxlength: 2000 },
    liveUrl: { type: String, default: '', trim: true, maxlength: 500 },
    previewUrl: { type: String, default: '', trim: true, maxlength: 500 },
    docsUrl: { type: String, default: '', trim: true, maxlength: 500 },
    publicProgressEnabled: { type: Boolean, default: true },
    deliveredAt: { type: Date, default: null },
    deliveredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    deliveredByName: { type: String, default: '', trim: true, maxlength: 150 },
    acceptanceStatus: {
      type: String,
      enum: ['NONE', 'AWAITING_ACCEPTANCE', 'ACCEPTED', 'REVISION_REQUESTED'],
      default: 'NONE',
    },
    acceptedAt: { type: Date, default: null },
    revisionNote: { type: String, default: '', trim: true, maxlength: 1000 },
    revisionRequestedAt: { type: Date, default: null },
    revisionTicketId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', default: null },
  },
  { _id: false }
)

const projectSchema = new mongoose.Schema(
  {
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
    projectName: { type: String, required: true, trim: true, maxlength: 300 },
    // Kĩ thuật phụ trách dự án. null với dự án cũ cho đến khi được gán (chỉ admin thấy)
    leadId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    websiteDevFee: { type: Number, required: true, min: 0 },
    websiteDevCost: { type: Number, default: 0, min: 0 },
    discount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED'],
      default: 'ACTIVE',
    },
    // Hạn bàn giao dự kiến (tùy chọn), dùng tính tỷ lệ hoàn thành đúng hạn của PM
    deadline: { type: Date, default: null },
    // Thời điểm chuyển sang COMPLETED (xóa khi mở lại)
    completedAt: { type: Date, default: null },
    // Kĩ thuật phụ trách lúc dự án hoàn thành (KPI hoàn thành không chuyển sang PM mới khi đổi Lead).
    // null với dữ liệu cũ: dùng leadId.
    completedLeadId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    statusHistory: { type: [statusChangeSchema], default: [] },
    // Dự án đang PAUSED do hệ thống (gói hết hạn), để biết có được tự bật lại không
    autoPaused: { type: Boolean, default: false },
    handover: { type: handoverSchema, default: () => ({}) },
    serviceItems: [projectServiceItemSchema],
    financialEvents: { type: [financialEventSchema], default: [] },
    archivedAt: { type: Date, default: null },
    history: {
      type: [changeLogSchema],
      default: [],
    },
  },
  // optimisticConcurrency: mọi save() đều kèm điều kiện __v, nên hai thao tác cùng đọc một phiên bản dự án
  // (gia hạn bấm đúp, job quét hạn đè lên gia hạn vừa xong...) thì chỉ thao tác đầu thành công,
  // thao tác sau nhận VersionError (errorHandler trả 409). Các lệnh ghi không qua save() mà đụng tới
  // trạng thái / gói phải tự $inc: { __v: 1 } (xem projectStatusController).
  { timestamps: true, optimisticConcurrency: true }
)

projectSchema.index({ archivedAt: 1, createdAt: -1, _id: -1 })
projectSchema.index({ archivedAt: 1, leadId: 1, createdAt: -1, _id: -1 })
projectSchema.index({ archivedAt: 1, status: 1, createdAt: -1, _id: -1 })
projectSchema.index({ customerId: 1, archivedAt: 1 })
projectSchema.index({ 'serviceItems.vendorId': 1 })

const Project = mongoose.model('Project', projectSchema)

export default Project