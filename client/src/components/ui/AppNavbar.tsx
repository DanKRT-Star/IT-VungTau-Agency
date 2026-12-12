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
    <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-ink-700 bg-ink-950/70 px-4 backdrop-blur-md">
      <SidebarTrigger className="text-mist-300 hover:bg-ink-700 hover:text-mist-100" />
      <Separator orientation="vertical" className="mr-2 h-full bg-ink-700" />
      <h1 className="text-sm font-semibold text-mist-100">{title}</h1>
      <div className="ml-auto">
        <button className='mr-2 btn btn-ghost'>
          <Link to={'/personal'}>
              <User className='size-4'/>
          </Link>
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="theme-toggle mr-2 btn btn-ghost"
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