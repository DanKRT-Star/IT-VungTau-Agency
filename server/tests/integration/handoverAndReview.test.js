import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Board from '../../models/Board.js'
import Card from '../../models/Card.js'
import Customer from '../../models/Customer.js'
import Notification from '../../modules/notification/Notification.js'
import Project from '../../models/Project.js'
import Ticket from '../../modules/ticket/Ticket.js'
import Workspace from '../../models/Workspace.js'
import { useTestDB, api, loginAs, createCustomer, expectStatus } from '../setup/apiHelpers.js'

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
    customer: body.customer,
    get: (url) => api().get(url).set('Authorization', `Bearer ${body.accessToken}`),
    post: (url, data) => api().post(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
  }
}

describe('Project Handover, Acceptance, Reviews & CSAT KPI', () => {
  useTestDB()

  let admin, pm, sales, customerA, customerB, portalA, portalB, project

  beforeEach(async () => {
    admin = await loginAs('admin')
    pm = await loginAs('pm')
    sales = await loginAs('sales')
    customerA = await createCustomer({
      fullName: 'Khách Nghiệm Thu',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Khách Khác',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    portalA = await portalLoginAs(admin, customerA, 'nghiemthu')
    portalB = await portalLoginAs(admin, customerB, 'khachkhac')

    project = await Project.create({
      customerId: customerA._id,
      leadId: pm.user._id,
      projectName: 'Website Nghiệm Thu',
      websiteDevFee: 10000000,
      status: 'ACTIVE',
    })
  })

  it('validates handover URLs, exposes only aggregated progress, supports revision -> accept -> review -> CSAT KPI', async () => {
    // Tạo workspace liên kết + 2 thẻ (1 done, 1 todo) với tiêu đề nội bộ nhạy cảm
    const ws = await Workspace.create({ name: 'WS Bí mật', projectId: project._id, createdBy: pm.user._id })
    const board = await Board.create({
      workspaceId: ws._id,
      name: 'Board',
      columns: [
        { name: 'Todo', isDone: false, order: 0 },
        { name: 'Done', isDone: true, order: 1 },
      ],
    })
    const doneColId = board.columns.find((c) => c.isDone)._id
    const todoColId = board.columns.find((c) => !c.isDone)._id
    await Card.create([
      {
        workspaceId: ws._id,
        boardId: board._id,
        columnId: todoColId,
        title: 'NỘI BỘ: sửa lỗi giá vốn bí mật',
        order: 0,
        createdBy: pm.user._id,
      },
      {
        workspaceId: ws._id,
        boardId: board._id,
        columnId: doneColId,
        title: 'NỘI BỘ: hoàn thành layout',
        order: 1,
        completedAt: new Date(),
        createdBy: pm.user._id,
      },
    ])

    // Chặn URL không an toàn
    expectStatus(
      await pm.patch(`/api/v1/projects/${project._id}/handover`, {
        liveUrl: 'javascript:alert(1)',
        readyForAcceptance: true,
      }),
      400
    )

    // PM gửi bàn giao hợp lệ
    expectStatus(
      await pm.patch(`/api/v1/projects/${project._id}/handover`, {
        summary: 'Đã hoàn thành trang chủ và trang sản phẩm.',
        liveUrl: 'https://demo.itvungtau.vn',
        docsUrl: 'https://docs.itvungtau.vn',
        publicProgressEnabled: true,
        readyForAcceptance: true,
      }),
      200
    )

    // Khách thấy thông báo bàn giao
    assert.equal(
      await Notification.countDocuments({
        recipientType: 'customer',
        recipientId: customerA._id,
        type: 'PROJECT_HANDOVER',
      }),
      1
    )

    // Khách xem tiến độ % công khai nhưng KHÔNG thấy tiêu đề thẻ nội bộ
    const servicesRes = expectStatus(await portalA.get('/api/v1/portal/services'), 200).data
    const portalProj = servicesRes.projects.find((p) => p._id === String(project._id))
    assert.ok(portalProj)
    assert.equal(portalProj.handover.acceptanceStatus, 'AWAITING_ACCEPTANCE')
    assert.equal(portalProj.handover.liveUrl, 'https://demo.itvungtau.vn/')
    assert.deepEqual(portalProj.publicProgress, { totalCards: 2, doneCards: 1, progressPct: 50 })
    assert.equal(JSON.stringify(portalProj).includes('giá vốn bí mật'), false)

    // Chưa nghiệm thu / chưa hoàn thành -> không đánh giá được
    expectStatus(
      await portalA.post('/api/v1/portal/reviews', {
        targetType: 'PROJECT',
        targetId: String(project._id),
        resultRating: 5,
      }),
      400
    )

    // Khách yêu cầu chỉnh sửa -> tự tạo ticket OTHER liên kết dự án
    const revRes = expectStatus(
      await portalA.post(`/api/v1/portal/projects/${project._id}/request-revision`, {
        note: 'Nhờ đổi màu banner trang chủ sang xanh lá.',
      }),
      201
    ).data
    assert.ok(revRes.ticketId)
    const revTicket = await Ticket.findById(revRes.ticketId).lean()
    assert.equal(revTicket.type, 'OTHER')
    assert.equal(String(revTicket.projectId), String(project._id))

    // PM gửi bàn giao lại -> khách xác nhận nghiệm thu
    expectStatus(
      await pm.patch(`/api/v1/projects/${project._id}/handover`, {
        summary: 'Đã đổi màu banner theo yêu cầu.',
        readyForAcceptance: true,
      }),
      200
    )
    expectStatus(await portalB.post(`/api/v1/portal/projects/${project._id}/accept`, {}), 404)
    const accepted = expectStatus(
      await portalA.post(`/api/v1/portal/projects/${project._id}/accept`, {}),
      200
    ).data
    assert.equal(accepted.handover.acceptanceStatus, 'ACCEPTED')

    // Khách gửi đánh giá thấp (2 sao) -> cờ flaggedLow + thông báo admin + chặn trùng 409
    const review = expectStatus(
      await portalA.post('/api/v1/portal/reviews', {
        targetType: 'PROJECT',
        targetId: String(project._id),
        resultRating: 2,
        staffRating: 2,
        supportStaffRating: 5,
        tags: ['Chậm tiến độ', 'TAG_RAC_BO_QUA'],
        comment: 'Cần giao nhanh hơn lần sau.',
        allowPublicQuote: false,
      }),
      201
    ).data
    assert.equal(review.resultRating, 2)
    assert.deepEqual(review.tags, ['Chậm tiến độ'])
    assert.equal(
      await Notification.countDocuments({
        recipientType: 'user',
        recipientId: admin.user._id,
        type: 'REVIEW_LOW_RATING',
      }),
      1
    )
    expectStatus(
      await portalA.post('/api/v1/portal/reviews', {
        targetType: 'PROJECT',
        targetId: String(project._id),
        resultRating: 5,
      }),
      409
    )

    // Đánh giá ticket DONE
    await Ticket.updateOne(
      { _id: revTicket._id },
      { $set: { status: 'DONE', completedBy: sales.user._id, completedAt: new Date() } }
    )
    expectStatus(
      await portalA.post('/api/v1/portal/reviews', {
        targetType: 'TICKET',
        targetId: String(revTicket._id),
        resultRating: 5,
        staffRating: 5,
        tags: ['Nhanh gọn', 'Nhiệt tình'],
      }),
      201
    )

    // Phân quyền xem đánh giá: admin thấy cả 2, PM chỉ thấy 1 (dự án của mình)
    const adminReviews = expectStatus(await admin.get('/api/v1/reviews'), 200)
    assert.equal(adminReviews.data.length, 2)
    assert.equal(adminReviews.pagination.summary.lowCount, 1)

    const pmReviews = expectStatus(await pm.get('/api/v1/reviews'), 200)
    assert.equal(pmReviews.data.length, 1)
    assert.equal(pmReviews.data[0].targetType, 'PROJECT')

    // Dashboard CSAT
    const stats = expectStatus(await admin.get('/api/v1/stats/overview'), 200).data
    assert.equal(stats.reviews.inPeriod.total, 2)
    assert.equal(stats.reviews.lowCountAllTime, 1)
    assert.equal(stats.reviews.inPeriod.ratingDistribution.length, 5)
    assert.equal(
      stats.reviews.inPeriod.ratingDistribution.reduce((sum, item) => sum + item.count, 0),
      2
    )

    // Hạ ngưỡng minReviewsForScore xuống 1 -> KPI v2 nhóm satisfaction chấm điểm ngay cho PM
    const cfg = expectStatus(await admin.get('/api/v1/auth/kpi-config'), 200).data
    expectStatus(
      await admin.put('/api/v1/auth/kpi-config', {
        weights: cfg.weights,
        targets: { ...cfg.targets, minReviewsForScore: 1 },
      }),
      200
    )
    const from = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    const to = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    const pmKpi = expectStatus(
      await admin.get(`/api/v1/auth/users/${pm.user._id}/kpi?from=${from}&to=${to}`),
      200
    ).data
    const csat = pmKpi.sections.find((s) => s.key === 'satisfaction')
    assert.ok(csat)
    assert.equal(csat.metrics.reviewCount, 1)
    assert.equal(csat.metrics.avgStars, 2)
    assert.equal(csat.score, 40)
  })
})
