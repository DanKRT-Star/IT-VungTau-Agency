import { useCallback, useEffect } from 'react'
import { MessageCircle } from 'lucide-react'
import { ChatWindow } from '../components/Chat/ChatWindow'
import { ConversationSidebar } from '../components/Chat/ConversationSidebar'
import { useConversationList } from '../hooks/useConversationList'
import { useSelectedConversation } from '../hooks/useSelectedConversation'

export function ChatPage() {
  const { customerId, selected, select, close, upsertRef } = useSelectedConversation()

  const handleRevoked = useCallback(
    (conversationId: string) => {
      if (selected?._id === conversationId) close()
    },
    [selected?._id, close]
  )

  const list = useConversationList({
    activeConversationId: selected?._id || null,
    onRevoked: handleRevoked,
  })
  useEffect(() => upsertRef(list.upsert), [upsertRef, list.upsert])

  // Mobile: có customerId thì khung chat phủ toàn màn hình, không thì chỉ hiện danh sách
  const isOpen = Boolean(customerId)

  const chatPane = (
    <section
      data-chat-mobile-pane={isOpen ? 'open' : 'closed'}
      className={`min-h-0 flex-col bg-surface md:static md:z-auto md:flex md:h-auto ${
        isOpen ? 'fixed inset-x-0 top-14 bottom-0 z-30 flex' : 'hidden'
      }`}
    >
      {selected?._id ? (
        // key: đổi hội thoại thì state tin nhắn và ô nhập được làm mới
        <ChatWindow
          key={selected._id}
          conversation={selected}
          conversationId={selected._id}
          onBack={close}
          onRead={list.clearUnread}
        />
      ) : isOpen ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-fg-muted">
          <p>Đang mở cuộc trò chuyện...</p>
          <button type="button" onClick={close} className="btn btn-ghost text-xs md:hidden">
            Quay lại
          </button>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-fg-muted">
          <MessageCircle className="size-8 opacity-60" aria-hidden />
          <p className="text-sm font-medium text-fg-soft">Chọn một khách hàng để mở nhóm chat</p>
          <p className="max-w-sm text-xs">
            Mỗi khách hàng có một nhóm chat chung gồm Khách hàng, Kinh doanh và Kĩ thuật phụ trách.
          </p>
        </div>
      )}
    </section>
  )

  return (
    <div
      className={`surface grid grid-cols-1 overflow-hidden max-md:fixed max-md:inset-x-0 max-md:top-14 max-md:bottom-0 max-md:rounded-none! max-md:border-0! max-md:bg-transparent! max-md:shadow-none! max-md:backdrop-blur-none! md:h-[calc(100dvh-8rem)] md:min-h-128 md:grid-cols-[16rem_minmax(0,1fr)] lg:grid-cols-[20rem_minmax(0,1fr)] ${
        isOpen ? 'max-md:z-30' : ''
      }`}
    >
      <ConversationSidebar
        conversations={list.conversations}
        loading={list.loading}
        error={list.error}
        connected={list.connected}
        selectedCustomerId={customerId}
        onSearch={list.setSearch}
        onSelect={select}
        className={isOpen ? 'max-md:hidden' : ''}
      />

      {chatPane}
    </div>
  )
}

export default ChatPage