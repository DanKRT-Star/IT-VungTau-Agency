import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Vendor from '../../models/Vendor.js'
import {
    useTestDB, loginAs, createSupporter, createVendor, createService,
    expectStatus, fakeId,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/vendors'

describe('Vendor API', () => {
    useTestDB()

    let admin, payload

    beforeEach(async () => {
        admin = await loginAs('admin')
        const pm = await createSupporter('pm')
        const sales = await createSupporter('sales')
        payload = {
            name: 'Công ty Hosting',
            taxCode: '0312345678',
            supporterIds: [String(pm._id), String(sales._id)],
        }
    })

    it('should return 403 for dev', async () => {
        const dev = await loginAs('dev')
        expectStatus(await dev.get(URL), 403)
    })

    it('should create a vendor', async () => {
        const body = expectStatus(await admin.post(URL, payload), 201)
        assert.equal(body.data.supporterIds.length, 2)
    })

    it('should return 400 when not exactly 1 PM and 1 sales supporter', async () => {
        expectStatus(
            await admin.post(URL, { ...payload, supporterIds: [payload.supporterIds[0]] }), 400
        )
    })

    it('should return 409 when tax code is duplicated', async () => {
        expectStatus(await admin.post(URL, payload), 201)
        expectStatus(await admin.post(URL, payload), 409)
    })

    it('should list and get a vendor', async () => {
        const vendor = await createVendor()

        assert.equal(expectStatus(await admin.get(URL), 200).data.length, 1)
        expectStatus(await admin.get(`${URL}/${vendor._id}`), 200)
        expectStatus(await admin.get(`${URL}/${fakeId()}`), 404)
    })

    it('should update a vendor', async () => {
        const vendor = await createVendor()
        const body = expectStatus(await admin.put(`${URL}/${vendor._id}`, { name: 'Tên mới' }), 200)
        assert.equal(body.data.name, 'Tên mới')
    })

    it('should delete an unused vendor', async () => {
        const vendor = await createVendor()
        expectStatus(await admin.delete(`${URL}/${vendor._id}`), 200)
        assert.equal(await Vendor.countDocuments(), 0)
    })

    it('should return 409 when vendor is used by a service package', async () => {
        const service = await createService()
        expectStatus(await admin.delete(`${URL}/${service.packages[0].vendorId}`), 409)
    })

    it('should bulk delete unused vendors', async () => {
        const vendor = await createVendor()
        expectStatus(await admin.post(`${URL}/bulk-delete`, { ids: [String(vendor._id)] }), 200)
        assert.equal(await Vendor.countDocuments(), 0)
    })
})
