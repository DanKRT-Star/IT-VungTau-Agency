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
import { requireProjectAccess } from '#utils/projectAccess.js'

const router = Router({ mergeParams: true })

const leadOrAdmin = requireProjectAccess(['ADMIN', 'LEAD'])

// Board & Columns
router.get('/', requireProjectAccess(), getBoard)
router.post('/columns', authorizeRole('admin', 'pm'), leadOrAdmin, createColumn)
router.patch('/columns/reorder', authorizeRole('admin', 'pm'), leadOrAdmin, reorderColumns)
router.patch('/columns/:columnId', authorizeRole('admin', 'pm'), leadOrAdmin, updateColumn)
router.delete('/columns/:columnId', authorizeRole('admin', 'pm'), leadOrAdmin, deleteColumn)

// Cards
router.get('/cards', requireProjectAccess(), listBoardCards)
// Mọi thành viên dự án đều tạo được thẻ (quyền chi tiết kiểm tra trong controller)
router.post('/cards', requireProjectAccess(), createCard)
router.get('/cards/:cardId', requireProjectAccess(), getCardDetail)
router.patch('/cards/:cardId', authorizeRole('admin', 'pm'), leadOrAdmin, updateCard)
// Admin / PM kéo tự do; dev chỉ kéo thẻ của mình giữa các cột không phải cột hoàn thành (kiểm tra trong controller)
router.patch('/cards/:cardId/move', requireProjectAccess(), moveCard)
router.delete('/cards/:cardId', authorizeRole('admin', 'pm'), leadOrAdmin, deleteCard)

// Card Tasks (Checklist & tiến độ %)
router.post('/cards/:cardId/tasks', requireProjectAccess(), createCardTask)
router.patch('/cards/:cardId/tasks/:taskId', requireProjectAccess(), updateCardTask)
router.delete('/cards/:cardId/tasks/:taskId', requireProjectAccess(), deleteCardTask)

// Card Comments (Cột phải trong modal)
router.post('/cards/:cardId/comments', requireProjectAccess(), createCardComment)

export default router