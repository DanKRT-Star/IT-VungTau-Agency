import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Invoice from '../../models/Invoice.js'
import {
    useTestDB, loginAs, createCustomer, expectStatus, fakeId,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/invoices'

describe('Invoice API', () => {
    useTestDB()

    let admin, pm, project, invoice

    beforeEach(async () => {
        admin = await loginAs('admin')
        pm = await loginAs('pm')
        const customer = await createCustomer({ supportStaffIds: [pm.user._id] })

        project = expectStatus(await pm.post('/api/v1/projects', {
            customerId: String(customer._id),
            projectName: 'Dự án hóa đơn',
            websiteDevFee: 10000000,
        }), 201).data
        invoice = await Invoice.findOne({ projectId: project._id })
    })

    const pay = (session) =>
        session.patch(`${URL}/${invoice._id}/payment-status`, { paymentStatus: 'PAID' })

    // Đã thu tiền rồi mới tăng phí => phát sinh khoản phải thu thêm (admin điều chỉnh phí sau khi rời DRAFT)
    const createOpenBalance = async () => {
        expectStatus(await pay(pm), 200)
        expectStatus(await admin.put(`/api/v1/projects/${project._id}`, {
            websiteDevFee: 12000000,
            defaultReason: 'Khách thêm tính năng',
        }), 200)
        return expectStatus(await pm.get(`${URL}/${invoice._id}`), 200).data.balance
    }

    it('should return 403 for dev', async () => {
        const dev = await loginAs('dev')
        expectStatus(await dev.get(URL), 403)
    })

    it('should list and get invoices', async () => {
        assert.equal(expectStatus(await pm.get(URL), 200).data.length, 1)
        expectStatus(await pm.get(`${URL}/${invoice._id}`), 200)
        expectStatus(await pm.get(`${URL}/${fakeId()}`), 404)
        expectStatus(await pm.get(`${URL}?paymentStatus=ABC`), 400)
    })

    it('should hide invoices from a pm who is not the lead', async () => {
        const otherPm = await loginAs('pm')
        assert.equal(expectStatus(await otherPm.get(URL), 200).data.length, 0)
        expectStatus(await otherPm.get(`${URL}/${invoice._id}`), 404)
    })

    it('should mark an invoice as paid', async () => {
        const body = expectStatus(await pay(pm), 200)
        assert.equal(body.data.paymentStatus, 'PAID')
        assert.ok(body.data.paidAt)
    })

    it('should reject reverting a paid invoice back to unpaid', async () => {
        expectStatus(await pay(pm), 200)
        const url = `${URL}/${invoice._id}/payment-status`

        expectStatus(await pm.patch(url, { paymentStatus: 'UNPAID', reason: 'Nhầm' }), 400)
        expectStatus(await admin.patch(url, { paymentStatus: 'UNPAID' }), 400)
        expectStatus(await admin.patch(url, { paymentStatus: 'UNPAID', reason: 'Nhầm' }), 400)

        const fresh = await Invoice.findById(invoice._id).lean()
        assert.equal(fresh.paymentStatus, 'PAID')
    })

    it('should return 409 when there is no balance to settle', async () => {
        expectStatus(
            await pm.post(`${URL}/${invoice._id}/settlements`, { expectedAmount: 1 }), 409
        )
    })

    it('should settle the balance and let admin reverse it', async () => {
        const balance = await createOpenBalance()
        assert.ok(balance > 0)
        const url = `${URL}/${invoice._id}/settlements`

        expectStatus(await pm.post(url, { expectedAmount: balance + 1 }), 409)
        expectStatus(await pm.post(url, { expectedAmount: balance }), 200)
        expectStatus(await pm.post(`${url}/reverse`, { reason: 'Nhầm' }), 403)
        expectStatus(await admin.post(`${url}/reverse`, {}), 400)
        expectStatus(await admin.post(`${url}/reverse`, { reason: 'Nhầm' }), 200)

        const after = expectStatus(await admin.get(`${URL}/${invoice._id}`), 200)
        assert.equal(after.data.balance, balance)
    })
})
