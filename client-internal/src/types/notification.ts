export type NotificationType =
  | 'CHAT_MESSAGE'
  | 'TICKET_CREATED'
  | 'TICKET_STATUS'
  | 'TICKET_MESSAGE'
  | 'WORKSPACE_MEMBER'
  | 'WORKSPACE_CARD'
  | 'INVOICE_PAID'
  | 'PAYMENT_REVIEW'
  | 'PAYMENT_LIMIT'

export interface NotificationItem {
  _id: string
  type: NotificationType
  title: string
  body: string
  link: string
  readAt: string | null
  createdAt: string
}

export interface NotificationListResponse {
  items: NotificationItem[]
  unreadCount: number
  hasMore: boolean
  nextCursor: string | null
}
