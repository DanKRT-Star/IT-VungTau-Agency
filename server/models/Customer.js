import mongoose from 'mongoose'

export const CUSTOMER_TYPES = ['individual', 'business']

const isIndividual = function () {
  return this.customerType === 'individual'
}
const isBusiness = function () {
  return this.customerType === 'business'
}

const customerSchema = new mongoose.Schema(
  {
    customerType: {
      type: String,
      enum: CUSTOMER_TYPES,
      default: 'individual',
      required: true,
    },
    fullName: { type: String, required: true, trim: true, maxlength: 300 }, // họ tên hoặc tên doanh nghiệp
    phone: { type: String, required: true, trim: true, maxlength: 30 },
    // Một địa chỉ duy nhất: chặn dấu phẩy / chấm phẩy / khoảng trắng vì SMTP hiểu đó là nhiều người nhận
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: [/^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/, 'Email không hợp lệ'],
    },
    address: { type: String, default: '', trim: true, maxlength: 500 },

    // Tài khoản cổng khách hàng (chỉ có khi được quản trị viên cấp)
    username: {
      type: String,
      trim: true,
      lowercase: true,
      minlength: [3, 'Tên đăng nhập phải có ít nhất 3 ký tự'],
      maxlength: [60, 'Tên đăng nhập tối đa 60 ký tự'],
      match: [
        /^[a-z0-9._-]+$/,
        'Tên đăng nhập chỉ được gồm chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang',
      ],
    },
    hashedPassword: { type: String, select: false },
    portalEnabled: { type: Boolean, default: false },
    twoFactorEnabled: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },

    // Nhân viên của công ty phụ trách khách hàng: đúng 1 PM + 1 nhân viên kinh doanh.
    // Kiểm tra vai trò ở controller (validateSupportStaff) vì cần truy vấn User; khách hàng cũ có thể đang để trống.
    supportStaffIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],

    // Cá nhân
    cccd: {
      type: String,
      trim: true,
      required: [isIndividual, 'Cá nhân bắt buộc có số CCCD'],
      match: [/^\d{12}$/, 'CCCD phải gồm 12 chữ số'],
    },

    // Doanh nghiệp
    taxCode: {
      type: String,
      trim: true,
      required: [isBusiness, 'Doanh nghiệp bắt buộc có mã số thuế'],
      match: [/^\d{10}(-\d{3})?$/, 'Mã số thuế gồm 10 số (hoặc 10 số-3 số cho chi nhánh)'],
    },
    representativeName: {
      type: String,
      trim: true,
      required: [isBusiness, 'Doanh nghiệp bắt buộc có người đại diện'],
    },
    representativePhone: {
      type: String,
      trim: true,
      required: [isBusiness, 'Doanh nghiệp bắt buộc có SĐT người đại diện'],
    },
  },
  { timestamps: true }
)

// Dọn các trường không thuộc loại khách hàng hiện tại và bỏ username rỗng để partial unique index không trùng
customerSchema.pre('validate', function () {
  if (this.username === '' || this.username === null) {
    this.username = undefined
  }
  if (this.customerType === 'individual') {
    this.taxCode = undefined
    this.representativeName = undefined
    this.representativePhone = undefined
  } else if (this.customerType === 'business') {
    this.cccd = undefined
  }
})

// Bảo vệ hai lớp (cùng với select: false): khi serialize JSON không bao giờ trả hashedPassword
customerSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.hashedPassword
    return ret
  },
})

customerSchema.index(
  { username: 1 },
  {
    name: 'username_unique_string',
    unique: true,
    partialFilterExpression: { username: { $type: 'string' } },
  }
)
customerSchema.index({ createdAt: -1, _id: -1 })
customerSchema.index({ customerType: 1, createdAt: -1, _id: -1 })
customerSchema.index({ supportStaffIds: 1, createdAt: -1, _id: -1 })
customerSchema.index(
  { cccd: 1 },
  {
    name: 'cccd_unique_string',
    unique: true,
    partialFilterExpression: { cccd: { $type: 'string', $gt: '' } },
  }
)
customerSchema.index(
  { taxCode: 1 },
  {
    name: 'taxCode_unique_string',
    unique: true,
    partialFilterExpression: { taxCode: { $type: 'string', $gt: '' } },
  }
)

const Customer = mongoose.model('Customer', customerSchema)

export default Customer
