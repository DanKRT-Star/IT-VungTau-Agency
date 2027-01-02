// Role chỉ là chức danh + mẫu quyền; có thể có mẫu mới ở backend (vd 'accountant') nên không khóa cứng union
export type UserRole = string
export type StaffRole = string

// Khóa quyền, vd 'project.manage' (danh mục đầy đủ lấy từ GET /auth/permissions)
export type PermissionKey = string

export interface PermissionDef {
  key: PermissionKey
  label: string
  description?: string
  /** Quyền "đặc tính" (người này LÀ ai): admin không tự có */
  trait?: boolean
  /** Quyền nền tảng sẽ tự được tick kèm (và bỏ kèm khi bỏ quyền nền tảng) */
  requires?: PermissionKey[]
  /** Quyền gợi ý nên tick thêm để dùng đầy đủ 100% tính năng */
  recommends?: PermissionKey[]
}

export interface PermissionGroup {
  key: string
  label: string
  permissions: PermissionDef[]
}

export interface RolePreset {
  label: string
  permissions: PermissionKey[]
}

export interface PermissionCatalog {
  groups: PermissionGroup[]
  presets: Record<string, RolePreset>
}

export interface AuthUser {
  _id: string
  username: string
  email: string
  displayName: string
  role: UserRole
  phone?: string
  isActive: boolean
  twoFactorEnabled?: boolean
  /** Danh sách quyền thực tế (admin: mọi quyền hành động) */
  permissions?: PermissionKey[]
  createdAt?: string
}

export interface ChangePasswordPayload {
  currentPassword: string
  newPassword: string
}

export interface UpdateTwoFactorPayload {
  enabled: boolean
  password?: string
}

export interface CreateStaffPayload {
  username: string
  email: string
  displayName: string
  password: string
  role: StaffRole
  phone?: string
  /** Bỏ qua = dùng đúng mẫu quyền của role; [] = không có quyền nào */
  permissions?: PermissionKey[]
}

export interface ResetStaffPasswordPayload {
  newPassword: string
}

export interface StaffAccount extends AuthUser {
  role: StaffRole
  phone: string
  createdAt: string
  /** Có quyền làm Lead dự án / workspace (backend trả kèm trong danh sách tối giản cho staff.view) */
  canBeLead?: boolean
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
  /** Thay thế toàn bộ quyền; bỏ qua = giữ nguyên */
  permissions?: PermissionKey[]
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