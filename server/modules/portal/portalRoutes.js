import { Router } from 'express'
import portalTicketRoutes from '#modules/ticket/portalTicketRoutes.js'
import portalChatRoutes from '#modules/chat/portalChatRoutes.js'
import notificationRoutes from '#modules/notification/notificationRoutes.js'
import { portalGlobalSearch } from './portalSearchController.js'
import {
  getPortalInvoiceById,
  getPortalInvoicePaymentConfig,
  getPortalInvoices,
  getPortalInvoicesSummary,
  createPortalInvoicePaymentIntent,
} from './portalInvoiceController.js'
import {
  getPortalCatalog,
  getPortalProjectById,
  getPortalProjects,
  getPortalServices,
} from './portalServiceController.js'

const router = Router()

router.get('/catalog', getPortalCatalog)
router.get('/search', portalGlobalSearch)
router.get('/services', getPortalServices)
router.get('/projects', getPortalProjects)
router.get('/projects/:id', getPortalProjectById)
router.get('/invoices/payment-config', getPortalInvoicePaymentConfig)
router.get('/invoices/summary', getPortalInvoicesSummary)
router.get('/invoices', getPortalInvoices)
router.post('/invoices/:id/payment-intent', createPortalInvoicePaymentIntent)
router.get('/invoices/:id', getPortalInvoiceById)
router.use('/tickets', portalTicketRoutes)
router.use('/chat', portalChatRoutes)
router.use('/notifications', notificationRoutes)

export default router
