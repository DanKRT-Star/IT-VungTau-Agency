import type { PermissionCatalog } from '../types/auth'

// Nhãn dự phòng khi chưa có danh mục quyền từ server (hoặc người xem không có quyền staff.manage để tải nó)
const FALLBACK_ROLE_LABELS: Record<string, string> = {
  admin: 'Quản trị viên',
  pm: 'Project Manager',
  dev: 'Developer',
  sales: 'Kinh doanh',
}

// Ưu tiên nhãn từ mẫu role của backend (ROLE_PRESETS) để mẫu mới như "accountant" tự có tên đúng
export const getRoleLabel = (role: string, catalog?: PermissionCatalog | null): string =>
  catalog?.presets[role]?.label ?? FALLBACK_ROLE_LABELS[role] ?? role
