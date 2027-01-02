import api from './axios'
import type { NotificationItem, NotificationListResponse } from '../types/notification'

export const notificationService = {
  async fetchNotifications(
    params: { limit?: number; before?: string; unreadOnly?: boolean } = {}
  ): Promise<NotificationListResponse> {
    const res = await api.get('/notifications', { params })
    return res.data.data
  },

  async markRead(
    id: string
  ): Promise<{ notification: NotificationItem; unreadCount: number }> {
    const res = await api.patch(`/notifications/${id}/read`, {})
    return res.data.data
  },

  async markAllRead(): Promise<{ updatedCount: number; unreadCount: number }> {
    const res = await api.patch('/notifications/read-all', {})
    return res.data.data
  },
}
