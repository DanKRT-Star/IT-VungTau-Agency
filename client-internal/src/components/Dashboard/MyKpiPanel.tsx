import { useEffect, useMemo, useState } from 'react'
import { useStaffStore } from '../../stores/useStaffStore'
import { getKpiRange, type KpiPreset } from '../../utils/staffKpi'
import { StaffKpiSection } from '../Staff/StaffKpiSection'
import { Reveal } from './animation'

export function MyKpiPanel({ title = 'KPI cá nhân của tôi' }: { title?: string }) {
  const myKpi = useStaffStore((s) => s.myKpi)
  const myKpiLoading = useStaffStore((s) => s.myKpiLoading)
  const myKpiError = useStaffStore((s) => s.myKpiError)
  const exportingKpi = useStaffStore((s) => s.exportingKpi)
  const fetchMyKpi = useStaffStore((s) => s.fetchMyKpi)
  const exportKpiReport = useStaffStore((s) => s.exportKpiReport)

  const [preset, setPreset] = useState<KpiPreset>('thisMonth')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')

  const range = useMemo(
    () => getKpiRange(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  )

  useEffect(() => {
    if (!range.from || !range.to) return
    void fetchMyKpi(range.from, range.to)
  }, [fetchMyKpi, range.from, range.to])

  return (
    <Reveal className="min-w-0">
      <StaffKpiSection
        title={title}
        kpi={myKpi}
        loading={myKpiLoading}
        error={myKpiError}
        preset={preset}
        onPresetChange={setPreset}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
        rangeError={range.error}
        exporting={exportingKpi}
        onExport={
          range.from && range.to
            ? () => void exportKpiReport({ type: 'me' }, range.from!, range.to!)
            : undefined
        }
      />
    </Reveal>
  )
}
