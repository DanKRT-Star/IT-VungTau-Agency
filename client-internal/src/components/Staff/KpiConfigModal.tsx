import { RotateCcw, Save, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { FormModal } from '../ui/FormModal'
import { staffKpiService } from '../../services/staffKpiService'
import { useAuthStore } from '../../stores/useAuthStore'
import type { KpiConfigResponse, KpiTargets } from '../../types/kpi'
import { getApiErrorMessage } from '../../utils/apiError'

interface Props {
  onClose: () => void
  onSaved?: () => void
}

const TARGET_ORDER: Array<keyof KpiTargets> = [
  'devHoursPerDay',
  'activeDayMinMinutes',
  'staleCardDays',
  'staleTicketDays',
  'minReviewsForScore',
]

export function KpiConfigModal({ onClose, onSaved }: Props) {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const [config, setConfig] = useState<KpiConfigResponse | null>(null)
  const [weights, setWeights] = useState<Record<string, number>>({})
  const [targets, setTargets] = useState<KpiTargets>({
    devHoursPerDay: 4,
    activeDayMinMinutes: 30,
    staleCardDays: 14,
    staleTicketDays: 3,
    minReviewsForScore: 3,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    staffKpiService
      .getConfig()
      .then((data) => {
        if (!active) return
        setConfig(data)
        setWeights({ ...data.weights })
        setTargets({ ...data.targets })
      })
      .catch((err) => {
        if (!active) return
        setError(getApiErrorMessage(err, 'Không tải được cấu hình trọng số KPI.'))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const resetDefaults = () => {
    if (!config) return
    const nextWeights: Record<string, number> = {}
    for (const section of config.catalog) {
      for (const component of section.components) {
        nextWeights[component.key] = component.defaultWeight
      }
    }
    setWeights(nextWeights)
    setTargets({
      devHoursPerDay: 4,
      activeDayMinMinutes: 30,
      staleCardDays: 14,
      staleTicketDays: 3,
      minReviewsForScore: 3,
    })
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isAdmin || !config) return
    setSaving(true)
    setError(null)
    try {
      const updated = await staffKpiService.updateConfig({ weights, targets })
      setConfig(updated)
      setWeights({ ...updated.weights })
      setTargets({ ...updated.targets })
      toast.success('Đã lưu trọng số KPI')
      onSaved?.()
      onClose()
    } catch (err) {
      setError(getApiErrorMessage(err, 'Không lưu được cấu hình trọng số KPI.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormModal
      title="Cấu hình trọng số KPI"
      description="Điều chỉnh trọng số tương đối (0–100) cho từng tiêu chí trong 8 nhóm quyền. Đặt 0 nếu chỉ muốn hiển thị số liệu mà không tính vào điểm tổng."
      maxWidth="max-w-3xl"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      {loading ? (
        <div className="shimmer h-56 rounded-xl" role="status" aria-label="Đang tải cấu hình" />
      ) : !config ? (
        <div className="space-y-4">
          {error && (
            <div role="alert" className="alert-error">
              {error}
            </div>
          )}
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="btn btn-ghost">
              Đóng
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
          {!isAdmin && (
            <div className="alert-warning text-xs">
              Chế độ chỉ xem: chỉ quản trị viên được phép chỉnh trọng số và ngưỡng KPI toàn hệ thống.
            </div>
          )}

          {error && (
            <div role="alert" className="alert-error">
              {error}
            </div>
          )}

          {config.updatedAt && (
            <p className="text-xs text-fg-muted">
              Cập nhật lần cuối: {new Date(config.updatedAt).toLocaleString('vi-VN')}
              {config.updatedByName ? ` bởi ${config.updatedByName}` : ''}
            </p>
          )}

          <div className="space-y-3">
            {config.catalog.map((section) => {
              const sectionSum = section.components.reduce(
                (sum, component) => sum + (weights[component.key] ?? 0),
                0
              )
              return (
                <div
                  key={section.key}
                  className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-fg">{section.label}</h3>
                      <p className="mt-0.5 text-[11px] text-fg-muted">
                        Áp dụng khi có quyền: <span className="font-medium text-fg-soft">{section.permissionHint}</span>
                      </p>
                    </div>
                    <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium text-fg-soft tabular-nums">
                      Tổng nhóm: {sectionSum}
                    </span>
                  </div>

                  <div className="grid gap-3">
                    {section.components.map((component) => {
                      const val = weights[component.key] ?? component.defaultWeight
                      return (
                        <div
                          key={component.key}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line/70 bg-surface/60 px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-fg">{component.label}</p>
                            <p className="mt-0.5 text-[11px] text-fg-muted">{component.description}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <label htmlFor={`w-${component.key}`} className="sr-only">
                              Trọng số {component.label}
                            </label>
                            <input
                              id={`w-${component.key}`}
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              disabled={!isAdmin || saving}
                              value={val}
                              onChange={(e) => {
                                const parsed = Number(e.target.value)
                                const next = Number.isFinite(parsed)
                                  ? Math.max(0, Math.min(100, Math.round(parsed)))
                                  : 0
                                setWeights((prev) => ({ ...prev, [component.key]: next }))
                              }}
                              className="field h-9 w-20 text-center tabular-nums"
                            />
                            <span className="w-10 text-[11px] text-fg-muted tabular-nums">
                              (mặc {component.defaultWeight})
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
            <h3 className="text-sm font-semibold text-fg">Ngưỡng đánh giá</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {TARGET_ORDER.map((key) => {
                const limit = config.targetLimits[key]
                return (
                  <label key={key} className="grid gap-1.5 text-xs font-medium text-fg-soft">
                    <span>{limit.label}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={limit.min}
                        max={limit.max}
                        step={1}
                        disabled={!isAdmin || saving}
                        value={targets[key]}
                        onChange={(e) => {
                          const parsed = Number(e.target.value)
                          setTargets((prev) => ({
                            ...prev,
                            [key]: Number.isFinite(parsed) ? Math.round(parsed) : limit.min,
                          }))
                        }}
                        className="field h-9 w-24 tabular-nums"
                      />
                      <span className="text-[11px] font-normal text-fg-muted">
                        ({limit.min}–{limit.max})
                      </span>
                    </div>
                  </label>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
            {isAdmin ? (
              <button
                type="button"
                disabled={saving}
                onClick={resetDefaults}
                className="btn btn-ghost gap-1.5 text-xs"
              >
                <RotateCcw className="size-3.5 shrink-0" aria-hidden />
                <span>Khôi phục mặc định</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className="btn btn-ghost gap-1.5 text-xs">
                <X className="size-4 shrink-0" aria-hidden />
                <span>{isAdmin ? 'Hủy' : 'Đóng'}</span>
              </button>
              {isAdmin && (
                <button
                  type="submit"
                  disabled={saving}
                  className="btn btn-primary gap-1.5 px-5 text-xs"
                >
                  <Save className="size-4 shrink-0" aria-hidden />
                  <span>{saving ? 'Đang lưu...' : 'Lưu trọng số'}</span>
                </button>
              )}
            </div>
          </div>
        </form>
      )}
    </FormModal>
  )
}
