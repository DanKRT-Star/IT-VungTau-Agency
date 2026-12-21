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

// Đăng nhập thất bại (dò mật khẩu, nhập sai OTP) sinh rất nhiều bản ghi: tự xóa sau 180 ngày.
// Nhật ký nghiệp vụ và đăng nhập thành công vẫn giữ vĩnh viễn.
auditLogSchema.index(
  { occurredAt: 1 },
  {
    expireAfterSeconds: 180 * 24 * 60 * 60,
    partialFilterExpression: { outcome: 'failure', action: 'AUTH_LOGIN' },
  }
)

const AuditLog = mongoose.model('AuditLog', auditLogSchema)

export default AuditLog