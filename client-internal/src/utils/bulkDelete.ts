import { toast } from 'sonner'
import type { BulkDeleteResult } from '../types/pagination'

export function notifyBulkDeleteResult(
  result: BulkDeleteResult,
  fallbackSuccessMessage: string
) {
  if (result.failedCount > 0) {
    const details = result.failed
      .slice(0, 3)
      .map((item) => item.reason)
      .join(' • ')
    const extra = result.failedCount > 3 ? ` (+${result.failedCount - 3} mục khác)` : ''
    toast.warning(
      `Đã xử lý ${result.deletedCount} mục, ${result.failedCount} mục không thể thực hiện`,
      { description: `${details}${extra}` }
    )
    return
  }

  toast.success(fallbackSuccessMessage)
}
