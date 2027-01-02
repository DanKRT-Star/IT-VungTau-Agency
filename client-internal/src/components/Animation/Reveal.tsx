import { type CSSProperties, type ReactNode } from 'react'
import { useInView } from '../../hooks/useInView'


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