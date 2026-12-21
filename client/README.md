# Client — IT VungTau Agency

React 19 + TypeScript + Vite. Xem `README.md` ở thư mục gốc để biết cách chạy và quy ước chung.

```bash
npm run dev     # chạy dev (API mặc định http://localhost:5000/api/v1, ghi đè bằng VITE_API_URL)
npm run lint
npm run build
```

Lưu ý: `vercel.json` đặt CSP với `connect-src 'self'`. Nếu đặt `VITE_API_URL` trỏ sang domain khác ở
production thì phải thêm domain đó vào `connect-src`.
