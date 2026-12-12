import {
  LayoutDashboard,
  Users,
  Building2,
  Package,
  FolderKanban,
  ClipboardList,
  UserPlus,
  ReceiptText,
  SquareKanban
} from 'lucide-react'

export const NAV_ITEMS = [
  { to: '/dashboard', label: 'Tổng quan', icon: LayoutDashboard, adminOnly: false },
  { to: '/customers', label: 'Khách hàng', icon: Users, adminOnly: false },
  { to: '/vendors', label: 'NCC & Supporter', icon: Building2, adminOnly: false },
  { to: '/services', label: 'Dịch vụ & Gói', icon: Package, adminOnly: false },
  { to: '/projects', label: 'Dự án & Nhắc hạn', icon: FolderKanban, adminOnly: false },
  { to: '/invoices', label: 'Hóa đơn', icon: ReceiptText, adminOnly: false },
  { to: '/workspace', label: 'Workspace', icon: SquareKanban, adminOnly: false},
  { to: '/staff', label: 'Nhân sự', icon: UserPlus, adminOnly: true },
  { to: '/audit-logs', label: 'Nhật ký kiểm toán', icon: ClipboardList, adminOnly: true },
]