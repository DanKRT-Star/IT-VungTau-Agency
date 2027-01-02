import { useEffect, useRef } from 'react'
import { useMobileCreateStore } from '../stores/useMobileCreateStore'

/** Đăng ký hành động tạo mới cho nút "+" trên bottom bar điện thoại của trang hiện tại */
export function useMobileCreateAction(
  label: string | null,
  onTrigger: (() => void) | null
) {
  const setAction = useMobileCreateStore((s) => s.setAction)
  const triggerRef = useRef(onTrigger)
  const hasTrigger = onTrigger !== null

  useEffect(() => {
    triggerRef.current = onTrigger
  }, [onTrigger])

  useEffect(() => {
    if (!label || !hasTrigger) {
      setAction(null)
      return
    }
    setAction({
      label,
      onTrigger: () => triggerRef.current?.(),
    })
    return () => setAction(null)
  }, [label, hasTrigger, setAction])
}
