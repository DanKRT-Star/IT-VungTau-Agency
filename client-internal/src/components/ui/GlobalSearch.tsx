import {
  Building2,
  CornerDownLeft,
  FolderKanban,
  Loader2,
  Moon,
  Package,
  ReceiptText,
  Search,
  SquareKanban,
  Sun,
  Tag,
  TicketCheck,
  User,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { NAV_ITEMS } from '../../configs/nav'
import { usePermissions } from '../../hooks/usePermissions'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import { useTheme } from '../../hooks/useTheme'
import {
  EMPTY_GLOBAL_SEARCH,
  searchService,
  type GlobalSearchResponse,
} from '../../services/searchService'
import { useMobileComposerStore } from '../../stores/useMobileComposerStore'
import { useMobileSearchStore } from '../../stores/useMobileSearchStore'
import { INVOICE_STATUS_LABELS } from '../../types/invoice'
import { formatVND } from '../../utils/format'
import { PERM } from '../../utils/permissions'
import { getRoleLabel } from '../../utils/roleLabel'

interface SearchOption {
  id: string
  group: string
  label: string
  subtitle?: string
  meta?: string
  icon: typeof Search
  onSelect: () => void
}

const normalizeVi = (value: string) =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')

interface GlobalSearchPanelProps {
  onClose: () => void
  liquid?: boolean
}

export function GlobalSearchPanel({ onClose, liquid = false }: GlobalSearchPanelProps) {
  const navigate = useNavigate()
  const { hasAny, has } = usePermissions()
  const { theme, toggleTheme } = useTheme()

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<GlobalSearchResponse>(EMPTY_GLOBAL_SEARCH)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const activeItemRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      inputRef.current?.focus()
    }, liquid ? 180 : 10)
    return () => window.clearTimeout(timer)
  }, [liquid])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) return

    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setError(null)
      try {
        const data = await searchService.search(trimmed, controller.signal)
        if (!controller.signal.aborted) {
          setResults(data)
          setActiveIndex(0)
        }
      } catch {
        if (!controller.signal.aborted) {
          setError('Không thể tìm kiếm lúc này. Vui lòng thử lại.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }, 250)

    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query])

  const go = useCallback(
    (link: string) => {
      onClose()
      navigate(link)
    },
    [onClose, navigate]
  )

  const pageOptions = useMemo<SearchOption[]>(() => {
    const items: SearchOption[] = NAV_ITEMS.filter(
      (item) => !item.permissions || hasAny(...item.permissions)
    ).map((item) => ({
      id: `page:${item.to}`,
      group: 'Trang & Điều hướng',
      label: item.label,
      subtitle: item.to,
      icon: item.icon,
      onSelect: () => go(item.to),
    }))

    if (has(PERM.serviceView)) {
      items.push({
        id: 'page:/services/price-list',
        group: 'Trang & Điều hướng',
        label: 'Bảng giá tổng hợp',
        subtitle: '/services/price-list',
        icon: Tag,
        onSelect: () => go('/services/price-list'),
      })
    }

    items.push({
      id: 'page:/personal',
      group: 'Trang & Điều hướng',
      label: 'Trang cá nhân',
      subtitle: '/personal',
      icon: User,
      onSelect: () => go('/personal'),
    })

    items.push({
      id: 'action:toggle-theme',
      group: 'Thao tác nhanh',
      label: theme === 'light' ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng',
      subtitle: 'Đổi màu nền toàn hệ thống',
      icon: theme === 'light' ? Moon : Sun,
      onSelect: () => {
        toggleTheme()
        onClose()
      },
    })

    const needle = normalizeVi(query.trim())
    if (!needle) return items
    return items.filter(
      (item) =>
        normalizeVi(item.label).includes(needle) ||
        normalizeVi(item.subtitle || '').includes(needle)
    )
  }, [hasAny, has, go, query, theme, toggleTheme, onClose])

  const recordOptions = useMemo<SearchOption[]>(() => {
    if (query.trim().length < 2) return []
    const list: SearchOption[] = []

    for (const c of results.customers) {
      list.push({
        id: `customer:${c._id}`,
        group: 'Khách hàng',
        label: c.fullName,
        subtitle: [c.phone, c.username ? `@${c.username}` : ''].filter(Boolean).join(' · '),
        meta: c.customerType === 'business' ? 'Doanh nghiệp' : 'Cá nhân',
        icon: Users,
        onSelect: () => go(c.link),
      })
    }
    for (const p of results.projects) {
      list.push({
        id: `project:${p._id}`,
        group: 'Dự án',
        label: p.projectName,
        subtitle: p.customerName || undefined,
        meta: p.status === 'DRAFT' ? 'Chờ thanh toán' : p.status,
        icon: FolderKanban,
        onSelect: () => go(p.link),
      })
    }
    for (const inv of results.invoices) {
      list.push({
        id: `invoice:${inv._id}`,
        group: 'Hóa đơn',
        label: inv.invoiceNumber,
        subtitle: [inv.projectName, inv.customerName].filter(Boolean).join(' · '),
        meta: `${formatVND(inv.total)} · ${
          INVOICE_STATUS_LABELS[inv.paymentStatus as keyof typeof INVOICE_STATUS_LABELS] ||
          inv.paymentStatus
        }`,
        icon: ReceiptText,
        onSelect: () => go(inv.link),
      })
    }
    for (const t of results.tickets) {
      list.push({
        id: `ticket:${t._id}`,
        group: 'Ticket & Yêu cầu',
        label: `${t.ticketNumber} — ${t.title}`,
        meta: t.status,
        icon: TicketCheck,
        onSelect: () => go(t.link),
      })
    }
    for (const ws of results.workspaces) {
      list.push({
        id: `workspace:${ws._id}`,
        group: 'Workspace',
        label: ws.name,
        subtitle: ws.description || undefined,
        icon: SquareKanban,
        onSelect: () => go(ws.link),
      })
    }
    for (const pkg of results.packages) {
      list.push({
        id: `package:${pkg._id}`,
        group: 'Gói dịch vụ',
        label: pkg.packageName,
        subtitle: pkg.serviceName,
        meta: formatVND(pkg.sellingPrice),
        icon: Package,
        onSelect: () => go(pkg.link),
      })
    }
    for (const v of results.vendors) {
      list.push({
        id: `vendor:${v._id}`,
        group: 'Nhà cung cấp',
        label: v.name,
        subtitle: v.taxCode ? `MST: ${v.taxCode}` : undefined,
        icon: Building2,
        onSelect: () => go(v.link),
      })
    }
    for (const u of results.staff) {
      list.push({
        id: `staff:${u._id}`,
        group: 'Nhân sự',
        label: u.displayName,
        subtitle: `@${u.username}`,
        meta: getRoleLabel(u.role),
        icon: UserPlus,
        onSelect: () => go(u.link),
      })
    }

    return list
  }, [query, results, go])

  const allOptions = useMemo(() => [...pageOptions, ...recordOptions], [pageOptions, recordOptions])
  const safeActiveIndex =
    allOptions.length === 0 ? 0 : Math.min(activeIndex, allOptions.length - 1)

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: 'nearest' })
  }, [safeActiveIndex])

  const handleInputChange = (value: string) => {
    setQuery(value)
    setActiveIndex(0)
    if (value.trim().length < 2) {
      setResults(EMPTY_GLOBAL_SEARCH)
      setLoading(false)
      setError(null)
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (allOptions.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((i) => (i + 1) % allOptions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((i) => (i - 1 + allOptions.length) % allOptions.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      allOptions[safeActiveIndex]?.onSelect()
    }
  }

  const grouped = useMemo(() => {
    const groups: { name: string; items: { option: SearchOption; index: number }[] }[] = []
    const byName = new Map<
      string,
      { name: string; items: { option: SearchOption; index: number }[] }
    >()
    allOptions.forEach((option, index) => {
      let bucket = byName.get(option.group)
      if (!bucket) {
        bucket = { name: option.group, items: [] }
        byName.set(option.group, bucket)
        groups.push(bucket)
      }
      bucket.items.push({ option, index })
    })
    return groups
  }, [allOptions])

  const inputRow = liquid ? (
    <div className="shrink-0 border-b border-line p-3 pb-2.5">
      <div className="flex h-11 items-center gap-2 rounded-full border border-(--composer-field-border) bg-(--composer-field-bg) px-3.5 shadow-sm backdrop-blur-md">
        <Search className="size-4 shrink-0 text-primary" aria-hidden />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => handleInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Tìm khách hàng, dự án, hóa đơn, ticket..."
          className="min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-muted"
        />
        {loading && <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />}
        <button
          type="button"
          onClick={onClose}
          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface/65 text-fg-muted transition-colors hover:bg-surface hover:text-fg"
          aria-label="Đóng tìm kiếm"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  ) : (
    <div className="flex shrink-0 items-center gap-2.5 border-b border-line px-4 py-3">
      <Search className="size-4 shrink-0 text-primary" aria-hidden />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => handleInputChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Tìm khách hàng, dự án, hóa đơn, ticket..."
        className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-muted"
      />
      {loading && <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />}
      <button
        type="button"
        onClick={onClose}
        className="rounded-full p-1.5 text-fg-muted transition-colors hover:bg-hover hover:text-fg"
        aria-label="Đóng tìm kiếm"
      >
        <X className="size-4" />
      </button>
    </div>
  )

  const resultsPane = (
    <div className="min-h-0 flex-1 overflow-y-auto p-2">
      {error && <div className="alert-error mx-2 my-1 py-2 text-xs">{error}</div>}

      {grouped.length === 0 ? (
        <p className="px-3 py-8 text-center text-sm text-fg-muted">
          {loading
            ? 'Đang tìm kiếm...'
            : query.trim().length < 2
              ? 'Nhập ít nhất 2 ký tự để tìm khách hàng, dự án, hóa đơn, ticket...'
              : 'Không tìm thấy kết quả phù hợp.'}
        </p>
      ) : (
        <div className="space-y-3">
          {grouped.map((group) => (
            <div key={group.name}>
              <p className="px-2.5 py-1 text-[11px] font-semibold tracking-wider text-fg-muted uppercase">
                {group.name}
              </p>
              <div className="space-y-0.5">
                {group.items.map(({ option, index }) => {
                  const Icon = option.icon
                  const isActive = index === safeActiveIndex
                  return (
                    <button
                      key={option.id}
                      ref={isActive ? activeItemRef : null}
                      type="button"
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={option.onSelect}
                      className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors ${
                        isActive
                          ? liquid
                            ? 'bg-surface/75 text-fg shadow-xs'
                            : 'bg-primary/12 text-fg'
                          : liquid
                            ? 'text-fg hover:bg-surface/45'
                            : 'text-fg-soft hover:bg-hover hover:text-fg'
                      }`}
                    >
                      <Icon
                        className={`size-4 shrink-0 ${
                          isActive ? 'text-primary' : 'text-fg-muted'
                        }`}
                        aria-hidden
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{option.label}</div>
                        {option.subtitle && (
                          <div className="truncate text-xs text-fg-muted">{option.subtitle}</div>
                        )}
                      </div>
                      {option.meta && (
                        <span className="hidden shrink-0 rounded-md border border-line bg-subtle px-2 py-0.5 text-[11px] text-fg-muted sm:inline">
                          {option.meta}
                        </span>
                      )}
                      {isActive && !liquid && (
                        <CornerDownLeft className="size-3.5 shrink-0 text-primary" aria-hidden />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      {inputRow}
      {resultsPane}
      {!liquid && (
        <div className="flex shrink-0 items-center justify-between border-t border-line bg-subtle/40 px-4 py-2 text-[11px] text-fg-muted">
          <span>↑ ↓ di chuyển · Enter mở · Esc đóng</span>
          <span>Chỉ hiển thị dữ liệu trong phạm vi quyền của bạn</span>
        </div>
      )}
    </div>
  )
}

export function GlobalSearch() {
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const toggleMobile = useMobileSearchStore((s) => s.toggleSearch)

  const openPalette = useCallback(() => setOpen(true), [])
  const closePalette = useCallback(() => setOpen(false), [])

  useDialogFocus(dialogRef, open)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const isMobile = window.matchMedia('(max-width: 767px)').matches
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (isMobile) {
          // Không mở tìm kiếm ngầm phía sau thanh nhập chat mobile
          if (useMobileComposerStore.getState().composer) return
          toggleMobile()
        } else {
          setOpen((prev) => !prev)
        }
      } else if (e.key === 'Escape' && open) {
        e.preventDefault()
        closePalette()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, toggleMobile, closePalette])

  return (
    <>
      <button
        type="button"
        onClick={openPalette}
        className="btn btn-ghost hidden h-9 w-full max-w-64 justify-between gap-2 px-3 text-xs font-normal text-fg-muted md:inline-flex lg:max-w-xs"
        aria-label="Tìm kiếm nhanh (Ctrl+K)"
        title="Tìm kiếm nhanh (Ctrl+K)"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Search className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">Tìm nhanh...</span>
        </span>
        <kbd className="shrink-0 rounded border border-line bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-fg-muted">
          Ctrl K
        </kbd>
      </button>

      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tìm kiếm nhanh"
            className="fixed inset-0 z-50 flex items-start justify-center bg-overlay/65 px-4 pt-16 pb-6 backdrop-blur-sm sm:pt-24"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) closePalette()
            }}
          >
            <div
              ref={dialogRef}
              tabIndex={-1}
              className="modal-panel surface flex max-h-[min(75dvh,560px)] w-full max-w-xl flex-col overflow-hidden border-line-strong shadow-2xl"
            >
              <GlobalSearchPanel onClose={closePalette} />
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
