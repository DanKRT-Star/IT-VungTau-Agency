import { Menu } from '@base-ui/react/menu'
import { Check, ChevronDown } from 'lucide-react'
import type { ServiceCatalog } from '../../types/service'
import { Reveal } from '../Animation/Reveal'
import { ServiceForm } from './ServiceForm'

export function ServiceListSidebar({
  services,
  activeId,
  canCreate = false,
  onSelect,
}: {
  services: ServiceCatalog[]
  activeId: string
  canCreate?: boolean
  onSelect: (serviceId: string) => void
}) {
  const activeService = services.find((s) => s._id === activeId)

  return (
    <>
      {/* Mobile / < lg: dropdown chọn loại dịch vụ full chiều ngang */}
      <div className="order-first min-w-0 lg:hidden">
        <Menu.Root>
          <Menu.Trigger
            aria-label="Chọn loại dịch vụ"
            className="group surface flex h-12 w-full min-w-0 items-center justify-between gap-2.5 px-3.5 text-left transition-colors hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning"
          >
            <span className="min-w-0 flex-1">
              {activeService ? (
                <>
                  <span className="block truncate text-sm font-semibold text-fg">
                    {activeService.name}
                  </span>
                  <span className="block truncate text-[11px] text-fg-muted">
                    {activeService.code}
                  </span>
                </>
              ) : (
                <span className="block truncate text-sm text-fg-muted">
                  Chưa có loại dịch vụ nào
                </span>
              )}
            </span>

            <span className="flex shrink-0 items-center gap-2">
              {activeService && (
                <span className="rounded-full border border-line-strong bg-hover px-2 py-0.5 text-[11px] text-fg tabular-nums">
                  {activeService.packages.length}
                </span>
              )}
              <ChevronDown
                className="size-4 text-fg-muted transition-transform duration-150 group-data-popup-open:rotate-180"
                aria-hidden
              />
            </span>
          </Menu.Trigger>

          <Menu.Portal>
            <Menu.Positioner side="bottom" align="start" sideOffset={8} className="z-50">
              <Menu.Popup className="scroll-dark max-h-[60svh] w-(--anchor-width) max-w-[calc(100vw-2rem)] origin-(--transform-origin) overflow-y-auto rounded-xl border border-line-strong bg-surface p-1.5 shadow-xl shadow-overlay/25 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:duration-150 data-open:ease-out data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-closed:duration-150 data-closed:ease-in">
                <Menu.Group>
                  <Menu.GroupLabel className="px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-fg-muted uppercase">
                    Loại dịch vụ ({services.length})
                  </Menu.GroupLabel>

                  {services.length === 0 ? (
                    <p className="px-2.5 py-3 text-center text-xs text-fg-muted">
                      Chưa có loại dịch vụ nào.
                    </p>
                  ) : (
                    services.map((s) => {
                      const active = s._id === activeId
                      return (
                        <Menu.Item
                          key={s._id}
                          onClick={() => onSelect(s._id)}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm outline-hidden transition-colors data-highlighted:bg-hover/80 ${
                            active
                              ? 'bg-success/15 text-success data-highlighted:bg-success/20'
                              : 'text-fg-soft data-highlighted:text-fg'
                          }`}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{s.name}</span>
                            <span className="block truncate text-[11px] text-fg-muted">
                              {s.code}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <span className="rounded-full border border-line-strong bg-hover px-2 py-0.5 text-[11px] text-fg tabular-nums">
                              {s.packages.length}
                            </span>
                            {active && <Check className="size-4 text-success" aria-hidden />}
                          </span>
                        </Menu.Item>
                      )
                    })
                  )}
                </Menu.Group>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </div>

      {/* Từ lg: cột phải cao đúng 1 màn hình, dính đầu trang; form giữ chiều cao vừa nội dung,
          danh sách chiếm phần còn lại và tự cuộn dọc. */}
      <aside
        aria-label="Loại dịch vụ"
        className="hidden min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:order-last lg:flex lg:h-[calc(100svh-6rem)] lg:max-h-[calc(100svh-6rem)]"
      >
        <Reveal className="flex min-h-0 flex-1 flex-col">
          <section className="surface flex min-h-0 flex-1 flex-col p-3">
            <h2 className="shrink-0 px-2 pb-2 text-sm font-semibold text-fg">
              Loại dịch vụ ({services.length})
            </h2>

            {services.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-fg-muted">Chưa có loại dịch vụ nào.</p>
            ) : (
              <ul className="scroll-dark min-h-0 flex-1 space-y-1 overflow-x-hidden overflow-y-auto p-1">
                {services.map((s) => {
                  const active = s._id === activeId
                  return (
                    <li key={s._id}>
                      <button
                        type="button"
                        aria-current={active ? 'true' : undefined}
                        onClick={() => onSelect(s._id)}
                        className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success ${
                          active
                            ? 'border-success/40 bg-success/15 text-success'
                            : 'border-transparent text-fg-soft hover:bg-hover/60 hover:text-fg'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{s.name}</span>
                          <span className="block truncate text-[11px] text-fg-muted">{s.code}</span>
                        </span>
                        <span className="shrink-0 rounded-full border border-line-strong bg-hover px-2 py-0.5 text-[11px] text-fg tabular-nums">
                          {s.packages.length}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </Reveal>

        {canCreate && (
          <Reveal delay={40} className="shrink-0">
            <ServiceForm />
          </Reveal>
        )}
      </aside>
    </>
  )
}
