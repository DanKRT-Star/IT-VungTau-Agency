import { Router } from 'express'
import { globalSearch } from './searchController.js'

const router = Router()

router.get('/', globalSearch)

export default router
