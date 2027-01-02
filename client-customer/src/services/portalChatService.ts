import api from './axios'
import type { ChatMessage, ChatMessagesPage, PortalConversation } from '../types/chat'

export const portalChatService = {
  async fetchConversation(): Promise<PortalConversation> {
    const res = await api.get('/portal/chat/conversation')
    return res.data.data
  },

  async fetchMessages(params: { before?: string; limit?: number } = {}): Promise<ChatMessagesPage> {
    const res = await api.get('/portal/chat/conversation/messages', { params })
    return res.data.data
  },

  async sendMessage(body: string): Promise<ChatMessage> {
    const res = await api.post('/portal/chat/conversation/messages', { body })
    return res.data.data
  },

  async markRead(): Promise<void> {
    await api.post('/portal/chat/conversation/read', {})
  },
}
