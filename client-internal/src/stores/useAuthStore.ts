import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { authService, getAuthErrorMessage, getErrorStatus } from '../services/authService'
import type { AuthState } from '../types/store'
import { toast } from 'sonner'

let refreshInFlight: Promise<string | null> | null = null

const callWithToken = async <T>(
  get: () => AuthState,
  request: (token: string) => Promise<T>
): Promise<T> => {
  const token = get().accessToken ?? (await get().refreshSession())
  if (!token) throw new Error('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại')
  try {
    return await request(token)
  } catch (err) {
    // Chỉ 401 là access token hết hạn. 403 ở API nghiệp vụ nghĩa là thiếu quyền, không refresh.
    if (getErrorStatus(err) === 401) {
      const freshToken = await get().refreshSession()
      if (freshToken) return request(freshToken)
    }
    throw err
  }
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      loading: false,
      initialized: false,
      error: null,
      pendingOtp: null, // đang chờ nhập OTP (không persist)

      clearError: () => set({ error: null }),
      cancelOtp: () => set({ pendingOtp: null, error: null }),

      // 'otp': mật khẩu đúng, cần nhập OTP | 'done': đã đăng nhập (khi tắt 2FA) | 'failed': lỗi
      signIn: async (username, password) => {
        set({ loading: true, error: null, pendingOtp: null })
        try {
          const data = await authService.signIn(username, password)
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
          set({ accessToken: data.accessToken, user: data.user, loading: false, initialized: true })
          toast.success('Đăng nhập thành công')
          return 'done'
        } catch (err) {
          const message = getAuthErrorMessage(err, 'Đăng nhập thất bại')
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
          const { accessToken, user } = await authService.verifyOtp(pending.challengeToken, otp)
          set({ accessToken, user, pendingOtp: null, loading: false, initialized: true })
          toast.success('Đăng nhập thành công')
          return true
        } catch (err) {
          const message = getAuthErrorMessage(err, 'Xác thực OTP thất bại')
          const status = getErrorStatus(err)
          // 404: phiên xác thực không còn; 429: sai quá nhiều lần -> quay lại bước nhập mật khẩu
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
          const data = await authService.resendOtp(pending.challengeToken)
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
          const message = getAuthErrorMessage(err, 'Không thể gửi lại mã OTP')
          const status = getErrorStatus(err)
          set({ loading: false, error: message, ...(status === 404 ? { pendingOtp: null } : {}) })
          return false
        }
      },

      refreshSession: () => {
        if (refreshInFlight) return refreshInFlight // dedupe
        refreshInFlight = (async () => {
          try {
            const token = await authService.refresh()
            set({ accessToken: token })
            const user = await authService.getMe(token)
            set({ user })
            return token
          } catch (err) {
            const status = getErrorStatus(err)
            // chỉ xóa phiên khi server từ chối, lỗi mạng thì giữ nguyên
            if (status === 401 || status === 403) set({ user: null, accessToken: null })
            return null
          } finally {
            set({ initialized: true })
            refreshInFlight = null
          }
        })()
        return refreshInFlight
      },

      signOut: async () => {
        set({ loading: true })
        try {
          await authService.signOut()
          toast.success('Đã đăng xuất')
        } finally {
          set({ user: null, accessToken: null, loading: false, initialized: true, error: null })
        }
      },

       // Lấy lại thông tin mới nhất từ server (getMe) để trang thông tin cá nhân luôn đúng
      refreshProfile: async () => {
        // Chưa có token (vừa tải lại trang): refreshSession đã tự gọi getMe và cập nhật user
        if (!get().accessToken) {
          await get().refreshSession()
          return get().user
        }
        try {
          const user = await callWithToken(get, (token) => authService.getMe(token))
          set({ user })
          return user
        } catch {
          return null
        }
      },

      changePassword: async (payload) => {
        set({ loading: true, error: null })
        try {
          await callWithToken(get, (token) => authService.changePassword(payload, token))
          set({ loading: false })
          toast.success('Đổi mật khẩu thành công')
          return true
        } catch (err) {
          const message = getAuthErrorMessage(err, 'Không thể đổi mật khẩu')
          set({ loading: false, error: message })
          toast.error(message)
          return false
        }
      },

    }),
    {
      name: 'auth-storage',
      partialize: (s) => ({ user: s.user }), // không persist accessToken
    }
  )
)