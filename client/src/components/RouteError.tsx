import { isRouteErrorResponse, useRouteError } from 'react-router-dom'
import { Button } from './ui/button'

// Hiện khi một trang bị lỗi lúc render hoặc không tải được (thường do vừa có bản cập nhật mới trên server).
// Không có màn hình này thì lỗi sẽ làm cả ứng dụng trắng trang.
export function RouteError() {
  const error = useRouteError()
  const isNotFound = isRouteErrorResponse(error) && error.status === 404

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-lg font-semibold">
        {isNotFound ? 'Không tìm thấy trang' : 'Đã có lỗi xảy ra'}
      </h1>
      <p className="max-w-md text-sm text-mist-300">
        {isNotFound
          ? 'Trang bạn tìm không tồn tại.'
          : 'Trang không tải được, có thể do hệ thống vừa được cập nhật. Hãy tải lại trang để thử lại.'}
      </p>
      <div className="flex gap-2">
        <Button onClick={() => window.location.reload()}>Tải lại trang</Button>
        <Button variant="outline" onClick={() => window.location.assign('/dashboard')}>
          Về trang chủ
        </Button>
      </div>
    </div>
  )
}

export default RouteError