import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'

import app from '../../app.js'
import Customer from '../../models/Customer.js'
import Project from '../../models/Project.js'
import Session from '../../models/Session.js'
import OtpChallenge from '../../models/OtpChallenge.js'
import { ROLE_PRESETS, STAFF_ROLES } from '#domain/permissions.js'
import { generateChallengeToken, hashChallengeToken, hashOtp } from '../../utils/otp.js'
import {
  useTestDB,
  api,
  loginAs,
  createUser,
  createCustomer,
  createVendor,
  createService,
  expectStatus,
  PASSWORD,
} from '../setup/apiHelpers.js'

const PORTAL_PASSWORD = 'PortalPassword123!'
const NEW_PORTAL_PASSWORD = 'NewPortalPassword456!'

const cookiePair = (setCookieHeaders = [], name) => {
  for (const header of setCookieHeaders) {
    const first = String(header).split(';')[0]
    if (first.startsWith(`${name}=`)) return first
  }
  return null
}

const assertNoSensitiveKeys = (obj, forbiddenKeys, path = 'root') => {
  if (Array.isArray(obj)) {
    obj.forEach((item, index) => assertNoSensitiveKeys(item, forbiddenKeys, `${path}[${index}]`))
    return
  }
  if (!obj || typeof obj !== 'object') return
  for (const [key, value] of Object.entries(obj)) {
    assert.equal(
      forbiddenKeys.has(key),
      false,
      `Không được phép trả trường "${key}" tại ${path}.${key}`
    )
    assertNoSensitiveKeys(value, forbiddenKeys, `${path}.${key}`)
  }
}

const portalSignIn = async (username, password = PORTAL_PASSWORD) => {
  const res = await api().post('/api/v1/portal/auth/signin').send({ username, password })
  const body = expectStatus(res, 200)
  const cookie = cookiePair(res.headers['set-cookie'], 'customerRefreshToken')
  assert.ok(cookie, 'Phải trả cookie customerRefreshToken riêng')
  assert.equal(cookiePair(res.headers['set-cookie'], 'refreshToken'), null)
  return {
    token: body.accessToken,
    customer: body.customer,
    cookie,
    get: (url) => api().get(url).set('Authorization', `Bearer ${body.accessToken}`),
    post: (url, data) => api().post(url).set('Authorization', `Bearer ${body.accessToken}`).send(data),
  }
}

describe('Portal Customer Auth & Service Isolation API', () => {
  useTestDB()

  let admin, pm, sales, customerA, customerB

  beforeEach(async () => {
    admin = await loginAs('admin')
    pm = await loginAs('pm')
    sales = await createUser('sales')
    customerA = await createCustomer({
      fullName: 'Khách Portal A',
      supportStaffIds: [pm.user._id, sales._id],
    })
    customerB = await createCustomer({
      fullName: 'Khách Portal B',
      supportStaffIds: [pm.user._id, sales._id],
    })
  })

  it('keeps customer role out of ROLE_PRESETS/STAFF_ROLES and allows multiple customers without username', async () => {
    assert.equal(Object.hasOwn(ROLE_PRESETS, 'customer'), false)
    assert.equal(STAFF_ROLES.includes('customer'), false)

    expectStatus(
      await admin.post('/api/v1/auth/users', {
        username: 'badcustomerrole',
        password: PASSWORD,
        email: 'badrole@example.com',
        displayName: 'Bad Role',
        role: 'customer',
      }),
      400
    )

    // customerA và customerB đều chưa có username -> không đụng unique index
    assert.equal(await Customer.countDocuments(), 2)
  })

  it('never leaks hashedPassword in customer or portal APIs and blocks direct field injection', async () => {
    expectStatus(
      await admin.post(`/api/v1/customers/${customerA._id}/portal-account`, {
        username: 'khach.a',
        password: PORTAL_PASSWORD,
      }),
      201
    )

    // Sửa thông tin khách qua API nội bộ không thể sửa username / hashedPassword
    const updated = expectStatus(
      await admin.put(`/api/v1/customers/${customerA._id}`, {
        fullName: 'Khách Portal A Mới',
        username: 'hacked_name',
        hashedPassword: 'hacked_hash',
        portalEnabled: false,
      }),
      200
    )
    assert.equal(updated.data.username, 'khach.a')
    assert.equal(updated.data.portalEnabled, true)
    assertNoSensitiveKeys(updated, new Set(['hashedPassword']))

    const listBody = expectStatus(await admin.get('/api/v1/customers'), 200)
    assertNoSensitiveKeys(listBody, new Set(['hashedPassword']))

    const detailBody = expectStatus(await admin.get(`/api/v1/customers/${customerA._id}`), 200)
    assertNoSensitiveKeys(detailBody, new Set(['hashedPassword']))

    const session = await portalSignIn('khach.a')
    assertNoSensitiveKeys(session.customer, new Set(['hashedPassword']))
    const meBody = expectStatus(await session.get('/api/v1/portal/auth/me'), 200)
    assertNoSensitiveKeys(meBody, new Set(['hashedPassword']))
  })

  it('enforces customer.account_manage permission, unique username, reset password, and lock/unlock revocation', async () => {
    // PM không có quyền customer.account_manage
    expectStatus(
      await pm.post(`/api/v1/customers/${customerA._id}/portal-account`, {
        username: 'khach.pm',
        password: PORTAL_PASSWORD,
      }),
      403
    )

    // Admin cấp tài khoản cho customerA
    const granted = expectStatus(
      await admin.post(`/api/v1/customers/${customerA._id}/portal-account`, {
        username: 'khach.a',
        password: PORTAL_PASSWORD,
      }),
      201
    )
    assert.equal(granted.data.username, 'khach.a')
    assert.equal(granted.data.portalEnabled, true)
    assert.equal(granted.data.mustChangePassword, true)

    // Cấp lại cho customerA -> 409; cấp trùng username cho customerB -> 409
    expectStatus(
      await admin.post(`/api/v1/customers/${customerA._id}/portal-account`, {
        username: 'khach.a2',
        password: PORTAL_PASSWORD,
      }),
      409
    )
    expectStatus(
      await admin.post(`/api/v1/customers/${customerB._id}/portal-account`, {
        username: 'khach.a',
        password: PORTAL_PASSWORD,
      }),
      409
    )

    // Đăng nhập thành công -> cập nhật lastLoginAt
    const portal = await portalSignIn('khach.a')
    assert.equal(portal.customer.mustChangePassword, true)
    assert.ok(portal.customer.lastLoginAt)
    assert.equal(portal.customer.supportStaff.length, 2)

    // Đặt lại mật khẩu -> thu hồi toàn bộ session hiện có và đặt mustChangePassword = true
    expectStatus(
      await admin.post(`/api/v1/customers/${customerA._id}/portal-account/password`, {
        newPassword: NEW_PORTAL_PASSWORD,
      }),
      200
    )
    assert.equal(
      await Session.countDocuments({ userId: customerA._id, principalType: 'customer' }),
      0
    )
    expectStatus(await portal.get('/api/v1/portal/auth/me'), 401)
    expectStatus(
      await api().post('/api/v1/portal/auth/refresh').set('Cookie', portal.cookie),
      403
    )
    expectStatus(
      await api().post('/api/v1/portal/auth/signin').send({
        username: 'khach.a',
        password: PORTAL_PASSWORD,
      }),
      401
    )

    const portal2 = await portalSignIn('khach.a', NEW_PORTAL_PASSWORD)

    // Khóa tài khoản -> thu hồi mọi session và chặn đăng nhập / refresh
    expectStatus(
      await admin.patch(`/api/v1/customers/${customerA._id}/portal-account`, {
        portalEnabled: false,
      }),
      200
    )
    assert.equal(
      await Session.countDocuments({ userId: customerA._id, principalType: 'customer' }),
      0
    )
    expectStatus(await portal2.get('/api/v1/portal/auth/me'), 403)
    expectStatus(
      await api().post('/api/v1/portal/auth/refresh').set('Cookie', portal2.cookie),
      403
    )
    expectStatus(
      await api().post('/api/v1/portal/auth/signin').send({
        username: 'khach.a',
        password: NEW_PORTAL_PASSWORD,
      }),
      403
    )

    // Mở khóa -> đăng nhập lại bình thường
    expectStatus(
      await admin.patch(`/api/v1/customers/${customerA._id}/portal-account`, {
        portalEnabled: true,
      }),
      200
    )
    await portalSignIn('khach.a', NEW_PORTAL_PASSWORD)
  })

  it('isolates JWTs, refresh cookies, sessions, and OTP challenges between staff and customer', async () => {
    expectStatus(
      await admin.post(`/api/v1/customers/${customerA._id}/portal-account`, {
        username: 'khach.iso',
        password: PORTAL_PASSWORD,
      }),
      201
    )

    const portal = await portalSignIn('khach.iso')

    // Token khách không vào được route nội bộ; token nhân sự không vào được route portal
    expectStatus(await portal.get('/api/v1/auth/me'), 401)
    expectStatus(await portal.get('/api/v1/customers'), 401)
    expectStatus(await portal.get('/api/v1/projects'), 401)
    expectStatus(await admin.get('/api/v1/portal/auth/me'), 401)
    expectStatus(await admin.get('/api/v1/portal/services'), 401)
    expectStatus(await pm.get('/api/v1/portal/projects'), 401)

    // Tài khoản khách không đăng nhập được qua route nội bộ và ngược lại
    expectStatus(
      await api().post('/api/v1/auth/signin').send({
        username: 'khach.iso',
        password: PORTAL_PASSWORD,
      }),
      401
    )
    expectStatus(
      await api().post('/api/v1/portal/auth/signin').send({
        username: admin.user.username,
        password: PASSWORD,
      }),
      401
    )

    // Gửi cookie của khách sang /auth/refresh nội bộ: bị từ chối và KHÔNG xóa session của khách
    const customerCookieValue = portal.cookie.split('=')[1]
    expectStatus(
      await api()
        .post('/api/v1/auth/refresh')
        .set('Cookie', `refreshToken=${customerCookieValue}`),
      403
    )
    assert.equal(
      await Session.countDocuments({ userId: customerA._id, principalType: 'customer' }),
      1
    )
    // Khách vẫn refresh và truy cập bình thường
    const refreshRes = await api()
      .post('/api/v1/portal/auth/refresh')
      .set('Cookie', portal.cookie)
    expectStatus(refreshRes, 200)
    assert.ok(refreshRes.body.accessToken)

    // Gửi cookie của nhân sự sang /portal/auth/refresh: bị từ chối và KHÔNG xóa session nhân sự
    const staffCookieValue = admin.cookies[0].split(';')[0].split('=')[1]
    expectStatus(
      await api()
        .post('/api/v1/portal/auth/refresh')
        .set('Cookie', `customerRefreshToken=${staffCookieValue}`),
      403
    )
    assert.equal(
      await Session.countDocuments({ userId: admin.user._id, principalType: 'user' }),
      1
    )

    // OTP challenge của khách không dùng được trên endpoint nội bộ và dùng được trên endpoint portal
    const challengeToken = generateChallengeToken()
    const tokenHash = hashChallengeToken(challengeToken)
    await OtpChallenge.create({
      userId: customerA._id,
      principalType: 'customer',
      tokenHash,
      otpHash: hashOtp('654321', tokenHash),
      expiresAt: new Date(Date.now() + 60_000),
      resendAvailableAt: new Date(Date.now() + 30_000),
    })
    expectStatus(
      await api().post('/api/v1/auth/verify-otp').send({ challengeToken, otp: '654321' }),
      404
    )
    const otpOk = expectStatus(
      await api().post('/api/v1/portal/auth/verify-otp').send({ challengeToken, otp: '654321' }),
      200
    )
    assert.ok(otpOk.accessToken)
    assert.equal(otpOk.customer.username, 'khach.iso')
  })

  it('lets customer change password, clears mustChangePassword, and keeps only current session', async () => {
    expectStatus(
      await admin.post(`/api/v1/customers/${customerA._id}/portal-account`, {
        username: 'khach.pw',
        password: PORTAL_PASSWORD,
      }),
      201
    )

    const current = await portalSignIn('khach.pw')
    const other = await portalSignIn('khach.pw')

    expectStatus(
      await current.post('/api/v1/portal/auth/change-password', {
        currentPassword: 'wrong',
        newPassword: NEW_PORTAL_PASSWORD,
      }),
      400
    )

    expectStatus(
      await request(app)
        .post('/api/v1/portal/auth/change-password')
        .set('Authorization', `Bearer ${current.token}`)
        .set('Cookie', current.cookie)
        .send({
          currentPassword: PORTAL_PASSWORD,
          newPassword: NEW_PORTAL_PASSWORD,
        }),
      200
    )

    const meAfter = expectStatus(await current.get('/api/v1/portal/auth/me'), 200)
    assert.equal(meAfter.customer.mustChangePassword, false)
    // Phiên khác bị thu hồi, phiên hiện tại giữ nguyên
    expectStatus(await other.get('/api/v1/portal/auth/me'), 401)
    // Đăng xuất phiên hiện tại
    const logoutRes = await api()
      .post('/api/v1/portal/auth/signout')
      .set('Cookie', current.cookie)
    assert.equal(logoutRes.status, 204)
    expectStatus(await current.get('/api/v1/portal/auth/me'), 401)
  })

  it('returns only the customer own projects/services and strips internal cost, vendor, and history fields', async () => {
    const vendor = await createVendor()
    const service = await createService({
      packages: [
        {
          packageName: 'Hosting Pro',
          vendorId: vendor._id,
          costPrice: 120000,
          sellingPrice: 350000,
          vatRate: 10,
          unitPeriod: 'MONTH',
        },
      ],
    })
    const pkgId = service.packages[0]._id

    expectStatus(
      await admin.post(`/api/v1/customers/${customerA._id}/portal-account`, {
        username: 'khach.svc',
        password: PORTAL_PASSWORD,
      }),
      201
    )
    await Customer.updateOne({ _id: customerA._id }, { $set: { mustChangePassword: false } })

    // Tạo dự án cho customerA (có gia hạn + hủy sau) và 1 dự án cho customerB + 1 dự án đã lưu trữ của customerA
    const createdA = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerA._id),
        projectName: 'Website Khách A',
        leadId: String(pm.user._id),
        websiteDevFee: 5000000,
        websiteDevCost: 2000000,
        discount: 500000,
        serviceItems: [
          {
            packageId: String(pkgId),
            packageName: 'Hosting Pro',
            duration: 12,
          },
        ],
      }),
      201
    )
    const itemId = createdA.data.serviceItems[0]._id
    const { default: Invoice } = await import('../../models/Invoice.js')
    const initInv = await Invoice.findOne({ projectId: createdA.data._id })
    expectStatus(
      await admin.patch(`/api/v1/invoices/${initInv._id}/payment-status`, { paymentStatus: 'PAID' }),
      200
    )

    const renewRes = expectStatus(
      await admin.post(`/api/v1/projects/${createdA.data._id}/items/${itemId}/renew`, {
        duration: 6,
        reason: 'Gia hạn thêm 6 tháng',
      }),
      200
    )
    expectStatus(
      await admin.patch(`/api/v1/invoices/${renewRes.invoice._id}/payment-status`, {
        paymentStatus: 'PAID',
      }),
      200
    )

    await Project.create({
      customerId: customerA._id,
      projectName: 'Dự án đã lưu trữ',
      websiteDevFee: 1000000,
      archivedAt: new Date(),
    })

    const createdB = expectStatus(
      await admin.post('/api/v1/projects', {
        customerId: String(customerB._id),
        projectName: 'Website Khách B',
        leadId: String(pm.user._id),
        websiteDevFee: 3000000,
      }),
      201
    )

    const portal = await portalSignIn('khach.svc')

    const servicesRes = expectStatus(await portal.get('/api/v1/portal/services'), 200)
    assert.equal(servicesRes.data.projects.length, 1)
    assert.equal(servicesRes.data.summary.totalProjects, 1)
    assert.equal(servicesRes.data.summary.totalServices, 1)

    const proj = servicesRes.data.projects[0]
    assert.equal(proj.projectName, 'Website Khách A')
    assert.equal(proj.lead.displayName, pm.user.displayName)
    assert.equal(proj.websiteDevFee, 5000000)
    assert.equal(proj.serviceItems[0].packageName, 'Hosting Pro')
    assert.equal(proj.serviceItems[0].sellingPrice, 350000)
    assert.equal(proj.serviceItems[0].renewals.length, 1)
    assert.equal(proj.serviceItems[0].renewalPricing.sellingPrice, 350000)

    const forbidden = new Set([
      'costPrice',
      'websiteDevCost',
      'vendorId',
      'vendor',
      'history',
      'statusHistory',
      'financialEvents',
      'estimatedProfit',
      'serviceCostTotal',
      'reminders',
      'reminder30SentAt',
      'autoPaused',
      'previousCancelRequestedAt',
      'previousCancelReason',
      'hashedPassword',
    ])
    assertNoSensitiveKeys(servicesRes, forbidden)

    // Xem chi tiết dự án của mình -> 200; xem dự án của khách khác -> 404
    const single = expectStatus(await portal.get(`/api/v1/portal/projects/${proj._id}`), 200)
    assertNoSensitiveKeys(single, forbidden)
    expectStatus(await portal.get(`/api/v1/portal/projects/${createdB.data._id}`), 404)
  })
})
