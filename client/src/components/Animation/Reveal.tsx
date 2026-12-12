import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

// Đặt tại src/components/Reveal.tsx
// Bọc một khối: khi cuộn tới nó hiện ra (dùng class .reveal trong index.css).
// Các con bên trong có thể dùng .row-in / .grow-x / .grow-y vì wrapper có data-seen.
export function Reveal({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode
  className?: string
  delay?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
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
      { threshold: 0.1, rootMargin: '0px 0px -6% 0px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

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