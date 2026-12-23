import type { CSSProperties } from 'react'
import type { ProjectHistoryEntry } from '../../types/project'

const idx = (i: number) => ({ '--i': Math.min(i, 10) }) as CSSProperties

interface Props {
  history?: ProjectHistoryEntry[]
}

export function ProjectHistorySection({ history }: Props) {
  const entries = history || []

  return (
    <div className="surface p-6">
      <h2 className="mb-4 text-base font-semibold text-fg">
        Lịch Sử Cập Nhật & Thay Đổi ({entries.length})
      </h2>

      {entries.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-muted">
          Chưa có lịch sử chỉnh sửa nào cho dự án này.
        </p>
      ) : (
        <div className="relative ml-3 space-y-6 border-l-2 border-line pl-5">
          {[...entries].reverse().map((entry, i) => (
            <div key={entry._id || i} style={idx(i)} className="row-in relative">
              <span className="absolute -left-6.75 top-1.5 h-3 w-3 rounded-full bg-success ring-4 ring-surface" />

              <div className="rounded-xl border border-line bg-subtle/60 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
                  <span className="font-semibold text-fg">
                    {entry.updatedBy || 'Hệ thống'} — {entry.summary}
                  </span>
                  <span className="text-[11px] text-fg-muted">
                    {new Date(entry.updatedAt).toLocaleString('vi-VN')}
                  </span>
                </div>

                <ul className="mt-3 space-y-2">
                  {entry.changes?.map((c, cIdx) => (
                    <li
                      key={cIdx}
                      className="rounded-lg border border-line bg-surface/80 p-2.5"
                    >
                      <div className="font-medium text-fg">{c.detail}</div>
                      {c.reason && (
                        <div className="mt-1 text-[11px] text-fg-muted">
                          💬 Lý do: {c.reason}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}