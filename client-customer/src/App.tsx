import { Layers, MessageCircle, Moon, ReceiptText, Search, Sun, TicketCheck, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Logo from './assets/Logo.png'
import { LiquidSidebar, type LiquidNavItem } from './components/LiquidNav/LiquidSidebar'
import { LiquidBottomBar, type LiquidBottomBarItem } from './components/LiquidNav/LiquidBottomBar'
import { NotificationBell } from './components/Notification/NotificationBell'
import { FullscreenButton } from './components/FullscreenButton'
import { GlobalSearch, GlobalSearchPanel } from './components/GlobalSearch'
import { connectPortalSocket, disconnectPortalSocket } from './services/socketClient'
import { useMobileComposerStore } from './stores/useMobileComposerStore'
import { useMobileSearchStore } from './stores/useMobileSearchStore'
import { usePortalAuthStore } from './stores/usePortalAuthStore'
import { applyTheme, getSavedTheme, type Theme } from './utils/theme'

const CUSTOMER_NAV = [
  { to: '/services', label: 'Dịch vụ của tôi', icon: Layers },
  { to: '/invoices', label: 'Hóa đơn', icon: ReceiptText },
  { to: '/tickets', label: 'Yêu cầu & Ticket', icon: TicketCheck },
  { to: '/chat', label: 'Chat hỗ trợ', icon: MessageCircle },
  { to: '/change-password', label: 'Tài khoản & Mật khẩu', icon: User },
] as const

export function App() {
  const { pathname } = useLocation()
  const customer = usePortalAuthStore((s) => s.customer)
  const customerId = customer?._id ?? null
  const socketEnabled = usePortalAuthStore((s) =>
    Boolean(s.accessToken && s.customer && !s.customer.mustChangePassword)
  )
  const mobileComposer = useMobileComposerStore((s) => s.composer)
  const mobileSearchOpen = useMobileSearchStore((s) => s.open)
  const openMobileSearch = useMobileSearchStore((s) => s.openSearch)
  const closeMobileSearch = useMobileSearchStore((s) => s.closeSearch)
  const [theme, setTheme] = useState<Theme>(() => getSavedTheme())

  useEffect(() => {
    if (socketEnabled && customerId) {
      connectPortalSocket()
    } else {
      disconnectPortalSocket()
    }
    return () => {
      disconnectPortalSocket()
    }
  }, [socketEnabled, customerId])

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

  const bottomItems: LiquidBottomBarItem[] = [
    ...navItems.slice(0, 4),
    {
      id: '__search__',
      label: 'Tìm kiếm nhanh',
      icon: Search,
      isActive: mobileSearchOpen,
      ariaExpanded: mobileSearchOpen,
      onClick: openMobileSearch,
    },
    navItems[4],
  ]

  return (
    <div className="flex min-h-dvh flex-col bg-canvas text-fg">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex shrink-0 items-center gap-2.5">
              <img src={Logo} alt="IT VungTau Agency" width={32} height={32} className="size-8 shrink-0 object-contain" />
              <div className="hidden sm:block">
                <p className="text-xs font-semibold text-fg">IT VungTau Agency</p>
                <p className="text-[11px] text-fg-muted">Cổng khách hàng</p>
              </div>
            </div>
            {showNav && (
              <div className="hidden md:ml-2 md:block md:flex-1">
                <GlobalSearch />
              </div>
            )}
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
          <LiquidBottomBar
            items={bottomItems}
            composer={mobileComposer}
            searchOpen={mobileSearchOpen}
            onSearchClose={closeMobileSearch}
            renderSearch={(close) => <GlobalSearchPanel onClose={close} liquid />}
          />
        </div>
      )}
    </div>
  )
}

export default App
