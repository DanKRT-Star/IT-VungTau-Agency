import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useInView } from '../../hooks/useInView'

export { Reveal } from '../Animation/Reveal'

// Số chạy từ giá trị hiện tại tới target khi `active`
function useCountUp(target: number, active: boolean, duration = 1000) {
  const [val, setVal] = useState(0)
  const from = useRef(0)

  useEffect(() => {
    if (!active) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const begin = from.current
    const start = performance.now()
    let raf = 0

    const tick = (now: number) => {
      const t = reduce ? 1 : Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      const v = t === 1 ? target : begin + (target - begin) * eased
      from.current = v
      setVal(v)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, active, duration])

  return val
}

export function CountUp({
  value,
  format,
}: {
  value: number | null | undefined
  format: (n: number) => string
}) {
  const [ref, seen] = useInView<HTMLSpanElement>(0.3)
  const valid = typeof value === 'number' && Number.isFinite(value)
  const shown = useCountUp(valid ? value : 0, seen && valid)
  return <span ref={ref}>{valid ? format(shown) : '—'}</span>
}

// Chỉ mount children khi đã cuộn tới => animation lúc mount của Recharts chạy đúng lúc người dùng nhìn thấy.
// minHeight = chiều cao chart để layout không bị giật.
export function InView({
  children,
  minHeight,
  threshold = 0.25,
}: {
  children: ReactNode
  minHeight: number
  threshold?: number
}) {
  const [ref, seen] = useInView<HTMLDivElement>(threshold)
  return (
    <div ref={ref} style={{ minHeight }}>
      {seen ? children : null}
    </div>
  )
}