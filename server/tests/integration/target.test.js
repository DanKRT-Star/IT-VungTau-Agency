import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import RecurringTarget from '../../models/RecurringTarget.js'
import TargetLog from '../../models/TargetLog.js'
import { previousPeriodKey } from '../../domain/targetPeriod.js'
import { useTestDB, loginAs, expectStatus } from '../setup/apiHelpers.js'

const URL = '/api/v1/workspace/targets'

describe('Recurring Target API', () => {
    useTestDB()

    let pm, dev, target

    beforeEach(async () => {
        pm = await loginAs('pm')
        dev = await loginAs('dev')
        target = expectStatus(await pm.post(URL, {
            title: 'Viết bài blog',
            targetCount: 4,
            frequency: 'WEEKLY',
            assignees: [String(dev.user._id)],
        }), 201).data
    })

    const submit = async (body = { quantity: 2 }) =>
        expectStatus(await dev.post(`${URL}/${target._id}/logs`, body), 201).data

    it('should return 403 when dev creates a target', async () => {
        expectStatus(await dev.post(URL, {}), 403)
    })

    it('should return 400 when required fields are missing', async () => {
        expectStatus(await pm.post(URL, { title: 'X' }), 400)
    })

    it('should report progress after submitting a log', async () => {
        await submit()
        const body = expectStatus(await dev.get(`${URL}?frequency=WEEKLY`), 200)

        assert.equal(body.data.items[0].completedCount, 2)
        assert.equal(body.data.items[0].percentage, 50)
    })

    it('should reject invalid quantity and users outside the target', async () => {
        const url = `${URL}/${target._id}/logs`
        const outsider = await loginAs('dev')

        expectStatus(await dev.post(url, { quantity: 0 }), 400)
        expectStatus(await outsider.post(url, { quantity: 1 }), 403)
    })

    it('should list staff only for target managers', async () => {
        assert.ok(expectStatus(await pm.get(`${URL}/staff`), 200).data.length >= 2)
        assert.equal(expectStatus(await dev.get(`${URL}/staff`), 200).data.length, 0)
    })

    it('should update a target', async () => {
        const body = expectStatus(await pm.patch(`${URL}/${target._id}`, { targetCount: 10 }), 200)
        assert.equal(body.data.targetCount, 10)
    })

    it('should delete a log', async () => {
        const log = await submit()
        expectStatus(await dev.delete(`${URL}/${target._id}/logs/${log._id}`), 200)
        assert.equal(await TargetLog.countDocuments(), 0)
    })

    it('should soft delete a target', async () => {
        expectStatus(await pm.delete(`${URL}/${target._id}`), 200)
        assert.equal((await RecurringTarget.findById(target._id)).isActive, false)
    })

    it('should bulk delete targets', async () => {
        expectStatus(await pm.post(`${URL}/bulk-delete`, { ids: [target._id] }), 200)
        assert.equal((await RecurringTarget.findById(target._id)).isActive, false)
    })

    it('preserves locked previous-period targetCount after deleting and resubmitting log (M14)', async () => {
        const prevKey = previousPeriodKey('WEEKLY')
        await RecurringTarget.updateOne(
            { _id: target._id },
            { $set: { startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } }
        )
        const oldLog = expectStatus(
            await dev.post(`${URL}/${target._id}/logs`, { periodKey: prevKey, quantity: 2 }),
            201
        ).data
        assert.equal(oldLog.targetCount, 4)

        expectStatus(await pm.patch(`${URL}/${target._id}`, { targetCount: 10 }), 200)
        expectStatus(await dev.delete(`${URL}/${target._id}/logs/${oldLog._id}`), 200)

        const resubmitted = expectStatus(
            await dev.post(`${URL}/${target._id}/logs`, { periodKey: prevKey, quantity: 1 }),
            201
        ).data
        assert.equal(resubmitted.targetCount, 4)
    })
})
