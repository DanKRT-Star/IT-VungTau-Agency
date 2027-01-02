import { useEffect, type CSSProperties } from 'react'
import { Outlet } from 'react-router-dom'
import { SidebarProvider } from './components/ui/sidebar'
import { AppSidebar } from './components/ui/AppSidebar'
import { AppNavbar } from './components/ui/AppNavbar'
import { TooltipProvider } from './components/ui/tooltip'
import { useAuthStore } from './stores/useAuthStore'
import { useStaffStore } from './stores/useStaffStore'
import { connectInternalSocket, disconnectInternalSocket } from './services/socketClient'
import { hasPermission, PERM } from './utils/permissions'

export function App() {
  const isAuthenticated = useAuthStore((state) => Boolean(state.accessToken))
  // Chỉ tài khoản có quyền presence.track mới được ghi nhận thời gian làm việc
  const tracksPresence = useAuthStore((state) =>
    hasPermission(state.user, PERM.presenceTrack)
  )

  useEffect(() => {
    if (isAuthenticated) {
      connectInternalSocket()
    } else {
      disconnectInternalSocket()
    }
    return () => {
      disconnectInternalSocket()
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (!isAuthenticated || !tracksPresence) return

    let lastHeartbeatAt = 0
    let heartbeatInFlight = false
    const heartbeat = () => {
      if (
        document.visibilityState !== 'visible' ||
        heartbeatInFlight ||
        Date.now() - lastHeartbeatAt < 30_000
      ) {
        return
      }

      lastHeartbeatAt = Date.now()
      heartbeatInFlight = true
      void useStaffStore
        .getState()
        .recordPresenceHeartbeat()
        .catch((error: unknown) => {
          console.error('Không thể cập nhật trạng thái hoạt động của nhân sự:', error)
        })
        .finally(() => {
          heartbeatInFlight = false
        })
    }

    heartbeat()
    const activityEvents = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart']
    activityEvents.forEach((eventName) =>
      window.addEventListener(eventName, heartbeat, { passive: true })
    )
    return () => {
      activityEvents.forEach((eventName) => window.removeEventListener(eventName, heartbeat))
    }
  }, [isAuthenticated, tracksPresence])

  return (
    <TooltipProvider delay={0}>
      <SidebarProvider
        defaultOpen={typeof window !== 'undefined' ? window.innerWidth >= 1024 : true}
        style={{ '--sidebar-width-icon': '4.5rem' } as CSSProperties}
      >
        <div className="relative flex min-h-screen w-full flex-col">
          <AppNavbar />
          <main className="relative z-0 min-w-0 flex-1 p-4 pb-28 md:p-6">
            <div className="mx-auto flex min-h-[calc(100svh-6.5rem)] w-full items-stretch gap-4 md:gap-6">
              <AppSidebar />
              <section className="min-w-0 flex-1 py-1 md:py-0">
                <div className="mx-auto w-full min-w-0 ">
                  <Outlet />
                </div>
              </section>
            </div>
          </main>
        </div>
      </SidebarProvider>
    </TooltipProvider>
  )
}

export default App