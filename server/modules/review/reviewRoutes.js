import { Router } from 'express'
import { getStaffReviews } from './reviewController.js'

const router = Router()

router.get('/', getStaffReviews)

export default router
