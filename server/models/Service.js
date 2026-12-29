import mongoose from 'mongoose'

const servicePackageSchema = new mongoose.Schema({
  vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  packageName: { type: String, required: true, trim: true, maxlength: 300 },
  costPrice: { type: Number, required: true, min: 0 },
  sellingPrice: { type: Number, required: true, min: 0 },
  vatRate: { type: Number, default: 8, min: 0, max: 100 },
  unitPeriod: { type: String, enum: ['MONTH', 'YEAR'], default: 'YEAR' },
})

const serviceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 300 },
    code: { type: String, required: true, trim: true, uppercase: true, maxlength: 50, unique: true },
    description: { type: String, default: '', trim: true, maxlength: 2000 },
    packages: [servicePackageSchema],
  },
  { timestamps: true, optimisticConcurrency: true }
)

serviceSchema.index({ 'packages.vendorId': 1 })

const Service = mongoose.model('Service', serviceSchema)

export default Service