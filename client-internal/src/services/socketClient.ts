import { io, type Socket } from 'socket.io-client'
import { SOCKET_URL } from '../configs/api'
import { useAuthStore } from '../stores/useAuthStore'

let socket: Socket | null = null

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
  if (socket) {
    socket.disconnect()
  }
}
