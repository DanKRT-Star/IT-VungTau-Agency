import { Router } from 'express'
import { requirePermission } from '#middlewares/authMiddleware.js'
import { chatSendLimiter } from '#middlewares/rateLimiter.js'
import {
  getStaffMessages,
  listStaffConversations,
  markStaffConversationRead,
  openOrCreateStaffConversation,
  postStaffMessage,
} from './chatController.js'

const router = Router()

router.use(requirePermission('customer.view'))
router.get('/conversations', listStaffConversations)
router.post('/conversations', openOrCreateStaffConversation)
router.get('/conversations/:id/messages', getStaffMessages)
router.post('/conversations/:id/messages', chatSendLimiter, postStaffMessage)
router.post('/conversations/:id/read', markStaffConversationRead)

export default router
