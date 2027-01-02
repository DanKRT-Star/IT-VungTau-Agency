import { hasPermission } from '#domain/permissions.js'

// Phạm vi khách hàng một người được thao tác: customer.view_all thấy mọi khách hàng,
// còn lại chỉ khách hàng mình được gán phụ trách (supportStaffIds).
export const getCustomerScope = (user) =>
  hasPermission(user, 'customer.view_all') ? {} : { supportStaffIds: user._id }
