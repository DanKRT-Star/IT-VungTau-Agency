# IT VungTau Agency

Hệ thống quản lý nội bộ và cổng khách hàng cho agency: khách hàng, nhà cung cấp, dịch vụ / gói, dự án, hóa đơn,
workspace (bảng công việc), chỉ tiêu, KPI nhân sự và nhật ký thao tác.

## Cấu trúc

| Thư mục | Nội dung |
|---|---|
| `server/` | API Node.js (Express 5, MongoDB / Mongoose). Xem `server/PERMISSIONS.md` về phân quyền. Module mới đặt trong `server/modules/`. |
| `client-internal/` | Giao diện nội bộ: React 19 + TypeScript + Vite, Tailwind, Zustand (dev port `5173`). |
| `client-customer/` | Cổng khách hàng: React 19 + TypeScript + Vite, Tailwind (dev port `5174`). |

## Chạy local

```bash
# Backend (cần file server/.env)
cd server && npm install && npm run dev

# Frontend nội bộ (port 5173)
cd client-internal && npm install && npm run dev

# Frontend cổng khách hàng (port 5174)
cd client-customer && npm install && npm run dev
```

## Kiểm tra trước khi merge

```bash
cd server && npm test
cd client-internal && npm run lint && npm run build
cd client-customer && npm run lint && npm run build
```

CI (`.github/workflows/ci.yml`) chạy các lệnh trên cho mỗi push / pull request.

## Triển khai Vercel & Render

- **Vercel:** tạo 2 project riêng nối cùng repo, đặt **Root Directory** lần lượt là `client-internal` và `client-customer`. Mỗi app có `vercel.json` riêng với rewrite `/api/:path*` về Render để cookie cùng domain và CSP `connect-src` cho phép `'self'`, `https://it-vungtau-agency.onrender.com`, `wss://it-vungtau-agency.onrender.com`.
- **Render (CORS):** đặt `CLIENT_URL` gồm các domain frontend phân cách bằng dấu phẩy (vd `https://internal.example.com,https://portal.example.com`).

## Quy ước code

- **Backend:** route khai báo quyền bằng `requirePermission(...)`; controller bọc bằng `asyncHandler`;
  lỗi trả bằng `fail(res, status, message)`; hằng số dùng chung để trong `utils/constants.js`. Module mới đặt trong `server/modules/`.
- **Tên file:** controller `xxxController.js`, route `xxxRoutes.js`, middleware `xxxMiddleware.js` (camelCase).
- **Frontend:** gọi API qua `services/`, state qua `stores/`, component theo thư mục tính năng,
  tên component PascalCase trùng tên file.

## Biến môi trường tùy chọn liên quan bảo mật

- `REFRESH_COOKIE_SAMESITE` (`lax` | `strict` | `none`, mặc định `none` ở production): đặt `lax` nếu
  frontend luôn gọi API cùng domain qua Vercel rewrite.
- `TRUST_PROXY_HOPS`: số lớp proxy phía trước server (mặc định 1).
- `REQUIRE_SERVICE_TICKET` (`true` | `false`, mặc định `false`): đặt `true` khi nhân viên đã sẵn sàng để bắt buộc phải có ticket `APPROVED` (dùng một lần) khi tạo dự án mới (`PROJECT_CREATE`, Admin duyệt), thêm gói (`SERVICE_ADD`), gia hạn gói (`SERVICE_RENEW`), hủy hoặc bỏ hủy gói (`SERVICE_CANCEL`).
