import axios from 'axios'
import { API_BASE_URL } from '../configs/api'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

api.interceptors.request.use((config) => {
  const token = usePortalAuthStore.getState().accessToken
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

let refreshPromise: Promise<string | null> | null = null

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/portal/auth/signin') &&
      !originalRequest.url?.includes('/portal/auth/refresh')
    ) {
      originalRequest._retry = true
      if (!refreshPromise) {
        refreshPromise = usePortalAuthStore
          .getState()
          .refreshSession()
          .finally(() => {
            refreshPromise = null
          })
      }
      const newToken = await refreshPromise
      if (newToken) {
        originalRequest.headers.Authorization = `Bearer ${newToken}`
        return api(originalRequest)
      }
    }
    return Promise.reject(error)
  }
)

export default api
