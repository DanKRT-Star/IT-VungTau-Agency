import { useMemo, type ReactNode } from 'react'
import type { StatsOverview } from '../../types/stats'
import { CountUp } from './animation'
import { compact, idx, intFmt, pctFmt, rowCls, th } from './helpers'
import { Card, Churn, Empty } from './ui'

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-mist-400">{label}</dt>
      <dd className="mt-0.5 text-[13px] font-medium text-mist-100 tabular-nums">{children}</dd>
    </div>
  )
}

export function ServicesCard({ data }: { data: StatsOverview }) {
  const maxServiceRevenue = useMemo(
    () => Math.max(1, ...data.services.map((s) => s.revenue)),
    [data.services]
  )

  return (
    <Card title="Hiệu quả theo loại dịch vụ">
      {data.services.length === 0 ? (
        <Empty />
      ) : (
        <>
          {/* Điện thoại: mỗi dịch vụ là một thẻ, không phải cuộn ngang */}
          <ul className="space-y-3 md:hidden">
            {data.services.map((s, i) => (
              <li
                key={s.id}
                className="row-in rounded-xl border border-ink-700 bg-ink-900/60 p-3"
                style={idx(i)}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-sm font-medium text-mist-100">{s.name}</span>
                  <span className="shrink-0 text-sm font-semibold text-mist-100 tabular-nums">
                    <CountUp value={s.revenue} format={compact} />
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-700">
                  <div
                    className="grow-x h-full rounded-full bg-warning"
                    style={{
                      width: `${(s.revenue / maxServiceRevenue) * 100}%`,
                      ...idx(i),
                    }}
                  />
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5">
                  <Stat label="Bán mới">
                    <CountUp value={s.sold} format={intFmt} />
                  </Stat>
                  <Stat label="Gia hạn">
                    <CountUp value={s.renewals} format={intFmt} />
                  </Stat>
                  <Stat label="Đang chạy">
                    <CountUp value={s.running} format={intFmt} />
                  </Stat>
                  <Stat label="Biên LN">
                    <CountUp value={s.marginPct} format={pctFmt} />
                  </Stat>
                  <Stat label="Tỷ lệ gia hạn">
                    <CountUp value={s.renewalRatePct} format={pctFmt} />
                  </Stat>
                  <Stat label="Rời bỏ">
                    <Churn value={s.churnRatePct} />
                  </Stat>
                </dl>
              </li>
            ))}
          </ul>

          {/* Từ md trở lên: bảng đầy đủ */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-[13px]">
              <thead className="table-head text-left">
                <tr>
                  <th className={th}>Dịch vụ</th>
                  <th className={th}>Doanh thu</th>
                  <th className={`${th} text-right`}>Bán mới</th>
                  <th className={`${th} text-right`}>Gia hạn</th>
                  <th className={`${th} text-right`}>Đang chạy</th>
                  <th className={`${th} text-right`}>Biên LN</th>
                  <th className={`${th} text-right`}>Tỷ lệ gia hạn</th>
                  <th className={`${th} text-right`}>Rời bỏ</th>
                </tr>
              </thead>
              <tbody className="table-body">
                {data.services.map((s, i) => (
                  <tr key={s.id} className={rowCls} style={idx(i)}>
                    <td className="py-2.5 font-medium text-mist-100">{s.name}</td>
                    <td className="min-w-45 py-2.5">
                      <div className="flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-700">
                          <div
                            className="grow-x h-full rounded-full bg-warning"
                            style={{
                              width: `${(s.revenue / maxServiceRevenue) * 100}%`,
                              ...idx(i),
                            }}
                          />
                        </div>
                        <span className="w-20 text-right text-mist-300 tabular-nums">
                          <CountUp value={s.revenue} format={compact} />
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      <CountUp value={s.sold} format={intFmt} />
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      <CountUp value={s.renewals} format={intFmt} />
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      <CountUp value={s.running} format={intFmt} />
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      <CountUp value={s.marginPct} format={pctFmt} />
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      <CountUp value={s.renewalRatePct} format={pctFmt} />
                    </td>
                    <td className="py-2.5 text-right tabular-nums">
                      <Churn value={s.churnRatePct} />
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