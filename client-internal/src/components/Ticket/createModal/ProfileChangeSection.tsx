import type { CustomerType } from '../../../types/customer'
import type { ProfileFormState } from './types'

interface Props {
  activeProfile: ProfileFormState
  onUpdateField: <K extends keyof ProfileFormState>(key: K, value: ProfileFormState[K]) => void
}

export function ProfileChangeSection({ activeProfile, onUpdateField }: Props) {
  return (
    <div className="space-y-3 rounded-xl border border-line bg-subtle/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wider text-fg-soft uppercase">
          Thông tin khách hàng đề xuất thay đổi
        </h3>
        <span className="text-[11px] text-fg-muted">Không thể đổi người phụ trách tại đây</span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Loại khách hàng</label>
          <select
            value={activeProfile.customerType}
            onChange={(e) => onUpdateField('customerType', e.target.value as CustomerType)}
            className="field"
          >
            <option value="individual">Cá nhân</option>
            <option value="business">Doanh nghiệp</option>
          </select>
        </div>
        <div>
          <label className="label">
            {activeProfile.customerType === 'business' ? 'Tên doanh nghiệp' : 'Họ và tên'}
          </label>
          <input
            value={activeProfile.fullName}
            onChange={(e) => onUpdateField('fullName', e.target.value)}
            className="field"
          />
        </div>
        <div>
          <label className="label">Số điện thoại</label>
          <input
            value={activeProfile.phone}
            onChange={(e) => onUpdateField('phone', e.target.value)}
            className="field"
          />
        </div>
        <div>
          <label className="label">Email</label>
          <input
            type="email"
            value={activeProfile.email}
            onChange={(e) => onUpdateField('email', e.target.value)}
            className="field"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="label">Địa chỉ</label>
          <input
            value={activeProfile.address}
            onChange={(e) => onUpdateField('address', e.target.value)}
            className="field"
          />
        </div>

        {activeProfile.customerType === 'individual' ? (
          <div>
            <label className="label">Số CCCD (12 chữ số)</label>
            <input
              value={activeProfile.cccd}
              onChange={(e) => onUpdateField('cccd', e.target.value)}
              className="field"
            />
          </div>
        ) : (
          <>
            <div>
              <label className="label">Mã số thuế</label>
              <input
                value={activeProfile.taxCode}
                onChange={(e) => onUpdateField('taxCode', e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="label">Người đại diện</label>
              <input
                value={activeProfile.representativeName}
                onChange={(e) => onUpdateField('representativeName', e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="label">SĐT người đại diện</label>
              <input
                value={activeProfile.representativePhone}
                onChange={(e) => onUpdateField('representativePhone', e.target.value)}
                className="field"
              />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
