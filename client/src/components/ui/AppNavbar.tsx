import { Link, useLocation } from 'react-router-dom'
import { Moon, Sun, User } from 'lucide-react'
import { SidebarTrigger } from './sidebar'
import { Separator } from './separator'
import { NAV_ITEMS } from '../../configs/nav'
import { useTheme } from '../../hooks/useTheme'
import { LogoutButton } from './LogoutButton'

export function AppNavbar() {
  const { pathname } = useLocation()
  const { theme, toggleTheme } = useTheme()
  const title = NAV_ITEMS.find((i) => pathname.startsWith(i.to))?.label ?? ''

  return (
    // Nền trong suốt + blur: nội dung cuộn qua phía sau vẫn mờ mờ thấy, quầng sáng không bị che hẳn
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-ink-700 bg-ink-950/70 px-3 backdrop-blur-md sm:px-4">
      <SidebarTrigger className="text-mist-300 hover:bg-ink-700 hover:text-mist-100" />
      <Separator orientation="vertical" className="mr-1 h-full bg-ink-700 sm:mr-2" />
      <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-mist-100">{title}</h1>
      {/* Một hàng cố định, không xuống dòng; nút icon vuông cho gọn trên điện thoại */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <Link
          to="/personal"
          className="btn btn-ghost size-9 px-0 py-0"
          aria-label="Thông tin cá nhân"
          title="Thông tin cá nhân"
        >
          <User className="size-4" />
        </Link>

        <button
          type="button"
          onClick={toggleTheme}
          className="theme-toggle btn btn-ghost size-9 px-0 py-0"
          aria-label={`Chuyển sang giao diện ${theme === 'dark' ? 'sáng' : 'tối'}`}
          title={`Chuyển sang giao diện ${theme === 'dark' ? 'sáng' : 'tối'}`}
        >
          {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <LogoutButton />
      </div>
    </header>
  )
}