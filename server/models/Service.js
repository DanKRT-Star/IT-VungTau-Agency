import mongoose from 'mongoose'

const servicePackageSchema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  packageName: { type: String, required: true, trim: true },
  costPrice: { type: Number, required: true, min: 0 },
  sellingPrice: { type: Number, required: true, min: 0 },
  vatRate: { type: Number, default: 8, min: 0 },
  unitPeriod: { type: String, enum: ['MONTH', 'YEAR'], default: 'YEAR' },
})

const serviceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    description: { type: String, default: '', trim: true },
    packages: [servicePackageSchema],
  },
  { timestamps: true }
)

const Service = mongoose.model('Service', serviceSchema)

export default Service