import mongoose from 'mongoose'
import { formatVnDateKey } from '#utils/time.js'

export const TICKET_TYPES = [
  'PROFILE_CHANGE',
  'PROJECT_CREATE',
  'PROJECT_CANCEL',
  'SERVICE_ADD',
  'SERVICE_RENEW',
  'SERVICE_CANCEL',
  'INVOICE_PAYMENT',
  'OTHER',
]

export const TICKET_STATUSES = [
  'OPEN',
  'IN_REVIEW',
  'NEEDS_INFO',
  'APPROVED',
  'DONE',
  'REJECTED',
  'CANCELLED',
]

export const TERMINAL_TICKET_STATUSES = ['DONE', 'REJECTED', 'CANCELLED']

export const makeTicketNumber = (id, createdAt = new Date()) =>
  `TK-${formatVnDateKey(createdAt)}-${String(id).slice(-12).toUpperCase()}`

const ticketSchema = new mongoose.Schema(
  {
    ticketNumber: { type: String, required: true, unique: true, trim: true },
    type: { type: String, enum: TICKET_TYPES, required: true, index: true },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      default: null,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: '', trim: true, maxlength: 4000 },
    // Dữ liệu có cấu trúc theo loại ticket (vd { changes, previousSnapshot } cho PROFILE_CHANGE)
    payload: { type: mongoose.Schema.Types.Mixed, default: null },
    createdByType: { type: String, enum: ['customer', 'user'], required: true },
    createdByUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    createdByCustomerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    status: { type: String, enum: TICKET_STATUSES, default: 'OPEN', index: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '', trim: true, maxlength: 1000 },
    completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    completedAt: { type: Date, default: null },
    // Đảm bảo mỗi ticket đã duyệt chỉ được dùng thực thi đúng một lần
    usedAt: { type: Date, default: null },
    usedForType: { type: String, default: null },
    usedForId: { type: mongoose.Schema.Types.ObjectId, default: null },
    closedReason: { type: String, default: '', trim: true, maxlength: 1000 },
    lastActivityAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true, optimisticConcurrency: true }
)

ticketSchema.index({ customerId: 1, createdAt: -1, _id: -1 })
ticketSchema.index({ status: 1, lastActivityAt: -1, _id: -1 })
ticketSchema.index({ type: 1, status: 1, createdAt: -1 })
ticketSchema.index({ projectId: 1, status: 1, createdAt: -1 })
ticketSchema.index(
  { type: 1, 'payload.invoiceId': 1 },
  {
    unique: true,
    partialFilterExpression: {
      type: 'INVOICE_PAYMENT',
      status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED'] },
    },
    name: 'uniq_active_invoice_payment_ticket',
  }
)

const Ticket = mongoose.model('Ticket', ticketSchema)

export default Ticket
