import { useEffect, useMemo, useState } from 'react'
import { usePermissions } from '../hooks/usePermissions'
import { getRangeKey, useStatsStore } from '../stores/useStatsStore'
import type { StatsGroupBy, StatsQuery } from '../types/stats'
import {
  DashboardSkeleton,
  DateRangePicker,
  Empty,
  KpiGrid,
  PackagesCard,
  ServicesCard,
  TimelineChart,
  TopCustomersCard,
  UpcomingRenewalsCard,
  VendorsCard,
  describeRange,
  groupByFits,
  resolveRange,
  suggestGroupBy,
  toDateInput,
  type CustomRange,
  type GroupByChoice,
  type RangePreset,
} from '../components/Dashboard'

export function DashboardPage() {
  const { canViewStats: allowed } = usePermissions()

  const [preset, setPreset] = useState<RangePreset>('12m')
  const [custom, setCustom] = useState<CustomRange>({ from: '', to: '' })
  const [groupByChoice, setGroupByChoice] = useState<GroupByChoice>('auto')

  const {
    overview,
    overviewKey,
    loadingKey,
    error: statsError,
    errorKey,
    fetchOverview,
  } = useStatsStore()

  // null khi chọn "Tùy chọn" nhưng chưa đủ hoặc đang ngược ngày
  const resolved = useMemo(() => resolveRange(preset, custom), [preset, custom])
  const suggested: StatsGroupBy = resolved ? suggestGroupBy(resolved) : 'month'
  // Cách nhóm người dùng chọn không còn hợp lệ với khoảng mới (quá nhiều cột) thì quay về tự động
  const groupBy: StatsGroupBy =
    resolved && groupByChoice !== 'auto' && groupByFits(resolved, groupByChoice)
      ? groupByChoice
      : suggested

  const query = useMemo<StatsQuery | null>(
    () =>
      resolved && {
        from: resolved.from.toISOString(),
        to: resolved.to.toISOString(),
        groupBy,
      },
    [resolved, groupBy]
  )
  const rangeKey = query ? getRangeKey(query) : null

  useEffect(() => {
    if (!allowed || !query) return
    void fetchOverview(query)
  }, [allowed, fetchOverview, query])

  const loading =
    allowed &&
    rangeKey !== null &&
    (loadingKey === rangeKey || (overviewKey !== rangeKey && errorKey !== rangeKey))
  const data = rangeKey !== null && overviewKey === rangeKey ? overview : null
  const error = rangeKey !== null && errorKey === rangeKey ? statsError : null

  const handlePresetChange = (next: RangePreset) => {
    // Lần đầu mở "Tùy chọn": điền sẵn khoảng đang xem để người dùng chỉnh tiếp
    if (next === 'custom' && !custom.from && !custom.to && resolved) {
      setCustom({ from: toDateInput(resolved.from), to: toDateInput(resolved.to) })
    }
    setPreset(next)
  }

  if (!allowed) {
    return (
      <div className="rounded-2xl border border-line bg-surface/80 p-8 text-center text-sm text-fg-soft">
        Trang thống kê chỉ dành cho Admin và Kĩ thuật phụ trách.
      </div>
    )
  }

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            Thống kê kinh doanh
          </h1>
          <p className="mt-1 max-w-xl text-sm">
            Doanh thu thuần chưa VAT; giảm giá được phân bổ theo tỷ trọng hóa đơn.
          </p>
          {resolved && (
            <p className="mt-1 text-xs">
              Số liệu trong kỳ: {describeRange(resolved)}
            </p>
          )}
        </div>
        <DateRangePicker
          preset={preset}
          custom={custom}
          onPresetChange={handlePresetChange}
          onCustomChange={setCustom}
        />
      </div>

      {!resolved && (
        <div className="surface">
          <Empty text="Chọn ngày bắt đầu và ngày kết thúc để xem số liệu." />
        </div>
      )}

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      {loading && !data && <DashboardSkeleton />}

      {data && (
        // key đổi khi đổi khoảng thời gian hoặc cách nhóm => animation chạy lại với số liệu mới
        <div
          key={rangeKey}
          className={`space-y-5 transition-opacity duration-300 sm:space-y-6 ${loading ? 'opacity-50' : ''}`}
        >
          <KpiGrid data={data} />

          <TimelineChart
            data={data}
            groupByChoice={groupByChoice}
            suggested={suggested}
            isDisabled={(g) => !resolved || !groupByFits(resolved, g)}
            onGroupByChange={setGroupByChoice}
          />

          <div className="grid gap-5 lg:grid-cols-2">
            <PackagesCard data={data} />
            <TopCustomersCard data={data} />
          </div>

          <ServicesCard data={data} />

          <div className="grid gap-5 lg:grid-cols-2">
            <VendorsCard data={data} />
            <UpcomingRenewalsCard data={data} />
          </div>
        </div>
      )}
    </div>
  )
}

export default DashboardPage