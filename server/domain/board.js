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

// Xóa index cũ (như `projectId_1` từ thời Board gắn với Project) khiến mọi Board mới không có projectId bị lỗi trùng `null`
export const cleanupLegacyBoardIndexes = async () => {
  let indexes = []
  try {
    indexes = await Board.collection.indexes()
  } catch (error) {
    // Collection chưa tồn tại trên DB mới
    if (error?.code === 26 || error?.codeName === 'NamespaceNotFound') return
    throw error
  }

  for (const idx of indexes) {
    const keys = Object.keys(idx?.key || {})
    if (idx?.name === '_id_') continue
    if (keys.length === 1 && keys[0] === 'workspaceId') continue
    if (keys.includes('projectId') || idx?.unique) {
      try {
        await Board.collection.dropIndex(idx.name)
      } catch (error) {
        if (error?.code !== 27 && error?.codeName !== 'IndexNotFound') throw error
      }
    }
  }

  await Board.syncIndexes()
}

// Lấy Board của workspace; chưa có thì tạo luôn bảng mặc định.
// Index unique trên workspaceId đảm bảo không bao giờ có hai Board cho một workspace.
export const ensureBoard = async (workspaceId, userId = null) => {
  const existing = await Board.findOne({ workspaceId })
  if (existing) return existing

  try {
    return await Board.create(buildDefaultBoard(workspaceId, userId))
  } catch (error) {
    if (error?.code === 11000) {
      const race = await Board.findOne({ workspaceId })
      if (race) return race

      // Nếu lỗi 11000 không đến từ workspaceId (vd: index cũ projectId_1), dọn index cũ rồi tạo lại
      await cleanupLegacyBoardIndexes()
      try {
        return await Board.create(buildDefaultBoard(workspaceId, userId))
      } catch (retryError) {
        if (retryError?.code === 11000) {
          const retryRace = await Board.findOne({ workspaceId })
          if (retryRace) return retryRace
        }
        throw retryError
      }
    }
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
