import api from './axios'
import type { PaginatedResponse } from '../types/pagination'

export interface StaffReviewItem {
  _id: string
  customer: { _id: string; fullName: string; phone?: string } | null
  targetType: 'PROJECT' | 'TICKET'
  targetId: string
  targetName: string
  resultRating: number
  staffRating: number | null
  primaryStaffId: string | null
  primaryStaffName: string
  primaryStaffRole: string
  supportStaffId: string | null
  supportStaffName: string
  supportStaffRating: number | null
  tags: string[]
  comment: string
  allowPublicQuote: boolean
  flaggedLow: boolean
  createdAt: string
}

export interface ReviewsSummary {
  total: number
  avgResultRating: number | null
  avgStaffRating: number | null
  lowCount: number
}

export interface ReviewsPageResponse extends PaginatedResponse<StaffReviewItem> {
  pagination: PaginatedResponse<StaffReviewItem>['pagination'] & {
    summary?: ReviewsSummary
  }
}

export const reviewService = {
  async fetchReviews(params: {
    page?: number
    pageSize?: number
    targetType?: string
    flaggedLow?: boolean
  } = {}): Promise<ReviewsPageResponse> {
    const res = await api.get('/reviews', {
      params: {
        ...params,
        ...(params.flaggedLow ? { flaggedLow: 'true' } : {}),
      },
    })
    return {
      data: res.data.data || [],
      pagination: res.data.pagination,
    }
  },
}
