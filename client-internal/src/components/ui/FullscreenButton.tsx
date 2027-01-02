import { Maximize2, Minimize2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

export function FullscreenButton() {
  const [supported] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenEnabled)
  )
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  )

  useEffect(() => {
    if (!supported) return
    const handleChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', handleChange)
    return () => document.removeEventListener('fullscreenchange', handleChange)
  }, [supported])

  if (!supported) return null

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await document.documentElement.requestFullscreen()
      }
    } catch {
      toast.error('Trình duyệt không cho phép bật chế độ toàn màn hình.')
    }
  }

  const label = isFullscreen
    ? 'Thoát chế độ tập trung (Esc)'
    : 'Bật chế độ tập trung (toàn màn hình)'

  return (
    <button
      type="button"
      onClick={() => void toggleFullscreen()}
      className={`btn btn-ghost size-9 px-0 py-0 ${isFullscreen ? 'bg-primary/12 text-primary' : ''}`}
      aria-label={label}
      aria-pressed={isFullscreen}
      title={label}
    >
      {isFullscreen ? (
        <Minimize2 className="size-4" aria-hidden />
      ) : (
        <Maximize2 className="size-4" aria-hidden />
      )}
    </button>
  )
}
