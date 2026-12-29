import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

const AVATAR_TONES = {
  success: 'bg-success/10 text-success ring-success/25',
  warning: 'bg-warning/10 text-warning ring-warning/25',
  primary: 'bg-primary/10 text-primary ring-primary/25',
  neutral: 'bg-hover text-fg-soft ring-line-strong',
} as const

export interface InfoCardField {
  label: string
  value: ReactNode
  icon: LucideIcon
  /** Kéo dài 2 cột trên tablet/desktop cho nội dung dài (VD: địa chỉ, email) */
  wide?: boolean
  /** Dùng số dạng tabular-nums (SĐT, MST, CCCD, ngày tháng) */
  tabular?: boolean
}

export interface InfoCardProps {
  /** Tên chính (họ tên, tên khách hàng, tên NCC...) */
  title: ReactNode
  /** Thông tin phụ hiển thị cạnh/dưới tên (VD: username, MST...) */
  subtitle?: ReactNode
  /** Ký tự đại diện khi không truyền avatarIcon */
  avatarText?: string
  /** Icon đại diện thay cho ký tự */
  avatarIcon?: LucideIcon
  /** Tông màu của khung avatar */
  avatarTone?: keyof typeof AVATAR_TONES
  /** Badge trạng thái / loại */
  badge?: ReactNode
  /** Nút thao tác hoặc thẻ tóm tắt bên phải (ở mobile xếp bên dưới tiêu đề) */
  actions?: ReactNode
  /** Danh sách ô thông tin dạng [khung icon | nhãn + giá trị] */
  fields?: InfoCardField[]
  /** Khối nội dung bổ sung dưới danh sách thông tin */
  children?: ReactNode
  className?: string
}

export function InfoCard({
  title,
  subtitle,
  avatarText,
  avatarIcon: AvatarIcon,
  avatarTone = 'success',
  badge,
  actions,
  fields,
  children,
  className = '',
}: InfoCardProps) {
  const initial = avatarText?.trim().charAt(0).toUpperCase() || '?'

  return (
    <section className={`surface p-4 sm:p-5 ${className}`}>
      {/* Header: mobile căn giữa, từ sm trở lên xếp ngang */}
      <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
        <div className="flex flex-col items-center gap-3 sm:min-w-0 sm:flex-row sm:gap-4">
          <div
            className={`flex size-16 shrink-0 items-center justify-center rounded-2xl text-2xl font-semibold ring-1 sm:size-14 sm:text-xl ${AVATAR_TONES[avatarTone]}`}
          >
            {AvatarIcon ? (
              <AvatarIcon className="size-7 sm:size-6" aria-hidden />
            ) : (
              initial
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline justify-center gap-x-2 gap-y-0.5 sm:justify-start">
              <h1 className="wrap-break-word text-lg font-semibold tracking-tight text-fg sm:text-xl">
                {title}
              </h1>
              {subtitle && (
                <span className="wrap-break-word text-sm text-fg-muted">{subtitle}</span>
              )}
            </div>
            {badge && (
              <div className="mt-1.5 flex flex-wrap justify-center gap-1.5 sm:justify-start">
                {badge}
              </div>
            )}
          </div>
        </div>

        {actions && (
          <div className="flex flex-wrap items-center justify-center gap-2 sm:shrink-0 sm:justify-end">
            {actions}
          </div>
        )}
      </div>

      {/* Lưới ô thông tin có khung chứa icon */}
      {fields && fields.length > 0 && (
        <dl className="mt-4 grid grid-cols-1 gap-2.5 border-t border-line pt-4 sm:grid-cols-2 lg:grid-cols-3">
          {fields.map((field) => {
            const Icon = field.icon
            return (
              <div
                key={field.label}
                className={`flex min-w-0 items-center gap-3 rounded-xl border border-line bg-subtle/60 px-3 py-2.5 ${
                  field.wide ? 'sm:col-span-2' : ''
                }`}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted">
                  <Icon className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <dt className="text-[11px] font-medium text-fg-muted">{field.label}</dt>
                  <dd
                    className={`mt-0.5 wrap-break-word text-sm font-medium text-fg ${
                      field.tabular ? 'tabular-nums' : ''
                    }`}
                  >
                    {field.value || '-'}
                  </dd>
                </div>
              </div>
            )
          })}
        </dl>
      )}

      {children && <div className="mt-4">{children}</div>}
    </section>
  )
}
