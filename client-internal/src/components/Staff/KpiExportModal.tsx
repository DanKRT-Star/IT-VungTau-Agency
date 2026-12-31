import { Download as IconDownload, X as IconX } from 'lucide-react'
import { useMemo, useState } from 'react'
import { FormModal } from '../ui/FormModal'
import { useStaffStore } from '../../stores/useStaffStore'
import { getKpiRange, type KpiPreset } from '../../utils/staffKpi'
import { KpiPeriodControls } from './KpiPeriodControls'

// Xuất báo cáo KPI toàn bộ nhân sự đang hoạt động (PM + dev) ra file Excel
export function KpiExportModal({ onClose }: { onClose: () => void }) {
  const exporting = useStaffStore((s) => s.exportingKpi)
  const exportKpiReport = useStaffStore((s) => s.exportKpiReport)

  const [preset, setPreset] = useState<KpiPreset>('lastMonth')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const range = useMemo(
    () => getKpiRange(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  )

  const handleExport = async () => {
    if (!range.from || !range.to) return
    const ok = await exportKpiReport({ type: 'all' }, range.from, range.to)
    if (ok) onClose()
  }

  return (
    <FormModal
      title="Xuất báo cáo KPI"
      description="File Excel gồm điểm KPI, số liệu chi tiết và các thành phần điểm của toàn bộ nhân sự đang hoạt động."
      maxWidth="max-w-lg"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <KpiPeriodControls
            preset={preset}
            onPresetChange={setPreset}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFromChange={setCustomFrom}
            onCustomToChange={setCustomTo}
          />
        </div>
        {range.error && <p className="text-sm text-warning">{range.error}</p>}

        <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-xs">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button
            type="button"
            disabled={!!range.error || exporting}
            onClick={() => void handleExport()}
            className="gap-1.5 btn btn-primary px-5 text-xs" title={exporting ? 'Đang xuất...' : 'Xuất Excel'}>
            <IconDownload className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{exporting ? 'Đang xuất...' : 'Xuất Excel'}</span>
          </button>
        </div>
      </div>
    </FormModal>
  )
}