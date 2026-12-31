import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Project from '../../models/Project.js'
import Invoice from '../../models/Invoice.js'
import Workspace from '../../models/Workspace.js'
import {
    useTestDB, loginAs, createCustomer, createService, serviceItemOf,
    expectStatus, fakeId,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/projects'

describe('Project API', () => {
    useTestDB()

    let admin, pm, customer, service

    beforeEach(async () => {
        admin = await loginAs('admin')
        pm = await loginAs('pm')
        customer = await createCustomer({ supportStaffIds: [pm.user._id] })
        service = await createService()
    })

    // collect: xác nhận thu tiền để dự án chuyển sang đang hoạt động
    const createProject = async (extra = {}, { collect = true } = {}) => {
        const response = await pm.post(URL, {
            customerId: String(customer._id),
            projectName: 'Website ABC',
            websiteDevFee: 10000000,
            serviceItems: [serviceItemOf(service)],
            ...extra,
        })
        const project = expectStatus(response, 201).data
        if (!collect) return project
        const invoice = await Invoice.findOne({ projectId: project._id })
        expectStatus(await pm.patch(`/api/v1/invoices/${invoice._id}/payment-status`, { paymentStatus: 'PAID' }), 200)
        return expectStatus(await pm.get(`${URL}/${project._id}`), 200).data
    }

    const itemUrl = (project, action = '') =>
        `${URL}/${project._id}/items/${project.serviceItems[0]._id}${action}`

    // ---------------- Tạo / xem ----------------

    it('should create a project with an invoice and a workspace', async () => {
        const project = await createProject({ createWorkspace: true })

        assert.equal(project.serviceItems.length, 1)
        assert.equal(await Invoice.countDocuments({ projectId: project._id }), 1)
        assert.equal(await Workspace.countDocuments({ projectId: project._id }), 1)
    })

    it('should return 400 when customer does not exist', async () => {
        expectStatus(await admin.post(URL, {
            customerId: fakeId(), projectName: 'X', websiteDevFee: 1,
        }), 400)
    })

    it('should return 400 when discount exceeds invoice total', async () => {
        expectStatus(await pm.post(URL, {
            customerId: String(customer._id),
            projectName: 'X',
            websiteDevFee: 1000,
            discount: 5000,
        }), 400)
    })

    it('should return 403 when dev creates a project', async () => {
        const dev = await loginAs('dev')
        expectStatus(await dev.post(URL, {}), 403)
    })

    it('should scope projects to their lead', async () => {
        const project = await createProject()
        const otherPm = await loginAs('pm')

        assert.equal(expectStatus(await pm.get(URL), 200).data.length, 1)
        assert.equal(expectStatus(await otherPm.get(URL), 200).data.length, 0)
        expectStatus(await otherPm.get(`${URL}/${project._id}`), 404)
        expectStatus(await admin.get(`${URL}/${project._id}`), 200)
    })

    // ---------------- Sửa / trạng thái / xóa ----------------

    it('should update a project', async () => {
        const project = await createProject()
        const body = expectStatus(
            await pm.put(`${URL}/${project._id}`, { projectName: 'Tên mới' }), 200
        )
        assert.equal(body.data.projectName, 'Tên mới')
    })

    it('should require a reason to pause and reject invalid transitions', async () => {
        const project = await createProject()
        const url = `${URL}/${project._id}/status`

        expectStatus(await pm.patch(url, { status: 'PAUSED' }), 400)
        expectStatus(await pm.patch(url, { status: 'DRAFT' }), 400)
        expectStatus(await pm.patch(url, { status: 'PAUSED', reason: 'Chờ khách' }), 200)
    })

    it('should lock a completed project and only allow admin to reopen it', async () => {
        const project = await createProject()
        const url = `${URL}/${project._id}/status`

        expectStatus(await pm.patch(url, { status: 'COMPLETED' }), 200)
        expectStatus(await pm.put(`${URL}/${project._id}`, { projectName: 'X' }), 400)
        expectStatus(await pm.patch(url, { status: 'ACTIVE', reason: 'Sửa lại' }), 403)
        expectStatus(await admin.patch(url, { status: 'ACTIVE', reason: 'Sửa lại' }), 200)
    })

    it('should update the deadline', async () => {
        const project = await createProject()
        const url = `${URL}/${project._id}/deadline`

        expectStatus(await pm.patch(url, {}), 400)
        expectStatus(await pm.patch(url, { deadline: '2030-01-15' }), 200)
        assert.ok((await Project.findById(project._id)).deadline)
    })

    it('should return 409 when deleting an active project', async () => {
        const project = await createProject()
        expectStatus(await admin.delete(`${URL}/${project._id}`), 409)
    })

    it('should block deleting non-CANCELLED projects and delete/bulk-delete CANCELLED projects', async () => {
        const first = await createProject({ websiteDevFee: 0, serviceItems: [] }, { collect: false })
        const second = await createProject({ websiteDevFee: 0, serviceItems: [] }, { collect: false })

        expectStatus(await admin.delete(`${URL}/${first._id}`), 409)
        expectStatus(await admin.patch(`${URL}/${first._id}/status`, { status: 'CANCELLED', reason: 'Hủy 1' }), 200)
        expectStatus(await admin.patch(`${URL}/${second._id}/status`, { status: 'CANCELLED', reason: 'Hủy 2' }), 200)

        expectStatus(await admin.delete(`${URL}/${first._id}`), 200)
        expectStatus(await admin.post(`${URL}/bulk-delete`, { ids: [second._id] }), 200)
        assert.equal(await Project.countDocuments(), 0)
    })

    // ---------------- Gói dịch vụ ----------------

    it('should issue deferred invoice on add service items and activate on payment', async () => {
        const project = await createProject()
        const body = expectStatus(await pm.post(`${URL}/${project._id}/items`, {
            items: [serviceItemOf(service)],
        }), 200)

        assert.equal(body.deferred, true)
        assert.equal(body.data.serviceItems.length, 1)
        assert.equal(await Invoice.countDocuments({ projectId: project._id }), 2)

        expectStatus(await pm.patch(`/api/v1/invoices/${body.invoice._id}/payment-status`, {
            paymentStatus: 'PAID',
        }), 200)
        const afterPaid = expectStatus(await pm.get(`${URL}/${project._id}`), 200).data
        assert.equal(afterPaid.serviceItems.length, 2)
    })

    it('should take the package name from the catalog when omitted', async () => {
        const item = serviceItemOf(service)
        delete item.packageName

        const project = await createProject({ serviceItems: [item] })
        assert.equal(project.serviceItems[0].packageName, 'Basic')

        const body = expectStatus(
            await pm.post(`${URL}/${project._id}/items`, { items: [item] }), 200
        )
        expectStatus(await pm.patch(`/api/v1/invoices/${body.invoice._id}/payment-status`, {
            paymentStatus: 'PAID',
        }), 200)
        const afterPaid = expectStatus(await pm.get(`${URL}/${project._id}`), 200).data
        assert.equal(afterPaid.serviceItems[1].packageName, 'Basic')
    })

    it('should issue deferred renewal invoice, apply on payment, then remove the renewal', async () => {
        const project = await createProject()

        const renewRes = expectStatus(await pm.post(itemUrl(project, '/renew'), { duration: 1 }), 200)
        assert.equal(renewRes.deferred, true)
        assert.equal(renewRes.data.serviceItems[0].renewals.length, 0)

        expectStatus(await pm.patch(`/api/v1/invoices/${renewRes.invoice._id}/payment-status`, {
            paymentStatus: 'PAID',
        }), 200)
        const afterPaid = expectStatus(await pm.get(`${URL}/${project._id}`), 200).data
        const [renewal] = afterPaid.serviceItems[0].renewals
        assert.ok(renewal)

        expectStatus(await pm.delete(itemUrl(project, `/renewals/${renewal._id}`), { reason: 'Nhập nhầm' }), 403)
        expectStatus(await admin.delete(itemUrl(project, `/renewals/${renewal._id}`), {}), 400)

        const removed = expectStatus(
            await admin.delete(itemUrl(project, `/renewals/${renewal._id}`), { reason: 'Nhập nhầm' }), 200
        )
        assert.equal(removed.data.serviceItems[0].renewals.length, 0)
    })

    it('should renew multiple items', async () => {
        const project = await createProject()
        expectStatus(await pm.post(`${URL}/${project._id}/items/renew`, {
            items: [{ itemId: project.serviceItems[0]._id, duration: 1 }],
        }), 200)
    })

    it('should return 400 when renew duration is invalid', async () => {
        const project = await createProject()
        expectStatus(await pm.post(itemUrl(project, '/renew'), { duration: 0 }), 400)
    })

    it('should cancel an item and undo the cancellation', async () => {
        const project = await createProject()

        const cancelled = expectStatus(
            await pm.post(itemUrl(project, '/cancel'), { reason: 'Khách không dùng' }), 200
        )
        assert.equal(cancelled.data.serviceItems[0].cancelAtEnd, true)

        const restored = expectStatus(await pm.post(itemUrl(project, '/undo-cancel'), {}), 200)
        assert.equal(restored.data.serviceItems[0].cancelAtEnd, false)
    })

    it('should not add items to a cancelled project', async () => {
        const project = await createProject()
        expectStatus(await pm.patch(`${URL}/${project._id}/status`, {
            status: 'CANCELLED', reason: 'Khách hủy',
        }), 200)

        expectStatus(await pm.post(`${URL}/${project._id}/items`, {
            items: [serviceItemOf(service)],
        }), 400)
    })

    it('should restrict manual reminder run to permitted users', async () => {
        expectStatus(await pm.post(`${URL}/reminders/run`, {}), 403)
    })
})
