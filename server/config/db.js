import mongoose from 'mongoose'

const connectDB = async () => {
  if (!process.env.MONGO_URI) {
    throw new Error('Thiếu biến môi trường MONGO_URI trong file .env')
  }
  await mongoose.connect(process.env.MONGO_URI)
  console.log('[MongoDB] Đã kết nối thành công tới Atlas')
}

export default connectDB