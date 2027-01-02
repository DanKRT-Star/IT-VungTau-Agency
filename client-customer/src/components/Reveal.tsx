import type { CSSProperties, ReactNode } from 'react'
import { useInView } from '../hooks/useInView'

// Bọc một khối: khi cuộn tới sẽ hiện mượt mà (dùng class .reveal trong styles/motion.css).
// Các phần tử con có thể dùng .row-in / .grow-x vì wrapper có data-seen.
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
