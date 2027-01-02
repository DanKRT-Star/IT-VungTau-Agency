import axios from 'axios'
import { API_BASE_URL } from '../configs/api'
import type {
  ChangePasswordPayload,
  PortalCustomer,
  SignInResponse,
  SignInSuccessResponse,
  UpdateTwoFactorPayload,
} from '../types/portal'

const authClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30_000,
  withCredentials: true,
})

const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } })

export const portalAuthService = {
  async signIn(username: string, password: string) {
    const res = await authClient.post<SignInResponse>('/portal/auth/signin', { username, password })
    return res.data
  },

  async verifyOtp(challengeToken: string, otp: string) {
    const res = await authClient.post<SignInSuccessResponse>('/portal/auth/verify-otp', {
      challengeToken,
      otp,
    })
    return res.data
  },

  async resendOtp(challengeToken: string) {
    const res = await authClient.post<{ expiresInSeconds: number; resendAfterSeconds: number }>(
      '/portal/auth/resend-otp',
      { challengeToken }
    )
    return res.data
  },

  async refresh() {
    const res = await authClient.post<{ accessToken: string }>('/portal/auth/refresh')
    return res.data.accessToken
  },

  async getMe(token: string) {
    const res = await authClient.get<{ customer: PortalCustomer; systemOtpEnabled?: boolean }>(
      '/portal/auth/me',
      bearer(token)
    )
    return {
      customer: res.data.customer,
      systemOtpEnabled: res.data.systemOtpEnabled !== false,
    }
  },

  async changePassword(payload: ChangePasswordPayload, token: string) {
    const res = await authClient.post('/portal/auth/change-password', payload, bearer(token))
    return res.data
  },

  async updateTwoFactor(payload: UpdateTwoFactorPayload, token: string) {
    const res = await authClient.patch<{
      message: string
      customer: PortalCustomer
      systemOtpEnabled?: boolean
    }>('/portal/auth/two-factor', payload, bearer(token))
    return res.data
  },

  async signOut() {
    await authClient.post('/portal/auth/signout')
  },
}
