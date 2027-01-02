import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import FinancialEvent from '#models/FinancialEvent.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import PaymentIntent from '#modules/payment/PaymentIntent.js'
import { createInitialSaleEvent, createServiceSaleEvent } from '#domain/financials.js'
import {
  buildAddedItemsInvoiceData,
  buildInvoiceAdjustment,
  buildSaleInvoiceData,
  makeAdjustmentNumber,
} from '#domain/invoice.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import { buildSupersededEventCopies, getActiveProjectEvents } from '#domain/ledger.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { voidUncollectedInvoices } from '#services/invoiceVoidService.js'
import { syncLinkedWorkspaceLead } from '#services/projectHelpers.js'
import { valuesMatch } from '#services/projectService.js'
import { reconcileLedgerLinesToTarget } from '#services/settlementLedgerService.js'

export const applyProjectFinancialUpdatesInTx = async ({
  session,
  current,
  customer,
  reqUser,
  reason,
  now,
  previousFinancialState,
  financialValuesChanged,
  customerChange,
  leadChange,
  removedItemIds,
  autoTransition,
  previousProjectStatus,
}) => {
  const activeEvents = await getActiveProjectEvents(current._id, session)
  const initialSaleEvent = activeEvents.find((ev) => ev.eventType === 'SALE' && ev.isInitial)
  const addedSaleEvents = activeEvents.filter((ev) => ev.eventType === 'SALE' && !ev.isInitial)
  const addedItemIds = new Set(
    addedSaleEvents
      .map((ev) => String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || ''))
      .filter(Boolean)
  )
  const initialItems = current.serviceItems.filter(
    (item) => item.isInitial !== false && !addedItemIds.has(String(item._id))
  )

  // Legacy non-empty adjustments (không phải hủy hóa đơn hay đối soát settlement) có thể đã được phản ánh
  // trong snapshot dự án -> không tự ghi đè SALE để tránh tính trùng.
  if (
    financialValuesChanged &&
    activeEvents.some(
      (ev) =>
        ev.eventType === 'ADJUSTMENT' && !ev.voidsInvoiceId && !ev.settlementId && ev.lines?.length
    )
  ) {
    const error = new Error(
      'Dự án có bút toán điều chỉnh tài chính cần đối soát trước khi sửa giá trị'
    )
    error.status = StatusCodes.CONFLICT
    throw error
  }

  // Gói được tính lại hạn và còn hiệu lực: CHURN của kỳ cũ không còn đúng
  const revivedPeriods = new Set(
    current.serviceItems
      .filter((item) => item.endDate > now)
      .flatMap((item) => {
        const old = previousFinancialState.serviceItems.find(
          (o) => String(o._id) === String(item._id)
        )
        return old && !valuesMatch(old.endDate, item.endDate)
          ? [`${item._id}|${new Date(old.endDate).getTime()}`]
          : []
      })
  )
  const isStaleChurn = (doc) =>
    doc.eventType === 'CHURN' &&
    (removedItemIds.has(String(doc.serviceItemId)) ||
      revivedPeriods.has(`${doc.serviceItemId}|${new Date(doc.previousEndDate).getTime()}`))

  const addedInvoiceItemsMap = new Map()
  const addedEventsByInvoice = new Map()
  for (const ev of addedSaleEvents) {
    if (!ev.invoiceId) continue
    const invKey = String(ev.invoiceId)
    if (!addedInvoiceItemsMap.has(invKey)) addedInvoiceItemsMap.set(invKey, [])
    if (!addedEventsByInvoice.has(invKey)) addedEventsByInvoice.set(invKey, [])
    addedEventsByInvoice.get(invKey).push(ev)
    const itemId = String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || '')
    const item = itemId ? current.serviceItems.id(itemId) : null
    if (item) addedInvoiceItemsMap.get(invKey).push(item)
  }

  await current.save({ session })
  if (leadChange) await syncLinkedWorkspaceLead(current._id, leadChange, reqUser._id, session)

  const invoiceIds = await Invoice.find({ projectId: current._id })
    .sort({ _id: 1 })
    .select('_id')
    .session(session)
    .lean()
  const invoices = []
  for (const { _id } of invoiceIds) {
    const invoice = await lockInvoice(_id, session, { projectId: current._id })
    if (!invoice) throw new Error('Hóa đơn dự án đã thay đổi, vui lòng tải lại')
    invoices.push(invoice)
  }
  const adjustmentDocs = []
  const zeroBalanceReconciles = []

  // Mốc so sánh của hóa đơn đã thanh toán = phiếu điều chỉnh gần nhất (nếu có), không phải hóa đơn gốc
  const latestAdjustmentByInvoice = new Map()
  if (invoices.length > 0) {
    const previous = await InvoiceAdjustment.find({
      invoiceId: { $in: invoices.map((i) => i._id) },
    })
      .sort({ issuedAt: -1, _id: -1 })
      .session(session)
      .lean()
    for (const adj of previous) {
      const key = String(adj.invoiceId)
      if (!latestAdjustmentByInvoice.has(key)) latestAdjustmentByInvoice.set(key, adj)
    }
  }

  const overridesById = new Map()
  const applyCostOnlyOverride = (event, targetLines) => {
    const costByLineId = new Map(
      (targetLines || []).map((line) => [String(line.lineId), Number(line.cost || 0)])
    )
    let changed = false
    const nextLines = (event.lines || []).map((line) => {
      const key = String(line.lineId)
      if (!costByLineId.has(key)) return line
      const nextCost = costByLineId.get(key)
      if (Math.abs(nextCost - Number(line.cost || 0)) <= 1e-6) return line
      changed = true
      return { ...line, cost: nextCost }
    })
    if (changed) overridesById.set(String(event._id), { lines: nextLines })
  }

  const initialLedgerLines =
    financialValuesChanged && initialSaleEvent
      ? createInitialSaleEvent(
          { ...current.toObject(), serviceItems: initialItems },
          initialSaleEvent.occurredAt
        ).lines
      : null

  // Dựng lại các sự kiện SALE thêm gói cũ không gắn invoiceId (tương thích dữ liệu legacy)
  if (financialValuesChanged) {
    for (const ev of addedSaleEvents) {
      if (ev.invoiceId) continue
      const itemId = String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || '')
      const item = itemId ? current.serviceItems.id(itemId) : null
      overridesById.set(String(ev._id), {
        lines: item ? createServiceSaleEvent(item, current.customerId, ev.occurredAt).lines : [],
      })
    }
  }

  for (const invoice of invoices) {
    if (invoice.paymentStatus === 'VOID' || invoice.voidedPermanently) continue

    const invKey = String(invoice._id)
    const isInitialSaleInvoice =
      (initialSaleEvent?.invoiceId && invKey === String(initialSaleEvent.invoiceId)) ||
      ((!initialSaleEvent || !initialSaleEvent.invoiceId) &&
        invoice.sourceType === 'SALE' &&
        !invoice.pendingAction &&
        !addedInvoiceItemsMap.has(invKey))
    const isAddedItemsInvoice = !isInitialSaleInvoice && addedInvoiceItemsMap.has(invKey)

    let rebuilt = null
    let rebuiltLedgerLines = null
    if (financialValuesChanged) {
      if (isInitialSaleInvoice) {
        rebuilt = buildSaleInvoiceData(
          { ...current.toObject(), serviceItems: initialItems },
          customer,
          invoice.issuedAt
        )
        rebuiltLedgerLines = initialLedgerLines
      } else if (isAddedItemsInvoice) {
        const keptItems = addedInvoiceItemsMap.get(invKey)
        rebuilt =
          keptItems.length > 0
            ? buildAddedItemsInvoiceData(current, customer, keptItems, invoice.issuedAt)
            : { items: [], subtotal: 0, discountAmount: 0, vatAmount: 0, total: 0 }
        rebuiltLedgerLines = keptItems.flatMap(
          (item) => createServiceSaleEvent(item, current.customerId, now).lines
        )
      }
    }

    if (invoice.paymentStatus === 'PAID' || latestAdjustmentByInvoice.has(invKey)) {
      const last = latestAdjustmentByInvoice.get(invKey)
      const baseline = last ? { ...last.after, items: last.afterItems } : invoice
      const adjustment = buildInvoiceAdjustment(baseline, rebuilt)
      if (adjustment) {
        const _id = new mongoose.Types.ObjectId()
        adjustmentDocs.push({
          _id,
          adjustmentNumber: makeAdjustmentNumber(_id, now),
          invoiceId: invoice._id,
          invoiceNumber: invoice.invoiceNumber,
          projectId: current._id,
          projectName: current.projectName,
          leadId: invoice.leadId ?? null,
          customerId: invoice.customerId,
          issuedAt: now,
          reason: reason.slice(0, 500),
          createdBy: reqUser?._id ?? null,
          ...adjustment,
          hasLedgerSnapshot: rebuiltLedgerLines !== null,
          afterLedgerLines: rebuiltLedgerLines ?? [],
        })
      } else if (financialValuesChanged && rebuiltLedgerLines) {
        if (last) {
          zeroBalanceReconciles.push({ invoice, targetLines: rebuiltLedgerLines })
        } else if (isInitialSaleInvoice && initialSaleEvent) {
          applyCostOnlyOverride(initialSaleEvent, rebuiltLedgerLines)
        } else if (isAddedItemsInvoice) {
          for (const ev of addedEventsByInvoice.get(invKey) || []) {
            applyCostOnlyOverride(ev, rebuiltLedgerLines)
          }
        }
      }
      continue
    }

    if (financialValuesChanged) {
      if (isInitialSaleInvoice && initialSaleEvent && initialLedgerLines) {
        overridesById.set(String(initialSaleEvent._id), { lines: initialLedgerLines })
      } else if (isAddedItemsInvoice) {
        for (const ev of addedEventsByInvoice.get(invKey) || []) {
          const itemId = String(ev.serviceItemId || ev.lines?.[0]?.serviceItemId || '')
          const item = itemId ? current.serviceItems.id(itemId) : null
          overridesById.set(String(ev._id), {
            lines: item ? createServiceSaleEvent(item, current.customerId, ev.occurredAt).lines : [],
          })
        }
      }
    }

    const prevTotal = Math.round(Number(invoice.total ?? 0))
    const prevCustomerId = String(invoice.customerId)
    invoice.leadId = current.leadId ?? null
    invoice.customerId = current.customerId
    invoice.customerName = customer.fullName
    invoice.customerPhone = customer.phone || ''
    invoice.customerEmail = customer.email || ''
    invoice.customerAddress = customer.address || ''
    invoice.projectName = current.projectName

    if (rebuilt) {
      invoice.items = rebuilt.items
      invoice.subtotal = rebuilt.subtotal
      invoice.discountAmount = rebuilt.discountAmount
      invoice.vatAmount = rebuilt.vatAmount
      invoice.total = rebuilt.total
      if (rebuilt.items.length === 0 && ['DRAFT', 'UNPAID'].includes(invoice.paymentStatus)) {
        invoice.paymentStatus = 'VOID'
        invoice.statusBeforeVoid = null
        invoice.voidedPermanently = true
        invoice.voidedAt = now
      }
    }

    invoice.$locals.allowProjectCorrection = true
    await invoice.save({ session })

    if (
      invoice.paymentStatus === 'VOID' ||
      Math.round(Number(invoice.total ?? 0)) !== prevTotal ||
      String(invoice.customerId) !== prevCustomerId
    ) {
      await PaymentIntent.updateMany(
        { invoiceId: invoice._id, status: 'PENDING' },
        { $set: { status: 'SUPERSEDED' } },
        { session }
      )
    }
  }

  if (
    activeEvents.length > 0 &&
    (overridesById.size > 0 || customerChange || activeEvents.some(isStaleChurn))
  ) {
    const copiedDocs = buildSupersededEventCopies(
      activeEvents,
      {
        projectId: current._id,
        projectName: current.projectName,
        customerId: current.customerId,
        customerName: customer.fullName,
      },
      overridesById
    ).map((doc) =>
      isStaleChurn(doc)
        ? {
            ...doc,
            eventType: 'ADJUSTMENT',
            serviceItemId: null,
            previousEndDate: null,
            invoiceId: null,
            lines: [],
          }
        : doc
    )
    await FinancialEvent.insertMany(copiedDocs, { session })
  }

  let adjustmentsCreated = []
  if (adjustmentDocs.length > 0) {
    await InvoiceAdjustment.insertMany(adjustmentDocs, { session })
    adjustmentsCreated = adjustmentDocs.map((doc) => doc.adjustmentNumber)
    const affectedInvoices = adjustmentDocs
      .filter((doc) => doc.hasLedgerSnapshot)
      .map((doc) => ({
        doc,
        invoice: invoices.find((inv) => String(inv._id) === String(doc.invoiceId)),
      }))
      .filter(({ invoice }) => invoice && invoice.paymentStatus === 'PAID')
    if (affectedInvoices.length > 0) {
      const balances = await loadInvoiceBalances(
        affectedInvoices.map(({ invoice }) => invoice),
        session
      )
      for (const { doc, invoice } of affectedInvoices) {
        if ((balances.get(String(invoice._id)) ?? 0) === 0) {
          await reconcileLedgerLinesToTarget({
            invoice,
            targetLines: doc.afterLedgerLines || [],
            customerName: customer.fullName,
            effectiveAt: now,
            session,
          })
        }
      }
    }
  }

  for (const { invoice, targetLines } of zeroBalanceReconciles) {
    if (invoice.paymentStatus === 'PAID') {
      await reconcileLedgerLinesToTarget({
        invoice,
        targetLines,
        customerName: customer.fullName,
        effectiveAt: now,
        session,
      })
    }
  }

  if (autoTransition?.to === 'CANCELLED' && previousProjectStatus !== 'CANCELLED') {
    await voidUncollectedInvoices({
      project: current,
      customerName: customer.fullName,
      now,
      session,
    })
  }

  return adjustmentsCreated
}
