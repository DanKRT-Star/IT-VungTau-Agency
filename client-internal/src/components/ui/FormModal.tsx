import { X as IconX } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isTopDialog, useDialogFocus } from '../../hooks/useDialogFocus'

interface Props {
  title: string
  /** Dòng mô tả nhỏ dưới tiêu đề (không bắt buộc) */
  description?: string
  onClose: () => void
  children: ReactNode
  /** Class max-width của Tailwind, mặc định max-w-md */
  maxWidth?: string
  /** Bấm ra ngoài vùng modal để đóng. Nên bật cho modal chỉ xem, tắt cho modal có form */
  closeOnBackdrop?: boolean
  /** Hiển thị nút đóng chung trên header, mặc định true */
  showCloseButton?: boolean
  /** Đang gửi dữ liệu: chặn Esc, bấm nền và nút Đóng để không mất kết quả giữa chừng */
  busy?: boolean
}

export function FormModal({
  title,
  description,
  onClose,
  children,
  maxWidth = 'max-w-md',
  closeOnBackdrop = false,
  showCloseButton = true,
  busy = false,
}: Props) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef, true, { lockScroll: true })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !e.defaultPrevented && isTopDialog(dialogRef)) {
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, busy])

return createPortal(
    <div
      className="modal-backdrop modal-backdrop-animate fixed inset-0 z-50 flex items-center justify-center overflow-hidden overscroll-none bg-overlay/65 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (closeOnBackdrop && !busy && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`modal-panel modal-panel-animate flex max-h-[90dvh] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border border-line bg-surface p-6 shadow-2xl shadow-overlay/40`}
      >
        <div className="mb-4 flex shrink-0 items-start justify-between gap-4 border-b border-line pb-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-fg">
              {title}
            </h2>
            {description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
          </div>

          {showCloseButton && (
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label="Đóng modal"
              className="gap-1.5 btn btn-ghost"
            >
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Đóng</span>
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-dark">
          {children}
        </div>
      </div>
    </div>,
    document.body
  )
}