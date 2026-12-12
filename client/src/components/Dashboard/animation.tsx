import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/* Nếu dự án đã có sẵn các hook/animation này ở file khác, xóa file này và đổi nội dung thành:
 *   export { CountUp, Reveal, InView } from '<đường dẫn file cũ>'
 * Các component Dashboard chỉ import CountUp và Reveal từ './animation'. */

// Trả về seen = true khi phần tử đã cuộn vào màn hình (chỉ kích hoạt 1 lần)
function useInView<T extends HTMLElement>(threshold = 0.15) {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true)
          io.disconnect()
        }
      },
      { threshold, rootMargin: '0px 0px -6% 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [threshold])

  return [ref, seen] as const
}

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
  const shown = useCountUp(value ?? 0, seen && value != null)
  return <span ref={ref}>{value == null ? '—' : format(shown)}</span>
}

// Hiện ra khi cuộn tới. Các con có thể dùng .grow-y / .grow-x / .row-in / .draw
export function Reveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode
  className?: string
  delay?: number
}) {
  const [ref, seen] = useInView<HTMLDivElement>()
  return (
    <div
      ref={ref}
      data-seen={seen}
      className={`reveal ${className}`}
      style={{ '--d': `${delay}ms` } as CSSProperties}
    >
      {children}
    </div>
  )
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