// Kiểm tra các quy tắc nghiệp vụ QUA API, để việc merge làm rơi một lớp chặn là CI báo ngay
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import bcrypt from 'bcrypt'
import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'

process.env.ACCESS_TOKEN_SECRET = 'test-access-token-secret'
process.env.OTP_ENABLED = 'false'

const { default: app } = await import('../app.js')
const { getPresetPermissions } = await import('#domain/permissions.js')

const model = (name) => mongoose.model(name)
const oid = () => new mongoose.Types.ObjectId()

describe('Quy tắc nghiệp vụ qua API', () => {
  let replSet, admin, pm, dev, customer, other, project, asAdmin, asPm

  const createUser = async (username, role) =>
    model('User').create({
      username,
      role,
      hashedPassword: await bcrypt.hash('Password123!', 10),
      email: `${username}@example.com`,
      displayName: username,
      isActive: true,
      permissions: getPresetPermissions(role),
    })

  const client = async (username) => {
    const res = await request(app)
      .post('/api/v1/auth/signin')
      .send({ username, password: 'Password123!' })
    const token = res.body.accessToken || res.body.data?.accessToken
    return (method, url, body) =>
      request(app)[method](`/api/v1${url}`).set('Authorization', `Bearer ${token}`).send(body)
  }

  const createCustomer = (name, n) =>
    model('Customer').create({
      fullName: name,
      phone: `090000000${n}`,
      email: `kh${n}@example.com`,
      cccd: `07900000000${n}`,
      createdBy: pm._id,
    })

  before(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.0.23' } })
    await mongoose.connect(replSet.getUri())
    await Promise.all(Object.values(mongoose.models).map((m) => m.init()))
    admin = await createUser('boss', 'admin')
    pm = await createUser('pm1', 'pm')
    dev = await createUser('dev1', 'dev')
    customer = await createCustomer('Khach A', 1)
    other = await createCustomer('Khach B', 2)
    asAdmin = await client('boss')
    asPm = await client('pm1')

    const res = await asAdmin('post', '/projects', {
      projectName: 'P',
      customerId: customer._id,
      leadId: pm._id,
      websiteDevFee: 10_000_000,
      serviceItems: [],
      deadline: '2026-01-31',
    })
    assert.equal(res.status, 201, res.body.message)
    project = await model('Project').findOne()
    // Coi như đã thu tiền: dự án đang hoạt động
    await model('Project').collection.updateMany({}, { $set: { status: 'ACTIVE' } })
    const past = new Date(Date.now() - 70 * 24 * 60 * 60 * 1000)
    await model('FinancialEvent').collection.updateMany({}, { $set: { occurredAt: past } })
    await model('Invoice').collection.updateMany({}, { $set: { issuedAt: past, paymentStatus: 'PAID' } })
  })

  after(async () => {
    await mongoose.disconnect()
    await replSet?.stop()
  })

  it('PM không sửa được số tiền của tháng đã qua', async () => {
    const res = await asPm('put', `/projects/${project._id}`, { websiteDevFee: 1, defaultReason: 'x' })
    assert.ok(res.status >= 400, `status ${res.status}`)
    assert.equal((await model('Project').findById(project._id)).websiteDevFee, 10_000_000)
  })

  it('không đổi khách hàng khi hóa đơn đã thanh toán', async () => {
    const res = await asAdmin('put', `/projects/${project._id}`, { customerId: other._id, defaultReason: 'x' })
    assert.ok(res.status >= 400, `status ${res.status}`)
  })

  it('không đổi deadline sau khi dự án hoàn thành', async () => {
    await asPm('patch', `/projects/${project._id}/status`, { status: 'COMPLETED' })
    const res = await asPm('patch', `/projects/${project._id}/deadline`, { deadline: '2027-06-01' })
    assert.ok(res.status >= 400, `status ${res.status}`)
  })

  it('xóa thẻ đã hoàn thành không làm mất KPI', async () => {
    const workspaceId = oid()
    const cardId = oid()
    const done = new Date(Date.now() - 24 * 60 * 60 * 1000)
    await model('Workspace').collection.insertOne({ _id: workspaceId, name: 'W', projectId: null, archivedAt: null })
    await model('Card').collection.insertOne({
      _id: cardId, workspaceId, boardId: oid(), columnId: oid(), title: 't', estimate: 5,
      assignees: [dev._id], completedAssignees: [dev._id], completedAt: done, createdAt: done,
      archivedAt: new Date(), tasks: [],
    })
    const from = new Date(done.getTime() - 24 * 60 * 60 * 1000).toISOString()
    const to = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
    const res = await asAdmin('get', `/auth/users/${dev._id}/kpi?from=${from}&to=${to}`)
    assert.equal(res.body.data?.metrics?.cardsDone, 1, res.body.message)
  })

  it('bỏ qua dự án DRAFT và vẫn nhắc hạn dự án PAUSED thủ công', async () => {
    const endDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000)
    const serviceId = oid()
    await model('Service').collection.insertOne({ _id: serviceId, name: 'Domain', packages: [] })
    for (const status of ['DRAFT', 'PAUSED']) {
      await model('Project').create({
        projectName: status, status, customerId: customer._id, leadId: pm._id,
        websiteDevFee: 0, websiteDevCost: 0,
        serviceItems: [{
          serviceId, vendorId: oid(), serviceName: 'Domain', vendorName: 'V',
          packageName: `domain-${status}`, costPrice: 1, sellingPrice: 2, vatRate: 0,
          startDate: new Date(), endDate, duration: 1, durationUnit: 'YEAR', status: 'ACTIVE',
        }],
      })
    }
    const res = await asAdmin('post', '/projects/reminders/run')
    assert.equal(res.status, 200, res.body.message)
    assert.equal((await model('Project').findOne({ projectName: 'DRAFT' })).serviceItems[0].status, 'ACTIVE')
    assert.equal((await model('Project').findOne({ projectName: 'PAUSED' })).serviceItems[0].status, 'EXPIRING_SOON')
  })
})
