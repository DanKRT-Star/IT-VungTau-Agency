import Customer from '#models/Customer.js'
import { send } from '#utils/response.js'
import { createPrincipalAuthHandlers } from '#services/principalAuthService.js'
import { toPortalCustomer } from './portalDto.js'

const {
  signIn,
  verifyOtp,
  resendOtp,
  refreshToken,
  signOut,
  changePassword,
} = createPrincipalAuthHandlers({
  Model: Customer,
  cookieName: 'customerRefreshToken',
  principalType: 'customer',
})

const getMe = (req, res) => send(res, { customer: toPortalCustomer(req.customer) })

export {
  signIn,
  verifyOtp,
  resendOtp,
  refreshToken,
  signOut,
  getMe,
  changePassword,
}
