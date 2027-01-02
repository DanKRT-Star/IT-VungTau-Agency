interface Props {
  websiteDevFee: number
  websiteDevCost: number
  discount: number
  disabled?: boolean
  lockFee?: boolean
  lockDiscount?: boolean
  hint?: string
  onChange: (patch: {
    websiteDevFee?: number
    websiteDevCost?: number
    discount?: number
  }) => void
}

const toNumber = (value: string) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}

// Phí làm web / chi phí làm web / giảm giá: dùng ở form tạo (bước xác nhận) và form sửa
export function ProjectMoneyFields({
  websiteDevFee,
  websiteDevCost,
  discount,
  disabled = false,
  lockFee = false,
  lockDiscount = false,
  hint,
  onChange,
}: Props) {
  const feeDisabled = disabled || lockFee
  const discountDisabled = disabled || lockDiscount
  const cls = (isLocked: boolean) =>
    isLocked ? 'field tabular-nums cursor-not-allowed text-fg-muted' : 'field tabular-nums'
  return (
    <>
      <div>
        <label className="label">Phí làm web (VND)</label>
        <input
          type="number"
          min={0}
          disabled={feeDisabled}
          value={websiteDevFee}
          onChange={(e) => onChange({ websiteDevFee: toNumber(e.target.value) })}
          className={cls(feeDisabled)}
        />
      </div>
      <div>
        <label className="label">Chi phí làm web (VND, không bắt buộc)</label>
        <input
          type="number"
          min={0}
          disabled={disabled}
          value={websiteDevCost}
          onChange={(e) => onChange({ websiteDevCost: toNumber(e.target.value) })}
          className={cls(disabled)}
        />
      </div>
      <div>
        <label className="label">Giảm giá (VND)</label>
        <input
          type="number"
          min={0}
          disabled={discountDisabled}
          value={discount}
          onChange={(e) => onChange({ discount: toNumber(e.target.value) })}
          className={cls(discountDisabled)}
        />
        {hint && <p className="mt-1 text-xs text-fg-muted">{hint}</p>}
      </div>
    </>
  )
}
