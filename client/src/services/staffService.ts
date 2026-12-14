import api from './axios'
import type { CreateStaffPayload, StaffAccount, UpdateStaffPayload } from '../types/auth'

// Quản lý tài khoản nhân sự (chỉ admin; GET danh sách cả pm). Dùng `api` nên tự gắn token và tự refresh khi 401.
export const staffService = {
  async createStaffAccount(payload: CreateStaffPayload) {
    const res = await api.post('/auth/users', payload)
    return res.data
  },

  async getStaffAccounts() {
    const res = await api.get<{ users: StaffAccount[] }>('/auth/users')
    return res.data.users
  },

  async updateStaffAccount(id: string, payload: UpdateStaffPayload) {
    const res = await api.patch<{ user: StaffAccount }>(`/auth/users/${id}`, payload)
    return res.data.user
  },

  async deactivateStaffAccount(id: string) {
    const res = await api.delete<{ user: StaffAccount }>(`/auth/users/${id}`)
    return res.data.user
  },
}
