import { BarChart3, Download as IconDownload, SlidersHorizontal } from 'lucide-react'
import { Badge } from '../ui/Badge'
import type {
  DevKpiMetrics,
  KpiComponent,
  KpiSection,
  PmKpiMetrics,
  StaffKpi,
} from '../../types/kpi'
import { formatVND } from '../../utils/format'
import type { KpiPreset } from '../../utils/staffKpi'
import { PROJECT_STATUS_LABEL } from '../../utils/workspace'
import { KpiPeriodControls } from './KpiPeriodControls'

interface Props {
  kpi: StaffKpi | null
  loading: boolean
  preset: KpiPreset
  onPresetChange: (preset: KpiPreset) => void
  customFrom: string
  customTo: string
  onCustomFromChange: (value: string) => void
  onCustomToChange: (value: string) => void
  rangeError: string | null
  title?: string
  error?: string | null
  onExport?: () => void
  exporting?: boolean
  onCloseMonth?: () => void
  closing?: boolean
  onOpenConfig?: () => void
}

const pct = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`)

const scoreClass = (score: number | null) => {
  if (score === null) return 'text-fg-muted'
  if (score >= 80) return 'text-success'
  if (score >= 50) return 'text-warning'
  return 'text-danger'
}

const isV2 = (kpi: StaffKpi): kpi is Extract<StaffKpi, { schemaVersion: 2 }> =>
  kpi.schemaVersion === 2 && Array.isArray(kpi.sections)

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-line/70 bg-surface/60 p-3.5">
      <p className="text-xs text-fg-muted">{label}</p>
      <p className="mt-1.5 text-base font-semibold text-fg tabular-nums sm:text-lg">{value}</p>
      {hint && <p className="mt-1 text-xs text-fg-muted">{hint}</p>}
    </div>
  )
}

function ComponentRow({ item }: { item: KpiComponent }) {
  const zeroWeight = item.weight === 0
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium text-fg">
          {item.label}{' '}
          <span className="text-xs font-normal text-fg-muted">
            {zeroWeight ? '(chỉ hiển thị · trọng số 0)' : `(trọng số ${item.weight})`}
          </span>
        </span>
        <span className="tabular-nums text-fg-soft">{pct(item.value)}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-hover">
        <div
          className={`h-full rounded-full transition-all duration-200 ${zeroWeight ? 'bg-fg-muted/50' : 'bg-success'}`}
          style={{ width: `${Math.round((item.value ?? 0) * 100)}%` }}
        />
      </div>
      <p className="text-xs text-fg-muted">
        {item.value === null ? 'Chưa có dữ liệu trong kỳ nên không tính vào điểm. ' : ''}
        {item.detail}
      </p>
    </div>
  )
}

function SectionTiles({ section }: { section: KpiSection }) {
  switch (section.key) {
    case 'execution': {
      const m = section.metrics
      return (
        <>
          <Tile
            label="Thẻ hoàn thành"
            value={String(m.cardsDone)}
            hint={`${m.cardsDoneCount} thẻ · ${m.effortHours}h ước lượng`}
          />
          <Tile label="Task hoàn thành" value={String(m.tasksDone)} />
          <Tile
            label="Đúng hạn"
            value={pct(m.onTimeRate)}
            hint={m.withDeadline ? `${m.onTime}/${m.withDeadline} thẻ có deadline` : 'Chưa có deadline'}
          />
          <Tile label="Đang trễ hạn" value={String(m.overdueOpen)} hint="Thẻ mở đã quá deadline" />
          <Tile label="Đang làm" value={`${m.openCards} thẻ`} hint={`${m.openTasks} task chưa xong`} />
          <Tile
            label="Xử lý trung vị"
            value={m.medianCycleDays === null ? '—' : `${m.medianCycleDays} ngày`}
          />
          <Tile label="Bình luận" value={String(m.comments)} />
        </>
      )
    }
    case 'attendance': {
      const m = section.metrics
      return (
        <>
          <Tile label="Thời gian online" value={`${m.onlineHours}h`} />
          <Tile
            label="Ngày có hoạt động"
            value={`${m.activeDays}/${m.workingDays}`}
            hint={`Tối thiểu ${m.minMinutes} phút / ngày`}
          />
        </>
      )
    }
    case 'workspace': {
      const m = section.metrics
      return (
        <>
          <Tile label="Workspace quản lý" value={String(m.workspaceCount)} />
          <Tile
            label="Tiến độ bảng"
            value={pct(m.progress)}
            hint={`${m.doneCards}/${m.totalCards} thẻ đã xong`}
          />
          <Tile
            label="Thẻ mở có vấn đề"
            value={`${m.overdueOpen} trễ hạn`}
            hint={`${m.unassignedOpen} chưa gán · ${m.staleOpen} để quên (>${m.staleCardDays} ngày)`}
          />
          <Tile label="Lập kế hoạch" value={pct(m.planningRate)} hint={`${m.noDeadlineOpen} thiếu deadline · ${m.noEstimateOpen} thiếu giờ`} />
          <Tile
            label="Sản lượng nhóm"
            value={`${m.teamCardsDone} thẻ`}
            hint={`${m.teamTasksDone} task hoàn thành`}
          />
        </>
      )
    }
    case 'project': {
      const m = section.metrics
      const s = m.byStatus
      return (
        <>
          <Tile
            label="Dự án phụ trách"
            value={String(m.projectsTotal)}
            hint={`${s.ACTIVE} đang chạy · ${s.COMPLETED} hoàn thành · ${s.PAUSED} tạm dừng · ${s.CANCELLED} đã hủy`}
          />
          <Tile
            label="Biến động trong kỳ"
            value={`${m.completed} xong`}
            hint={`${m.created} mới · ${m.paused} tạm dừng · ${m.cancelled} hủy`}
          />
          <Tile
            label="Bàn giao đúng hạn"
            value={pct(m.onTimeRate)}
            hint={
              m.completedWithDeadline
                ? `${m.onTimeProjects}/${m.completedWithDeadline} dự án có hạn`
                : 'Chưa có hạn bàn giao'
            }
          />
          <Tile
            label="Gia hạn / rời bỏ"
            value={`${m.renewals} / ${m.churn}`}
            hint={`Giữ chân ${pct(m.retentionRate)}`}
          />
        </>
      )
    }
    case 'ticket': {
      const m = section.metrics
      return (
        <>
          <Tile
            label="Ticket đang mở (phạm vi)"
            value={String(m.openInScope)}
            hint={`${m.staleInScope} quá ${m.staleTicketDays} ngày chưa cập nhật`}
          />
          <Tile label="Đã duyệt trong kỳ" value={String(m.reviewedByMe)} hint={`${m.rejectedByMe} từ chối`} />
          <Tile label="Đã hoàn thành" value={String(m.completedByMe)} />
          <Tile label="Phản hồi đã gửi" value={String(m.messagesByMe)} />
        </>
      )
    }
    case 'invoice': {
      const m = section.metrics
      return (
        <>
          <Tile
            label="Tỷ lệ thu trong kỳ"
            value={pct(m.collectionRate)}
            hint={`${m.paidCount}/${m.collectibleCount} HĐ · ${formatVND(m.paidAmount)}`}
          />
          <Tile
            label="Hóa đơn chờ thu hiện tại"
            value={String(m.outstandingCount)}
            hint={formatVND(m.outstandingAmount)}
          />
          <Tile
            label="Ticket thanh toán đang chờ"
            value={String(m.paymentTicketsOpen)}
            hint={`${m.paymentTicketsStale} quá ${m.staleTicketDays} ngày`}
          />
          {m.canVerifyPayments && (
            <Tile label="Ticket TT đã đối soát" value={String(m.paymentTicketsReviewedByMe)} />
          )}
        </>
      )
    }
    case 'customer': {
      const m = section.metrics
      return (
        <>
          <Tile label="Khách hàng phụ trách" value={String(m.assignedCustomers)} />
          <Tile
            label="Độ phủ portal"
            value={pct(m.portalCoverageRate)}
            hint={`${m.activePortalCustomers}/${m.assignedCustomers} khách đang bật`}
          />
          <Tile label="Khách mới tạo trong kỳ" value={String(m.newCustomersInPeriod)} />
          <Tile label="Tài khoản portal đã cấp" value={String(m.portalAccountsProvisioned)} />
        </>
      )
    }
    case 'satisfaction': {
      const m = section.metrics
      return (
        <>
          <Tile
            label="Điểm sao trung bình"
            value={m.avgStars === null ? '—' : `${m.avgStars}/5★`}
            hint={`${m.reviewCount} lượt đánh giá`}
          />
          <Tile
            label="Đánh giá thấp (≤ 2★)"
            value={String(m.lowCount)}
            hint={`Cần tối thiểu ${m.minReviewsForScore} lượt để tính điểm`}
          />
        </>
      )
    }
  }
}

function DevTiles({ m }: { m: DevKpiMetrics }) {
  return (
    <>
      <Tile label="Thẻ hoàn thành" value={String(m.cardsDone)} hint={`${m.cardsDoneCount} thẻ · ${m.effortHours}h ước lượng`} />
      <Tile label="Task hoàn thành" value={String(m.tasksDone)} />
      <Tile label="Đúng hạn" value={pct(m.onTimeRate)} hint={m.withDeadline ? `${m.onTime}/${m.withDeadline} thẻ có deadline` : 'Chưa có deadline'} />
      <Tile label="Đang trễ hạn" value={String(m.overdueOpen)} hint="Thẻ mở đã quá deadline" />
      <Tile label="Đang làm" value={`${m.openCards} thẻ`} hint={`${m.openTasks} task chưa xong`} />
      <Tile label="Thời gian online" value={`${m.onlineHours}h`} hint={`${m.activeDays}/${m.workingDays} ngày làm việc`} />
    </>
  )
}

function PmTiles({ m }: { m: PmKpiMetrics }) {
  const s = m.byStatus
  return (
    <>
      <Tile
        label="Dự án phụ trách"
        value={String(m.projectsTotal)}
        hint={`${s.ACTIVE} ${PROJECT_STATUS_LABEL.ACTIVE.toLowerCase()} · ${s.COMPLETED} hoàn thành · ${s.PAUSED} tạm dừng · ${s.CANCELLED} đã hủy`}
      />
      <Tile label="Biến động trong kỳ" value={`${m.completed} xong`} hint={`${m.created} mới · ${m.paused} tạm dừng · ${m.cancelled} hủy`} />
      <Tile label="Bàn giao đúng hạn" value={pct(m.onTimeRate)} hint={m.completedWithDeadline ? `${m.onTimeProjects}/${m.completedWithDeadline} dự án` : 'Chưa có hạn'} />
      <Tile label="Tiến độ bảng" value={pct(m.progress)} hint={`${m.doneCards}/${m.totalCards} thẻ xong`} />
      <Tile label="Sản lượng nhóm" value={`${m.teamCardsDone} thẻ`} hint={`${m.teamTasksDone} task hoàn thành`} />
      <Tile label="Gia hạn / rời bỏ" value={`${m.renewals} / ${m.churn}`} />
    </>
  )
}

export function StaffKpiSection({
  kpi,
  loading,
  preset,
  onPresetChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
  rangeError,
  title,
  error,
  onExport,
  exporting = false,
  onCloseMonth,
  closing = false,
  onOpenConfig,
}: Props) {
  return (
    <section className="surface space-y-5 p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4 text-success" aria-hidden />
            <h2 className="text-base font-semibold text-fg">
              {title ?? 'KPI theo nhóm quyền'}
            </h2>
          </div>
          <p className="mt-1 text-xs text-fg-muted">
            Điểm tổng là trung bình theo trọng số của các thành phần thuộc quyền được cấp và có dữ liệu trong kỳ.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2.5">
          <KpiPeriodControls
            preset={preset}
            onPresetChange={onPresetChange}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFromChange={onCustomFromChange}
            onCustomToChange={onCustomToChange}
          />
          {onOpenConfig && (
            <button
              type="button"
              onClick={onOpenConfig}
              className="btn btn-ghost h-10 gap-1.5 px-3.5 text-sm"
              title="Chỉnh trọng số KPI"
            >
              <SlidersHorizontal className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">Trọng số</span>
            </button>
          )}
          {onCloseMonth && kpi && (
            <button
              type="button"
              onClick={onCloseMonth}
              disabled={closing || loading}
              className="btn btn-soft h-10 px-4 text-sm"
            >
              {closing ? 'Đang chốt...' : kpi.closure ? 'Tính lại tháng' : 'Chốt tháng'}
            </button>
          )}
          {onExport && (
            <button
              type="button"
              onClick={onExport}
              disabled={exporting}
              className="btn btn-soft h-10 gap-1.5 px-4 text-sm"
              title={exporting ? 'Đang xuất...' : 'Xuất Excel'}
            >
              <IconDownload className="size-4 shrink-0" aria-hidden />
              <span className="max-sm:sr-only">{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
            </button>
          )}
        </div>
      </div>

      {kpi?.closure && (
        <p className="text-xs text-fg-muted">
          Số đã chốt lúc {new Date(kpi.closure.closedAt).toLocaleString('vi-VN')} bởi {kpi.closure.closedByName}
          {kpi.closure.reason ? ` (tính lại: ${kpi.closure.reason})` : ''}
        </p>
      )}

      {error && <p className="text-sm text-danger">{error}</p>}

      {rangeError ? (
        <p className="text-sm text-warning">{rangeError}</p>
      ) : !kpi && loading ? (
        <div className="shimmer h-40 rounded-xl" role="status" aria-label="Đang tải KPI" />
      ) : !kpi ? null : isV2(kpi) ? (
        <div className={loading ? 'space-y-4 opacity-60 transition-opacity' : 'space-y-4'}>
          <div className="grid gap-4 lg:grid-cols-[14rem_1fr]">
            <div className="flex flex-col items-center justify-center rounded-xl border border-line/70 bg-surface/60 p-5 text-center">
              <p className="text-xs text-fg-muted">Điểm KPI tổng</p>
              <p className={`mt-1 text-5xl font-bold tabular-nums ${scoreClass(kpi.score)}`}>
                {kpi.score === null ? '—' : kpi.score}
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                {kpi.score === null ? 'Chưa đủ dữ liệu trong kỳ' : 'trên thang 100'}
              </p>
              <span className="mt-3 rounded-full border border-line bg-subtle px-2.5 py-0.5 text-[11px] font-medium text-fg-soft">
                {kpi.sections.length} nhóm quyền áp dụng
              </span>
            </div>

            {kpi.sections.length === 0 ? (
              <div className="flex items-center justify-center rounded-xl border border-dashed border-line p-6 text-center text-sm text-fg-muted">
                Tài khoản chưa được gán quyền nào tạo chỉ số KPI và chưa có công việc phát sinh trong kỳ.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {kpi.sections.map((section) => (
                  <div
                    key={section.key}
                    className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface/60 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-fg">{section.label}</span>
                        {section.key === 'invoice' && (
                          <Badge tone={section.mode === 'action' ? 'success' : 'neutral'} size="sm">
                            {section.mode === 'action' ? 'Đối soát & duyệt' : 'Chỉ theo dõi'}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-fg-muted">
                        {section.components.length} tiêu chí
                      </p>
                    </div>
                    <span className={`shrink-0 text-xl font-bold tabular-nums ${scoreClass(section.score)}`}>
                      {section.score === null ? '—' : section.score}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            {kpi.sections.map((section) => (
              <div
                key={section.key}
                className="space-y-4 rounded-xl border border-line/70 bg-subtle/40 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-fg">{section.label}</h3>
                      {section.key === 'invoice' && (
                        <Badge tone={section.mode === 'action' ? 'success' : 'neutral'} size="sm">
                          {section.mode === 'action' ? 'Đối soát & duyệt' : 'Chỉ theo dõi'}
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-fg-muted">{section.description}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-fg-muted">Điểm nhóm</p>
                    <p className={`text-lg font-bold tabular-nums ${scoreClass(section.score)}`}>
                      {section.score === null ? '—' : `${section.score}/100`}
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  {section.components.map((item) => (
                    <ComponentRow key={item.key} item={item} />
                  ))}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                  <SectionTiles section={section} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className={loading ? 'space-y-4 opacity-60 transition-opacity' : 'space-y-4'}>
          <div className="grid gap-4 lg:grid-cols-[14rem_1fr]">
            <div className="flex flex-col items-center justify-center rounded-xl bg-surface/60 p-5 text-center">
              <p className="text-xs text-fg-muted">Điểm KPI (bản chốt cũ)</p>
              <p className={`mt-1 text-5xl font-bold tabular-nums ${scoreClass(kpi.score)}`}>
                {kpi.score === null ? '—' : kpi.score}
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                {kpi.score === null ? 'Chưa đủ dữ liệu trong kỳ' : 'trên thang 100'}
              </p>
            </div>
            <div className="space-y-4">
              {kpi.components.map((item) => (
                <ComponentRow key={item.key} item={item} />
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {kpi.role === 'pm' ? <PmTiles m={kpi.metrics} /> : <DevTiles m={kpi.metrics} />}
          </div>
        </div>
      )}
    </section>
  )
}
