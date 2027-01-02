import { useEffect, useMemo, useState } from 'react'
import { usePermissions } from '../hooks/usePermissions'
import { useAuthStore } from '../stores/useAuthStore'
import { getRangeKey, useStatsStore } from '../stores/useStatsStore'
import type { StatsGroupBy, StatsQuery } from '../types/stats'
import { hasPermission, PERM } from '../utils/permissions'
import {
  DashboardBreakdowns,
  DashboardSkeleton,
  DateRangePicker,
  Empty,
  GreetingCard,
  KpiGrid,
  MyKpiPanel,
  PackagesCard,
  PersonalOverview,
  ServicesCard,
  TimelineChart,
  TopCustomersCard,
  UpcomingRenewalsCard,
  VendorsCard,
  CustomerReviewsCard,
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
  const {
    canViewStats,
    canViewInvoices,
    canViewServices,
    canViewCustomers,
    canViewVendors,
    canViewProjects,
  } = usePermissions()
  const allowed = canViewStats && canViewInvoices
  const user = useAuthStore((s) => s.user)
  const canViewOwnKpi = hasPermission(user, PERM.kpiViewOwn)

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
    return <PersonalOverview />
  }

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <GreetingCard
        footer={
          <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-lg font-semibold tracking-tight text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.35)] sm:text-xl">
                Thống kê kinh doanh
              </h1>
              <p className="mt-1 max-w-xl text-xs text-white/80 sm:text-sm">
                Doanh thu thuần chưa VAT; giảm giá được phân bổ theo tỷ trọng hóa đơn.
              </p>
              {resolved && (
                <p className="mt-1 text-xs text-white/90">
                  Số liệu trong kỳ: {describeRange(resolved)}
                </p>
              )}
            </div>
            <DateRangePicker
              tone="hero"
              preset={preset}
              custom={custom}
              onPresetChange={handlePresetChange}
              onCustomChange={setCustom}
            />
          </div>
        }
      />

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

          <DashboardBreakdowns data={data} />

          {(canViewServices || canViewCustomers) && (
            <div
              className={`grid gap-5 ${
                canViewServices && canViewCustomers ? 'lg:grid-cols-2' : ''
              }`}
            >
              {canViewServices && <PackagesCard data={data} />}
              {canViewCustomers && <TopCustomersCard data={data} />}
            </div>
          )}

          {canViewServices && <ServicesCard data={data} />}

          {(canViewVendors || canViewProjects) && (
            <div
              className={`grid gap-5 ${
                canViewVendors && canViewProjects ? 'lg:grid-cols-2' : ''
              }`}
            >
              {canViewVendors && <VendorsCard data={data} />}
              {canViewProjects && <UpcomingRenewalsCard data={data} />}
            </div>
          )}

          <CustomerReviewsCard reviews={data.reviews} />

          {canViewOwnKpi && <MyKpiPanel title="KPI cá nhân của tôi" />}
        </div>
      )}
    </div>
  )
}

export default DashboardPage