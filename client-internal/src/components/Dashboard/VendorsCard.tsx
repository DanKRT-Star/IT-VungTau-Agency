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
        <>
          {/* Điện thoại: mỗi nhà cung cấp là một thẻ, không phải cuộn ngang */}
          <ul className="space-y-2.5 sm:hidden">
            {data.vendors.map((v, i) => (
              <li
                key={v.id}
                className="row-in rounded-xl border border-line bg-subtle/60 p-3"
                style={idx(i)}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 wrap-break-word text-sm font-medium text-fg">
                    {v.name}
                  </span>
                  <span className="shrink-0 text-sm font-semibold whitespace-nowrap text-fg tabular-nums">
                    <Money value={v.revenue} />
                  </span>
                </div>
                <dl className="mt-2.5 grid grid-cols-2 gap-3 border-t border-line/60 pt-2.5">
                  <div className="min-w-0">
                    <dt className="text-[11px] text-fg-muted">Biên LN</dt>
                    <dd className="mt-0.5 text-[13px] font-medium text-fg tabular-nums">
                      <CountUp value={v.marginPct} format={pctFmt} />
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] text-fg-muted">Rời bỏ</dt>
                    <dd className="mt-0.5 text-[13px] font-medium text-fg tabular-nums">
                      <Churn value={v.churnRatePct} />
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>

          {/* Từ sm trở lên: bảng đầy đủ */}
          <div className="hidden w-full overflow-x-auto sm:block">
            <table className="w-full min-w-90 text-[13px]">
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
        </>
      )}
    </Card>
  )
}