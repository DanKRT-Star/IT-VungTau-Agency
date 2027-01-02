import Customer from '#models/Customer.js'
import { isOtpEnabled } from '#utils/otp.js'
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
  updateTwoFactor,
} = createPrincipalAuthHandlers({
  Model: Customer,
  cookieName: 'customerRefreshToken',
  principalType: 'customer',
})

const getMe = (req, res) =>
  send(res, {
    customer: toPortalCustomer(req.customer),
    systemOtpEnabled: isOtpEnabled(),
  })

export {
  signIn,
  verifyOtp,
  resendOtp,
  refreshToken,
  signOut,
  getMe,
  changePassword,
  updateTwoFactor,
}
