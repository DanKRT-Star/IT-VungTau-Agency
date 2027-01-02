import { Router } from 'express'
import {
  getMyNotifications,
  readAllMyNotifications,
  readMyNotification,
} from './notificationController.js'

const router = Router()

router.get('/', getMyNotifications)
router.patch('/read-all', readAllMyNotifications)
router.patch('/:id/read', readMyNotification)

export default router
