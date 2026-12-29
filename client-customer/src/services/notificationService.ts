import api from './axios'
import type { NotificationItem, NotificationListResponse } from '../types/notification'

export const portalNotificationService = {
  async fetchNotifications(
    params: { limit?: number; before?: string; unreadOnly?: boolean } = {}
  ): Promise<NotificationListResponse> {
    const res = await api.get('/portal/notifications', { params })
    return res.data.data
  },

  async markRead(
    id: string
  ): Promise<{ notification: NotificationItem; unreadCount: number }> {
    const res = await api.patch(`/portal/notifications/${id}/read`, {})
    return res.data.data
  },

  async markAllRead(): Promise<{ updatedCount: number; unreadCount: number }> {
    const res = await api.patch('/portal/notifications/read-all', {})
    return res.data.data
  },
}
