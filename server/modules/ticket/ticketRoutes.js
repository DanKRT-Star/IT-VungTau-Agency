import { Router } from 'express'
import { requireAnyPermission, requirePermission } from '#middlewares/authMiddleware.js'
import {
  addStaffTicketMessage,
  createTicketOnBehalf,
  getEligibleInvoicesForTicket,
  getTicketById,
  getTicketConfig,
  getTickets,
  updateTicketStatus,
} from './ticketController.js'

const router = Router()

router.get(
  '/config',
  requireAnyPermission(
    'ticket.view',
    'ticket.create',
    'ticket.manage',
    'project.view',
    'project.manage'
  ),
  getTicketConfig
)
router.get('/eligible-invoices', requirePermission('ticket.create'), getEligibleInvoicesForTicket)
router.get('/', requirePermission('ticket.view'), getTickets)
router.post('/', requirePermission('ticket.create'), createTicketOnBehalf)
router.get('/:id', requirePermission('ticket.view'), getTicketById)
router.patch(
  '/:id/status',
  requireAnyPermission(
    'ticket.manage',
    'ticket.approve_profile',
    'ticket.approve_service',
    'invoice.update_payment'
  ),
  updateTicketStatus
)
router.post('/:id/messages', requirePermission('ticket.manage'), addStaffTicketMessage)

export default router
