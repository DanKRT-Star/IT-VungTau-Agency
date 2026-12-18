import { useMemo } from 'react'
import type { PermissionGroup, PermissionKey } from '../../types/auth'

interface Props {
  groups: PermissionGroup[]
  value: PermissionKey[]
  onChange: (next: PermissionKey[]) => void
  /** Quyền được phép cấp (người cấp chỉ cấp được quyền mình có). null = cấp được mọi quyền */
  grantable: ReadonlySet<PermissionKey> | null
  disabled?: boolean
}

// Bảng tick quyền theo nhóm. Danh mục lấy từ GET /auth/permissions nên thêm quyền ở backend là tự hiện ở đây.
export function PermissionPicker({ groups, value, onChange, grantable, disabled = false }: Props) {
  const selected = useMemo(() => new Set(value), [value])
  const canGrant = (key: PermissionKey) => !disabled && (grantable === null || grantable.has(key))

  const toggle = (key: PermissionKey) => {
    if (!canGrant(key)) return
    onChange(selected.has(key) ? value.filter((k) => k !== key) : [...value, key])
  }

  const toggleGroup = (group: PermissionGroup) => {
    const keys = group.permissions.map((p) => p.key).filter(canGrant)
    if (keys.length === 0) return
    const allOn = keys.every((k) => selected.has(k))
    onChange(
      allOn ? value.filter((k) => !keys.includes(k)) : [...new Set([...value, ...keys])]
    )
  }

  return (
    <div className="space-y-3">
      {groups.map((group) => {
        const grantableKeys = group.permissions.map((p) => p.key).filter(canGrant)
        const onCount = group.permissions.filter((p) => selected.has(p.key)).length
        const allOn = grantableKeys.length > 0 && grantableKeys.every((k) => selected.has(k))

        return (
          <fieldset
            key={group.key}
            className="rounded-xl border border-ink-700 bg-ink-900/40 p-3"
          >
            <legend className="sr-only">{group.label}</legend>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-mist-100">
                {group.label}{' '}
                <span className="text-xs font-normal text-mist-400">
                  ({onCount}/{group.permissions.length})
                </span>
              </h4>
              {grantableKeys.length > 0 && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  className="text-xs text-rev hover:underline"
                >
                  {allOn ? 'Bỏ chọn nhóm' : 'Chọn cả nhóm'}
                </button>
              )}
            </div>

            <ul className="space-y-1.5">
              {group.permissions.map((perm) => {
                const enabled = canGrant(perm.key)
                return (
                  <li key={perm.key}>
                    <label
                      className={`flex items-start gap-2 text-sm ${
                        enabled ? 'cursor-pointer text-mist-200' : 'cursor-not-allowed text-mist-500'
                      }`}
                      title={enabled ? undefined : 'Bạn không có quyền này nên không thể cấp'}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(perm.key)}
                        disabled={!enabled}
                        onChange={() => toggle(perm.key)}
                        className="mt-0.5 size-4 shrink-0 accent-rev"
                      />
                      <span className="min-w-0">
                        <span>{perm.label}</span>
                        {perm.trait && (
                          <span className="ml-1.5 rounded bg-ink-700 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-mist-400">
                            đặc tính
                          </span>
                        )}
                        {perm.description && (
                          <span className="block text-xs text-mist-400">{perm.description}</span>
                        )}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </fieldset>
        )
      })}
    </div>
  )
}
