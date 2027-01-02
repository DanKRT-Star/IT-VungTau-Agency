import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Card from '../../models/Card.js'
import Project from '../../models/Project.js'
import Invoice from '../../models/Invoice.js'
import TargetLog from '../../models/TargetLog.js'
import WorkspaceMember from '../../models/WorkspaceMember.js'
import {
    useTestDB, loginAs, createCustomer, createService, serviceItemOf, expectStatus,
} from '../setup/apiHelpers.js'

describe('Toàn vẹn KPI, gói dịch vụ, workspace và chỉ tiêu', () => {
    useTestDB()

    let admin, pm, devA, devB

    beforeEach(async () => {
        admin = await loginAs('admin')
        pm = await loginAs('pm')
        devA = await loginAs('dev')
        devB = await loginAs('dev')
    })

    const createWorkspace = async () =>
        expectStatus(await pm.post('/api/v1/workspace', { name: 'Team' }), 201).data

    const board = async () => {
        const workspace = await createWorkspace()
        const url = `/api/v1/workspace/${workspace._id}`
        for (const dev of [devA, devB]) {
            expectStatus(await pm.post(`${url}/members`, { userId: String(dev.user._id) }), 201)
        }
        const { columns } = expectStatus(await pm.get(`${url}/board`), 200).data
        const card = expectStatus(await pm.post(`${url}/board/cards`, {
            columnId: columns[0]._id, title: 'Thẻ', estimate: 2,
            assignees: [String(devA.user._id), String(devB.user._id)],
        }), 201).data
        return { url, columns, card, cardUrl: `${url}/board/cards/${card._id}` }
    }

    const doneTask = async (cardUrl) => {
        const task = expectStatus(await devA.post(`${cardUrl}/tasks`, { title: 'Việc' }), 201).data.tasks[0]
        expectStatus(await devA.patch(`${cardUrl}/tasks/${task._id}`, { isDone: true }), 200)
        return `${cardUrl}/tasks/${task._id}`
    }

    const tasksDoneOfA = async () => {
        const from = new Date(Date.now() - 86_400_000).toISOString()
        const to = new Date(Date.now() + 86_400_000).toISOString()
        const res = await admin.get(`/api/v1/auth/users/${devA.user._id}/kpi?from=${from}&to=${to}`)
        const body = expectStatus(res, 200).data
        const execSection = body.sections?.find((s) => s.key === 'execution')
        return execSection ? execSection.metrics.tasksDone : body.metrics?.tasksDone
    }

    it('2: người khác không bỏ tick được task đã xong', async () => {
        const { cardUrl } = await board()
        const taskUrl = await doneTask(cardUrl)

        expectStatus(await devB.patch(taskUrl, { isDone: false }), 403)
        assert.equal(await tasksDoneOfA(), 1)
        expectStatus(await devA.patch(taskUrl, { isDone: false }), 200)
    })

    it('2: xóa task đã xong chỉ ẩn, KPI giữ nguyên kể cả khi xóa thẻ, gỡ thành viên', async () => {
        const { url, cardUrl } = await board()
        const taskUrl = await doneTask(cardUrl)

        const card = expectStatus(await pm.delete(taskUrl), 200).data
        assert.equal(card.tasks.length, 0)
        assert.equal(await tasksDoneOfA(), 1)

        const member = await WorkspaceMember.findOne({ userId: devA.user._id })
        expectStatus(await pm.delete(`${url}/members/${member._id}`), 200)
        expectStatus(await pm.delete(cardUrl), 200)
        assert.equal(await tasksDoneOfA(), 1)
        expectStatus(await pm.delete(url), 200)
        assert.equal(await tasksDoneOfA(), 1)
    })

    it('3: thẻ đã xong bị khóa ước lượng và deadline, trừ quản trị viên', async () => {
        const { columns, cardUrl } = await board()
        expectStatus(await pm.patch(`${cardUrl}/move`, { targetColumnId: columns.at(-1)._id }), 200)

        expectStatus(await pm.patch(cardUrl, { estimate: 100 }), 403)
        expectStatus(await pm.patch(cardUrl, { deadline: '2030-01-01' }), 403)
        expectStatus(await pm.patch(cardUrl, { estimate: 2, title: 'Đổi tên' }), 200)
        assert.equal((await Card.findOne()).estimate, 2)
        expectStatus(await admin.patch(cardUrl, { estimate: 3 }), 200)
    })

    const createProject = async (extra = {}) => {
        const customer = await createCustomer({ supportStaffIds: [pm.user._id] })
        return expectStatus(await pm.post('/api/v1/projects', {
            customerId: String(customer._id), projectName: 'Web', websiteDevFee: 1000, ...extra,
        }), 201).data
    }

    it('4: thêm gói gửi hai lần chỉ ra một hóa đơn', async () => {
        const service = await createService()
        const project = await createProject()
        const initInv = await Invoice.findOne({ projectId: project._id })
        expectStatus(
            await pm.patch(`/api/v1/invoices/${initInv._id}/payment-status`, { paymentStatus: 'PAID' }),
            200
        )
        const url = `/api/v1/projects/${project._id}/items`
        const body = { items: [serviceItemOf(service)] }

        const results = await Promise.all([pm.post(url, body), pm.post(url, body)])
        assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
        expectStatus(await pm.post(url, body), 409)
        assert.equal(await Invoice.countDocuments({ projectId: project._id }), 2) // gốc + 1 gói thêm
    })

    it('5: xóa lần gia hạn thì yêu cầu hủy và lý do được khôi phục', async () => {
        const service = await createService()
        const project = await createProject({ serviceItems: [serviceItemOf(service)] })
        const initInv = await Invoice.findOne({ projectId: project._id })
        expectStatus(
            await pm.patch(`/api/v1/invoices/${initInv._id}/payment-status`, { paymentStatus: 'PAID' }),
            200
        )
        const url = `/api/v1/projects/${project._id}/items/${project.serviceItems[0]._id}`

        expectStatus(await pm.post(`${url}/cancel`, { reason: 'Khách không dùng nữa' }), 200)
        const renewRes = expectStatus(await pm.post(`${url}/renew`, { duration: 1 }), 200)
        expectStatus(
            await pm.patch(`/api/v1/invoices/${renewRes.invoice._id}/payment-status`, {
                paymentStatus: 'PAID',
            }),
            200
        )
        const renewal = (await Project.findById(project._id)).serviceItems[0].renewals[0]
        expectStatus(await admin.delete(`${url}/renewals/${renewal._id}`, { reason: 'Nhập nhầm' }), 200)

        const item = (await Project.findById(project._id)).serviceItems[0]
        assert.equal(item.cancelAtEnd, true)
        assert.equal(item.cancelReason, 'Khách không dùng nữa')
    })

    it('6: liên kết workspace có sẵn thì Kĩ thuật phụ trách dự án vào được', async () => {
        const project = await createProject()
        const workspace = expectStatus(await admin.post('/api/v1/workspace', { name: 'Có sẵn' }), 201).data
        const url = `/api/v1/workspace/${workspace._id}`
        expectStatus(await pm.get(url), 404)

        expectStatus(await admin.put(`${url}/project`, { projectId: project._id }), 200)
        assert.equal(expectStatus(await pm.get(url), 200).data.myRole, 'LEAD')
    })

    it('7: Lead duy nhất không tự rời hoặc tự hạ vai trò được', async () => {
        const workspace = await createWorkspace()
        const url = `/api/v1/workspace/${workspace._id}/members`
        const lead = await WorkspaceMember.findOne({ workspaceId: workspace._id })

        expectStatus(await pm.delete(`${url}/${lead._id}`), 409)
        expectStatus(await pm.patch(`${url}/${lead._id}`, { role: 'MEMBER' }), 409)

        const other = await loginAs('pm')
        expectStatus(await pm.post(url, { userId: String(other.user._id), role: 'LEAD' }), 201)
        expectStatus(await pm.delete(`${url}/${lead._id}`), 200)
    })

    it('8: nhân viên không xóa được lượt nộp của kỳ cũ', async () => {
        const url = '/api/v1/workspace/targets'
        const target = expectStatus(await pm.post(url, {
            title: 'Blog', targetCount: 4, frequency: 'WEEKLY', assignees: [String(devA.user._id)],
        }), 201).data
        const log = await TargetLog.create({
            targetId: target._id, periodKey: '2020-W01', quantity: 1, submittedBy: devA.user._id,
        })

        expectStatus(await devA.delete(`${url}/${target._id}/logs/${log._id}`), 400)
        expectStatus(await pm.delete(`${url}/${target._id}/logs/${log._id}`), 200)
    })

    it('9: LEAD không lách được khóa KPI bằng cách tắt isDone của cột', async () => {
        const { url, columns, cardUrl } = await board()
        const done = columns.find((c) => c.isDone)
        expectStatus(
            await pm.patch(`${cardUrl}/move`, { targetColumnId: done._id }),
            200
        )

        // Thêm 1 cột done phụ để được phép tắt isDone trên cột done gốc
        expectStatus(
            await pm.post(`${url}/board/columns`, {
                name: 'Done phụ',
                isDone: true,
            }),
            201
        )
        expectStatus(
            await pm.patch(`${url}/board/columns/${done._id}`, {
                isDone: false,
            }),
            200
        )

        // Dù completedAt đang null nhưng previousCompletion vẫn còn -> LEAD vẫn bị chặn 403
        expectStatus(await pm.patch(cardUrl, { estimate: 99 }), 403)
        expectStatus(await admin.patch(cardUrl, { estimate: 6 }), 200)
    })

    it('10: chặn query-level mutation trên model hóa đơn và chặn duration > 120 / vatRate > 100', async () => {
        const { default: Invoice } = await import('../../models/Invoice.js')
        const { default: InvoiceAdjustment } = await import('../../models/InvoiceAdjustment.js')
        const { default: InvoiceSettlement } = await import('../../models/InvoiceSettlement.js')
        const { resolveCatalogItems } = await import('../../services/projectService.js')

        await assert.rejects(() => Invoice.updateOne({}, { $set: { total: 1 } }))
        await assert.rejects(() => Invoice.updateMany({}, { $set: { total: 1 } }))
        await assert.rejects(() => Invoice.findOneAndUpdate({}, { $set: { total: 1 } }))
        await assert.rejects(() => Invoice.deleteMany({}))
        await assert.rejects(() => InvoiceAdjustment.updateOne({}, { $set: { reason: 'hack' } }))
        await assert.rejects(() => InvoiceSettlement.deleteOne({}))

        const service = await createService()
        const tooLong = await resolveCatalogItems([
            { packageId: service.packages[0]._id, duration: 999 },
        ])
        assert.ok(tooLong.error)

        await assert.rejects(() =>
            Invoice.create({
                invoiceNumber: 'INV-VAT-BAD',
                projectId: service._id,
                customerId: service._id,
                sourceType: 'SALE',
                customerName: 'A',
                projectName: 'P',
                items: [
                    {
                        description: 'X',
                        quantity: 1,
                        unitPrice: 100,
                        vatRate: 150,
                        subtotal: 100,
                        total: 250,
                    },
                ],
                subtotal: 100,
                vatAmount: 150,
                total: 250,
            })
        )
    })
})
