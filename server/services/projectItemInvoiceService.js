import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import Project from '#models/Project.js'
import PaymentIntent from '#modules/payment/PaymentIntent.js'
import TicketMessage from '#modules/ticket/TicketMessage.js'
import { validateTicketForExecution } from '#modules/ticket/ticketGuard.js'
import { closePendingPaymentTickets } from '#modules/ticket/ticketPaymentClosure.js'
import { findPendingRenewalConflict } from '#modules/ticket/ticketValidators.js'
import { addVat, serviceCycleAmounts } from '#domain/financials.js'
import {
  buildBatchRenewalInvoiceData,
  buildInvoiceAdjustment,
  isRenewalInvoiceLine,
  makeAdjustmentNumber,
  makeInvoiceNumber,
  sumInvoiceLines,
} from '#domain/invoice.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import { calculateEndDate } from '#domain/serviceDates.js'
import {
  isDuplicateRenewal,
  readReason,
  resolveRenewalPricing,
  respondWithProject,
} from '#services/projectService.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { unitLabel } from '#utils/format.js'
import { fail } from '#utils/response.js'

export const makeHttpError = (status, message) =>
  Object.assign(new Error(message), { status, statusCode: status })

// Gắn hóa đơn deferred vào payload ticket và ghi chú nội bộ nếu admin ghi đè phạm vi đã duyệt
export const recordDeferredTicketLink = async ({ ticket, invoice, actorUser, now, session }) => {
  if (!ticket) return
  ticket.payload = {
    ...(ticket.payload && typeof ticket.payload === 'object' ? ticket.payload : {}),
    invoiceId: String(invoice._id),
    invoiceNumber: invoice.invoiceNumber,
  }
  ticket.markModified('payload')
  ticket.lastActivityAt = now
  await ticket.save({ session })

  const override = ticket.$locals?.ticketOverride
  if (override?.diffs?.length) {
    await TicketMessage.create(
      [
        {
          ticketId: ticket._id,
          authorType: 'user',
          authorUserId: actorUser._id,
          authorName: actorUser.displayName || 'Quản trị viên',
          body:
            `[Ghi đè thông tin đã duyệt khi xuất hóa đơn ${invoice.invoiceNumber}]\n` +
            `Lý do: ${override.reason}\n` +
            `Chênh lệch:\n- ${override.diffs.join('\n- ')}`,
          isInternalNote: true,
        },
      ],
      { session, ordered: true }
    )
  }
}

// Gia hạn một hoặc nhiều gói: khóa giá danh mục, xuất hóa đơn chờ thanh toán kèm pendingAction.
// Hệ thống chỉ thực thi gia hạn và ghi sổ cái sau khi hóa đơn được xác nhận PAID.
export const executeRenewals = async (req, res, { project, customer, entries }) => {
  if (project.status === 'DRAFT') {
    return fail(
      res,
      StatusCodes.CONFLICT,
      'Dự án đang chờ thanh toán hóa đơn ban đầu, hãy xác nhận thu tiền kích hoạt dự án trước khi gia hạn gói.'
    )
  }
  if (project.status === 'CANCELLED') {
    return fail(res, StatusCodes.CONFLICT, 'Dự án đã hủy, không thể gia hạn gói dịch vụ.')
  }
  const pendingItem = entries.find(({ item }) => item.status === 'PENDING_PAYMENT')
  if (pendingItem) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Gói "${pendingItem.item.packageName}" đang chờ thanh toán ban đầu, chưa thể gia hạn.`
    )
  }

  const now = new Date()
  const reason = readReason(req.body)
  const duplicated = entries.find(({ item, duration }) => isDuplicateRenewal(item, duration, now))
  if (duplicated) {
    return fail(
      res,
      StatusCodes.CONFLICT,
      `Gói "${duplicated.item.packageName}" vừa được gia hạn, vui lòng tải lại trang để kiểm tra`
    )
  }

  const validatedTicket = await validateTicketForExecution({
    ticketId: req.body?.ticketId,
    expectedType: 'SERVICE_RENEW',
    customerId: project.customerId,
    projectId: project._id,
    actorUser: req.user,
    overrideTicket: req.body?.overrideTicket === true,
    overrideReason: req.body?.overrideReason,
    operation: {
      items: entries.map(({ item, duration }) => ({
        itemId: item._id,
        packageName: item.packageName,
        duration: Number(duration),
      })),
    },
  })

  const pricings = await Promise.all(entries.map(({ item }) => resolveRenewalPricing(item)))
  const renewalPairs = []
  const pendingItems = []
  for (let index = 0; index < entries.length; index += 1) {
    const { item, duration } = entries[index]
    const pricing = pricings[index]
    const previousEnd = new Date(item.endDate)
    const base = previousEnd > now ? previousEnd : now
    const projectedNewEnd = calculateEndDate(base, duration, item.durationUnit)
    const renewalId = new mongoose.Types.ObjectId()
    renewalPairs.push({
      item,
      renewal: {
        _id: renewalId,
        duration,
        durationUnit: item.durationUnit,
        costPrice: pricing.costPrice,
        sellingPrice: pricing.sellingPrice,
        vatRate: pricing.vatRate,
        previousEndDate: previousEnd,
        newEndDate: projectedNewEnd,
      },
    })
    pendingItems.push({
      renewalId: String(renewalId),
      itemId: String(item._id),
      packageName: item.packageName,
      duration,
      durationUnit: item.durationUnit,
      costPrice: pricing.costPrice,
      sellingPrice: pricing.sellingPrice,
      vatRate: pricing.vatRate,
    })
  }

  let issuedInvoice = null
  try {
    await mongoose.connection.transaction(async (session) => {
      const lockedProject = await Project.findOneAndUpdate(
        { _id: project._id, __v: project.__v, archivedAt: null },
        { $inc: { __v: 1 } },
        { session, returnDocument: 'after' }
      )
      if (!lockedProject) {
        throw makeHttpError(
          StatusCodes.CONFLICT,
          'Dự án vừa được người khác cập nhật, vui lòng tải lại trang để kiểm tra.'
        )
      }
      if (lockedProject.status === 'DRAFT' || lockedProject.status === 'CANCELLED') {
        throw makeHttpError(
          StatusCodes.CONFLICT,
          'Trạng thái dự án đã thay đổi, không thể tạo hóa đơn gia hạn.'
        )
      }

      const renewalConflict = await findPendingRenewalConflict({
        project: lockedProject,
        itemIds: entries.map(({ item }) => item._id),
        excludeTicketId: validatedTicket?._id ?? null,
        session,
      })
      if (renewalConflict) throw makeHttpError(StatusCodes.CONFLICT, renewalConflict)

      const invoice = new Invoice(
        buildBatchRenewalInvoiceData(lockedProject, customer, renewalPairs, now)
      )
      invoice.invoiceNumber = makeInvoiceNumber(invoice._id, now)
      invoice.sourceTicketId = validatedTicket?._id ?? null
      invoice.pendingAction = {
        type: 'SERVICE_RENEW',
        ticketId: validatedTicket ? String(validatedTicket._id) : null,
        ticketNumber: validatedTicket?.ticketNumber || null,
        items: pendingItems,
      }
      await invoice.save({ session })
      issuedInvoice = invoice

      await recordDeferredTicketLink({
        ticket: validatedTicket,
        invoice,
        actorUser: req.user,
        now,
        session,
      })

      const override = validatedTicket?.$locals?.ticketOverride
      for (const pair of renewalPairs) {
        const addedTotal = Math.round(
          addVat(serviceCycleAmounts(pair.renewal).revenue, pair.renewal.vatRate)
        )
        await recordAuditLog({
          req,
          session,
          action: 'SERVICE_ITEM_RENEW',
          targetType: 'Project',
          targetId: lockedProject._id,
          targetName: `${lockedProject.projectName} / ${pair.item.packageName}`,
          summary: `Xuất hóa đơn gia hạn gói "${pair.item.packageName}" thêm ${pair.renewal.duration} ${unitLabel(pair.renewal.durationUnit)} (chờ thanh toán)`,
          reason: reason || null,
          details: {
            deferred: true,
            itemId: pair.item._id,
            packageName: pair.item.packageName,
            durationAdded: pair.renewal.duration,
            durationUnit: pair.renewal.durationUnit,
            addedTotal,
            vatRate: pair.renewal.vatRate,
            sellingPrice: pair.renewal.sellingPrice,
            invoiceNumber: invoice.invoiceNumber,
            ...(validatedTicket
              ? { ticketId: validatedTicket._id, ticketNumber: validatedTicket.ticketNumber }
              : {}),
            ...(override ? { ticketOverride: override } : {}),
          },
        })
      }
    })
  } catch (error) {
    if (error?.status === StatusCodes.CONFLICT || error?.statusCode === StatusCodes.CONFLICT) {
      return fail(res, StatusCodes.CONFLICT, error.message)
    }
    throw error
  }

  return respondWithProject(res, project._id, StatusCodes.OK, {
    deferred: true,
    invoice: {
      _id: issuedInvoice._id,
      invoiceNumber: issuedInvoice.invoiceNumber,
      total: issuedInvoice.total,
      paymentStatus: issuedInvoice.paymentStatus,
      pendingActionType: 'SERVICE_RENEW',
    },
  })
}

// Bỏ dòng của lần gia hạn khỏi hóa đơn gia hạn đã xuất:
// - chưa thanh toán: sửa trực tiếp (hủy vĩnh viễn hóa đơn nếu không còn dòng nào)
// - đã thanh toán: giữ nguyên hóa đơn, lập phiếu điều chỉnh giảm phần tiền của lần gia hạn
export const removeRenewalFromInvoice = async ({
  invoiceId,
  item,
  renewal,
  project,
  reason,
  req,
  now,
  session,
}) => {
  const invoice = await lockInvoice(invoiceId, session, {
    projectId: project._id,
    sourceType: 'RENEWAL',
  })
  if (!invoice) {
    throw makeHttpError(StatusCodes.CONFLICT, 'Không tìm thấy hóa đơn gia hạn; không thể hoàn tác')
  }
  if (invoice.paymentStatus === 'VOID') {
    throw makeHttpError(
      StatusCodes.CONFLICT,
      'Hóa đơn gia hạn đã hủy, không thể xóa lần gia hạn trước khi mở lại dự án'
    )
  }

  const last = await InvoiceAdjustment.findOne({ invoiceId: invoice._id })
    .sort({ issuedAt: -1, _id: -1 })
    .session(session)
    .lean()

  if (invoice.paymentStatus === 'PAID' || last) {
    const baseline = last ? { ...last.after, items: last.afterItems } : invoice
    const matches = baseline.items
      .map((line, i) => (isRenewalInvoiceLine(line, item, renewal) ? i : -1))
      .filter((i) => i >= 0)
    if (matches.length > 1) {
      throw makeHttpError(
        StatusCodes.CONFLICT,
        'Dòng hóa đơn gia hạn không xác định duy nhất; cần đối soát'
      )
    }
    const index = matches[0] ?? -1
    if (index < 0) {
      throw makeHttpError(
        StatusCodes.CONFLICT,
        'Không tìm thấy dòng hóa đơn gia hạn; không thể hoàn tác'
      )
    }

    const remaining = baseline.items.filter((_, i) => i !== index)
    const adjustment = buildInvoiceAdjustment(baseline, {
      items: remaining,
      ...sumInvoiceLines(remaining),
    })
    if (!adjustment) return null

    const _id = new mongoose.Types.ObjectId()
    const adjustmentNumber = makeAdjustmentNumber(_id, now)
    await InvoiceAdjustment.insertMany(
      [
        {
          _id,
          adjustmentNumber,
          invoiceId: invoice._id,
          invoiceNumber: invoice.invoiceNumber,
          projectId: project._id,
          projectName: project.projectName,
          leadId: invoice.leadId ?? null,
          customerId: invoice.customerId,
          issuedAt: now,
          reason: reason.slice(0, 500),
          createdBy: req.user?._id ?? null,
          ...adjustment,
        },
      ],
      { session }
    )
    return { invoiceNumber: invoice.invoiceNumber, adjustmentNumber }
  }

  const matches = invoice.items
    .map((line, i) => (isRenewalInvoiceLine(line, item, renewal) ? i : -1))
    .filter((i) => i >= 0)
  if (matches.length > 1) {
    throw makeHttpError(
      StatusCodes.CONFLICT,
      'Dòng hóa đơn gia hạn không xác định duy nhất; cần đối soát'
    )
  }
  const index = matches[0] ?? -1
  if (index < 0) {
    throw makeHttpError(
      StatusCodes.CONFLICT,
      'Không tìm thấy dòng hóa đơn gia hạn; không thể hoàn tác'
    )
  }

  const remaining = invoice.items.filter((_, i) => i !== index).map((line) => line.toObject())
  if (remaining.length === 0) {
    invoice.items = []
    invoice.subtotal = 0
    invoice.discountAmount = 0
    invoice.vatAmount = 0
    invoice.total = 0
    invoice.paymentStatus = 'VOID'
    invoice.statusBeforeVoid = null
    invoice.voidedPermanently = true
    invoice.voidedAt = now
    invoice.$locals.allowProjectCorrection = true
    await invoice.save({ session })
    await PaymentIntent.updateMany(
      { invoiceId: invoice._id, status: 'PENDING' },
      { $set: { status: 'SUPERSEDED' } },
      { session }
    )
    await closePendingPaymentTickets({
      invoiceId: invoice._id,
      reasonText: `Hóa đơn gia hạn ${invoice.invoiceNumber} đã bị hủy do xóa lần gia hạn.`,
      now,
      session,
    })
    return { invoiceNumber: invoice.invoiceNumber, voided: true }
  }

  invoice.items = remaining
  Object.assign(invoice, sumInvoiceLines(remaining))
  invoice.$locals.allowProjectCorrection = true
  await invoice.save({ session })
  await PaymentIntent.updateMany(
    { invoiceId: invoice._id, status: 'PENDING' },
    { $set: { status: 'SUPERSEDED' } },
    { session }
  )
  return { invoiceNumber: invoice.invoiceNumber }
}
