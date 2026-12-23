import mongoose from 'mongoose'

const auditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    targetType: {
      type: String,
      required: true,
      trim: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: 'targetType',
      default: null,
    },
    targetName: {
      type: String,
      trim: true,
      maxlength: 300,
    },
    occurredAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    outcome: {
      type: String,
      enum: ['success', 'failure'],
      required: true,
    },
    summary: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    expiresAt: { type: Date, default: undefined },
    request: {
      ip: { type: String, trim: true },
      userAgent: { type: String, trim: true, maxlength: 500 },
    },
  },
  { timestamps: true }
)

auditLogSchema.index({ targetType: 1, targetId: 1, occurredAt: -1 })
auditLogSchema.index({ occurredAt: -1, _id: -1 })
auditLogSchema.index({ actorId: 1, occurredAt: -1, _id: -1 })
auditLogSchema.index({ action: 1, occurredAt: -1, _id: -1 })
auditLogSchema.index({ outcome: 1, occurredAt: -1, _id: -1 })

// Đăng nhập thất bại (dò mật khẩu, nhập sai OTP) sinh rất nhiều bản ghi nên được gắn `expiresAt` để tự xóa
// (xem recordAuditLog). Bản ghi không có `expiresAt` (nhật ký nghiệp vụ, đăng nhập thành công) giữ vĩnh viễn.
// Dùng field riêng thay vì TTL trên `occurredAt` vì `occurredAt` đã có index thường.
auditLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

// Nhật ký chỉ được thêm (TTL do MongoDB tự xóa nên không bị ảnh hưởng)
const immutable = () => {
  throw new Error('AuditLog là bất biến: chỉ được thêm, không sửa/xóa.')
}
auditLogSchema.pre(
  ['updateOne', 'updateMany', 'replaceOne', 'findOneAndUpdate', 'findOneAndReplace', 'findOneAndDelete', 'deleteOne', 'deleteMany'],
  immutable
)
auditLogSchema.pre('deleteOne', { document: true, query: false }, immutable)
auditLogSchema.pre('save', function () {
  if (!this.isNew) immutable()
})

const AuditLog = mongoose.model('AuditLog', auditLogSchema)

export default AuditLog