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
import { requirePermission } from '#middlewares/authMiddleware.js'
import { requireWorkspaceAccess, requireWorkspaceOpen } from '#domain/workspaceAccess.js'

const router = Router({ mergeParams: true })

const leadOrAdmin = requireWorkspaceAccess(['ADMIN', 'LEAD'])
// Mọi thao tác ghi lên bảng bị chặn khi dự án liên kết đã hoàn thành / hủy (bình luận vẫn được phép)
const open = requireWorkspaceOpen

// Board & Columns
router.get('/', requireWorkspaceAccess(), getBoard)
router.post('/columns', requirePermission('workspace.manage'), leadOrAdmin, open, createColumn)
router.patch('/columns/reorder', requirePermission('workspace.manage'), leadOrAdmin, open, reorderColumns)
router.patch('/columns/:columnId', requirePermission('workspace.manage'), leadOrAdmin, open, updateColumn)
router.delete('/columns/:columnId', requirePermission('workspace.manage'), leadOrAdmin, open, deleteColumn)

// Cards
router.get('/cards', requireWorkspaceAccess(), listBoardCards)
// Mọi thành viên workspace đều tạo được thẻ (quyền chi tiết kiểm tra trong controller)
router.post('/cards', requireWorkspaceAccess(), open, createCard)
router.get('/cards/:cardId', requireWorkspaceAccess(), getCardDetail)
router.patch('/cards/:cardId', requirePermission('workspace.manage'), leadOrAdmin, open, updateCard)
// Admin / PM kéo tự do; dev chỉ kéo thẻ của mình giữa các cột không phải cột hoàn thành (kiểm tra trong controller)
router.patch('/cards/:cardId/move', requireWorkspaceAccess(), open, moveCard)
router.delete('/cards/:cardId', requirePermission('workspace.manage'), leadOrAdmin, open, deleteCard)

// Card Tasks (Checklist & tiến độ %)
router.post('/cards/:cardId/tasks', requireWorkspaceAccess(), open, createCardTask)
router.patch('/cards/:cardId/tasks/:taskId', requireWorkspaceAccess(), open, updateCardTask)
router.delete('/cards/:cardId/tasks/:taskId', requireWorkspaceAccess(), open, deleteCardTask)

// Card Comments (Cột phải trong modal)
router.post('/cards/:cardId/comments', requireWorkspaceAccess(), createCardComment)

export default router