import { useCallback, useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { useAuditLogStore } from '../stores/useAuditLogStore'
import { Reveal } from '../components/Animation/Reveal'
import { AuditLogFilterBar } from '../components/Audit/AuditLogFilterBar'
import { AuditLogTable } from '../components/Audit/AuditLogTable'
import { AuditLogDetailModal } from '../components/Audit/AuditLogDetailModal'
import { auditFilterSchema } from '../schemas/forms'
import { AUDIT_ACTION_LABELS } from '../utils/auditLog'
import {
  AUDIT_PAGE_SIZE,
  TARGET_LABELS,
  formatAuditActor,
  formatAuditTargetName,
  getAuditChangeLines,
  toAuditLogFilters,
} from '../utils/auditLogFormat'
import type { AuditLog } from '../types/auditLog'

type AuditFilterValues = z.infer<typeof auditFilterSchema>

export function AuditLogPage() {
  const { auditLogs, pagination, loading, error, fetchAuditLogs } = useAuditLogStore()
  const [query, setQuery] = useState('')
  const { register, control, handleSubmit } = useForm<AuditFilterValues>({
    resolver: zodResolver(auditFilterSchema),
    defaultValues: { action: '', outcome: '' },
  })
  const action = useWatch({ control, name: 'action' })
  const outcome = useWatch({ control, name: 'outcome' })
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null)
  const closeDetailModal = useCallback(() => setSelectedLog(null), [])

  const reset = useAuditLogStore((s) => s.reset)
  useEffect(() => reset, [reset])

  useEffect(() => {
    void fetchAuditLogs({ page: 1, pageSize: AUDIT_PAGE_SIZE })
  }, [fetchAuditLogs])

  const applyFilters = () =>
    handleSubmit(({ action: nextAction, outcome: nextOutcome }) =>
      fetchAuditLogs(toAuditLogFilters(nextAction, nextOutcome, query, 1))
    )()

  const loadPage = (page: number) => {
    void fetchAuditLogs(toAuditLogFilters(action, outcome, query, page))
  }

  return (
    <div className="space-y-5">
      <Reveal>
        <AuditLogFilterBar
          query={query}
          onQueryChange={setQuery}
          register={register}
          loading={loading}
          onSubmit={applyFilters}
        />
      </Reveal>

      {error && (
        <div role="alert" className="alert-error">
          {error}
        </div>
      )}

      <Reveal delay={80}>
        <AuditLogTable
          logs={auditLogs}
          pagination={pagination}
          loading={loading}
          onSelectLog={setSelectedLog}
          onPageChange={loadPage}
        />
      </Reveal>

      {selectedLog && (
        <AuditLogDetailModal
          log={selectedLog}
          actionLabel={AUDIT_ACTION_LABELS[selectedLog.action] || selectedLog.action}
          actorName={formatAuditActor(selectedLog.actorId)}
          targetLabel={TARGET_LABELS[selectedLog.targetType] || selectedLog.targetType}
          targetName={formatAuditTargetName(selectedLog)}
          changes={getAuditChangeLines(selectedLog)}
          onClose={closeDetailModal}
        />
      )}
    </div>
  )
}