export const BANK_BINS = {
  BIDV: '970418',
  VCB: '970436',
  VIETCOMBANK: '970436',
  MB: '970422',
  MBBANK: '970422',
  ACB: '970416',
  TPB: '970423',
  TPBANK: '970423',
  VPB: '970432',
  VPBANK: '970432',
  ICB: '970415',
  VIETINBANK: '970415',
  OCB: '970448',
  MSB: '970426',
  KLB: '970452',
  KIENLONGBANK: '970452',
  STB: '970403',
  SACOMBANK: '970403',
  TCB: '970407',
  TECHCOMBANK: '970407',
}

export const resolveBankBin = ({ bankBin, bankCode, bankName } = {}) => {
  const direct = String(bankBin || '').trim()
  if (/^\d{6}$/.test(direct)) return direct
  const codeKey = String(bankCode || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
  if (BANK_BINS[codeKey]) return BANK_BINS[codeKey]
  const nameKey = String(bankName || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
  if (BANK_BINS[nameKey]) return BANK_BINS[nameKey]
  return '970418'
}

const tlv = (tag, value) => {
  const str = String(value ?? '')
  return `${tag}${String(str.length).padStart(2, '0')}${str}`
}

// Chuẩn CRC-16/CCITT-FALSE theo đặc tả EMVCo / NAPAS 247 VietQR
export const crc16Ccitt = (input) => {
  let crc = 0xffff
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8
    for (let j = 0; j < 8; j += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff
      } else {
        crc = (crc << 1) & 0xffff
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

export const sanitizeQrMemo = (value, maxLength = 25) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)

// Sinh chuỗi VietQR chuẩn EMVCo (chuyển khoản nhanh NAPAS 247 tới số tài khoản / số VA)
export const buildVietQrPayload = ({ bankBin, accountNo, amount = 0, memo = '' }) => {
  const bin = String(bankBin || '').trim()
  const acc = String(accountNo || '').trim()
  if (!/^\d{6}$/.test(bin)) {
    throw new Error('Mã BIN ngân hàng phải gồm đúng 6 chữ số.')
  }
  if (!acc || acc.length > 32) {
    throw new Error('Số tài khoản / số VA không hợp lệ.')
  }

  const normalizedAmount = Math.round(Number(amount || 0))
  const isDynamic = Number.isFinite(normalizedAmount) && normalizedAmount > 0

  const beneficiary = tlv('00', bin) + tlv('01', acc)
  const merchantAccount = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA')

  let payload =
    tlv('00', '01') +
    tlv('01', isDynamic ? '12' : '11') +
    tlv('38', merchantAccount) +
    tlv('53', '704')

  if (isDynamic) {
    payload += tlv('54', String(normalizedAmount))
  }

  payload += tlv('58', 'VN')

  const cleanMemo = sanitizeQrMemo(memo, 25)
  if (cleanMemo) {
    payload += tlv('62', tlv('08', cleanMemo))
  }

  const withCrcPrefix = `${payload}6304`
  return `${withCrcPrefix}${crc16Ccitt(withCrcPrefix)}`
}
