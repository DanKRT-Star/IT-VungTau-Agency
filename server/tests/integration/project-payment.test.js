import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Project from '../../models/Project.js'
import Invoice from '../../models/Invoice.js'
import FinancialEvent from '../../models/FinancialEvent.js'
import { getActiveProjectEvents } from '#domain/ledger.js'
import {
    useTestDB, loginAs, createCustomer, createService, serviceItemOf, expectStatus,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/projects'

describe('Hóa đơn nháp, thu tiền và hủy dự án', () => {
    useTestDB()

    let admin, pm, customer, service

    beforeEach(async () => {
        admin = await loginAs('admin')
        pm = await loginAs('pm')
        customer = await createCustomer({ supportStaffIds: [pm.user._id] })
        service = await createService()
    })

    const create = async (extra = {}) =>
        expectStatus(await pm.post(URL, {
            customerId: String(customer._id),
            projectName: 'Website',
            websiteDevFee: 10_000_000,
            serviceItems: [],
            ...extra,
        }), 201).data

    const invoiceOf = (project) => Invoice.findOne({ projectId: project._id }).sort({ _id: 1 })
    const pay = async (session, project, paymentStatus = 'PAID', reason) => {
        const invoice = await invoiceOf(project)
        return session.patch(`/api/v1/invoices/${invoice._id}/payment-status`, { paymentStatus, reason })
    }
    const setStatus = (project, status, reason = 'Lý do') =>
        admin.patch(`${URL}/${project._id}/status`, { status, reason })
    const revenue = async (project) =>
        (await getActiveProjectEvents(project._id))
            .flatMap((event) => event.lines)
            .reduce((sum, line) => sum + line.revenue, 0)
    const statusOf = async (project) => (await Project.findById(project._id)).status

    it('tạo dự án thì dự án, gói và hóa đơn đều chờ thanh toán, chưa ghi doanh thu, không kích hoạt tay được', async () => {
        const project = await create({ serviceItems: [serviceItemOf(service)] })

        assert.equal(project.status, 'DRAFT')
        assert.equal(project.serviceItems[0].status, 'PENDING_PAYMENT')
        assert.equal((await invoiceOf(project)).paymentStatus, 'DRAFT')
        assert.equal(await revenue(project), 0)
        expectStatus(await setStatus(project, 'ACTIVE'), 409)
        expectStatus(await pay(pm, project, 'UNPAID'), 400)
    })

    it('xác nhận thu tiền thì dự án chuyển sang đang hoạt động, kích hoạt gói và ghi nhận doanh thu', async () => {
        const project = await create({ serviceItems: [serviceItemOf(service)] })
        expectStatus(await pay(pm, project), 200)

        const fresh = await Project.findById(project._id)
        assert.equal(fresh.status, 'ACTIVE')
        assert.equal(fresh.serviceItems[0].status, 'ACTIVE')
        assert.equal((await invoiceOf(project)).paymentStatus, 'PAID')
        assert.ok((await revenue(project)) > 10_000_000)
    })

    it('chặn thêm / gia hạn gói khi dự án còn DRAFT; chỉ thêm sau khi thu hóa đơn gốc và gói thêm cũng chờ thanh toán', async () => {
        const project = await create()
        expectStatus(await pm.post(`${URL}/${project._id}/items`, { items: [serviceItemOf(service)] }), 409)

        expectStatus(await pay(pm, project), 200)
        assert.equal(await statusOf(project), 'ACTIVE')

        const addRes = expectStatus(await pm.post(`${URL}/${project._id}/items`, { items: [serviceItemOf(service)] }), 200)
        assert.equal(addRes.deferred, true)
        assert.equal(addRes.invoice.paymentStatus, 'UNPAID')
        assert.equal((await Project.findById(project._id)).serviceItems.length, 0)

        expectStatus(await pm.patch(`/api/v1/invoices/${addRes.invoice._id}/payment-status`, { paymentStatus: 'PAID' }), 200)
        assert.equal((await Project.findById(project._id)).serviceItems.length, 1)
    })

    it('hủy khi chưa thu: hóa đơn bị hủy, doanh thu vẫn bằng 0, xóa được', async () => {
        const project = await create()
        expectStatus(await admin.delete(`${URL}/${project._id}`), 409)
        expectStatus(await setStatus(project, 'CANCELLED'), 200)

        assert.equal((await invoiceOf(project)).paymentStatus, 'VOID')
        assert.equal(await revenue(project), 0)
        assert.equal(await FinancialEvent.countDocuments({ eventType: 'ADJUSTMENT' }), 0)
        expectStatus(await pay(admin, project), 409)
        expectStatus(await admin.delete(`${URL}/${project._id}`), 200)
        expectStatus(await admin.delete(`/api/v1/customers/${customer._id}`), 200)
    })

    it('mở lại dự án đã hủy thì về nháp, sửa tiền cập nhật hóa đơn DRAFT và chỉ ghi doanh thu khi thu tiền', async () => {
        const project = await create()
        for (let round = 0; round < 2; round++) {
            expectStatus(await setStatus(project, 'CANCELLED'), 200)
            assert.equal(await revenue(project), 0)
            expectStatus(await setStatus(project, 'ACTIVE'), 200)
            assert.equal(await statusOf(project), 'DRAFT')
            assert.equal((await invoiceOf(project)).paymentStatus, 'DRAFT')
            assert.equal(await revenue(project), 0)
        }
        expectStatus(await admin.put(`${URL}/${project._id}`, { websiteDevFee: 8_000_000 }), 200)
        assert.equal((await invoiceOf(project)).total, 8_000_000)
        assert.equal(await revenue(project), 0)
        expectStatus(await pay(pm, project), 200)
        assert.equal(await statusOf(project), 'ACTIVE')
        assert.equal(await revenue(project), 8_000_000)
    })

    it('hủy sau khi đã thu tiền thì giữ nguyên hóa đơn và doanh thu', async () => {
        const project = await create()
        expectStatus(await pay(pm, project), 200)
        expectStatus(await setStatus(project, 'CANCELLED'), 200)

        assert.equal((await invoiceOf(project)).paymentStatus, 'PAID')
        assert.equal(await revenue(project), 10_000_000)
        expectStatus(await pay(admin, project, 'UNPAID', 'Nhầm'), 400)
        assert.equal((await invoiceOf(project)).paymentStatus, 'PAID')
    })

    it('hủy dự án có gói dịch vụ và giảm giá thì doanh thu, giá vốn về 0', async () => {
        const project = await create({ serviceItems: [serviceItemOf(service)], discount: 1_000_000 })
        expectStatus(await setStatus(project, 'CANCELLED'), 200)

        const lines = (await getActiveProjectEvents(project._id)).flatMap((event) => event.lines)
        for (const field of ['revenue', 'cost', 'discountGross']) {
            assert.ok(Math.abs(lines.reduce((sum, line) => sum + line[field], 0)) < 0.01, field)
        }
    })

    it('xóa hết gói của dự án DRAFT có websiteDevFee=0 tự hủy vĩnh viễn hóa đơn rỗng và kích hoạt được không ghi nhầm doanh thu', async () => {
        const project = await create({
            websiteDevFee: 0,
            serviceItems: [serviceItemOf(service)],
        })
        expectStatus(await pm.put(`${URL}/${project._id}`, { serviceItems: [] }), 200)
        const zeroInv = await invoiceOf(project)
        assert.equal(zeroInv.total, 0)
        assert.equal(zeroInv.items.length, 0)
        assert.equal(zeroInv.paymentStatus, 'VOID')
        assert.equal(zeroInv.statusBeforeVoid, null)

        expectStatus(await setStatus(project, 'ACTIVE', 'Dự án 0đ'), 200)
        assert.equal(await statusOf(project), 'ACTIVE')
        assert.equal((await invoiceOf(project)).paymentStatus, 'VOID')
        assert.equal(await revenue(project), 0)
    })

    it('tự hủy dự án khi hủy gói cuối (websiteDevFee=0) cũng hủy hóa đơn chờ thanh toán chưa thu và giữ doanh thu đã thu', async () => {
        const project = await create({
            websiteDevFee: 0,
            serviceItems: [serviceItemOf(service)],
        })
        expectStatus(await pay(pm, project), 200)
        assert.equal(await statusOf(project), 'ACTIVE')
        const paidRevenue = await revenue(project)

        // Thêm gói mới trên dự án ACTIVE -> sinh hóa đơn UNPAID (chờ thanh toán, chưa thêm gói)
        const addRes = expectStatus(
            await pm.post(`${URL}/${project._id}/items`, {
                items: [serviceItemOf(service)],
            }),
            200
        )
        const unpaidInv = await Invoice.findById(addRes.invoice._id)
        assert.equal(unpaidInv.paymentStatus, 'UNPAID')

        const updatedProject = await Project.findById(project._id)
        await Project.updateOne(
            { _id: project._id },
            { $set: { 'serviceItems.0.status': 'EXPIRED' } }
        )

        expectStatus(
            await pm.post(`${URL}/${project._id}/items/${updatedProject.serviceItems[0]._id}/cancel`, {
                reason: 'Ngừng gói cuối',
            }),
            200
        )

        assert.equal(await statusOf(project), 'CANCELLED')
        assert.equal((await invoiceOf(project)).paymentStatus, 'PAID')
        assert.equal((await Invoice.findById(unpaidInv._id)).paymentStatus, 'VOID')
        assert.equal(await revenue(project), paidRevenue)
    })

    it('thanh toán song song hóa đơn DRAFT chỉ kích hoạt và ghi SALE đúng một lần, đồng thời từ chối PAID -> UNPAID', async () => {
        const project = await create({ serviceItems: [serviceItemOf(service)] })
        const first = await invoiceOf(project)
        const url = (invoice) => `/api/v1/invoices/${invoice._id}/payment-status`

        const payResults = await Promise.all([
            pm.patch(url(first), { paymentStatus: 'PAID' }),
            pm.patch(url(first), { paymentStatus: 'PAID' }),
        ])
        assert.ok(payResults.some((r) => r.status === 200))
        assert.equal((await Invoice.findById(first._id)).paymentStatus, 'PAID')
        assert.equal(await statusOf(project), 'ACTIVE')
        assert.equal(
            (await getActiveProjectEvents(project._id)).filter((e) => e.eventType === 'SALE' && e.isInitial).length,
            1
        )

        // Từ chối PAID -> UNPAID kể cả khi chạy song song với hủy dự án
        const p2 = await create()
        const inv2 = await invoiceOf(p2)
        expectStatus(await pm.patch(url(inv2), { paymentStatus: 'PAID' }), 200)
        const [unpayRes] = await Promise.all([
            admin.patch(url(inv2), { paymentStatus: 'UNPAID', reason: 'Hoàn nhầm' }),
            setStatus(p2, 'CANCELLED', 'Khách hủy'),
        ])
        expectStatus(unpayRes, 400)
        const finalInv = await Invoice.findById(inv2._id)
        assert.equal(finalInv.paymentStatus, 'PAID')
    })
})
