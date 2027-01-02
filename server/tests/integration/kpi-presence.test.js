import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import KpiSnapshot from '../../models/KpiSnapshot.js'
import StaffPresence from '../../models/StaffPresence.js'
import User from '../../models/User.js'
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

    it('should compute permission-based modular KPI for sales and distinguish invoice.view vs invoice.update_payment', async () => {
        const sales = await loginAs('sales')
        const salesKpi = expectStatus(await admin.get(`${URL}/users/${sales.user._id}/kpi?${range()}`), 200).data
        assert.equal(salesKpi.schemaVersion, 2)
        const salesKeys = salesKpi.sections.map((s) => s.key)
        assert.equal(salesKeys.includes('attendance'), true)
        assert.equal(salesKeys.includes('ticket'), true)
        assert.equal(salesKeys.includes('customer'), true)
        assert.equal(salesKeys.includes('invoice'), false)
        assert.equal(salesKeys.includes('project'), false)

        const viewer = await loginAs('sales', { permissions: ['kpi.view_own', 'invoice.view'] })
        const viewerKpi = expectStatus(await admin.get(`${URL}/users/${viewer.user._id}/kpi?${range()}`), 200).data
        const viewerInv = viewerKpi.sections.find((s) => s.key === 'invoice')
        assert.ok(viewerInv)
        assert.equal(viewerInv.mode, 'monitor')
        assert.equal(viewerInv.components.some((c) => c.key === 'invoiceReconciliation'), false)

        const approver = await loginAs('sales', { permissions: ['kpi.view_own', 'invoice.view', 'invoice.update_payment'] })
        const approverKpi = expectStatus(await admin.get(`${URL}/users/${approver.user._id}/kpi?${range()}`), 200).data
        const approverInv = approverKpi.sections.find((s) => s.key === 'invoice')
        assert.ok(approverInv)
        assert.equal(approverInv.mode, 'action')
        assert.equal(approverInv.components.some((c) => c.key === 'invoiceReconciliation'), true)
    })

    it('should let admin read and update KPI weights and reject invalid or unauthorized updates', async () => {
        const config = expectStatus(await admin.get(`${URL}/kpi-config`), 200).data
        assert.equal(config.catalog.length, 8)

        expectStatus(await dev.get(`${URL}/kpi-config`), 403)
        expectStatus(await dev.put(`${URL}/kpi-config`, { weights: { executionDelivery: 50 } }), 403)

        const pm = await loginAs('pm', { permissions: ['kpi.view_all', 'kpi.view_own'] })
        expectStatus(await pm.get(`${URL}/kpi-config`), 200)
        expectStatus(await pm.put(`${URL}/kpi-config`, { weights: { executionDelivery: 50 } }), 403)

        expectStatus(await admin.put(`${URL}/kpi-config`, { weights: { unknownKey: 10 } }), 400)
        expectStatus(await admin.put(`${URL}/kpi-config`, { weights: { executionDelivery: 150 } }), 400)
        expectStatus(
            await admin.put(`${URL}/kpi-config`, {
                weights: { executionDelivery: 55 },
                targets: { devHoursPerDay: 99 },
            }),
            400
        )

        const updated = expectStatus(
            await admin.put(`${URL}/kpi-config`, {
                weights: { ...config.weights, executionDelivery: 65, ticketResolution: 25 },
                targets: { ...config.targets, staleTicketDays: 5 },
            }),
            200
        ).data
        assert.equal(updated.weights.executionDelivery, 65)
        assert.equal(updated.weights.ticketResolution, 25)
        assert.equal(updated.targets.staleTicketDays, 5)

        const devKpi = expectStatus(await admin.get(`${URL}/users/${dev.user._id}/kpi?${range()}`), 200).data
        const delivery = devKpi.components.find((c) => c.key === 'executionDelivery')
        assert.equal(delivery.weight, 65)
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

    it('includes deactivated staff with activity when closing a month (M14) and handles presence timeout heartbeat', async () => {
        const departedDev = await loginAs('dev')
        const jan2025 = new Date('2025-01-10T03:00:00.000Z')
        await StaffPresence.create({
            userId: departedDev.user._id,
            authSessionId: new StaffPresence()._id,
            startedAt: jan2025,
            lastActivityAt: new Date(jan2025.getTime() + 10 * 60 * 1000),
            endedAt: new Date(jan2025.getTime() + 10 * 60 * 1000),
            endReason: 'logout',
        })
        await User.updateOne({ _id: departedDev.user._id }, { $set: { isActive: false } })

        const res = expectStatus(await admin.post(`${URL}/users/kpi/close`, { month: '2025-01' }), 200)
        assert.ok(res.data.count >= 2)
        const snap = await KpiSnapshot.findOne({ userId: departedDev.user._id }).lean()
        assert.ok(snap)

        // Timeout branch completes cleanly without 500
        expectStatus(await dev.post(`${URL}/presence`, {}), 204)
        await StaffPresence.updateOne(
            { userId: dev.user._id },
            { $set: { lastActivityAt: new Date(Date.now() - 10 * 60 * 1000) } }
        )
        expectStatus(await dev.post(`${URL}/presence`, {}), 204)
        assert.equal(await StaffPresence.countDocuments({ userId: dev.user._id }), 2)
    })
})
