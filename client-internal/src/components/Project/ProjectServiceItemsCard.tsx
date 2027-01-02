import { Plus as IconPlus } from 'lucide-react'
import type { ProjectServiceItem } from '../../types/project'
import { canCancelItem, isRunning } from '../../utils/serviceItem'
import { ServiceItemsTable } from './ServiceItemTable'

interface Props {
  items: ProjectServiceItem[]
  canEdit: boolean
  canAddItems?: boolean
  selectedItemIds: string[]
  onAddItems?: () => void
  onToggleItem: (itemId: string) => void
  onRenewSingle: (item: ProjectServiceItem) => void
  onCancelSingle: (item: ProjectServiceItem) => void
  onUndoCancelSingle: (item: ProjectServiceItem) => void
  onRenewSelected: (itemIds: string[]) => void
  onCancelSelected: (itemIds: string[]) => void
  onUndoSelectedCancels: (items: ProjectServiceItem[]) => void
}

export function ProjectServiceItemsCard({
  items,
  canEdit,
  canAddItems = false,
  selectedItemIds,
  onAddItems,
  onToggleItem,
  onRenewSingle,
  onCancelSingle,
  onUndoCancelSingle,
  onRenewSelected,
  onCancelSelected,
  onUndoSelectedCancels,
}: Props) {
  const selectedItems = items.filter((item) => item._id && selectedItemIds.includes(item._id))
  const renewableSelectedItems = selectedItems.filter(
    (item) => item.status !== 'CANCELLED' && item.status !== 'PENDING_PAYMENT'
  )
  const cancelableSelectedItems = selectedItems.filter(canCancelItem)
  const undoableSelectedItems = selectedItems.filter(
    (item) => isRunning(item) && item.cancelAtEnd
  )

  return (
    <div className="surface p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-fg">
          Danh Sách Gói Dịch Vụ Đang Đăng Ký ({items.length})
        </h2>
        {canAddItems && onAddItems && (
          <button type="button" onClick={onAddItems} className="gap-1.5 btn btn-soft text-xs" title={'Thêm gói mới'}>
            <IconPlus className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">Thêm gói mới</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-muted">
          Dự án này chưa đăng ký gói dịch vụ nào.
        </p>
      ) : (
        <ServiceItemsTable
          items={items}
          canEdit={canEdit}
          selectionMode
          selectedItemIds={selectedItemIds}
          onToggleItem={onToggleItem}
          onRenew={onRenewSingle}
          onCancel={onCancelSingle}
          onUndoCancel={onUndoCancelSingle}
        />
      )}

      {selectedItems.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <span className="mr-1 text-sm text-fg-soft">
            Đã chọn {selectedItems.length} gói
          </span>
          <button
            type="button"
            disabled={renewableSelectedItems.length === 0}
            onClick={() =>
              onRenewSelected(renewableSelectedItems.flatMap((item) => (item._id ? [item._id] : [])))
            }
            className="btn btn-soft"
          >
            Gia hạn ({renewableSelectedItems.length})
          </button>
          <button
            type="button"
            disabled={cancelableSelectedItems.length === 0}
            onClick={() =>
              onCancelSelected(cancelableSelectedItems.flatMap((item) => (item._id ? [item._id] : [])))
            }
            className="btn btn-danger"
          >
            Hủy gói ({cancelableSelectedItems.length})
          </button>
          {undoableSelectedItems.length > 0 && (
            <button
              type="button"
              onClick={() => onUndoSelectedCancels(undoableSelectedItems)}
              className="btn btn-warning"
            >
              Bỏ hủy ({undoableSelectedItems.length})
            </button>
          )}
        </div>
      )}
    </div>
  )
}