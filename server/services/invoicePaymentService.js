import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import Project from '#models/Project.js'
import Ticket from '#modules/ticket/Ticket.js'
import TicketMessage from '#modules/ticket/TicketMessage.js'
import { applyRenewal } from '#services/projectService.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { PROJECT_STATUS_LABELS, SYSTEM_ACTOR_NAME } from '#utils/constants.js'
import {
  addVat,
  createInitialSaleEvent,
  createServiceSaleEvent,
  serviceCycleAmounts,
} from '#domain/financials.js'
import { formatVND, unitLabel } from '#utils/format.js'
import { getActiveProjectEvents, recordLedgerEvents } from '#domain/ledger.js'
import { applyAutoStatus } from '#domain/projectAutoStatus.js'
import { calculateEndDate } from '#domain/serviceDates.js'

const makePendingActionConflict = (message) => {
  const err = makeHttpError(StatusCodes.CONFLICT, message)
  err.pendingActionConflict = true
  return err
}

const makeHttpError = (status, message) => {
  const err = new Error(message)
  err.status = status
  err.statusCode = status
  return err
}

// Kích hoạt các gói PENDING_PAYMENT theo ngày thanh toán thực tế và ghi bút toán SALE ban đầu (nếu chưa có).
export const activateProjectItemsAndInitialLedger = async ({
  project,
  invoice = null,
  actionDate = new Date(),
  session,
}) => {
  const effectiveDate =
    actionDate instanceof Date && !Number.isNaN(actionDate.getTime()) ? actionDate : new Date()
  let itemsUpdated = false
  for (const item of project.serviceItems || []) {
    if (item.status === 'PENDING_PAYMENT') {
      item.startDate = effectiveDate
      item.endDate = calculateEndDate(effectiveDate, item.duration, item.durationUnit)
      item.status = 'ACTIVE'
      item.reminders = []
      item.reminder30SentAt = null
      itemsUpdated = true
    }
  }

  const activeEvents = await getActiveProjectEvents(project._id, session)
  const hasInitialSale = activeEvents.some((ev) => ev.eventType === 'SALE' && ev.isInitial)
  if (!hasInitialSale) {
    const customer = await Customer.findById(project.customerId)
      .select('fullName')
      .session(session)
      .lean()
    const initialInvoice =
      invoice && invoice.sourceType === 'SALE' && !invoice.pendingAction
        ? invoice
        : await Invoice.findOne({
            projectId: project._id,
            sourceType: 'SALE',
            pendingAction: null,
            paymentStatus: { $in: ['PAID', 'UNPAID', 'DRAFT'] },
          })
            .sort({ _id: 1 })
            .session(session)
            .lean()
    const initialItems = (project.serviceItems || []).filter((it) => it.isInitial !== false)
    const initialSale = createInitialSaleEvent(
      { ...project.toObject(), serviceItems: initialItems },
      effectiveDate
    )
    await recordLedgerEvents(
      [initialSale],
      {
        projectId: project._id,
        projectName: project.projectName,
        leadId: project.leadId,
        customerName: customer?.fullName || invoice?.customerName || '',
        invoiceId: initialInvoice?._id ?? invoice?._id ?? null,
      },
      session
    )
  }

  return itemsUpdated
}

// Thu đủ các hóa đơn nháp (DRAFT) thì dự án chờ thanh toán tự chuyển sang đang hoạt động
export const activateDraftProject = async (invoice, user, session, effectiveAt = new Date()) => {
  // Khóa ghi document Project để loại write-skew khi 2 hóa đơn DRAFT được thanh toán song song
  const project = await Project.findOneAndUpdate(
    { _id: invoice.projectId, status: 'DRAFT', archivedAt: null },
    { $inc: { __v: 1 } },
    { session, returnDocument: 'after' }
  )
  if (!project) return
  const waiting = await Invoice.exists({
    projectId: project._id,
    paymentStatus: 'DRAFT',
    total: { $gt: 0 },
  }).session(session)
  if (waiting) return

  const now = new Date()
  // Đồng bộ các hóa đơn DRAFT 0đ đồng tồn tại sang PAID khi dự án được kích hoạt
  const zeroDrafts = await Invoice.find({
    projectId: project._id,
    paymentStatus: 'DRAFT',
    total: 0,
  }).session(session)
  for (const zeroInv of zeroDrafts) {
    zeroInv.paymentStatus = 'PAID'
    zeroInv.paidAt = now
    await zeroInv.save({ session })
  }
  const actionDate =
    effectiveAt instanceof Date && !Number.isNaN(effectiveAt.getTime()) ? effectiveAt : now
  const reason = `Đã thu tiền hóa đơn ${invoice.invoiceNumber}`
  project.status = 'ACTIVE'
  project.statusHistory.push({
    from: 'DRAFT',
    to: 'ACTIVE',
    at: now,
    by: user?._id ?? null,
    byName: user?.displayName || '',
    reason,
  })
  project.history.push({
    updatedBy: user?.displayName || SYSTEM_ACTOR_NAME,
    summary: 'Đổi trạng thái dự án',
    changes: [
      {
        detail: `Trạng thái: ${PROJECT_STATUS_LABELS.DRAFT} → ${PROJECT_STATUS_LABELS.ACTIVE}`,
        reason,
      },
    ],
  })
  await activateProjectItemsAndInitialLedger({
    project,
    invoice,
    actionDate,
    session,
  })
  applyAutoStatus(project, now) // gói đã hết hạn trong lúc chờ thu thì tạm dừng (tương thích dữ liệu cũ)
  await project.save({ session })
}

// Tự động thực thi gia hạn / thêm gói gắn với hóa đơn sau khi hóa đơn được xác nhận PAID.
// Chạy cùng transaction với thao tác đánh dấu PAID để đảm bảo nguyên tử và đúng một lần (appliedAt).
export const applyPendingTicketAction = async ({
  invoice,
  actor = null,
  req = null,
  session,
  now = new Date(),
  effectiveAt = now,
  sourceLabel = 'đã được thanh toán',
}) => {
  const action = invoice?.pendingAction
  if (!action || invoice.appliedAt) return null
  if (action.type !== 'SERVICE_RENEW' && action.type !== 'SERVICE_ADD') return null

  const actionDate =
    effectiveAt instanceof Date && !Number.isNaN(effectiveAt.getTime()) ? effectiveAt : now

  const project = await Project.findOne({ _id: invoice.projectId, archivedAt: null }).session(session)
  if (!project) {
    throw makePendingActionConflict(
      'Không tìm thấy dự án của hóa đơn để tự động thực thi.'
    )
  }
  if (project.status === 'CANCELLED') {
    throw makePendingActionConflict(
      'Dự án đã bị hủy, không thể tự động thực thi yêu cầu gia hạn / thêm gói.'
    )
  }

  const customer = await Customer.findById(project.customerId)
    .select('fullName')
    .session(session)
    .lean()
  const customerName = customer?.fullName || invoice.customerName || ''
  const actorName = actor?.displayName || SYSTEM_ACTOR_NAME
  const actorId = actor?._id ?? null
  const reason = `Tự động thực thi sau khi hóa đơn ${invoice.invoiceNumber} ${sourceLabel}`

  let summaryText = ''
  if (action.type === 'SERVICE_RENEW') {
    const pendingItems = Array.isArray(action.items) ? action.items : []
    if (pendingItems.length === 0) {
      throw makePendingActionConflict('Hóa đơn thiếu danh sách gói cần gia hạn.')
    }

    const results = []
    for (const entry of pendingItems) {
      const item = project.serviceItems.id(entry.itemId)
      if (!item) {
        throw makePendingActionConflict(
          `Không tìm thấy gói "${entry.packageName || entry.itemId}" trong dự án để gia hạn.`
        )
      }
      if (item.status === 'CANCELLED') {
        throw makePendingActionConflict(
          `Gói "${item.packageName}" đã bị hủy, không thể tự động gia hạn.`
        )
      }
      results.push(
        applyRenewal(project, item, Number(entry.duration), actionDate, reason, actorName, {
          ...(entry.renewalId && mongoose.isValidObjectId(entry.renewalId)
            ? { renewalId: new mongoose.Types.ObjectId(String(entry.renewalId)) }
            : {}),
          costPrice: Number(entry.costPrice ?? 0),
          sellingPrice: Number(entry.sellingPrice ?? 0),
          vatRate: Number(entry.vatRate ?? 0),
        })
      )
    }

    applyAutoStatus(project, now)
    await project.save({ session })
    await recordLedgerEvents(
      results.map((r) => r.event),
      {
        projectId: project._id,
        projectName: project.projectName,
        leadId: project.leadId,
        customerName,
        invoiceId: invoice._id,
      },
      session
    )

    for (const result of results) {
      await recordAuditLog({
        ...(req ? { req } : {}),
        actorId,
        session,
        action: 'SERVICE_ITEM_RENEW',
        targetType: 'Project',
        targetId: project._id,
        targetName: `${project.projectName} / ${result.item.packageName}`,
        summary: `Tự động gia hạn gói "${result.item.packageName}" thêm ${result.duration} ${unitLabel(result.item.durationUnit)} sau thanh toán`,
        reason,
        details: {
          itemId: result.item._id,
          packageName: result.item.packageName,
          durationAdded: result.duration,
          durationUnit: result.item.durationUnit,
          previousEndDate: result.previousEnd,
          newEndDate: result.newEnd,
          addedTotal: result.addedTotal,
          vatRate: result.renewal.vatRate,
          sellingPrice: result.renewal.sellingPrice,
          invoiceNumber: invoice.invoiceNumber,
          ticketId: action.ticketId || null,
          ticketNumber: action.ticketNumber || null,
        },
      })
    }

    summaryText = `Hóa đơn ${invoice.invoiceNumber} ${sourceLabel}. Hệ thống đã tự động gia hạn ${results.length} gói dịch vụ cho dự án "${project.projectName}".`
  } else if (action.type === 'SERVICE_ADD') {
    const pendingItems = Array.isArray(action.items) ? action.items : []
    if (pendingItems.length === 0) {
      throw makePendingActionConflict('Hóa đơn thiếu danh sách gói cần thêm mới.')
    }

    const startIndex = project.serviceItems.length
    for (const entry of pendingItems) {
      const duration = Number(entry.duration)
      const endDate = calculateEndDate(actionDate, duration, entry.durationUnit)
      project.serviceItems.push({
        ...(entry.serviceItemId && mongoose.isValidObjectId(entry.serviceItemId)
          ? { _id: new mongoose.Types.ObjectId(String(entry.serviceItemId)) }
          : {}),
        serviceId: entry.serviceId,
        vendorId: entry.vendorId,
        packageId: entry.packageId ?? null,
        packageName: entry.packageName,
        duration,
        durationUnit: entry.durationUnit,
        costPrice: Number(entry.costPrice ?? 0),
        sellingPrice: Number(entry.sellingPrice ?? 0),
        vatRate: Number(entry.vatRate ?? 0),
        isInitial: false,
        startDate: actionDate,
        endDate,
        status: 'ACTIVE',
        reminder30SentAt: null,
      })
    }

    const addedItems = project.serviceItems.slice(startIndex)
    applyAutoStatus(project, now)
    project.history.push({
      updatedBy: actorName,
      summary:
        addedItems.length === 1
          ? `Thêm gói ${addedItems[0].packageName}`
          : `Thêm ${addedItems.length} gói dịch vụ mới`,
      changes: addedItems.map((item) => {
        const gross = Math.round(addVat(serviceCycleAmounts(item).revenue, item.vatRate))
        return {
          detail:
            `Thêm gói ${item.packageName} (${item.duration} ${unitLabel(item.durationUnit)}, ` +
            `${formatVND(Number(item.sellingPrice || 0))}/đơn vị, cộng thêm ${formatVND(gross)} gồm VAT ${item.vatRate}%)`,
          reason,
        }
      }),
    })

    const saleEvents = addedItems.map((item) => {
      const event = createServiceSaleEvent(item, project.customerId, actionDate)
      event.invoiceId = invoice._id
      return event
    })

    await project.save({ session })
    await recordLedgerEvents(
      saleEvents,
      {
        projectId: project._id,
        projectName: project.projectName,
        leadId: project.leadId,
        customerName,
        invoiceId: invoice._id,
      },
      session
    )

    await recordAuditLog({
      ...(req ? { req } : {}),
      actorId,
      session,
      action: 'SERVICE_ITEM_ADD',
      targetType: 'Project',
      targetId: project._id,
      targetName: project.projectName,
      summary: `Tự động thêm ${addedItems.length} gói dịch vụ mới vào dự án "${project.projectName}" sau thanh toán`,
      reason,
      details: {
        projectName: project.projectName,
        itemCount: addedItems.length,
        invoiceNumber: invoice.invoiceNumber,
        ticketId: action.ticketId || null,
        ticketNumber: action.ticketNumber || null,
        changes: addedItems.map(
          (item) =>
            `${item.packageName}: ${item.duration} ${unitLabel(item.durationUnit)}, ` +
            `${formatVND(Number(item.sellingPrice || 0))}/đơn vị`
        ),
      },
    })

    summaryText = `Hóa đơn ${invoice.invoiceNumber} ${sourceLabel}. Hệ thống đã tự động thêm ${addedItems.length} gói dịch vụ mới vào dự án "${project.projectName}".`
  }

  invoice.appliedAt = now
  await invoice.save({ session })

  let completedTicketInfo = null
  if (action.ticketId && mongoose.isValidObjectId(action.ticketId)) {
    const sourceTicket = await Ticket.findById(action.ticketId).session(session)
    if (sourceTicket && !sourceTicket.usedAt && sourceTicket.status === 'APPROVED') {
      sourceTicket.status = 'DONE'
      sourceTicket.completedBy = actorId
      sourceTicket.completedAt = now
      sourceTicket.usedAt = now
      sourceTicket.usedForType = 'Project'
      sourceTicket.usedForId = project._id
      sourceTicket.lastActivityAt = now
      await sourceTicket.save({ session })

      await TicketMessage.create(
        [
          {
            ticketId: sourceTicket._id,
            authorType: 'system',
            authorName: 'Hệ thống',
            body: summaryText,
            isInternalNote: false,
          },
        ],
        { session, ordered: true }
      )

      await recordAuditLog({
        ...(req ? { req } : {}),
        actorId,
        session,
        action: 'TICKET_COMPLETE',
        targetType: 'Ticket',
        targetId: sourceTicket._id,
        targetName: `${sourceTicket.ticketNumber} - ${sourceTicket.title}`,
        summary: `Tự động hoàn thành ticket ${sourceTicket.ticketNumber} sau khi thanh toán hóa đơn ${invoice.invoiceNumber}`,
        details: {
          ticketNumber: sourceTicket.ticketNumber,
          type: sourceTicket.type,
          invoiceNumber: invoice.invoiceNumber,
        },
      })

      completedTicketInfo = {
        ticketId: String(sourceTicket._id),
        ticketNumber: sourceTicket.ticketNumber,
        type: sourceTicket.type,
        customerId: String(sourceTicket.customerId),
        createdByType: sourceTicket.createdByType,
        createdByUserId: sourceTicket.createdByUserId ? String(sourceTicket.createdByUserId) : null,
        summaryText,
      }
    }
  }

  return {
    type: action.type,
    projectId: String(project._id),
    projectName: project.projectName,
    summaryText,
    completedTicketInfo,
  }
}
