import type { ReactNode } from 'react'
import { BADGE_TONES, type BadgeTone } from '../../utils/badge'

export type { BadgeTone }

interface Props {
  tone?: BadgeTone
  /**
   * Dùng khi màu đến từ map có sẵn (vd PROJECT_STATUS[x].className).
   * Nếu không truyền tone thì chỉ áp className này.
   */
  className?: string
  children: ReactNode
}

export function Badge({ tone, className = '', children }: Props) {
  const toneClass = tone ? BADGE_TONES[tone] : className ? '' : BADGE_TONES.neutral
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneClass} ${className}`}
    >
      {children}
    </span>
  )
}