export interface ChatStaffParticipant {
  _id: string
  displayName: string
  role: 'pm' | 'sales' | 'admin'
  phone?: string
  email?: string
}

export interface ChatReadReceipt {
  principalType: 'customer' | 'user'
  principalId: string
  readAt: string
}

export interface ChatMessage {
  _id: string
  conversationId: string
  senderType: 'customer' | 'user'
  senderId: string
  senderName: string
  senderRole: string | null
  body: string
  readBy: ChatReadReceipt[]
  createdAt: string
}

export interface StaffConversationItem {
  _id: string | null
  customer: {
    _id: string
    fullName: string
    phone: string
    customerType: 'individual' | 'business'
    portalEnabled: boolean
    username: string
  }
  supportStaff: ChatStaffParticipant[]
  lastMessageText: string
  lastMessageAt: string | null
  lastMessageSenderName: string
  lastMessageSenderType: 'customer' | 'user' | null
  unreadCount: number
}

export interface ChatMessagesPage {
  messages: ChatMessage[]
  hasMore: boolean
  nextCursor: string | null
}
