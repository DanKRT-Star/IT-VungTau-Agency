import mongoose from 'mongoose'

const ticketMessageSchema = new mongoose.Schema(
  {
    ticketId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Ticket',
      required: true,
      index: true,
    },
    authorType: { type: String, enum: ['customer', 'user', 'system'], required: true },
    authorUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    authorCustomerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    authorName: { type: String, default: '', trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 4000 },
    // Ghi chú nội bộ chỉ nhân sự thấy; API khách hàng luôn lọc bỏ
    isInternalNote: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
)

ticketMessageSchema.index({ ticketId: 1, createdAt: 1, _id: 1 })

const TicketMessage = mongoose.model('TicketMessage', ticketMessageSchema)

export default TicketMessage
