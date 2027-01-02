import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Shuffle,
  Unlock,
  UserPlus,
  X as IconX,
} from 'lucide-react'
import { useState } from 'react'
import type { Customer } from '../../types/customer'
import { formatTimestamp } from '../../utils/format'
import { generatePassword } from '../../utils/generatePassword'
import { Badge } from '../ui/Badge'
import { FormModal } from '../ui/FormModal'

const MIN_PASSWORD_LENGTH = 8
const MAX_PASSWORD_BYTES = 72
const USERNAME_PATTERN = /^[a-z0-9._-]{3,60}$/

const validatePasswordPair = (password: string, confirm: string): string | null => {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Mật khẩu phải có ít nhất ${MIN_PASSWORD_LENGTH} ký tự.`
  }
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return 'Mật khẩu quá dài.'
  }
  if (password !== confirm) return 'Mật khẩu nhập lại không khớp.'
  return null
}

function CredentialsResultModal({
  title,
  description,
  username,
  password,
  onClose,
}: {
  title: string
  description: string
  username: string
  password: string
  onClose: () => void
}) {
  const [visible, setVisible] = useState(true)
  const [copied, setCopied] = useState(false)

  const copyCredentials = async () => {
    try {
      await navigator.clipboard.writeText(`Tên đăng nhập: ${username}\nMật khẩu: ${password}`)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Trình duyệt chặn clipboard: người dùng vẫn bôi đen sao chép tay được
    }
  }

  return (
    <FormModal title={title} onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-sm text-fg-soft">{description}</p>
        <div className="space-y-2 rounded-xl border border-line bg-subtle/60 p-3 text-sm">
          <div>
            <span className="text-xs text-fg-muted">Tên đăng nhập: </span>
            <code className="font-semibold text-fg select-all">{username}</code>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-fg-muted">Mật khẩu: </span>
            <code className="min-w-0 flex-1 break-all font-semibold text-fg select-all">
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
              onClick={() => void copyCredentials()}
              className="btn btn-soft h-8 gap-1.5 px-3 text-xs"
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? 'Đã chép' : 'Sao chép'}
            </button>
          </div>
        </div>
        <p className="text-xs text-fg-muted">
          Mật khẩu chỉ hiển thị tại đây. Hãy gửi qua kênh riêng và nhắc khách hàng đổi mật khẩu ở
          lần đăng nhập đầu tiên.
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

function PortalPasswordModal({
  customer,
  mode,
  loading,
  error,
  onClose,
  onGrant,
  onReset,
}: {
  customer: Customer
  mode: 'grant' | 'reset'
  loading: boolean
  error: string | null
  onClose: () => void
  onGrant: (username: string, password: string) => Promise<boolean>
  onReset: (newPassword: string) => Promise<boolean>
}) {
  const isGrant = mode === 'grant'
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [visible, setVisible] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [doneCredentials, setDoneCredentials] = useState<{
    username: string
    password: string
  } | null>(null)

  const fillGenerated = () => {
    const next = generatePassword()
    setPassword(next)
    setConfirm(next)
    setVisible(true)
    setLocalError(null)
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const normalizedUsername = username.trim().toLowerCase()
    if (isGrant && !USERNAME_PATTERN.test(normalizedUsername)) {
      setLocalError(
        'Tên đăng nhập dài 3–60 ký tự, chỉ gồm chữ thường, số, dấu chấm, gạch dưới hoặc gạch ngang.'
      )
      return
    }
    const pwdError = validatePasswordPair(password, confirm)
    setLocalError(pwdError)
    if (pwdError) return

    if (isGrant) {
      if (await onGrant(normalizedUsername, password)) {
        setDoneCredentials({ username: normalizedUsername, password })
      }
    } else if (await onReset(password)) {
      setDoneCredentials({ username: customer.username || '', password })
    }
  }

  if (doneCredentials) {
    return (
      <CredentialsResultModal
        title={isGrant ? 'Đã cấp tài khoản cổng khách hàng' : 'Đã đặt lại mật khẩu'}
        description={
          isGrant
            ? `Tài khoản cổng khách hàng cho ${customer.fullName} đã được tạo.`
            : `Mật khẩu của ${customer.fullName} đã được đặt lại và các phiên đăng nhập cũ đã bị thu hồi.`
        }
        username={doneCredentials.username}
        password={doneCredentials.password}
        onClose={onClose}
      />
    )
  }

  const shownError = localError ?? error

  return (
    <FormModal
      title={isGrant ? 'Cấp tài khoản cổng khách hàng' : 'Đặt lại mật khẩu cổng khách hàng'}
      description={
        isGrant
          ? `Tạo tài khoản đăng nhập cổng khách hàng cho ${customer.fullName}.`
          : `Đặt mật khẩu mới cho @${customer.username}. Mọi phiên đăng nhập hiện tại của khách sẽ bị thu hồi.`
      }
      onClose={onClose}
      maxWidth="max-w-md"
      busy={loading}
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
        {shownError && (
          <div role="alert" className="alert-error py-2 text-xs">
            {shownError}
          </div>
        )}

        {isGrant && (
          <div>
            <label className="label" htmlFor="portal-username">
              Tên đăng nhập
            </label>
            <input
              id="portal-username"
              required
              autoFocus
              value={username}
              onChange={(e) => {
                setUsername(e.target.value)
                setLocalError(null)
              }}
              placeholder="vd: congty.abc"
              className="field"
            />
          </div>
        )}

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="label mb-0!" htmlFor="portal-password">
              {isGrant ? 'Mật khẩu khởi tạo' : 'Mật khẩu mới'}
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
              id="portal-password"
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
          <label className="label" htmlFor="portal-password-confirm">
            Nhập lại mật khẩu
          </label>
          <input
            id="portal-password-confirm"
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
          <button type="button" onClick={onClose} disabled={loading} className="gap-1.5 btn btn-ghost text-sm">
            <IconX className="size-4 shrink-0" aria-hidden />
            <span>Hủy</span>
          </button>
          <button type="submit" disabled={loading} className="gap-1.5 btn btn-primary text-sm">
            {isGrant ? <UserPlus className="size-4 shrink-0" aria-hidden /> : <KeyRound className="size-4 shrink-0" aria-hidden />}
            <span>{loading ? 'Đang xử lý...' : isGrant ? 'Cấp tài khoản' : 'Đặt lại mật khẩu'}</span>
          </button>
        </div>
      </form>
    </FormModal>
  )
}

interface Props {
  customer: Customer
  canManage: boolean
  loading: boolean
  error: string | null
  onClearError: () => void
  onGrant: (username: string, password: string) => Promise<boolean>
  onResetPassword: (newPassword: string) => Promise<boolean>
  onToggleStatus: (portalEnabled: boolean) => Promise<boolean>
}

export function CustomerPortalAccountCard({
  customer,
  canManage,
  loading,
  error,
  onClearError,
  onGrant,
  onResetPassword,
  onToggleStatus,
}: Props) {
  const [modalMode, setModalMode] = useState<'grant' | 'reset' | null>(null)
  const hasAccount = Boolean(customer.username)
  const lastLogin = customer.lastLoginAt ? formatTimestamp(customer.lastLoginAt) : null

  const handleToggleLock = () => {
    const nextEnabled = !customer.portalEnabled
    const confirmText = nextEnabled
      ? `Mở khóa tài khoản cổng khách hàng "@${customer.username}"?`
      : `Khóa tài khoản cổng khách hàng "@${customer.username}"? Khách hàng sẽ bị đăng xuất khỏi mọi thiết bị ngay lập tức.`
    if (!window.confirm(confirmText)) return
    void onToggleStatus(nextEnabled)
  }

  return (
    <div className="surface p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden />
            <h2 className="text-base font-semibold text-fg">Tài khoản cổng khách hàng</h2>
            {!hasAccount ? (
              <Badge tone="neutral">Chưa cấp tài khoản</Badge>
            ) : customer.portalEnabled ? (
              <Badge tone="success">Đang hoạt động</Badge>
            ) : (
              <Badge tone="danger">Đã khóa</Badge>
            )}
            {hasAccount && customer.mustChangePassword && (
              <Badge tone="warning">Cần đổi mật khẩu lần đầu</Badge>
            )}
          </div>

          {!hasAccount ? (
            <p className="text-sm text-fg-muted">
              Khách hàng chưa có tài khoản đăng nhập vào cổng khách hàng.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm text-fg-soft">
              <span>
                Tên đăng nhập: <strong className="font-semibold text-fg">@{customer.username}</strong>
              </span>
              <span>
                Đăng nhập gần nhất:{' '}
                <strong className="font-medium text-fg">
                  {lastLogin ? `${lastLogin.date} ${lastLogin.time}` : 'Chưa đăng nhập'}
                </strong>
              </span>
            </div>
          )}
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            {!hasAccount ? (
              <button
                type="button"
                onClick={() => {
                  onClearError()
                  setModalMode('grant')
                }}
                disabled={loading}
                className="gap-1.5 btn btn-primary"
              >
                <UserPlus className="size-4 shrink-0" aria-hidden />
                <span>Cấp tài khoản</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClearError()
                    setModalMode('reset')
                  }}
                  disabled={loading}
                  className="gap-1.5 btn btn-ghost"
                >
                  <KeyRound className="size-4 shrink-0" aria-hidden />
                  <span>Đặt lại mật khẩu</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleLock}
                  disabled={loading}
                  className={`gap-1.5 btn ${customer.portalEnabled ? 'btn-danger' : 'btn-info'}`}
                >
                  {customer.portalEnabled ? (
                    <>
                      <Lock className="size-4 shrink-0" aria-hidden />
                      <span>Khóa tài khoản</span>
                    </>
                  ) : (
                    <>
                      <Unlock className="size-4 shrink-0" aria-hidden />
                      <span>Mở khóa</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {modalMode && (
        <PortalPasswordModal
          customer={customer}
          mode={modalMode}
          loading={loading}
          error={error}
          onClose={() => {
            onClearError()
            setModalMode(null)
          }}
          onGrant={onGrant}
          onReset={onResetPassword}
        />
      )}
    </div>
  )
}
