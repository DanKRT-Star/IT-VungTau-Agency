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

const Vendor = mongoose.model('Vendor', vendorSchema)

export default Vendor