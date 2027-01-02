import { Send } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'

const MAX_INPUT_HEIGHT = 128

type Props = {
  sending: boolean
  onSend: (text: string) => Promise<boolean>
}

export function MessageComposer({ sending, onSend }: Props) {
  const [draft, setDraft] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const syncHeight = (el: HTMLTextAreaElement | null) => {
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_HEIGHT)}px`
  }

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    const sentDraft = draft
    const text = sentDraft.trim()
    if (!text || sending) return
    if (await onSend(text)) {
      if (!mountedRef.current) return
      setDraft((prev) => (prev === sentDraft ? '' : prev))
      if (textareaRef.current && textareaRef.current.value === sentDraft) {
        textareaRef.current.style.height = 'auto'
        textareaRef.current.focus()
      }
    }
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex items-end gap-2">
        <textarea
          ref={textareaRef}
          rows={1}
          maxLength={2000}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            syncHeight(e.target)
          }}
          onKeyDown={(e) => {
            // Bàn phím cảm ứng: Enter xuống dòng. isComposing: đang gõ dở bằng bộ gõ
            const isTouch = window.matchMedia('(pointer: coarse)').matches
            if (e.key === 'Enter' && !e.shiftKey && !isTouch && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void submit()
            }
          }}
          placeholder="Nhập tin nhắn gửi nhóm..."
          className="field max-h-32 min-h-10 resize-none overflow-y-auto text-base md:text-sm"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          className="btn btn-primary h-10 shrink-0 px-4"
          aria-label="Gửi tin nhắn"
        >
          <Send className="size-4" aria-hidden />
          <span className="hidden sm:inline">{sending ? 'Đang gửi...' : 'Gửi'}</span>
        </button>
      </div>
    </form>
  )
}
