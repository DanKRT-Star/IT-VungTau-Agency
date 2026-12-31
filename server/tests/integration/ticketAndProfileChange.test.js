import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import AuditLog from '../../models/AuditLog.js'
import Customer from '../../models/Customer.js'
import Invoice from '../../models/Invoice.js'
import Ticket from '../../modules/ticket/Ticket.js'
import TicketMessage from '../../modules/ticket/TicketMessage.js'
import {
  useTestDB,
  api,
  loginAs,
  createUser,
  createCustomer,
  expectStatus,
} from '../setup/apiHelpers.js'

const PORTAL_PASSWORD = 'PortalPassword123!'

const portalLoginAs = async (admin, customer, username) => {
  expectStatus(
    await admin.post(`/api/v1/customers/${customer._id}/portal-account`, {
      username,
      password: PORTAL_PASSWORD,
    }),
    201
  )
  await Customer.updateOne({ _id: customer._id }, { $set: { mustChangePassword: false } })
  const res = await api().post('/api/v1/portal/auth/signin').send({
    username,
    password: PORTAL_PASSWORD,
  })
  const body = expectStatus(res, 200)
  return {
    token: body.accessToken,
    customer: body.customer,
    get: (url) => api().get(url).set('Authorization', `Bearer ${body.accessToken}`),
    post: (url, data) => api().post(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
    patch: (url, data) =>
      api().patch(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
  }
}

describe('Ticket Module & Profile Change API', () => {
  useTestDB()

  let admin, admin2, pm, sales, dev, customerA, customerB, portalA, portalB

  beforeEach(async () => {
    admin = await loginAs('admin')
    admin2 = await loginAs('admin')
    pm = await loginAs('pm')
    sales = await loginAs('sales')
    dev = await loginAs('dev')

    customerA = await createCustomer({
      fullName: 'Công ty An Khang',
      phone: '0901111222',
      email: 'ankhang@example.com',
      address: '10 Lê Lợi, Vũng Tàu',
      cccd: '079099001122',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Khách Bình Minh',
      phone: '0903333444',
      email: 'binhminh@example.com',
      cccd: '079099009999',
      supportStaffIds: [pm.user._id, sales.user._id],
    })

    portalA = await portalLoginAs(admin, customerA, 'ankhang')
    portalB = await portalLoginAs(admin, customerB, 'binhminh')
  })

  it('rejects forbidden fields in PROFILE_CHANGE and isolates tickets between customers', async () => {
    // Khách không thể tự đổi người phụ trách hoặc username/portalEnabled
    for (const badField of [
      { supportStaffIds: [String(admin.user._id)] },
      { username: 'hacked' },
      { portalEnabled: false },
    ]) {
      expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'PROFILE_CHANGE',
          title: 'Đổi thông tin',
          changes: badField,
        }),
        400
      )
    }

    // Khách không thể đổi trùng CCCD của khách khác
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROFILE_CHANGE',
        title: 'Đổi CCCD',
        changes: { cccd: customerB.cccd },
      }),
      409
    )

    // Tạo ticket hợp lệ cho customerA
    const created = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'OTHER',
        title: 'Hỏi về hợp đồng',
        description: 'Cho mình xin bản PDF hợp đồng.',
      }),
      201
    )
    assert.equal(created.data.status, 'OPEN')
    assert.equal(created.data.createdBy.type, 'customer')

    // customerB không xem, sửa, trả lời hay hủy được ticket của customerA
    expectStatus(await portalB.get('/api/v1/portal/tickets'), 200)
    assert.equal(expectStatus(await portalB.get('/api/v1/portal/tickets'), 200).data.length, 0)
    expectStatus(await portalB.get(`/api/v1/portal/tickets/${created.data._id}`), 404)
    expectStatus(
      await portalB.post(`/api/v1/portal/tickets/${created.data._id}/messages`, { body: 'Hi' }),
      404
    )
    expectStatus(
      await portalB.post(`/api/v1/portal/tickets/${created.data._id}/cancel`, { reason: 'Test' }),
      404
    )

    // dev không có quyền xem ticket
    expectStatus(await dev.get('/api/v1/tickets'), 403)
  })

  it('requires admin to approve PROFILE_CHANGE, updates customer, syncs uncollected invoices, and prevents reuse', async () => {
    // Tạo dự án -> có 1 hóa đơn DRAFT và tạo thêm 1 hóa đơn UNPAID + 1 hóa đơn PAID để kiểm tra đồng bộ
    const projectRes = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Website An Khang',
        leadId: String(pm.user._id),
        websiteDevFee: 5000000,
      }),
      201
    )
    const draftInvoice = await Invoice.findOne({ projectId: projectRes.data._id })
    assert.ok(draftInvoice)

    const paidInvoice = await Invoice.create({
      invoiceNumber: 'HD-PAID-TEST-01',
      projectId: projectRes.data._id,
      leadId: pm.user._id,
      customerId: customerA._id,
      sourceType: 'RENEWAL',
      customerName: customerA.fullName,
      customerPhone: customerA.phone,
      customerEmail: customerA.email,
      customerAddress: customerA.address,
      projectName: 'Website An Khang',
      items: [],
      subtotal: 1000000,
      total: 1000000,
      paymentStatus: 'PAID',
      paidAt: new Date(),
    })

    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROFILE_CHANGE',
        title: 'Cập nhật địa chỉ và chuyển sang doanh nghiệp',
        description: 'Công ty mới có MST mới',
        changes: {
          customerType: 'business',
          fullName: 'Công ty TNHH An Khang Vũng Tàu',
          phone: '0909888777',
          email: 'billing@ankhang.vn',
          address: '99 Trương Công Định, Vũng Tàu',
          taxCode: '3500123456',
          representativeName: 'Nguyễn An Khang',
          representativePhone: '0909888777',
        },
      }),
      201
    )
    const ticketId = ticketRes.data._id

    // PM và Sales KHÔNG thể duyệt hoặc từ chối ticket PROFILE_CHANGE
    expectStatus(
      await pm.patch(`/api/v1/tickets/${ticketId}/status`, { status: 'APPROVED' }),
      403
    )
    expectStatus(
      await sales.patch(`/api/v1/tickets/${ticketId}/status`, { status: 'APPROVED' }),
      403
    )
    expectStatus(
      await pm.patch(`/api/v1/tickets/${ticketId}/status`, {
        status: 'REJECTED',
        reason: 'Không hợp lệ',
      }),
      403
    )

    // Sales vẫn được chuyển sang IN_REVIEW rồi Admin duyệt
    expectStatus(
      await sales.patch(`/api/v1/tickets/${ticketId}/status`, { status: 'IN_REVIEW' }),
      200
    )

    const approved = expectStatus(
      await admin.patch(`/api/v1/tickets/${ticketId}/status`, {
        status: 'APPROVED',
        reviewNote: 'Đã kiểm tra giấy phép kinh doanh',
      }),
      200
    )
    assert.equal(approved.data.status, 'DONE')
    assert.ok(approved.data.usedAt)
    assert.equal(approved.data.reviewedBy._id, String(admin.user._id))

    // Customer đã được cập nhật, supportStaffIds giữ nguyên
    const updatedCustomer = await Customer.findById(customerA._id)
    assert.equal(updatedCustomer.customerType, 'business')
    assert.equal(updatedCustomer.fullName, 'Công ty TNHH An Khang Vũng Tàu')
    assert.equal(updatedCustomer.taxCode, '3500123456')
    assert.equal(updatedCustomer.cccd, undefined)
    assert.equal(updatedCustomer.supportStaffIds.length, 2)

    // Hóa đơn nháp được đồng bộ, hóa đơn PAID giữ nguyên snapshot cũ
    const freshDraft = await Invoice.findById(draftInvoice._id)
    assert.equal(freshDraft.customerName, 'Công ty TNHH An Khang Vũng Tàu')
    assert.equal(freshDraft.customerPhone, '0909888777')
    assert.equal(freshDraft.customerEmail, 'billing@ankhang.vn')
    assert.equal(freshDraft.customerAddress, '99 Trương Công Định, Vũng Tàu')

    const freshPaid = await Invoice.findById(paidInvoice._id)
    assert.equal(freshPaid.customerName, 'Công ty An Khang')
    assert.equal(freshPaid.customerAddress, '10 Lê Lợi, Vũng Tàu')

    // Ticket đã dùng 1 lần -> không thể duyệt lại
    expectStatus(
      await admin.patch(`/api/v1/tickets/${ticketId}/status`, { status: 'APPROVED' }),
      400
    )

    // AuditLog che taxCode
    const customerAudit = await AuditLog.findOne({
      action: 'CUSTOMER_UPDATE',
      targetId: customerA._id,
    }).lean()
    assert.ok(customerAudit)
    const taxChange = customerAudit.details.changes.find((c) => c.field === 'taxCode')
    assert.equal(taxChange.after, '******3456')
  })

  it('allows Sales/PM to create tickets on behalf of assigned customers and enforces Maker-Checker', async () => {
    const otherSales = await createUser('sales')
    const unassignedCustomer = await createCustomer({
      supportStaffIds: [pm.user._id, otherSales._id],
    })

    // Sales không tạo được ticket cho khách không phụ trách
    expectStatus(
      await sales.post('/api/v1/tickets', {
        type: 'OTHER',
        customerId: String(unassignedCustomer._id),
        title: 'Tạo nhầm',
      }),
      404
    )

    // Sales tạo ticket thay khách gọi Zalo
    const createdBySales = expectStatus(
      await sales.post('/api/v1/tickets', {
        type: 'OTHER',
        customerId: String(customerA._id),
        title: 'Khách nhắn Zalo nhờ hỗ trợ cấu hình DNS',
        description: 'Khách gọi điện lúc 14h nhờ trỏ bản ghi A.',
      }),
      201
    )
    assert.equal(createdBySales.data.createdByType, 'user')
    assert.equal(createdBySales.data.createdByUser._id, String(sales.user._id))

    // Chính sales tạo ticket KHÔNG được tự duyệt
    expectStatus(
      await sales.patch(`/api/v1/tickets/${createdBySales.data._id}/status`, {
        status: 'APPROVED',
      }),
      403
    )

    // Admin tạo ticket PROFILE_CHANGE hộ khách -> chính admin đó không tự duyệt được, admin2 duyệt được
    const createdByAdmin = expectStatus(
      await admin.post('/api/v1/tickets', {
        type: 'PROFILE_CHANGE',
        customerId: String(customerA._id),
        title: 'Khách báo đổi SĐT qua điện thoại',
        changes: { phone: '0912345678' },
      }),
      201
    )
    expectStatus(
      await admin.patch(`/api/v1/tickets/${createdByAdmin.data._id}/status`, {
        status: 'APPROVED',
      }),
      403
    )
    const approvedByOtherAdmin = expectStatus(
      await admin2.patch(`/api/v1/tickets/${createdByAdmin.data._id}/status`, {
        status: 'APPROVED',
      }),
      200
    )
    assert.equal(approvedByOtherAdmin.data.status, 'DONE')
    assert.equal((await Customer.findById(customerA._id)).phone, '0912345678')
  })

  it('hides internal notes from customer and supports NEEDS_INFO -> resubmit, REJECTED, and CANCELLED flows', async () => {
    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROFILE_CHANGE',
        title: 'Đổi email nhận hóa đơn',
        changes: { email: 'new@ankhang.vn' },
      }),
      201
    )
    const ticketId = ticketRes.data._id

    // Nhân viên ghi chú nội bộ và trả lời công khai
    expectStatus(
      await sales.post(`/api/v1/tickets/${ticketId}/messages`, {
        body: 'Ghi chú nội bộ: cần gọi xác minh SĐT cũ trước.',
        isInternalNote: true,
      }),
      201
    )
    expectStatus(
      await sales.post(`/api/v1/tickets/${ticketId}/messages`, {
        body: 'Chào bạn, bên mình đã tiếp nhận yêu cầu.',
        isInternalNote: false,
      }),
      201
    )

    // Khách không được phép tạo ghi chú nội bộ
    expectStatus(
      await portalA.post(`/api/v1/portal/tickets/${ticketId}/messages`, {
        body: 'Thử tạo ghi chú nội bộ',
        isInternalNote: true,
      }),
      403
    )

    // Khách xem chi tiết chỉ thấy tin công khai, tuyệt đối không thấy ghi chú nội bộ
    const portalDetail = expectStatus(await portalA.get(`/api/v1/portal/tickets/${ticketId}`), 200)
    assert.equal(portalDetail.data.messages.length, 1)
    assert.equal(portalDetail.data.messages[0].body, 'Chào bạn, bên mình đã tiếp nhận yêu cầu.')
    assert.equal(
      portalDetail.data.messages.some((m) => m.body.includes('Ghi chú nội bộ')),
      false
    )

    // Staff xem thấy đủ cả ghi chú nội bộ
    const staffDetail = expectStatus(await sales.get(`/api/v1/tickets/${ticketId}`), 200)
    assert.equal(staffDetail.data.messages.length, 2)
    assert.equal(staffDetail.data.messages[0].isInternalNote, true)

    // Chuyển NEEDS_INFO (bắt buộc có lý do) -> khách cập nhật lại -> tự quay về IN_REVIEW
    expectStatus(
      await sales.patch(`/api/v1/tickets/${ticketId}/status`, { status: 'NEEDS_INFO' }),
      400
    )
    const needsInfo = expectStatus(
      await sales.patch(`/api/v1/tickets/${ticketId}/status`, {
        status: 'NEEDS_INFO',
        reason: 'Vui lòng gửi thêm số điện thoại mới nếu cần đổi.',
      }),
      200
    )
    assert.equal(needsInfo.data.status, 'NEEDS_INFO')

    const resubmitted = expectStatus(
      await portalA.patch(`/api/v1/portal/tickets/${ticketId}`, {
        changes: { email: 'finance@ankhang.vn', phone: '0988777666' },
      }),
      200
    )
    assert.equal(resubmitted.data.status, 'IN_REVIEW')

    // Khách rút yêu cầu -> CANCELLED (trạng thái cuối, không chuyển tiếp được nữa)
    const cancelled = expectStatus(
      await portalA.post(`/api/v1/portal/tickets/${ticketId}/cancel`, {
        reason: 'Không cần đổi nữa',
      }),
      200
    )
    assert.equal(cancelled.data.status, 'CANCELLED')
    expectStatus(
      await admin.patch(`/api/v1/tickets/${ticketId}/status`, { status: 'APPROVED' }),
      400
    )

    // Luồng REJECTED
    const otherTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'OTHER',
        title: 'Yêu cầu ngoài phạm vi',
      }),
      201
    )
    expectStatus(
      await sales.patch(`/api/v1/tickets/${otherTicket.data._id}/status`, { status: 'REJECTED' }),
      400
    )
    const rejected = expectStatus(
      await sales.patch(`/api/v1/tickets/${otherTicket.data._id}/status`, {
        status: 'REJECTED',
        reason: 'Không thuộc gói hỗ trợ hiện tại.',
      }),
      200
    )
    assert.equal(rejected.data.status, 'REJECTED')

    // Luồng OTHER: OPEN -> NEEDS_INFO -> khách trả lời -> IN_REVIEW -> APPROVED -> DONE
    const thirdTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'OTHER',
        title: 'Hỗ trợ xuất hóa đơn VAT',
      }),
      201
    )
    expectStatus(
      await sales.patch(`/api/v1/tickets/${thirdTicket.data._id}/status`, {
        status: 'NEEDS_INFO',
        reason: 'Gửi giúp mã số thuế',
      }),
      200
    )
    expectStatus(
      await portalA.post(`/api/v1/portal/tickets/${thirdTicket.data._id}/messages`, {
        body: 'MST của bên mình là 3500123456 ạ',
      }),
      201
    )
    const afterReply = expectStatus(
      await portalA.get(`/api/v1/portal/tickets/${thirdTicket.data._id}`),
      200
    )
    assert.equal(afterReply.data.status, 'IN_REVIEW')

    expectStatus(
      await pm.patch(`/api/v1/tickets/${thirdTicket.data._id}/status`, {
        status: 'APPROVED',
        reviewNote: 'Đồng ý hỗ trợ',
      }),
      200
    )
    const doneTicket = expectStatus(
      await pm.patch(`/api/v1/tickets/${thirdTicket.data._id}/status`, {
        status: 'DONE',
        reviewNote: 'Đã gửi hóa đơn',
      }),
      200
    )
    assert.equal(doneTicket.data.status, 'DONE')

    assert.equal(await Ticket.countDocuments({ customerId: customerA._id }), 3)
    assert.ok((await TicketMessage.countDocuments({ ticketId })) >= 3)
  })

  it('handles concurrent staff approve and customer cancelPortalTicket cleanly with no 500 and consistent DB state', async () => {
    // 1. Real concurrent race across multiple PROFILE_CHANGE tickets
    let currentEmail = customerA.email
    for (let i = 0; i < 3; i += 1) {
      const targetEmail = `race-${i}@ankhang.vn`
      const ticketRes = expectStatus(
        await portalA.post('/api/v1/portal/tickets', {
          type: 'PROFILE_CHANGE',
          title: `Đổi email đồng thời #${i}`,
          changes: { email: targetEmail },
        }),
        201
      )
      const ticketId = ticketRes.data._id

      const [approveRes, cancelRes] = await Promise.all([
        admin.patch(`/api/v1/tickets/${ticketId}/status`, { status: 'APPROVED' }),
        portalA.post(`/api/v1/portal/tickets/${ticketId}/cancel`, { reason: 'Rút lại' }),
      ])

      assert.notEqual(approveRes.status, 500)
      assert.notEqual(cancelRes.status, 500)

      const succeeded = [approveRes, cancelRes].filter((r) => r.status === 200)
      assert.equal(succeeded.length, 1, `Expected exactly one winner for iteration ${i}`)

      const freshTicket = await Ticket.findById(ticketId).lean()
      const freshCustomer = await Customer.findById(customerA._id).lean()
      const systemMessages = await TicketMessage.find({ ticketId, authorType: 'system' }).lean()

      if (approveRes.status === 200) {
        assert.equal(cancelRes.status === 409 || cancelRes.status === 400, true)
        assert.equal(freshTicket.status, 'DONE')
        assert.ok(freshTicket.usedAt)
        assert.equal(freshCustomer.email, targetEmail)
        assert.equal(
          systemMessages.some((m) => m.body.includes('Khách hàng đã rút yêu cầu')),
          false
        )
        currentEmail = targetEmail
      } else {
        assert.equal(approveRes.status === 409 || approveRes.status === 400, true)
        assert.equal(freshTicket.status, 'CANCELLED')
        assert.equal(freshTicket.usedAt, null)
        assert.equal(freshCustomer.email, currentEmail)
        assert.equal(
          systemMessages.some((m) => m.body.includes('Khách hàng đã rút yêu cầu')),
          true
        )
      }
    }

    // 2. Deterministic stale-read race: ticket is approved right after cancelPortalTicket loads it
    const staleEmail = 'stale-race@ankhang.vn'
    const staleTicketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROFILE_CHANGE',
        title: 'Kiểm tra 409 khi duyệt xen giữa',
        changes: { email: staleEmail },
      }),
      201
    )
    const staleTicketId = staleTicketRes.data._id

    const originalFindOne = Ticket.findOne.bind(Ticket)
    let raced = false
    Ticket.findOne = (filter, ...rest) => {
      const query = originalFindOne(filter, ...rest)
      if (!raced && filter?.customerId && String(filter?._id) === staleTicketId) {
        raced = true
        const origThen = query.then.bind(query)
        query.then = (onFulfilled, onRejected) =>
          origThen(async (doc) => {
            expectStatus(
              await admin.patch(`/api/v1/tickets/${staleTicketId}/status`, { status: 'APPROVED' }),
              200
            )
            return doc
          }).then(onFulfilled, onRejected)
      }
      return query
    }

    let conflictRes
    try {
      conflictRes = await portalA.post(`/api/v1/portal/tickets/${staleTicketId}/cancel`, {
        reason: 'Rút trễ',
      })
    } finally {
      Ticket.findOne = originalFindOne
    }

    assert.equal(raced, true)
    const conflictBody = expectStatus(conflictRes, 409)
    assert.equal(conflictBody.message, 'Yêu cầu vừa được xử lý, vui lòng tải lại trang.')

    const finalTicket = await Ticket.findById(staleTicketId).lean()
    const finalCustomer = await Customer.findById(customerA._id).lean()
    assert.equal(finalTicket.status, 'DONE')
    assert.ok(finalTicket.usedAt)
    assert.equal(finalCustomer.email, staleEmail)
    assert.equal(
      await TicketMessage.countDocuments({
        ticketId: staleTicketId,
        body: /Khách hàng đã rút yêu cầu/,
      }),
      0
    )
  })
})
