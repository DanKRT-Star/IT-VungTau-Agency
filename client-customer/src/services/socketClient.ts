import { io, type Socket } from 'socket.io-client'
import { SOCKET_URL } from '../configs/api'
import { usePortalAuthStore } from '../stores/usePortalAuthStore'

let socket: Socket | null = null

export const getPortalSocket = (): Socket => {
  if (!socket) {
    socket = io(SOCKET_URL, {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      auth: (cb) => {
        cb({ token: usePortalAuthStore.getState().accessToken || '' })
      },
    })
  }
  return socket
}

export const connectPortalSocket = (): Socket | null => {
  const token = usePortalAuthStore.getState().accessToken
  if (!token) return null
  const s = getPortalSocket()
  if (!s.connected) {
    s.connect()
  }
  return s
}

export const disconnectPortalSocket = () => {
  if (socket) {
    socket.disconnect()
  }
}
