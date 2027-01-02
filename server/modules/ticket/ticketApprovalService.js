import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import PaymentIntent from '#modules/payment/PaymentIntent.js'
import { isAdminUser } from '#domain/financeRules.js'
import OtpChallenge from '#models/OtpChallenge.js'
import Project from '#models/Project.js'
import {
  CUSTOMER_PROFILE_FIELDS,
  applyCustomerProfileUpdate,
} from '#services/customerProfileService.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { activateDraftProject, applyPendingTicketAction } from '#services/invoicePaymentService.js'
import { reconcileLedgerOnSettlement } from '#services/settlementLedgerService.js'
import { resolveSafeEffectiveDate } from '#domain/paymentDate.js'
import { voidUncollectedInvoices } from '#services/invoiceVoidService.js'
import {
  getProjectCancelByTicketError,
  resolveCatalogItems,
  resolveRenewalPricing,
} from '#services/projectService.js'
import { notifyCustomer, notifyUsers } from '#modules/notification/notificationService.js'
import { getAuditChanges, recordAuditLog } from '#utils/auditLogger.js'
import { MAX_RENEW_DURATION, PROJECT_STATUS_LABELS } from '#utils/constants.js'
import { formatVND } from '#utils/format.js'
import { principalTypeFilter, revokeSessions } from '#utils/sessions.js'
import {
  buildAddedItemsInvoiceData,
  buildBatchRenewalInvoiceData,
  makeInvoiceNumber,
} from '#domain/invoice.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import { calculateEndDate } from '#domain/serviceDates.js'
import { httpError, safeTrimmedString } from './ticketConstants.js'
import { closePendingPaymentTickets } from './ticketPaymentClosure.js'
import Ticket from './Ticket.js'
import TicketMessage from './TicketMessage.js'
import {
  findPendingRenewalConflict,
  validateProfileChangePayload,
} from './ticketValidators.js'

// Duyệt ticket SERVICE_RENEW hoặc SERVICE_ADD: xuất hóa đơn theo giá danh mục hiện tại,
// chờ khách thanh toán (QR động SePay hoặc duyệt ticket QR tĩnh) rồi mới tự động thực thi lên dự án.
export const approveDeferredServiceTicket = async ({
  req,
  ticket,
  now,
  trimmedNote,
  effectiveReason,
}) => {
  let issuedInvoice = null
  await mongoose.connection.transaction(async (session) => {
    const freshTicket = await Ticket.findOne({
      _id: ticket._id,
      __v: ticket.__v,
      usedAt: null,
      status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO'] },
    }).session(session)

    if (!freshTicket) {
      throw httpError(
        StatusCodes.CONFLICT,
        'Ticket vừa được người khác xử lý, vui lòng tải lại trang.'
      )
    }

    // Khóa ghi Project để tuần tự hóa duyệt/gia hạn/hủy, tránh write-skew tạo trùng hóa đơn gia hạn
    const project = await Project.findOneAndUpdate(
      {
        _id: freshTicket.projectId,
        customerId: freshTicket.customerId,
        archivedAt: null,
      },
      { $inc: { __v: 1 } },
      { session, returnDocument: 'after' }
    )
    if (!project) {
      throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy dự án của ticket.')
    }
    if (project.status === 'DRAFT') {
      throw httpError(
        StatusCodes.CONFLICT,
        'Dự án đang chờ thanh toán hóa đơn ban đầu, chưa thể duyệt yêu cầu thêm hoặc gia hạn gói.'
      )
    }
    if (project.status === 'CANCELLED') {
      throw httpError(
        StatusCodes.CONFLICT,
        'Dự án đã bị hủy, không thể duyệt và xuất hóa đơn.'
      )
    }

    const customer = await Customer.findById(freshTicket.customerId).session(session).lean()
    if (!customer) {
      throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng của ticket.')
    }

    const rawItems = Array.isArray(freshTicket.payload?.items) ? freshTicket.payload.items : []
    if (rawItems.length === 0) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket không có danh sách gói dịch vụ hợp lệ.')
    }

    let invoice
    if (freshTicket.type === 'SERVICE_RENEW') {
      const renewalConflict = await findPendingRenewalConflict({
        project,
        itemIds: rawItems.map((entry) => entry?.itemId),
        excludeTicketId: freshTicket._id,
        session,
      })
      if (renewalConflict) {
        throw httpError(StatusCodes.CONFLICT, renewalConflict)
      }
      const renewalPairs = []
      const pendingItems = []
      for (const entry of rawItems) {
        const item = project.serviceItems.id(entry.itemId)
        if (!item) {
          throw httpError(
            StatusCodes.CONFLICT,
            `Gói "${entry.packageName || entry.itemId}" không còn tồn tại trong dự án.`
          )
        }
        if (item.status === 'PENDING_PAYMENT') {
          throw httpError(
            StatusCodes.CONFLICT,
            `Gói "${item.packageName}" đang chờ thanh toán ban đầu, chưa thể duyệt gia hạn.`
          )
        }
        if (item.status === 'CANCELLED') {
          throw httpError(
            StatusCodes.CONFLICT,
            `Gói "${item.packageName}" đã bị hủy, không thể duyệt gia hạn.`
          )
        }
        const duration = Number(entry.duration ?? 1)
        if (!Number.isInteger(duration) || duration < 1 || duration > MAX_RENEW_DURATION) {
          throw httpError(StatusCodes.BAD_REQUEST, 'Thời lượng gia hạn không hợp lệ.')
        }
        const pricing = await resolveRenewalPricing(item)
        const previousEnd = new Date(item.endDate)
        const base = previousEnd > now ? previousEnd : now
        const projectedNewEnd = calculateEndDate(base, duration, item.durationUnit)
        const renewalId = new mongoose.Types.ObjectId()
        const projectedRenewal = {
          _id: renewalId,
          duration,
          durationUnit: item.durationUnit,
          costPrice: pricing.costPrice,
          sellingPrice: pricing.sellingPrice,
          vatRate: pricing.vatRate,
          previousEndDate: previousEnd,
          newEndDate: projectedNewEnd,
        }
        renewalPairs.push({ item, renewal: projectedRenewal })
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

      invoice = new Invoice(buildBatchRenewalInvoiceData(project, customer, renewalPairs, now))
      invoice.invoiceNumber = makeInvoiceNumber(invoice._id, now)
      invoice.sourceTicketId = freshTicket._id
      invoice.pendingAction = {
        type: 'SERVICE_RENEW',
        ticketId: String(freshTicket._id),
        ticketNumber: freshTicket.ticketNumber,
        items: pendingItems,
      }
    } else {
      const catalog = await resolveCatalogItems(
        rawItems.map((entry) => ({
          packageId: entry.packageId,
          packageName: entry.packageName,
          duration: Number(entry.duration ?? 1),
        }))
      )
      if (catalog.error) {
        throw httpError(StatusCodes.BAD_REQUEST, catalog.error)
      }

      const projectedItems = catalog.items.map((item) => {
        const itemId = new mongoose.Types.ObjectId()
        return {
          ...item,
          _id: itemId,
          startDate: now,
          endDate: calculateEndDate(now, Number(item.duration), item.durationUnit),
        }
      })
      const pendingItems = projectedItems.map((item) => ({
        serviceItemId: String(item._id),
        serviceId: String(item.serviceId),
        vendorId: String(item.vendorId),
        packageId: item.packageId ? String(item.packageId) : null,
        packageName: item.packageName,
        duration: Number(item.duration),
        durationUnit: item.durationUnit,
        costPrice: Number(item.costPrice ?? 0),
        sellingPrice: Number(item.sellingPrice ?? 0),
        vatRate: Number(item.vatRate ?? 0),
      }))

      invoice = new Invoice(buildAddedItemsInvoiceData(project, customer, projectedItems, now))
      invoice.invoiceNumber = makeInvoiceNumber(invoice._id, now)
      invoice.sourceTicketId = freshTicket._id
      invoice.pendingAction = {
        type: 'SERVICE_ADD',
        ticketId: String(freshTicket._id),
        ticketNumber: freshTicket.ticketNumber,
        items: pendingItems,
      }
    }

    await invoice.save({ session })
    issuedInvoice = invoice

    freshTicket.payload = {
      ...(freshTicket.payload && typeof freshTicket.payload === 'object'
        ? freshTicket.payload
        : {}),
      invoiceId: String(invoice._id),
      invoiceNumber: invoice.invoiceNumber,
    }
    freshTicket.markModified('payload')
    freshTicket.status = 'APPROVED'
    freshTicket.reviewedBy = req.user._id
    freshTicket.reviewedAt = now
    if (trimmedNote || effectiveReason) {
      freshTicket.reviewNote = trimmedNote || effectiveReason
    }
    freshTicket.lastActivityAt = now
    await freshTicket.save({ session })

    const actionDesc = freshTicket.type === 'SERVICE_RENEW' ? 'gia hạn gói' : 'thêm gói mới'
    const sysBody = trimmedNote
      ? `Yêu cầu đã được duyệt và xuất hóa đơn ${invoice.invoiceNumber} (${formatVND(invoice.total)}). Hệ thống sẽ tự động ${actionDesc} sau khi hóa đơn được thanh toán. Ghi chú: ${trimmedNote}`
      : `Yêu cầu đã được duyệt và xuất hóa đơn ${invoice.invoiceNumber} (${formatVND(invoice.total)}). Hệ thống sẽ tự động ${actionDesc} sau khi hóa đơn được thanh toán.`

    await TicketMessage.create(
      [
        {
          ticketId: freshTicket._id,
          authorType: 'system',
          authorName: 'Hệ thống',
          body: sysBody,
          isInternalNote: false,
        },
      ],
      { session, ordered: true }
    )

    await recordAuditLog({
      req,
      session,
      action: 'TICKET_APPROVE',
      targetType: 'Ticket',
      targetId: freshTicket._id,
      targetName: `${freshTicket.ticketNumber} - ${freshTicket.title}`,
      summary: `Duyệt ticket ${freshTicket.ticketNumber} và xuất hóa đơn ${invoice.invoiceNumber}`,
      details: {
        ticketNumber: freshTicket.ticketNumber,
        type: freshTicket.type,
        status: 'APPROVED',
        invoiceId: invoice._id,
        invoiceNumber: invoice.invoiceNumber,
        invoiceTotal: invoice.total,
      },
    })
  })

  if (issuedInvoice) {
    await notifyCustomer(ticket.customerId, {
      type: 'TICKET_STATUS',
      title: `Đã duyệt ${ticket.ticketNumber} — chờ thanh toán ${issuedInvoice.invoiceNumber}`,
      body: `Số tiền cần thanh toán: ${formatVND(issuedInvoice.total)}. Thanh toán xong hệ thống sẽ tự động thực thi.`,
      link: `/invoices?q=${encodeURIComponent(issuedInvoice.invoiceNumber)}`,
    })
    if (ticket.createdByType === 'user' && ticket.createdByUserId) {
      await notifyUsers(
        [ticket.createdByUserId],
        {
          type: 'TICKET_STATUS',
          title: `Ticket ${ticket.ticketNumber} đã duyệt & xuất hóa đơn ${issuedInvoice.invoiceNumber}`,
          body: trimmedNote || ticket.title,
          link: `/tickets/${ticket._id}`,
        },
        { excludeUserId: req.user._id }
      )
    }
  }

  return ticket._id
}

// Duyệt ticket thanh toán hóa đơn: khóa hóa đơn, xác nhận PAID (hoặc thu chênh lệch) + kích hoạt dự án + tự động thực thi gói chờ trong cùng transaction
export const approveInvoicePaymentTicket = async ({
  req,
  ticket,
  now,
  trimmedNote,
  effectiveReason,
}) => {
  let pendingResult = null
  await mongoose.connection.transaction(async (session) => {
    const freshTicket = await Ticket.findOne({
      _id: ticket._id,
      __v: ticket.__v,
      usedAt: null,
      status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO'] },
    }).session(session)

    if (!freshTicket) {
      throw httpError(
        StatusCodes.CONFLICT,
        'Ticket vừa được người khác xử lý, vui lòng tải lại trang.'
      )
    }

    const invoiceId = safeTrimmedString(freshTicket.payload?.invoiceId)
    if (!mongoose.isValidObjectId(invoiceId)) {
      throw httpError(StatusCodes.BAD_REQUEST, 'Ticket thiếu mã hóa đơn hợp lệ.')
    }

    const invoice = await lockInvoice(invoiceId, session, { customerId: freshTicket.customerId })
    if (!invoice) {
      throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn của ticket.')
    }
    if (invoice.paymentStatus === 'VOID') {
      throw httpError(StatusCodes.CONFLICT, 'Hóa đơn đã bị hủy, không thể xác nhận thanh toán.')
    }

    const paymentKind = freshTicket.payload?.paymentKind === 'BALANCE' ? 'BALANCE' : 'INVOICE'

    if (paymentKind === 'BALANCE') {
      if (invoice.paymentStatus !== 'PAID') {
        throw httpError(
          StatusCodes.CONFLICT,
          'Trạng thái hóa đơn đã thay đổi, vui lòng đối chiếu lại trước khi duyệt.'
        )
      }
      const balance = (await loadInvoiceBalances([invoice], session)).get(String(invoice._id)) ?? 0
      if (balance <= 0) {
        throw httpError(StatusCodes.CONFLICT, 'Hóa đơn không còn khoản chênh lệch phải thu.')
      }
      const expected = Number(freshTicket.payload?.expectedAmount)
      if (Number.isFinite(expected) && expected !== balance) {
        throw httpError(
          StatusCodes.CONFLICT,
          'Số dư hóa đơn đã thay đổi, vui lòng đối chiếu lại trước khi duyệt.'
        )
      }
      const claimedAmount = Number(freshTicket.payload?.amount)
      if (
        Number.isFinite(claimedAmount) &&
        Math.round(claimedAmount) !== balance &&
        !trimmedNote &&
        !effectiveReason
      ) {
        throw httpError(
          StatusCodes.CONFLICT,
          'Số tiền khách khai báo khác số dư cần thu. Vui lòng nhập ghi chú xác nhận khi duyệt.'
        )
      }
      const latestAdj = await InvoiceAdjustment.findOne({ invoiceId: invoice._id })
        .sort({ issuedAt: -1, _id: -1 })
        .select('issuedAt')
        .session(session)
        .lean()
      const { effectiveAt } = resolveSafeEffectiveDate({
        txDate: freshTicket.payload?.paidAt,
        invoice,
        minDate: latestAdj?.issuedAt ?? invoice.issuedAt,
        allowPastMonth: isAdminUser(req.user),
        now,
      })
      const [settlement] = await InvoiceSettlement.create(
        [
          {
            invoiceId: invoice._id,
            invoiceNumber: invoice.invoiceNumber,
            customerId: invoice.customerId,
            createdBy: req.user._id,
            amount: balance,
            note: trimmedNote || `Thu chênh lệch qua ticket ${freshTicket.ticketNumber}`,
            occurredAt: effectiveAt,
          },
        ],
        { session }
      )
      await reconcileLedgerOnSettlement({
        invoice,
        settlement,
        effectiveAt,
        session,
      })
      await PaymentIntent.updateMany(
        { invoiceId: invoice._id, paymentKind: 'BALANCE', status: 'PENDING' },
        { $set: { status: 'SUPERSEDED' } },
        { session }
      )
      await recordAuditLog({
        req,
        session,
        action: 'INVOICE_SETTLEMENT',
        targetType: 'Invoice',
        targetId: invoice._id,
        targetName: invoice.invoiceNumber,
        summary: `Thu thêm hóa đơn ${invoice.invoiceNumber} qua ticket ${freshTicket.ticketNumber}`,
        reason: trimmedNote || null,
        details: { amount: balance, ticketId: freshTicket._id, ticketNumber: freshTicket.ticketNumber },
      })
    } else {
      const previousStatus = invoice.paymentStatus
      if (previousStatus === 'PAID') {
        throw httpError(
          StatusCodes.CONFLICT,
          'Hóa đơn đã được xác nhận thanh toán trước đó. Vui lòng đóng hoặc hủy ticket này.'
        )
      }
      const invoiceTotal = Math.round(Number(invoice.total ?? 0))
      const expected = Number(freshTicket.payload?.expectedAmount)
      if (Number.isFinite(expected) && expected !== invoiceTotal) {
        throw httpError(
          StatusCodes.CONFLICT,
          'Số tiền hóa đơn đã thay đổi kể từ lúc tạo ticket, vui lòng đối chiếu lại trước khi duyệt.'
        )
      }
      const claimedAmount = Number(freshTicket.payload?.amount)
      if (
        Number.isFinite(claimedAmount) &&
        Math.round(claimedAmount) !== invoiceTotal &&
        !trimmedNote &&
        !effectiveReason
      ) {
        throw httpError(
          StatusCodes.CONFLICT,
          'Số tiền khách khai báo khác tổng hóa đơn. Vui lòng nhập ghi chú xác nhận khi duyệt.'
        )
      }
      const { effectiveAt, paidAt } = resolveSafeEffectiveDate({
        txDate: freshTicket.payload?.paidAt,
        invoice,
        allowPastMonth: isAdminUser(req.user),
        now,
      })
      invoice.paymentStatus = 'PAID'
      invoice.paidAt = paidAt
      await invoice.save({ session })
      await PaymentIntent.updateMany(
        { invoiceId: invoice._id, status: 'PENDING' },
        { $set: { status: 'SUPERSEDED' } },
        { session }
      )
      pendingResult = await applyPendingTicketAction({
        invoice,
        actor: req.user,
        req,
        session,
        now,
        effectiveAt,
        sourceLabel: `được xác nhận thanh toán qua ticket ${freshTicket.ticketNumber}`,
      })
      if (invoice.sourceType === 'SALE') {
        await activateDraftProject(invoice, req.user, session, effectiveAt)
      }
      await recordAuditLog({
        req,
        session,
        action: 'INVOICE_PAYMENT_STATUS_UPDATE',
        targetType: 'Invoice',
        targetId: invoice._id,
        targetName: invoice.invoiceNumber,
        summary: `Cập nhật thanh toán hóa đơn ${invoice.invoiceNumber} qua ticket ${freshTicket.ticketNumber}`,
        reason: trimmedNote || null,
        details: {
          before: previousStatus,
          after: 'PAID',
          ticketId: freshTicket._id,
          ticketNumber: freshTicket.ticketNumber,
        },
      })
    }

    freshTicket.status = 'DONE'
    freshTicket.reviewedBy = req.user._id
    freshTicket.reviewedAt = now
    freshTicket.reviewNote = trimmedNote || effectiveReason
    freshTicket.completedBy = req.user._id
    freshTicket.completedAt = now
    freshTicket.usedAt = now
    freshTicket.usedForType = 'Invoice'
    freshTicket.usedForId = invoice._id
    freshTicket.lastActivityAt = now
    await freshTicket.save({ session })

    await closePendingPaymentTickets({
      invoiceId: invoice._id,
      reasonText:
        paymentKind === 'BALANCE'
          ? `Khoản chênh lệch hóa đơn ${invoice.invoiceNumber} đã được xác nhận thu qua ticket ${freshTicket.ticketNumber}.`
          : `Hóa đơn ${invoice.invoiceNumber} đã được xác nhận thanh toán qua ticket ${freshTicket.ticketNumber}.`,
      now,
      session,
      excludeTicketId: freshTicket._id,
    })

    await TicketMessage.create(
      [
        {
          ticketId: freshTicket._id,
          authorType: 'system',
          authorName: 'Hệ thống',
          body:
            paymentKind === 'BALANCE'
              ? trimmedNote
                ? `Đã xác nhận thu chênh lệch cho hóa đơn ${invoice.invoiceNumber}. Ghi chú: ${trimmedNote}`
                : `Đã xác nhận thu chênh lệch cho hóa đơn ${invoice.invoiceNumber}.`
              : trimmedNote
                ? `Đã xác nhận thanh toán hóa đơn ${invoice.invoiceNumber}. Ghi chú: ${trimmedNote}`
                : `Đã xác nhận thanh toán hóa đơn ${invoice.invoiceNumber}.`,
          isInternalNote: false,
        },
      ],
      { session }
    )

    await recordAuditLog({
      session,
      req,
      action: 'TICKET_APPROVE',
      targetType: 'Ticket',
      targetId: freshTicket._id,
      targetName: `${freshTicket.ticketNumber} - ${freshTicket.title}`,
      summary: `Duyệt & xác nhận thanh toán ticket ${freshTicket.ticketNumber}`,
      details: {
        ticketNumber: freshTicket.ticketNumber,
        type: freshTicket.type,
        invoiceNumber: invoice.invoiceNumber,
        paymentKind,
        status: 'DONE',
      },
    })
  })

  await notifyCustomer(ticket.customerId, {
    type: 'TICKET_STATUS',
    title: `Yêu cầu ${ticket.ticketNumber} đã được xác nhận thanh toán`,
    body: pendingResult?.summaryText || trimmedNote || ticket.title,
    link: `/tickets/${ticket._id}`,
  })
  if (pendingResult?.completedTicketInfo) {
    const info = pendingResult.completedTicketInfo
    await notifyCustomer(info.customerId, {
      type: 'TICKET_STATUS',
      title: `Yêu cầu ${info.ticketNumber} đã hoàn thành tự động`,
      body: info.summaryText,
      link: `/tickets/${info.ticketId}`,
    })
    if (info.createdByType === 'user' && info.createdByUserId) {
      await notifyUsers(
        [info.createdByUserId],
        {
          type: 'TICKET_STATUS',
          title: `Ticket ${info.ticketNumber} đã hoàn thành tự động`,
          body: info.summaryText,
          link: `/tickets/${info.ticketId}`,
        },
        { excludeUserId: req.user._id }
      )
    }
  }
  if (ticket.createdByType === 'user' && ticket.createdByUserId) {
    await notifyUsers(
      [ticket.createdByUserId],
      {
        type: 'TICKET_STATUS',
        title: `Ticket ${ticket.ticketNumber} đã được xác nhận thanh toán`,
        body: trimmedNote || ticket.title,
        link: `/tickets/${ticket._id}`,
      },
      { excludeUserId: req.user._id }
    )
  }

  return ticket._id
}

// Duyệt ticket đổi thông tin khách hàng: cập nhật Customer + đồng bộ hóa đơn chưa thu trong cùng transaction
export const approveProfileChangeTicket = async ({
  req,
  ticket,
  now,
  trimmedNote,
  effectiveReason,
}) => {
  let emailChangedForPortal = false
  await mongoose.connection.transaction(async (session) => {
    const freshTicket = await Ticket.findOne({
      _id: ticket._id,
      __v: ticket.__v,
      usedAt: null,
      status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO'] },
    }).session(session)

    if (!freshTicket) {
      throw httpError(
        StatusCodes.CONFLICT,
        'Ticket vừa được người khác xử lý, vui lòng tải lại trang.'
      )
    }

    const customer = await Customer.findById(freshTicket.customerId).session(session)
    if (!customer) {
      throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy khách hàng của ticket.')
    }

    const validated = await validateProfileChangePayload({
      customer,
      rawChanges: freshTicket.payload?.changes,
      session,
    })

    const { previous, syncedUnpaidInvoices } = await applyCustomerProfileUpdate({
      customer,
      payload: validated.changes,
      session,
    })
    emailChangedForPortal =
      Boolean(customer.username) &&
      String(previous.email ?? '').trim().toLowerCase() !==
        String(customer.email ?? '').trim().toLowerCase()

    freshTicket.payload = validated
    freshTicket.status = 'DONE'
    freshTicket.reviewedBy = req.user._id
    freshTicket.reviewedAt = now
    freshTicket.reviewNote = trimmedNote || effectiveReason
    freshTicket.completedBy = req.user._id
    freshTicket.completedAt = now
    freshTicket.usedAt = now
    freshTicket.usedForType = 'Customer'
    freshTicket.usedForId = customer._id
    freshTicket.lastActivityAt = now

    await freshTicket.save({ session })

    await TicketMessage.create(
      [
        {
          ticketId: freshTicket._id,
          authorType: 'system',
          authorName: 'Hệ thống',
          body: trimmedNote
            ? `Yêu cầu cập nhật thông tin đã được duyệt và áp dụng. Ghi chú: ${trimmedNote}`
            : 'Yêu cầu cập nhật thông tin đã được duyệt và áp dụng.',
          isInternalNote: false,
        },
      ],
      { session }
    )

    const changedFields = Object.hasOwn(validated.changes, 'customerType')
      ? CUSTOMER_PROFILE_FIELDS
      : Object.keys(validated.changes)

    await recordAuditLog({
      session,
      req,
      action: 'CUSTOMER_UPDATE',
      targetType: 'Customer',
      targetId: customer._id,
      targetName: customer.fullName,
      summary: `Cập nhật khách hàng qua ticket ${freshTicket.ticketNumber}`,
      details: {
        ticketId: freshTicket._id,
        ticketNumber: freshTicket.ticketNumber,
        syncedUnpaidInvoices,
        changes: getAuditChanges(validated.previousSnapshot, customer, changedFields),
      },
    })

    await recordAuditLog({
      session,
      req,
      action: 'TICKET_APPROVE',
      targetType: 'Ticket',
      targetId: freshTicket._id,
      targetName: `${freshTicket.ticketNumber} - ${freshTicket.title}`,
      summary: `Duyệt & áp dụng ticket đổi thông tin ${freshTicket.ticketNumber}`,
      details: {
        ticketNumber: freshTicket.ticketNumber,
        type: freshTicket.type,
        status: 'DONE',
        syncedUnpaidInvoices,
      },
    })
  })

  if (emailChangedForPortal) {
    await revokeSessions({ userId: ticket.customerId, ...principalTypeFilter('customer') })
    await OtpChallenge.deleteMany({ userId: ticket.customerId, ...principalTypeFilter('customer') })
  }

  await notifyCustomer(ticket.customerId, {
    type: 'TICKET_STATUS',
    title: `Yêu cầu ${ticket.ticketNumber} đã được duyệt & áp dụng`,
    body: trimmedNote || ticket.title,
    link: `/tickets/${ticket._id}`,
  })
  if (ticket.createdByType === 'user' && ticket.createdByUserId) {
    await notifyUsers(
      [ticket.createdByUserId],
      {
        type: 'TICKET_STATUS',
        title: `Ticket ${ticket.ticketNumber} đã được duyệt & áp dụng`,
        body: trimmedNote || ticket.title,
        link: `/tickets/${ticket._id}`,
      },
      { excludeUserId: req.user._id }
    )
  }

  return ticket._id
}

// Duyệt ticket yêu cầu hủy dự án: kiểm tra lại mọi gói đã hủy/hết hạn, hủy dự án,
// hủy các hóa đơn chưa thu và hoàn thành ticket trong cùng transaction.
export const approveProjectCancelTicket = async ({
  req,
  ticket,
  now,
  trimmedNote,
  effectiveReason,
}) => {
  let cancelledProjectName = ''
  let voidedInvoices = []
  await mongoose.connection.transaction(async (session) => {
    const freshTicket = await Ticket.findOne({
      _id: ticket._id,
      __v: ticket.__v,
      usedAt: null,
      status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO'] },
    }).session(session)

    if (!freshTicket) {
      throw httpError(
        StatusCodes.CONFLICT,
        'Ticket vừa được người khác xử lý, vui lòng tải lại trang.'
      )
    }

    // Khóa ghi Project để tuần tự hóa duyệt/gia hạn/hủy, tránh write-skew tạo trùng hóa đơn gia hạn
    const project = await Project.findOneAndUpdate(
      {
        _id: freshTicket.projectId,
        customerId: freshTicket.customerId,
        archivedAt: null,
      },
      { $inc: { __v: 1 } },
      { session, returnDocument: 'after' }
    )

    const blockError = getProjectCancelByTicketError(project, now)
    if (blockError) {
      throw httpError(blockError.status, blockError.message)
    }

    const previousStatus = project.status
    const fromLabel = PROJECT_STATUS_LABELS[previousStatus] || previousStatus
    const toLabel = PROJECT_STATUS_LABELS.CANCELLED
    const cancelReason =
      trimmedNote ||
      effectiveReason ||
      safeTrimmedString(freshTicket.payload?.reason) ||
      `Duyệt yêu cầu hủy dự án qua ticket ${freshTicket.ticketNumber}`

    const updatedProject = await Project.findOneAndUpdate(
      { _id: project._id, status: previousStatus, __v: project.__v },
      {
        $set: { status: 'CANCELLED', autoPaused: false },
        $inc: { __v: 1 },
        $push: {
          statusHistory: {
            from: previousStatus,
            to: 'CANCELLED',
            at: now,
            by: req.user._id,
            byName: req.user.displayName || '',
            reason: cancelReason,
          },
          history: {
            updatedBy: req.user.displayName || 'Hệ thống',
            summary: 'Đổi trạng thái dự án',
            changes: [{ detail: `Trạng thái: ${fromLabel} → ${toLabel}`, reason: cancelReason }],
          },
        },
      },
      { returnDocument: 'after', session }
    )
    if (!updatedProject) {
      throw httpError(
        StatusCodes.CONFLICT,
        'Trạng thái dự án vừa được người khác thay đổi, vui lòng tải lại trang.'
      )
    }

    if (previousStatus === 'DRAFT') {
      // Dự án chưa thanh toán bị hủy: hủy luôn các gói PENDING_PAYMENT (hoặc gói cũ chưa chạy)
      await Project.updateOne(
        { _id: project._id },
        {
          $set: {
            'serviceItems.$[item].status': 'CANCELLED',
            'serviceItems.$[item].cancelAtEnd': false,
            'serviceItems.$[item].cancelRequestedAt': now,
            'serviceItems.$[item].cancelReason': 'Dự án chưa thanh toán đã bị hủy',
          },
          $inc: { __v: 1 },
        },
        {
          session,
          arrayFilters: [
            { 'item.status': { $in: ['PENDING_PAYMENT', 'ACTIVE', 'EXPIRING_SOON'] } },
          ],
        }
      )
    } else {
      // Đánh dấu hủy các gói đã quá endDate nhưng cron chưa kịp chuyển sang EXPIRED
      await Project.updateOne(
        { _id: project._id },
        {
          $set: {
            'serviceItems.$[item].cancelAtEnd': true,
            'serviceItems.$[item].cancelRequestedAt': now,
            'serviceItems.$[item].cancelReason': 'Dự án bị hủy',
          },
          $inc: { __v: 1 },
        },
        {
          session,
          arrayFilters: [
            { 'item.status': { $in: ['ACTIVE', 'EXPIRING_SOON'] }, 'item.cancelAtEnd': { $ne: true } },
          ],
        }
      )
    }

    const customer = await Customer.findById(freshTicket.customerId)
      .select('fullName')
      .session(session)
      .lean()
    voidedInvoices = await voidUncollectedInvoices({
      project,
      customerName: customer?.fullName,
      now,
      session,
    })
    cancelledProjectName = project.projectName

    freshTicket.status = 'DONE'
    freshTicket.reviewedBy = req.user._id
    freshTicket.reviewedAt = now
    freshTicket.reviewNote = cancelReason
    freshTicket.completedBy = req.user._id
    freshTicket.completedAt = now
    freshTicket.usedAt = now
    freshTicket.usedForType = 'Project'
    freshTicket.usedForId = project._id
    freshTicket.lastActivityAt = now
    await freshTicket.save({ session })

    const voidNote =
      voidedInvoices.length > 0 ? ` Hóa đơn chưa thu đã hủy: ${voidedInvoices.join(', ')}.` : ''
    const sysBody = trimmedNote
      ? `Yêu cầu hủy dự án "${project.projectName}" đã được duyệt và áp dụng.${voidNote} Ghi chú: ${trimmedNote}`
      : `Yêu cầu hủy dự án "${project.projectName}" đã được duyệt và áp dụng.${voidNote}`

    await TicketMessage.create(
      [
        {
          ticketId: freshTicket._id,
          authorType: 'system',
          authorName: 'Hệ thống',
          body: sysBody,
          isInternalNote: false,
        },
      ],
      { session, ordered: true }
    )

    await recordAuditLog({
      session,
      req,
      action: 'PROJECT_STATUS_CHANGE',
      targetType: 'Project',
      targetId: project._id,
      targetName: project.projectName,
      summary: `Hủy dự án "${project.projectName}" qua ticket ${freshTicket.ticketNumber}`,
      details: {
        from: previousStatus,
        to: 'CANCELLED',
        reason: cancelReason,
        ticketId: freshTicket._id,
        ticketNumber: freshTicket.ticketNumber,
        ...(voidedInvoices.length > 0 ? { voidedInvoices } : {}),
      },
    })

    await recordAuditLog({
      session,
      req,
      action: 'TICKET_APPROVE',
      targetType: 'Ticket',
      targetId: freshTicket._id,
      targetName: `${freshTicket.ticketNumber} - ${freshTicket.title}`,
      summary: `Duyệt & hủy dự án qua ticket ${freshTicket.ticketNumber}`,
      details: {
        ticketNumber: freshTicket.ticketNumber,
        type: freshTicket.type,
        projectId: project._id,
        projectName: project.projectName,
        status: 'DONE',
        ...(voidedInvoices.length > 0 ? { voidedInvoices } : {}),
      },
    })
  })

  await notifyCustomer(ticket.customerId, {
    type: 'TICKET_STATUS',
    title: `Yêu cầu hủy dự án ${ticket.ticketNumber} đã được duyệt`,
    body: cancelledProjectName
      ? `Dự án "${cancelledProjectName}" đã được chuyển sang trạng thái Đã hủy.`
      : trimmedNote || ticket.title,
    link: `/tickets/${ticket._id}`,
  })
  if (ticket.createdByType === 'user' && ticket.createdByUserId) {
    await notifyUsers(
      [ticket.createdByUserId],
      {
        type: 'TICKET_STATUS',
        title: `Ticket ${ticket.ticketNumber} đã duyệt & hủy dự án`,
        body: cancelledProjectName || trimmedNote || ticket.title,
        link: `/tickets/${ticket._id}`,
      },
      { excludeUserId: req.user._id }
    )
  }

  return ticket._id
}
