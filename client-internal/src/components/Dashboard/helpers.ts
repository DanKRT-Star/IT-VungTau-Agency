import type { CSSProperties } from 'react'
import { formatVND } from '../../utils/format'

export const pct = (v: number | null | undefined) => (v == null ? '—' : `${v}%`)
export const pctFmt = (n: number) => `${Math.round(n * 10) / 10}%`
export const vndFmt = (n: number) => formatVND(Math.round(n))
// Số nguyên cho CountUp (đang chạy nên giá trị trung gian là số lẻ)
export const intFmt = (n: number) => String(Math.round(n))

// 1.250.000.000 -> "1,25 tỷ", 45.000.000 -> "45 tr"
export const compact = (v: number) => {
  const abs = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2).replace(/\.?0+$/, '')} tỷ`
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1).replace(/\.0$/, '')} tr`
  if (abs >= 1e3) return `${Math.round(abs / 1e3)}k`
  return `${v}`
}

// Biến CSS --i dùng để so le animation (giới hạn để danh sách dài không chờ quá lâu)
export const idx = (i: number) => ({ '--i': Math.min(i, 10) }) as CSSProperties

export const th = 'pb-2 text-[11px] font-medium text-fg-muted'
export const rowCls = 'row-in data-table-row'