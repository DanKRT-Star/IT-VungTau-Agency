import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Service from '../../models/Service.js'
import {
    useTestDB, loginAs, createService, createVendor, expectStatus,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/services'

describe('Service API', () => {
    useTestDB()

    let admin, vendor, newPackage

    beforeEach(async () => {
        admin = await loginAs('admin')
        vendor = await createVendor()
        newPackage = {
            vendorId: String(vendor._id),
            packageName: 'Pro',
            costPrice: 100,
            sellingPrice: 200,
        }
    })

    it('should return 403 for dev', async () => {
        const dev = await loginAs('dev')
        expectStatus(await dev.get(URL), 403)
    })

    it('should create a service', async () => {
        const body = expectStatus(
            await admin.post(URL, { name: 'Tên miền', code: 'domain', packages: [newPackage] }), 201
        )
        assert.equal(body.data.code, 'DOMAIN')
        assert.equal(body.data.packages.length, 1)
    })

    it('should return 409 when code is duplicated', async () => {
        const service = await createService()
        expectStatus(await admin.post(URL, { name: 'Khác', code: service.code }), 409)
    })

    it('should list services and packages', async () => {
        await createService()

        assert.equal(expectStatus(await admin.get(URL), 200).data.length, 1)
        assert.equal(expectStatus(await admin.get(`${URL}/packages`), 200).data.length, 1)
        expectStatus(await admin.get(`${URL}/packages?unitPeriod=DAY`), 400)
    })

    it('should update and delete a service', async () => {
        const service = await createService()

        const body = expectStatus(await admin.put(`${URL}/${service._id}`, { name: 'Mới' }), 200)
        assert.equal(body.data.name, 'Mới')

        expectStatus(await admin.delete(`${URL}/${service._id}`), 200)
        assert.equal(await Service.countDocuments(), 0)
    })

    it('should add, update and remove a package', async () => {
        const service = await createService()

        const added = expectStatus(
            await admin.post(`${URL}/${service._id}/packages`, newPackage), 201
        )
        const packageId = added.data.packages[1]._id
        const packageUrl = `${URL}/${service._id}/packages/${packageId}`

        expectStatus(await admin.put(packageUrl, { sellingPrice: 300 }), 200)
        const removed = expectStatus(await admin.delete(packageUrl), 200)
        assert.equal(removed.data.packages.length, 1)
    })

    it('should return 409 when package is duplicated', async () => {
        const service = await createService()
        expectStatus(await admin.post(`${URL}/${service._id}/packages`, newPackage), 201)
        expectStatus(await admin.post(`${URL}/${service._id}/packages`, newPackage), 409)
    })

    it('should bulk delete packages', async () => {
        const service = await createService()
        expectStatus(await admin.post(`${URL}/packages/bulk-delete`, {
            items: [{
                serviceId: String(service._id),
                packageId: String(service.packages[0]._id),
            }],
        }), 200)

        assert.equal((await Service.findById(service._id)).packages.length, 0)
    })
})
