import 'dotenv/config'
import mongoose from 'mongoose'
import User from '#models/User.js'

const args = new Set(process.argv.slice(2))

const isLocalMongoUri = (uri) => {
  const withoutScheme = String(uri).replace(/^mongodb(\+srv)?:\/\//i, '')
  const authority = withoutScheme.split(/[/?]/, 1)[0]
  const hostList = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority
  if (!hostList || /^mongodb\+srv:\/\//i.test(uri)) return false
  const hosts = hostList.split(',').map((entry) => {
    const trimmed = entry.trim()
    if (trimmed.startsWith('[')) {
      const end = trimmed.indexOf(']')
      return end > 1 ? trimmed.slice(1, end).toLowerCase() : trimmed.toLowerCase()
    }
    return trimmed.split(':')[0].toLowerCase()
  })
  return hosts.length > 0 && hosts.every((h) => ['localhost', '127.0.0.1', '::1'].includes(h))
}

const main = async () => {
  const mongoUri = process.env.MONGO_URI
  if (!mongoUri) throw new Error('Thiếu biến môi trường MONGO_URI.')

  const isRemoteDatabase = !isLocalMongoUri(mongoUri)
  if (args.has('--apply') && isRemoteDatabase && !args.has('--confirm-production')) {
    throw new Error('Database từ xa cần cờ --confirm-production trước khi thay đổi index.')
  }

  await mongoose.connect(mongoUri)
  try {
    const indexes = await User.collection.indexes()
    const phoneIndexes = indexes.filter((index) => index.key?.phone === 1)
    const isPartialStringIndex = (index) =>
      index.unique && index.partialFilterExpression?.phone?.$type === 'string'
    const validIndex = phoneIndexes.find(isPartialStringIndex)
    const outdatedIndexes = phoneIndexes.filter((index) => !isPartialStringIndex(index))

    if (validIndex && outdatedIndexes.length === 0) {
      console.log('Index số điện thoại đã đúng; không cần migration.')
      return
    }

    const duplicatePhones = await User.aggregate([
      { $match: { phone: { $type: 'string' } } },
      { $group: { _id: '$phone', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $limit: 1 },
    ])
    if (duplicatePhones.length > 0) {
      throw new Error('Có số điện thoại trùng; cần xử lý dữ liệu trước khi tạo unique index.')
    }

    if (!args.has('--apply')) {
      console.log(
        `Index hiện tại (${outdatedIndexes.map((index) => index.name).join(', ') || 'chưa có'}) chưa đúng.`
      )
      console.log('Dry run: chạy lại với --apply để thay index.')
      return
    }

    for (const index of outdatedIndexes) {
      await User.collection.dropIndex(index.name)
    }
    if (!validIndex) {
      await User.collection.createIndex(
        { phone: 1 },
        {
          name: 'phone_unique_string',
          unique: true,
          partialFilterExpression: { phone: { $type: 'string' } },
        }
      )
    }
    console.log('Đã tạo unique index chỉ áp dụng cho phone dạng chuỗi.')
  } finally {
    await mongoose.disconnect()
  }
}

main().catch((error) => {
  console.error('[User phone index migration] Không thể hoàn tất:', error.message)
  process.exitCode = 1
})
