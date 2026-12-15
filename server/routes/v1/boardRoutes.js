import { Router } from 'express'
import {
  getBoard,
  createColumn,
  updateColumn,
  reorderColumns,
  deleteColumn,
} from '#controllers/boardController.js'
import {
  listBoardCards,
  getCardDetail,
  createCard,
  updateCard,
  moveCard,
  deleteCard,
  createCardTask,
  updateCardTask,
  deleteCardTask,
  createCardComment,
} from '#controllers/cardController.js'
import { authorizeRole } from '#middlewares/authMiddleWare.js'
import { requireProjectAccess, requireProjectOpen } from '#utils/projectAccess.js'

const router = Router({ mergeParams: true })

const leadOrAdmin = requireProjectAccess(['ADMIN', 'LEAD'])
// Mọi thao tác ghi lên bảng bị chặn khi dự án đã hoàn thành / hủy (bình luận vẫn được phép)
const open = requireProjectOpen

// Board & Columns
router.get('/', requireProjectAccess(), getBoard)
router.post('/columns', authorizeRole('admin', 'pm'), leadOrAdmin, open, createColumn)
router.patch('/columns/reorder', authorizeRole('admin', 'pm'), leadOrAdmin, open, reorderColumns)
router.patch('/columns/:columnId', authorizeRole('admin', 'pm'), leadOrAdmin, open, updateColumn)
router.delete('/columns/:columnId', authorizeRole('admin', 'pm'), leadOrAdmin, open, deleteColumn)

// Cards
router.get('/cards', requireProjectAccess(), listBoardCards)
// Mọi thành viên dự án đều tạo được thẻ (quyền chi tiết kiểm tra trong controller)
router.post('/cards', requireProjectAccess(), open, createCard)
router.get('/cards/:cardId', requireProjectAccess(), getCardDetail)
router.patch('/cards/:cardId', authorizeRole('admin', 'pm'), leadOrAdmin, open, updateCard)
// Admin / PM kéo tự do; dev chỉ kéo thẻ của mình giữa các cột không phải cột hoàn thành (kiểm tra trong controller)
router.patch('/cards/:cardId/move', requireProjectAccess(), open, moveCard)
router.delete('/cards/:cardId', authorizeRole('admin', 'pm'), leadOrAdmin, open, deleteCard)

// Card Tasks (Checklist & tiến độ %)
router.post('/cards/:cardId/tasks', requireProjectAccess(), open, createCardTask)
router.patch('/cards/:cardId/tasks/:taskId', requireProjectAccess(), open, updateCardTask)
router.delete('/cards/:cardId/tasks/:taskId', requireProjectAccess(), open, deleteCardTask)

// Card Comments (Cột phải trong modal)
router.post('/cards/:cardId/comments', requireProjectAccess(), createCardComment)

export default router