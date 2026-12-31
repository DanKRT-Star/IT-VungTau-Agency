import { send } from '#utils/response.js'
import { getPermissionCatalog } from '#domain/permissions.js'

// GET /auth/permissions
// Trả danh mục quyền (theo nhóm, để vẽ checkbox) và mẫu quyền của từng role (để tick sẵn khi chọn role):
//   { groups: [{ key, label, permissions: [{ key, label, description?, trait? }] }],
//     presets: { pm: { label, permissions: [...] }, ... } }
export const getPermissionCatalogHandler = (req, res) =>
  send(res, getPermissionCatalog())
