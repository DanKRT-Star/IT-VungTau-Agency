export type CustomerType = 'individual' | 'business'
export type ProjectStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'CANCELLED'
export type ServiceItemStatus =
  | 'PENDING_PAYMENT'
  | 'ACTIVE'
  | 'EXPIRING_SOON'
  | 'EXPIRED'
  | 'RENEWED'
  | 'CANCELLED'
export type DurationUnit = 'MONTH' | 'YEAR'

export interface SupportContact {
  _id: string
  displayName: string
  role: 'pm' | 'sales'
  supportRole?: 'pm' | 'sales'
  phone?: string
  email?: string
}

export interface PortalCustomer {
  _id: string
  username: string
  customerType: CustomerType
  fullName: string
  phone: string
  email: string
  address?: string
  cccd?: string
  taxCode?: string
  representativeName?: string
  representativePhone?: string
  portalEnabled: boolean
  mustChangePassword: boolean
  twoFactorEnabled?: boolean
  lastLoginAt?: string | null
  supportStaff: SupportContact[]
}

export interface OtpChallengeResponse {
  requiresOtp: true
  challengeToken: string
  email: string
  expiresInSeconds: number
  resendAfterSeconds: number
}

export interface SignInSuccessResponse {
  requiresOtp?: false
  accessToken: string
  customer: PortalCustomer
}

export type SignInResponse = SignInSuccessResponse | OtpChallengeResponse

export interface PendingOtp {
  challengeToken: string
  email: string
  expiresAt: number
  resendAvailableAt: number
}

export interface ChangePasswordPayload {
  currentPassword: string
  newPassword: string
}

export interface UpdateTwoFactorPayload {
  enabled: boolean
  password?: string
}

export interface PortalRenewal {
  _id: string
  duration: number
  durationUnit: DurationUnit
  sellingPrice: number
  vatRate: number
  renewedAt: string
  previousEndDate?: string | null
  newEndDate?: string | null
}

export interface PortalServiceItem {
  _id: string
  service: {
    _id: string
    name: string
    code: string
  } | null
  packageId?: string | null
  packageName: string
  duration: number
  durationUnit: DurationUnit
  sellingPrice: number
  vatRate: number
  isInitial: boolean
  startDate: string
  endDate: string
  status: ServiceItemStatus
  cancelAtEnd: boolean
  cancelRequestedAt?: string | null
  cancelReason?: string
  renewals: PortalRenewal[]
  renewalPricing: {
    sellingPrice: number
    vatRate: number
    source: string
  }
}

export type AcceptanceStatus =
  | 'NONE'
  | 'AWAITING_ACCEPTANCE'
  | 'ACCEPTED'
  | 'REVISION_REQUESTED'

export interface PortalHandover {
  summary: string
  liveUrl: string
  previewUrl: string
  docsUrl: string
  publicProgressEnabled: boolean
  deliveredAt: string | null
  deliveredByName: string
  acceptanceStatus: AcceptanceStatus
  acceptedAt: string | null
  revisionNote: string
  revisionRequestedAt: string | null
  revisionTicketId: string | null
}

export interface PortalPublicProgress {
  totalCards: number
  doneCards: number
  progressPct: number
}

export interface PortalReview {
  _id: string
  targetType: 'PROJECT' | 'TICKET'
  targetId: string
  targetName: string
  resultRating: number
  staffRating: number | null
  primaryStaffName: string
  supportStaffName: string
  supportStaffRating: number | null
  tags: string[]
  comment: string
  allowPublicQuote: boolean
  createdAt: string
}

export interface PortalProject {
  _id: string
  projectName: string
  status: ProjectStatus
  deadline?: string | null
  completedAt?: string | null
  createdAt: string
  updatedAt: string
  lead: {
    _id: string
    displayName: string
    phone?: string
  } | null
  completedLead?: {
    _id: string
    displayName: string
    phone?: string
  } | null
  websiteDevFee: number
  discount: number
  handover?: PortalHandover
  publicProgress?: PortalPublicProgress | null
  review?: PortalReview | null
  pricingSummary: {
    serviceSellingTotal: number
    serviceSellingExVat: number
    vatAmount: number
    discountExVat: number
    discountVat: number
    grandTotal: number
  }
  serviceItems: PortalServiceItem[]
}

export interface PortalServicesSummary {
  totalProjects: number
  totalServices: number
  activeServices: number
  pendingPaymentServices?: number
  expiringSoonServices: number
  expiredServices: number
  cancelledServices: number
}

export interface PortalServicesResponse {
  projects: PortalProject[]
  summary: PortalServicesSummary
}

export interface PortalCatalogPackage {
  _id: string
  packageName: string
  sellingPrice: number
  vatRate: number
  unitPeriod: DurationUnit
}

export interface PortalCatalogService {
  _id: string
  name: string
  code: string
  description: string
  packages: PortalCatalogPackage[]
}
