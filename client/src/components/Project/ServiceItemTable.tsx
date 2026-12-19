import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { ProjectServiceItem } from '../../types/project'
import { formatDate, formatVND } from '../../utils/format'
import { getCurrentPricing } from '../../utils/renewalPreview'
import {
  ITEM_STATUS,
  canCancelItem,
  getTotalDuration,
  isExpired,
  isRunning,
} from '../../utils/serviceItem'
import { selectedItemsSchema } from '../../schemas/forms'
import { Badge } from '../ui/Badge'
import { DataTable, RowActions, RowButton, Td, Tr } from '../ui/DataTable'
import type { z } from 'zod'

type SelectedItemsValues = z.infer<typeof selectedItemsSchema>
const EMPTY_SELECTED_ITEM_IDS: string[] = []

interface Props {
  items: ProjectServiceItem[]
  canEdit: boolean
  onRenew: (item: ProjectServiceItem) => void
  onCancel: (item: ProjectServiceItem) => void
  onUndoCancel: (item: ProjectServiceItem) => void
  selectionMode?: boolean
  selectedItemIds?: string[]
  onToggleItem?: (itemId: string) => void
}

export function ServiceItemsTable({
  items,
  canEdit,
  onRenew,
  onCancel,
  onUndoCancel,
  selectionMode = false,
  selectedItemIds = EMPTY_SELECTED_ITEM_IDS,
  onToggleItem,
}: Props) {
  const { control, reset } = useForm<SelectedItemsValues>({
    resolver: zodResolver(selectedItemsSchema),
    defaultValues: { selectedItemIds },
  })
  const selectedItemIdsKey = selectedItemIds.join('\0')

  useEffect(() => {
    reset({
      selectedItemIds: selectedItemIdsKey ? selectedItemIdsKey.split('\0') : [],
    })
  }, [reset, selectedItemIdsKey])

  return (
    <DataTable
      columns={[
        { label: 'Tên gói' },
        { label: 'Thời lượng' },
        { label: 'Giá bán', align: 'right' },
        { label: 'VAT', align: 'right' },
        { label: 'Ngày bắt đầu' },
        { label: 'Ngày hết hạn' },
        { label: 'Trạng thái' },
        { label: selectionMode ? 'Chọn' : 'Thao tác', align: selectionMode ? 'center' : 'right' },
      ]}
    >
      {items.map((item, i) => {
        const status = item.status || 'ACTIVE'
        const running = isRunning(item)
        const renewCount = item.renewals?.length || 0
        const unitText = item.durationUnit === 'YEAR' ? 'Năm' : 'Tháng'
        const badge = ITEM_STATUS[status] || { label: status, tone: 'neutral' as const }

        return (
          // index cần nằm trong <Reveal> để có data-seen (hiệu ứng hiện so le)
          <Tr key={item._id || i} index={i}>
            <Td className="font-medium text-mist-100">{item.packageName}</Td>
            <Td className="text-mist-300">
              <div className="tabular-nums">
                {getTotalDuration(item)} {unitText}
              </div>
              {renewCount > 0 && (
                <div className="mt-0.5 text-[11px] text-mist-400">
                  Gốc {item.duration} + gia hạn {renewCount} lần
                </div>
              )}
            </Td>
            <Td align="right" className="font-semibold text-rev tabular-nums">
              {formatVND(getCurrentPricing(item).sellingPrice)}
            </Td>
            <Td align="right" className="text-mist-400 tabular-nums">
              {getCurrentPricing(item).vatRate || 0}%
            </Td>
            <Td className="text-mist-300 tabular-nums">{formatDate(item.startDate)}</Td>
            <Td className="font-medium text-mist-100 tabular-nums">{formatDate(item.endDate)}</Td>
            <Td>
              <div className="flex flex-col items-start gap-1.5">
                <Badge tone={badge.tone}>{badge.label}</Badge>
                {item.cancelAtEnd && running && (
                  <Badge tone="warning">Sẽ hủy ngày {formatDate(item.endDate)}</Badge>
                )}
              </div>
            </Td>
            <Td align={selectionMode ? 'center' : 'right'}>
              {selectionMode ? (
                !canEdit || status === 'CANCELLED' || !item._id ? (
                  <span className="text-mist-400">—</span>
                ) : (
                  <Controller
                    name="selectedItemIds"
                    control={control}
                    render={({ field }) => (
                      <input
                        type="checkbox"
                        checked={field.value.includes(item._id!)}
                        onChange={(event) => {
                          const nextIds = event.target.checked
                            ? [...field.value, item._id!]
                            : field.value.filter((id) => id !== item._id)
                          field.onChange(nextIds)
                          onToggleItem?.(item._id!)
                        }}
                        aria-label={`Chọn gói ${item.packageName}`}
                        className="size-4 cursor-pointer accent-rev"
                      />
                    )}
                  />
                )
              ) : !canEdit || status === 'CANCELLED' ? (
                <span className="text-mist-400">—</span>
              ) : (
                <RowActions>
                  <RowButton kind="edit" onClick={() => onRenew(item)}>
                    Gia hạn
                  </RowButton>
                  {canCancelItem(item) && (
                    <RowButton kind="danger" onClick={() => onCancel(item)}>
                      {isExpired(item) ? 'Xác nhận hủy' : 'Hủy gói'}
                    </RowButton>
                  )}
                  {running && item.cancelAtEnd && (
                    <RowButton kind="edit" onClick={() => onUndoCancel(item)}>
                      Bỏ hủy
                    </RowButton>
                  )}
                </RowActions>
              )}
            </Td>
          </Tr>
        )
      })}
    </DataTable>
  )
}