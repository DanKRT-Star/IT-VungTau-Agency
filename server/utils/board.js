import Board from '#models/Board.js'

export const ORDER_STEP = 1000
export const MAX_COLUMNS = 12

export const DEFAULT_COLUMNS = [
  { name: 'Cần làm', isDone: false },
  { name: 'Đang làm', isDone: false },
  { name: 'Review', isDone: false },
  { name: 'Xong', isDone: true },
]

// Dữ liệu Board mặc định cho một workspace (4 cột)
export const buildDefaultBoard = (workspaceId, createdBy = null) => ({
  workspaceId,
  createdBy,
  columns: DEFAULT_COLUMNS.map((column, index) => ({
    name: column.name,
    order: (index + 1) * ORDER_STEP,
    isDone: column.isDone,
  })),
})

// Lấy Board của workspace; chưa có thì tạo luôn bảng mặc định.
// Index unique trên workspaceId đảm bảo không bao giờ có hai Board cho một workspace.
export const ensureBoard = async (workspaceId, userId = null) => {
  const existing = await Board.findOne({ workspaceId })
  if (existing) return existing

  try {
    return await Board.create(buildDefaultBoard(workspaceId, userId))
  } catch (error) {
    // Có request khác vừa tạo xong: đọc lại bản đó
    if (error?.code === 11000) return Board.findOne({ workspaceId })
    throw error
  }
}

export const serializeBoard = (board) => {
  const data = typeof board.toObject === 'function' ? board.toObject() : board
  return {
    _id: data._id,
    workspaceId: data.workspaceId,
    columns: [...data.columns]
      .sort((a, b) => a.order - b.order)
      .map((column) => ({
        _id: column._id,
        name: column.name,
        order: column.order,
        isDone: column.isDone,
      })),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  }
}