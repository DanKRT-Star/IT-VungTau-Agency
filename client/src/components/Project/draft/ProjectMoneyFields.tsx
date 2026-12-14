interface Props {
  websiteDevFee: number
  websiteDevCost: number
  discount: number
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
export function ProjectMoneyFields({ websiteDevFee, websiteDevCost, discount, onChange }: Props) {
  return (
    <>
      <div>
        <label className="label">Phí làm web (VND)</label>
        <input
          type="number"
          min={0}
          value={websiteDevFee}
          onChange={(e) => onChange({ websiteDevFee: toNumber(e.target.value) })}
          className="field tabular-nums"
        />
      </div>
      <div>
        <label className="label">Chi phí làm web (VND, không bắt buộc)</label>
        <input
          type="number"
          min={0}
          value={websiteDevCost}
          onChange={(e) => onChange({ websiteDevCost: toNumber(e.target.value) })}
          className="field tabular-nums"
        />
      </div>
      <div>
        <label className="label">Giảm giá (VND)</label>
        <input
          type="number"
          min={0}
          value={discount}
          onChange={(e) => onChange({ discount: toNumber(e.target.value) })}
          className="field tabular-nums"
        />
      </div>
    </>
  )
}
