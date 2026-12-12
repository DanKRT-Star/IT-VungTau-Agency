import mongoose from 'mongoose'

const supporterSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    note: { type: String, default: '', trim: true },
  },
  { timestamps: true }
)

const Supporter = mongoose.model('Supporter', supporterSchema)

export default Supporter