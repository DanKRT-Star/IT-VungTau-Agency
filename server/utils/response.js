export const fail = (res, status, message) =>
  res.status(status).json({ success: false, message })