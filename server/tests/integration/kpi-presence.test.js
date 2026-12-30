import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import KpiSnapshot from '../../models/KpiSnapshot.js'
import StaffPresence from '../../models/StaffPresence.js'
import { useTestDB, loginAs, expectStatus } from '../setup/apiHelpers.js'

const URL = '/api/v1/auth'
const HOUR = 60 * 60 * 1000
const range = (days = 7) =>
    `from=${new Date(Date.now() - days * 24 * HOUR).toISOString()}&to=${new Date(Date.now() + HOUR).toISOString()}`

const XLSX = /spreadsheetml/

describe('KPI & Presence API', () => {
    useTestDB()

    let admin, dev

    beforeEach(async () => {
        admin = await loginAs('admin')
        dev = await loginAs('dev')
    })

    it('should record a presence heartbeat', async () => {
        expectStatus(await dev.post(`${URL}/presence`, {}), 204)
        assert.equal(await StaffPresence.countDocuments({ userId: dev.user._id }), 1)
    })

    it('should return 403 for admin, who is not tracked', async () => {
        expectStatus(await admin.post(`${URL}/presence`, {}), 403)
    })

    it('should return presence periods of a staff member', async () => {
        const body = expectStatus(
            await admin.get(`${URL}/users/${dev.user._id}/presence?${range(1)}`), 200
        )
        assert.equal(body.periods.length, 1)
        expectStatus(await admin.get(`${URL}/users/${dev.user._id}/presence?${range(10)}`), 400)
    })

    it('should return own KPI and staff KPI', async () => {
        expectStatus(await dev.get(`${URL}/me/kpi?${range()}`), 200)
        expectStatus(await dev.get(`${URL}/me/kpi`), 400)
        expectStatus(await admin.get(`${URL}/users/${dev.user._id}/kpi?${range()}`), 200)
        expectStatus(await dev.get(`${URL}/users/${dev.user._id}/kpi?${range()}`), 403)
    })

    it('should return 400 for a role without KPI', async () => {
        const sales = await loginAs('sales')
        expectStatus(await admin.get(`${URL}/users/${sales.user._id}/kpi?${range()}`), 400)
    })

    it('should export KPI as xlsx', async () => {
        const urls = [
            [dev, `${URL}/me/kpi/export`],
            [admin, `${URL}/users/${dev.user._id}/kpi/export`],
            [admin, `${URL}/users/kpi/export`],
        ]
        for (const [session, url] of urls) {
            const response = await session.get(`${url}?${range()}`)
            assert.equal(response.status, 200)
            assert.match(response.headers['content-type'], XLSX)
        }
    })

    it('should close a past month and require a reason to recompute', async () => {
        const url = `${URL}/users/kpi/close`

        expectStatus(await admin.post(url, { month: 'abc' }), 400)
        expectStatus(await admin.post(url, { month: '2099-01' }), 400)
        expectStatus(await admin.post(url, { month: '2025-01' }), 200)
        assert.equal(await KpiSnapshot.countDocuments(), 1)
        expectStatus(await admin.post(url, { month: '2025-01' }), 400)
        expectStatus(await admin.post(url, { month: '2025-01', reason: 'Sửa số liệu' }), 200)
    })
})
