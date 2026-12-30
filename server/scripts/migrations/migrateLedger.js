// scripts/migrations/migrateLedger.js  —  chạy 1 lần:  node scripts/migrations/migrateLedger.js
// Idempotent: dự án nào đã có sổ cái thì bỏ qua. NHỚ BACKUP DB TRƯỚC.
// Chạy TRƯỚC khi deploy code mới (xem README.md).
import mongoose from 'mongoose'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import FinancialEvent from '#models/FinancialEvent.js'
import { createLegacyFinancialEvents } from '#domain/financials.js'
import { buildLedgerDocs } from '#domain/ledger.js'

await mongoose.connect(process.env.MONGODB_URI) // chỉnh theo biến môi trường của bạn

let migrated = 0
let skipped = 0
let eventCount = 0
const mismatches = []

// Gồm CẢ dự án đã archivedAt: số liệu của chúng đang nằm trong doanh thu
for await (const project of Project.find({}).lean().cursor()) {
  if (await FinancialEvent.exists({ projectId: project._id })) {
    skipped++
    continue
  }
  const events = project.financialEvents?.length
    ? project.financialEvents
    : createLegacyFinancialEvents(project)
  const customer = await Customer.findById(project.customerId).select('fullName').lean()

  const docs = buildLedgerDocs(events, {
    projectId: project._id,
    projectName: project.projectName,
    leadId: project.leadId,
    customerName: customer?.fullName,
  })
  if (docs.length) await FinancialEvent.insertMany(docs)
  eventCount += docs.length
  if (docs.length !== events.length) mismatches.push(String(project._id))

  // Hóa đơn cũ chưa có leadId: gán theo lead hiện tại của dự án
  await Invoice.updateMany(
    { projectId: project._id, leadId: { $exists: false } },
    { $set: { leadId: project.leadId ?? null } }
  )
  migrated++
}

console.log({ migrated, skipped, eventCount, mismatches })
await mongoose.disconnect()
