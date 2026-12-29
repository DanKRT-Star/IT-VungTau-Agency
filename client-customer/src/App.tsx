import { Layers, MessageCircle, Moon, Sun, TicketCheck, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Logo from './assets/Logo.png'
import { LiquidSidebar, type LiquidNavItem } from './components/LiquidNav/LiquidSidebar'
import { LiquidBottomBar } from './components/LiquidNav/LiquidBottomBar'
import { NotificationBell } from './components/Notification/NotificationBell'
import { FullscreenButton } from './components/FullscreenButton'
import { connectPortalSocket, disconnectPortalSocket } from './services/socketClient'
import { useMobileComposerStore } from './stores/useMobileComposerStore'
import { usePortalAuthStore } from './stores/usePortalAuthStore'
import { applyTheme, getSavedTheme, type Theme } from './utils/theme'

const CUSTOMER_NAV = [
  { to: '/services', label: 'Dịch vụ của tôi', icon: Layers },
  { to: '/tickets', label: 'Yêu cầu & Ticket', icon: TicketCheck },
  { to: '/chat', label: 'Chat hỗ trợ', icon: MessageCircle },
  { to: '/change-password', label: 'Tài khoản & Mật khẩu', icon: User },
] as const

export function App() {
  const { pathname } = useLocation()
  const customer = usePortalAuthStore((s) => s.customer)
  const accessToken = usePortalAuthStore((s) => s.accessToken)
  const mobileComposer = useMobileComposerStore((s) => s.composer)
  const [theme, setTheme] = useState<Theme>(() => getSavedTheme())

  useEffect(() => {
    if (accessToken && !customer?.mustChangePassword) {
      connectPortalSocket()
    } else {
      disconnectPortalSocket()
    }
    return () => {
      disconnectPortalSocket()
    }
  }, [accessToken, customer?.mustChangePassword])

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    applyTheme(next)
    setTheme(next)
  }

  const showNav = !customer?.mustChangePassword
  const navItems: LiquidNavItem[] = CUSTOMER_NAV.map((item) => ({
    id: item.to,
    label: item.label,
    to: item.to,
    icon: item.icon,
    isActive: pathname.startsWith(item.to),
  }))

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <div className="flex items-center gap-2.5">
            <img src={Logo} alt="IT VungTau Agency" className="h-8 w-auto" />
            <div className="hidden sm:block">
              <p className="text-xs font-semibold text-fg">IT VungTau Agency</p>
              <p className="text-[11px] text-fg-muted">Cổng khách hàng</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {customer && (
              <span className="hidden text-xs text-fg-muted md:inline">
                @{customer.username}
              </span>
            )}
            {showNav && <NotificationBell />}
            <FullscreenButton />
            <button
              type="button"
              onClick={toggleTheme}
              className="btn btn-ghost px-2.5 py-1.5"
              aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
            >
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </div>
      </header>

      <main
        className={`mx-auto flex w-full max-w-6xl flex-1 items-start gap-6 p-4 md:p-6 ${
          showNav ? 'pb-28 md:pb-6' : ''
        }`}
      >
        {showNav && (
          <div className="sticky top-20 z-10 hidden shrink-0 md:block">
            <LiquidSidebar items={navItems} />
          </div>
        )}

        <section className="min-w-0 flex-1">
          <Outlet />
        </section>
      </main>

      {showNav && (
        <div className="md:hidden">
          <LiquidBottomBar items={navItems} composer={mobileComposer} />
        </div>
      )}
    </div>
  )
}

export default App
