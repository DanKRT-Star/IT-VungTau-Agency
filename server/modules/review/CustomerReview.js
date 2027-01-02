import mongoose from 'mongoose'
import { REVIEW_TARGET_TYPES } from './reviewConstants.js'

const customerReviewSchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    targetType: {
      type: String,
      enum: REVIEW_TARGET_TYPES,
      required: true,
    },
    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    targetName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 300,
    },
    resultRating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
    staffRating: {
      type: Number,
      default: null,
      min: 1,
      max: 5,
    },
    primaryStaffId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    primaryStaffName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 150,
    },
    primaryStaffRole: {
      type: String,
      default: '',
      trim: true,
      maxlength: 50,
    },
    supportStaffId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    supportStaffName: {
      type: String,
      default: '',
      trim: true,
      maxlength: 150,
    },
    supportStaffRating: {
      type: Number,
      default: null,
      min: 1,
      max: 5,
    },
    tags: {
      type: [String],
      default: [],
    },
    comment: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    allowPublicQuote: {
      type: Boolean,
      default: false,
    },
    flaggedLow: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true }
)

customerReviewSchema.index(
  { customerId: 1, targetType: 1, targetId: 1 },
  { unique: true, name: 'uniq_customer_target_review' }
)
customerReviewSchema.index({ primaryStaffId: 1, createdAt: -1 })
customerReviewSchema.index({ supportStaffId: 1, createdAt: -1 })
customerReviewSchema.index({ flaggedLow: 1, createdAt: -1 })

const CustomerReview = mongoose.model('CustomerReview', customerReviewSchema)

export default CustomerReview
