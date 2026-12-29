import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { toast } from 'sonner'
import { portalAuthService } from '../services/portalAuthService'
import { getApiErrorMessage, getErrorStatus } from '../utils/apiError'
import type { PortalAuthState } from '@/types/store'

let refreshInFlight: Promise<string | null> | null = null

const callWithToken = async <T>(
  get: () => PortalAuthState,
  request: (token: string) => Promise<T>
): Promise<T> => {
  const token = get().accessToken ?? (await get().refreshSession())
  if (!token) throw new Error('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại')
  try {
    return await request(token)
  } catch (err) {
    if (getErrorStatus(err) === 401) {
      const freshToken = await get().refreshSession()
      if (freshToken) return request(freshToken)
    }
    throw err
  }
}

export const usePortalAuthStore = create<PortalAuthState>()(
  persist(
    (set, get) => ({
      customer: null,
      accessToken: null,
      loading: false,
      initialized: false,
      error: null,
      pendingOtp: null,

      clearError: () => set({ error: null }),
      cancelOtp: () => set({ pendingOtp: null, error: null }),

      signIn: async (username, password) => {
        set({ loading: true, error: null, pendingOtp: null })
        try {
          const data = await portalAuthService.signIn(username, password)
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
          set({
            accessToken: data.accessToken,
            customer: data.customer,
            loading: false,
            initialized: true,
          })
          toast.success('Đăng nhập thành công')
          return 'done'
        } catch (err) {
          const message = getApiErrorMessage(err, 'Đăng nhập thất bại')
          set({ loading: false, error: message })
          toast.error(message)
          return 'failed'
        }
      },

      verifyOtp: async (otp) => {
        const pending = get().pendingOtp
        if (!pending) return false
        set({ loading: true, error: null })
        try {
          const { accessToken, customer } = await portalAuthService.verifyOtp(
            pending.challengeToken,
            otp
          )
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
          const message = getApiErrorMessage(err, 'Xác thực OTP thất bại')
          const status = getErrorStatus(err)
          set({
            loading: false,
            error: message,
            ...(status === 404 || status === 429 ? { pendingOtp: null } : {}),
          })
          return false
        }
      },

      resendOtp: async () => {
        const pending = get().pendingOtp
        if (!pending) return false
        set({ loading: true, error: null })
        try {
          const data = await portalAuthService.resendOtp(pending.challengeToken)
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
          const message = getApiErrorMessage(err, 'Không thể gửi lại mã OTP')
          const status = getErrorStatus(err)
          set({ loading: false, error: message, ...(status === 404 ? { pendingOtp: null } : {}) })
          return false
        }
      },

      refreshSession: () => {
        if (refreshInFlight) return refreshInFlight
        refreshInFlight = (async () => {
          try {
            const token = await portalAuthService.refresh()
            set({ accessToken: token })
            const customer = await portalAuthService.getMe(token)
            set({ customer })
            return token
          } catch (err) {
            const status = getErrorStatus(err)
            if (status === 401 || status === 403) set({ customer: null, accessToken: null })
            return null
          } finally {
            set({ initialized: true })
            refreshInFlight = null
          }
        })()
        return refreshInFlight
      },

      refreshProfile: async () => {
        if (!get().accessToken) {
          await get().refreshSession()
          return get().customer
        }
        try {
          const customer = await callWithToken(get, (token) => portalAuthService.getMe(token))
          set({ customer })
          return customer
        } catch {
          return null
        }
      },

      changePassword: async (payload) => {
        set({ loading: true, error: null })
        try {
          await callWithToken(get, (token) => portalAuthService.changePassword(payload, token))
          set((state) => ({
            loading: false,
            customer: state.customer ? { ...state.customer, mustChangePassword: false } : null,
          }))
          toast.success('Đổi mật khẩu thành công')
          return true
        } catch (err) {
          const message = getApiErrorMessage(err, 'Không thể đổi mật khẩu')
          set({ loading: false, error: message })
          toast.error(message)
          return false
        }
      },

      signOut: async () => {
        set({ loading: true })
        try {
          await portalAuthService.signOut()
          toast.success('Đã đăng xuất')
        } finally {
          set({
            customer: null,
            accessToken: null,
            loading: false,
            initialized: true,
            error: null,
            pendingOtp: null,
          })
        }
      },
    }),
    {
      name: 'portal-auth-storage',
      partialize: (s) => ({ customer: s.customer }),
    }
  )
)
