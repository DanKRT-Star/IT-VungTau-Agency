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
    fullName: { type: String, required: true, trim: true }, // họ tên hoặc tên doanh nghiệp
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    address: { type: String, default: '', trim: true },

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

// Dọn các trường không thuộc loại khách hàng hiện tại
customerSchema.pre('validate', function () {
  if (this.customerType === 'individual') {
    this.taxCode = undefined
    this.representativeName = undefined
    this.representativePhone = undefined
  } else if (this.customerType === 'business') {
    this.cccd = undefined
  }
})

customerSchema.index({ createdAt: -1, _id: -1 })
customerSchema.index({ customerType: 1, createdAt: -1, _id: -1 })
customerSchema.index({ supportStaffIds: 1, createdAt: -1, _id: -1 })
customerSchema.index({ cccd: 1 }, { sparse: true })
customerSchema.index({ taxCode: 1 }, { sparse: true })

const Customer = mongoose.model('Customer', customerSchema)

export default Customer