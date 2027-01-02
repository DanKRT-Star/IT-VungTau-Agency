export interface ChatParticipant {
  _id: string
  displayName: string
  role: 'customer' | 'pm' | 'sales' | 'support' | 'admin'
  supportRole?: 'pm' | 'sales'
}

export interface ChatReadReceipt {
  principalType: 'customer' | 'user'
  principalId: string | null
  readAt: string
}

export interface ChatMessage {
  _id: string
  conversationId: string
  senderType: 'customer' | 'user'
  senderId: string | null
  senderName: string
  senderRole: string | null
  body: string
  readBy: ChatReadReceipt[]
  createdAt: string
}

export interface PortalConversation {
  _id: string
  lastMessageText: string
  lastMessageAt: string | null
  lastMessageSenderName: string
  lastMessageSenderType: 'customer' | 'user' | null
  unreadCount: number
  participants: ChatParticipant[]
  hasAssignedSupport: boolean
}

export interface ChatMessagesPage {
  messages: ChatMessage[]
  hasMore: boolean
  nextCursor: string | null
}
