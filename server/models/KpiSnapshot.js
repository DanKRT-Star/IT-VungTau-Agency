import mongoose from 'mongoose'

// Kỳ đã kết thúc được chốt ở lần xem đầu tiên, các lần sau trả đúng số đó.
// Muốn tính lại một kỳ thì xóa bản ghi tương ứng.
const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false }
)
schema.index({ userId: 1, from: 1, to: 1 }, { unique: true })

export default mongoose.model('KpiSnapshot', schema)
