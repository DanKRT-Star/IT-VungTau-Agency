// domain/ledger.js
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
    settlementId: event.settlementId ?? ctx.settlementId ?? null,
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

// Các sự kiện CHURN của đúng một gói, rơi đúng vào một trong các ngày cuối kỳ `endDates`
export const findChurnEventsOfPeriod = (events = [], serviceItemId, endDates = []) => {
  const ends = new Set(endDates.filter(Boolean).map((date) => new Date(date).getTime()))
  return events.filter(
    (event) =>
      event.eventType === 'CHURN' &&
      String(event.serviceItemId) === String(serviceItemId) &&
      event.previousEndDate &&
      ends.has(new Date(event.previousEndDate).getTime())
  )
}

export const getSupersededEventIds = async (filter = {}, session = null) => {
  const query = FinancialEvent.distinct('supersedes', {
    ...filter,
    supersedes: { $ne: null },
  })
  if (session) query.session(session)
  return query
}

// Truy vấn các sự kiện đang có hiệu lực bằng $lookup trên index `supersedes`
// (không dùng distinct() + $nin toàn cục nên không chạm trần 16MB BSON khi sổ cái lớn dần).
export const queryActiveEvents = async (
  baseFilter = {},
  { projection = null, sort = null, session = null } = {}
) => {
  // Aggregation $match không tự cast string -> ObjectId như Model.find(), nên phải cast bằng schema trước
  const match = FinancialEvent.where(baseFilter).cast(FinancialEvent)
  const pipeline = [
    { $match: match },
    {
      $lookup: {
        from: FinancialEvent.collection.name,
        localField: '_id',
        foreignField: 'supersedes',
        pipeline: [{ $limit: 1 }, { $project: { _id: 1 } }],
        as: '_supersededBy',
      },
    },
    { $match: { '_supersededBy.0': { $exists: false } } },
    { $project: { _supersededBy: 0 } },
  ]
  if (projection) pipeline.push({ $project: projection })
  if (sort) pipeline.push({ $sort: sort })
  const agg = FinancialEvent.aggregate(pipeline)
  if (session) agg.session(session)
  return agg
}

// Bộ lọc chỉ lấy các sự kiện đang có hiệu lực (giữ tương thích cho truy vấn phạm vi hẹp;
// với truy vấn toàn cục hãy ưu tiên queryActiveEvents).
export const getActiveEventsFilter = async (baseFilter = {}, session = null) => {
  const scopeFilter = baseFilter.projectId ? { projectId: baseFilter.projectId } : {}
  const supersededIds = await getSupersededEventIds(scopeFilter, session)
  if (supersededIds.length === 0) return baseFilter
  return { ...baseFilter, _id: { $nin: supersededIds } }
}

export const getActiveProjectEvents = async (projectId, session = null) =>
  queryActiveEvents({ projectId }, { sort: { occurredAt: 1, _id: 1 }, session })

// Sao chép các sự kiện đang có hiệu lực sang bản ghi mới với `supersedes` trỏ về `_id` bản gốc.
// Giữ nguyên eventType, occurredAt, invoiceId, lines (trừ khi overridesById cung cấp lines mới),
// đồng thời cập nhật thông tin dự án / khách hàng hiện tại. PM (`leadId`) giữ nguyên PM lúc sự kiện phát sinh:
// đổi PM của dự án chỉ ảnh hưởng các sự kiện mới, không làm đổi doanh thu / KPI quá khứ của PM cũ.
export const buildSupersededEventCopies = (activeEvents, ctx, overridesById = new Map()) =>
  activeEvents.map((event) => {
    const override = overridesById.get(String(event._id))
    return {
      projectId: ctx.projectId,
      projectName: ctx.projectName,
      leadId: event.leadId ?? null,
      customerId: ctx.customerId ?? null,
      customerName: ctx.customerName || '',
      invoiceId: event.invoiceId ?? null,
      settlementId: event.settlementId ?? null,
      supersedes: event._id,
      voidsInvoiceId: event.voidsInvoiceId ?? null,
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
