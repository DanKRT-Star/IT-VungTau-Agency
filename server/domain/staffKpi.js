import { DAY_MS, VN_OFFSET_MS } from '#utils/time.js'
import { PROJECT_STATUSES, SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import { buildRenewedDueKeys, retentionOutcome } from '#domain/retention.js'
import { DEFAULT_KPI_TARGETS, DEFAULT_KPI_WEIGHTS, KPI_SECTION_CATALOG } from '#domain/kpiConfig.js'

// Tính KPI nhân sự từ dữ liệu bảng công việc, dự án và thời gian online.
// File này chỉ chứa các hàm thuần (không truy cập DB) để dễ kiểm thử; controller nạp dữ liệu rồi gọi vào đây.

export const DAY = DAY_MS
const VN_OFFSET = VN_OFFSET_MS // Múi giờ Việt Nam (UTC+7), cùng cách tính với statsController

export const MAX_RANGE_DAYS = 93

// ---- Cấu hình KPI: chỉnh ở đây (frontend hiển thị theo `weight` trả về từ API) ----

// Deadline của thẻ / dự án là một ngày (lưu 00:00 UTC của ngày đó). Hạn cuối là hết ngày đó theo giờ VN.
const DEADLINE_END_OFFSET = DAY - VN_OFFSET

// Thẻ chưa có ước lượng được tính bằng số giờ này khi cộng khối lượng đã làm
const DEFAULT_CARD_ESTIMATE_HOURS = 4
// Khối lượng kỳ vọng mỗi ngày làm việc của dev (giờ ước lượng hoàn thành), dùng làm mốc 100%
const DEV_TARGET_HOURS_PER_DAY = 4
// Ngày có online từ ngần này trở lên mới tính là "có làm việc"
const ACTIVE_DAY_MIN_MS = 30 * 60 * 1000
// Thẻ mở không được cập nhật quá ngần này ngày bị coi là "để quên"
const STALE_DAYS = 14

export const DEV_WEIGHTS = { delivery: 40, onTime: 30, throughput: 20, attendance: 10 }
export const PM_WEIGHTS = { completion: 25, onTime: 20, boardHealth: 35, planning: 20 }

// ---- Tiện ích ----

export const dueAt = (deadline) => new Date(new Date(deadline).getTime() + DEADLINE_END_OFFSET)

const floorVnDay = (ms) => Math.floor((ms + VN_OFFSET) / DAY) * DAY - VN_OFFSET
const vnDayKey = (ms) => new Date(ms + VN_OFFSET).toISOString().slice(0, 10)

const ratio = (part, total) => (total > 0 ? part / total : null)
const clamp01 = (value) => Math.max(0, Math.min(1, value))
const round1 = (value) => Math.round(value * 10) / 10
const pctText = (value) => `${Math.round(value * 100)}%`

const median = (values) => {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const assigneeCount = (list) => Math.max(1, list?.length || 0)

// Số ngày làm việc (T2 - T6) trong kỳ, chỉ tính đến hiện tại
export const countWorkingDays = (from, to, now) => {
  const end = Math.min(to.getTime(), now.getTime())
  let count = 0
  for (let t = floorVnDay(from.getTime()); t < end; t += DAY) {
    const weekday = new Date(t + VN_OFFSET).getUTCDay()
    if (weekday !== 0 && weekday !== 6) count += 1
  }
  return count
}

// intervals: [{ start: Date, end: Date | null }] (end = null nghĩa là đang online).
// Gộp các phiên chồng nhau (nhiều thiết bị) rồi tính tổng thời gian và số ngày có làm việc.
export const summarizeIntervals = (intervals, from, to, now) => {
  const lo = from.getTime()
  const hi = Math.min(to.getTime(), now.getTime())
  const clipped = intervals
    .map((item) => [Math.max(item.start.getTime(), lo), Math.min((item.end ?? now).getTime(), hi)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0])

  const merged = []
  for (const segment of clipped) {
    const last = merged[merged.length - 1]
    if (last && segment[0] <= last[1]) last[1] = Math.max(last[1], segment[1])
    else merged.push([...segment])
  }

  const byDay = new Map()
  let totalMs = 0
  for (const [start, end] of merged) {
    let t = start
    while (t < end) {
      const piece = Math.min(end, floorVnDay(t) + DAY) - t
      const key = vnDayKey(t)
      byDay.set(key, (byDay.get(key) || 0) + piece)
      totalMs += piece
      t += piece
    }
  }
  const activeDays = [...byDay.values()].filter((ms) => ms >= ACTIVE_DAY_MIN_MS).length
  return { totalMs, activeDays }
}

// Điểm tổng 0-100: trung bình có trọng số của các thành phần có dữ liệu và trọng số > 0
const combineScore = (components) => {
  const usable = components.filter((item) => item.value !== null && item.weight > 0)
  if (usable.length === 0) return null
  const totalWeight = usable.reduce((sum, item) => sum + item.weight, 0)
  const weighted = usable.reduce((sum, item) => sum + clamp01(item.value) * item.weight, 0)
  return Math.round((weighted / totalWeight) * 100)
}

// summarizeIntervals cho phép truyền ngưỡng phút online tùy chỉnh
export const summarizeIntervalsWithThreshold = (
  intervals,
  from,
  to,
  now,
  minActiveMs = ACTIVE_DAY_MIN_MS
) => {
  const lo = from.getTime()
  const hi = Math.min(to.getTime(), now.getTime())
  const clipped = intervals
    .map((item) => [Math.max(item.start.getTime(), lo), Math.min((item.end ?? now).getTime(), hi)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0])

  const merged = []
  for (const segment of clipped) {
    const last = merged[merged.length - 1]
    if (last && segment[0] <= last[1]) last[1] = Math.max(last[1], segment[1])
    else merged.push([...segment])
  }

  const byDay = new Map()
  let totalMs = 0
  for (const [start, end] of merged) {
    let t = start
    while (t < end) {
      const piece = Math.min(end, floorVnDay(t) + DAY) - t
      const key = vnDayKey(t)
      byDay.set(key, (byDay.get(key) || 0) + piece)
      totalMs += piece
      t += piece
    }
  }
  const activeDays = [...byDay.values()].filter((ms) => ms >= minActiveMs).length
  return { totalMs, activeDays }
}

// ---- KPI Developer ----
// doneCards: thẻ hoàn thành trong kỳ có người này trong completedAssignees
// openCards: thẻ đang mở được gán cho người này (dự án đang hoạt động)
export const buildDevKpi = ({
  from,
  to,
  now,
  doneCards,
  openCards,
  tasksDone,
  openTasks,
  comments,
  presence,
}) => {
  const workingDays = countWorkingDays(from, to, now)

  let cardsDone = 0 // thẻ chung cho nhiều người thì chia đều công
  let effort = 0
  let estimated = 0
  let withDeadline = 0
  let onTime = 0
  const cycleDays = []
  for (const card of doneCards) {
    const credit = 1 / assigneeCount(card.completedAssignees)
    cardsDone += credit
    effort += credit * (card.estimate ?? DEFAULT_CARD_ESTIMATE_HOURS)
    if (card.estimate != null) estimated += 1
    if (card.deadline) {
      withDeadline += 1
      if (new Date(card.completedAt) <= dueAt(card.deadline)) onTime += 1
    }
    if (card.createdAt) {
      cycleDays.push((new Date(card.completedAt) - new Date(card.createdAt)) / DAY)
    }
  }

  let overdueOpen = 0
  for (const card of openCards) {
    if (card.deadline && dueAt(card.deadline) < now) {
      overdueOpen += 1 / assigneeCount(card.assignees)
    }
  }

  const onlineHours = presence.totalMs / (60 * 60 * 1000)
  const targetEffort = workingDays * DEV_TARGET_HOURS_PER_DAY

  const delivery = ratio(cardsDone, cardsDone + overdueOpen)
  const onTimeRate = ratio(onTime, withDeadline)
  const throughput = targetEffort > 0 ? clamp01(effort / targetEffort) : null
  const attendance = workingDays > 0 ? clamp01(presence.activeDays / workingDays) : null

  const components = [
    {
      key: 'delivery',
      label: 'Hoàn thành công việc',
      weight: DEV_WEIGHTS.delivery,
      value: delivery,
      detail: `${round1(cardsDone)} thẻ xong, ${round1(overdueOpen)} thẻ đang trễ hạn`,
    },
    {
      key: 'onTime',
      label: 'Đúng hạn',
      weight: DEV_WEIGHTS.onTime,
      value: onTimeRate,
      detail: `${onTime}/${withDeadline} thẻ có deadline xong đúng hạn`,
    },
    {
      key: 'throughput',
      label: 'Khối lượng so với kỳ vọng',
      weight: DEV_WEIGHTS.throughput,
      value: throughput,
      detail: `${round1(effort)}h / ${round1(targetEffort)}h kỳ vọng (${DEV_TARGET_HOURS_PER_DAY}h x ${workingDays} ngày làm việc)`,
    },
    {
      key: 'attendance',
      label: 'Chuyên cần (online)',
      weight: DEV_WEIGHTS.attendance,
      value: attendance,
      detail: `${presence.activeDays}/${workingDays} ngày có online từ 30 phút`,
    },
  ]

  return {
    score: combineScore(components),
    components,
    metrics: {
      workingDays,
      cardsDone: round1(cardsDone),
      cardsDoneCount: doneCards.length,
      effortHours: round1(effort),
      estimatedShare: ratio(estimated, doneCards.length),
      tasksDone,
      onTime,
      withDeadline,
      onTimeRate,
      overdueOpen: round1(overdueOpen),
      openCards: openCards.length,
      openTasks,
      medianCycleDays: cycleDays.length ? round1(median(cycleDays)) : null,
      comments,
      onlineHours: round1(onlineHours),
      activeDays: presence.activeDays,
    },
  }
}

// ---- KPI Project Manager ----
// projects: các dự án Kĩ thuật phụ trách (đã bỏ dự án lưu trữ)
// openCards: thẻ chưa xong của các dự án đang hoạt động
export const buildPmKpi = ({
  from,
  to,
  now,
  projects,
  // Dự án được tính hoàn thành cho PM này (Kĩ thuật phụ trách lúc hoàn thành)
  completedProjects = projects,
  openCards,
  totalCards,
  doneCardsCount,
  teamCardsDone,
  teamTasksDone,
  ledgerEvents,
  leadId = null,
}) => {
  const inRange = (value) => value && new Date(value) >= from && new Date(value) < to

  const byStatus = Object.fromEntries(PROJECT_STATUSES.map((status) => [status, 0]))
  let created = 0
  let completed = 0
  let completedWithDeadline = 0
  let onTimeProjects = 0
  let cancelled = 0
  let paused = 0
  let renewals = 0
  let churn = 0

  for (const project of completedProjects) {
    if (!inRange(project.completedAt)) continue
    completed += 1
    if (project.deadline) {
      completedWithDeadline += 1
      if (new Date(project.completedAt) <= dueAt(project.deadline)) onTimeProjects += 1
    }
  }

  for (const project of projects) {
    byStatus[project.status] = (byStatus[project.status] || 0) + 1
    if (inRange(project.createdAt)) created += 1
    // Chỉ tính các lần đổi trạng thái do người dùng thực hiện: hệ thống tự hủy / tự tạm dừng
    // (gói hết hạn, mọi gói đã hủy) không phải việc của PM nên không được trừ điểm
    const history = (project.statusHistory || []).filter(
      (entry) => !(entry.by == null && entry.byName === SYSTEM_ACTOR_NAME)
    )
    if (history.some((entry) => entry.to === 'CANCELLED' && inRange(entry.at))) cancelled += 1
    if (history.some((entry) => entry.to === 'PAUSED' && inRange(entry.at))) paused += 1
    if (!Array.isArray(ledgerEvents)) {
      for (const event of project.financialEvents || []) {
        if (!inRange(event.occurredAt)) continue
        if (event.eventType === 'RENEWAL') renewals += 1
        else if (event.eventType === 'CHURN') churn += 1
      }
    }
  }

  if (Array.isArray(ledgerEvents)) {
    // Cùng định nghĩa với trang thống kê: tính theo kỳ đáo hạn, bỏ churn của kỳ đã được gia hạn muộn.
    // ledgerEvents gồm cả sự kiện của PM khác (để nhận ra kỳ đã gia hạn muộn); chỉ đếm sự kiện của PM này.
    const renewedDueKeys = buildRenewedDueKeys(ledgerEvents)
    for (const event of ledgerEvents) {
      if (leadId && String(event.leadId ?? '') !== String(leadId)) continue
      const outcome = retentionOutcome(event, renewedDueKeys, inRange)
      if (outcome === 'renewed') renewals += 1
      else if (outcome === 'churned') churn += 1
    }
  }

  const open = openCards.length
  const overdue = openCards.filter((c) => c.deadline && dueAt(c.deadline) < now).length
  const unassigned = openCards.filter((c) => !c.assignees?.length).length
  const noDeadline = openCards.filter((c) => !c.deadline).length
  const noEstimate = openCards.filter((c) => c.estimate == null).length
  const stale = openCards.filter(
    (c) => c.updatedAt && now - new Date(c.updatedAt) > STALE_DAYS * DAY
  ).length
  const planned = openCards.filter(
    (c) => c.assignees?.length && c.deadline && c.estimate != null
  ).length

  const completionRate = ratio(completed, completed + cancelled)
  const onTimeRate = ratio(onTimeProjects, completedWithDeadline)
  const boardHealth =
    open > 0
      ? clamp01((1 - overdue / open + (1 - unassigned / open) + (1 - stale / open)) / 3)
      : null
  const planningRate = ratio(planned, open)

  const components = [
    {
      key: 'completion',
      label: 'Hoàn thành dự án',
      weight: PM_WEIGHTS.completion,
      value: completionRate,
      detail: `${completed} dự án hoàn thành, ${cancelled} dự án bị hủy trong kỳ`,
    },
    {
      key: 'onTime',
      label: 'Bàn giao đúng hạn',
      weight: PM_WEIGHTS.onTime,
      value: onTimeRate,
      detail: `${onTimeProjects}/${completedWithDeadline} dự án có hạn bàn giao xong đúng hạn`,
    },
    {
      key: 'boardHealth',
      label: 'Sức khỏe bảng công việc',
      weight: PM_WEIGHTS.boardHealth,
      value: boardHealth,
      detail: `Trong ${open} thẻ đang mở: ${overdue} trễ hạn, ${unassigned} chưa gán người, ${stale} quá ${STALE_DAYS} ngày không cập nhật`,
    },
    {
      key: 'planning',
      label: 'Chất lượng lập kế hoạch',
      weight: PM_WEIGHTS.planning,
      value: planningRate,
      detail:
        planningRate === null
          ? 'Chưa có thẻ đang mở'
          : `${pctText(planningRate)} thẻ mở có đủ người, deadline và ước lượng`,
    },
  ]

  return {
    score: combineScore(components),
    components,
    metrics: {
      projectsTotal: projects.length,
      byStatus,
      created,
      completed,
      cancelled,
      paused,
      onTimeProjects,
      completedWithDeadline,
      onTimeRate,
      progress: ratio(doneCardsCount, totalCards),
      totalCards,
      doneCards: doneCardsCount,
      openCards: open,
      overdueOpen: overdue,
      unassignedOpen: unassigned,
      noDeadlineOpen: noDeadline,
      noEstimateOpen: noEstimate,
      staleOpen: stale,
      planningRate,
      teamCardsDone,
      teamTasksDone,
      renewals,
      churn,
    },
  }
}

// ---- KPI ghép theo module quyền (v2) ----

const SECTION_META = new Map(KPI_SECTION_CATALOG.map((section) => [section.key, section]))

const sectionScore = (components) => combineScore(components)

const makeSection = (key, components, metrics, extra = {}) => {
  const meta = SECTION_META.get(key)
  return {
    key,
    label: meta?.label ?? key,
    description: meta?.description ?? '',
    score: sectionScore(components),
    components,
    metrics,
    ...extra,
  }
}

export const buildExecutionSection = ({
  from,
  to,
  now,
  doneCards,
  openCards,
  tasksDone,
  openTasks,
  comments,
  weights = DEFAULT_KPI_WEIGHTS,
  targets = DEFAULT_KPI_TARGETS,
}) => {
  const workingDays = countWorkingDays(from, to, now)
  const targetHoursPerDay = targets.devHoursPerDay ?? DEV_TARGET_HOURS_PER_DAY

  let cardsDone = 0
  let effort = 0
  let estimated = 0
  let withDeadline = 0
  let onTime = 0
  const cycleDays = []
  for (const card of doneCards) {
    const credit = 1 / assigneeCount(card.completedAssignees)
    cardsDone += credit
    effort += credit * (card.estimate ?? DEFAULT_CARD_ESTIMATE_HOURS)
    if (card.estimate != null) estimated += 1
    if (card.deadline) {
      withDeadline += 1
      if (new Date(card.completedAt) <= dueAt(card.deadline)) onTime += 1
    }
    if (card.createdAt) {
      cycleDays.push((new Date(card.completedAt) - new Date(card.createdAt)) / DAY)
    }
  }

  let overdueOpen = 0
  for (const card of openCards) {
    if (card.deadline && dueAt(card.deadline) < now) {
      overdueOpen += 1 / assigneeCount(card.assignees)
    }
  }

  const targetEffort = workingDays * targetHoursPerDay
  const delivery = ratio(cardsDone, cardsDone + overdueOpen)
  const onTimeRate = ratio(onTime, withDeadline)
  const throughput = targetEffort > 0 ? clamp01(effort / targetEffort) : null

  const components = [
    {
      key: 'executionDelivery',
      label: 'Hoàn thành công việc',
      weight: weights.executionDelivery ?? DEFAULT_KPI_WEIGHTS.executionDelivery,
      value: delivery,
      detail: `${round1(cardsDone)} thẻ xong, ${round1(overdueOpen)} thẻ đang trễ hạn`,
    },
    {
      key: 'executionOnTime',
      label: 'Đúng hạn thẻ',
      weight: weights.executionOnTime ?? DEFAULT_KPI_WEIGHTS.executionOnTime,
      value: onTimeRate,
      detail: `${onTime}/${withDeadline} thẻ có deadline xong đúng hạn`,
    },
    {
      key: 'executionThroughput',
      label: 'Khối lượng so với kỳ vọng',
      weight: weights.executionThroughput ?? DEFAULT_KPI_WEIGHTS.executionThroughput,
      value: throughput,
      detail: `${round1(effort)}h / ${round1(targetEffort)}h kỳ vọng (${targetHoursPerDay}h x ${workingDays} ngày làm việc)`,
    },
  ]

  return makeSection('execution', components, {
    workingDays,
    cardsDone: round1(cardsDone),
    cardsDoneCount: doneCards.length,
    effortHours: round1(effort),
    estimatedShare: ratio(estimated, doneCards.length),
    tasksDone,
    onTime,
    withDeadline,
    onTimeRate,
    overdueOpen: round1(overdueOpen),
    openCards: openCards.length,
    openTasks,
    medianCycleDays: cycleDays.length ? round1(median(cycleDays)) : null,
    comments,
  })
}

export const buildAttendanceSection = ({
  from,
  to,
  now,
  presence,
  weights = DEFAULT_KPI_WEIGHTS,
  targets = DEFAULT_KPI_TARGETS,
}) => {
  const workingDays = countWorkingDays(from, to, now)
  const minMinutes = targets.activeDayMinMinutes ?? 30
  const onlineHours = presence.totalMs / (60 * 60 * 1000)
  const attendance = workingDays > 0 ? clamp01(presence.activeDays / workingDays) : null

  const components = [
    {
      key: 'attendanceActiveDays',
      label: 'Chuyên cần (online)',
      weight: weights.attendanceActiveDays ?? DEFAULT_KPI_WEIGHTS.attendanceActiveDays,
      value: attendance,
      detail: `${presence.activeDays}/${workingDays} ngày có online từ ${minMinutes} phút`,
    },
  ]

  return makeSection('attendance', components, {
    workingDays,
    onlineHours: round1(onlineHours),
    activeDays: presence.activeDays,
    minMinutes,
  })
}

export const buildWorkspaceSection = ({
  now,
  openCards,
  totalCards,
  doneCardsCount,
  teamCardsDone,
  teamTasksDone,
  workspaceCount,
  weights = DEFAULT_KPI_WEIGHTS,
  targets = DEFAULT_KPI_TARGETS,
}) => {
  const staleDays = targets.staleCardDays ?? STALE_DAYS
  const open = openCards.length
  const overdue = openCards.filter((c) => c.deadline && dueAt(c.deadline) < now).length
  const unassigned = openCards.filter((c) => !c.assignees?.length).length
  const noDeadline = openCards.filter((c) => !c.deadline).length
  const noEstimate = openCards.filter((c) => c.estimate == null).length
  const stale = openCards.filter(
    (c) => c.updatedAt && now - new Date(c.updatedAt) > staleDays * DAY
  ).length
  const planned = openCards.filter(
    (c) => c.assignees?.length && c.deadline && c.estimate != null
  ).length

  const boardHealth =
    open > 0
      ? clamp01((1 - overdue / open + (1 - unassigned / open) + (1 - stale / open)) / 3)
      : null
  const planningRate = ratio(planned, open)

  const components = [
    {
      key: 'workspaceBoardHealth',
      label: 'Sức khỏe bảng công việc',
      weight: weights.workspaceBoardHealth ?? DEFAULT_KPI_WEIGHTS.workspaceBoardHealth,
      value: boardHealth,
      detail: `Trong ${open} thẻ đang mở: ${overdue} trễ hạn, ${unassigned} chưa gán người, ${stale} quá ${staleDays} ngày không cập nhật`,
    },
    {
      key: 'workspacePlanning',
      label: 'Chất lượng lập kế hoạch',
      weight: weights.workspacePlanning ?? DEFAULT_KPI_WEIGHTS.workspacePlanning,
      value: planningRate,
      detail:
        planningRate === null
          ? 'Chưa có thẻ đang mở'
          : `${pctText(planningRate)} thẻ mở có đủ người, deadline và ước lượng`,
    },
  ]

  return makeSection('workspace', components, {
    workspaceCount,
    progress: ratio(doneCardsCount, totalCards),
    totalCards,
    doneCards: doneCardsCount,
    openCards: open,
    overdueOpen: overdue,
    unassignedOpen: unassigned,
    noDeadlineOpen: noDeadline,
    noEstimateOpen: noEstimate,
    staleOpen: stale,
    staleCardDays: staleDays,
    planningRate,
    teamCardsDone,
    teamTasksDone,
  })
}

export const buildProjectSection = ({
  from,
  to,
  projects,
  completedProjects = projects,
  ledgerEvents = [],
  leadId = null,
  weights = DEFAULT_KPI_WEIGHTS,
}) => {
  const inRange = (value) => value && new Date(value) >= from && new Date(value) < to
  const byStatus = Object.fromEntries(PROJECT_STATUSES.map((status) => [status, 0]))
  let created = 0
  let completed = 0
  let completedWithDeadline = 0
  let onTimeProjects = 0
  let cancelled = 0
  let paused = 0
  let renewals = 0
  let churn = 0

  for (const project of completedProjects) {
    if (!inRange(project.completedAt)) continue
    completed += 1
    if (project.deadline) {
      completedWithDeadline += 1
      if (new Date(project.completedAt) <= dueAt(project.deadline)) onTimeProjects += 1
    }
  }

  for (const project of projects) {
    byStatus[project.status] = (byStatus[project.status] || 0) + 1
    if (inRange(project.createdAt)) created += 1
    const history = (project.statusHistory || []).filter(
      (entry) => !(entry.by == null && entry.byName === SYSTEM_ACTOR_NAME)
    )
    if (history.some((entry) => entry.to === 'CANCELLED' && inRange(entry.at))) cancelled += 1
    if (history.some((entry) => entry.to === 'PAUSED' && inRange(entry.at))) paused += 1
  }

  if (Array.isArray(ledgerEvents)) {
    const renewedDueKeys = buildRenewedDueKeys(ledgerEvents)
    for (const event of ledgerEvents) {
      if (leadId && String(event.leadId ?? '') !== String(leadId)) continue
      const outcome = retentionOutcome(event, renewedDueKeys, inRange)
      if (outcome === 'renewed') renewals += 1
      else if (outcome === 'churned') churn += 1
    }
  }

  const completionRate = ratio(completed, completed + cancelled)
  const onTimeRate = ratio(onTimeProjects, completedWithDeadline)
  const retentionRate = ratio(renewals, renewals + churn)

  const components = [
    {
      key: 'projectCompletion',
      label: 'Hoàn thành dự án',
      weight: weights.projectCompletion ?? DEFAULT_KPI_WEIGHTS.projectCompletion,
      value: completionRate,
      detail: `${completed} dự án hoàn thành, ${cancelled} dự án bị hủy trong kỳ`,
    },
    {
      key: 'projectOnTime',
      label: 'Bàn giao dự án đúng hạn',
      weight: weights.projectOnTime ?? DEFAULT_KPI_WEIGHTS.projectOnTime,
      value: onTimeRate,
      detail: `${onTimeProjects}/${completedWithDeadline} dự án có hạn bàn giao xong đúng hạn`,
    },
    {
      key: 'projectRetention',
      label: 'Giữ chân dịch vụ',
      weight: weights.projectRetention ?? DEFAULT_KPI_WEIGHTS.projectRetention,
      value: retentionRate,
      detail: `${renewals} gia hạn, ${churn} rời bỏ trong kỳ (đã loại gia hạn muộn)`,
    },
  ]

  return makeSection('project', components, {
    projectsTotal: projects.length,
    byStatus,
    created,
    completed,
    cancelled,
    paused,
    onTimeProjects,
    completedWithDeadline,
    onTimeRate,
    renewals,
    churn,
    retentionRate,
  })
}

export const buildTicketSection = ({
  openInScope,
  staleInScope,
  reviewedByMe,
  completedByMe,
  resolvedByMe,
  rejectedByMe,
  messagesByMe,
  weights = DEFAULT_KPI_WEIGHTS,
  targets = DEFAULT_KPI_TARGETS,
}) => {
  const staleTicketDays = targets.staleTicketDays ?? 3
  const uniqueResolvedByMe = resolvedByMe ?? reviewedByMe + completedByMe
  const backlogHealth = openInScope > 0 ? clamp01(1 - staleInScope / openInScope) : null
  const resolutionRate = ratio(uniqueResolvedByMe, uniqueResolvedByMe + staleInScope)

  const components = [
    {
      key: 'ticketBacklogHealth',
      label: 'Kiểm soát ticket tồn đọng',
      weight: weights.ticketBacklogHealth ?? DEFAULT_KPI_WEIGHTS.ticketBacklogHealth,
      value: backlogHealth,
      detail: `${staleInScope}/${openInScope} ticket đang mở chưa được cập nhật quá ${staleTicketDays} ngày`,
    },
    {
      key: 'ticketResolution',
      label: 'Xử lý ticket trong kỳ',
      weight: weights.ticketResolution ?? DEFAULT_KPI_WEIGHTS.ticketResolution,
      value: resolutionRate,
      detail: `${uniqueResolvedByMe} ticket đã xử lý (${rejectedByMe} từ chối), ${staleInScope} ticket đang quá hạn chờ`,
    },
  ]

  return makeSection('ticket', components, {
    openInScope,
    staleInScope,
    staleTicketDays,
    reviewedByMe,
    completedByMe,
    resolvedByMe: uniqueResolvedByMe,
    rejectedByMe,
    messagesByMe,
    resolutionRate,
  })
}

export const buildInvoiceSection = ({
  canVerifyPayments,
  paidCount,
  paidAmount,
  collectibleCount,
  collectibleAmount,
  outstandingCount,
  outstandingAmount,
  paymentTicketsOpen,
  paymentTicketsStale,
  paymentTicketsReviewedByMe,
  weights = DEFAULT_KPI_WEIGHTS,
  targets = DEFAULT_KPI_TARGETS,
}) => {
  const staleTicketDays = targets.staleTicketDays ?? 3
  const collectionRate = ratio(paidAmount, collectibleAmount)
  const reconciliationRate = canVerifyPayments
    ? ratio(paymentTicketsReviewedByMe, paymentTicketsReviewedByMe + paymentTicketsStale)
    : null

  const components = [
    {
      key: 'invoiceCollection',
      label: 'Tỷ lệ thu hóa đơn',
      weight: weights.invoiceCollection ?? DEFAULT_KPI_WEIGHTS.invoiceCollection,
      value: collectionRate,
      detail: `${paidCount}/${collectibleCount} hóa đơn khả thu đã thanh toán trong kỳ`,
    },
  ]
  if (canVerifyPayments) {
    components.push({
      key: 'invoiceReconciliation',
      label: 'Đối soát ticket thanh toán',
      weight: weights.invoiceReconciliation ?? DEFAULT_KPI_WEIGHTS.invoiceReconciliation,
      value: reconciliationRate,
      detail: `${paymentTicketsReviewedByMe} ticket thanh toán đã xử lý, ${paymentTicketsStale} ticket quá ${staleTicketDays} ngày chưa xử lý`,
    })
  }

  return makeSection(
    'invoice',
    components,
    {
      canVerifyPayments,
      paidCount,
      paidAmount,
      collectibleCount,
      collectibleAmount,
      outstandingCount,
      outstandingAmount,
      paymentTicketsOpen,
      paymentTicketsStale,
      paymentTicketsReviewedByMe,
      staleTicketDays,
      collectionRate,
      reconciliationRate,
    },
    { mode: canVerifyPayments ? 'action' : 'monitor' }
  )
}

export const buildCustomerSection = ({
  assignedCustomers,
  activePortalCustomers,
  newCustomersInPeriod,
  portalAccountsProvisioned,
  weights = DEFAULT_KPI_WEIGHTS,
}) => {
  const portalCoverageRate = ratio(activePortalCustomers, assignedCustomers)
  const components = [
    {
      key: 'customerPortalCoverage',
      label: 'Độ phủ cổng khách hàng',
      weight: weights.customerPortalCoverage ?? DEFAULT_KPI_WEIGHTS.customerPortalCoverage,
      value: portalCoverageRate,
      detail: `${activePortalCustomers}/${assignedCustomers} khách hàng phụ trách đã bật tài khoản cổng khách hàng`,
    },
  ]

  return makeSection('customer', components, {
    assignedCustomers,
    activePortalCustomers,
    newCustomersInPeriod,
    portalAccountsProvisioned,
    portalCoverageRate,
  })
}

export const buildSatisfactionSection = ({
  reviewCount,
  avgStars,
  lowCount,
  weights = DEFAULT_KPI_WEIGHTS,
  targets = DEFAULT_KPI_TARGETS,
}) => {
  const minReviews = targets.minReviewsForScore ?? 3
  const enoughData = reviewCount >= minReviews && typeof avgStars === 'number'
  const scoreValue = enoughData ? clamp01(avgStars / 5) : null

  const components = [
    {
      key: 'customerSatisfaction',
      label: 'Điểm hài lòng khách hàng',
      weight: weights.customerSatisfaction ?? DEFAULT_KPI_WEIGHTS.customerSatisfaction,
      value: scoreValue,
      detail:
        reviewCount === 0
          ? 'Chưa có lượt đánh giá trong kỳ'
          : !enoughData
            ? `${round1(avgStars)}/5★ từ ${reviewCount} lượt (cần tối thiểu ${minReviews} lượt để tính điểm)`
            : `${round1(avgStars)}/5★ từ ${reviewCount} lượt đánh giá (${lowCount} lượt ≤ 2★)`,
    },
  ]

  return makeSection('satisfaction', components, {
    reviewCount,
    avgStars: reviewCount > 0 && typeof avgStars === 'number' ? round1(avgStars) : null,
    lowCount,
    minReviewsForScore: minReviews,
  })
}

export const combineModularKpi = (sections) => {
  const components = sections.flatMap((section) =>
    section.components.map((component) => ({
      ...component,
      sectionKey: section.key,
      sectionLabel: section.label,
    }))
  )
  return {
    score: combineScore(components),
    components,
    sections,
  }
}