// models/JobLock.js
// Khóa mượn (lease) cho các job nền: mỗi job một document, _id = tên job.
// Dùng để job quét hạn không chạy chồng nhau giữa cron, nhiều instance server và nút "chạy thủ công".
import mongoose from 'mongoose'

const jobLockSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  owner: { type: String, default: '' },
  lockedUntil: { type: Date, required: true, default: () => new Date(0) },
})

const JobLock = mongoose.model('JobLock', jobLockSchema)
export default JobLock
