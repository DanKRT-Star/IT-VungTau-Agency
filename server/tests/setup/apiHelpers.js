import { before, beforeEach, after } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import request from 'supertest'
import bcrypt from 'bcrypt'
import { MongoMemoryReplSet } from 'mongodb-memory-server'

import app from '../../app.js'
import User from '../../models/User.js'
import Customer from '../../models/Customer.js'
import Supporter from '../../models/Supporter.js'
import Vendor from '../../models/Vendor.js'
import Service from '../../models/Service.js'
import { getPresetPermissions } from '../../utils/permissions.js'
import { clearTestDB } from './testDatabase.js'

export const PASSWORD = 'TestPassword123!'
export const api = () => request(app)

// Khác testDatabase.js: dùng replica set vì nhiều API chạy MongoDB transaction
export const useTestDB = () => {
    let replSet

    before(async () => {
        process.env.NODE_ENV = 'test'
        process.env.OTP_ENABLED = 'false'
        process.env.ACCESS_TOKEN_SECRET = 'test-access-token-secret'

        replSet = await MongoMemoryReplSet.create({
            binary: { version: '8.0.23' },
            replSet: { count: 1 },
        })
        await mongoose.connect(replSet.getUri())

        // Tạo sẵn collection + index để unique index có hiệu lực ngay từ test đầu
        await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
    })

    beforeEach(async () => {
        await clearTestDB()
    })

    after(async () => {
        await mongoose.disconnect()
        await replSet?.stop()
    })
}

let sequence = 0
const next = () => ++sequence

export const createUser = async (role = 'dev', overrides = {}) => {
    const n = next()
    return User.create({
        username: `${role}${n}`,
        hashedPassword: await bcrypt.hash(PASSWORD, 4),
        email: `${role}${n}@example.com`,
        displayName: `${role.toUpperCase()} ${n}`,
        role,
        permissions: role === 'admin' ? undefined : getPresetPermissions(role),
        isActive: true,
        ...overrides,
    })
}

export const signIn = async (user, password = PASSWORD) => {
    const response = await api()
        .post('/api/v1/auth/signin')
        .send({ username: user.username, password })

    assert.equal(response.status, 200, response.body.message)

    const cookies = response.headers['set-cookie']
    const token = response.body.accessToken
    const auth = (req) => req.set('Authorization', `Bearer ${token}`)

    return {
        user,
        token,
        cookies,
        get: (url) => auth(api().get(url)),
        post: (url, body) => auth(api().post(url)).send(body),
        put: (url, body) => auth(api().put(url)).send(body),
        patch: (url, body) => auth(api().patch(url)).send(body),
        delete: (url, body) =>
            body === undefined ? auth(api().delete(url)) : auth(api().delete(url)).send(body),
    }
}

export const loginAs = async (role, overrides) => signIn(await createUser(role, overrides))

// Kiểm tra status, in message của server khi sai để dễ debug
export const expectStatus = (response, status) => {
    assert.equal(response.status, status, `HTTP ${response.status}: ${response.body?.message}`)
    return response.body
}

export const fakeId = () => new mongoose.Types.ObjectId().toString()

// ---------------- Dữ liệu mẫu ----------------

export const createCustomer = (overrides = {}) => {
    const n = next()
    return Customer.create({
        customerType: 'individual',
        fullName: `Khách hàng ${n}`,
        phone: `090${String(n).padStart(7, '0')}`,
        email: `customer${n}@example.com`,
        cccd: String(n).padStart(12, '0'),
        ...overrides,
    })
}

export const createSupporter = (role = 'pm', overrides = {}) => {
    const n = next()
    return Supporter.create({
        role,
        fullName: `Supporter ${n}`,
        phone: `091${String(n).padStart(7, '0')}`,
        ...overrides,
    })
}

export const createVendor = async (overrides = {}) => {
    const [pm, sales] = await Promise.all([createSupporter('pm'), createSupporter('sales')])
    const n = next()
    return Vendor.create({
        name: `Nhà cung cấp ${n}`,
        taxCode: String(n).padStart(10, '0'),
        supporterIds: [pm._id, sales._id],
        ...overrides,
    })
}

export const createService = async (overrides = {}) => {
    const vendor = await createVendor()
    const n = next()
    return Service.create({
        name: `Hosting ${n}`,
        code: `HOST${n}`,
        packages: [
            {
                vendorId: vendor._id,
                packageName: 'Basic',
                costPrice: 500000,
                sellingPrice: 1000000,
                vatRate: 8,
                unitPeriod: 'YEAR',
            },
        ],
        ...overrides,
    })
}

export const serviceItemOf = (service, extra = {}) => ({
    serviceId: String(service._id),
    vendorId: String(service.packages[0].vendorId),
    packageId: String(service.packages[0]._id),
    packageName: service.packages[0].packageName,
    duration: 1,
    ...extra,
})
