import axios from 'axios'
import type {
  AuthUser,
  ChangePasswordPayload,
  SignInResponse,
  SignInSuccessResponse,
} from '../types/auth'

// Instance riêng, không interceptor, không import store (tránh vòng import)
const authClient = axios.create({
  baseURL:
    import.meta.env.VITE_API_URL ||
    (import.meta.env.DEV ? 'http://localhost:5000/api/v1' : '/api/v1'),
  withCredentials: true,
})

const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } })

export const authService = {
  async signIn(username: string, password: string) {
    const res = await authClient.post<SignInResponse>('/auth/signin', { username, password })
    return res.data
  },

  async verifyOtp(challengeToken: string, otp: string) {
    const res = await authClient.post<SignInSuccessResponse>('/auth/verify-otp', {
      challengeToken,
      otp,
    })
    return res.data
  },

  async resendOtp(challengeToken: string) {
    const res = await authClient.post<{ expiresInSeconds: number; resendAfterSeconds: number }>(
      '/auth/resend-otp',
      { challengeToken }
    )
    return res.data
  },

  async refresh() {
    const res = await authClient.post<{ accessToken: string }>('/auth/refresh')
    return res.data.accessToken
  },

  async getMe(token: string) {
    const res = await authClient.get<{ user: AuthUser }>('/auth/me', bearer(token))
    return res.data.user
  },

  async changePassword(payload: ChangePasswordPayload, token: string) {
    const res = await authClient.post('/auth/change-password', payload, bearer(token))
    return res.data
  },

  async signOut() {
    await authClient.post('/auth/signout')
  },

}

export { getApiErrorMessage as getAuthErrorMessage, getErrorStatus } from '../utils/apiError'