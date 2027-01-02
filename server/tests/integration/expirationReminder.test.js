import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import Project from '../../models/Project.js'
import { runExpirationReminders } from '../../jobs/expirationReminderJob.js'
import { useTestDB, createCustomer, createService, createUser, createVendor } from '../setup/apiHelpers.js'

describe('Expiration Reminder Job (M7/M8)', () => {
  useTestDB()

  it('retries milestone 0 for already EXPIRED items (M8) and guards bulkWrite fallback by endDate (M7)', async () => {
    const prevBrevo = process.env.BREVO_API_KEY
    const prevFrom = process.env.MAIL_FROM_EMAIL
    const origFetch = globalThis.fetch
    let emailsSent = 0

    process.env.BREVO_API_KEY = 'test-brevo-key'
    process.env.MAIL_FROM_EMAIL = 'noreply@test.local'
    globalThis.fetch = async (url) => {
      if (String(url).includes('api.brevo.com')) {
        emailsSent += 1
        return new Response(JSON.stringify({ messageId: `rem-${emailsSent}` }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return origFetch(url)
    }

    try {
      const pm = await createUser('pm')
      const customer = await createCustomer({
        fullName: 'Khách Nhắc Hạn',
        email: 'remind@example.com',
        supportStaffIds: [pm._id],
      })
      const service = await createService()
      const vendor = await createVendor()
      const pastEnd = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)

      const project = await Project.create({
        projectName: 'expired-retry.vn',
        customerId: customer._id,
        leadId: pm._id,
        websiteDevFee: 0,
        status: 'PAUSED',
        serviceItems: [
          {
            serviceId: service._id,
            vendorId: vendor._id,
            packageId: service.packages[0]._id,
            packageName: 'Hosting Basic',
            duration: 1,
            durationUnit: 'YEAR',
            costPrice: 100_000,
            sellingPrice: 200_000,
            vatRate: 0,
            startDate: new Date(Date.now() - 370 * 24 * 60 * 60 * 1000),
            endDate: pastEnd,
            status: 'EXPIRED',
            reminders: [],
          },
        ],
      })

      // M8: gói đã EXPIRED nhưng chưa từng gửi mốc 0 -> lần chạy này phải gửi lại mốc 0 và lưu milestone 0
      const stats1 = (await runExpirationReminders()).result
      assert.equal(stats1.sent, 1)
      assert.equal(emailsSent, 1)
      const after1 = await Project.findById(project._id).lean()
      assert.ok(after1.serviceItems[0].reminders.some((r) => r.milestone === 0))

      // Chạy lần 2 -> không gửi trùng mốc 0
      const stats2 = (await runExpirationReminders()).result
      assert.equal(stats2.sent, 0)
      assert.equal(emailsSent, 1)

      // M7: xóa mốc 0 và giả lập VersionError + gói đã gia hạn sang endDate mới trước khi fallback bulkWrite chạy
      await Project.updateOne(
        { _id: project._id },
        { $set: { 'serviceItems.0.reminders': [] } }
      )
      const renewedEnd = new Date(Date.now() + 360 * 24 * 60 * 60 * 1000)
      const origSave = Project.prototype.save
      let triggered = false
      Project.prototype.save = async function (...args) {
        if (!triggered && String(this._id) === String(project._id)) {
          triggered = true
          await Project.updateOne(
            { _id: project._id },
            { $set: { 'serviceItems.0.endDate': renewedEnd } }
          )
          const err = new Error('Version conflict')
          err.name = 'VersionError'
          throw err
        }
        return origSave.apply(this, args)
      }

      try {
        await runExpirationReminders()
      } finally {
        Project.prototype.save = origSave
      }

      assert.equal(triggered, true)
      const afterM7 = await Project.findById(project._id).lean()
      assert.equal(afterM7.serviceItems[0].endDate.getTime(), renewedEnd.getTime())
      assert.equal(afterM7.serviceItems[0].reminders.length, 0)
    } finally {
      globalThis.fetch = origFetch
      if (prevBrevo === undefined) delete process.env.BREVO_API_KEY
      else process.env.BREVO_API_KEY = prevBrevo
      if (prevFrom === undefined) delete process.env.MAIL_FROM_EMAIL
      else process.env.MAIL_FROM_EMAIL = prevFrom
    }
  })
})
