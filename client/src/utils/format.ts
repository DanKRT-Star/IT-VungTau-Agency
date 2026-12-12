export const formatVND = (val = 0) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(val)

export const formatDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString('vi-VN') : '-'