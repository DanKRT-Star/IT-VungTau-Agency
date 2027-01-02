import { Crown } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { StatsOverview } from '../../types/stats'
import { idx, rowCls, th } from './helpers'
import { Card, Empty, Money } from './ui'

export function TopCustomersCard({ data }: { data: StatsOverview }) {
  return (
    <Card title="Top khách hàng theo doanh thu" delay={80}>
      {data.topCustomers.length === 0 ? (
        <Empty />
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-95 text-[13px]">
          <thead className="table-head text-left">
            <tr>
              <th className={th}>Khách hàng</th>
              <th className={`${th} text-right`}>Doanh thu</th>
              <th className={`${th} text-right`}>Lợi nhuận</th>
            </tr>
          </thead>
          <tbody className="table-body">
            {data.topCustomers.map((c, i) => (
              <tr key={c.id} className={rowCls} style={idx(i)}>
                <td className="w-full max-w-0 py-2 font-medium text-fg">
                  <span className="flex min-w-0 items-center gap-2">
                    {i < 3 && (
                      <span className="flex shrink-0 items-center gap-1 text-warning">
                        <Crown className="rank-crown size-4" aria-hidden="true" />
                        <span className="text-[11px] font-semibold tabular-nums">#{i + 1}</span>
                      </span>
                    )}
                    {c.id ? (
                      <Link
                        to={`/customers/${encodeURIComponent(c.id)}`}
                        className="truncate transition-colors hover:text-success hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success"
                      >
                        {c.name}
                      </Link>
                    ) : (
                      <span className="truncate">{c.name}</span>
                    )}
                  </span>
                </td>
                <td className="py-2 pl-3 text-right whitespace-nowrap text-fg-soft tabular-nums">
                  <Money value={c.revenue} />
                </td>
                <td className="py-2 pl-3 text-right whitespace-nowrap text-success tabular-nums">
                  <Money value={c.profit} />
                </td>
              </tr>
            ))}
          </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}