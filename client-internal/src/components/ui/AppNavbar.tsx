import { useLocation, useNavigate } from 'react-router-dom'
import { Menu } from '@base-ui/react/menu'
import { LogOut, Moon, Sparkles, Sun, User } from 'lucide-react'
import { SidebarTrigger } from './sidebar'
import { Separator } from './separator'
import { NAV_ITEMS } from '../../configs/nav'
import { useTheme } from '../../hooks/useTheme'
import { useAuthStore } from '../../stores/useAuthStore'
import { NotificationBell } from '../Notification/NotificationBell'
import { FullscreenButton } from './FullscreenButton'
import { GlobalSearch } from './GlobalSearch'

export function AppNavbar() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()
  const loading = useAuthStore((s) => s.loading)
  const title = NAV_ITEMS.find((i) => pathname.startsWith(i.to))?.label ?? ''

  const handleSignOut = async () => {
    await useAuthStore.getState().signOut()
    navigate('/login', { replace: true })
  }

  return (
    // Nền trong suốt + blur: nội dung cuộn qua phía sau vẫn mờ mờ thấy, quầng sáng không bị che hẳn
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface/85 px-3 backdrop-blur-md sm:px-4">
      <SidebarTrigger className="hidden text-fg-soft hover:bg-hover hover:text-fg md:inline-flex" />
      <Separator orientation="vertical" className="mr-1 hidden h-full bg-hover sm:mr-2 md:block" />
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-fg md:max-w-52 md:flex-none md:shrink-0">
          {title}
        </p>
        <GlobalSearch />
      </div>
      {/* Một hàng cố định, không xuống dòng; nút icon vuông cho gọn trên điện thoại */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <NotificationBell />
        <FullscreenButton />
        <button
          type="button"
          onClick={toggleTheme}
          className="theme-toggle btn btn-ghost size-9 px-0 py-0"
          aria-label={`Chuyển sang giao diện ${theme === 'light' ? 'tối' : theme === 'dark' ? 'kính mờ' : 'sáng'}`}
          title={`Chuyển sang giao diện ${theme === 'light' ? 'tối' : theme === 'dark' ? 'kính mờ' : 'sáng'}`}
        >
          {theme === 'light' ? (
            <Moon className="size-4" />
          ) : theme === 'dark' ? (
            <Sparkles className="size-4" />
          ) : (
            <Sun className="size-4" />
          )}
        </button>

        <Menu.Root>
          <Menu.Trigger
            className="btn btn-ghost size-9 px-0 py-0"
            aria-label="Tài khoản"
            title="Tài khoản"
          >
            <User className="size-4" aria-hidden />
          </Menu.Trigger>

          <Menu.Portal>
            <Menu.Positioner side="bottom" align="end" sideOffset={8} className="z-50">
              <Menu.Popup className="min-w-44 origin-(--transform-origin) rounded-xl border border-line-strong bg-surface p-1.5 shadow-xl shadow-overlay/25 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:duration-150 data-open:ease-out data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-closed:duration-150 data-closed:ease-in">
                <Menu.Item
                  onClick={() => navigate('/personal')}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-fg-soft outline-hidden transition-colors data-highlighted:bg-hover data-highlighted:text-fg"
                >
                  <User className="size-4 shrink-0" aria-hidden />
                  <span>Trang cá nhân</span>
                </Menu.Item>
                <Menu.Item
                  disabled={loading}
                  onClick={handleSignOut}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-danger outline-hidden transition-colors data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-danger/10"
                >
                  <LogOut className="size-4 shrink-0" aria-hidden />
                  <span>Đăng xuất</span>
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </div>
    </header>
  )
}