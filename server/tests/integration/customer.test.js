import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Customer from '../../models/Customer.js'
import OtpChallenge from '../../models/OtpChallenge.js'
import Project from '../../models/Project.js'
import Session from '../../models/Session.js'
import User from '../../models/User.js'
import { generateChallengeToken, hashChallengeToken, hashOtp } from '../../utils/otp.js'
import {
    useTestDB, api, loginAs, createUser, createCustomer,
    expectStatus, fakeId,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/customers'

describe('Customer API', () => {
    useTestDB()

    let admin, pm, sales, payload

    beforeEach(async () => {
        admin = await loginAs('admin')
        pm = await loginAs('pm')
        sales = await createUser('sales')
        payload = {
            customerType: 'individual',
            fullName: 'Nguyễn Văn A',
            phone: '0901234567',
            email: 'a@example.com',
            cccd: '012345678901',
            supportStaffIds: [String(pm.user._id), String(sales._id)],
        }
    })

    it('should return 401 without access token', async () => {
        expectStatus(await api().get(URL), 401)
    })

    it('should return 403 for dev', async () => {
        const dev = await loginAs('dev')
        expectStatus(await dev.get(URL), 403)
    })

    it('should create a customer', async () => {
        const body = expectStatus(await pm.post(URL, payload), 201)
        assert.equal(body.data.fullName, payload.fullName)
        assert.equal(await Customer.countDocuments(), 1)
    })

    it('should return 400 when support staff is missing', async () => {
        delete payload.supportStaffIds
        expectStatus(await admin.post(URL, payload), 400)
    })

    it('should return 400 when CCCD is invalid', async () => {
        expectStatus(await admin.post(URL, { ...payload, cccd: '123' }), 400)
    })

    it('should return 409 when CCCD is duplicated', async () => {
        expectStatus(await admin.post(URL, payload), 201)
        expectStatus(await admin.post(URL, { ...payload, email: 'b@example.com' }), 409)
    })

    it('should only list customers the user is assigned to', async () => {
        await createCustomer({ supportStaffIds: [pm.user._id] })
        await createCustomer()

        assert.equal(expectStatus(await pm.get(URL), 200).data.length, 1)
        assert.equal(expectStatus(await admin.get(URL), 200).data.length, 2)
    })

    it('should search customers', async () => {
        await createCustomer({ fullName: 'Công ty Biển Xanh' })
        await createCustomer()

        const body = expectStatus(await admin.get(`${URL}?q=Biển`), 200)
        assert.equal(body.data.length, 1)
    })

    it('should return 400 for an invalid type filter', async () => {
        expectStatus(await admin.get(`${URL}?customerType=abc`), 400)
    })

    it('should return support staff options grouped by permissions without leaking permissions', async () => {
        const customLead = await createUser('dev', { permissions: ['project.lead'] })
        const customSupport = await createUser('dev', { permissions: ['customer.view'] })
        const plainDev = await createUser('dev')

        const body = expectStatus(await pm.get(`${URL}/support-staff`), 200)
        const pmIds = body.data.pm.map((u) => String(u._id))
        const salesIds = body.data.sales.map((u) => String(u._id))

        assert.ok(pmIds.includes(String(pm.user._id)))
        assert.ok(pmIds.includes(String(customLead._id)))
        assert.ok(salesIds.includes(String(sales._id)))
        assert.ok(salesIds.includes(String(customSupport._id)))
        assert.ok(!pmIds.includes(String(plainDev._id)))
        assert.ok(!salesIds.includes(String(plainDev._id)))
        assert.ok(body.data.pm.every((u) => u.permissions === undefined && u.supportRole === 'pm'))
        assert.ok(body.data.sales.every((u) => u.permissions === undefined && u.supportRole === 'sales'))

        // Tạo khách hàng bằng 2 tài khoản role dev nhưng đủ quyền (project.lead + customer.view)
        const created = expectStatus(
            await admin.post(URL, {
                customerType: 'individual',
                fullName: 'Khách Phân Quyền',
                phone: '0909999888',
                email: 'perm@example.com',
                cccd: '012345678902',
                supportStaffIds: [String(customLead._id), String(customSupport._id)],
            }),
            201
        ).data
        assert.ok(created.supportStaffIds.every((u) => u.permissions === undefined))
        assert.equal(
            created.supportStaffIds.find((u) => String(u._id) === String(customLead._id)).supportRole,
            'pm'
        )
        assert.equal(
            created.supportStaffIds.find((u) => String(u._id) === String(customSupport._id)).supportRole,
            'sales'
        )

        // Từ chối khi thiếu quyền hoặc trùng nhóm
        expectStatus(
            await admin.post(URL, {
                customerType: 'individual',
                fullName: 'Khách Lỗi',
                phone: '0909999887',
                email: 'bad@example.com',
                cccd: '012345678903',
                supportStaffIds: [String(customLead._id), String(plainDev._id)],
            }),
            400
        )
        expectStatus(
            await admin.post(URL, {
                customerType: 'individual',
                fullName: 'Khách Trùng Nhóm',
                phone: '0909999886',
                email: 'dup@example.com',
                cccd: '012345678904',
                supportStaffIds: [String(pm.user._id), String(customLead._id)],
            }),
            400
        )
    })

    it('should return 404 for a customer outside the user scope', async () => {
        const customer = await createCustomer()
        expectStatus(await pm.get(`${URL}/${customer._id}`), 404)
        expectStatus(await admin.get(`${URL}/${customer._id}`), 200)
    })

    it('should update a customer', async () => {
        const customer = await createCustomer()
        const body = expectStatus(
            await admin.put(`${URL}/${customer._id}`, { fullName: 'Tên mới' }), 200
        )
        assert.equal(body.data.fullName, 'Tên mới')
    })

    it('should return 404 when updating a missing customer', async () => {
        expectStatus(await admin.put(`${URL}/${fakeId()}`, { fullName: 'X' }), 404)
    })

    it('should delete a customer', async () => {
        const customer = await createCustomer()
        expectStatus(await admin.delete(`${URL}/${customer._id}`), 200)
        assert.equal(await Customer.findById(customer._id), null)
    })

    it('should not allow pm to delete customers', async () => {
        const customer = await createCustomer({ supportStaffIds: [pm.user._id] })
        expectStatus(await pm.delete(`${URL}/${customer._id}`), 403)
    })

    it('should bulk delete customers', async () => {
        const a = await createCustomer()
        const b = await createCustomer()
        expectStatus(
            await admin.post(`${URL}/bulk-delete`, { ids: [String(a._id), String(b._id)] }), 200
        )
        assert.equal(await Customer.countDocuments(), 0)
    })

    it('blocks non-account-manager from changing portal customer email, revokes session/OTP on email change, and checks GET /auth/users projection', async () => {
        const portalCust = await createCustomer({
            fullName: 'Khách Portal',
            email: 'old@example.com',
            supportStaffIds: [pm.user._id],
        })
        expectStatus(
            await admin.post(`${URL}/${portalCust._id}/portal-account`, {
                username: 'khach.email.guard',
                password: 'PortalPassword123!',
            }),
            201
        )
        await Customer.updateOne({ _id: portalCust._id }, { $set: { mustChangePassword: false } })
        expectStatus(
            await api().post('/api/v1/portal/auth/signin').send({
                username: 'khach.email.guard',
                password: 'PortalPassword123!',
            }),
            200
        )
        const tok = generateChallengeToken()
        const tHash = hashChallengeToken(tok)
        await OtpChallenge.create({
            userId: portalCust._id,
            principalType: 'customer',
            tokenHash: tHash,
            otpHash: hashOtp('123456', tHash),
            expiresAt: new Date(Date.now() + 60000),
            resendAvailableAt: new Date(Date.now() + 30000),
        })

        // M2: pm cannot change portal customer email
        expectStatus(
            await pm.put(`${URL}/${portalCust._id}`, { email: 'attacker@example.com' }),
            403
        )
        // Admin changing portal customer email succeeds and revokes sessions + OTP challenges
        expectStatus(
            await admin.put(`${URL}/${portalCust._id}`, { email: 'new@example.com' }),
            200
        )
        assert.equal(await Session.countDocuments({ userId: portalCust._id, principalType: 'customer' }), 0)
        assert.equal(await OtpChallenge.countDocuments({ userId: portalCust._id, principalType: 'customer' }), 0)

        // M3: bulkDeleteCustomers deletes clean customer and skips customer with project
        const clean = await createCustomer()
        const withProject = await createCustomer()
        await Project.create({
            projectName: 'keep-me.vn',
            customerId: withProject._id,
            leadId: pm.user._id,
            websiteDevFee: 0,
            status: 'ACTIVE',
            serviceItems: [],
        })
        const bulkRes = expectStatus(
            await admin.post(`${URL}/bulk-delete`, { ids: [String(clean._id), String(withProject._id)] }),
            200
        )
        assert.deepEqual(bulkRes.data.deletedIds, [String(clean._id)])
        assert.equal(bulkRes.data.failed.length, 1)
        assert.equal(await Customer.findById(clean._id), null)
        assert.ok(await Customer.findById(withProject._id))

        // LOW GET /auth/users: admin gets twoFactorEnabled; pm only gets minimal fields and cannot probe username/email
        await User.updateOne({ _id: sales._id }, { $set: { twoFactorEnabled: false } })
        const adminList = expectStatus(await admin.get('/api/v1/auth/users?all=true'), 200)
        const salesForAdmin = adminList.users.find((u) => String(u._id) === String(sales._id))
        assert.equal(salesForAdmin.twoFactorEnabled, false)

        const pmList = expectStatus(await pm.get('/api/v1/auth/users?all=true'), 200)
        const salesForPm = pmList.users.find((u) => String(u._id) === String(sales._id))
        assert.equal(salesForPm.displayName, sales.displayName)
        assert.equal('username' in salesForPm, false)
        assert.equal('email' in salesForPm, false)
        assert.equal('permissions' in salesForPm, false)
        assert.equal('twoFactorEnabled' in salesForPm, false)
        const pmSearchByEmail = expectStatus(
            await pm.get(`/api/v1/auth/users?q=${encodeURIComponent(sales.email)}`),
            200
        )
        assert.equal(pmSearchByEmail.users.length, 0)
    })
})
