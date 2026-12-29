// Chỉ ĐỌC: liệt kê dữ liệu có thể đã bị ảnh hưởng bởi các lỗi cũ.  node scripts/checkDataIssues.js
import 'dotenv/config'
import mongoose from 'mongoose'
import Project from '#models/Project.js'
import Customer from '#models/Customer.js'
import Vendor from '#models/Vendor.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'

const uri = process.env.MONGODB_CONNECTIONSTRING || process.env.MONGODB_URI || process.env.MONGO_URI
if (!uri) throw new Error('Chưa có chuỗi kết nối MongoDB trong biến môi trường')
await mongoose.connect(uri, { autoIndex: false, autoCreate: false })

const checkDuplicates = async (Model, field, label) => {
  const dups = await Model.aggregate([
    { $match: { [field]: { $type: 'string', $ne: '' } } },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ])
  for (const d of dups) {
    console.log(`[Trùng ${label}] ${d._id} (${d.count} bản ghi)`)
  }
}

await checkDuplicates(Customer, 'cccd', 'Customer.cccd')
await checkDuplicates(Customer, 'taxCode', 'Customer.taxCode')
await checkDuplicates(Vendor, 'taxCode', 'Vendor.taxCode')

const now = new Date()
for (const p of await Project.find({ archivedAt: null }).lean()) {
  for (const item of p.serviceItems || []) {
    if (['ACTIVE', 'EXPIRING_SOON'].includes(item.status) && item.endDate < now) {
      console.log(`[Quá hạn chưa xử lý] ${p.projectName} (${p.status}) / ${item.packageName}`)
    }
  }
}

const chains = new Map()
for (const adj of await InvoiceAdjustment.find().sort({ issuedAt: 1, _id: 1 }).lean()) {
  const key = String(adj.invoiceId)
  if (!chains.has(key)) chains.set(key, [])
  chains.get(key).push(adj)
}
for (const [id, chain] of chains) {
  const invoice = await Invoice.findById(id).lean()
  if (invoice && invoice.total !== chain[0].before.total) {
    console.log(
      `[Phiếu DC lệch] ${invoice.invoiceNumber}: hóa đơn ${invoice.total}, phiếu đầu tính từ ${chain[0].before.total}, ` +
        `số đúng theo phiếu cuối là ${chain.at(-1).after.total} hoặc theo hóa đơn, cần đối chiếu`
    )
  }
}
await mongoose.disconnect()
