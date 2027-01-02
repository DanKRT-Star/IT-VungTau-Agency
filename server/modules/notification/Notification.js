import mongoose from 'mongoose'

export const NOTIFICATION_TYPES = [
  'CHAT_MESSAGE',
  'TICKET_CREATED',
  'TICKET_STATUS',
  'TICKET_MESSAGE',
  'WORKSPACE_MEMBER',
  'WORKSPACE_CARD',
  'INVOICE_PAID',
  'PAYMENT_REVIEW',
  'PAYMENT_LIMIT',
  'PROJECT_HANDOVER',
  'PROJECT_ACCEPTED',
  'PROJECT_REVISION_REQUESTED',
  'REVIEW_RECEIVED',
  'REVIEW_LOW_RATING',
]

const notificationSchema = new mongoose.Schema(
  {
    recipientType: {
      type: String,
      enum: ['user', 'customer'],
      required: true,
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    body: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    link: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
      validate: {
        validator: (value) =>
          !value || (value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/\\')),
        message: 'Đường dẫn thông báo không hợp lệ',
      },
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
)

notificationSchema.index({ recipientType: 1, recipientId: 1, createdAt: -1, _id: -1 })
notificationSchema.index({ recipientType: 1, recipientId: 1, readAt: 1 })
// Tự động dọn thông báo quá 90 ngày để tránh phình collection
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 })

const Notification = mongoose.model('Notification', notificationSchema)
export default Notification
