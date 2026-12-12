import { useState } from 'react'
import { Crown } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { StatsOverview } from '../../types/stats'
import { SegmentedTabs } from '../ui/SegmentedTabs'
import { idx, rowCls } from './helpers'
import { Card, Empty } from './ui'

type PackageTab = 'best-selling' | 'unsold'

const linkCls =
  'block truncate font-medium text-mist-100 transition-colors hover:text-rev hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rev'

function CountBadge({ value }: { value: number }) {
  return (
    <span className="rounded-full border border-ink-600 bg-ink-700 px-1.5 py-0.5 text-[10px] font-medium text-mist-100 tabular-nums">
      {value}
    </span>
  )
}

function PackageName({
  serviceId,
  packageId,
  name,
}: {
  serviceId?: string | null
  packageId?: string | null
  name: string
}) {
  if (serviceId && packageId) {
    return (
      <Link
        to={`/services?serviceId=${encodeURIComponent(serviceId)}&packageId=${encodeURIComponent(packageId)}`}
        className={linkCls}
      >
        {name}
      </Link>
    )
  }
  return <span className="block truncate font-medium text-mist-100">{name}</span>
}

// Số liệu 6 tháng gần nhất do backend cố định, không đổi theo bộ lọc thời gian
export function PackagesCard({ data }: { data: StatsOverview }) {
  const [tab, setTab] = useState<PackageTab>('best-selling')

  return (
    <Card title="Gói dịch vụ trong 6 tháng" delay={80}>
      <div className="min-w-0 space-y-3">
        <SegmentedTabs<PackageTab>
          ariaLabel="Gói dịch vụ trong 6 tháng"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'best-selling',
              label: (
                <span className="inline-flex items-center justify-center gap-1.5">
                  Bán chạy <CountBadge value={data.topPackages.length} />
                </span>
              ),
            },
            {
              value: 'unsold',
              label: (
                <span className="inline-flex items-center justify-center gap-1.5">
                  Chưa bán được <CountBadge value={data.deadPackages.length} />
                </span>
              ),
            },
          ]}
        />

        {/* key đổi theo tab => danh sách mount lại, các hàng trượt vào lần nữa */}
        <div role="tabpanel" key={tab}>
          {tab === 'best-selling' ? (
            data.topPackages.length === 0 ? (
              <Empty text="Chưa có gói nào phát sinh bán hoặc gia hạn trong 6 tháng." />
            ) : (
              <ul className="scroll-dark max-h-72 divide-y divide-ink-700/70 overflow-y-auto pr-1 text-[13px]">
                {data.topPackages.map((pkg, i) => (
                  <li
                    key={pkg.packageId}
                    className={`${rowCls} flex items-center justify-between gap-3 py-2`}
                    style={idx(i)}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {i < 3 && (
                        <span className="flex shrink-0 items-center gap-1 text-rank">
                          <Crown className="rank-crown size-4" aria-hidden="true" />
                          <span className="text-[11px] font-semibold tabular-nums">#{i + 1}</span>
                        </span>
                      )}
                      <span className="min-w-0">
                        <PackageName
                          serviceId={pkg.serviceId}
                          packageId={pkg.packageId}
                          name={pkg.packageName}
                        />
                        <span className="block text-xs text-mist-400">{pkg.serviceName}</span>
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span
                        title="Số giao dịch bán mới và gia hạn trong 6 tháng gần nhất"
                        className="rounded-full border border-ink-600 bg-ink-700 px-2 py-0.5 text-[11px] text-mist-100 tabular-nums"
                      >
                        {pkg.recentTransactions} đã bán
                      </span>
                      <span className="mt-1 block text-[10px] text-mist-400 tabular-nums">
                        {pkg.activeProjectCount} đang dùng
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )
          ) : data.deadPackages.length === 0 ? (
            <Empty text="Mọi gói trong danh mục đều có phát sinh trong 6 tháng." />
          ) : (
            <ul className="scroll-dark max-h-72 divide-y divide-ink-700/70 overflow-y-auto pr-1 text-[13px]">
              {data.deadPackages.map((pkg, i) => (
                <li
                  key={pkg.packageId}
                  className={`${rowCls} flex items-center justify-between gap-3 py-2`}
                  style={idx(i)}
                >
                  <span className="min-w-0">
                    <PackageName
                      serviceId={pkg.serviceId}
                      packageId={pkg.packageId}
                      name={pkg.packageName}
                    />
                    <span className="block text-xs text-mist-400">{pkg.serviceName}</span>
                  </span>
                  <span className="shrink-0 text-[11px] text-mist-400 tabular-nums">
                    {pkg.activeProjectCount} đang dùng
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  )
}