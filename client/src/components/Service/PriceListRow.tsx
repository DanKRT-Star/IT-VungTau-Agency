import { useState, type KeyboardEvent } from 'react'
import type { ServiceCatalog, ServicePackage } from '../../types/service'
// Đổi đường dẫn cho đúng vị trí DataTable.tsx trong dự án của bạn
import { AvatarCell, RowActions, RowButton, Td, Tr } from '../ui/DataTable'
import { SelectionCheckbox } from '../ui/BulkActionBar'

export interface PriceRow {
  service: Pick<ServiceCatalog, '_id' | 'name' | 'code'>
  pkg: ServicePackage & { _id: string }
  vendorName: string
}

const VAT_RATE = 8
const parsePrice = (value: string) => (value.trim() === '' ? NaN : Number(value))
const isValidPrice = (n: number) => Number.isFinite(n) && n >= 0
const formatVND = (amount: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount)

export function PriceListRow({
  row,
  index = 0,
  canEdit,
  canDelete,
  selectionEnabled = false,
  selected = false,
  selectDisabledReason = null,
  onToggleSelect,
  onSave,
  onDelete,
}: {
  row: PriceRow
  /** Thứ tự hàng để hiện so le. Không truyền thì mọi hàng hiện cùng lúc */
  index?: number
  canEdit: boolean
  canDelete: boolean
  selectionEnabled?: boolean
  selected?: boolean
  selectDisabledReason?: string | null
  onToggleSelect?: () => void
  onSave: (row: PriceRow, values: { costPrice: number; sellingPrice: number }) => Promise<void>
  onDelete: (row: PriceRow) => void
}) {
  const { pkg, vendorName } = row
  const [cost, setCost] = useState(String(pkg.costPrice))
  const [selling, setSelling] = useState(String(pkg.sellingPrice))
  const [busy, setBusy] = useState(false)

  const costNum = parsePrice(cost)
  const sellingNum = parsePrice(selling)
  const valid = isValidPrice(costNum) && isValidPrice(sellingNum)
  const dirty = valid && (costNum !== pkg.costPrice || sellingNum !== pkg.sellingPrice)
  const loss = valid && sellingNum < costNum
  const showActions = canEdit || canDelete

  const vatRate = pkg.vatRate ?? VAT_RATE
  const sellingWithVat = isValidPrice(sellingNum)
    ? Math.round(sellingNum * (1 + vatRate / 100))
    : null

  const save = async () => {
    if (!canEdit || !dirty || busy) return
    if (loss && !window.confirm('Giá bán đang thấp hơn giá vốn (bán lỗ). Vẫn lưu?')) return
    setBusy(true)
    try {
      await onSave(row, { costPrice: costNum, sellingPrice: sellingNum })
    } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') void save()
  }

  const priceInput = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    helperText?: string
  ) => (
    <div className="flex flex-col items-start justify-start gap-1">
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={0}
          inputMode="numeric"
          aria-label={`${label} - ${pkg.packageName}`}
          value={value}
          readOnly={!canEdit}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          className="field w-fit"
        />
        <span className="text-xs text-fg-muted">VND</span>
      </div>
      {helperText && (
        <span className="text-xs text-fg-muted">{helperText}</span>
      )}
    </div>
  )

  return (
    <Tr index={index} className={selected ? 'bg-success/5' : ''}>
      {selectionEnabled && (
        <Td className="w-10">
          <SelectionCheckbox
            checked={selected}
            disabled={busy || Boolean(selectDisabledReason)}
            title={selectDisabledReason || undefined}
            onChange={onToggleSelect}
            aria-label={`Chọn gói ${pkg.packageName}`}
          />
        </Td>
      )}
      <Td>
        <AvatarCell
          name={pkg.packageName}
          subtitle={
            <>
              {vendorName}
              <span className="px-1.5">·</span>
              {pkg.unitPeriod === 'YEAR' ? 'Theo năm' : 'Theo tháng'}
            </>
          }
        />
      </Td>
      <Td align="left">{priceInput('Giá nhập', cost, setCost)}</Td>
      <Td align="left">
        {priceInput(
          'Giá bán',
          selling,
          setSelling,
          sellingWithVat !== null
            ? `Gồm ${vatRate}% VAT: ${formatVND(sellingWithVat)}`
            : 'Nhập giá hợp lệ'
        )}
      </Td>
      {showActions && (
        <Td>
          <RowActions>
            {canEdit && (
              <RowButton kind="edit" onClick={save} disabled={!dirty || busy}>
                {busy ? 'Đang lưu...' : 'Lưu'}
              </RowButton>
            )}
            {canDelete && (
              <RowButton kind="danger" onClick={() => onDelete(row)} disabled={busy}>
                Xóa
              </RowButton>
            )}
          </RowActions>
        </Td>
      )}
    </Tr>
  )
}