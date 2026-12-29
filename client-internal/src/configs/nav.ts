import {
  LayoutDashboard,
  Users,
  Building2,
  Package,
  FolderKanban,
  ClipboardList,
  UserPlus,
  ReceiptText,
  SquareKanban,
  TicketCheck,
  MessageCircle,
} from 'lucide-react'

import type { PermissionKey } from '../types/auth'
import { PERM } from '../utils/permissions'

// permissions: hiện mục khi người dùng có ÍT NHẤT MỘT quyền này. Bỏ trống = ai đăng nhập cũng thấy.
export const NAV_ITEMS: {
  to: string
  label: string
  icon: typeof LayoutDashboard
  permissions?: PermissionKey[]
}[] = [
  { to: '/dashboard', label: 'Tổng quan', icon: LayoutDashboard },
  { to: '/customers', label: 'Khách hàng', icon: Users, permissions: [PERM.customerView] },
  { to: '/chat', label: 'Chat khách hàng', icon: MessageCircle, permissions: [PERM.customerView] },
  { to: '/tickets', label: 'Ticket & Yêu cầu', icon: TicketCheck, permissions: [PERM.ticketView] },
  {
    to: '/vendors',
    label: 'NCC & Supporter',
    icon: Building2,
    permissions: [PERM.vendorView, PERM.supporterView],
  },
  { to: '/services', label: 'Dịch vụ & Gói', icon: Package, permissions: [PERM.serviceView] },
  {
    to: '/projects',
    label: 'Dự án & Nhắc hạn',
    icon: FolderKanban,
    permissions: [PERM.projectView],
  },
  { to: '/invoices', label: 'Hóa đơn', icon: ReceiptText, permissions: [PERM.invoiceView] },
  { to: '/workspace', label: 'Workspace', icon: SquareKanban },
  { to: '/staff', label: 'Nhân sự', icon: UserPlus, permissions: [PERM.staffManage] },
  {
    to: '/audit-logs',
    label: 'Nhật ký kiểm toán',
    icon: ClipboardList,
    permissions: [PERM.auditView],
  },
]
