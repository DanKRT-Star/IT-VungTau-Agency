import axios from 'axios'

export const getApiErrorMessage = (err: unknown, fallback: string) => {
  if (axios.isAxiosError(err)) {
    const message = err.response?.data?.message
    if (message) return message
    if (err.response?.status === 403) return 'Bạn không có quyền thực hiện thao tác này'
    if (err.response?.status === 409) return 'Dữ liệu vừa được cập nhật, vui lòng tải lại và thử lại'
    if (err.response?.status === 429) return 'Bạn thao tác quá nhanh, vui lòng thử lại sau'
    if (!err.response) return 'Không kết nối được máy chủ'
  }
  return fallback
}

export const getErrorStatus = (err: unknown) =>
  axios.isAxiosError(err) ? err.response?.status : undefined