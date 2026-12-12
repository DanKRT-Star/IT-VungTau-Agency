import axios from 'axios'
import type {
  AuthUser,
  CreateStaffPayload,
  StaffAccount,
  UpdateStaffPayload,
} from '../types/auth'
import type { ChangePasswordPayload } from '../types/auth'

// Instance riêng, không interceptor, không import store (tránh vòng import)
const authClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1',
  withCredentials: true,
})

const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } })

export const authService = {
  async signIn(username: string, password: string) {
    const res = await authClient.post<{ accessToken: string; user: AuthUser }>(
      '/auth/signin',
      { username, password }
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

  async createStaffAccount(payload: CreateStaffPayload, token: string) {
    const res = await authClient.post('/auth/users', payload, bearer(token))
    return res.data
  },

  async getStaffAccounts(token: string) {
    const res = await authClient.get<{ users: StaffAccount[] }>('/auth/users', bearer(token))
    return res.data.users
  },

  async updateStaffAccount(id: string, payload: UpdateStaffPayload, token: string) {
    const res = await authClient.patch<{ user: StaffAccount }>(
      `/auth/users/${id}`,
      payload,
      bearer(token)
    )
    return res.data.user
  },

  async deactivateStaffAccount(id: string, token: string) {
    const res = await authClient.delete<{ user: StaffAccount }>(
      `/auth/users/${id}`,
      bearer(token)
    )
    return res.data.user
  },
}

export { getApiErrorMessage as getAuthErrorMessage, getErrorStatus } from '../utils/apiError'