import crypto from 'crypto'
import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'
import Invoice from '#models/Invoice.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import User from '#models/User.js'
import { closePendingPaymentTickets } from '#modules/ticket/ticketPaymentClosure.js'
import Notification from '#modules/notification/Notification.js'
import {
  notifyCustomer,
  notifyUsers,
} from '#modules/notification/notificationService.js'
import { emitToRoom, principalRoom } from '#modules/realtime/socketHub.js'
import { loadInvoiceBalances } from '#services/invoiceBalanceService.js'
import { activateDraftProject, applyPendingTicketAction } from '#services/invoicePaymentService.js'
import { reconcileLedgerOnSettlement } from '#services/settlementLedgerService.js'
import { resolveSafeEffectiveDate } from '#domain/paymentDate.js'
import { recordAuditLog } from '#utils/auditLogger.js'
import { lockInvoice } from '#domain/invoiceLock.js'
import logger from '#utils/logger.js'
import PaymentIntent from './PaymentIntent.js'
import PaymentTransaction from './PaymentTransaction.js'
import {
  getMonthlyIncomingCount,
  getPaymentAvailability,
  getSePayConfig,
  getVnMonthKey,
} from './paymentConfig.js'
import { buildVietQrPayload } from './vietqr.js'

const PAYMENT_CODE_REGEX = /ITVT[\s-]?([A-Z0-9]{8,14})/gi
const SYSTEM_ACTOR = { _id: null, displayName: 'Hệ thống SePay' }

const httpError = (statusCode, message) => {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

const generatePaymentCode = () => `ITVT${crypto.randomBytes(5).toString('hex').toUpperCase()}`

// So sánh hằng thời gian thông qua SHA-256 digest (không lộ độ dài API key)
export const verifySePayApiKey = (req) => {
  const { apiKey } = getSePayConfig()
  if (!apiKey) return false
  const header = String(req.headers.authorization || '').trim()
  const match = /^apikey\s+(.+)$/i.exec(header)
  if (!match) return false
  const provided = match[1].trim()
  if (!provided) return false
  const a = crypto.createHash('sha256').update(provided).digest()
  const b = crypto.createHash('sha256').update(apiKey).digest()
  return crypto.timingSafeEqual(a, b)
}

export const extractPaymentCodes = (payload = {}) => {
  const seen = new Set()
  const codes = []
  const candidates = [payload.code, payload.content, payload.description]
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    PAYMENT_CODE_REGEX.lastIndex = 0
    let match
    while ((match = PAYMENT_CODE_REGEX.exec(raw)) !== null) {
      const normalized = `ITVT${match[1].toUpperCase()}`
      if (!seen.has(normalized)) {
        seen.add(normalized)
        codes.push(normalized)
      }
      if (normalized.length > 14 && /^ITVT[A-F0-9]{10}/.test(normalized)) {
        const prefix = normalized.slice(0, 14)
        if (!seen.has(prefix)) {
          seen.add(prefix)
          codes.push(prefix)
        }
      }
    }
  }
  return codes
}

export const extractPaymentCode = (payload = {}) => extractPaymentCodes(payload)[0] || ''

// Chuỗi ngày giờ SePay thường có dạng 'YYYY-MM-DD HH:mm:ss' theo giờ Việt Nam (không có offset)
const parseSePayDate = (value) => {
  if (!value) return new Date()
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value
  const str = String(value).trim()
  const vnMatch = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/.exec(str)
  if (vnMatch) {
    const parsed = new Date(`${vnMatch[1]}T${vnMatch[2]}+07:00`)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  const fallback = new Date(str)
  return Number.isNaN(fallback.getTime()) ? new Date() : fallback
}

const findFinanceAlertRecipients = async (invoiceLeadId = null) => {
  const ids = new Set()
  if (invoiceLeadId) ids.add(String(invoiceLeadId))
  const users = await User.find({
    isActive: true,
    $or: [
      { role: 'admin' },
      { permissions: { $all: ['invoice.update_payment', 'finance.view_all'] } },
    ],
  })
    .select('_id')
    .lean()
  for (const user of users) ids.add(String(user._id))
  return [...ids]
}

export const createOrReusePaymentIntent = async ({ customerId, invoice }) => {
  const availability = await getPaymentAvailability()
  if (!availability.autoQrEnabled || !availability.dynamicBank) {
    throw httpError(
      StatusCodes.CONFLICT,
      availability.disabledReason ||
        'Thanh toán QR tự động tạm thời chưa sẵn sàng, vui lòng chọn mục QR tĩnh.'
    )
  }

  let paymentKind = 'INVOICE'
  let expectedAmount = 0
  let intent = null

  try {
    await mongoose.connection.transaction(async (session) => {
      const lockedInvoice = await lockInvoice(invoice._id, session)
      if (!lockedInvoice) {
        throw httpError(StatusCodes.NOT_FOUND, 'Không tìm thấy hóa đơn.')
      }
      if (lockedInvoice.paymentStatus === 'VOID') {
        throw httpError(StatusCodes.CONFLICT, 'Hóa đơn đã bị hủy, không thể thanh toán.')
      }

      paymentKind = 'INVOICE'
      expectedAmount = Math.round(Number(lockedInvoice.total ?? 0))

      if (lockedInvoice.paymentStatus === 'PAID') {
        const balance = (await loadInvoiceBalances([lockedInvoice], session)).get(String(lockedInvoice._id)) ?? 0
        if (balance <= 0) {
          throw httpError(StatusCodes.CONFLICT, 'Hóa đơn này đã được thanh toán đầy đủ.')
        }
        paymentKind = 'BALANCE'
        expectedAmount = Math.round(balance)
      }

      if (expectedAmount <= 0) {
        throw httpError(StatusCodes.BAD_REQUEST, 'Số tiền hóa đơn không hợp lệ để tạo mã QR.')
      }

      intent = await PaymentIntent.findOne({
        invoiceId: lockedInvoice._id,
        customerId,
        paymentKind,
        expectedAmount,
        status: 'PENDING',
      })
        .sort({ createdAt: -1 })
        .session(session)

      if (!intent) {
        await PaymentIntent.updateMany(
          { invoiceId: lockedInvoice._id, customerId, status: 'PENDING' },
          { $set: { status: 'SUPERSEDED' } },
          { session }
        )
        const [created] = await PaymentIntent.create(
          [
            {
              invoiceId: lockedInvoice._id,
              customerId,
              paymentCode: generatePaymentCode(),
              paymentKind,
              expectedAmount,
              status: 'PENDING',
            },
          ],
          { session }
        )
        intent = created
      }
    })
  } catch (error) {
    if (error?.code === 11000) {
      throw httpError(
        StatusCodes.CONFLICT,
        'Yêu cầu thanh toán vừa thay đổi, vui lòng thử tạo lại mã QR.'
      )
    }
    throw error
  }

  const { bankName, bankBin, accountNo, accountName } = availability.dynamicBank
  const vietqrPayload = buildVietQrPayload({
    bankBin,
    accountNo,
    amount: expectedAmount,
    memo: intent.paymentCode,
  })

  return {
    paymentCode: intent.paymentCode,
    paymentKind,
    expectedAmount,
    invoiceNumber: invoice.invoiceNumber,
    bankName,
    bankBin,
    accountNo,
    accountName,
    vietqrPayload,
    availability,
  }
}

export const handleSePayWebhook = async (payload = {}) => {
  if (payload.id === undefined || payload.id === null || String(payload.id).trim() === '') {
    throw httpError(StatusCodes.BAD_REQUEST, 'Thiếu mã giao dịch SePay (id).')
  }

  const providerTxId = String(payload.id).trim()
  const transferType = String(payload.transferType || 'in').trim().toLowerCase()
  if (transferType !== 'in') {
    return { status: 'IGNORED', reason: 'outgoing' }
  }

  const transferAmount = Math.round(Number(payload.transferAmount ?? 0))
  if (!Number.isFinite(transferAmount) || transferAmount <= 0) {
    throw httpError(StatusCodes.BAD_REQUEST, 'Số tiền giao dịch không hợp lệ.')
  }

  const existing = await PaymentTransaction.findOne({ providerTxId }).select('_id status').lean()
  if (existing) {
    return { status: existing.status, duplicate: true }
  }

  const txDate = parseSePayDate(payload.transactionDate)
  const vnMonthKey = getVnMonthKey(txDate)
  const extractedCode = extractPaymentCode(payload)
  const baseTx = {
    provider: 'SEPAY',
    providerTxId,
    vnMonthKey,
    transferType: 'in',
    transferAmount,
    gateway: String(payload.gateway || '').trim().slice(0, 80),
    accountNumber: String(payload.accountNumber || '').trim().slice(0, 60),
    subAccount: String(payload.subAccount || '').trim().slice(0, 60),
    referenceCode: String(payload.referenceCode || '').trim().slice(0, 120),
    content: String(payload.content || payload.description || '').trim().slice(0, 500),
    extractedCode,
    transactionDate: txDate,
    rawPayload: payload,
  }

  let savedTx = null
  let notifyInfo = null

  const insertFallbackTx = async (status, note, extra = {}) => {
    try {
      const created = await PaymentTransaction.create({
        ...baseTx,
        status,
        note,
        ...extra,
      })
      return created
    } catch (error) {
      if (error?.code === 11000) return null
      throw error
    }
  }

  if (!extractedCode) {
    savedTx = await insertFallbackTx(
      'UNMATCHED',
      'Không tìm thấy mã thanh toán ITVT trong nội dung chuyển khoản.'
    )
    if (!savedTx) return { status: 'DUPLICATE', duplicate: true }
    notifyInfo = { kind: 'ADMIN_REVIEW', status: 'UNMATCHED', tx: savedTx }
  } else {
    const candidateCodes = extractPaymentCodes(payload)
    let intent =
      candidateCodes.length > 0
        ? await PaymentIntent.findOne({ paymentCode: { $in: candidateCodes } }).lean()
        : null
    if (!intent) {
      savedTx = await insertFallbackTx(
        'UNMATCHED',
        `Không tìm thấy yêu cầu thanh toán tương ứng mã ${extractedCode}.`
      )
      if (!savedTx) return { status: 'DUPLICATE', duplicate: true }
      notifyInfo = { kind: 'ADMIN_REVIEW', status: 'UNMATCHED', tx: savedTx }
    } else if (transferAmount !== intent.expectedAmount) {
      savedTx = await insertFallbackTx(
        'MISMATCH',
        `Số tiền chuyển (${transferAmount.toLocaleString('vi-VN')}đ) lệch với số tiền cần thu (${intent.expectedAmount.toLocaleString('vi-VN')}đ).`,
        {
          intentId: intent._id,
          invoiceId: intent.invoiceId,
          customerId: intent.customerId,
        }
      )
      if (!savedTx) return { status: 'DUPLICATE', duplicate: true }
      notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: savedTx }
    } else {
      try {
        await mongoose.connection.transaction(async (session) => {
          const already = await PaymentTransaction.exists({ providerTxId }).session(session)
          if (already) {
            notifyInfo = { kind: 'DUPLICATE' }
            return
          }

          const invoice = await lockInvoice(intent.invoiceId, session)
          if (!invoice) {
            const [created] = await PaymentTransaction.create(
              [
                {
                  ...baseTx,
                  status: 'MISMATCH',
                  note: 'Không tìm thấy hóa đơn gắn với mã thanh toán.',
                  intentId: intent._id,
                  invoiceId: intent.invoiceId,
                  customerId: intent.customerId,
                },
              ],
              { session, ordered: true }
            )
            savedTx = created
            notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: created }
            return
          }

          if (invoice.paymentStatus === 'VOID') {
            const [created] = await PaymentTransaction.create(
              [
                {
                  ...baseTx,
                  status: 'MISMATCH',
                  note: `Hóa đơn ${invoice.invoiceNumber} đã bị hủy.`,
                  intentId: intent._id,
                  invoiceId: invoice._id,
                  invoiceNumber: invoice.invoiceNumber,
                  customerId: invoice.customerId,
                },
              ],
              { session, ordered: true }
            )
            savedTx = created
            notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: created, invoiceLeadId: invoice.leadId }
            return
          }

          const now = new Date()
          const freshIntent = await PaymentIntent.findById(intent._id).session(session)
          if (!freshIntent) {
            const [created] = await PaymentTransaction.create(
              [
                {
                  ...baseTx,
                  status: 'MISMATCH',
                  note: `Không tìm thấy yêu cầu thanh toán cho mã ${extractedCode}.`,
                  intentId: intent._id,
                  invoiceId: invoice._id,
                  invoiceNumber: invoice.invoiceNumber,
                  customerId: invoice.customerId,
                },
              ],
              { session, ordered: true }
            )
            savedTx = created
            notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: created, invoiceLeadId: invoice.leadId }
            return
          }

          if (String(invoice.customerId) !== String(freshIntent.customerId)) {
            const [created] = await PaymentTransaction.create(
              [
                {
                  ...baseTx,
                  status: 'MISMATCH',
                  note: `Mã thanh toán ${freshIntent.paymentCode} thuộc khách hàng cũ, không khớp chủ hóa đơn ${invoice.invoiceNumber} hiện tại.`,
                  intentId: freshIntent._id,
                  invoiceId: invoice._id,
                  invoiceNumber: invoice.invoiceNumber,
                  customerId: invoice.customerId,
                },
              ],
              { session, ordered: true }
            )
            savedTx = created
            notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: created, invoiceLeadId: invoice.leadId }
            return
          }

          const autoNote = `Xác nhận thanh toán tự động qua SePay (mã GD ${baseTx.referenceCode || providerTxId}, mã ${freshIntent.paymentCode}).`

          if (freshIntent.paymentKind === 'BALANCE') {
            if (freshIntent.status !== 'PENDING') {
              const txStatus = freshIntent.status === 'PAID' ? 'ALREADY_PAID' : 'MISMATCH'
              const [created] = await PaymentTransaction.create(
                [
                  {
                    ...baseTx,
                    status: txStatus,
                    note:
                      txStatus === 'ALREADY_PAID'
                        ? `Mã thanh toán chênh lệch ${freshIntent.paymentCode} đã được thanh toán trước đó.`
                        : `Mã thanh toán chênh lệch ${freshIntent.paymentCode} không còn hiệu lực (${freshIntent.status}).`,
                    intentId: freshIntent._id,
                    invoiceId: invoice._id,
                    invoiceNumber: invoice.invoiceNumber,
                    customerId: invoice.customerId,
                  },
                ],
                { session, ordered: true }
              )
              savedTx = created
              notifyInfo = { kind: 'ADMIN_REVIEW', status: txStatus, tx: created, invoiceLeadId: invoice.leadId }
              return
            }
            if (invoice.paymentStatus !== 'PAID') {
              const [created] = await PaymentTransaction.create(
                [
                  {
                    ...baseTx,
                    status: 'MISMATCH',
                    note: `Trạng thái hóa đơn ${invoice.invoiceNumber} không còn PAID.`,
                    intentId: intent._id,
                    invoiceId: invoice._id,
                    invoiceNumber: invoice.invoiceNumber,
                    customerId: invoice.customerId,
                  },
                ],
                { session, ordered: true }
              )
              savedTx = created
              notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: created, invoiceLeadId: invoice.leadId }
              return
            }

            const balance = (await loadInvoiceBalances([invoice], session)).get(String(invoice._id)) ?? 0
            if (balance !== transferAmount) {
              const [created] = await PaymentTransaction.create(
                [
                  {
                    ...baseTx,
                    status: 'MISMATCH',
                    note: `Số dư hiện tại (${balance.toLocaleString('vi-VN')}đ) khác số tiền khách chuyển (${transferAmount.toLocaleString('vi-VN')}đ).`,
                    intentId: intent._id,
                    invoiceId: invoice._id,
                    invoiceNumber: invoice.invoiceNumber,
                    customerId: invoice.customerId,
                  },
                ],
                { session, ordered: true }
              )
              savedTx = created
              notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: created, invoiceLeadId: invoice.leadId }
              return
            }

            const { effectiveAt, clamped } = resolveSafeEffectiveDate({
              txDate,
              invoice,
              now,
            })
            const balanceNote = clamped
              ? `${autoNote} (Ngày giao dịch lệch ngưỡng, đã ghi nhận theo thời điểm nhận webhook.)`
              : autoNote
            const [settlement] = await InvoiceSettlement.create(
              [
                {
                  invoiceId: invoice._id,
                  invoiceNumber: invoice.invoiceNumber,
                  customerId: invoice.customerId,
                  createdBy: null,
                  amount: balance,
                  note: balanceNote,
                  occurredAt: effectiveAt,
                },
              ],
              { session, ordered: true }
            )
            await reconcileLedgerOnSettlement({
              invoice,
              settlement,
              effectiveAt,
              session,
            })
            await recordAuditLog({
              actorId: null,
              session,
              action: 'INVOICE_SETTLEMENT',
              targetType: 'Invoice',
              targetId: invoice._id,
              targetName: invoice.invoiceNumber,
              summary: `Thu chênh lệch tự động hóa đơn ${invoice.invoiceNumber} qua SePay`,
              details: { amount: balance, providerTxId, paymentCode: extractedCode },
            })
          } else {
            if (invoice.paymentStatus === 'PAID') {
              const [created] = await PaymentTransaction.create(
                [
                  {
                    ...baseTx,
                    status: 'ALREADY_PAID',
                    note: `Hóa đơn ${invoice.invoiceNumber} đã được đánh dấu thanh toán trước đó.`,
                    intentId: intent._id,
                    invoiceId: invoice._id,
                    invoiceNumber: invoice.invoiceNumber,
                    customerId: invoice.customerId,
                  },
                ],
                { session, ordered: true }
              )
              savedTx = created
              notifyInfo = { kind: 'ADMIN_REVIEW', status: 'ALREADY_PAID', tx: created, invoiceLeadId: invoice.leadId }
              return
            }

            const currentInvoiceTotal = Math.round(Number(invoice.total ?? 0))
            if (freshIntent.status !== 'PENDING') {
              const [created] = await PaymentTransaction.create(
                [
                  {
                    ...baseTx,
                    status: 'MISMATCH',
                    note: `Mã thanh toán ${freshIntent.paymentCode} không còn hiệu lực (${freshIntent.status}).`,
                    intentId: freshIntent._id,
                    invoiceId: invoice._id,
                    invoiceNumber: invoice.invoiceNumber,
                    customerId: invoice.customerId,
                  },
                ],
                { session, ordered: true }
              )
              savedTx = created
              notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: created, invoiceLeadId: invoice.leadId }
              return
            }
            if (transferAmount !== currentInvoiceTotal) {
              const [created] = await PaymentTransaction.create(
                [
                  {
                    ...baseTx,
                    status: 'MISMATCH',
                    note: `Số tiền chuyển (${transferAmount.toLocaleString('vi-VN')}đ) lệch với tổng hóa đơn ${invoice.invoiceNumber} hiện tại (${currentInvoiceTotal.toLocaleString('vi-VN')}đ).`,
                    intentId: freshIntent._id,
                    invoiceId: invoice._id,
                    invoiceNumber: invoice.invoiceNumber,
                    customerId: invoice.customerId,
                  },
                ],
                { session, ordered: true }
              )
              savedTx = created
              notifyInfo = { kind: 'ADMIN_REVIEW', status: 'MISMATCH', tx: created, invoiceLeadId: invoice.leadId }
              return
            }

            const { effectiveAt, paidAt, clamped } = resolveSafeEffectiveDate({
              txDate,
              invoice,
              now,
            })
            const previousStatus = invoice.paymentStatus
            invoice.paymentStatus = 'PAID'
            invoice.paidAt = paidAt
            await invoice.save({ session })
            let pendingResult = null
            try {
              pendingResult = await applyPendingTicketAction({
                invoice,
                actor: SYSTEM_ACTOR,
                session,
                now,
                effectiveAt,
                sourceLabel: 'được thanh toán tự động qua SePay',
              })
            } catch (err) {
              if (err?.pendingActionConflict) {
                err.invoiceNumber = invoice.invoiceNumber
                err.invoiceLeadId = invoice.leadId
              }
              throw err
            }
            if (invoice.sourceType === 'SALE') {
              await activateDraftProject(invoice, SYSTEM_ACTOR, session, effectiveAt)
            }
            await recordAuditLog({
              actorId: null,
              session,
              action: 'INVOICE_PAYMENT_STATUS_UPDATE',
              targetType: 'Invoice',
              targetId: invoice._id,
              targetName: invoice.invoiceNumber,
              summary: `Tự động xác nhận thanh toán hóa đơn ${invoice.invoiceNumber} qua SePay`,
              details: {
                before: previousStatus,
                after: 'PAID',
                providerTxId,
                paymentCode: freshIntent.paymentCode,
                amount: transferAmount,
                ...(clamped ? { txDateClampedToNow: true, rawTransactionDate: txDate } : {}),
                ...(pendingResult ? { autoExecutedType: pendingResult.type } : {}),
              },
            })

            await PaymentIntent.updateOne(
              { _id: freshIntent._id, status: 'PENDING' },
              { $set: { status: 'PAID', paidAt: now, providerTxId } },
              { session }
            )

            await closePendingPaymentTickets({
              invoiceId: invoice._id,
              reasonText: autoNote,
              now,
              session,
            })

            const txNoteBase = pendingResult?.summaryText || autoNote
            const [created] = await PaymentTransaction.create(
              [
                {
                  ...baseTx,
                  status: 'MATCHED',
                  note: clamped
                    ? `${txNoteBase} (Ngày giao dịch ngân hàng nằm ngoài biên hợp lệ, hệ thống dùng thời điểm hiện tại để tính kỳ.)`
                    : txNoteBase,
                  intentId: freshIntent._id,
                  invoiceId: invoice._id,
                  invoiceNumber: invoice.invoiceNumber,
                  customerId: invoice.customerId,
                },
              ],
              { session, ordered: true }
            )
            savedTx = created
            notifyInfo = {
              kind: 'MATCHED',
              invoiceId: String(invoice._id),
              invoiceNumber: invoice.invoiceNumber,
              customerId: String(invoice.customerId),
              invoiceLeadId: invoice.leadId,
              paymentKind: freshIntent.paymentKind,
              amount: transferAmount,
              pendingResult,
            }
            return
          }

          await PaymentIntent.updateOne(
            { _id: freshIntent._id, status: 'PENDING' },
            { $set: { status: 'PAID', paidAt: now, providerTxId } },
            { session }
          )

          await closePendingPaymentTickets({
            invoiceId: invoice._id,
            reasonText: autoNote,
            now,
            session,
          })

          const [created] = await PaymentTransaction.create(
            [
              {
                ...baseTx,
                status: 'MATCHED',
                note: autoNote,
                intentId: intent._id,
                invoiceId: invoice._id,
                invoiceNumber: invoice.invoiceNumber,
                customerId: invoice.customerId,
              },
            ],
            { session, ordered: true }
          )
          savedTx = created
          notifyInfo = {
            kind: 'MATCHED',
            invoiceId: String(invoice._id),
            invoiceNumber: invoice.invoiceNumber,
            customerId: String(invoice.customerId),
            invoiceLeadId: invoice.leadId,
            paymentKind: intent.paymentKind,
            amount: transferAmount,
            pendingResult: null,
          }
        })
      } catch (error) {
        if (error?.code === 11000) {
          const isDuplicateTx =
            Boolean(error?.keyPattern?.providerTxId) ||
            Boolean(await PaymentTransaction.exists({ providerTxId }))
          if (isDuplicateTx) return { status: 'DUPLICATE', duplicate: true }
          throw error
        }
        if (error?.pendingActionConflict) {
          savedTx = await insertFallbackTx(
            'MISMATCH',
            `Đã nhận ${transferAmount.toLocaleString('vi-VN')}đ cho mã ${extractedCode}, nhưng không thể tự động thực thi: ${error.message}`,
            {
              intentId: intent._id,
              invoiceId: intent.invoiceId,
              invoiceNumber: error.invoiceNumber || '',
              customerId: intent.customerId,
            }
          )
          if (!savedTx) return { status: 'DUPLICATE', duplicate: true }
          notifyInfo = {
            kind: 'ADMIN_REVIEW',
            status: 'MISMATCH',
            tx: savedTx,
            invoiceLeadId: error.invoiceLeadId ?? null,
          }
        } else {
          throw error
        }
      }
    }
  }

  if (notifyInfo?.kind === 'DUPLICATE') {
    return { status: 'DUPLICATE', duplicate: true }
  }

  try {
    if (notifyInfo?.kind === 'MATCHED') {
      emitToRoom(principalRoom('customer', notifyInfo.customerId), 'invoice:paid', {
        invoiceId: notifyInfo.invoiceId,
        invoiceNumber: notifyInfo.invoiceNumber,
        paymentKind: notifyInfo.paymentKind,
        amount: notifyInfo.amount,
        paidAt: txDate.toISOString(),
      })

      await notifyCustomer(notifyInfo.customerId, {
        type: 'INVOICE_PAID',
        title: `Đã xác nhận thanh toán ${notifyInfo.invoiceNumber}`,
        body:
          notifyInfo.pendingResult?.summaryText ||
          `Hệ thống đã nhận ${notifyInfo.amount.toLocaleString('vi-VN')}đ tự động.`,
        link: `/invoices?q=${encodeURIComponent(notifyInfo.invoiceNumber)}`,
      })

      const staffRecipients = await findFinanceAlertRecipients(notifyInfo.invoiceLeadId)
      await notifyUsers(staffRecipients, {
        type: 'INVOICE_PAID',
        title: `SePay tự xác nhận ${notifyInfo.invoiceNumber}`,
        body:
          notifyInfo.pendingResult?.summaryText ||
          `Đã nhận ${notifyInfo.amount.toLocaleString('vi-VN')}đ (${extractedCode}).`,
        link: `/invoices?q=${encodeURIComponent(notifyInfo.invoiceNumber)}`,
      })

      if (notifyInfo.pendingResult?.completedTicketInfo) {
        const info = notifyInfo.pendingResult.completedTicketInfo
        if (info.createdByType === 'user' && info.createdByUserId) {
          await notifyUsers([info.createdByUserId], {
            type: 'TICKET_STATUS',
            title: `Ticket ${info.ticketNumber} đã hoàn thành tự động`,
            body: info.summaryText,
            link: `/tickets/${info.ticketId}`,
          })
        }
      }
    } else if (notifyInfo?.kind === 'ADMIN_REVIEW') {
      const staffRecipients = await findFinanceAlertRecipients(notifyInfo.invoiceLeadId)
      await notifyUsers(staffRecipients, {
        type: 'PAYMENT_REVIEW',
        title: `Giao dịch SePay cần đối soát (${notifyInfo.status})`,
        body: `${transferAmount.toLocaleString('vi-VN')}đ · ${baseTx.content || 'Không có nội dung'}`,
        link: '/invoices?tab=transactions',
      })
    }

    // Cảnh báo khi tháng hiện tại chạm/vượt ngưỡng an toàn SEPAY_MONTHLY_LIMIT (chỉ gửi 1 lần/tháng)
    const { monthlyLimit } = getSePayConfig()
    const currentMonthKey = getVnMonthKey(new Date())
    if (vnMonthKey === currentMonthKey) {
      const used = await getMonthlyIncomingCount(vnMonthKey)
      if (used >= monthlyLimit) {
        const alreadyAlerted = await Notification.exists({
          type: 'PAYMENT_LIMIT',
          title: { $regex: `tháng ${vnMonthKey}$` },
        })
        if (!alreadyAlerted) {
          const admins = await findFinanceAlertRecipients(null)
          await notifyUsers(admins, {
            type: 'PAYMENT_LIMIT',
            title: `Đã đạt ngưỡng ${used}/${monthlyLimit} giao dịch SePay tháng ${vnMonthKey}`,
            body: 'Hệ thống đã tự động tắt QR động và chuyển khách hàng sang chế độ QR tĩnh.',
            link: '/invoices?tab=transactions',
          })
        }
      }
    }
  } catch (error) {
    logger.error('[Payment] Lỗi gửi thông báo sau webhook SePay:', error?.message || error)
  }

  return { status: savedTx?.status || 'PROCESSED', duplicate: false }
}
