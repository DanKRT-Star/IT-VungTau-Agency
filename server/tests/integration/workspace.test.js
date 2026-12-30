import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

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
})
