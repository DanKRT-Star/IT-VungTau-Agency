# IT VungTau Agency

Hệ thống quản lý nội bộ cho agency: khách hàng, nhà cung cấp, dịch vụ / gói, dự án, hóa đơn,
workspace (bảng công việc), chỉ tiêu, KPI nhân sự và nhật ký thao tác.

## Cấu trúc

| Thư mục | Nội dung |
|---|---|
| `server/` | API Node.js (Express 5, MongoDB / Mongoose). Xem `server/PERMISSIONS.md` về phân quyền. |
| `client/` | Giao diện React 19 + TypeScript + Vite, Tailwind, Zustand. |

## Chạy local

```bash
# Backend (cần file server/.env)
cd server && npm install && npm run dev

# Frontend
cd client && npm install && npm run dev
```

## Kiểm tra trước khi merge

```bash
cd server && npm test
cd client && npm run lint && npm run build
```

CI (`.github/workflows/ci.yml`) chạy các lệnh trên cho mỗi push / pull request.

## Quy ước code

- **Backend:** route khai báo quyền bằng `requirePermission(...)`; controller bọc bằng `asyncHandler`;
  lỗi trả bằng `fail(res, status, message)`; hằng số dùng chung để trong `utils/constants.js`.
- **Tên file:** controller `xxxController.js`, route `xxxRoutes.js`, middleware `xxxMiddleware.js` (camelCase).
- **Frontend:** gọi API qua `services/`, state qua `stores/`, component theo thư mục tính năng,
  tên component PascalCase trùng tên file.

## Biến môi trường tùy chọn liên quan bảo mật

- `REFRESH_COOKIE_SAMESITE` (`lax` | `strict` | `none`, mặc định `none` ở production): đặt `lax` nếu
  frontend luôn gọi API cùng domain qua Vercel rewrite.
- `TRUST_PROXY_HOPS`: số lớp proxy phía trước server (mặc định 1).
