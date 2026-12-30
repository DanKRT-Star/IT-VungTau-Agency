// Chạy MỘT LẦN từ thư mục server:  node scripts/migrations/migrate-support-structure.js
// Có thể chạy lại nhiều lần, không làm hỏng dữ liệu.
import 'dotenv/config'
import mongoose from 'mongoose'
import connectDB from '#config/db.js'

await connectDB()
const db = mongoose.connection.db

// 1) Vendor: supporterId (1 người) -> supporterIds (mảng). Dùng collection gốc vì schema mới không còn supporterId.
const vendors = db.collection('vendors')
const converted = await vendors.updateMany({ supporterId: { $exists: true } }, [
  {
    $set: {
      supporterIds: {
        $cond: [{ $ifNull: ['$supporterId', false] }, ['$supporterId'], []],
      },
    },
  },
  { $unset: 'supporterId' },
])
console.log(`Vendor đã chuyển supporterId -> supporterIds: ${converted.modifiedCount}`)

// 2) Báo cáo dữ liệu cũ cần admin bổ sung (script không tự đoán vai trò / nhân viên phụ trách)
const supportersNoRole = await db.collection('supporters').countDocuments({ role: { $exists: false } })
const vendorsIncomplete = await vendors.countDocuments({
  $or: [{ supporterIds: { $exists: false } }, { supporterIds: { $not: { $size: 2 } } }],
})
const customersNoStaff = await db.collection('customers').countDocuments({
  $or: [{ supportStaffIds: { $exists: false } }, { supportStaffIds: { $size: 0 } }],
})
console.log(`Người hỗ trợ chưa có vai trò (cần chọn PM / Kinh doanh): ${supportersNoRole}`)
console.log(`Nhà cung cấp chưa đủ 2 người hỗ trợ (1 PM + 1 KD): ${vendorsIncomplete}`)
console.log(`Khách hàng chưa có nhân viên phụ trách (chỉ admin thấy): ${customersNoStaff}`)

// 3) Index mới theo schema
for (const name of ['Customer', 'Vendor', 'Supporter']) {
  await (await import(`#models/${name}.js`)).default.syncIndexes()
}
console.log('Đã đồng bộ index.')
process.exit(0)