import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { Reveal } from '../components/Animation/Reveal'
import { StaffActivitySection } from '../components/Staff/StaffActivitySection'
import { StaffKpiSection } from '../components/Staff/StaffKpiSection'
import { StaffPresenceSection } from '../components/Staff/StaffPresenceSection'
import { StaffProfileCard } from '../components/Staff/StaffProfileCard'
import { useAuditLogStore } from '../stores/useAuditLogStore'
import { useAuthStore } from '../stores/useAuthStore'
import { useStaffStore } from '../stores/useStaffStore'
import { usePermissions } from '../hooks/usePermissions'
import { getKpiRange, type KpiPreset } from '../utils/staffKpi'
import {
  STAFF_ACTIVITY_PAGE_SIZE,
  getDayRange,
  getPresenceSegmentEnd,
  getTodayDateString,
  type PresenceSegment,
} from '../utils/staffPresence'

export function StaffDetailsPage() {
  const { id = '' } = useParams()
  const token = useAuthStore((state) => state.accessToken)
  const {
    selectedStaff,
    staffAccounts,
    fetchStaffAccounts,
    presencePeriods: periods,
    presenceLoading,
    presenceError,
    fetchPresenceForDay,
    kpi,
    kpiLoading,
    kpiError,
    fetchStaffKpi,
    exportingKpi,
    exportKpiReport,
  } = useStaffStore()
  const {
    auditLogs,
    pagination,
    loading: activityLoading,
    error: activityError,
    fetchAuditLogs,
  } = useAuditLogStore()

  // Mỗi khối thông tin cần đúng quyền xem tương ứng (backend kiểm tra lại từng API)
  const { canViewAllKpi, canViewAllPresence, canViewAudit } = usePermissions()

  // Không có quyền xem hiện diện thì hồ sơ lấy từ danh sách nhân sự thay vì từ API hiện diện
  const staff = selectedStaff?._id === id ? selectedStaff : (staffAccounts.find((s) => s._id === id) ?? null)
  useEffect(() => {
    if (!canViewAllPresence && staffAccounts.length === 0) void fetchStaffAccounts()
  }, [canViewAllPresence, staffAccounts.length, fetchStaffAccounts])

  const [selectedDate, setSelectedDate] = useState(getTodayDateString)
  const [page, setPage] = useState(1)
  const [presenceRefreshTick, setPresenceRefreshTick] = useState(0)
  const [kpiPreset, setKpiPreset] = useState<KpiPreset>('thisMonth')
  const [kpiCustomFrom, setKpiCustomFrom] = useState('')
  const [kpiCustomTo, setKpiCustomTo] = useState('')

  const kpiRange = useMemo(
    () => getKpiRange(kpiPreset, kpiCustomFrom, kpiCustomTo),
    [kpiPreset, kpiCustomFrom, kpiCustomTo]
  )
  const kpiFrom = kpiRange.from
  const kpiTo = kpiRange.to

  const reset = useAuditLogStore((s) => s.reset)
  useEffect(() => reset, [reset])

  useEffect(() => {
    if (!canViewAllKpi || !token || !id || !kpiFrom || !kpiTo) return
    void fetchStaffKpi(id, kpiFrom, kpiTo)
  }, [canViewAllKpi, fetchStaffKpi, id, kpiFrom, kpiTo, token])

  useEffect(() => {
    if (!canViewAudit || !token || !id) return
    void fetchAuditLogs({ actorId: id, page, pageSize: STAFF_ACTIVITY_PAGE_SIZE })
  }, [canViewAudit, fetchAuditLogs, id, page, token])

  useEffect(() => {
    if (!canViewAllPresence || selectedDate !== getTodayDateString()) return
    const interval = window.setInterval(() => {
      setPresenceRefreshTick((current) => current + 1)
    }, 30_000)
    return () => window.clearInterval(interval)
  }, [canViewAllPresence, selectedDate])

  useEffect(() => {
    if (!canViewAllPresence || !token || !id) return
    const { from, to } = getDayRange(selectedDate)
    void fetchPresenceForDay(id, from, to)
  }, [canViewAllPresence, fetchPresenceForDay, id, presenceRefreshTick, selectedDate, token])

  const dayStart = useMemo(() => new Date(`${selectedDate}T00:00:00`), [selectedDate])
  const dayEnd = useMemo(() => {
    const end = new Date(dayStart)
    end.setDate(end.getDate() + 1)
    return end
  }, [dayStart])

  const segments = useMemo<PresenceSegment[]>(() => {
    const now = new Date()
    return periods
      .map((period) => {
        const start = new Date(Math.max(new Date(period.startedAt).getTime(), dayStart.getTime()))
        const end = new Date(
          Math.min(getPresenceSegmentEnd(period, now).getTime(), dayEnd.getTime())
        )
        return { ...period, start, end, duration: Math.max(0, end.getTime() - start.getTime()) }
      })
      .filter((segment) => segment.duration > 0)
  }, [dayEnd, dayStart, periods])

  const totalOnlineMs = segments.reduce((total, segment) => total + segment.duration, 0)
  const firstOnline = segments.length
    ? new Date(Math.min(...segments.map((segment) => segment.start.getTime())))
    : null
  const lastOffline = segments.length
    ? new Date(Math.max(...segments.map((segment) => segment.end.getTime())))
    : null
  const currentlyOnline = segments.some((segment) => segment.isOnline)

  return (
    <div className="space-y-5">
      <Link to="/staff" className="btn btn-ghost w-fit gap-2">
        <ArrowLeft className="size-4" />
        Danh sách nhân sự
      </Link>

      {(presenceError || activityError || kpiError) && (
        <div role="alert" className="alert-error">
          {presenceError || activityError || kpiError}
        </div>
      )}

      {canViewAllPresence && presenceLoading && !staff ? (
        <div className="surface shimmer h-32" role="status" aria-label="Đang tải nhân sự" />
      ) : staff ? (
        <Reveal>
          <StaffProfileCard staff={staff} />
        </Reveal>
      ) : null}

      {canViewAllKpi && (
      <Reveal delay={30}>
        <StaffKpiSection
          kpi={kpi && kpi.user._id === id ? kpi : null}
          loading={kpiLoading}
          preset={kpiPreset}
          onPresetChange={setKpiPreset}
          customFrom={kpiCustomFrom}
          customTo={kpiCustomTo}
          onCustomFromChange={setKpiCustomFrom}
          onCustomToChange={setKpiCustomTo}
          rangeError={kpiRange.error}
          onExport={
            kpiFrom && kpiTo
              ? () => void exportKpiReport({ type: 'staff', id }, kpiFrom, kpiTo)
              : undefined
          }
          exporting={exportingKpi}
        />
      </Reveal>
      )}

      {canViewAllPresence && (
      <Reveal delay={40}>
        <StaffPresenceSection
          selectedDate={selectedDate}
          onDateChange={setSelectedDate}
          segments={segments}
          loading={presenceLoading}
          totalOnlineMs={totalOnlineMs}
          firstOnline={firstOnline}
          lastOffline={lastOffline}
          currentlyOnline={currentlyOnline}
        />
      </Reveal>
      )}

      {canViewAudit && (
      <Reveal delay={80}>
        <StaffActivitySection
          auditLogs={auditLogs}
          pagination={pagination}
          loading={activityLoading}
          page={page}
          onPageChange={setPage}
        />
      </Reveal>
      )}
    </div>
  )
}