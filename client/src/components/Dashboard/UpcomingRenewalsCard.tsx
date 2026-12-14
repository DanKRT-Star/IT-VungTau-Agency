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
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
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
              className={`rounded-xl border p-2.5 text-left transition-all sm:p-3 duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rev ${
                selected
                  ? '-translate-y-0.5 border-rev bg-rev/10'
                  : urgent
                    ? 'border-warning/30 bg-warning/8 hover:bg-warning/12'
                    : 'border-ink-700 bg-ink-900/60 hover:border-warning'
              }`}
            >
              <div className="text-[11px] text-mist-400">{label}</div>
              <div
                className={`mt-1 text-[13px] font-semibold tabular-nums sm:text-sm ${
                  urgent ? 'text-warning' : 'text-mist-100'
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
            className="scroll-dark max-h-80 divide-y divide-ink-700/70 overflow-y-auto pr-1"
          >
            {data.upcomingRenewals[renewalWindow].map((item, i) => (
              <li
                key={`${item.projectId}-${item.serviceItemId}`}
                className={`${rowCls} flex flex-col gap-1.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4`}
                style={idx(i)}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-mist-100">
                    {item.projectName}
                  </div>
                  <div className="mt-1 text-xs text-mist-400 sm:truncate">
                    {item.customerId ? (
                      <Link
                        to={`/customers/${encodeURIComponent(item.customerId)}`}
                        className="transition-colors hover:text-rev hover:underline"
                      >
                        {item.customerName}
                      </Link>
                    ) : (
                      item.customerName
                    )}{' '}
                    · {item.serviceName} ·{' '}
                    {item.packageId && item.serviceId ? (
                      <Link
                        to={`/services?serviceId=${encodeURIComponent(item.serviceId)}&packageId=${encodeURIComponent(item.packageId)}`}
                        className="transition-colors hover:text-rev hover:underline"
                      >
                        {item.packageName}
                      </Link>
                    ) : (
                      item.packageName
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-baseline justify-between gap-3 sm:block sm:text-right">
                  <div className="text-sm font-semibold text-mist-100 tabular-nums">
                    {formatVND(item.value)}
                  </div>
                  <div className="text-xs text-mist-400 sm:mt-1">
                    Hết hạn {new Date(item.endDate).toLocaleDateString('vi-VN')}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {data.summary.scheduledChurnMrr > 0 && (
        <p className="mt-4 text-xs text-warning">
          Đã báo hủy: sẽ mất {formatVND(data.summary.scheduledChurnMrr)} MRR khi đến hạn.
        </p>
      )}
    </Card>
  )
}