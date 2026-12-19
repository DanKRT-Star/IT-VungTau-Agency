import api from './axios'
import type {
  CreateStaffPayload,
  PermissionCatalog,
  StaffAccount,
  UpdateStaffPayload,
} from '../types/auth'
import type { PaginatedResponse, PaginationMeta } from '../types/pagination'

export interface StaffListParams {
  page?: number
  pageSize?: number
  q?: string
  role?: string
}

// Quản lý tài khoản nhân sự (chỉ admin; GET danh sách cả pm). Dùng `api` nên tự gắn token và tự refresh khi 401.
export const staffService = {
  // Danh mục quyền (vẽ checkbox) + mẫu quyền theo role. Cần quyền staff.manage.
  async getPermissionCatalog() {
    const res = await api.get<PermissionCatalog>('/auth/permissions')
    return { groups: res.data.groups ?? [], presets: res.data.presets ?? {} }
  },

  async createStaffAccount(payload: CreateStaffPayload) {
    const res = await api.post('/auth/users', payload)
    return res.data
  },

  async getStaffAccounts() {
    const res = await api.get<{ users: StaffAccount[] }>('/auth/users', { params: { all: true } })
    return res.data.users
  },

  async getStaffAccountsPage(params: StaffListParams): Promise<PaginatedResponse<StaffAccount>> {
    const res = await api.get<{ users: StaffAccount[]; pagination: PaginationMeta }>('/auth/users', {
      params,
    })
    return {
      data: res.data.users || [],
      pagination: res.data.pagination,
    }
  },

  async updateStaffAccount(id: string, payload: UpdateStaffPayload) {
    const res = await api.patch<{ user: StaffAccount }>(`/auth/users/${id}`, payload)
    return res.data.user
  },

  async deactivateStaffAccount(id: string) {
    const res = await api.delete<{ user: StaffAccount }>(`/auth/users/${id}`)
    return res.data.user
  },

  // Admin đặt lại mật khẩu cho nhân sự (cần quyền staff.reset_password). Không cần mật khẩu cũ.
  async resetPassword(id: string, newPassword: string) {
    const res = await api.post<{ message: string; revokedSessions: number }>(
      `/auth/users/${id}/password`,
      { newPassword }
    )
    return res.data
  },
}