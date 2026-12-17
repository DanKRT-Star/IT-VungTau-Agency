import mongoose from 'mongoose'

const vendorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    taxCode: { type: String, required: true, trim: true },
    address: { type: String, default: '', trim: true },
    supporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supporter', default: null },
    serviceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Service' }],
  },
  { timestamps: true }
)

vendorSchema.index({ createdAt: -1, _id: -1 })
vendorSchema.index({ supporterId: 1, createdAt: -1, _id: -1 })
vendorSchema.index({ taxCode: 1 })

const Vendor = mongoose.model('Vendor', vendorSchema)

export default Vendor