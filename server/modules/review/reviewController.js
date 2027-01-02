import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import { asyncHandler } from '#utils/asyncHandler.js'
import { buildPaginationMeta, getAsString, parsePagination } from '#utils/pagination.js'
import { fail, ok, okPaged } from '#utils/response.js'
import CustomerReview from './CustomerReview.js'
import { REVIEW_TAGS, REVIEW_TARGET_TYPES } from './reviewConstants.js'
import {
  buildStaffReviewScopeFilter,
  createPortalReview,
  toPortalReviewDto,
  toStaffReviewDto,
} from './reviewService.js'

// GET /api/v1/portal/reviews
export const getPortalReviews = asyncHandler(async (req, res) => {
  const reviews = await CustomerReview.find({ customerId: req.customer._id })
    .sort({ createdAt: -1, _id: -1 })
    .lean()
  return ok(res, {
    reviews: reviews.map(toPortalReviewDto),
    availableTags: REVIEW_TAGS,
  })
})

// POST /api/v1/portal/reviews
export const submitPortalReview = asyncHandler(async (req, res) => {
  const review = await createPortalReview({ req, customer: req.customer, body: req.body })
  return ok(res, review, StatusCodes.CREATED)
})

// GET /api/v1/reviews (admin / kpi.view_all xem tất cả; nhân sự khác chỉ xem đánh giá về mình)
export const getStaffReviews = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query, { defaultPageSize: 20 })
  if (paging.error) return fail(res, StatusCodes.BAD_REQUEST, paging.error)

  const scopeFilter = buildStaffReviewScopeFilter(req.user)
  const conditions = []
  if (Object.keys(scopeFilter).length > 0) conditions.push(scopeFilter)

  const targetType = getAsString(req.query.targetType).toUpperCase()
  if (targetType && targetType !== 'ALL') {
    if (!REVIEW_TARGET_TYPES.includes(targetType)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Loại đối tượng không hợp lệ.')
    }
    conditions.push({ targetType })
  }

  if (getAsString(req.query.flaggedLow) === 'true') {
    conditions.push({ flaggedLow: true })
  }

  const staffId = getAsString(req.query.staffId)
  let staffOid = null
  if (staffId) {
    if (!mongoose.isValidObjectId(staffId)) {
      return fail(res, StatusCodes.BAD_REQUEST, 'Mã nhân sự không hợp lệ.')
    }
    staffOid = new mongoose.Types.ObjectId(staffId)
    conditions.push({ $or: [{ primaryStaffId: staffOid }, { supportStaffId: staffOid }] })
  }

  const filter = conditions.length > 1 ? { $and: conditions } : conditions[0] || {}
  const listQuery = CustomerReview.find(filter)
    .populate('customerId', 'fullName phone')
    .sort({ createdAt: -1, _id: -1 })
  if (!paging.all) listQuery.skip(paging.skip).limit(paging.pageSize)

  const staffRatingExpr = staffOid
    ? {
        $cond: [
          { $eq: ['$primaryStaffId', staffOid] },
          '$staffRating',
          { $cond: [{ $eq: ['$supportStaffId', staffOid] }, '$supportStaffRating', null] },
        ],
      }
    : '$staffRating'

  const [reviews, total, summaryAgg] = await Promise.all([
    listQuery.lean(),
    CustomerReview.countDocuments(filter),
    CustomerReview.aggregate([
      { $match: filter },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          avgResultRating: { $avg: '$resultRating' },
          avgStaffRating: { $avg: staffRatingExpr },
          lowCount: { $sum: { $cond: ['$flaggedLow', 1, 0] } },
        },
      },
    ]),
  ])

  const s = summaryAgg[0] || {
    total: 0,
    avgResultRating: null,
    avgStaffRating: null,
    lowCount: 0,
  }
  const round1 = (val) => (typeof val === 'number' && Number.isFinite(val) ? Math.round(val * 10) / 10 : null)

  return okPaged(
    res,
    reviews.map(toStaffReviewDto),
    {
      ...buildPaginationMeta(paging, total),
      summary: {
        total: s.total,
        avgResultRating: round1(s.avgResultRating),
        avgStaffRating: round1(s.avgStaffRating),
        lowCount: s.lowCount,
      },
    }
  )
})
