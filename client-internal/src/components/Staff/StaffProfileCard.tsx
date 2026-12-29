import { CalendarDays, Mail, Phone, ShieldCheck, UserRound } from 'lucide-react'
import { Badge } from '../ui/Badge'
import { InfoCard } from '../ui/InfoCard'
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
    <InfoCard
      title={staff.displayName}
      subtitle={`@${staff.username}`}
      avatarIcon={UserRound}
      badge={
        <Badge tone={staff.isActive ? 'success' : 'neutral'}>
          {staff.isActive ? 'Đang hoạt động' : 'Đã vô hiệu hóa'}
        </Badge>
      }
      fields={[
        {
          label: 'Vai trò',
          value: getRoleLabel(staff.role),
          icon: ShieldCheck,
        },
        {
          label: 'Ngày tham gia',
          value: new Intl.DateTimeFormat('vi-VN').format(new Date(staff.createdAt)),
          icon: CalendarDays,
          tabular: true,
        },
        {
          label: 'Email',
          value: staff.email || '-',
          icon: Mail,
        },
        {
          label: 'Số điện thoại',
          value: staff.phone || 'Chưa cập nhật',
          icon: Phone,
          tabular: true,
        },
      ]}
    />
  )
}