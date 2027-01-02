import mongoose from 'mongoose'

const staffPresenceSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    authSessionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Session', required: true },
    startedAt: { type: Date, required: true },
    lastActivityAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
    endReason: { type: String, enum: ['logout', 'timeout'], default: null },
  },
  { timestamps: true, optimisticConcurrency: true }
)

staffPresenceSchema.index({ userId: 1, startedAt: -1 })
staffPresenceSchema.index({ userId: 1, startedAt: 1, endedAt: 1 })
staffPresenceSchema.index(
  { authSessionId: 1 },
  { unique: true, partialFilterExpression: { endedAt: null } }
)

const StaffPresence = mongoose.model('StaffPresence', staffPresenceSchema)

export default StaffPresence
