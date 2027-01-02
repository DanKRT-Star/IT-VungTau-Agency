import type {
  ChangePasswordPayload,
  PendingOtp,
  PortalCustomer,
  UpdateTwoFactorPayload,
} from "./portal"

export interface PortalAuthState {
  customer: PortalCustomer | null
  systemOtpEnabled: boolean
  accessToken: string | null
  loading: boolean
  initialized: boolean
  error: string | null
  pendingOtp: PendingOtp | null
  clearError: () => void
  cancelOtp: () => void
  signIn: (username: string, password: string) => Promise<'otp' | 'done' | 'failed'>
  verifyOtp: (otp: string) => Promise<boolean>
  resendOtp: () => Promise<boolean>
  refreshSession: () => Promise<string | null>
  refreshProfile: () => Promise<PortalCustomer | null>
  changePassword: (payload: ChangePasswordPayload) => Promise<boolean>
  updateTwoFactor: (payload: UpdateTwoFactorPayload) => Promise<{ ok: boolean; error?: string }>
  clearSessionLocal: () => void
  signOut: () => Promise<void>
}
