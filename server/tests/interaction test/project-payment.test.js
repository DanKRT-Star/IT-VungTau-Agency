import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Project from '../../models/Project.js'
import Invoice from '../../models/Invoice.js'
import FinancialEvent from '../../models/FinancialEvent.js'
import { getActiveProjectEvents } from '../../utils/ledger.js'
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

    it('tạo dự án thì dự án và hóa đơn đều là nháp, không kích hoạt tay được', async () => {
        const project = await create()

        assert.equal(project.status, 'DRAFT')
        assert.equal((await invoiceOf(project)).paymentStatus, 'DRAFT')
        assert.equal(await revenue(project), 10_000_000)
        expectStatus(await setStatus(project, 'ACTIVE'), 409)
        expectStatus(await pay(pm, project, 'UNPAID'), 400)
    })

    it('xác nhận thu tiền thì dự án chuyển sang đang hoạt động', async () => {
        const project = await create()
        expectStatus(await pay(pm, project), 200)

        assert.equal(await statusOf(project), 'ACTIVE')
        assert.equal((await invoiceOf(project)).paymentStatus, 'PAID')
    })

    it('còn hóa đơn nháp của gói thêm thì chưa kích hoạt', async () => {
        const project = await create()
        expectStatus(await pm.post(`${URL}/${project._id}/items`, { items: [serviceItemOf(service)] }), 200)
        const [first, second] = await Invoice.find({ projectId: project._id }).sort({ _id: 1 })
        assert.equal(second.paymentStatus, 'DRAFT')

        const url = (invoice) => `/api/v1/invoices/${invoice._id}/payment-status`
        expectStatus(await pm.patch(url(second), { paymentStatus: 'PAID' }), 200)
        assert.equal(await statusOf(project), 'DRAFT')
        expectStatus(await pm.patch(url(first), { paymentStatus: 'PAID' }), 200)
        assert.equal(await statusOf(project), 'ACTIVE')
    })

    it('hủy khi chưa thu: hóa đơn bị hủy, có bút toán giảm doanh thu, xóa được', async () => {
        const project = await create()
        expectStatus(await admin.delete(`${URL}/${project._id}`), 409)
        expectStatus(await setStatus(project, 'CANCELLED'), 200)

        assert.equal((await invoiceOf(project)).paymentStatus, 'VOID')
        assert.equal(await revenue(project), 0)
        const reversal = await FinancialEvent.findOne({ eventType: 'ADJUSTMENT' })
        assert.equal(reversal.lines.reduce((sum, line) => sum + line.revenue, 0), -10_000_000)
        expectStatus(await pay(admin, project), 409)
        expectStatus(await admin.delete(`${URL}/${project._id}`), 200)
        expectStatus(await admin.delete(`/api/v1/customers/${customer._id}`), 200)
    })

    it('mở lại dự án đã hủy thì về nháp, ghi lại doanh thu; hủy lần nữa vẫn đúng', async () => {
        const project = await create()
        for (let round = 0; round < 2; round++) {
            expectStatus(await setStatus(project, 'CANCELLED'), 200)
            assert.equal(await revenue(project), 0)
            expectStatus(await setStatus(project, 'ACTIVE'), 200)
            assert.equal(await statusOf(project), 'DRAFT')
            assert.equal((await invoiceOf(project)).paymentStatus, 'DRAFT')
            assert.equal(await revenue(project), 10_000_000)
        }
        // Bút toán hủy / ghi lại không được chặn việc sửa giá trị dự án
        expectStatus(await admin.put(`${URL}/${project._id}`, { websiteDevFee: 8_000_000 }), 200)
        assert.equal(await revenue(project), 8_000_000)
        expectStatus(await setStatus(project, 'CANCELLED'), 200)
        assert.equal(await revenue(project), 0)
    })

    it('hủy sau khi đã thu tiền thì giữ nguyên hóa đơn và doanh thu', async () => {
        const project = await create()
        expectStatus(await pay(pm, project), 200)
        expectStatus(await setStatus(project, 'CANCELLED'), 200)

        assert.equal((await invoiceOf(project)).paymentStatus, 'PAID')
        assert.equal(await revenue(project), 10_000_000)
        expectStatus(await pay(admin, project, 'UNPAID', 'Nhầm'), 409)
    })

    it('hủy dự án có gói dịch vụ và giảm giá thì doanh thu, giá vốn về 0', async () => {
        const project = await create({ serviceItems: [serviceItemOf(service)], discount: 1_000_000 })
        expectStatus(await setStatus(project, 'CANCELLED'), 200)

        const lines = (await getActiveProjectEvents(project._id)).flatMap((event) => event.lines)
        for (const field of ['revenue', 'cost', 'discountGross']) {
            assert.ok(Math.abs(lines.reduce((sum, line) => sum + line[field], 0)) < 0.01, field)
        }
    })
})
