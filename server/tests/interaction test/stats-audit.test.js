import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import { useTestDB, loginAs, createSupporter, expectStatus } from '../setup/apiHelpers.js'

describe('Stats & Audit Log API', () => {
    useTestDB()

    let admin, dev

    beforeEach(async () => {
        admin = await loginAs('admin')
        dev = await loginAs('dev')
    })

    it('should return the overview with the correct scope', async () => {
        const pm = await loginAs('pm')
        const url = '/api/v1/stats/overview'

        assert.equal(expectStatus(await admin.get(url), 200).data.scope, 'ALL')
        assert.equal(expectStatus(await pm.get(url), 200).data.scope, 'OWN_PROJECTS')
        expectStatus(await dev.get(url), 403)
    })

    it('should return 400 for invalid stats parameters', async () => {
        const url = '/api/v1/stats/overview'
        expectStatus(await admin.get(`${url}?from=abc`), 400)
        expectStatus(await admin.get(`${url}?groupBy=abc`), 400)
    })

    it('should record and filter audit logs', async () => {
        const supporter = await createSupporter()
        expectStatus(await admin.delete(`/api/v1/supporters/${supporter._id}`), 200)

        const body = expectStatus(
            await admin.get('/api/v1/audit-logs?action=SUPPORTER_DELETE'), 200
        )
        assert.equal(body.data.length, 1)
        assert.equal(body.data[0].targetName, supporter.fullName)
    })

    it('should validate audit filters and permission', async () => {
        const url = '/api/v1/audit-logs'
        expectStatus(await admin.get(`${url}?outcome=abc`), 400)
        expectStatus(await admin.get(`${url}?actorId=abc`), 400)
        expectStatus(await admin.get(`${url}?from=2030-01-01&to=2020-01-01`), 400)
        expectStatus(await dev.get(url), 403)
    })
})
