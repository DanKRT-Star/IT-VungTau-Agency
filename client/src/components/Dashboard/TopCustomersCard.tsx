import { Crown } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { StatsOverview } from '../../types/stats'
import { CountUp } from './animation'
import { idx, rowCls, th, vndFmt } from './helpers'
import { Card, Empty } from './ui'

export function TopCustomersCard({ data }: { data: StatsOverview }) {
  return (
    <Card title="Top khách hàng theo doanh thu" delay={80}>
      {data.topCustomers.length === 0 ? (
        <Empty />
      ) : (
        <table className="w-full text-[13px]">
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
                <td className="py-2 font-medium text-mist-100">
                  <span className="flex min-w-0 items-center gap-2">
                    {i < 3 && (
                      <span className="flex shrink-0 items-center gap-1 text-rank">
                        <Crown className="rank-crown size-4" aria-hidden="true" />
                        <span className="text-[11px] font-semibold tabular-nums">#{i + 1}</span>
                      </span>
                    )}
                    {c.id ? (
                      <Link
                        to={`/customers/${encodeURIComponent(c.id)}`}
                        className="truncate transition-colors hover:text-rev hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rev"
                      >
                        {c.name}
                      </Link>
                    ) : (
                      <span className="truncate">{c.name}</span>
                    )}
                  </span>
                </td>
                <td className="py-2 text-right text-mist-300 tabular-nums">
                  <CountUp value={c.revenue} format={vndFmt} />
                </td>
                <td className="py-2 text-right text-profit tabular-nums">
                  <CountUp value={c.profit} format={vndFmt} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}