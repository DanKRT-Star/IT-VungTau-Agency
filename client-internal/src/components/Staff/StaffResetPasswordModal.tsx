import { KeyRound as IconKeyRound, X as IconX } from 'lucide-react'
import { useState } from 'react'
import { Check, Copy, Eye, EyeOff, Shuffle } from 'lucide-react'
import type { StaffAccount } from '../../types/auth'
import { FormModal } from '../ui/FormModal'
import { generatePassword } from '../../utils/generatePassword'

// Khớp backend: tối thiểu 8 ký tự, tối đa 72 byte (giới hạn của bcrypt)
const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_BYTES = 72

const validate = (password: string, confirm: string): string | null => {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`
  }
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return 'Mật khẩu quá dài.'
  }
  if (password !== confirm) return 'Mật khẩu nhập lại không khớp.'
  return null
}

interface Props {
  user: StaffAccount
  loading: boolean
  error: string | null
  onClose: () => void
  /** Trả về true khi server đã đổi mật khẩu thành công */
  onSubmit: (newPassword: string) => Promise<boolean>
}

export function StaffResetPasswordModal({ user, loading, error, onClose, onSubmit }: Props) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [visible, setVisible] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [copied, setCopied] = useState(false)

  const copyPassword = async () => {
    try {
      await navigator.clipboard.writeText(password)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Trình duyệt chặn clipboard: người dùng vẫn bôi đen sao chép tay được
    }
  }

  const fillGenerated = () => {
    const next = generatePassword()
    setPassword(next)
    setConfirm(next)
    setVisible(true) // phải thấy mật khẩu vừa tạo thì mới đưa lại cho nhân sự được
    setLocalError(null)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const message = validate(password, confirm)
    setLocalError(message)
    if (message) return
    if (await onSubmit(password)) setDone(true)
  }

  // Sau khi đổi thành công vẫn giữ modal để admin còn sao chép mật khẩu gửi cho nhân sự
  if (done) {
    return (
      <FormModal title="Đã đặt lại mật khẩu" onClose={onClose} maxWidth="max-w-md">
        <div className="space-y-4">
          <p className="text-sm text-fg-soft">
            Mật khẩu của <strong className="text-fg">{user.displayName}</strong> đã được đổi.
            Họ đã bị đăng xuất khỏi mọi thiết bị và cần đăng nhập lại bằng mật khẩu mới.
          </p>
          <div className="flex items-center gap-2 rounded-xl bg-surface/60 p-3">
            <code className="min-w-0 flex-1 break-all text-sm text-fg select-all">
              {visible ? password : '•'.repeat(password.length)}
            </code>
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              className="btn btn-ghost h-8 px-2"
              aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            >
              {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
            <button
              type="button"
              onClick={() => void copyPassword()}
              className="btn btn-soft h-8 gap-1.5 px-3 text-xs"
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? 'Đã chép' : 'Sao chép'}
            </button>
          </div>
          <p className="text-xs text-fg-muted">
            Mật khẩu chỉ hiển thị tại đây. Hãy gửi cho nhân sự qua kênh riêng và nhắc họ đổi lại sau
            khi đăng nhập.
          </p>
          <div className="flex justify-end">
            <button type="button" onClick={onClose} className="gap-1.5 btn btn-primary text-sm">
              <IconX className="size-4 shrink-0" aria-hidden />
              <span>Đóng</span>
            </button>
          </div>
        </div>
      </FormModal>
    )
  }

  const shownError = localError ?? error

  return (
    <FormModal
      title="Đặt lại mật khẩu"
      description={`Đặt mật khẩu mới cho ${user.displayName} (@${user.username}) mà không cần mật khẩu cũ. Họ sẽ bị đăng xuất khỏi mọi thiết bị.`}
      onClose={onClose}
      maxWidth="max-w-md"
      closeOnBackdrop={false}
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
        {shownError && (
          <div role="alert" className="alert-error py-2 text-xs">
            {shownError}
          </div>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="label mb-0!" htmlFor="reset-password">
              Mật khẩu mới
            </label>
            <button
              type="button"
              onClick={fillGenerated}
              className="inline-flex items-center gap-1 text-xs text-success hover:underline"
            >
              <Shuffle className="size-3.5" />
              Tạo ngẫu nhiên
            </button>
          </div>
          <div className="relative">
            <input
              id="reset-password"
              type={visible ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                setLocalError(null)
              }}
              placeholder={`Tối thiểu ${MIN_PASSWORD_LENGTH} ký tự`}
              className="field pr-11"
            />
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-fg-muted hover:text-fg-soft"
              aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            >
              {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="reset-password-confirm">
            Nhập lại mật khẩu mới
          </label>
          <input
            id="reset-password-confirm"
            type={visible ? 'text' : 'password'}
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => {
              setConfirm(e.target.value)
              setLocalError(null)
            }}
            className="field"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm" title={loading ? 'Đang đổi...' : 'Đặt lại mật khẩu'}>
            <IconKeyRound className="size-4 shrink-0" aria-hidden />
            <span className="max-sm:sr-only">{loading ? 'Đang đổi...' : 'Đặt lại mật khẩu'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}