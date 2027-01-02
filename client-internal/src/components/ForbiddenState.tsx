import { ArrowLeft, Home, ShieldOff } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getDefaultRouteForUser } from '../configs/nav'
import { useAuthStore } from '../stores/useAuthStore'

export function ForbiddenState() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const fallbackRoute = getDefaultRouteForUser(user)

  return (
    <div className="flex min-h-[60svh] items-center justify-center p-4">
      <div
        role="alert"
        className="surface flex w-full max-w-md flex-col items-center gap-4 p-7 text-center"
      >
        <div className="flex size-14 items-center justify-center rounded-2xl border border-danger/25 bg-danger/10 text-danger">
          <ShieldOff className="size-7" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-widest text-danger uppercase">Lỗi 403</p>
          <h1 className="text-lg font-semibold tracking-tight text-fg">
            Không có quyền truy cập
          </h1>
          <p className="text-sm leading-relaxed text-fg-muted">
            Bạn không có quyền truy cập vào nội dung này. Vui lòng liên hệ quản trị viên nếu bạn
            cần được cấp thêm quyền.
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => navigate(fallbackRoute, { replace: true })}
            className="btn btn-primary"
          >
            <Home className="size-4 shrink-0" aria-hidden="true" />
            <span>Về trang khả dụng</span>
          </button>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="btn btn-ghost"
          >
            <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
            <span>Quay lại</span>
          </button>
        </div>
      </div>
    </div>
  )
}

export default ForbiddenState
