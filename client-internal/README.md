# Client Internal — IT VungTau Agency

Giao diện quản lý nội bộ (React 19 + TypeScript + Vite). Xem `README.md` ở thư mục gốc để biết cách chạy và quy ước chung.

```bash
npm run dev     # chạy dev (mặc định http://localhost:5173, API http://localhost:5000/api/v1, ghi đè bằng VITE_API_URL)
npm run lint
npm run build
```

Lưu ý: `vercel.json` đặt CSP với `connect-src 'self' https://it-vungtau-agency.onrender.com wss://it-vungtau-agency.onrender.com` và rewrite `/api/:path*` về Render để cookie đăng nhập là cookie cùng domain. Nếu đặt `VITE_API_URL` trỏ sang domain khác ở production thì phải thêm domain đó vào `connect-src`.
