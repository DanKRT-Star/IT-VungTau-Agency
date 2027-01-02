import { useMemo } from 'react'
import type { PermissionDef, PermissionGroup, PermissionKey } from '../../types/auth'

interface Props {
  groups: PermissionGroup[]
  value: PermissionKey[]
  onChange: (next: PermissionKey[]) => void
  /** Quyền được phép cấp (người cấp chỉ cấp được quyền mình có). null = cấp được mọi quyền */
  grantable: ReadonlySet<PermissionKey> | null
  disabled?: boolean
}

const collectRequires = (
  startKeys: PermissionKey[],
  byKey: Map<PermissionKey, PermissionDef>
): PermissionKey[] => {
  const result = new Set<PermissionKey>()
  const stack = [...startKeys]
  while (stack.length > 0) {
    const key = stack.pop()!
    for (const req of byKey.get(key)?.requires ?? []) {
      if (!result.has(req)) {
        result.add(req)
        stack.push(req)
      }
    }
  }
  return [...result]
}

const collectDependents = (
  removedKeys: PermissionKey[],
  dependentsByKey: Map<PermissionKey, PermissionKey[]>
): Set<PermissionKey> => {
  const result = new Set<PermissionKey>()
  const stack = [...removedKeys]
  while (stack.length > 0) {
    const key = stack.pop()!
    for (const dep of dependentsByKey.get(key) ?? []) {
      if (!result.has(dep)) {
        result.add(dep)
        stack.push(dep)
      }
    }
  }
  return result
}

// Bảng tick quyền theo nhóm. Danh mục lấy từ GET /auth/permissions nên thêm quyền ở backend là tự hiện ở đây.
export function PermissionPicker({ groups, value, onChange, grantable, disabled = false }: Props) {
  const selected = useMemo(() => new Set(value), [value])
  const canGrant = (key: PermissionKey) => !disabled && (grantable === null || grantable.has(key))

  const { byKey, dependentsByKey } = useMemo(() => {
    const map = new Map<PermissionKey, PermissionDef>()
    const deps = new Map<PermissionKey, PermissionKey[]>()
    for (const group of groups) {
      for (const perm of group.permissions) {
        map.set(perm.key, perm)
        for (const req of perm.requires ?? []) {
          const list = deps.get(req) ?? []
          list.push(perm.key)
          deps.set(req, list)
        }
      }
    }
    return { byKey: map, dependentsByKey: deps }
  }, [groups])

  const addWithRequires = (baseKeys: PermissionKey[]) => {
    const next = new Set(value)
    for (const key of baseKeys) {
      if (canGrant(key)) next.add(key)
    }
    for (const req of collectRequires(baseKeys, byKey)) {
      if (canGrant(req)) next.add(req)
    }
    onChange([...next])
  }

  const removeWithDependents = (baseKeys: PermissionKey[]) => {
    const toRemove = new Set(baseKeys.filter(canGrant))
    for (const dep of collectDependents([...toRemove], dependentsByKey)) {
      if (canGrant(dep)) toRemove.add(dep)
    }
    onChange(value.filter((k) => !toRemove.has(k)))
  }

  const toggle = (key: PermissionKey) => {
    if (!canGrant(key)) return
    if (selected.has(key)) {
      removeWithDependents([key])
    } else {
      addWithRequires([key])
    }
  }

  const toggleGroup = (group: PermissionGroup) => {
    const keys = group.permissions.map((p) => p.key).filter(canGrant)
    if (keys.length === 0) return
    const allOn = keys.every((k) => selected.has(k))
    if (allOn) {
      removeWithDependents(keys)
    } else {
      addWithRequires(keys)
    }
  }

  const labelOf = (key: PermissionKey) => byKey.get(key)?.label ?? key

  return (
    <div className="space-y-3">
      {groups.map((group) => {
        const grantableKeys = group.permissions.map((p) => p.key).filter(canGrant)
        const onCount = group.permissions.filter((p) => selected.has(p.key)).length
        const allOn = grantableKeys.length > 0 && grantableKeys.every((k) => selected.has(k))

        return (
          <fieldset
            key={group.key}
            className="rounded-xl border border-line bg-subtle/40 p-3"
          >
            <legend className="sr-only">{group.label}</legend>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-fg">
                {group.label}{' '}
                <span className="text-xs font-normal text-fg-muted">
                  ({onCount}/{group.permissions.length})
                </span>
              </h4>
              {grantableKeys.length > 0 && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group)}
                  className="text-xs text-success hover:underline"
                >
                  {allOn ? 'Bỏ chọn nhóm' : 'Chọn cả nhóm'}
                </button>
              )}
            </div>

            <ul className="space-y-1.5">
              {group.permissions.map((perm) => {
                const enabled = canGrant(perm.key)
                const isChecked = selected.has(perm.key)
                const missingRequires = isChecked
                  ? (perm.requires ?? []).filter((k) => !selected.has(k))
                  : []
                const missingRecommends = isChecked
                  ? (perm.recommends ?? []).filter((k) => !selected.has(k))
                  : []

                return (
                  <li key={perm.key}>
                    <label
                      className={`flex items-start gap-2 text-sm ${
                        enabled ? 'cursor-pointer' : 'cursor-not-allowed text-fg-muted'
                      }`}
                      title={enabled ? undefined : 'Bạn không có quyền này nên không thể cấp'}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={!enabled}
                        onChange={() => toggle(perm.key)}
                        className="mt-0.5 size-4 shrink-0 accent-success"
                      />
                      <span className="min-w-0">
                        <span>{perm.label}</span>
                        {perm.trait && (
                          <span className="ml-1.5 rounded bg-hover px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-fg-muted">
                            đặc tính
                          </span>
                        )}
                        {perm.description && (
                          <span className="block text-xs text-fg-muted">{perm.description}</span>
                        )}
                      </span>
                    </label>

                    {(missingRequires.length > 0 || missingRecommends.length > 0) && (
                      <div className="mt-1 ml-6 flex flex-wrap items-center gap-1.5 text-[11px]">
                        {missingRequires.length > 0 && (
                          <>
                            <span className="font-medium text-danger">Thiếu quyền bắt buộc:</span>
                            {missingRequires.map((reqKey) => {
                              const clickable = canGrant(reqKey)
                              return clickable ? (
                                <button
                                  key={reqKey}
                                  type="button"
                                  onClick={() => addWithRequires([reqKey])}
                                  className="rounded-md border border-danger/40 bg-danger/10 px-1.5 py-0.5 text-danger hover:bg-danger/20"
                                >
                                  + {labelOf(reqKey)}
                                </button>
                              ) : (
                                <span
                                  key={reqKey}
                                  className="rounded-md border border-danger/30 bg-danger/5 px-1.5 py-0.5 text-danger/80"
                                >
                                  {labelOf(reqKey)}
                                </span>
                              )
                            })}
                          </>
                        )}
                        {missingRecommends.length > 0 && (
                          <>
                            <span className="text-warning">Nên tick thêm:</span>
                            {missingRecommends.map((recKey) => {
                              const clickable = canGrant(recKey)
                              return clickable ? (
                                <button
                                  key={recKey}
                                  type="button"
                                  onClick={() => addWithRequires([recKey])}
                                  className="rounded-md border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-warning hover:bg-warning/20"
                                >
                                  + {labelOf(recKey)}
                                </button>
                              ) : (
                                <span
                                  key={recKey}
                                  className="rounded-md border border-warning/30 bg-warning/5 px-1.5 py-0.5 text-fg-muted"
                                >
                                  {labelOf(recKey)}
                                </span>
                              )
                            })}
                          </>
                        )}
                      </div>
                    )}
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
