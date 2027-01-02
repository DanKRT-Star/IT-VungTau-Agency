import mongoose from 'mongoose'

const kpiConfigSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    weights: { type: mongoose.Schema.Types.Mixed, default: {} },
    targets: {
      devHoursPerDay: { type: Number, default: 4, min: 1, max: 16 },
      activeDayMinMinutes: { type: Number, default: 30, min: 5, max: 480 },
      staleCardDays: { type: Number, default: 14, min: 1, max: 90 },
      staleTicketDays: { type: Number, default: 3, min: 1, max: 60 },
      minReviewsForScore: { type: Number, default: 3, min: 1, max: 20 },
    },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    updatedByName: { type: String, default: '', trim: true },
  },
  { timestamps: true, minimize: false }
)

const KpiConfig = mongoose.model('KpiConfig', kpiConfigSchema)

export default KpiConfig
