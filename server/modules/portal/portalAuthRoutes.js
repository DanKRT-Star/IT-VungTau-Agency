import { Router } from 'express'
import { protectedCustomerRoute } from '#middlewares/authMiddleware.js'
import {
  signInLimiter,
  refreshLimiter,
  otpVerifyLimiter,
  otpResendLimiter,
  apiLimiter,
} from '#middlewares/rateLimiter.js'
import {
  signIn,
  verifyOtp,
  resendOtp,
  refreshToken,
  signOut,
  getMe,
  changePassword,
} from './portalAuthController.js'

const router = Router()

router.post('/signin', signInLimiter, signIn)
router.post('/verify-otp', otpVerifyLimiter, verifyOtp)
router.post('/resend-otp', otpResendLimiter, resendOtp)
router.post('/refresh', refreshLimiter, refreshToken)
router.post('/signout', signOut)

router.get('/me', protectedCustomerRoute, apiLimiter, getMe)
router.post('/change-password', protectedCustomerRoute, apiLimiter, changePassword)

export default router
