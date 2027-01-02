import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { isTopDialog, useDialogFocus } from '../hooks/useDialogFocus'

interface PortalModalProps {
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  maxWidth?: string
  closeOnBackdrop?: boolean
  busy?: boolean
  showHeader?: boolean
  ariaLabel?: string
  ariaLabelledBy?: string
  panelClassName?: string
  bodyClassName?: string
}

export function PortalModal({
  title,
  description,
  onClose,
  children,
  maxWidth = 'max-w-lg',
  closeOnBackdrop = true,
  busy = false,
  showHeader = true,
  ariaLabel,
  ariaLabelledBy,
  panelClassName = '',
  bodyClassName = '',
}: PortalModalProps) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  useDialogFocus(panelRef, true, { lockScroll: true })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !e.defaultPrevented && isTopDialog(panelRef)) {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose, busy])

  return createPortal(
    <div
      className="modal-backdrop-animate fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay/65 p-4 backdrop-blur-sm"
      onPointerDown={(e) => {
        if (closeOnBackdrop && !busy && e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={showHeader ? titleId : ariaLabelledBy}
        aria-label={!showHeader && !ariaLabelledBy ? ariaLabel || title : undefined}
        tabIndex={-1}
        className={`modal-panel-animate flex max-h-[90dvh] w-full ${maxWidth} flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl shadow-overlay/40 ${panelClassName}`}
      >
        {showHeader && (
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold text-fg">
                {title}
              </h2>
              {description && <p className="mt-0.5 text-xs text-fg-muted">{description}</p>}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Đóng"
              className="btn btn-ghost size-8 shrink-0 px-0 py-0"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )}
        <div className={`min-h-0 flex-1 overflow-y-auto ${bodyClassName}`}>{children}</div>
      </div>
    </div>,
    document.body
  )
}
