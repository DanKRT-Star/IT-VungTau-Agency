import { isRouteErrorResponse, useRouteError } from 'react-router-dom'

export function RouteError() {
  const error = useRouteError()
  const isNotFound = isRouteErrorResponse(error) && error.status === 404

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-lg font-semibold text-fg">
        {isNotFound ? 'Không tìm thấy trang' : 'Đã có lỗi xảy ra'}
      </h1>
      <p className="max-w-md text-sm text-fg-soft">
        {isNotFound
          ? 'Trang bạn tìm không tồn tại.'
          : 'Trang không tải được, có thể do hệ thống vừa được cập nhật. Hãy tải lại trang để thử lại.'}
      </p>
      <div className="flex gap-2">
        <button type="button" onClick={() => window.location.reload()} className="btn btn-primary">
          Tải lại trang
        </button>
        <button
          type="button"
          onClick={() => window.location.assign('/services')}
          className="btn btn-ghost"
        >
          Về trang chủ
        </button>
      </div>
    </div>
  )
}

export default RouteError
