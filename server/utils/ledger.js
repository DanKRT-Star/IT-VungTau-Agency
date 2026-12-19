// utils/ledger.js
import FinancialEvent from '#models/FinancialEvent.js'

// events: mảng object do createInitialSaleEvent / createServiceSaleEvent / createFinancialAdjustmentEvent /
// createRenewalEvent / createChurnEvent trả về (null sẽ bị bỏ qua).
// ctx: { projectId, projectName, leadId, customerName, invoiceId? }
// Nếu event đã có invoiceId riêng thì giữ nguyên, không bị ctx.invoiceId ghi đè.
export const buildLedgerDocs = (events, ctx) =>
  events.filter(Boolean).map(({ _id, ...event }) => ({
    ...event,
    projectId: ctx.projectId,
    projectName: ctx.projectName,
    leadId: ctx.leadId ?? null,
    customerName: ctx.customerName || '',
    invoiceId: event.invoiceId ?? ctx.invoiceId ?? null,
    supersedes: event.supersedes ?? null,
  }))

// Luôn truyền `session` để ghi sổ cái CÙNG transaction với thay đổi dự án / hóa đơn
export const recordLedgerEvents = async (events, ctx, session) => {
  const docs = buildLedgerDocs(events, ctx)
  if (docs.length === 0) return []
  return FinancialEvent.insertMany(docs, { session })
}

// Lọc bỏ mọi sự kiện đã bị một sự kiện khác trỏ `supersedes` tới (thuần hàm, dùng cho test hoặc xử lý in-memory)
export const filterActiveEvents = (events = []) => {
  const supersededIds = new Set(
    events.map((event) => (event?.supersedes ? String(event.supersedes) : null)).filter(Boolean)
  )
  if (supersededIds.size === 0) return events
  return events.filter((event) => !supersededIds.has(String(event._id)))
}

export const getSupersededEventIds = async (filter = {}, session = null) => {
  const query = FinancialEvent.distinct('supersedes', {
    ...filter,
    supersedes: { $ne: null },
  })
  if (session) query.session(session)
  return query
}

// Bộ lọc chỉ lấy các sự kiện đang có hiệu lực (chưa bị supersedes trỏ tới).
// Khi không giới hạn theo projectId, phải lấy toàn bộ `supersedes` để tránh trường hợp đổi `leadId`
// làm sự kiện thay thế nằm ngoài scope của PM cũ.
export const getActiveEventsFilter = async (baseFilter = {}, session = null) => {
  const scopeFilter = baseFilter.projectId ? { projectId: baseFilter.projectId } : {}
  const supersededIds = await getSupersededEventIds(scopeFilter, session)
  if (supersededIds.length === 0) return baseFilter
  return { ...baseFilter, _id: { $nin: supersededIds } }
}

export const getActiveProjectEvents = async (projectId, session = null) => {
  const filter = await getActiveEventsFilter({ projectId }, session)
  const query = FinancialEvent.find(filter).sort({ occurredAt: 1, _id: 1 })
  if (session) query.session(session)
  return query.lean()
}

// Sao chép các sự kiện đang có hiệu lực sang bản ghi mới với `supersedes` trỏ về `_id` bản gốc.
// Giữ nguyên eventType, occurredAt, invoiceId, lines (trừ khi overridesById cung cấp lines mới),
// đồng thời cập nhật thông tin dự án / khách hàng / PM hiện tại.
export const buildSupersededEventCopies = (activeEvents, ctx, overridesById = new Map()) =>
  activeEvents.map((event) => {
    const override = overridesById.get(String(event._id))
    return {
      projectId: ctx.projectId,
      projectName: ctx.projectName,
      leadId: ctx.leadId ?? null,
      customerId: ctx.customerId ?? null,
      customerName: ctx.customerName || '',
      invoiceId: event.invoiceId ?? null,
      supersedes: event._id,
      eventType: event.eventType,
      isInitial: Boolean(event.isInitial),
      occurredAt: event.occurredAt,
      serviceItemId: event.serviceItemId ?? null,
      previousEndDate: event.previousEndDate ?? null,
      serviceId: event.serviceId ?? null,
      vendorId: event.vendorId ?? null,
      packageName: event.packageName ?? '',
      lines: override?.lines !== undefined ? override.lines : event.lines || [],
    }
  })

// CHURN đang hiệu lực của một "kỳ" gói: cùng serviceItemId và previousEndDate (hạn gói lúc ghi churn) trùng
// một trong các mốc `periodEnds`. Dùng khi hủy lần gia hạn: kỳ do lần gia hạn đó tạo ra không còn nữa,
// nên CHURN ghi vào cuối kỳ ấy phải bị thay thế, nếu không gói bị tính churn hai lần.
export const findChurnEventsOfPeriod = (activeEvents = [], serviceItemId, periodEnds = []) => {
  const ends = new Set(
    periodEnds
      .filter(Boolean)
      .map((value) => new Date(value).getTime())
      .filter((time) => !Number.isNaN(time))
  )
  if (ends.size === 0) return []
  return activeEvents.filter(
    (event) =>
      event.eventType === 'CHURN' &&
      String(event.serviceItemId) === String(serviceItemId) &&
      event.previousEndDate &&
      ends.has(new Date(event.previousEndDate).getTime())
  )
}
