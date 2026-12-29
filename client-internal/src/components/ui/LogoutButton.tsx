import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { useAuthStore } from '../../stores/useAuthStore'
import { resetAllStores } from '../../stores/resetAllStores'

interface LogoutButtonProps {
  label?: string
  className?: string
}

export function LogoutButton({ label = 'Đăng xuất', className = 'btn btn-danger' }: LogoutButtonProps) {
  const navigate = useNavigate()
  const loading = useAuthStore((s) => s.loading)

  const handleSignOut = async () => {
    await useAuthStore.getState().signOut()
    // xóa toàn bộ dữ liệu của người trước (kể cả khóa localStorage cũ)
    resetAllStores()
    navigate('/login', { replace: true })
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={loading}
      className={`gap-1.5 ${className}`}
      aria-label={label}
      title={label}
    >
      <LogOut className="size-4 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}