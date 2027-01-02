import { Router } from 'express'
import {
  addPortalTicketMessage,
  cancelPortalTicket,
  createPortalTicket,
  getPortalTicketById,
  getPortalTickets,
  updatePortalTicket,
} from './portalTicketController.js'

const router = Router()

router.get('/', getPortalTickets)
router.post('/', createPortalTicket)
router.get('/:id', getPortalTicketById)
router.patch('/:id', updatePortalTicket)
router.post('/:id/messages', addPortalTicketMessage)
router.post('/:id/cancel', cancelPortalTicket)

export default router
