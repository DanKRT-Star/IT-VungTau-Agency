import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Supporter from '../../models/Supporter.js'
import {
    useTestDB, loginAs, createSupporter, createVendor, expectStatus, fakeId,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/supporters'
const payload = { role: 'pm', fullName: 'Trần B', phone: '0912345678' }

describe('Supporter API', () => {
    useTestDB()

    let admin

    beforeEach(async () => {
        admin = await loginAs('admin')
    })

    it('should return 403 for dev', async () => {
        const dev = await loginAs('dev')
        expectStatus(await dev.get(URL), 403)
    })

    it('should create a supporter', async () => {
        const body = expectStatus(await admin.post(URL, payload), 201)
        assert.equal(body.data.fullName, payload.fullName)
    })

    it('should return 400 when role is missing or invalid', async () => {
        expectStatus(await admin.post(URL, { ...payload, role: undefined }), 400)
        expectStatus(await admin.post(URL, { ...payload, role: 'dev' }), 400)
    })

    it('should return 400 when email is invalid', async () => {
        expectStatus(await admin.post(URL, { ...payload, email: 'abc' }), 400)
    })

    it('should list and filter supporters by role', async () => {
        await createSupporter('pm')
        await createSupporter('sales')

        const body = expectStatus(await admin.get(`${URL}?role=sales`), 200)
        assert.equal(body.data.length, 1)
    })

    it('should update a supporter', async () => {
        const supporter = await createSupporter()
        const body = expectStatus(
            await admin.put(`${URL}/${supporter._id}`, { fullName: 'Đổi tên' }), 200
        )
        assert.equal(body.data.fullName, 'Đổi tên')
    })

    it('should return 404 when updating a missing supporter', async () => {
        expectStatus(await admin.put(`${URL}/${fakeId()}`, { fullName: 'X' }), 404)
    })

    it('should delete an unassigned supporter', async () => {
        const supporter = await createSupporter()
        expectStatus(await admin.delete(`${URL}/${supporter._id}`), 200)
        assert.equal(await Supporter.countDocuments(), 0)
    })

    it('should return 409 for role change or delete while assigned to a vendor', async () => {
        const vendor = await createVendor()
        const id = vendor.supporterIds[0]

        expectStatus(await admin.put(`${URL}/${id}`, { role: 'sales' }), 409)
        expectStatus(await admin.delete(`${URL}/${id}`), 409)
    })

    it('should bulk delete only unassigned supporters', async () => {
        const vendor = await createVendor()
        const free = await createSupporter()

        expectStatus(await admin.post(`${URL}/bulk-delete`, {
            ids: [String(free._id), String(vendor.supporterIds[0])],
        }), 200)

        assert.equal(await Supporter.findById(free._id), null)
        assert.ok(await Supporter.findById(vendor.supporterIds[0]))
    })
})
