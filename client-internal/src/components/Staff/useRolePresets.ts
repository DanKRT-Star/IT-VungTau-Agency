import { useEffect, useMemo } from 'react'
import { usePermissions } from '../../hooks/usePermissions'
import { useStaffStore } from '../../stores/useStaffStore'
import type { PermissionKey, RolePreset } from '../../types/auth'

// Mẫu dự phòng khi chưa tải được danh mục quyền: chỉ có tên role, không có danh sách quyền
const FALLBACK_ROLES: Record<string, RolePreset> = {
  pm: { label: 'Project Manager (KT)', permissions: [] },
  dev: { label: 'Developer (Dev)', permissions: [] },
  sales: { label: 'Kinh doanh (Sales)', permissions: [] },
}

// Tải danh mục quyền + mẫu role (GET /auth/permissions) một lần cho các form cấp quyền
export function useRolePresets() {
  const { canManageStaff } = usePermissions()
  const catalog = useStaffStore((s) => s.permissionCatalog)
  const loading = useStaffStore((s) => s.permissionCatalogLoading)
  const error = useStaffStore((s) => s.permissionCatalogError)
  const fetchPermissionCatalog = useStaffStore((s) => s.fetchPermissionCatalog)

  useEffect(() => {
    // Endpoint GET /auth/permissions yêu cầu staff.manage; tránh gọi gây 403 khi chỉ xem nhân sự / KPI / hiện diện
    if (!canManageStaff) return
    void fetchPermissionCatalog()
  }, [canManageStaff, fetchPermissionCatalog])

  const presets = useMemo<Record<string, RolePreset>>(
    () => (catalog && Object.keys(catalog.presets).length > 0 ? catalog.presets : FALLBACK_ROLES),
    [catalog]
  )

  const getPresetPermissions = (role: string): PermissionKey[] => presets[role]?.permissions ?? []

  return { catalog, presets, loading, error, getPresetPermissions }
}
