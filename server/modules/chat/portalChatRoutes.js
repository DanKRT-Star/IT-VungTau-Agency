import { Router } from 'express'
import { chatSendLimiter } from '#middlewares/rateLimiter.js'
import {
  getPortalConversation,
  getPortalMessages,
  markPortalConversationRead,
  postPortalMessage,
} from './chatController.js'

const router = Router()

router.get('/conversation', getPortalConversation)
router.get('/conversation/messages', getPortalMessages)
router.post('/conversation/messages', chatSendLimiter, postPortalMessage)
router.post('/conversation/read', markPortalConversationRead)

export default router
