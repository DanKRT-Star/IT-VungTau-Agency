import axios from 'axios'
import { useAuthStore } from '../stores/useAuthStore'

const api = axios.create({
  // Dev: gọi thẳng backend local. Production: gọi cùng domain (/api/v1), Vercel chuyển tiếp sang backend
  // theo vercel.json, nên cookie đăng nhập là cookie cùng domain. Đặt VITE_API_URL để ghi đè.
  baseURL:
    import.meta.env.VITE_API_URL ||
    (import.meta.env.DEV ? 'http://localhost:5000/api/v1' : '/api/v1'),
  headers: { 'Content-Type': 'application/json' },
  withCredentials: true,
})

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

let refreshPromise: Promise<string | null> | null = null

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config
    if (
      error.response?.status === 401 && // chỉ 401, không refresh khi 403
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes('/auth/signin') &&
      !originalRequest.url?.includes('/auth/refresh')
    ) {
      originalRequest._retry = true
      if (!refreshPromise) {
        refreshPromise = useAuthStore
          .getState()
          .refreshSession()
          .finally(() => { refreshPromise = null })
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