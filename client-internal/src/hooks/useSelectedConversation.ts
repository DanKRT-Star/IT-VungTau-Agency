import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { chatService } from '../services/chatService'
import type { StaffConversationItem } from '../types/chat'
import { getApiErrorMessage } from '../utils/apiError'

/** URL (?customerId=) quyết định hội thoại nào đang mở. */
export function useSelectedConversation() {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const customerId = searchParams.get('customerId')
  const fromList = Boolean((location.state as { fromList?: boolean } | null)?.fromList)

  const [opened, setOpened] = useState<StaffConversationItem | null>(null)
  const selected = opened && opened.customer._id === customerId ? opened : null

  const upsert = useRef<(conv: StaffConversationItem) => void>(() => {})
  const upsertRef = useCallback((fn: (conv: StaffConversationItem) => void) => {
    upsert.current = fn
  }, [])

  const close = useCallback(() => {
    // Mở từ danh sách thì lùi lịch sử; vào bằng link trực tiếp thì chỉ xoá query
    if (fromList) navigate(-1)
    else setSearchParams({}, { replace: true })
  }, [fromList, navigate, setSearchParams])

  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  }, [close])

  useEffect(() => {
    if (!customerId) return
    let active = true
    chatService
      .openConversation(customerId)
      .then((conv) => {
        if (!active) return
        setOpened(conv)
        upsert.current(conv)
      })
      .catch((err) => {
        if (!active) return
        toast.error(getApiErrorMessage(err, 'Không mở được cuộc trò chuyện'))
        closeRef.current()
      })
    return () => {
      active = false
    }
  }, [customerId])

  const select = (item: StaffConversationItem) => {
    if (item.customer._id === customerId) return
    if (item._id) setOpened(item)
    // Thêm một mục lịch sử để nút Back của điện thoại quay về danh sách
    setSearchParams(
      { customerId: item.customer._id },
      {
        replace: Boolean(customerId),
        state: customerId ? location.state : { fromList: true },
      }
    )
  }

  return { customerId, selected, select, close, upsertRef }
}
