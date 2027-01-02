import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Card from '../../models/Card.js'
import Workspace from '../../models/Workspace.js'
import WorkspaceMember from '../../models/WorkspaceMember.js'
import {
    useTestDB, loginAs, createUser, createCustomer, expectStatus,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/workspace'

describe('Workspace API', () => {
    useTestDB()

    let admin, pm, dev, workspaceId

    beforeEach(async () => {
        admin = await loginAs('admin')
        pm = await loginAs('pm')
        dev = await loginAs('dev')
        workspaceId = expectStatus(await pm.post(URL, { name: 'Team Web' }), 201).data._id
    })

    const addDev = async () => {
        const body = expectStatus(await pm.post(`${URL}/${workspaceId}/members`, {
            userId: String(dev.user._id),
        }), 201)
        return body.data.find((m) => String(m.user._id) === String(dev.user._id))
    }

    it('should return 400 for an empty name and 403 for dev', async () => {
        expectStatus(await pm.post(URL, { name: '  ' }), 400)
        expectStatus(await dev.post(URL, { name: 'X' }), 403)
    })

    it('should only show workspaces to their members', async () => {
        assert.equal(expectStatus(await pm.get(URL), 200).data.length, 1)
        assert.equal(expectStatus(await dev.get(`${URL}/boards`), 200).data.length, 0)
        expectStatus(await dev.get(`${URL}/${workspaceId}`), 404)
        expectStatus(await admin.get(`${URL}/${workspaceId}`), 200)
    })

    it('should update a workspace', async () => {
        const body = expectStatus(
            await pm.patch(`${URL}/${workspaceId}`, { name: 'Team Mobile' }), 200
        )
        assert.equal(body.data.name, 'Team Mobile')
    })

    it('should delete and bulk delete workspaces', async () => {
        const second = expectStatus(await pm.post(URL, { name: 'Tạm' }), 201).data._id

        expectStatus(await pm.delete(`${URL}/${workspaceId}`), 200)
        expectStatus(await pm.post(`${URL}/bulk-delete`, { ids: [second] }), 200)

        assert.equal(await Workspace.countDocuments({ archivedAt: null }), 0)
    })

    it('should link and unlink a project', async () => {
        const customer = await createCustomer({ supportStaffIds: [pm.user._id] })
        const project = expectStatus(await pm.post('/api/v1/projects', {
            customerId: String(customer._id), projectName: 'Link', websiteDevFee: 1000,
        }), 201).data
        const url = `${URL}/${workspaceId}/project`

        expectStatus(await pm.put(url, { projectId: project._id }), 200)
        expectStatus(await pm.post(URL, { name: 'Trùng', projectId: project._id }), 409)
        expectStatus(await pm.delete(url), 200)
        assert.equal((await Workspace.findById(workspaceId)).projectId, null)
    })

    it('should add, list, update and remove a member', async () => {
        const member = await addDev()
        const url = `${URL}/${workspaceId}/members`

        assert.equal(expectStatus(await dev.get(url), 200).data.length, 2)
        expectStatus(await pm.patch(`${url}/${member._id}`, { role: 'LEAD' }), 400)
        expectStatus(await pm.patch(`${url}/${member._id}`, { role: 'VIEWER' }), 200)
        expectStatus(await pm.delete(`${url}/${member._id}`), 200)
        assert.equal(await WorkspaceMember.countDocuments({ workspaceId }), 1)
    })

    it('should return 409 when member already exists', async () => {
        await addDev()
        expectStatus(await pm.post(`${URL}/${workspaceId}/members`, {
            userId: String(dev.user._id),
        }), 409)
    })

    it('should add members in bulk and report skipped ones', async () => {
        const other = await createUser('dev')
        const body = expectStatus(await pm.post(`${URL}/${workspaceId}/members/bulk`, {
            members: [{ userId: String(other._id) }, { userId: 'abc' }],
        }), 201)

        assert.equal(body.data.addedCount, 1)
        assert.equal(body.data.skipped.length, 1)
    })

    it('tracks projectLinkHistory without double-counting PM KPI (H13) and avoids overcounting concurrent addMembersBulk (M14)', async () => {
        const pmB = await loginAs('pm')
        const customer = await createCustomer({ supportStaffIds: [pm.user._id, pmB.user._id] })
        const projA = expectStatus(await admin.post('/api/v1/projects', {
            customerId: String(customer._id), projectName: 'Proj A', leadId: String(pm.user._id), websiteDevFee: 0,
        }), 201).data
        const projB = expectStatus(await admin.post('/api/v1/projects', {
            customerId: String(customer._id), projectName: 'Proj B', leadId: String(pmB.user._id), websiteDevFee: 0,
        }), 201).data

        // Liên kết A -> hoàn thành 1 thẻ dưới A -> đổi sang B -> hoàn thành 1 thẻ dưới B
        expectStatus(await admin.put(`${URL}/${workspaceId}/project`, { projectId: projA._id }), 200)
        const board = expectStatus(await admin.get(`${URL}/${workspaceId}/board`), 200).data
        const doneCol = board.columns.find((c) => c.isDone)
        const tStart = new Date(Date.now() - 60_000)

        const cardA = expectStatus(await admin.post(`${URL}/${workspaceId}/board/cards`, {
            columnId: doneCol._id, title: 'Card under A',
        }), 201).data
        await new Promise((r) => setTimeout(r, 20))
        expectStatus(await admin.put(`${URL}/${workspaceId}/project`, { projectId: projB._id }), 200)
        await new Promise((r) => setTimeout(r, 20))
        const cardB = expectStatus(await admin.post(`${URL}/${workspaceId}/board/cards`, {
            columnId: doneCol._id, title: 'Card under B',
        }), 201).data
        assert.ok(cardA._id && cardB._id)

        const from = tStart.toISOString()
        const to = new Date(Date.now() + 60_000).toISOString()
        const kpiA = expectStatus(await admin.get(`/api/v1/auth/users/${pm.user._id}/kpi?from=${from}&to=${to}`), 200).data
        const kpiB = expectStatus(await admin.get(`/api/v1/auth/users/${pmB.user._id}/kpi?from=${from}&to=${to}`), 200).data
        const wsCardsDone = (kpi) =>
            kpi.sections?.find((s) => s.key === 'workspace')?.metrics?.teamCardsDone ??
            kpi.metrics?.teamCardsDone
        assert.equal(wsCardsDone(kpiA), 1)
        assert.equal(wsCardsDone(kpiB), 1)

        // Gỡ liên kết rồi xóa workspace có thẻ hoàn thành -> giữ nguyên formerProjectId (không ghi đè null)
        expectStatus(await admin.delete(`${URL}/${workspaceId}/project`), 200)
        expectStatus(await admin.delete(`${URL}/${workspaceId}`), 200)
        const archivedWs = await Workspace.findById(workspaceId).lean()
        assert.ok(archivedWs.archivedAt)
        assert.equal(String(archivedWs.formerProjectId), String(projB._id))
        assert.equal(await Card.countDocuments({ workspaceId }).setOptions({ withArchived: true }), 2)

        // M14: addMembersBulk song song cùng user -> tổng addedCount qua 2 request phải đúng bằng 1
        const ws2 = expectStatus(await pm.post(URL, { name: 'Bulk race' }), 201).data._id
        const newDev = await createUser('dev')
        const [r1, r2] = await Promise.all([
            pm.post(`${URL}/${ws2}/members/bulk`, { members: [{ userId: String(newDev._id) }] }),
            pm.post(`${URL}/${ws2}/members/bulk`, { members: [{ userId: String(newDev._id) }] }),
        ])
        assert.deepEqual([r1.status, r2.status].sort((a, b) => a - b), [200, 201])
        assert.equal(r1.body.data.addedCount + r2.body.data.addedCount, 1)
    })
})
