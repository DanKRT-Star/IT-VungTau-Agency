export type UserRole = 'admin' | 'pm' | 'dev' | 'sales'
export type StaffRole = 'pm' | 'dev' | 'sales'

export interface AuthUser {
  _id: string
  username: string
  email: string
  displayName: string
  role: UserRole
  phone?: string
  isActive: boolean
  createdAt?: string
}

export interface ChangePasswordPayload {
  currentPassword: string
  newPassword: string
}

export interface CreateStaffPayload {
  username: string
  email: string
  displayName: string
  password: string
  role: StaffRole
  phone?: string
}

export interface StaffAccount extends AuthUser {
  role: StaffRole
  phone: string
  createdAt: string
}

export interface StaffPresencePeriod {
  _id: string
  startedAt: string
  lastActivityAt: string
  endedAt: string | null
  endReason: 'logout' | 'timeout' | null
  isOnline: boolean
}

export interface UpdateStaffPayload {
  displayName: string
  email: string
  phone: string | null
  role: StaffRole
  isActive: boolean
}

// Kết quả bước 1 (mật khẩu đúng) khi server yêu cầu OTP
export interface OtpChallengeResponse {
  requiresOtp: true
  challengeToken: string
  email: string // đã che, vd "ab***@gmail.com"
  expiresInSeconds: number
  resendAfterSeconds: number
}

export interface SignInSuccessResponse {
  requiresOtp?: false
  accessToken: string
  user: AuthUser
}

export type SignInResponse = SignInSuccessResponse | OtpChallengeResponse

// Trạng thái OTP đang chờ trong store. Mốc thời gian là timestamp (ms) theo đồng hồ client
export interface PendingOtp {
  challengeToken: string
  email: string
  expiresAt: number
  resendAvailableAt: number
}