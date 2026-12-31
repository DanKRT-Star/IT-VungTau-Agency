import type { StatsOverview } from '../../types/stats'
import { CountUp } from './animation'
import { idx, pctFmt, rowCls, th } from './helpers'
import { Card, Churn, Empty, Money } from './ui'

export function VendorsCard({ data }: { data: StatsOverview }) {
  return (
    <Card title="Hiệu quả theo nhà cung cấp">
      {data.vendors.length === 0 ? (
        <Empty />
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-105 text-[13px]">
          <thead className="table-head text-left">
            <tr>
              <th className={th}>Nhà cung cấp</th>
              <th className={`${th} text-right`}>Doanh thu</th>
              <th className={`${th} text-right`}>Biên LN</th>
              <th className={`${th} text-right`}>Rời bỏ</th>
            </tr>
          </thead>
          <tbody className="table-body">
            {data.vendors.map((v, i) => (
              <tr key={v.id} className={rowCls} style={idx(i)}>
                <td className="w-full py-2 font-medium text-fg">{v.name}</td>
                <td className="py-2 pl-3 text-right whitespace-nowrap text-fg-soft tabular-nums">
                  <Money value={v.revenue} />
                </td>
                <td className="py-2 pl-3 text-right whitespace-nowrap tabular-nums">
                  <CountUp value={v.marginPct} format={pctFmt} />
                </td>
                <td className="py-2 pl-3 text-right whitespace-nowrap tabular-nums">
                  <Churn value={v.churnRatePct} />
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