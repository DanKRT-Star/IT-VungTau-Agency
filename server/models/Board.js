import mongoose from 'mongoose'

// Cột của bảng: số lượng nhỏ (tối đa vài chục) nên nhúng trong Board.
// _id của subdocument chính là columnId mà Task sẽ tham chiếu sau này.
const columnSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 50 },
  // Số có khoảng cách (1000, 2000, ...) để dễ đổi thứ tự
  order: { type: Number, required: true },
  // Cột hoàn thành: task nằm ở đây được tính là xong (dùng cho tiến độ % và duyệt story)
  isDone: { type: Boolean, default: false },
})

// Mỗi dự án có đúng một Board. Những thứ tăng không giới hạn (task, user story,
// lịch sử, comment) sẽ nằm ở collection riêng và tham chiếu về boardId.
const boardSchema = new mongoose.Schema(
  {
    projectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
      unique: true,
    },
    columns: { type: [columnSchema], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
)

const Board = mongoose.model('Board', boardSchema)

export default Board