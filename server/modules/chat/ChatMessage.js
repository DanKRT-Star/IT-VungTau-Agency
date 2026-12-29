import mongoose from 'mongoose'

const readReceiptSchema = new mongoose.Schema(
  {
    principalType: {
      type: String,
      enum: ['customer', 'user'],
      required: true,
    },
    principalId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    readAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
)

const chatMessageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
    },
    senderType: {
      type: String,
      enum: ['customer', 'user'],
      required: true,
    },
    senderUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    senderCustomerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      default: null,
    },
    senderName: {
      type: String,
      required: true,
      trim: true,
    },
    senderRole: {
      type: String,
      default: null,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    readBy: {
      type: [readReceiptSchema],
      default: [],
    },
  },
  { timestamps: true }
)

chatMessageSchema.index({ conversationId: 1, createdAt: -1, _id: -1 })

const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema)
export default ChatMessage
