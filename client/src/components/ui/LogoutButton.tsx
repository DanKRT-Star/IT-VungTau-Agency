import { useNavigate } from 'react-router-dom'
import { LogOut } from 'lucide-react'
import { useAuthStore } from '../../stores/useAuthStore'
import { resetAllStores } from '../../stores/resetAllStores'

export function LogoutButton() {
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
      className="btn btn-ghost gap-2 text-sm"
    >
      <LogOut className="size-4" aria-hidden="true" />
    </button>
  )
}