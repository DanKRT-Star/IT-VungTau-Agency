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

      clearError: () => set({ error: null }),

      signIn: async (username, password) => {
        set({ loading: true, error: null })
        try {
          const { accessToken, user } = await authService.signIn(username, password)
          set({ accessToken, user, loading: false, initialized: true })
          toast.success('Đăng nhập thành công')
          return true
        } catch (err) {
          const message = getAuthErrorMessage(err, 'Đăng nhập thất bại')
          set({ loading: false, error: message })
          toast.error(message)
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

      createStaffAccount: async (payload) => {
        const token = get().accessToken
        if (!token) return false
        set({ loading: true, error: null })
        try {
          await authService.createStaffAccount(payload, token)
          set({ loading: false })
          toast.success('Đã cấp tài khoản nhân viên')
          return true
        } catch (err) {
          const message = getAuthErrorMessage(err, 'Không thể cấp tài khoản')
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