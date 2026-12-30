import { toVnShifted } from '#utils/time.js'
import PaymentTransaction from './PaymentTransaction.js'
import { resolveBankBin } from './vietqr.js'

const DEFAULT_MONTHLY_LIMIT = 45

export const getVnMonthKey = (value = new Date()) => {
  const vn = toVnShifted(value)
  const year = vn.getUTCFullYear()
  const month = String(vn.getUTCMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

export const getSePayConfig = (env = process.env) => {
  const apiKey = String(env.SEPAY_API_KEY || '').trim()
  const accountNo = String(env.SEPAY_VA_ACCOUNT_NO || '').trim()
  const bankName = String(env.SEPAY_BANK_NAME || 'BIDV').trim()
  const bankCode = String(env.SEPAY_BANK_CODE || bankName).trim()
  const bankBin = resolveBankBin({
    bankBin: env.SEPAY_BANK_BIN,
    bankCode,
    bankName,
  })
  const accountName = String(env.SEPAY_ACCOUNT_NAME || '').trim().toUpperCase()
  const rawLimit = Number.parseInt(String(env.SEPAY_MONTHLY_LIMIT ?? ''), 10)
  const monthlyLimit =
    Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100000) : DEFAULT_MONTHLY_LIMIT
  const explicitlyDisabled = String(env.SEPAY_ENABLED || '').toLowerCase() === 'false'
  const configured = Boolean(apiKey && accountNo)

  return {
    apiKey,
    bankName,
    bankBin,
    accountNo,
    accountName,
    monthlyLimit,
    explicitlyDisabled,
    configured,
  }
}

export const getStaticBankConfig = (env = process.env) => ({
  bankName: String(env.STATIC_BANK_NAME || '').trim(),
  accountNo: String(env.STATIC_BANK_ACCOUNT_NO || '').trim(),
  accountName: String(env.STATIC_BANK_ACCOUNT_NAME || '').trim().toUpperCase(),
})

export const getMonthlyIncomingCount = async (monthKey = getVnMonthKey()) =>
  PaymentTransaction.countDocuments({
    provider: 'SEPAY',
    vnMonthKey: monthKey,
    transferType: 'in',
  })

export const getPaymentAvailability = async () => {
  const sepay = getSePayConfig()
  const staticBank = getStaticBankConfig()
  const monthKey = getVnMonthKey()
  const monthlyUsed = await getMonthlyIncomingCount(monthKey)
  const remaining = Math.max(0, sepay.monthlyLimit - monthlyUsed)

  let disabledReason = ''
  if (sepay.explicitlyDisabled) {
    disabledReason = 'Thanh toán QR tự động đang tạm tắt để bảo trì.'
  } else if (!sepay.configured) {
    disabledReason = 'Chưa cấu hình đầy đủ thông tin tài khoản VA SePay.'
  } else if (monthlyUsed >= sepay.monthlyLimit) {
    disabledReason = `Đã đạt ngưỡng ${sepay.monthlyLimit} giao dịch tự động trong tháng ${monthKey}. Vui lòng dùng QR tĩnh.`
  }

  const autoQrEnabled = sepay.configured && !sepay.explicitlyDisabled && monthlyUsed < sepay.monthlyLimit

  return {
    autoQrConfigured: sepay.configured,
    autoQrEnabled,
    monthKey,
    monthlyUsed,
    monthlyLimit: sepay.monthlyLimit,
    remaining,
    disabledReason,
    dynamicBank: sepay.configured
      ? {
          bankName: sepay.bankName,
          bankBin: sepay.bankBin,
          accountNo: sepay.accountNo,
          accountName: sepay.accountName,
        }
      : null,
    staticBank,
  }
}
