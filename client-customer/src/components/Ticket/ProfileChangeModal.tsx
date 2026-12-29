import { Send, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { portalTicketService } from '../../services/portalTicketService'
import type { CustomerType, PortalCustomer } from '../../types/portal'
import type { PortalTicket } from '../../types/ticket'
import { getApiErrorMessage } from '../../utils/apiError'

interface Props {
  customer: PortalCustomer
  editingTicket?: PortalTicket | null
  initialChanges?: Record<string, string>
  onClose: () => void
  onSaved: (ticket: PortalTicket) => void
}

interface ProfileForm {
  customerType: CustomerType
  fullName: string
  phone: string
  email: string
  address: string
  cccd: string
  taxCode: string
  representativeName: string
  representativePhone: string
}

const buildInitialForm = (
  customer: PortalCustomer,
  overrides?: Record<string, string>
): ProfileForm => ({
  customerType: (overrides?.customerType as CustomerType) ?? customer.customerType ?? 'individual',
  fullName: overrides?.fullName ?? customer.fullName ?? '',
  phone: overrides?.phone ?? customer.phone ?? '',
  email: overrides?.email ?? customer.email ?? '',
  address: overrides?.address ?? customer.address ?? '',
  cccd: overrides?.cccd ?? customer.cccd ?? '',
  taxCode: overrides?.taxCode ?? customer.taxCode ?? '',
  representativeName: overrides?.representativeName ?? customer.representativeName ?? '',
  representativePhone: overrides?.representativePhone ?? customer.representativePhone ?? '',
})

export function ProfileChangeModal({
  customer,
  editingTicket = null,
  initialChanges,
  onClose,
  onSaved,
}: Props) {
  const [title, setTitle] = useState(
    editingTicket?.title || 'Yêu cầu cập nhật thông tin tài khoản'
  )
  const [description, setDescription] = useState(editingTicket?.description || '')
  const [form, setForm] = useState<ProfileForm>(() => buildInitialForm(customer, initialChanges))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const updateField = <K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setError(null)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!title.trim()) {
      setError('Vui lòng nhập tiêu đề yêu cầu.')
      return
    }
    if (!form.fullName.trim() || !form.phone.trim() || !form.email.trim()) {
      setError('Họ tên, số điện thoại và email không được để trống.')
      return
    }
    if (form.customerType === 'individual' && !/^\d{12}$/.test(form.cccd.trim())) {
      setError('CCCD phải gồm đúng 12 chữ số.')
      return
    }
    if (form.customerType === 'business') {
      if (!/^\d{10}(-\d{3})?$/.test(form.taxCode.trim())) {
        setError('Mã số thuế gồm 10 số (hoặc 10 số-3 số cho chi nhánh).')
        return
      }
      if (!form.representativeName.trim() || !form.representativePhone.trim()) {
        setError('Doanh nghiệp bắt buộc có tên và SĐT người đại diện.')
        return
      }
    }

    const orig = buildInitialForm(customer)
    const changes: Record<string, string> = {}
    for (const k of ['customerType', 'fullName', 'phone', 'email', 'address'] as const) {
      if (form[k].trim() !== orig[k].trim()) {
        changes[k] = form[k].trim()
      }
    }
    if (form.customerType === 'individual') {
      if (form.customerType !== orig.customerType || form.cccd.trim() !== orig.cccd.trim()) {
        changes.cccd = form.cccd.trim()
      }
    } else {
      for (const k of ['taxCode', 'representativeName', 'representativePhone'] as const) {
        if (form.customerType !== orig.customerType || form[k].trim() !== orig[k].trim()) {
          changes[k] = form[k].trim()
        }
      }
    }

    if (Object.keys(changes).length === 0) {
      setError('Bạn chưa thay đổi thông tin nào so với hồ sơ hiện tại.')
      return
    }

    setSubmitting(true)
    try {
      const saved = editingTicket
        ? await portalTicketService.updateTicket(editingTicket._id, {
            title: title.trim(),
            description: description.trim(),
            changes,
          })
        : await portalTicketService.createTicket({
            type: 'PROFILE_CHANGE',
            title: title.trim(),
            description: description.trim(),
            changes,
          })
      toast.success(
        editingTicket
          ? 'Đã cập nhật yêu cầu đổi thông tin'
          : 'Đã gửi yêu cầu đổi thông tin chờ quản trị viên duyệt'
      )
      onSaved(saved)
    } catch (err) {
      setError(getApiErrorMessage(err, 'Không thể gửi yêu cầu đổi thông tin'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-canvas/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="surface flex max-h-[90vh] w-full max-w-2xl flex-col p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-4 border-b border-line pb-3">
          <div>
            <h2 className="text-base font-semibold text-fg">
              {editingTicket
                ? 'Cập nhật yêu cầu đổi thông tin'
                : 'Yêu cầu thay đổi thông tin tài khoản'}
            </h2>
            <p className="mt-1 text-xs text-fg-muted">
              Thay đổi cần được quản trị viên duyệt trước khi áp dụng và cập nhật sang hóa đơn chưa
              thanh toán. Nhân viên phụ trách không thể tự thay đổi tại đây.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn btn-ghost"
            aria-label="Đóng"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 overflow-y-auto pr-1">
          {error && (
            <div role="alert" className="alert-error py-2 text-xs">
              {error}
            </div>
          )}

          <div>
            <label className="label" htmlFor="profile-req-title">
              Tiêu đề yêu cầu *
            </label>
            <input
              id="profile-req-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="field"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Loại khách hàng</label>
              <select
                value={form.customerType}
                onChange={(e) => updateField('customerType', e.target.value as CustomerType)}
                className="field"
              >
                <option value="individual">Cá nhân</option>
                <option value="business">Doanh nghiệp</option>
              </select>
            </div>
            <div>
              <label className="label">
                {form.customerType === 'business' ? 'Tên doanh nghiệp *' : 'Họ và tên *'}
              </label>
              <input
                required
                value={form.fullName}
                onChange={(e) => updateField('fullName', e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="label">Số điện thoại *</label>
              <input
                required
                value={form.phone}
                onChange={(e) => updateField('phone', e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="label">Email *</label>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                className="field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Địa chỉ</label>
              <input
                value={form.address}
                onChange={(e) => updateField('address', e.target.value)}
                className="field"
              />
            </div>

            {form.customerType === 'individual' ? (
              <div>
                <label className="label">Số CCCD (12 chữ số) *</label>
                <input
                  required
                  value={form.cccd}
                  onChange={(e) => updateField('cccd', e.target.value)}
                  className="field"
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="label">Mã số thuế *</label>
                  <input
                    required
                    value={form.taxCode}
                    onChange={(e) => updateField('taxCode', e.target.value)}
                    className="field"
                  />
                </div>
                <div>
                  <label className="label">Người đại diện *</label>
                  <input
                    required
                    value={form.representativeName}
                    onChange={(e) => updateField('representativeName', e.target.value)}
                    className="field"
                  />
                </div>
                <div>
                  <label className="label">SĐT người đại diện *</label>
                  <input
                    required
                    value={form.representativePhone}
                    onChange={(e) => updateField('representativePhone', e.target.value)}
                    className="field"
                  />
                </div>
              </>
            )}
          </div>

          <div>
            <label className="label" htmlFor="profile-req-desc">
              Ghi chú thêm (nếu có)
            </label>
            <textarea
              id="profile-req-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ví dụ: Đổi thông tin xuất hóa đơn VAT mới..."
              className="field"
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={onClose} disabled={submitting} className="btn btn-ghost">
              Hủy
            </button>
            <button type="submit" disabled={submitting} className="btn btn-primary">
              <Send className="size-4 shrink-0" aria-hidden />
              <span>{submitting ? 'Đang gửi...' : 'Gửi yêu cầu'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
