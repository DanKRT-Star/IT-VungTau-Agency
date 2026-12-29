import { describe, it, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Invoice from '../../models/Invoice.js'
import Project from '../../models/Project.js'
import Service from '../../models/Service.js'
import Ticket from '../../modules/ticket/Ticket.js'
import {
  useTestDB,
  api,
  loginAs,
  createCustomer,
  createService,
  createVendor,
  serviceItemOf,
  expectStatus,
} from '../setup/apiHelpers.js'
import TicketMessage from '../../modules/ticket/TicketMessage.js'

const PORTAL_PASSWORD = 'PortalPassword123!'

const portalLoginAs = async (admin, customer, username) => {
  expectStatus(
    await admin.post(`/api/v1/customers/${customer._id}/portal-account`, {
      username,
      password: PORTAL_PASSWORD,
    }),
    201
  )
  const { default: Customer } = await import('../../models/Customer.js')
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

const approveTicket = async (approver, ticketId) => {
  const res = expectStatus(
    await approver.patch(`/api/v1/tickets/${ticketId}/status`, {
      status: 'APPROVED',
      reviewNote: 'Đồng ý thực hiện',
    }),
    200
  )
  assert.equal(res.data.status, 'APPROVED')
  return res.data
}

describe('Phase 4 — Service & Project Ticket Enforcement', () => {
  useTestDB()

  let prevFlag
  let admin, admin2, pm, sales, customerA, customerB, portalA, service

  before(() => {
    prevFlag = process.env.REQUIRE_SERVICE_TICKET
    process.env.REQUIRE_SERVICE_TICKET = 'true'
  })

  after(() => {
    if (prevFlag === undefined) delete process.env.REQUIRE_SERVICE_TICKET
    else process.env.REQUIRE_SERVICE_TICKET = prevFlag
  })

  beforeEach(async () => {
    process.env.REQUIRE_SERVICE_TICKET = 'true'
    admin = await loginAs('admin')
    admin2 = await loginAs('admin')
    pm = await loginAs('pm')
    sales = await loginAs('sales')

    customerA = await createCustomer({
      fullName: 'Công ty Hải Âu',
      phone: '0901234567',
      email: 'haiau@example.com',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    customerB = await createCustomer({
      fullName: 'Công ty Sao Mai',
      phone: '0907654321',
      email: 'saomai@example.com',
      supportStaffIds: [pm.user._id, sales.user._id],
    })
    portalA = await portalLoginAs(admin, customerA, 'haiau')
    const vendor = await createVendor()
    service = await createService({
      name: 'Hosting NVMe',
      code: 'HOST',
      packages: [
        {
          vendorId: vendor._id,
          packageName: 'Pro',
          costPrice: 120000,
          sellingPrice: 300000,
          vatRate: 10,
          unitPeriod: 'MONTH',
        },
      ],
    })
  })

  const createApprovedProject = async (extraItems = [serviceItemOf(service)]) => {
    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Tạo dự án website Hải Âu',
        payload: {
          projectName: 'Website Hải Âu',
          websiteDevFee: 5000000,
          items: extraItems.map((item) => ({
            packageId: String(item.packageId),
            duration: item.duration,
          })),
        },
      }),
      201
    )
    await approveTicket(admin, ticketRes.data._id)

    const projectRes = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Website Hải Âu',
        leadId: String(pm.user._id),
        websiteDevFee: 5000000,
        serviceItems: extraItems,
        ticketId: ticketRes.data._id,
      }),
      201
    )

    const inv = await Invoice.findOne({ projectId: projectRes.data._id })
    expectStatus(
      await admin.patch(`/api/v1/invoices/${inv._id}/payment-status`, { paymentStatus: 'PAID' }),
      200
    )
    const freshProject = expectStatus(await admin.get(`/api/v1/projects/${projectRes.data._id}`), 200)
    return { project: freshProject.data, ticket: ticketRes.data }
  }

  it('exposes ticket config and safe portal catalog without costPrice or vendorId', async () => {
    const cfg = expectStatus(await pm.get('/api/v1/tickets/config'), 200)
    assert.equal(cfg.data.requireServiceTicket, true)

    const catalog = expectStatus(await portalA.get('/api/v1/portal/catalog'), 200)
    assert.equal(catalog.data.length, 1)
    assert.equal(catalog.data[0].name, 'Hosting NVMe')
    const pkg = catalog.data[0].packages[0]
    assert.equal(pkg.sellingPrice, 300000)
    assert.equal(pkg.vatRate, 10)
    assert.equal('costPrice' in pkg, false)
    assert.equal('vendorId' in catalog.data[0], false)
    assert.equal('vendorId' in pkg, false)
  })

  it('requires Admin-approved PROJECT_CREATE ticket, enforces maker-checker, and consumes atomically once', async () => {
    // Không có ticket -> chặn
    expectStatus(
      await pm.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web không ticket',
        websiteDevFee: 1000000,
      }),
      400
    )

    // Admin tạo thay khách -> chính Admin đó không tự duyệt được (maker-checker)
    const staffTicket = expectStatus(
      await admin.post('/api/v1/tickets', {
        customerId: String(customerA._id),
        type: 'PROJECT_CREATE',
        title: 'Tạo dự án theo cuộc gọi',
        payload: {
          projectName: 'Landing Page',
          websiteDevFee: 2000000,
          items: [{ packageId: String(service.packages[0]._id), duration: 12 }],
        },
      }),
      201
    )
    assert.equal(staffTicket.data.payload.estimatedTotal, 2000000 + Math.round(300000 * 12 * 1.1))
    assert.ok(staffTicket.data.payload.priceDisclaimer)

    // PM không có quyền duyệt PROJECT_CREATE
    expectStatus(
      await pm.patch(`/api/v1/tickets/${staffTicket.data._id}/status`, { status: 'APPROVED' }),
      403
    )
    // Người tạo không tự duyệt
    expectStatus(
      await admin.patch(`/api/v1/tickets/${staffTicket.data._id}/status`, { status: 'APPROVED' }),
      403
    )
    // Admin khác duyệt được
    await approveTicket(admin2, staffTicket.data._id)

    // Gửi 2 request tạo dự án song song bằng cùng 1 ticket -> chỉ 1 thành công
    const payload = {
      customerId: String(customerA._id),
      projectName: 'Landing Page',
      leadId: String(pm.user._id),
      websiteDevFee: 2000000,
      serviceItems: [serviceItemOf(service, { duration: 12 })],
      ticketId: staffTicket.data._id,
    }
    const results = await Promise.all([admin.post('/api/v1/projects', payload), admin.post('/api/v1/projects', payload)])
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])

    const doneTicket = await Ticket.findById(staffTicket.data._id).lean()
    assert.equal(doneTicket.status, 'DONE')
    assert.ok(doneTicket.usedAt)
    assert.ok(doneTicket.projectId)

    // Dùng lại ticket đã hoàn tất -> 409
    expectStatus(await admin.post('/api/v1/projects', payload), 409)
  })

  it('requires SERVICE_ADD ticket matching customer and project, and consumes it once', async () => {
    const { project } = await createApprovedProject([])
    const { project: otherProject } = await createApprovedProject([])

    // Thiếu ticket -> 400
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service)],
      }),
      400
    )

    // Tạo ticket gắn với otherProject -> không dùng được cho project
    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(otherProject._id),
        title: 'Thêm gói hosting',
        payload: {
          items: [{ packageId: String(service.packages[0]._id), duration: 1 }],
        },
      }),
      201
    )
    await approveTicket(pm, ticketRes.data._id)

    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service)],
        ticketId: ticketRes.data._id,
      }),
      400
    )

    // Dùng đúng dự án song song -> chỉ 1 thành công
    const addPayload = { items: [serviceItemOf(service)], ticketId: ticketRes.data._id }
    const results = await Promise.all([
      pm.post(`/api/v1/projects/${otherProject._id}/items`, addPayload),
      pm.post(`/api/v1/projects/${otherProject._id}/items`, addPayload),
    ])
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])

    const updatedTicket = await Ticket.findById(ticketRes.data._id).lean()
    assert.equal(updatedTicket.status, 'DONE')
    assert.ok(updatedTicket.usedAt)
  })

  it('requires SERVICE_RENEW ticket for single & batch renewals and uses current catalog price at execution', async () => {
    const { project } = await createApprovedProject()
    const item = project.serviceItems[0]

    // Thiếu ticket -> chặn cả 2 endpoint gia hạn
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/renew`, { duration: 1 }),
      400
    )
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/renew`, {
        items: [{ itemId: item._id, duration: 1 }],
      }),
      400
    )

    const ticketSingle = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(project._id),
        title: 'Gia hạn gói Pro 1 tháng',
        payload: {
          items: [{ itemId: String(item._id), duration: 1 }],
        },
      }),
      201
    )
    assert.equal(ticketSingle.data.payload.estimatedSellingPrice, undefined)
    assert.equal(ticketSingle.data.payload.items[0].estimatedSellingPrice, 300000)

    await approveTicket(pm, ticketSingle.data._id)

    // Đổi giá danh mục trước lúc thực hiện -> giá chính thức phải là giá mới (450.000)
    await Service.updateOne(
      { _id: service._id, 'packages._id': service.packages[0]._id },
      { $set: { 'packages.$.sellingPrice': 450000 } }
    )

    const renewed = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/renew`, {
        duration: 1,
        ticketId: ticketSingle.data._id,
      }),
      200
    )
    assert.equal(renewed.data.serviceItems[0].renewals[0].sellingPrice, 450000)

    // Gia hạn lô dùng ticket mới
    const ticketBatch = expectStatus(
      await sales.post('/api/v1/tickets', {
        customerId: String(customerA._id),
        projectId: String(project._id),
        type: 'SERVICE_RENEW',
        title: 'Gia hạn theo Zalo',
        payload: {
          items: [{ itemId: String(item._id), duration: 2 }],
        },
      }),
      201
    )
    await approveTicket(pm, ticketBatch.data._id)

    const batchRenewed = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/renew`, {
        items: [{ itemId: item._id, duration: 2 }],
        ticketId: ticketBatch.data._id,
      }),
      200
    )
    assert.equal(batchRenewed.data.serviceItems[0].renewals.length, 2)
  })

  it('requires SERVICE_CANCEL ticket with matching action for cancel and undo-cancel', async () => {
    const { project } = await createApprovedProject()
    const item = project.serviceItems[0]

    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/cancel`, { reason: 'Dừng' }),
      400
    )

    const cancelTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Yêu cầu hủy gói Pro',
        payload: { action: 'CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      201
    )
    await approveTicket(pm, cancelTicket.data._id)

    const cancelled = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/cancel`, {
        reason: 'Không còn nhu cầu',
        ticketId: cancelTicket.data._id,
      }),
      200
    )
    assert.equal(cancelled.data.serviceItems[0].cancelAtEnd, true)

    // Không có ticket -> chặn undo-cancel
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/undo-cancel`, {}),
      400
    )

    // Ticket CANCEL không dùng được cho undo-cancel
    const wrongActionTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Hủy nhầm',
        payload: { action: 'CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      201
    )
    await approveTicket(pm, wrongActionTicket.data._id)
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/undo-cancel`, {
        ticketId: wrongActionTicket.data._id,
      }),
      400
    )

    const undoTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Rút yêu cầu hủy gói Pro',
        payload: { action: 'UNDO_CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      201
    )
    await approveTicket(pm, undoTicket.data._id)

    const undone = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/undo-cancel`, {
        ticketId: undoTicket.data._id,
      }),
      200
    )
    assert.equal(undone.data.serviceItems[0].cancelAtEnd, false)
  })

  it('always locks PUT /projects/:id serviceItems on non-DRAFT and restricts renewal deletion to admin with reason', async () => {
    // Kể cả khi tắt flag REQUIRE_SERVICE_TICKET
    process.env.REQUIRE_SERVICE_TICKET = 'false'

    const { project } = await createApprovedProject()
    const item = project.serviceItems[0]
    assert.equal(project.status, 'ACTIVE')

    // Sửa tên dự án không đụng serviceItems -> cho phép
    expectStatus(
      await pm.put(`/api/v1/projects/${project._id}`, { projectName: 'Website Hải Âu v2' }),
      200
    )

    // Gửi serviceItems giống hệt -> vẫn cho phép (không ghi đè)
    expectStatus(
      await pm.put(`/api/v1/projects/${project._id}`, {
        projectName: 'Website Hải Âu v3',
        serviceItems: [
          {
            _id: item._id,
            serviceId: item.serviceId?._id || item.serviceId,
            vendorId: item.vendorId?._id || item.vendorId,
            packageId: item.packageId,
            packageName: item.packageName,
            duration: item.duration,
            durationUnit: item.durationUnit,
            costPrice: item.costPrice,
            sellingPrice: item.sellingPrice,
            vatRate: item.vatRate,
            startDate: item.startDate,
            endDate: item.endDate,
          },
        ],
      }),
      200
    )

    // Cố bỏ gói hoặc đổi giá gói trên dự án ACTIVE -> chặn 400
    expectStatus(await pm.put(`/api/v1/projects/${project._id}`, { serviceItems: [] }), 400)
    expectStatus(
      await pm.put(`/api/v1/projects/${project._id}`, {
        serviceItems: [
          {
            _id: item._id,
            serviceId: item.serviceId?._id || item.serviceId,
            vendorId: item.vendorId?._id || item.vendorId,
            packageId: item.packageId,
            packageName: 'Tên bị sửa',
            duration: item.duration,
            durationUnit: item.durationUnit,
            startDate: item.startDate,
          },
        ],
      }),
      400
    )

    // Khi flag=false, gia hạn trực tiếp được; xóa gia hạn vẫn chỉ Admin + bắt buộc lý do
    const renewed = expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/renew`, { duration: 1 }),
      200
    )
    const renewal = renewed.data.serviceItems[0].renewals[0]
    expectStatus(
      await pm.delete(`/api/v1/projects/${project._id}/items/${item._id}/renewals/${renewal._id}`, {
        reason: 'Nhập nhầm',
      }),
      403
    )
    expectStatus(
      await admin.delete(`/api/v1/projects/${project._id}/items/${item._id}/renewals/${renewal._id}`, {}),
      400
    )
    expectStatus(
      await admin.delete(`/api/v1/projects/${project._id}/items/${item._id}/renewals/${renewal._id}`, {
        reason: 'Nhập nhầm số tháng',
      }),
      200
    )

    // Khi flag=false nhưng có truyền ticketId -> vẫn kiểm tra và tiêu thụ 1 lần
    const ticketRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(project._id),
        title: 'Thêm gói khi flag tắt',
        payload: { items: [{ packageId: String(service.packages[0]._id), duration: 1 }] },
      }),
      201
    )
    await approveTicket(pm, ticketRes.data._id)

    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service)],
        ticketId: ticketRes.data._id,
      }),
      200
    )
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service)],
        ticketId: ticketRes.data._id,
      }),
      409
    )

    // Dự án DRAFT vẫn sửa serviceItems được khi flag=false
    const draft = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerB._id),
        projectName: 'Dự án nháp',
        websiteDevFee: 1000000,
        serviceItems: [serviceItemOf(service)],
      }),
      201
    )
    assert.equal(draft.data.status, 'DRAFT')
    expectStatus(await admin.put(`/api/v1/projects/${draft.data._id}`, { serviceItems: [] }), 200)
    assert.equal((await Project.findById(draft.data._id)).serviceItems.length, 0)
  })

  it('validates hasExistingDomain choice and domain package pairing on PROJECT_CREATE tickets', async () => {
    const vendor = await createVendor()
    const domainService = await createService({
      name: 'Tên miền',
      code: 'DOMAIN',
      packages: [
        {
          vendorId: vendor._id,
          packageName: 'Tên miền .com',
          costPrice: 200000,
          sellingPrice: 350000,
          vatRate: 10,
          unitPeriod: 'YEAR',
        },
        {
          vendorId: vendor._id,
          packageName: 'Tên miền .vn',
          costPrice: 500000,
          sellingPrice: 750000,
          vatRate: 10,
          unitPeriod: 'YEAR',
        },
      ],
    })
    const comPkg = domainService.packages[0]
    const vnPkg = domainService.packages[1]

    // Non-boolean hasExistingDomain -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Sai kiểu dữ liệu',
        payload: { hasExistingDomain: 'yes', projectName: 'shop.vn' },
      }),
      400
    )

    // Đã có tên miền nhưng sai định dạng -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Tên miền sai định dạng',
        payload: { hasExistingDomain: true, projectName: 'shop không hợp lệ' },
      }),
      400
    )

    // Đã có tên miền nhưng lại chọn gói tên miền -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Dư gói tên miền',
        payload: {
          hasExistingDomain: true,
          projectName: 'example-shop.vn',
          items: [{ packageId: String(comPkg._id), duration: 1 }],
        },
      }),
      400
    )

    // Đã có tên miền hợp lệ -> 201
    const existingRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Web dùng miền sẵn',
        payload: {
          hasExistingDomain: true,
          projectName: 'example-shop.vn',
          websiteDevFee: 4000000,
          items: [{ packageId: String(service.packages[0]._id), duration: 12 }],
        },
      }),
      201
    )
    assert.equal(existingRes.data.payload.hasExistingDomain, true)
    assert.equal(existingRes.data.payload.projectName, 'example-shop.vn')

    // Chưa có tên miền nhưng thiếu hoặc sai tên gốc -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Thiếu tên gốc',
        payload: {
          hasExistingDomain: false,
          domainBaseName: 'shop abc!',
          items: [{ packageId: String(comPkg._id), duration: 1 }],
        },
      }),
      400
    )

    // Chưa có tên miền và không chọn gói tên miền (khi danh mục có dịch vụ tên miền) -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Thiếu gói miền',
        payload: {
          hasExistingDomain: false,
          domainBaseName: 'shop-abc',
          items: [{ packageId: String(service.packages[0]._id), duration: 12 }],
        },
      }),
      400
    )

    // Chưa có tên miền nhưng chọn 2 gói tên miền -> 400
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Quá nhiều gói miền',
        payload: {
          hasExistingDomain: false,
          domainBaseName: 'shop-abc',
          items: [
            { packageId: String(comPkg._id), duration: 1 },
            { packageId: String(vnPkg._id), duration: 1 },
          ],
        },
      }),
      400
    )

    // Chưa có tên miền hợp lệ + 1 gói miền -> 201 và tự ghép tên miền chuẩn + không lộ costPrice/vendorId
    const newDomainRes = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Đăng ký web và miền mới',
        payload: {
          hasExistingDomain: false,
          domainBaseName: 'shop-abc',
          websiteDevFee: 5000000,
          items: [{ packageId: String(vnPkg._id), duration: 2 }],
        },
      }),
      201
    )
    assert.equal(newDomainRes.data.payload.hasExistingDomain, false)
    assert.equal(newDomainRes.data.payload.domainBaseName, 'shop-abc')
    assert.equal(newDomainRes.data.payload.projectName, 'shop-abc.vn')
    assert.equal(newDomainRes.data.payload.items[0].packageName, 'shop-abc.vn')
    assert.equal('costPrice' in newDomainRes.data.payload.items[0], false)
    assert.equal('vendorId' in newDomainRes.data.payload.items[0], false)
    assert.equal(
      newDomainRes.data.payload.estimatedTotal,
      5000000 + Math.round(750000 * 2 * 1.1)
    )
  })

  it('enforces strict payload matching, blocks manual DONE on execution tickets, bumps __v, and guards ticket/project endpoints', async () => {
    const { project } = await createApprovedProject([serviceItemOf(service, { duration: 1 })])
    const item = project.serviceItems[0]

    // Empty items bị chặn ở cả 3 loại ticket dịch vụ
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(project._id),
        title: 'Thêm rỗng',
        payload: { items: [] },
      }),
      400
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(project._id),
        title: 'Gia hạn rỗng',
        payload: { items: [] },
      }),
      400
    )
    expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(project._id),
        title: 'Hủy rỗng',
        payload: { action: 'CANCEL', items: [] },
      }),
      400
    )

    // PROJECT_CREATE: lệch phí web hoặc lệch gói đều bị chặn 400
    const projTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'PROJECT_CREATE',
        title: 'Dự án khớp chuẩn',
        payload: {
          projectName: 'Web chuẩn',
          websiteDevFee: 3000000,
          items: [{ packageId: String(service.packages[0]._id), duration: 1 }],
        },
      }),
      201
    )
    await approveTicket(admin, projTicket.data._id)
    expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web chuẩn',
        websiteDevFee: 9000000,
        serviceItems: [serviceItemOf(service, { duration: 1 })],
        ticketId: projTicket.data._id,
      }),
      400
    )
    expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web chuẩn',
        websiteDevFee: 3000000,
        serviceItems: [serviceItemOf(service, { duration: 12 })],
        ticketId: projTicket.data._id,
      }),
      400
    )

    // Không thể đốt thủ công ticket thực thi APPROVED -> DONE
    expectStatus(
      await admin.patch(`/api/v1/tickets/${projTicket.data._id}/status`, { status: 'DONE' }),
      400
    )

    // SERVICE_ADD: lệch duration bị chặn
    const addTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_ADD',
        projectId: String(project._id),
        title: 'Thêm gói 1 tháng',
        payload: { items: [{ packageId: String(service.packages[0]._id), duration: 1 }] },
      }),
      201
    )
    await approveTicket(pm, addTicket.data._id)
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items`, {
        items: [serviceItemOf(service, { duration: 12 })],
        ticketId: addTicket.data._id,
      }),
      400
    )

    // SERVICE_RENEW: lệch duration bị chặn
    const renewTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(project._id),
        title: 'Gia hạn 1 tháng',
        payload: { items: [{ itemId: String(item._id), duration: 1 }] },
      }),
      201
    )
    await approveTicket(pm, renewTicket.data._id)
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/renew`, {
        duration: 12,
        ticketId: renewTicket.data._id,
      }),
      400
    )

    // SERVICE_CANCEL: ticket thiếu payload.action hoặc khác itemId bị chặn
    const missingActionId = (
      await Ticket.create({
        ticketNumber: 'TK-20261229-NOACT1',
        type: 'SERVICE_CANCEL',
        customerId: customerA._id,
        projectId: project._id,
        title: 'Legacy thiếu action',
        payload: { items: [{ itemId: item._id, packageName: item.packageName }] },
        createdByType: 'customer',
        createdByCustomerId: customerA._id,
        status: 'APPROVED',
      })
    )._id
    expectStatus(
      await pm.post(`/api/v1/projects/${project._id}/items/${item._id}/cancel`, {
        ticketId: String(missingActionId),
      }),
      400
    )

    // consumeTicketAtomically phải tăng __v để bản đọc cũ không ghi đè DONE -> CANCELLED
    const staleDoc = await Ticket.findById(projTicket.data._id)
    const oldVersion = staleDoc.__v
    expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Web chuẩn',
        leadId: String(pm.user._id),
        websiteDevFee: 3000000,
        serviceItems: [serviceItemOf(service, { duration: 1 })],
        ticketId: projTicket.data._id,
      }),
      201
    )
    const freshDoc = await Ticket.findById(projTicket.data._id)
    assert.equal(freshDoc.status, 'DONE')
    assert.ok(freshDoc.__v > oldVersion)
    staleDoc.status = 'CANCELLED'
    await assert.rejects(() => staleDoc.save(), { name: 'VersionError' })

    // PATCH /tickets/:id/status: user không có quyền ticket bị 403; approver thiếu ticket.view không nhận PII/ghi chú nội bộ
    const dev = await loginAs('dev')
    expectStatus(
      await dev.patch(`/api/v1/tickets/${renewTicket.data._id}/status`, { status: 'CANCELLED', reason: 'Nope' }),
      403
    )

    const approverOnly = await loginAs('pm', {
      permissions: ['ticket.approve_service', 'ticket.view_all'],
    })
    const noteTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(project._id),
        title: 'Ticket có ghi chú nội bộ',
        payload: { items: [{ itemId: String(item._id), duration: 2 }] },
      }),
      201
    )
    await TicketMessage.create({
      ticketId: noteTicket.data._id,
      authorType: 'user',
      authorUserId: admin.user._id,
      authorName: admin.user.displayName,
      body: 'Ghi chú mật nội bộ',
      isInternalNote: true,
    })
    const limitedRes = expectStatus(
      await approverOnly.patch(`/api/v1/tickets/${noteTicket.data._id}/status`, {
        status: 'APPROVED',
      }),
      200
    )
    assert.equal(limitedRes.data.status, 'APPROVED')
    assert.equal('messages' in limitedRes.data, false)
    assert.equal('customer' in limitedRes.data, false)

    // GET /projects/:id: leadId thiếu quyền project.view bị 403; pm không còn là lead bị 404 (ẩn tồn tại)
    const leadWithoutView = await loginAs('pm', {
      permissions: ['project.lead'],
    })
    await Project.updateOne({ _id: project._id }, { $set: { leadId: leadWithoutView.user._id } })
    expectStatus(await leadWithoutView.get(`/api/v1/projects/${project._id}`), 403)
    expectStatus(await pm.get(`/api/v1/projects/${project._id}`), 404)
    expectStatus(await admin.get(`/api/v1/projects/${project._id}`), 200)

    // Ticket loại OTHER vẫn chuyển thủ công APPROVED -> DONE được
    const otherTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'OTHER',
        title: 'Hỗ trợ tư vấn',
      }),
      201
    )
    await approveTicket(admin, otherTicket.data._id)
    const otherDone = expectStatus(
      await admin.patch(`/api/v1/tickets/${otherTicket.data._id}/status`, { status: 'DONE' }),
      200
    )
    assert.equal(otherDone.data.status, 'DONE')
  })

  it('locks PM strictly while letting Admin override approved scope with mandatory reason and internal diff log', async () => {
    const { default: AuditLog } = await import('../../models/AuditLog.js')
    const { project: baseProject } = await createApprovedProject([
      serviceItemOf(service, { duration: 1 }),
    ])
    const item = baseProject.serviceItems[0]

    // 1. Ticket gia hạn 1 tháng nhưng thực tế muốn gia hạn 3 tháng
    const renewTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_RENEW',
        projectId: String(baseProject._id),
        title: 'Gia hạn 1 tháng',
        payload: { items: [{ itemId: String(item._id), duration: 1 }] },
      }),
      201
    )
    await approveTicket(admin, renewTicket.data._id)

    // PM không có quyền ghi đè (kể cả gửi overrideTicket + overrideReason) -> 403
    expectStatus(
      await pm.post(`/api/v1/projects/${baseProject._id}/items/${item._id}/renew`, {
        duration: 3,
        ticketId: renewTicket.data._id,
        overrideTicket: true,
        overrideReason: 'PM tự sửa',
      }),
      403
    )
    // PM không gửi overrideTicket -> 400
    expectStatus(
      await pm.post(`/api/v1/projects/${baseProject._id}/items/${item._id}/renew`, {
        duration: 3,
        ticketId: renewTicket.data._id,
      }),
      400
    )
    // Admin gửi overrideTicket nhưng thiếu lý do -> 400
    expectStatus(
      await admin.post(`/api/v1/projects/${baseProject._id}/items/${item._id}/renew`, {
        duration: 3,
        ticketId: renewTicket.data._id,
        overrideTicket: true,
        overrideReason: '   ',
      }),
      400
    )
    // Admin gửi overrideTicket + lý do hợp lệ -> 200, ticket DONE, tạo ghi chú nội bộ và audit log
    expectStatus(
      await admin.post(`/api/v1/projects/${baseProject._id}/items/${item._id}/renew`, {
        duration: 3,
        ticketId: renewTicket.data._id,
        overrideTicket: true,
        overrideReason: 'Khách chốt nâng lên 3 tháng qua điện thoại',
      }),
      200
    )

    const ticketAfter = await Ticket.findById(renewTicket.data._id).lean()
    assert.equal(ticketAfter.status, 'DONE')
    const internalMsgs = await TicketMessage.find({
      ticketId: renewTicket.data._id,
      isInternalNote: true,
    }).lean()
    assert.equal(internalMsgs.length, 1)
    assert.ok(internalMsgs[0].body.includes('Ghi đè thông tin đã duyệt'))
    assert.ok(internalMsgs[0].body.includes('Khách chốt nâng lên 3 tháng qua điện thoại'))

    // Khách hàng KHÔNG nhìn thấy ghi chú nội bộ chênh lệch
    const portalDetail = expectStatus(
      await portalA.get(`/api/v1/portal/tickets/${renewTicket.data._id}`),
      200
    ).data
    assert.equal(
      (portalDetail.messages || []).some((m) => m.body.includes('Ghi đè thông tin đã duyệt')),
      false
    )

    const audit = await AuditLog.findOne({
      action: 'SERVICE_ITEM_RENEW',
      targetId: baseProject._id,
      'details.ticketOverride.reason': 'Khách chốt nâng lên 3 tháng qua điện thoại',
    }).lean()
    assert.ok(audit)

    // 2. Ngay cả Admin cũng KHÔNG được ghi đè lệch action CANCEL vs UNDO_CANCEL
    const cancelTicket = expectStatus(
      await portalA.post('/api/v1/portal/tickets', {
        type: 'SERVICE_CANCEL',
        projectId: String(baseProject._id),
        title: 'Yêu cầu hủy gói',
        payload: { action: 'CANCEL', items: [{ itemId: String(item._id) }] },
      }),
      201
    )
    await approveTicket(admin, cancelTicket.data._id)
    expectStatus(
      await admin.post(`/api/v1/projects/${baseProject._id}/items/${item._id}/undo-cancel`, {
        ticketId: cancelTicket.data._id,
        overrideTicket: true,
        overrideReason: 'Cố ghi đè action',
      }),
      400
    )
  })
})
