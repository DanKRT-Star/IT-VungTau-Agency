import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Customer from '../../models/Customer.js'
import {
    useTestDB, api, loginAs, createUser, createCustomer,
    expectStatus, fakeId,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/customers'

describe('Customer API', () => {
    useTestDB()

    let admin, pm, sales, payload

    beforeEach(async () => {
        admin = await loginAs('admin')
        pm = await loginAs('pm')
        sales = await createUser('sales')
        payload = {
            customerType: 'individual',
            fullName: 'Nguyễn Văn A',
            phone: '0901234567',
            email: 'a@example.com',
            cccd: '012345678901',
            supportStaffIds: [String(pm.user._id), String(sales._id)],
        }
    })

    it('should return 401 without access token', async () => {
        expectStatus(await api().get(URL), 401)
    })

    it('should return 403 for dev', async () => {
        const dev = await loginAs('dev')
        expectStatus(await dev.get(URL), 403)
    })

    it('should create a customer', async () => {
        const body = expectStatus(await pm.post(URL, payload), 201)
        assert.equal(body.data.fullName, payload.fullName)
        assert.equal(await Customer.countDocuments(), 1)
    })

    it('should return 400 when support staff is missing', async () => {
        delete payload.supportStaffIds
        expectStatus(await admin.post(URL, payload), 400)
    })

    it('should return 400 when CCCD is invalid', async () => {
        expectStatus(await admin.post(URL, { ...payload, cccd: '123' }), 400)
    })

    it('should return 409 when CCCD is duplicated', async () => {
        expectStatus(await admin.post(URL, payload), 201)
        expectStatus(await admin.post(URL, { ...payload, email: 'b@example.com' }), 409)
    })

    it('should only list customers the user is assigned to', async () => {
        await createCustomer({ supportStaffIds: [pm.user._id] })
        await createCustomer()

        assert.equal(expectStatus(await pm.get(URL), 200).data.length, 1)
        assert.equal(expectStatus(await admin.get(URL), 200).data.length, 2)
    })

    it('should search customers', async () => {
        await createCustomer({ fullName: 'Công ty Biển Xanh' })
        await createCustomer()

        const body = expectStatus(await admin.get(`${URL}?q=Biển`), 200)
        assert.equal(body.data.length, 1)
    })

    it('should return 400 for an invalid type filter', async () => {
        expectStatus(await admin.get(`${URL}?customerType=abc`), 400)
    })

    it('should return support staff options grouped by role', async () => {
        const body = expectStatus(await pm.get(`${URL}/support-staff`), 200)
        assert.equal(body.data.pm.length, 1)
        assert.equal(body.data.sales.length, 1)
    })

    it('should return 404 for a customer outside the user scope', async () => {
        const customer = await createCustomer()
        expectStatus(await pm.get(`${URL}/${customer._id}`), 404)
        expectStatus(await admin.get(`${URL}/${customer._id}`), 200)
    })

    it('should update a customer', async () => {
        const customer = await createCustomer()
        const body = expectStatus(
            await admin.put(`${URL}/${customer._id}`, { fullName: 'Tên mới' }), 200
        )
        assert.equal(body.data.fullName, 'Tên mới')
    })

    it('should return 404 when updating a missing customer', async () => {
        expectStatus(await admin.put(`${URL}/${fakeId()}`, { fullName: 'X' }), 404)
    })

    it('should delete a customer', async () => {
        const customer = await createCustomer()
        expectStatus(await admin.delete(`${URL}/${customer._id}`), 200)
        assert.equal(await Customer.findById(customer._id), null)
    })

    it('should not allow pm to delete customers', async () => {
        const customer = await createCustomer({ supportStaffIds: [pm.user._id] })
        expectStatus(await pm.delete(`${URL}/${customer._id}`), 403)
    })

    it('should bulk delete customers', async () => {
        const a = await createCustomer()
        const b = await createCustomer()
        expectStatus(
            await admin.post(`${URL}/bulk-delete`, { ids: [String(a._id), String(b._id)] }), 200
        )
        assert.equal(await Customer.countDocuments(), 0)
    })
})
