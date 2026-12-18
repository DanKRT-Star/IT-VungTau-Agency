import mongoose from 'mongoose'

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    hashedPassword: { type: String, required: true },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    displayName: { type: String, required: true, trim: true },
    role: { type: String, enum: ['admin', 'pm', 'dev', 'sales'], default: 'dev', required: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
)

userSchema.index(
  { phone: 1 },
  {
    name: 'phone_unique_string',
    unique: true,
    partialFilterExpression: { phone: { $type: 'string' } },
  }
)
userSchema.index({ role: 1, createdAt: -1, _id: -1 })
userSchema.index({ role: 1, isActive: 1, createdAt: -1, _id: -1 })

const User = mongoose.model('User', userSchema)

export default User