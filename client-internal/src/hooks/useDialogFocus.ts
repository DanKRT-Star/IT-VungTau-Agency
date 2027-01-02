import { useEffect, type RefObject } from 'react'

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

const getFocusableElements = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.closest('[inert]') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      el.offsetParent !== null
  )

// Đếm số modal đang mở để khóa/mở scroll nền đúng khi chồng nhiều modal
let openModalCount = 0
let savedHtmlOverflow = ''
let savedBodyOverflow = ''
const dialogStack: Array<RefObject<HTMLElement | null>> = []

export const isTopDialog = (containerRef: RefObject<HTMLElement | null>): boolean =>
  dialogStack.length === 0 || dialogStack[dialogStack.length - 1] === containerRef

// Giữ focus (Tab/Shift+Tab) bên trong dialog và trả lại focus cho nút mở khi đóng
export function useDialogFocus(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  options: { lockScroll?: boolean } = {}
) {
  const { lockScroll = false } = options

  useEffect(() => {
    if (!active) return
    const previousFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialogStack.push(containerRef)

    if (lockScroll) {
      if (openModalCount === 0) {
        savedHtmlOverflow = document.documentElement.style.overflow
        savedBodyOverflow = document.body.style.overflow
        document.documentElement.style.overflow = 'hidden'
        document.body.style.overflow = 'hidden'
      }
      openModalCount += 1
    }

    const rafId = requestAnimationFrame(() => {
      const container = containerRef.current
      if (!container) return
      if (!container.contains(document.activeElement)) {
        const focusable = getFocusableElements(container)
        ;(focusable[0] ?? container).focus({ preventScroll: true })
      }
    })

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      if (!isTopDialog(containerRef)) return
      const container = containerRef.current
      if (!container) return
      const focusable = getFocusableElements(container)
      if (focusable.length === 0) {
        e.preventDefault()
        container.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const current = document.activeElement
      if (e.shiftKey) {
        if (current === first || !container.contains(current)) {
          e.preventDefault()
          last.focus()
        }
      } else if (current === last || !container.contains(current)) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(rafId)
      document.removeEventListener('keydown', onKeyDown)
      const stackIdx = dialogStack.lastIndexOf(containerRef)
      if (stackIdx !== -1) dialogStack.splice(stackIdx, 1)
      if (lockScroll) {
        openModalCount = Math.max(0, openModalCount - 1)
        if (openModalCount === 0) {
          document.documentElement.style.overflow = savedHtmlOverflow
          document.body.style.overflow = savedBodyOverflow
        }
      }
      if (previousFocused && previousFocused.isConnected) {
        previousFocused.focus({ preventScroll: true })
      }
    }
  }, [containerRef, active, lockScroll])
}
