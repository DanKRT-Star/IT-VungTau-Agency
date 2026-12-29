import { useEffect, useMemo } from 'react'
import { useStaffStore } from '../../stores/useStaffStore'
import type { PermissionKey, RolePreset } from '../../types/auth'

// Mẫu dự phòng khi chưa tải được danh mục quyền: chỉ có tên role, không có danh sách quyền
const FALLBACK_ROLES: Record<string, RolePreset> = {
  pm: { label: 'Project Manager (PM)', permissions: [] },
  dev: { label: 'Developer (Dev)', permissions: [] },
  sales: { label: 'Kinh doanh (Sales)', permissions: [] },
}

// Tải danh mục quyền + mẫu role (GET /auth/permissions) một lần cho các form cấp quyền
export function useRolePresets() {
  const catalog = useStaffStore((s) => s.permissionCatalog)
  const loading = useStaffStore((s) => s.permissionCatalogLoading)
  const error = useStaffStore((s) => s.permissionCatalogError)
  const fetchPermissionCatalog = useStaffStore((s) => s.fetchPermissionCatalog)

  useEffect(() => {
    void fetchPermissionCatalog()
  }, [fetchPermissionCatalog])

  const presets = useMemo<Record<string, RolePreset>>(
    () => (catalog && Object.keys(catalog.presets).length > 0 ? catalog.presets : FALLBACK_ROLES),
    [catalog]
  )

  const getPresetPermissions = (role: string): PermissionKey[] => presets[role]?.permissions ?? []

  return { catalog, presets, loading, error, getPresetPermissions }
}
