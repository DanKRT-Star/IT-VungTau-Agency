import axios, { type InternalAxiosRequestConfig } from 'axios'
import { API_BASE_URL } from '../configs/api'
import { getPortalAuthEpoch, usePortalAuthStore } from '../stores/usePortalAuthStore'

type TrackedConfig = InternalAxiosRequestConfig & {
  _retry?: boolean
  _sentToken?: string | null
  _authEpoch?: number
}

const AUTH_SKIP_PATHS = [
  '/portal/auth/signin',
  '/portal/auth/refresh',
  '/portal/auth/verify-otp',
  '/portal/auth/resend-otp',
  '/portal/auth/signout',
]

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30_000,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

api.interceptors.request.use((config) => {
  const tracked = config as TrackedConfig
  const token = usePortalAuthStore.getState().accessToken
  if (!tracked._retry) {
    tracked._authEpoch = getPortalAuthEpoch()
  }
  if (token) {
    tracked._sentToken = token
    tracked.headers.Authorization = `Bearer ${token}`
  } else {
    tracked._sentToken = null
  }
  return tracked
})

let refreshPromise: Promise<string | null> | null = null

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as TrackedConfig | undefined
    const shouldSkip = AUTH_SKIP_PATHS.some((p) => originalRequest?.url?.includes(p))

    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !shouldSkip
    ) {
      originalRequest._retry = true
      const requestEpoch = originalRequest._authEpoch ?? getPortalAuthEpoch()
      const currentEpoch = getPortalAuthEpoch()
      if (requestEpoch !== currentEpoch) {
        return Promise.reject(error)
      }

      // Nếu token trong store đã đổi ở cùng epoch (request song song vừa refresh xong) thì dùng lại ngay
      const currentToken = usePortalAuthStore.getState().accessToken
      if (currentToken && currentToken !== originalRequest._sentToken) {
        originalRequest.headers.Authorization = `Bearer ${currentToken}`
        return api(originalRequest)
      }

      if (!refreshPromise) {
        refreshPromise = usePortalAuthStore
          .getState()
          .refreshSession()
          .finally(() => {
            refreshPromise = null
          })
      }
      const newToken = await refreshPromise
      if (newToken && getPortalAuthEpoch() === requestEpoch) {
        originalRequest.headers.Authorization = `Bearer ${newToken}`
        return api(originalRequest)
      }
    }
    return Promise.reject(error)
  }
)

export default api
