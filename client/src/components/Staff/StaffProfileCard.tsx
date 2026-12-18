import { CalendarDays, Mail, Phone, UserRound } from 'lucide-react'
import { Badge } from '../ui/Badge'
import { getRoleLabel } from '../../utils/roleLabel'

interface StaffProfileData {
  displayName: string
  username: string
  role: string
  isActive: boolean
  email: string
  phone?: string | null
  createdAt: string | Date
}

interface Props {
  staff: StaffProfileData
}

export function StaffProfileCard({ staff }: Props) {
  return (
    <section className="surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex size-12 items-center justify-center rounded-xl bg-rev/10 text-rev">
            <UserRound className="size-6" />
          </span>
          <div>
            <h1 className="text-xl font-semibold text-mist-100">{staff.displayName}</h1>
            <p className="mt-1 text-sm text-mist-400">
              @{staff.username} · {getRoleLabel(staff.role)}
            </p>
          </div>
        </div>
        <Badge tone={staff.isActive ? 'success' : 'neutral'}>
          {staff.isActive ? 'Đang hoạt động' : 'Đã vô hiệu hóa'}
        </Badge>
      </div>
      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-mist-300">
        <span className="inline-flex items-center gap-2">
          <Mail className="size-4 text-mist-400" />
          {staff.email}
        </span>
        <span className="inline-flex items-center gap-2">
          <Phone className="size-4 text-mist-400" />
          {staff.phone || 'Chưa cập nhật số điện thoại'}
        </span>
        <span className="inline-flex items-center gap-2">
          <CalendarDays className="size-4 text-mist-400" />
          Tham gia {new Intl.DateTimeFormat('vi-VN').format(new Date(staff.createdAt))}
        </span>
      </div>
    </section>
  )
}