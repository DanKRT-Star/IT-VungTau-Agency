import mongoose from 'mongoose'

const vendorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 300 },
    taxCode: { type: String, required: true, trim: true, maxlength: 30 },
    address: { type: String, default: '', trim: true, maxlength: 500 },
    // Đúng 2 người hỗ trợ phía nhà cung cấp: 1 PM + 1 kinh doanh (kiểm tra ở controller)
    supporterIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Supporter' }],
    serviceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Service' }],
  },
  { timestamps: true }
)

vendorSchema.index({ createdAt: -1, _id: -1 })
vendorSchema.index({ supporterIds: 1, createdAt: -1, _id: -1 })
vendorSchema.index(
  { taxCode: 1 },
  {
    name: 'taxCode_unique_string',
    unique: true,
    partialFilterExpression: { taxCode: { $type: 'string', $gt: '' } },
  }
)

const Vendor = mongoose.model('Vendor', vendorSchema)

export default Vendor