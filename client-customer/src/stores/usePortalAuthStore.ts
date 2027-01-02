import { create } from 'zustand'
import { toast } from 'sonner'
import { portalAuthService } from '../services/portalAuthService'
import { getApiErrorMessage, getErrorStatus } from '../utils/apiError'
import { purgeLegacyPortalStorage, resetAllPortalStores } from './resetAllPortalStores'
import type { PortalAuthState } from '@/types/store'

// Xóa bản persist PII cũ trên localStorage ngay khi khởi động phiên mới
purgeLegacyPortalStorage()

let refreshInFlight: Promise<string | null> | null = null
let authEpoch = 0

export const getPortalAuthEpoch = () => authEpoch
const bumpAuthEpoch = () => {
  authEpoch += 1
}

const resetAuthState = (set: (partial: Partial<PortalAuthState>) => void) => {
  bumpAuthEpoch()
  set({
    customer: null,
    systemOtpEnabled: true,
    accessToken: null,
    loading: false,
    initialized: true,
    error: null,
    pendingOtp: null,
  })
  resetAllPortalStores()
}

const callWithToken = async <T>(
  get: () => PortalAuthState,
  request: (token: string) => Promise<T>
): Promise<T> => {
  const startEpoch = authEpoch
  const token = get().accessToken ?? (await get().refreshSession())
  if (!token || authEpoch !== startEpoch) {
    throw new Error('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại')
  }
  try {
    return await request(token)
  } catch (err) {
    if (getErrorStatus(err) === 401 && authEpoch === startEpoch) {
      const freshToken = await get().refreshSession()
      if (freshToken && authEpoch === startEpoch) return request(freshToken)
    }
    throw err
  }
}

// Không dùng persist để tránh lưu CCCD / MST / SĐT / email / địa chỉ trên localStorage.
// ProtectedCustomerRoute luôn khôi phục phiên an toàn qua cookie httpOnly + /portal/auth/me.
export const usePortalAuthStore = create<PortalAuthState>()((set, get) => ({
  customer: null,
  systemOtpEnabled: true,
  accessToken: null,
  loading: false,
  initialized: false,
  error: null,
  pendingOtp: null,

  clearError: () => set({ error: null }),
  cancelOtp: () => set({ pendingOtp: null, error: null }),
  clearSessionLocal: () => resetAuthState(set),

  signIn: async (username, password) => {
    const startEpoch = authEpoch
    set({ loading: true, error: null, pendingOtp: null })
    try {
      const data = await portalAuthService.signIn(username, password)
      if (authEpoch !== startEpoch) return 'failed'
      if (data.requiresOtp) {
        const now = Date.now()
        set({
          loading: false,
          pendingOtp: {
            challengeToken: data.challengeToken,
            email: data.email,
            expiresAt: now + data.expiresInSeconds * 1000,
            resendAvailableAt: now + data.resendAfterSeconds * 1000,
          },
        })
        toast.success('Đã gửi mã OTP tới email của bạn')
        return 'otp'
      }
      bumpAuthEpoch()
      set({
        accessToken: data.accessToken,
        customer: data.customer,
        loading: false,
        initialized: true,
      })
      toast.success('Đăng nhập thành công')
      return 'done'
    } catch (err) {
      if (authEpoch !== startEpoch) return 'failed'
      const message = getApiErrorMessage(err, 'Đăng nhập thất bại')
      set({ loading: false, error: message })
      toast.error(message)
      return 'failed'
    }
  },

  verifyOtp: async (otp) => {
    const pending = get().pendingOtp
    if (!pending) return false
    const startEpoch = authEpoch
    set({ loading: true, error: null })
    try {
      const { accessToken, customer } = await portalAuthService.verifyOtp(
        pending.challengeToken,
        otp
      )
      if (authEpoch !== startEpoch) return false
      bumpAuthEpoch()
      set({
        accessToken,
        customer,
        pendingOtp: null,
        loading: false,
        initialized: true,
      })
      toast.success('Đăng nhập thành công')
      return true
    } catch (err) {
      if (authEpoch !== startEpoch) return false
      const message = getApiErrorMessage(err, 'Xác thực OTP thất bại')
      const status = getErrorStatus(err)
      set({
        loading: false,
        error: message,
        ...(status === 403 || status === 404 || status === 429 ? { pendingOtp: null } : {}),
      })
      return false
    }
  },

  resendOtp: async () => {
    const pending = get().pendingOtp
    if (!pending) return false
    const startEpoch = authEpoch
    set({ loading: true, error: null })
    try {
      const data = await portalAuthService.resendOtp(pending.challengeToken)
      if (authEpoch !== startEpoch) return false
      const now = Date.now()
      set({
        loading: false,
        pendingOtp: {
          ...pending,
          expiresAt: now + data.expiresInSeconds * 1000,
          resendAvailableAt: now + data.resendAfterSeconds * 1000,
        },
      })
      toast.success('Đã gửi lại mã OTP')
      return true
    } catch (err) {
      if (authEpoch !== startEpoch) return false
      const message = getApiErrorMessage(err, 'Không thể gửi lại mã OTP')
      const status = getErrorStatus(err)
      const shouldClearPending =
        status === 403 ||
        status === 404 ||
        (status === 429 && message.includes('Vui lòng đăng nhập lại'))
      set({
        loading: false,
        error: message,
        ...(shouldClearPending ? { pendingOtp: null } : {}),
      })
      return false
    }
  },

  refreshSession: () => {
    if (refreshInFlight) return refreshInFlight
    const startEpoch = authEpoch
    refreshInFlight = (async () => {
      try {
        const token = await portalAuthService.refresh()
        const { customer, systemOtpEnabled } = await portalAuthService.getMe(token)
        if (authEpoch !== startEpoch) return null
        set({ accessToken: token, customer, systemOtpEnabled })
        return token
      } catch (err) {
        if (authEpoch !== startEpoch) return null
        const status = getErrorStatus(err)
        if (status === 401 || status === 403) {
          resetAuthState(set)
        }
        return null
      } finally {
        set({ initialized: true })
        refreshInFlight = null
      }
    })()
    return refreshInFlight
  },

  refreshProfile: async () => {
    const startEpoch = authEpoch
    if (!get().accessToken) {
      await get().refreshSession()
      return authEpoch === startEpoch ? get().customer : null
    }
    try {
      const { customer, systemOtpEnabled } = await callWithToken(get, (token) =>
        portalAuthService.getMe(token)
      )
      if (authEpoch !== startEpoch) return null
      set({ customer, systemOtpEnabled })
      return customer
    } catch {
      return null
    }
  },

  changePassword: async (payload) => {
    const startEpoch = authEpoch
    set({ loading: true, error: null })
    try {
      await callWithToken(get, (token) => portalAuthService.changePassword(payload, token))
      if (authEpoch !== startEpoch) return false
      set((state) => ({
        loading: false,
        customer: state.customer ? { ...state.customer, mustChangePassword: false } : null,
      }))
      toast.success('Đổi mật khẩu thành công')
      return true
    } catch (err) {
      if (authEpoch !== startEpoch) return false
      const message = getApiErrorMessage(err, 'Không thể đổi mật khẩu')
      set({ loading: false, error: message })
      toast.error(message)
      return false
    }
  },

  updateTwoFactor: async (payload) => {
    const startEpoch = authEpoch
    try {
      const data = await callWithToken(get, (token) =>
        portalAuthService.updateTwoFactor(payload, token)
      )
      if (authEpoch !== startEpoch) return { ok: false, error: 'Phiên đăng nhập đã thay đổi.' }
      set((state) => ({
        customer:
          state.customer && String(state.customer._id) === String(data.customer._id)
            ? { ...state.customer, ...data.customer }
            : state.customer,
        systemOtpEnabled: data.systemOtpEnabled !== false,
      }))
      toast.success(data.message)
      return { ok: true }
    } catch (err) {
      if (authEpoch !== startEpoch) return { ok: false, error: 'Phiên đăng nhập đã thay đổi.' }
      const message = getApiErrorMessage(err, 'Không thể cập nhật bảo mật 2 lớp')
      toast.error(message)
      return { ok: false, error: message }
    }
  },

  signOut: async () => {
    set({ loading: true })
    try {
      await portalAuthService.signOut()
      toast.success('Đã đăng xuất')
    } catch {
      toast.warning('Đã đăng xuất cục bộ (không kết nối được máy chủ)')
    } finally {
      resetAuthState(set)
    }
  },
}))
