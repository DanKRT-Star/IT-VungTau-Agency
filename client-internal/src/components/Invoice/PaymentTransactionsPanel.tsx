import { CheckCircle2, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  paymentService,
  type PaymentAvailability,
  type PaymentTransaction,
  type PaymentTransactionStatus,
} from '../../services/paymentService'
import { DEFAULT_PAGE_SIZE, type PaginationMeta } from '../../types/pagination'
import { getApiErrorMessage } from '../../utils/apiError'
import { formatTimestamp, formatVND } from '../../utils/format'
import { Badge, type BadgeTone } from '../ui/Badge'
import { FormModal } from '../ui/FormModal'
import { PaginationBar } from '../ui/PaginationBar'

const TX_STATUS_META: Record<PaymentTransactionStatus, { label: string; tone: BadgeTone }> = {
  MATCHED: { label: 'Đã khớp tự động', tone: 'success' },
  MISMATCH: { label: 'Lệch tiền / trạng thái', tone: 'warning' },
  UNMATCHED: { label: 'Không khớp mã', tone: 'danger' },
  ALREADY_PAID: { label: 'HĐ đã thu trước đó', tone: 'info' },
}

const getCurrentVnMonthKey = () => {
  const vn = new Date(Date.now() + 7 * 60 * 60 * 1000)
  return `${vn.getUTCFullYear()}-${String(vn.getUTCMonth() + 1).padStart(2, '0')}`
}

const EMPTY_PAGINATION: PaginationMeta = {
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  total: 0,
  totalPages: 1,
}

export function PaymentTransactionsPanel({ onOpenInvoice }: { onOpenInvoice?: (invoiceNumber: string) => void }) {
  const [availability, setAvailability] = useState<PaymentAvailability | null>(null)
  const [items, setItems] = useState<PaymentTransaction[]>([])
  const [pagination, setPagination] = useState<PaginationMeta>(EMPTY_PAGINATION)
  const [statusFilter, setStatusFilter] = useState('all')
  const [monthKey, setMonthKey] = useState(getCurrentVnMonthKey)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  const [resolvingTx, setResolvingTx] = useState<PaymentTransaction | null>(null)
  const [resolveNote, setResolveNote] = useState('')
  const [resolveSubmitting, setResolveSubmitting] = useState(false)
  const [resolveError, setResolveError] = useState<string | null>(null)

  const reload = useCallback(() => setRefreshTick((n) => n + 1), [])

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setError(null)
      try {
        const [statusRes, txRes] = await Promise.all([
          paymentService.fetchStatus(),
          paymentService.fetchTransactionsPage({
            page,
            pageSize: DEFAULT_PAGE_SIZE,
            ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
            ...(monthKey ? { monthKey } : {}),
          }),
        ])
        if (!active) return
        setAvailability(statusRes)
        setItems(txRes.data)
        setPagination(txRes.pagination ?? EMPTY_PAGINATION)
      } catch (err) {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được nhật ký giao dịch SePay'))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [page, statusFilter, monthKey, refreshTick])

  const submitResolve = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!resolvingTx) return
    const trimmed = resolveNote.trim()
    if (!trimmed) {
      setResolveError('Vui lòng nhập ghi chú đối soát.')
      return
    }
    setResolveSubmitting(true)
    setResolveError(null)
    try {
      await paymentService.resolveTransaction(resolvingTx._id, trimmed)
      toast.success('Đã đánh dấu đối soát giao dịch')
      setResolvingTx(null)
      setResolveNote('')
      reload()
    } catch (err) {
      setResolveError(getApiErrorMessage(err, 'Không cập nhật được trạng thái đối soát'))
    } finally {
      setResolveSubmitting(false)
    }
  }

  const quotaRatio =
    availability && availability.monthlyLimit > 0
      ? Math.min(100, Math.round((availability.monthlyUsed / availability.monthlyLimit) * 100))
      : 0

  return (
    <div className="space-y-5">
      {availability && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="surface space-y-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-fg-muted">
                Quota SePay tháng {availability.monthKey}
              </span>
              <Badge tone={availability.autoQrEnabled ? 'success' : 'warning'} size="sm">
                {availability.autoQrEnabled ? 'QR động: BẬT' : 'QR động: TẮT'}
              </Badge>
            </div>
            <div className="text-xl font-semibold text-fg tabular-nums">
              {availability.monthlyUsed} / {availability.monthlyLimit}{' '}
              <span className="text-xs font-normal text-fg-muted">giao dịch</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
              <div
                className={`h-full transition-all ${
                  quotaRatio >= 100
                    ? 'bg-danger'
                    : quotaRatio >= 80
                      ? 'bg-warning'
                      : 'bg-success'
                }`}
                style={{ width: `${quotaRatio}%` }}
              />
            </div>
            {availability.disabledReason && (
              <p className="text-xs text-warning">{availability.disabledReason}</p>
            )}
          </div>

          <div className="surface space-y-1 p-4 text-xs">
            <p className="text-fg-muted">Tài khoản VA nhận QR động (SePay)</p>
            {availability.dynamicBank ? (
              <>
                <p className="text-sm font-semibold text-fg">
                  {availability.dynamicBank.bankName} ·{' '}
                  <span className="font-mono">{availability.dynamicBank.accountNo}</span>
                </p>
                {availability.dynamicBank.accountName && (
                  <p className="text-fg-soft">{availability.dynamicBank.accountName}</p>
                )}
              </>
            ) : (
              <p className="text-warning">
                Chưa cấu hình SEPAY_API_KEY / SEPAY_VA_ACCOUNT_NO trên server.
              </p>
            )}
          </div>

          <div className="surface space-y-1 p-4 text-xs">
            <p className="text-fg-muted">Tài khoản QR tĩnh (dự phòng thủ công)</p>
            {availability.staticBank?.accountNo ? (
              <>
                <p className="text-sm font-semibold text-fg">
                  {availability.staticBank?.bankName || 'Ngân hàng'} ·{' '}
                  <span className="font-mono">{availability.staticBank.accountNo}</span>
                </p>
                {availability.staticBank?.accountName && (
                  <p className="text-fg-soft">{availability.staticBank.accountName}</p>
                )}
              </>
            ) : (
              <p className="text-fg-muted">
                Chưa cấu hình STATIC_BANK_NAME / STATIC_BANK_ACCOUNT_NO.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="surface flex flex-wrap items-end justify-between gap-3 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
            Tháng (giờ VN)
            <input
              type="month"
              value={monthKey}
              onChange={(e) => {
                setMonthKey(e.target.value)
                setPage(1)
              }}
              className="field h-10"
            />
          </label>
          <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
            Trạng thái đối soát
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value)
                setPage(1)
              }}
              className="field h-10 min-w-44"
            >
              <option value="all">Tất cả</option>
              <option value="MATCHED">Đã khớp tự động</option>
              <option value="MISMATCH">Lệch tiền / trạng thái</option>
              <option value="UNMATCHED">Không khớp mã</option>
              <option value="ALREADY_PAID">HĐ đã thu trước đó</option>
            </select>
          </label>
        </div>

        <button
          type="button"
          onClick={reload}
          disabled={loading}
          className="btn btn-ghost h-10 gap-1.5"
        >
          <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden />
          <span>Tải lại</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <div className="surface overflow-x-auto">
        <table className="w-full min-w-205 text-left text-sm">
          <thead className="table-head">
            <tr>
              <th className="px-4 py-3 font-medium">Thời gian</th>
              <th className="px-4 py-3 font-medium">Mã GD SePay</th>
              <th className="px-4 py-3 text-right font-medium">Số tiền</th>
              <th className="px-4 py-3 font-medium">Nội dung CK / Hóa đơn</th>
              <th className="px-4 py-3 font-medium">Trạng thái</th>
              <th className="px-4 py-3 text-right font-medium">Đối soát</th>
            </tr>
          </thead>
          <tbody className="table-body">
            {loading && items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-fg-muted">
                  Đang tải giao dịch...
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-fg-muted">
                  Chưa có giao dịch tiền vào từ SePay trong bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              items.map((tx) => {
                const meta = TX_STATUS_META[tx.status] ?? {
                  label: tx.status,
                  tone: 'neutral' as BadgeTone,
                }
                const ts = formatTimestamp(tx.transactionDate || tx.createdAt)
                const needsResolve = tx.status !== 'MATCHED' && !tx.resolvedAt
                return (
                  <tr key={tx._id} className="align-top">
                    <td className="px-4 py-3 text-xs whitespace-nowrap text-fg-muted tabular-nums">
                      <div>{ts.date}</div>
                      <div>{ts.time}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-fg">
                      <div>#{tx.providerTxId}</div>
                      {tx.referenceCode && (
                        <div className="text-fg-muted">Ref: {tx.referenceCode}</div>
                      )}
                      {(tx.subAccount || tx.accountNumber) && (
                        <div className="text-fg-muted">
                          VA: {tx.subAccount || tx.accountNumber}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-success tabular-nums">
                      +{formatVND(tx.transferAmount)}
                    </td>
                    <td className="max-w-sm px-4 py-3 text-xs">
                      <p className="wrap-break-word text-fg">{tx.content || '-'}</p>
                      {tx.invoiceNumber && (
                        <button
                          type="button"
                          onClick={() => onOpenInvoice?.(tx.invoiceNumber)}
                          className="mt-1 font-mono font-semibold text-primary hover:underline"
                        >
                          HĐ: {tx.invoiceNumber}
                        </button>
                      )}
                      {tx.note && <p className="mt-1 text-fg-muted">{tx.note}</p>}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={meta.tone} size="sm">
                        {meta.label}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right text-xs">
                      {tx.resolvedAt ? (
                        <div className="inline-flex flex-col items-end gap-0.5 text-success">
                          <span className="inline-flex items-center gap-1 font-medium">
                            <CheckCircle2 className="size-3.5" aria-hidden />
                            Đã đối soát
                          </span>
                          <span className="text-[11px] text-fg-muted">
                            {tx.resolvedBy?.displayName || 'Admin'}
                          </span>
                          {tx.resolveNote && (
                            <span className="max-w-44 truncate text-[11px] text-fg-muted" title={tx.resolveNote}>
                              {tx.resolveNote}
                            </span>
                          )}
                        </div>
                      ) : needsResolve ? (
                        <button
                          type="button"
                          onClick={() => {
                            setResolvingTx(tx)
                            setResolveNote('')
                            setResolveError(null)
                          }}
                          className="btn btn-ghost px-2.5 py-1 text-xs"
                        >
                          Đánh dấu đối soát
                        </button>
                      ) : (
                        <span className="text-fg-muted">-</span>
                      )}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <PaginationBar
        pagination={pagination}
        loading={loading}
        itemLabel="giao dịch"
        onPageChange={setPage}
      />

      {resolvingTx && (
        <FormModal
          title={`Đối soát giao dịch #${resolvingTx.providerTxId}`}
          description={`Số tiền: ${formatVND(resolvingTx.transferAmount)}. Ghi lại cách xử lý (đã xác nhận thủ công cho hóa đơn nào, hoặc đã hoàn tiền...).`}
          onClose={() => !resolveSubmitting && setResolvingTx(null)}
          busy={resolveSubmitting}
        >
          <form onSubmit={(e) => void submitResolve(e)} className="space-y-4">
            {resolveError && (
              <div role="alert" className="alert-error py-2 text-xs">
                {resolveError}
              </div>
            )}
            <label className="grid gap-1.5 text-xs font-medium text-fg-soft">
              Ghi chú đối soát *
              <textarea
                rows={3}
                required
                maxLength={500}
                value={resolveNote}
                onChange={(e) => setResolveNote(e.target.value)}
                placeholder="VD: Đã đối chiếu và đánh dấu PAID cho hóa đơn HD-202612-..."
                className="field"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={resolveSubmitting}
                onClick={() => setResolvingTx(null)}
                className="btn btn-ghost"
              >
                Hủy
              </button>
              <button type="submit" disabled={resolveSubmitting} className="btn btn-primary">
                {resolveSubmitting ? 'Đang lưu...' : 'Lưu đối soát'}
              </button>
            </div>
          </form>
        </FormModal>
      )}
    </div>
  )
}
