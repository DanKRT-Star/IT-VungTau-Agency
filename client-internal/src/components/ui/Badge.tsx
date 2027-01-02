import type { ReactNode } from 'react'
import { BADGE_TONES, type BadgeTone } from '../../utils/badge'

export type { BadgeTone }
export type BadgeRounded = 'full' | 'lg' | 'md' | 'sm'
export type BadgeSize = 'md' | 'sm'

// Viết đủ tên class (không ghép chuỗi) để Tailwind nhận ra khi build
const ROUNDED: Record<BadgeRounded, string> = {
  full: 'rounded-full',
  lg: 'rounded-lg',
  md: 'rounded-md',
  sm: 'rounded-sm',
}

const SIZES: Record<BadgeSize, string> = {
  md: 'px-2.5 py-0.5',
  sm: 'px-1.5 py-0.5',
}

interface Props {
  tone?: BadgeTone
  /** Độ bo góc. Mặc định `full` (dạng viên thuốc). Không đặt rounded-* trong className. */
  rounded?: BadgeRounded
  /** Kích thước đệm (padding). Mặc định `md`. Không đặt class px, py trong className. */
  size?: BadgeSize
  /**
   * Dùng khi màu đến từ map có sẵn (vd PROJECT_STATUS[x].className).
   * Nếu không truyền tone thì chỉ áp className này.
   */
  className?: string
  children: ReactNode
}

export function Badge({ tone, rounded = 'full', size = 'md', className = '', children }: Props) {
  const toneClass = tone ? BADGE_TONES[tone] : className ? '' : BADGE_TONES.neutral
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap border text-xs font-medium ${ROUNDED[rounded]} ${SIZES[size]} ${toneClass} ${rounded === 'full' && size === 'md' ? 'gap-1.5 before:size-1.5 before:rounded-full before:bg-current' : ''} ${className}`}
    >
      {children}
    </span>
  )
}