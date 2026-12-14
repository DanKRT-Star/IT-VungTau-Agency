import 'dotenv/config'
import mongoose from 'mongoose'
import Project from '#models/Project.js'
import Card from '#models/Card.js'
import { parseDeadline } from '#utils/time.js'

// Chuẩn hóa deadline đã lưu về 00:00 UTC của ngày (ngày tính theo giờ Việt Nam),
// khớp quy ước của parseDeadline và staffKpi.dueAt.
// Mặc định chỉ chạy thử (dry run): thêm --apply để ghi, database từ xa cần thêm --confirm-production.
// Ghi trực tiếp qua collection nên KHÔNG đổi updatedAt (KPI dùng updatedAt của thẻ để tìm thẻ bị bỏ quên).

const args = new Set(process.argv.slice(2))
const BATCH_SIZE = 500
const TARGETS = [
  ['Project', Project],
  ['Card', Card],
]

const main = async () => {
  const mongoUri = process.env.MONGO_URI
  if (!mongoUri) throw new Error('Thiếu biến môi trường MONGO_URI.')

  const mongoHost = new URL(mongoUri).hostname
  const isRemoteDatabase = !['localhost', '127.0.0.1', '::1'].includes(mongoHost)
  const apply = args.has('--apply')
  if (apply && isRemoteDatabase && !args.has('--confirm-production')) {
    throw new Error('Database từ xa cần cờ --confirm-production trước khi sửa dữ liệu.')
  }

  await mongoose.connect(mongoUri)
  try {
    for (const [label, Model] of TARGETS) {
      const collection = Model.collection
      const cursor = collection.find({ deadline: { $type: 'date' } }, { projection: { deadline: 1 } })

      let scanned = 0
      let changed = 0
      let operations = []
      const samples = []

      for await (const doc of cursor) {
        scanned += 1
        const { value } = parseDeadline(doc.deadline)
        if (!value || value.getTime() === doc.deadline.getTime()) continue

        changed += 1
        if (samples.length < 5) {
          samples.push(`${doc._id}: ${doc.deadline.toISOString()} -> ${value.toISOString()}`)
        }
        if (apply) {
          operations.push({
            updateOne: { filter: { _id: doc._id }, update: { $set: { deadline: value } } },
          })
          if (operations.length >= BATCH_SIZE) {
            await collection.bulkWrite(operations, { ordered: false })
            operations = []
          }
        }
      }
      if (operations.length > 0) await collection.bulkWrite(operations, { ordered: false })

      console.log(`[${label}] Có deadline: ${scanned}, cần chuẩn hóa: ${changed}${apply ? ' (đã ghi)' : ''}`)
      for (const sample of samples) console.log(`  ${sample}`)
    }
    if (!apply) console.log('Dry run: chạy lại với --apply để ghi thay đổi.')
  } finally {
    await mongoose.disconnect()
  }
}

main().catch((error) => {
  console.error('[Normalize deadlines] Không thể hoàn tất:', error.message)
  process.exitCode = 1
})
