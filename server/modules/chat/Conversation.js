import mongoose from 'mongoose'

const conversationSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      unique: true,
    },
    lastMessageText: {
      type: String,
      default: '',
      maxlength: 200,
    },
    lastMessageAt: {
      type: Date,
      default: null,
      index: true,
    },
    lastMessageSenderName: {
      type: String,
      default: '',
    },
    lastMessageSenderType: {
      type: String,
      enum: ['customer', 'user', null],
      default: null,
    },
  },
  { timestamps: true }
)

const Conversation = mongoose.model('Conversation', conversationSchema)
export default Conversation
