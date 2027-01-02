// Dev: gọi thẳng backend local. Production: gọi cùng domain (/api/v1), Vercel chuyển tiếp sang backend
// theo vercel.json nên cookie đăng nhập là cookie cùng domain. Đặt VITE_API_URL để ghi đè.
export const API_BASE_URL: string =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? 'http://localhost:5000/api/v1' : '/api/v1')

// Socket.io nối thẳng tới backend (Render) để không bị proxy Vercel chặn WebSocket
export const SOCKET_URL: string =
  import.meta.env.VITE_SOCKET_URL ||
  (import.meta.env.DEV
    ? 'http://localhost:5000'
    : 'https://it-vungtau-agency.onrender.com')
