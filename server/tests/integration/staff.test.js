import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import User from '../../models/User.js'
import Customer from '../../models/Customer.js'
import Session from '../../models/Session.js'
import {
    useTestDB, api, loginAs, createUser, createCustomer, signIn, expectStatus, PASSWORD,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/auth'
const NEW_PASSWORD = 'NewPassword456!'

describe('Staff account & profile API', () => {
    useTestDB()

    let admin
    const payload = {
        username: 'newstaff',
        password: PASSWORD,
        email: 'newstaff@example.com',
        displayName: 'Nhân viên mới',
        role: 'dev',
    }

    beforeEach(async () => {
        admin = await loginAs('admin')
    })

    it('should create a staff account without exposing the password', async () => {
        const body = expectStatus(await admin.post(`${URL}/users`, payload), 201)
        assert.equal(body.user.username, 'newstaff')
        assert.equal(body.user.hashedPassword, undefined)
    })

    it('should validate staff account input', async () => {
        expectStatus(await admin.post(`${URL}/users`, {}), 400)
        expectStatus(await admin.post(`${URL}/users`, { ...payload, password: '1' }), 400)
        expectStatus(await admin.post(`${URL}/users`, { ...payload, role: 'admin' }), 400)
        expectStatus(await admin.post(`${URL}/users`, { ...payload, permissions: ['x'] }), 400)
    })

    it('should return 409 when username is taken', async () => {
        expectStatus(await admin.post(`${URL}/users`, payload), 201)
        expectStatus(await admin.post(`${URL}/users`, payload), 409)
    })

    it('should not allow granting permissions the actor does not have', async () => {
        const manager = await loginAs('dev', { permissions: ['staff.manage'] })
        expectStatus(await manager.post(`${URL}/users`, {
            ...payload, permissions: ['audit.view'],
        }), 403)
    })

    it('should return 403 for dev on staff management', async () => {
        const dev = await loginAs('dev')
        expectStatus(await dev.get(`${URL}/users`), 403)
        expectStatus(await dev.get(`${URL}/permissions`), 403)
    })

    it('should list staff and the permission catalog', async () => {
        await createUser('dev')
        assert.equal(expectStatus(await admin.get(`${URL}/users`), 200).users.length, 1)
        expectStatus(await admin.get(`${URL}/permissions`), 200)
    })

    it('should update and deactivate a staff account', async () => {
        const dev = await loginAs('dev')
        const url = `${URL}/users/${dev.user._id}`

        const updated = expectStatus(await admin.patch(url, { displayName: 'Tên mới' }), 200)
        assert.equal(updated.user.displayName, 'Tên mới')
        expectStatus(await admin.patch(url, { username: 'x' }), 400)

        expectStatus(await admin.delete(url), 200)
        assert.equal((await User.findById(dev.user._id)).isActive, false)
        assert.equal(await Session.countDocuments({ userId: dev.user._id }), 0)
    })

    it('should reset a staff password and revoke their sessions', async () => {
        const dev = await loginAs('dev')

        expectStatus(await admin.post(`${URL}/users/${dev.user._id}/password`, {
            newPassword: NEW_PASSWORD,
        }), 200)

        expectStatus(await dev.get(`${URL}/me`), 401)
        await signIn(dev.user, NEW_PASSWORD)
    })

    it('should change own password and keep only the current session', async () => {
        const user = await createUser('dev')
        const current = await signIn(user)
        const other = await signIn(user)
        const url = `${URL}/change-password`

        expectStatus(await current.post(url, {
            currentPassword: 'wrong-password', newPassword: NEW_PASSWORD,
        }), 400)
        expectStatus(await current.post(url, {
            currentPassword: PASSWORD, newPassword: NEW_PASSWORD,
        }).set('Cookie', current.cookies), 200)

        expectStatus(await current.get(`${URL}/me`), 200)
        expectStatus(await other.get(`${URL}/me`), 401)
        expectStatus(await api().post(`${URL}/signin`).send({
            username: user.username, password: PASSWORD,
        }), 401)
    })

    it('guards permission changes instead of role title for assigned customer support staff', async () => {
        const lead = await createUser('pm')
        const support = await createUser('sales')
        await createCustomer({ supportStaffIds: [lead._id, support._id] })

        // Đổi chức danh role nhưng giữ nguyên quyền -> được phép
        expectStatus(await admin.patch(`${URL}/users/${lead._id}`, { role: 'dev' }), 200)
        // Gỡ project.lead (từ pm -> null hoặc sales) khi đang phụ trách khách hàng -> 409
        expectStatus(
            await admin.patch(`${URL}/users/${lead._id}`, { permissions: ['customer.view'] }),
            409
        )
        // Gỡ customer.view của nhân viên hỗ trợ đang phụ trách khách hàng -> 409
        expectStatus(
            await admin.patch(`${URL}/users/${support._id}`, { permissions: ['ticket.view'] }),
            409
        )
        // Thêm project.lead cho nhân viên hỗ trợ đang phụ trách khách hàng (đổi nhóm sales -> pm) -> 409
        expectStatus(
            await admin.patch(`${URL}/users/${support._id}`, {
                permissions: [...support.permissions, 'project.lead'],
            }),
            409
        )
    })
})
