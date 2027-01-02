# Phân quyền theo quyền (permission)

- **Quyền** là nguồn sự thật (`User.permissions`). **Role** chỉ là chức danh + *mẫu* để tick sẵn quyền.
- Danh mục quyền và mẫu role nằm ở một chỗ: `domain/permissions.js` (`PERMISSION_GROUPS`, `ROLE_PRESETS`).
  Thêm mẫu mới (vd `accountant`) = thêm một entry vào `ROLE_PRESETS`, không phải sửa route/controller.
- Route dùng `requirePermission('project.manage')` (cần đủ tất cả) / `requireAnyPermission(...)`.
- `admin` luôn có mọi quyền hành động. Quyền loại `trait` (`project.lead`, `kpi.view_own`, `presence.track`) mô tả
  "người này LÀ ai" nên admin không tự có (giữ đúng hành vi cũ: admin không làm lead, không có KPI/chấm công).

## API cho frontend

`GET /api/v1/auth/permissions` (cần `staff.manage`)
```json
{ "groups": [{ "key": "project", "label": "Dự án",
               "permissions": [{ "key": "project.view", "label": "Xem danh sách dự án", "description": "…", "trait": false }] }],
  "presets": { "pm": { "label": "Project Manager", "permissions": ["project.view", "…"] } } }
```
Form tạo nhân sự: chọn role -> `setChecked(presets[role].permissions)`; người dùng tick thêm/bớt; gửi:

`POST /api/v1/auth/users` `{ username, password, email, displayName, role, phone?, permissions? }`
- Bỏ `permissions` -> dùng đúng mẫu của role. Gửi `[]` -> không có quyền nào.

`PATCH /api/v1/auth/users/:id` nhận thêm `permissions` (mảng khóa quyền, thay thế toàn bộ).

`GET /auth/me`, sign-in và `GET /auth/users` trả thêm `permissions` (danh sách quyền thực tế) để ẩn/hiện menu và nút.

## Quy tắc an toàn khi cấp quyền
1. Chỉ cấp được quyền mà chính mình đang có (admin cấp được mọi quyền).
2. Không sửa / vô hiệu hóa tài khoản có quyền vượt quá quyền của mình, và không đụng tới admin.
3. Không tự đổi role, quyền hoặc tự vô hiệu hóa chính mình.
4. Không gỡ `project.lead` của người đang phụ trách dự án.

## Triển khai
Tài khoản cũ chưa có `permissions` được điền theo mẫu role khi server khởi động (`bootstrap/backfillPermissions.js`,
idempotent, không ghi đè quyền đã chỉnh). Trong lúc chưa điền, hệ thống tạm dùng mẫu role nên không ai mất quyền.
Quyền áp dụng ngay ở request kế tiếp vì middleware đọc user từ DB mỗi lần.
