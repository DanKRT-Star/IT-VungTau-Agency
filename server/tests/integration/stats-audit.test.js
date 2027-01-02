import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Invoice from '../../models/Invoice.js'
import Project from '../../models/Project.js'
import Ticket from '../../modules/ticket/Ticket.js'
import {
    useTestDB,
    loginAs,
    createCustomer,
    createSupporter,
    expectStatus,
} from '../setup/apiHelpers.js'

describe('Stats & Audit Log API', () => {
    useTestDB()

    let admin, dev

    beforeEach(async () => {
        admin = await loginAs('admin')
        dev = await loginAs('dev')
    })

    it('should return the overview with the correct scope', async () => {
        const pm = await loginAs('pm')
        const url = '/api/v1/stats/overview'

        assert.equal(expectStatus(await admin.get(url), 200).data.scope, 'ALL')
        assert.equal(expectStatus(await pm.get(url), 200).data.scope, 'OWN_PROJECTS')
        expectStatus(await dev.get(url), 403)
    })

    it('should return 400 for invalid stats parameters', async () => {
        const url = '/api/v1/stats/overview'
        expectStatus(await admin.get(`${url}?from=abc`), 400)
        expectStatus(await admin.get(`${url}?groupBy=abc`), 400)
    })

    it('should record and filter audit logs', async () => {
        const supporter = await createSupporter()
        expectStatus(await admin.delete(`/api/v1/supporters/${supporter._id}`), 200)

        const body = expectStatus(
            await admin.get('/api/v1/audit-logs?action=SUPPORTER_DELETE'), 200
        )
        assert.equal(body.data.length, 1)
        assert.equal(body.data[0].targetName, supporter.fullName)
    })

    it('should validate audit filters and permission', async () => {
        const url = '/api/v1/audit-logs'
        expectStatus(await admin.get(`${url}?outcome=abc`), 400)
        expectStatus(await admin.get(`${url}?actorId=abc`), 400)
        expectStatus(await admin.get(`${url}?from=2030-01-01&to=2020-01-01`), 400)
        expectStatus(await dev.get(url), 403)
    })

    it('should return scoped invoice, ticket, and serviceUsage stats on overview', async () => {
        const pm = await loginAs('pm')
        const pmOther = await loginAs('pm')
        const customerA = await createCustomer({ supportStaffIds: [pm.user._id] })
        const customerB = await createCustomer({ supportStaffIds: [pmOther.user._id] })
        const projectA = await Project.create({ customerId: customerA._id, leadId: pm.user._id, projectName: 'DA A', websiteDevFee: 1000000, status: 'ACTIVE' })
        const projectB = await Project.create({ customerId: customerB._id, leadId: pmOther.user._id, projectName: 'DA B', websiteDevFee: 1000000, status: 'ACTIVE' })

        const now = new Date()
        const baseInv = {
            sourceType: 'SALE',
            issuedAt: now,
            customerName: 'KH',
            projectName: 'DA',
            items: [],
            subtotal: 1000000,
            total: 1000000,
        }
        await Invoice.create([
            { ...baseInv, invoiceNumber: 'HD-ST-1', projectId: projectA._id, leadId: pm.user._id, customerId: customerA._id, paymentStatus: 'PAID', paidAt: now },
            { ...baseInv, invoiceNumber: 'HD-ST-2', projectId: projectA._id, leadId: pm.user._id, customerId: customerA._id, paymentStatus: 'UNPAID' },
            { ...baseInv, invoiceNumber: 'HD-ST-3', projectId: projectB._id, leadId: pmOther.user._id, customerId: customerB._id, paymentStatus: 'DRAFT' },
            { ...baseInv, invoiceNumber: 'HD-ST-4', projectId: projectB._id, leadId: pmOther.user._id, customerId: customerB._id, paymentStatus: 'VOID', voidedAt: now },
        ])

        await Ticket.create([
            { ticketNumber: 'TK-ST-1', type: 'SERVICE_RENEW', customerId: customerA._id, projectId: projectA._id, title: 'Gia hạn', createdByType: 'user', createdByUserId: pm.user._id, status: 'OPEN' },
            { ticketNumber: 'TK-ST-2', type: 'OTHER', customerId: customerA._id, projectId: projectA._id, title: 'Hỗ trợ', createdByType: 'user', createdByUserId: pm.user._id, status: 'DONE' },
            { ticketNumber: 'TK-ST-3', type: 'INVOICE_PAYMENT', customerId: customerB._id, projectId: projectB._id, title: 'Thanh toán', createdByType: 'user', createdByUserId: pmOther.user._id, status: 'IN_REVIEW' },
        ])

        const adminData = expectStatus(await admin.get('/api/v1/stats/overview'), 200).data
        assert.equal(adminData.invoices.available, true)
        assert.equal(adminData.invoices.inPeriod.paidCount, 1)
        assert.equal(adminData.invoices.inPeriod.unpaidCount, 1)
        assert.equal(adminData.invoices.inPeriod.draftCount, 1)
        assert.equal(adminData.invoices.inPeriod.voidCount, 1)
        assert.equal(adminData.invoices.outstandingNow.count, 2)
        assert.equal(adminData.invoices.outstandingNow.amount, 2000000)
        assert.equal(adminData.tickets.available, true)
        assert.equal(adminData.tickets.openNow.total, 2)
        assert.equal(adminData.tickets.inPeriod.total, 3)
        assert.equal(adminData.tickets.inPeriod.done, 1)
        assert.ok(Array.isArray(adminData.serviceUsage))

        const pmData = expectStatus(await pm.get('/api/v1/stats/overview'), 200).data
        assert.equal(pmData.invoices.inPeriod.totalCount, 2)
        assert.equal(pmData.invoices.outstandingNow.count, 1)
        assert.equal(pmData.tickets.openNow.total, 1)
        assert.equal(pmData.tickets.inPeriod.total, 2)
    })
})
