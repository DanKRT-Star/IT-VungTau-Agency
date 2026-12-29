import { Download as IconDownload } from 'lucide-react'
import { BarChart3 } from 'lucide-react'
import type { DevKpiMetrics, KpiComponent, PmKpiMetrics, StaffKpi } from '../../types/kpi'
import type { KpiPreset } from '../../utils/staffKpi'
import { KpiPeriodControls } from './KpiPeriodControls'
import { PROJECT_STATUS_LABEL } from '../../utils/workspace'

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
  // Tiêu đề tùy chỉnh (mặc định: KPI + vai trò)
  title?: string
  error?: string | null
  // Có thì hiện nút "Xuất Excel"
  onExport?: () => void
  exporting?: boolean
  // Có thì hiện nút "Chốt tháng" / "Tính lại" (admin, kỳ là trọn một tháng đã kết thúc)
  onCloseMonth?: () => void
  closing?: boolean
}

const pct = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`)

const scoreClass = (score: number | null) => {
  if (score === null) return 'text-fg-muted'
  if (score >= 80) return 'text-success'
  if (score >= 50) return 'text-warning'
  return 'text-danger'
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-surface/60 p-4">
      <p className="text-xs text-fg-muted">{label}</p>
      <p className="mt-2 text-lg font-semibold text-fg">{value}</p>
      {hint && <p className="mt-1 text-xs text-fg-muted">{hint}</p>}
    </div>
  )
}

function ComponentRow({ item }: { item: KpiComponent }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-fg">
          {item.label} <span className="text-xs font-normal text-fg-muted">({item.weight}%)</span>
        </span>
        <span className="tabular-nums text-fg-soft">{pct(item.value)}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-hover">
        <div
          className="h-full rounded-full bg-success transition-all duration-200"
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

function DevTiles({ m }: { m: DevKpiMetrics }) {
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
        hint={m.withDeadline ? `${m.onTime}/${m.withDeadline} thẻ có deadline` : 'Chưa có thẻ có deadline'}
      />
      <Tile label="Đang trễ hạn" value={String(m.overdueOpen)} hint="Thẻ mở đã quá deadline" />
      <Tile
        label="Đang làm"
        value={`${m.openCards} thẻ`}
        hint={`${m.openTasks} task chưa xong`}
      />
      <Tile
        label="Thời gian xử lý thẻ (trung vị)"
        value={m.medianCycleDays === null ? '—' : `${m.medianCycleDays} ngày`}
        hint="Từ lúc tạo thẻ đến khi xong"
      />
      <Tile
        label="Thời gian online"
        value={`${m.onlineHours}h`}
        hint={`${m.activeDays}/${m.workingDays} ngày làm việc`}
      />
      <Tile label="Bình luận" value={String(m.comments)} />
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
            ? `${m.onTimeProjects}/${m.completedWithDeadline} dự án có hạn bàn giao`
            : 'Chưa có dự án có hạn bàn giao'
        }
      />
      <Tile
        label="Tiến độ bảng"
        value={pct(m.progress)}
        hint={`${m.doneCards}/${m.totalCards} thẻ xong (dự án đang hoạt động)`}
      />
      <Tile
        label="Thẻ đang mở có vấn đề"
        value={`${m.overdueOpen} trễ hạn`}
        hint={`${m.unassignedOpen} chưa gán · ${m.staleOpen} để quên · ${m.noDeadlineOpen} chưa deadline · ${m.noEstimateOpen} chưa ước lượng`}
      />
      <Tile
        label="Sản lượng nhóm trong kỳ"
        value={`${m.teamCardsDone} thẻ`}
        hint={`${m.teamTasksDone} task hoàn thành`}
      />
      <Tile label="Lập kế hoạch" value={pct(m.planningRate)} hint="Thẻ mở có đủ người, deadline, ước lượng" />
      <Tile
        label="Gia hạn / rời bỏ"
        value={`${m.renewals} / ${m.churn}`}
        hint="Gói có hạn rơi vào kỳ (churn đã loại gói gia hạn muộn)"
      />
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
}: Props) {
  return (
    <section className="surface space-y-4 p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="size-4 text-success" />
            <h2 className="text-base font-semibold text-fg">
              {title ?? `KPI ${kpi ? (kpi.role === 'pm' ? 'Project Manager' : 'Developer') : ''}`}
            </h2>
          </div>
          <p className="mt-1 text-xs text-fg-muted">
            Điểm là trung bình có trọng số của các thành phần có dữ liệu, chỉ mang tính tham khảo.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <KpiPeriodControls
            preset={preset}
            onPresetChange={onPresetChange}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFromChange={onCustomFromChange}
            onCustomToChange={onCustomToChange}
          />
          {onCloseMonth && kpi && (
            <button type="button" onClick={onCloseMonth} disabled={closing || loading} className="btn btn-soft h-10 px-4 text-sm">
              {closing ? 'Đang chốt...' : kpi.closure ? 'Tính lại tháng' : 'Chốt tháng'}
            </button>
          )}
          {onExport && (
            <button
              type="button"
              onClick={onExport}
              disabled={exporting}
              className="gap-1.5 btn btn-soft h-10 px-4 text-sm" title={exporting ? 'Đang xuất...' : 'Xuất Excel'}>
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
      ) : !kpi ? null : (
        <div className={loading ? 'space-y-4 opacity-60 transition-opacity' : 'space-y-4'}>
          <div className="grid gap-4 lg:grid-cols-[14rem_1fr]">
            <div className="flex flex-col items-center justify-center rounded-xl bg-surface/60 p-5 text-center">
              <p className="text-xs text-fg-muted">Điểm KPI</p>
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