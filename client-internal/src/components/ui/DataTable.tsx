import { Eye, Pencil, Trash2, LockOpen, Lock, KeyRound, Inbox, Save, RefreshCw, RotateCcw } from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type MouseEventHandler,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'

type Align = 'left' | 'center' | 'right'

const ALIGN: Record<Align, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
}

export interface TableColumn {
  label: ReactNode
  /** left: chữ · right: số tiền và cột Thao tác · center: hầu như không cần */
  align?: Align
  className?: string
}

/* ------------------------------------------------------------------ */
/* Context nội bộ để đồng bộ cột STT giữa header, row và empty/loading */
/* ------------------------------------------------------------------ */
interface DataTableContextValue {
  showIndex: boolean
  startIndex: number
}

const DataTableContext = createContext<DataTableContextValue>({
  showIndex: false,
  startIndex: 1,
})

/* ------------------------------------------------------------------ */
/* Khung bảng: bo góc, header, cỡ chữ và padding thống nhất            */
/* ------------------------------------------------------------------ */
export function DataTable({
  columns,
  children,
  minWidth,
  showIndex = true,
  startIndex = 1,
  indexLabel = 'STT',
}: {
  columns: TableColumn[]
  children: ReactNode
  /** Class Tailwind, vd "min-w-225" để bảng cuộn ngang trên màn hình nhỏ */
  minWidth?: string
  /** Tự động thêm cột số thứ tự ở đầu bảng */
  showIndex?: boolean
  /** Số bắt đầu của STT (dùng khi phân trang: (page - 1) * pageSize + 1) */
  startIndex?: number
  /** Tiêu đề cột STT */
  indexLabel?: ReactNode
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const tableRef = useRef<HTMLTableElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    const syncOverflow = () => {
      const hasRightOverflow = el.scrollWidth - el.clientWidth - el.scrollLeft > 1
      if (hasRightOverflow) {
        el.dataset.overflowRight = 'true'
      } else {
        delete el.dataset.overflowRight
      }
    }

    syncOverflow()
    el.addEventListener('scroll', syncOverflow, { passive: true })
    const ro = new ResizeObserver(syncOverflow)
    ro.observe(el)
    if (tableRef.current) ro.observe(tableRef.current)

    return () => {
      el.removeEventListener('scroll', syncOverflow)
      ro.disconnect()
    }
  }, [])

  return (
    <DataTableContext.Provider value={{ showIndex, startIndex }}>
      <div ref={scrollRef} className="surface table-container overflow-x-auto">
        <table ref={tableRef} className={`w-full text-left text-sm ${minWidth ?? ''}`}>
          <thead className="table-head">
            <tr>
              {showIndex && (
                <th className="w-14 px-4 py-3 text-center font-medium">{indexLabel}</th>
              )}
              {columns.map((col, i) => (
                <th
                  key={i}
                  className={`px-4 py-3 font-medium ${ALIGN[col.align ?? 'left']} ${col.className ?? ''}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="table-body">{children}</tbody>
        </table>
      </div>
    </DataTableContext.Provider>
  )
}

/** Hàng dữ liệu. Truyền index để có hiệu ứng hiện so le và tự đánh STT. */
export function Tr({
  index,
  className = '',
  onClick,
  children,
}: {
  index?: number
  className?: string
  onClick?: MouseEventHandler<HTMLTableRowElement>
  children: ReactNode
}) {
  const { showIndex, startIndex } = useContext(DataTableContext)
  const style =
    index === undefined ? undefined : ({ '--i': Math.min(index, 10) } as CSSProperties)

  return (
    <tr
      style={style}
      onClick={onClick}
      className={`${index === undefined ? '' : 'row-in '}data-table-row ${className}`}
    >
      {showIndex && (
        <Td align="center" className="w-14 tabular-nums text-fg-muted">
          {index !== undefined ? startIndex + index : '-'}
        </Td>
      )}
      {children}
    </tr>
  )
}

export function Td({
  align = 'left',
  colSpan,
  className = '',
  children,
}: {
  align?: Align
  colSpan?: number
  className?: string
  children?: ReactNode
}) {
  return (
    <td colSpan={colSpan} className={`px-4 py-3 ${ALIGN[align]} ${className}`}>
      {children}
    </td>
  )
}

export function TableLoadingRow({
  colSpan,
  label = 'Đang tải...',
  rows = 4,
}: {
  colSpan: number
  label?: string
  rows?: number
}) {
  const { showIndex } = useContext(DataTableContext)
  return (
    <tr>
      <td colSpan={colSpan + (showIndex ? 1 : 0)} className="p-4">
        <div className="space-y-2" role="status" aria-label={label}>
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="shimmer h-11 rounded-lg" />
          ))}
        </div>
      </td>
    </tr>
  )
}

export function TableEmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  const { showIndex } = useContext(DataTableContext)
  return (
    <tr>
      <td
        colSpan={colSpan + (showIndex ? 1 : 0)}
        className="px-4 py-10 text-center text-sm text-fg-muted"
      >
        <Inbox className="mx-auto mb-2 size-6 opacity-60" aria-hidden />
        {children}
      </td>
    </tr>
  )
}

/* ------------------------------------------------------------------ */
/* Ô thường gặp                                                        */
/* ------------------------------------------------------------------ */

/** Avatar chữ cái đầu + tên (link nếu có `to`) + dòng phụ */
export function AvatarCell({
  name,
  to,
  subtitle,
  muted = false,
}: {
  name: string
  to?: string
  subtitle?: ReactNode
  muted?: boolean
}) {
  const titleClass = `font-medium transition-colors hover:text-success ${
    muted ? 'text-fg-soft' : 'text-fg'
  }`
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden="true"
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-semibold ${
          muted ? 'bg-hover text-fg-muted' : 'bg-success/10 text-success'
        }`}
      >
        {name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0">
        {to ? (
          <Link to={to} className={titleClass}>
            {name}
          </Link>
        ) : (
          <span className={titleClass}>{name}</span>
        )}
        {subtitle && <div className="mt-0.5 text-xs text-fg-muted">{subtitle}</div>}
      </div>
    </div>
  )
}

/** SĐT + Email xếp dọc */
export function ContactCell({ phone, email }: { phone?: string | null; email?: string | null }) {
  return (
    <div className="flex flex-col gap-0.5 text-xs text-fg-soft">
      <div>
        <span>SĐT:</span> <span className="tabular-nums">{phone || '-'}</span>
      </div>
      <div>
        <span>Email:</span> <span>{email || '-'}</span>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Nút trong bảng: chỉ có 4 loại, luôn đặt trong <RowActions>          */
/*   detail  → xem chi tiết (xanh chủ đạo)                             */
/*   edit    → sửa (soft)                                              */
/*   danger  → xóa / khóa                                              */
/*   success → mở khóa / kích hoạt                                     */
/* ------------------------------------------------------------------ */
export type RowButtonKind = 'detail' | 'edit' | 'danger' | 'success'

const ROW_BUTTON: Record<RowButtonKind, string> = {
  detail: 'btn btn-primary',
  edit: 'btn btn-edit',
  danger: 'btn btn-danger',
  success: 'btn bg-success/10 text-success hover:bg-success/20',
}

interface RowButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className'> {
  kind: RowButtonKind
  /** Có `to` thì render <Link> thay vì <button> */
  to?: string
}

const ROW_ICON = { detail: Eye, edit: Pencil, danger: Trash2, success: LockOpen }

function rowContent(kind: RowButtonKind, children: ReactNode) {
  const text = typeof children === 'string' ? children.toLowerCase() : ''
  const Icon = text.includes('mật khẩu')
    ? KeyRound
    : text.includes('bỏ hủy') || text.includes('bỏ huỷ')
      ? RotateCcw
      : text.includes('gia hạn')
        ? RefreshCw
        : text.includes('lưu')
          ? Save
          : kind === 'danger' && /kh[óo]a|khoá/.test(text)
            ? Lock
            : ROW_ICON[kind]
  return (
    <>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="max-sm:sr-only">{children}</span>
    </>
  )
}

export function RowButton({ kind, to, type = 'button', children, ...props }: RowButtonProps) {
  if (to) {
    return (
      <Link to={to} className={ROW_BUTTON[kind]} aria-label={props['aria-label']}>
        {rowContent(kind, children)}
      </Link>
    )
  }
  return (
    <button type={type} className={ROW_BUTTON[kind]} {...props}>
      {rowContent(kind, children)}
    </button>
  )
}

/** Cột Thao tác: luôn căn phải, thứ tự: Chi tiết → Sửa → Xóa/Khóa */
export function RowActions({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-start gap-2">{children}</div>
}