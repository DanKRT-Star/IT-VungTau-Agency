export type UserRole = 'admin' | 'pm' | 'dev'
export type StaffRole = 'pm' | 'dev'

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