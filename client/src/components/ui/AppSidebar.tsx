import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useLocation } from 'react-router-dom'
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
} from './sidebar'
import logoImg from '../../assets/Logo.png'
import { NAV_ITEMS } from '../../configs/nav'
import { useServiceStore } from '../../stores/useServiceStore'
import { useAuthStore } from '../../stores/useAuthStore'
import { hasAnyPermission, hasPermission, PERM } from '../../utils/permissions'

// Mục đang chọn: nền nhạt + vạch sáng bên trái + icon đổi màu
const navBtn =
  'relative transition-colors duration-200 ' +
  'data-active:bg-sidebar-accent data-active:bg-linear-to-r data-active:from-success/20 data-active:to-success/5 ' +
  'data-active:font-medium data-active:text-sidebar-accent-foreground ' +
  'data-active:text-success ' +
  'data-active:before:absolute data-active:before:inset-y-1.5 data-active:before:left-0 ' +
  'data-active:before:w-0.5 data-active:before:rounded-full data-active:before:bg-success'

const subBtn = 'transition-colors duration-200 data-[active=true]:text-success'

const PRICE_LIST_PATH = '/services/price-list'

export function AppSidebar() {
  const { pathname, search } = useLocation()
  const { services, fetchServices } = useServiceStore()
  const user = useAuthStore((state) => state.user)
  const canViewServices = hasPermission(user, PERM.serviceView)

  const isServicesRoute = pathname.startsWith('/services')
  const activeServiceId = new URLSearchParams(search).get('serviceId')
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)
  const servicesOpen = manualOpen ?? isServicesRoute

  useEffect(() => {
    if (canViewServices && services.length === 0) {
      fetchServices()
    }
  }, [canViewServices, services.length, fetchServices])

  return (
    <Sidebar
      embedded
      variant="floating"
      collapsible="icon"
      className="sticky top-20 h-[calc(100svh-6rem)] max-h-[calc(100svh-6rem)] min-h-0 self-start"
    >
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              tooltip="IT VŨNG TÀU AGENCY"
              render={<Link to="/dashboard" />}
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
              {NAV_ITEMS.filter(
                (item) => !item.permissions || hasAnyPermission(user, item.permissions)
              ).map(
                (item, index) => {
                  const isServiceItem = item.to === '/services'
                  // Các mục trượt vào lần lượt một lần khi tải trang
                  const enter = { '--i': index } as CSSProperties

                  if (!isServiceItem) {
                    return (
                      <SidebarMenuItem key={item.to} className="nav-in" style={enter}>
                        <SidebarMenuButton
                          render={<Link to={item.to} />}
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
                          render={<Link to={item.to} onClick={() => setManualOpen(true)} />}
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
                              render={<Link to={PRICE_LIST_PATH} />}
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
                                    render={<Link to={targetUrl} />}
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
                }
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
