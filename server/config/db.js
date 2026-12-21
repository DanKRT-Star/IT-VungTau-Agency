import mongoose from 'mongoose'
import logger from '#utils/logger.js'

const connectDB = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error('Thiếu biến môi trường MONGO_URI trong file .env')
  }
  await mongoose.connect(process.env.MONGO_URI)
  logger.info('[MongoDB] Đã kết nối thành công tới Atlas')
}

export default connectDB