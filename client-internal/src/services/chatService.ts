import api from './axios'
import type { ChatMessage, ChatMessagesPage, StaffConversationItem } from '../types/chat'

export const chatService = {
  async listConversations(q?: string): Promise<StaffConversationItem[]> {
    const res = await api.get('/chat/conversations', { params: q ? { q } : undefined })
    return res.data.data || []
  },

  async openConversation(customerId: string): Promise<StaffConversationItem> {
    const res = await api.post('/chat/conversations', { customerId })
    return res.data.data
  },

  async fetchMessages(
    conversationId: string,
    params: { before?: string; limit?: number } = {}
  ): Promise<ChatMessagesPage> {
    const res = await api.get(`/chat/conversations/${conversationId}/messages`, { params })
    return res.data.data
  },

  async sendMessage(conversationId: string, body: string): Promise<ChatMessage> {
    const res = await api.post(`/chat/conversations/${conversationId}/messages`, { body })
    return res.data.data
  },

  async markRead(conversationId: string): Promise<void> {
    await api.post(`/chat/conversations/${conversationId}/read`, {})
  },
}
