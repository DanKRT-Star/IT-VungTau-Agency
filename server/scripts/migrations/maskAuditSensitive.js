// Che CCCD / mã số thuế đã lỡ ghi nguyên văn trong AuditLog.details.changes (chạy một lần).
//   node scripts/migrations/maskAuditSensitive.js          -> chỉ đếm, không sửa
//   node scripts/migrations/maskAuditSensitive.js --apply  -> sửa thật (nên backup collection auditlogs trước)
import 'dotenv/config'
import mongoose from 'mongoose'
import AuditLog from '#models/AuditLog.js'
import { maskIdentifier } from '#utils/auditLogger.js'

const FIELDS = ['cccd', 'taxCode']
const apply = process.argv.includes('--apply')

const isMasked = (value) => typeof value !== 'string' || /^\*+.{0,4}$/.test(value)

await mongoose.connect(process.env.MONGO_URI)
let touched = 0
const cursor = AuditLog.find({ 'details.changes.field': { $in: FIELDS } })
  .lean()
  .cursor()
for await (const log of cursor) {
  let changed = false
  for (const change of log.details?.changes ?? []) {
    if (!FIELDS.includes(change.field)) continue
    for (const key of ['before', 'after']) {
      if (change[key] != null && !isMasked(change[key])) {
        change[key] = maskIdentifier(change[key])
        changed = true
      }
    }
  }
  if (changed) {
    touched += 1
    if (apply) {
      // AuditLog chặn sửa ở tầng model; script bảo trì này ghi thẳng vào collection
      await AuditLog.collection.updateOne(
        { _id: log._id },
        { $set: { 'details.changes': log.details.changes } }
      )
    }
  }
}
console.log(`${apply ? 'Đã che' : 'Cần che'} ${touched} bản ghi.`)
await mongoose.disconnect()
