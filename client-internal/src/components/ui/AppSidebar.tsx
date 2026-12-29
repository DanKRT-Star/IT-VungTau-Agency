import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { LayoutDashboard, Menu, Plus, Search } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarSeparator,
  useSidebar,
} from './sidebar'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip'
import LiquidSidebar, { type LiquidSidebarItem } from '../LiquidSidebar/LiquidSidebar'
import LiquidBottomBar, { type LiquidBottomBarItem } from '../LiquidSidebar/LiquidBottomBar'
import logoImg from '../../assets/Logo.png'
import { NAV_ITEMS } from '../../configs/nav'
import { useServiceStore } from '../../stores/useServiceStore'
import { useAuthStore } from '../../stores/useAuthStore'
import { useMobileCreateStore } from '../../stores/useMobileCreateStore'
import { useMobileComposerStore } from '../../stores/useMobileComposerStore'
import { useMobileSearchStore } from '../../stores/useMobileSearchStore'
import { GlobalSearchPanel } from './GlobalSearch'
import { hasAnyPermission, hasPermission, PERM } from '../../utils/permissions'

// Mục đang chọn: nền cam nhạt + vạch cam bên trái + icon/chữ đổi màu cam
const navBtn =
  'relative transition-colors duration-200 ' +
  'data-active:bg-sidebar-accent data-active:bg-linear-to-r data-active:from-warning/20 data-active:to-warning/5 ' +
  'data-active:font-medium data-active:text-warning ' +
  'data-active:before:absolute data-active:before:inset-y-1.5 data-active:before:left-0 ' +
  'data-active:before:w-0.5 data-active:before:rounded-full data-active:before:bg-warning'

const subBtn = 'transition-colors duration-200 data-[active=true]:text-warning'

const PRICE_LIST_PATH = '/services/price-list'

export function AppSidebar() {
  const { pathname, search } = useLocation()
  const { state, isMobile, openMobile, setOpenMobile } = useSidebar()
  const { services, fetchServices } = useServiceStore()
  const user = useAuthStore((state) => state.user)
  const mobileCreateAction = useMobileCreateStore((state) => state.action)
  const mobileComposer = useMobileComposerStore((state) => state.composer)
  const mobileSearchOpen = useMobileSearchStore((state) => state.open)
  const openMobileSearch = useMobileSearchStore((state) => state.openSearch)
  const closeMobileSearch = useMobileSearchStore((state) => state.closeSearch)
  const canViewServices = hasPermission(user, PERM.serviceView)

  const isServicesRoute = pathname.startsWith('/services')
  const activeServiceId = new URLSearchParams(search).get('serviceId')
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)
  const servicesOpen = manualOpen ?? isServicesRoute

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.permissions || hasAnyPermission(user, item.permissions)
  )

  useEffect(() => {
    if (canViewServices && services.length === 0) {
      fetchServices()
    }
  }, [canViewServices, services.length, fetchServices])

  const isLiquidRail = !isMobile && state === 'collapsed'
  const closeMobile = () => {
    if (isMobile) setOpenMobile(false)
  }

  const dashboardItem = visibleItems.find((item) => item.to === '/dashboard')
  const chatItem = visibleItems.find((item) => item.to === '/chat')
  const ticketItem = visibleItems.find((item) => item.to === '/tickets')

  const isDashboardActive = !openMobile && pathname.startsWith('/dashboard')
  const isChatActive = !openMobile && pathname.startsWith('/chat')
  const isTicketsActive = !openMobile && pathname.startsWith('/tickets')
  const promotedPaths = new Set([
    '/dashboard',
    ...(chatItem ? ['/chat'] : []),
    ...(ticketItem ? ['/tickets'] : []),
  ])
  const isOtherSidebarRouteActive = visibleItems.some(
    (item) => !promotedPaths.has(item.to) && pathname.startsWith(item.to)
  )

  const bottomItems: LiquidBottomBarItem[] = [
    {
      id: '/dashboard',
      label: dashboardItem?.label ?? 'Tổng quan',
      to: '/dashboard',
      icon: dashboardItem?.icon ?? LayoutDashboard,
      isActive: isDashboardActive,
    },
    ...(chatItem
      ? [
          {
            id: '/chat',
            label: chatItem.label,
            to: chatItem.to,
            icon: chatItem.icon,
            isActive: isChatActive,
          },
        ]
      : []),
    {
      id: '__create__',
      label: mobileCreateAction?.label ?? 'Trang này chưa có thao tác tạo mới',
      icon: Plus,
      isActive: false,
      disabled: !mobileCreateAction,
      onClick: () => {
        if (openMobile) setOpenMobile(false)
        mobileCreateAction?.onTrigger()
      },
    },
    ...(ticketItem
      ? [
          {
            id: '/tickets',
            label: ticketItem.label,
            to: ticketItem.to,
            icon: ticketItem.icon,
            isActive: isTicketsActive,
          },
        ]
      : []),
    {
      id: '__search__',
      label: 'Tìm kiếm nhanh',
      icon: Search,
      isActive: mobileSearchOpen,
      ariaExpanded: mobileSearchOpen,
      onClick: () => {
        if (openMobile) setOpenMobile(false)
        openMobileSearch()
      },
    },
    {
      id: '__menu__',
      label: 'Mở menu điều hướng',
      icon: Menu,
      isActive: openMobile || isOtherSidebarRouteActive,
      ariaExpanded: openMobile,
      onClick: () => setOpenMobile(true),
    },
  ]

  const liquidItems: LiquidSidebarItem[] = visibleItems.map((item) => {
    const isServiceItem = item.to === '/services'
    if (!isServiceItem) {
      return {
        id: item.to,
        label: item.label,
        to: item.to,
        icon: item.icon,
        isActive: pathname.startsWith(item.to),
      }
    }

    return {
      id: item.to,
      label: item.label,
      to: item.to,
      icon: item.icon,
      isActive: isServicesRoute,
      subItems: [
        {
          id: PRICE_LIST_PATH,
          label: 'Bảng giá tổng hợp',
          to: PRICE_LIST_PATH,
          isActive: pathname === PRICE_LIST_PATH,
        },
        ...services.map((service) => ({
          id: service._id,
          label: service.name,
          to: `/services?serviceId=${service._id}`,
          isActive: isServicesRoute && activeServiceId === service._id,
        })),
      ],
      emptySubText: services.length === 0 ? 'Chưa có loại dịch vụ' : undefined,
    }
  })

  return (
    <>
      <Sidebar
        embedded
        bareWhenCollapsed
        variant="floating"
        collapsible="icon"
        className="sticky top-20 h-[calc(100svh-6rem)] max-h-[calc(100svh-6rem)] min-h-0 self-start"
      >
        {isLiquidRail ? (
          <LiquidSidebar
            items={liquidItems}
            header={
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Link
                      to="/dashboard"
                      className="liquid-sidebar-logo"
                      aria-label="IT VŨNG TÀU AGENCY"
                    />
                  }
                >
                  <img
                    src={logoImg}
                    alt="IT Vũng Tàu Agency"
                    className="size-9 shrink-0 rounded-full object-cover"
                  />
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={12}>
                  IT VŨNG TÀU AGENCY
                </TooltipContent>
              </Tooltip>
            }
          />
        ) : (
          <>
            <SidebarHeader>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    size="lg"
                    tooltip="IT VŨNG TÀU AGENCY"
                    render={<Link to="/dashboard" onClick={closeMobile} />}
                    className="gap-2.5 rounded-lg hover:bg-sidebar-accent/70 group-data-[collapsible=icon]:justify-center"
                  >
                    <img
                      src={logoImg}
                      alt="IT Vũng Tàu Agency"
                      className="size-8 shrink-0 rounded-full object-cover"
                    />
                    <span className="truncate text-xs font-bold tracking-wide text-fg group-data-[collapsible=icon]:hidden">
                      IT VŨNG TÀU AGENCY
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarHeader>

            <SidebarSeparator />
            <SidebarContent className="flex-1 overflow-y-auto">
              <SidebarGroup>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {visibleItems.map((item, index) => {
                      const isServiceItem = item.to === '/services'
                      // Các mục trượt vào lần lượt một lần khi tải trang
                      const enter = { '--i': index } as CSSProperties

                      if (!isServiceItem) {
                        return (
                          <SidebarMenuItem key={item.to} className="nav-in" style={enter}>
                            <SidebarMenuButton
                              render={<Link to={item.to} onClick={closeMobile} />}
                              isActive={pathname.startsWith(item.to)}
                              tooltip={item.label}
                              className={navBtn}
                            >
                              <item.icon />
                              <span>{item.label}</span>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        )
                      }

                      return (
                        <SidebarMenuItem key={item.to} className="nav-in" style={enter}>
                          <div className="flex items-center">
                            <SidebarMenuButton
                              render={
                                <Link
                                  to={item.to}
                                  onClick={() => {
                                    setManualOpen(true)
                                    closeMobile()
                                  }}
                                />
                              }
                              isActive={pathname === item.to && !activeServiceId}
                              tooltip={item.label}
                              className={`flex-1 ${navBtn}`}
                            >
                              <item.icon />
                              <span>{item.label}</span>
                            </SidebarMenuButton>
                          </div>

                          {servicesOpen && (
                            <SidebarMenuSub>
                              <SidebarMenuSubItem>
                                <SidebarMenuSubButton
                                  render={<Link to={PRICE_LIST_PATH} onClick={closeMobile} />}
                                  isActive={pathname === PRICE_LIST_PATH}
                                  className={subBtn}
                                >
                                  <span>Bảng giá tổng hợp</span>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                              {services.length === 0 ? (
                                <SidebarMenuSubItem>
                                  <span className="px-2 py-1 text-xs text-fg-muted">
                                    Chưa có loại dịch vụ
                                  </span>
                                </SidebarMenuSubItem>
                              ) : (
                                services.map((service) => {
                                  const targetUrl = `/services?serviceId=${service._id}`
                                  return (
                                    <SidebarMenuSubItem key={service._id}>
                                      <SidebarMenuSubButton
                                        render={<Link to={targetUrl} onClick={closeMobile} />}
                                        isActive={isServicesRoute && activeServiceId === service._id}
                                        className={subBtn}
                                      >
                                        <span>{service.name}</span>
                                      </SidebarMenuSubButton>
                                    </SidebarMenuSubItem>
                                  )
                                })
                              )}
                            </SidebarMenuSub>
                          )}
                        </SidebarMenuItem>
                      )
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
          </>
        )}
      </Sidebar>

      {isMobile && (
        <LiquidBottomBar
          items={bottomItems}
          composer={mobileComposer}
          searchOpen={mobileSearchOpen}
          onSearchClose={closeMobileSearch}
          renderSearch={(close) => <GlobalSearchPanel onClose={close} liquid />}
        />
      )}
    </>
  )
}
