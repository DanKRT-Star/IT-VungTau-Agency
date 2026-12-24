import {
    describe,
    it,
    before,
    after,
    beforeEach,
} from 'node:test'

import {
    REFRESH_GRACE_MS,
    hashRefreshToken,
} from '../../utils/refreshToken.js'

import assert from 'node:assert/strict'
import request from 'supertest'
import bcrypt from 'bcrypt'

import app from '../../app.js'
import User from '../../models/User.js'
import Session from '../../models/Session.js'

import {
    connectTestDB,
    clearTestDB,
    disconnectTestDB,
} from '../setup/testDatabase.js'

describe('Authentication API', () => {

    const testUser = {
        username: 'testuser',
        password: 'TestPassword123!',
        email: 'testuser@example.com',
        displayName: 'Test User',
        role: 'dev',
        isActive: true,
    }

    // Kết nối database trước khi chạy test
    before(async () => {
        process.env.NODE_ENV = 'test'
        process.env.OTP_ENABLED = 'false'
        process.env.ACCESS_TOKEN_SECRET = 'test-access-token-secret'

        await connectTestDB()
    })

    // Chuẩn bị dữ liệu trước mỗi test
    beforeEach(async () => {
        await clearTestDB()

        const hashedPassword = await bcrypt.hash(
            testUser.password,
            10
        )

        await User.create({
            username: testUser.username,
            hashedPassword,
            email: testUser.email,
            displayName: testUser.displayName,
            role: testUser.role,
            isActive: testUser.isActive,
        })
    })

    // Ngắt kết nối database sau khi hoàn thành
    after(async () => {
        await disconnectTestDB()
    })

    // ========================================
    // SIGN IN TESTS
    // ========================================

    it('should return 400 when username is missing', async () => {
        const response = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                password: testUser.password,
            })

        assert.equal(response.status, 400)
    })

    it('should return 400 when password is missing', async () => {
        const response = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
            })

        assert.equal(response.status, 400)
    })

    it('should return 401 when username does not exist', async () => {
        const response = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: 'unknownuser',
                password: testUser.password,
            })

        assert.equal(response.status, 401)
    })

    it('should return 401 when password is incorrect', async () => {
        const response = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: 'WrongPassword123!',
            })

        assert.equal(response.status, 401)
    })

    it('should return 403 when account is inactive', async () => {
        await User.updateOne(
            { username: testUser.username },
            { isActive: false }
        )

        const response = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(response.status, 403)
    })

    it('should return 200 and access token when sign in successfully', async () => {
        const response = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(response.status, 200)

        assert.ok(response.body.accessToken)

        assert.equal(
            response.body.user.username,
            testUser.username
        )

        assert.equal(
            response.body.user.role,
            testUser.role
        )

        // Không được trả password hash về client
        assert.equal(
            response.body.user.hashedPassword,
            undefined
        )

        // Kiểm tra session được tạo trong database
        const session = await Session.findOne({
            userId: response.body.user._id,
        })

        assert.ok(session)
    })

    // ========================================
    // ACCESS TOKEN TESTS
    // ========================================

    it('should return 200 when access token is valid', async () => {
        // 1. Đăng nhập
        const loginResponse = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(loginResponse.status, 200)

        const accessToken = loginResponse.body.accessToken

        assert.ok(accessToken)

        // 2. Truy cập API được bảo vệ
        const response = await request(app)
            .get('/api/v1/auth/me')
            .set('Authorization', `Bearer ${accessToken}`)

        assert.equal(response.status, 200)
    })

    it('should return 401 when access token is invalid', async () => {
        const response = await request(app)
            .get('/api/v1/auth/me')
            .set('Authorization', 'Bearer invalid-token')

        assert.equal(response.status, 401)
    })

    it('should return 401 when access token is missing', async () => {
        const response = await request(app)
            .get('/api/v1/auth/me')

        assert.equal(response.status, 401)
    })

    // ========================================
    // REFRESH TOKEN TESTS
    // ========================================
    it('should return a new access token when refresh token is valid', async () => {
        const loginResponse = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(loginResponse.status, 200)

        const cookies = loginResponse.headers['set-cookie']

        assert.ok(cookies)

        const response = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', cookies)

        assert.equal(response.status, 200)

        assert.ok(response.body.accessToken)

        // Kiểm tra access token mới có sử dụng được không
        const meResponse = await request(app)
            .get('/api/v1/auth/me')
            .set('Authorization', `Bearer ${response.body.accessToken}`)

        assert.equal(meResponse.status, 200)
    })

    it('should return 401 when refresh token is missing', async () => {
        const response = await request(app)
            .post('/api/v1/auth/refresh')

        assert.equal(response.status, 401)
    })

    it('should return 403 when refresh token is invalid', async () => {
        const response = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', 'refreshToken=invalid-token')

        assert.equal(response.status, 403)
    })

    it('should reject refresh token after sign out', async () => {
        // 1. Đăng nhập
        const loginResponse = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(loginResponse.status, 200)

        const cookies = loginResponse.headers['set-cookie']

        assert.ok(cookies)

        // 2. Đăng xuất
        const logoutResponse = await request(app)
            .post('/api/v1/auth/signout')
            .set('Cookie', cookies)

        assert.equal(logoutResponse.status, 204)

        // 3. Sử dụng lại refresh token cũ
        const response = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', cookies)

        assert.equal(response.status, 403)
    })

    it('should reject old refresh token after grace period', async () => {
        // 1. Đăng nhập
        const loginResponse = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(loginResponse.status, 200)

        const oldCookies = loginResponse.headers['set-cookie']

        assert.ok(oldCookies)

        // 2. Refresh token lần đầu
        const refreshResponse = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', oldCookies)

        assert.equal(refreshResponse.status, 200)

        const newCookies = refreshResponse.headers['set-cookie']

        assert.ok(newCookies)

        // 3. Kiểm tra token đã được rotation
        assert.notEqual(
            newCookies[0].split(';')[0],
            oldCookies[0].split(';')[0]
        )

        // 4. Giả lập Grace Period đã hết
        const session = await Session.findOne({
            userId: loginResponse.body.user._id,
        })

        assert.ok(session)

        await Session.updateOne(
            { _id: session._id },
            {
                $set: {
                    rotatedAt: new Date(
                        Date.now() - REFRESH_GRACE_MS - 1000
                    ),
                },
            }
        )

        // 5. Sử dụng lại refresh token cũ
        const response = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', oldCookies)

        assert.equal(response.status, 403)

        // 6. Kiểm tra session đã bị thu hồi
        const revokedSession = await Session.findById(session._id)

        assert.equal(revokedSession, null)
    })

    it('should accept old refresh token within grace period', async () => {
        // 1. Đăng nhập
        const loginResponse = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(loginResponse.status, 200)

        const oldCookies = loginResponse.headers['set-cookie']

        assert.ok(oldCookies)

        // 2. Refresh lần đầu để rotation
        const refreshResponse = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', oldCookies)

        assert.equal(refreshResponse.status, 200)

        // 3. Sử dụng lại token cũ trong Grace Period
        const response = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', oldCookies)

        assert.equal(response.status, 200)

        assert.ok(response.body.accessToken)

        // 4. Kiểm tra session vẫn tồn tại
        const session = await Session.findOne({
            userId: loginResponse.body.user._id,
        })

        assert.ok(session)
    })

    it('should return 403 when refresh session is expired', async () => {
        // 1. Đăng nhập
        const loginResponse = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(loginResponse.status, 200)

        const cookies = loginResponse.headers['set-cookie']

        assert.ok(cookies)

        // 2. Lấy session hiện tại
        const session = await Session.findOne({
            userId: loginResponse.body.user._id,
        })

        assert.ok(session)

        // 3. Giả lập session hết hạn
        await Session.updateOne(
            { _id: session._id },
            {
                $set: {
                    expiresAt: new Date(Date.now() - 1000),
                },
            }
        )

        // 4. Gửi request refresh token
        const response = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', cookies)

        assert.equal(response.status, 403)

        // 5. Kiểm tra session đã bị xóa
        const expiredSession = await Session.findById(session._id)

        assert.equal(expiredSession, null)
    })

    it('should return 403 when account becomes inactive during session', async () => {
        // 1. Đăng nhập
        const loginResponse = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(loginResponse.status, 200)

        const cookies = loginResponse.headers['set-cookie']

        assert.ok(cookies)

        // 2. Lấy session hiện tại
        const session = await Session.findOne({
            userId: loginResponse.body.user._id,
        })

        assert.ok(session)

        // 3. Vô hiệu hóa tài khoản
        await User.updateOne(
            { _id: loginResponse.body.user._id },
            {
                $set: {
                    isActive: false,
                },
            }
        )

        // 4. Gửi request refresh token
        const response = await request(app)
            .post('/api/v1/auth/refresh')
            .set('Cookie', cookies)

        assert.equal(response.status, 403)

        // 5. Kiểm tra session đã bị thu hồi
        const revokedSession = await Session.findById(session._id)

        assert.equal(revokedSession, null)
    })
    // ========================================
    // SIGN OUT TESTS
    // ========================================

    it('should reject access token after sign out', async () => {
        // 1. Đăng nhập
        const loginResponse = await request(app)
            .post('/api/v1/auth/signin')
            .send({
                username: testUser.username,
                password: testUser.password,
            })

        assert.equal(loginResponse.status, 200)

        const accessToken = loginResponse.body.accessToken

        assert.ok(accessToken)

        // 2. Lấy refresh token từ cookie
        const cookies = loginResponse.headers['set-cookie']

        assert.ok(cookies)

        // 3. Đăng xuất
        const logoutResponse = await request(app)
            .post('/api/v1/auth/signout')
            .set('Cookie', cookies)

        assert.equal(logoutResponse.status, 204)

        // 4. Sử dụng lại access token cũ
        const response = await request(app)
            .get('/api/v1/auth/me')
            .set('Authorization', `Bearer ${accessToken}`)

        assert.equal(response.status, 401)
    })

})