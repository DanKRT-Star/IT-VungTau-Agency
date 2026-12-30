import { send } from '#utils/response.js'
import { getEffectivePermissions } from '#domain/permissions.js'
import User from '#models/User.js'
import { createPrincipalAuthHandlers } from '#services/principalAuthService.js'

const { changePassword } = createPrincipalAuthHandlers({
  Model: User,
  cookieName: 'refreshToken',
  principalType: 'user',
})

// GET /auth/me
// protectedRoute đã xác thực token và gắn user (không có hashedPassword) vào req.user
export const getMe = (req, res) => {
  const { _id, username, email, displayName, role, phone, isActive } = req.user
  return send(res, {
    user: {
      _id,
      username,
      email,
      displayName,
      role,
      permissions: getEffectivePermissions(req.user),
      phone: phone || '',
      isActive,
    },
  })
}

export { changePassword }
