import type { StatsOverview } from '../../types/stats'
import { CountUp } from './animation'
import { idx, pctFmt, rowCls, th, vndFmt } from './helpers'
import { Card, Churn, Empty } from './ui'

export function VendorsCard({ data }: { data: StatsOverview }) {
  return (
    <Card title="Hiệu quả theo nhà cung cấp">
      {data.vendors.length === 0 ? (
        <Empty />
      ) : (
        <table className="w-full text-[13px]">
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
                <td className="py-2 font-medium text-mist-100">{v.name}</td>
                <td className="py-2 text-right text-mist-300 tabular-nums">
                  <CountUp value={v.revenue} format={vndFmt} />
                </td>
                <td className="py-2 text-right tabular-nums">
                  <CountUp value={v.marginPct} format={pctFmt} />
                </td>
                <td className="py-2 text-right tabular-nums">
                  <Churn value={v.churnRatePct} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}