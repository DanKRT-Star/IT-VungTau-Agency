import mongoose from 'mongoose'

// Số KPI của một tháng do admin bấm "Chốt tháng". Chưa chốt thì KPI luôn tính trực tiếp.
// Tính lại (admin, bắt buộc lý do, có audit) ghi đè bản ghi này.
// Bản ghi không có closedBy (tạo tự động theo cách cũ) bị bỏ qua.
const schema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    from: { type: Date, required: true },
    to: { type: Date, required: true },
    data: { type: mongoose.Schema.Types.Mixed, required: true },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    closedByName: { type: String, default: '' },
    closedAt: { type: Date, default: null },
    reason: { type: String, default: '', maxlength: 500 },
  },
  { timestamps: true, minimize: false }
)
schema.index({ userId: 1, from: 1, to: 1 }, { unique: true })

export default mongoose.model('KpiSnapshot', schema)
