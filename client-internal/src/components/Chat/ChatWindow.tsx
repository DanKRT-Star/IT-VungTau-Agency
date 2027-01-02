import { useEffect, useRef } from 'react'
import { useChatMessages } from '../../hooks/useChatMessages'
import { useMobileComposerStore } from '../../stores/useMobileComposerStore'
import type { StaffConversationItem } from '../../types/chat'
import { ChatHeader } from './ChatHeader'
import { MessageComposer } from './MessageComposer'
import { MessageList } from './MessageList'

type Props = {
  conversation: StaffConversationItem
  conversationId: string
  onBack: () => void
  onRead: (conversationId: string) => void
}

export function ChatWindow({ conversation, conversationId, onBack, onRead }: Props) {
  const chat = useChatMessages(conversationId, onRead)
  const sendRef = useRef(chat.send)
  const backRef = useRef(onBack)
  const setComposer = useMobileComposerStore((s) => s.setComposer)
  const clearIfMatch = useMobileComposerStore((s) => s.clearIfMatch)

  useEffect(() => {
    sendRef.current = chat.send
    backRef.current = onBack
  }, [chat.send, onBack])

  useEffect(() => {
    setComposer({
      conversationId,
      sending: chat.sending,
      placeholder: 'Nhập tin nhắn...',
      onSend: (text) => sendRef.current(text),
      onBack: () => backRef.current(),
    })
  }, [conversationId, chat.sending, setComposer])

  useEffect(() => () => clearIfMatch(conversationId), [conversationId, clearIfMatch])

  return (
    <>
      <ChatHeader conversation={conversation} />
      <MessageList
        messages={chat.messages}
        loading={chat.loading}
        hasMore={chat.hasMore}
        loadingMore={chat.loadingMore}
        onLoadMore={() => void chat.loadMore()}
        scrollContainerRef={chat.scrollContainerRef}
        bottomRef={chat.bottomRef}
      />
      {/* Mobile dùng LiquidBottomBar morph thành Chat Composer nên chỉ hiện composer riêng trên desktop */}
      <div className="hidden md:block">
        <MessageComposer sending={chat.sending} onSend={chat.send} />
      </div>
    </>
  )
}
