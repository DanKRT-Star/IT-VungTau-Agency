import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { StatsOverview } from '../../types/stats'
import { formatVND } from '../../utils/format'
import { idx, rowCls } from './helpers'
import { Card, Empty, Money } from './ui'

type RenewalWindow = 'next30' | 'next60' | 'next90'

// Nhìn về tương lai từ hôm nay, không đổi theo bộ lọc thời gian
export function UpcomingRenewalsCard({ data }: { data: StatsOverview }) {
  const [renewalWindow, setRenewalWindow] = useState<RenewalWindow>('next30')

  return (
    <Card title="Giá trị gói sắp đến hạn (chưa VAT)">
      <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-3 sm:gap-3">
        {(
          [
            {
              key: 'next30',
              label: '30 ngày',
              value: data.upcomingRenewalValue.next30,
            },
            {
              key: 'next60',
              label: '31–60 ngày',
              value: data.upcomingRenewalValue.next60,
            },
            {
              key: 'next90',
              label: '61–90 ngày',
              value: data.upcomingRenewalValue.next90,
            },
          ] as const
        ).map(({ key, label, value }) => {
          const selected = renewalWindow === key
          const urgent = key === 'next30' && value > 0
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              onClick={() => setRenewalWindow(key)}
              className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success min-[380px]:block min-[380px]:px-2 min-[380px]:py-2.5 sm:p-3 ${
                selected
                  ? '-translate-y-0.5 border-success bg-success/10'
                  : urgent
                    ? 'border-warning/30 bg-warning/8 hover:bg-warning/12'
                    : 'border-line bg-subtle/60 hover:border-warning'
              }`}
            >
              <div className="text-xs whitespace-nowrap text-fg-muted min-[380px]:text-[11px]">
                {label}
              </div>
              <div
                className={`text-[13px] font-semibold whitespace-nowrap tabular-nums min-[380px]:mt-1 sm:text-sm ${
                  urgent ? 'text-warning' : 'text-fg'
                }`}
              >
                <Money value={value} />
              </div>
            </button>
          )
        })}
      </div>

      <div className="mt-4">
        {data.upcomingRenewals[renewalWindow].length === 0 ? (
          <Empty text="Không có gói sắp hết hạn trong khoảng thời gian này." />
        ) : (
          // key đổi theo khoảng => danh sách mount lại, các hàng trượt vào lần nữa
          <ul
            key={renewalWindow}
            className="scroll-dark max-h-96 space-y-2.5 overflow-y-auto pr-1 sm:max-h-80 sm:space-y-0 sm:divide-y sm:divide-line/70"
          >
            {data.upcomingRenewals[renewalWindow].map((item, i) => (
              <li
                key={`${item.projectId}-${item.serviceItemId}`}
                className={`${rowCls} flex flex-col gap-1.5 rounded-xl border border-line bg-subtle/60 p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:rounded-none sm:border-0 sm:bg-transparent sm:px-0 sm:py-3 sm:hover:bg-subtle`}
                style={idx(i)}
              >
                <div className="min-w-0">
                  <div className="wrap-break-word text-sm font-medium text-fg sm:truncate">
                    {item.projectName}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-fg-muted sm:block sm:truncate">
                    {item.customerId ? (
                      <Link
                        to={`/customers/${encodeURIComponent(item.customerId)}`}
                        className="underline-offset-2 transition-colors hover:text-success hover:underline"
                      >
                        {item.customerName}
                      </Link>
                    ) : (
                      <span>{item.customerName}</span>
                    )}
                    <span aria-hidden="true" className="sm:mx-1.5">·</span>
                    <span>{item.serviceName}</span>
                    <span aria-hidden="true" className="sm:mx-1.5">·</span>
                    {item.packageId && item.serviceId ? (
                      <Link
                        to={`/services?serviceId=${encodeURIComponent(item.serviceId)}&packageId=${encodeURIComponent(item.packageId)}`}
                        className="underline-offset-2 transition-colors hover:text-success hover:underline"
                      >
                        {item.packageName}
                      </Link>
                    ) : (
                      <span>{item.packageName}</span>
                    )}
                  </div>
                </div>
                <div className="mt-1.5 flex shrink-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line/60 pt-2 sm:mt-0 sm:block sm:border-0 sm:pt-0 sm:text-right">
                  <div className="text-sm font-semibold whitespace-nowrap text-fg tabular-nums">
                    {formatVND(item.value)}
                  </div>
                  <div className="text-xs whitespace-nowrap text-fg-muted sm:mt-1">
                    Hết hạn {new Date(item.endDate).toLocaleDateString('vi-VN')}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {data.summary.scheduledChurnMrr > 0 && (
        <p className="mt-4 text-xs leading-relaxed text-warning">
          Đã báo hủy: sẽ mất {formatVND(data.summary.scheduledChurnMrr)} MRR khi đến hạn.
        </p>
      )}
    </Card>
  )
}