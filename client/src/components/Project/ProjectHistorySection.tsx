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
      <h2 className="mb-4 text-base font-semibold text-mist-100">
        Lịch Sử Cập Nhật & Thay Đổi ({entries.length})
      </h2>

      {entries.length === 0 ? (
        <p className="py-6 text-center text-sm text-mist-400">
          Chưa có lịch sử chỉnh sửa nào cho dự án này.
        </p>
      ) : (
        <div className="relative ml-3 space-y-6 border-l-2 border-ink-700 pl-5">
          {[...entries].reverse().map((entry, i) => (
            <div key={entry._id || i} style={idx(i)} className="row-in relative">
              <span className="absolute -left-6.75 top-1.5 h-3 w-3 rounded-full bg-rev ring-4 ring-ink-800" />

              <div className="rounded-xl border border-ink-700 bg-ink-900/60 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-700 pb-2">
                  <span className="font-semibold text-mist-100">
                    {entry.updatedBy || 'Hệ thống'} — {entry.summary}
                  </span>
                  <span className="text-[11px] text-mist-400">
                    {new Date(entry.updatedAt).toLocaleString('vi-VN')}
                  </span>
                </div>

                <ul className="mt-3 space-y-2">
                  {entry.changes?.map((c, cIdx) => (
                    <li
                      key={cIdx}
                      className="rounded-lg border border-ink-700 bg-ink-800/80 p-2.5"
                    >
                      <div className="font-medium text-mist-100">{c.detail}</div>
                      {c.reason && (
                        <div className="mt-1 text-[11px] text-mist-400">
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