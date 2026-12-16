import mongoose from 'mongoose'
import fs from 'node:fs'

const uri = process.env.MONGODB_URI || process.env.MONGO_URI || process.env.DATABASE_URL
if (!uri) throw new Error('Thiếu MONGODB_URI trong .env')

const { EJSON } = mongoose.mongo.BSON
const dir = 'backup-before-workspace'
fs.mkdirSync(dir, { recursive: true })

await mongoose.connect(uri)
for (const name of ['boards', 'cards', 'cardcomments', 'projectmembers', 'projects']) {
  const docs = await mongoose.connection.collection(name).find({}).toArray()
  fs.writeFileSync(`${dir}/${name}.json`, EJSON.stringify(docs, null, 0, { relaxed: false }))
  console.log(name, docs.length)
}
await mongoose.disconnect()