import type { ServiceCatalog } from '../../types/service'
import { Reveal } from '../Animation/Reveal'
import { ServiceForm } from './ServiceForm'

export function ServiceListSidebar({
  services,
  activeId,
  onSelect,
}: {
  services: ServiceCatalog[]
  activeId: string
  onSelect: (serviceId: string) => void
}) {
  return (
    // Mobile: nằm trên cùng, danh sách cao tối đa 18rem rồi cuộn.
    // Từ lg: cột phải cao đúng 1 màn hình, dính đầu trang; form giữ chiều cao vừa nội dung,
    // danh sách chiếm phần còn lại và tự cuộn dọc.
    <aside
      aria-label="Loại dịch vụ"
      className="order-first flex min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:order-last lg:h-[calc(100svh-6rem)] lg:max-h-[calc(100svh-6rem)]"
    >
      <Reveal className="flex max-h-72 min-h-0 flex-1 flex-col lg:max-h-none">
        <section className="surface flex min-h-0 flex-1 flex-col p-3">
          <h2 className="shrink-0 px-2 pb-2 text-sm font-semibold text-mist-100">
            Loại dịch vụ ({services.length})
          </h2>

          {services.length === 0 ? (
            <p className="px-2 py-4 text-center text-xs text-mist-400">Chưa có loại dịch vụ nào.</p>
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
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rev ${
                        active
                          ? 'border-rev/40 bg-rev/15 text-rev'
                          : 'border-transparent text-mist-300 hover:bg-ink-700/60 hover:text-mist-100'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{s.name}</span>
                        <span className="block truncate text-[11px] text-mist-400">{s.code}</span>
                      </span>
                      <span className="shrink-0 rounded-full border border-ink-600 bg-ink-700 px-2 py-0.5 text-[11px] text-mist-100 tabular-nums">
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

      <Reveal delay={40} className="shrink-0">
        <ServiceForm />
      </Reveal>
    </aside>
  )
}
