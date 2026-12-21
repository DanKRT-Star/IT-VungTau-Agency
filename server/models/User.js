import mongoose from 'mongoose'
import { PERMISSIONS, ROLES } from '#utils/permissions.js'

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    hashedPassword: { type: String, required: true },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true },
    phone: { type: String, trim: true, maxlength: 30 },
    displayName: { type: String, required: true, trim: true, maxlength: 150 },
    // role = chức danh + mẫu quyền (xem utils/permissions.js). Quyền thật nằm ở `permissions`.
    role: { type: String, enum: ROLES, default: 'dev', required: true },
    // default: undefined để phân biệt tài khoản cũ chưa migrate (chưa có trường) với tài khoản không có quyền nào ([])
    permissions: {
      type: [String],
      default: undefined,
      validate: {
        validator: (list) => list.every((key) => PERMISSIONS.includes(key)),
        message: 'Danh sách quyền chứa khóa không hợp lệ',
      },
    },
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
userSchema.index({ permissions: 1, isActive: 1 })
userSchema.index({ role: 1, isActive: 1, createdAt: -1, _id: -1 })

const User = mongoose.model('User', userSchema)

export default User