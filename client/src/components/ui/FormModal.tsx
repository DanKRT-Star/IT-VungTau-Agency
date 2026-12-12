import { useEffect, useId, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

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
}

export function FormModal({
  title,
  description,
  onClose,
  children,
  maxWidth = 'max-w-md',
  closeOnBackdrop = false,
  showCloseButton = true,
}: Props) {
  const titleId = useId()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

return createPortal(
    <div
      className="modal-backdrop modal-backdrop-animate fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-ink-950/70 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`modal-panel modal-panel-animate flex max-h-[90vh] w-full ${maxWidth} flex-col rounded-2xl border border-ink-700 bg-ink-800 p-6 shadow-2xl shadow-black/40`}
      >
        <div className="mb-4 flex shrink-0 items-start justify-between gap-4 border-b border-ink-700 pb-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-mist-100">
              {title}
            </h2>
            {description && <p className="mt-1 text-sm text-mist-400">{description}</p>}
          </div>

          {showCloseButton && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng modal"
              className="btn btn-ghost"
            >
              Đóng
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto scroll-dark">
          {children}
        </div>
      </div>
    </div>,
    document.body
  )
}