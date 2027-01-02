import { io, type Socket } from 'socket.io-client'
import { toast } from 'sonner'
import { SOCKET_URL } from '../configs/api'
import { useAuthStore } from '../stores/useAuthStore'

let socket: Socket | null = null
let refreshingForSocket = false
let lastAuthRefreshAt = 0

const AUTH_REFRESH_COOLDOWN_MS = 3_000
const RECOVERABLE_AUTH_ERROR_RE =
  /access token|thiếu access token|phiên đăng nhập đã kết thúc/i
const ACCOUNT_DISABLED_ERROR_RE = /tài khoản nhân sự không khả dụng/i

const attachCoreListeners = (instance: Socket) => {
  instance.on('connect_error', (err) => {
    const message = err?.message || ''
    if (ACCOUNT_DISABLED_ERROR_RE.test(message)) {
      const auth = useAuthStore.getState()
      if (auth.accessToken || auth.user) {
        auth.clearSessionLocal()
        toast.error(message || 'Tài khoản không khả dụng.')
      }
      instance.disconnect()
      return
    }

    if (!RECOVERABLE_AUTH_ERROR_RE.test(message)) return
    if (!useAuthStore.getState().accessToken) return
    if (refreshingForSocket || Date.now() - lastAuthRefreshAt < AUTH_REFRESH_COOLDOWN_MS) return

    refreshingForSocket = true
    lastAuthRefreshAt = Date.now()
    void useAuthStore
      .getState()
      .refreshSession()
      .then((freshToken) => {
        if (freshToken && socket === instance && !instance.connected) {
          instance.connect()
        }
      })
      .finally(() => {
        refreshingForSocket = false
      })
  })

  instance.on('auth:session_revoked', (payload?: { reason?: string }) => {
    const auth = useAuthStore.getState()
    if (!auth.accessToken && !auth.user) {
      instance.disconnect()
      return
    }
    auth.clearSessionLocal()
    instance.disconnect()
    toast.warning(payload?.reason || 'Phiên đăng nhập đã kết thúc.')
  })
}

export const getInternalSocket = (): Socket => {
  if (!socket) {
    socket = io(SOCKET_URL, {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      auth: (cb) => {
        cb({ token: useAuthStore.getState().accessToken || '' })
      },
    })
    attachCoreListeners(socket)
  }
  return socket
}

export const connectInternalSocket = (): Socket | null => {
  const token = useAuthStore.getState().accessToken
  if (!token) return null
  const s = getInternalSocket()
  if (!s.connected) {
    s.connect()
  }
  return s
}

export const disconnectInternalSocket = () => {
  refreshingForSocket = false
  lastAuthRefreshAt = 0
  if (socket) {
    socket.disconnect()
  }
}
