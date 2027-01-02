import axios, { type InternalAxiosRequestConfig } from 'axios'
import { getAuthEpoch, useAuthStore } from '../stores/useAuthStore'
import { API_BASE_URL } from '../configs/api'

type AuthRequestConfig = InternalAxiosRequestConfig & {
  _retry?: boolean
  _sentToken?: string | null
  _authEpoch?: number
}

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

api.interceptors.request.use((config) => {
  const authConfig = config as AuthRequestConfig
  const token = useAuthStore.getState().accessToken
  authConfig._sentToken = token
  authConfig._authEpoch = getAuthEpoch()
  if (token) authConfig.headers.Authorization = `Bearer ${token}`
  return authConfig
})

let refreshPromise: Promise<string | null> | null = null

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as AuthRequestConfig | undefined
    if (
      error.response?.status === 401 && // chỉ 401, không refresh khi 403
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/signin') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      originalRequest._retry = true
      const currentState = useAuthStore.getState()
      // Nếu đã đăng xuất hoặc đổi tài khoản sau khi request này được gửi -> không refresh / retry chéo tài khoản
      if (!currentState.accessToken || originalRequest._authEpoch !== getAuthEpoch()) {
        return Promise.reject(error)
      }
      // Nếu request khác đã xoay token mới trong cùng phiên -> thử lại ngay bằng token mới
      if (currentState.accessToken !== originalRequest._sentToken) {
        originalRequest.headers.Authorization = `Bearer ${currentState.accessToken}`
        return api(originalRequest)
      }
      if (!refreshPromise) {
        refreshPromise = useAuthStore
          .getState()
          .refreshSession()
          .finally(() => {
            refreshPromise = null
          })
      }
      const newToken = await refreshPromise
      if (newToken && originalRequest._authEpoch === getAuthEpoch()) {
        originalRequest.headers.Authorization = `Bearer ${newToken}`
        return api(originalRequest)
      }
    }
    return Promise.reject(error)
  }
)

export default api