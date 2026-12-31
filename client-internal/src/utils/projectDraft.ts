import type { ProjectRenewal, ProjectServiceItem } from '../types/project'
import type { ServiceCatalog, ServicePackage } from '../types/service'
import type { Vendor } from '../types/vendor'
import { isDomainService as isDomainCatalog } from './serviceProjects'

export type Period = ServicePackage['unitPeriod']

// Một dòng gói dịch vụ đang soạn trong form tạo / sửa dự án
export interface DraftItem {
  uid: string
  // Có khi gói đã đăng ký trước đó (chỉ có ở form sửa)
  existingId?: string | null
  existingEndDate?: string
  existingStartDate?: string // ISO gốc từ server, dùng để không gửi lại ngày bắt đầu khi người dùng không đổi
  hasRenewals?: boolean
  // Các lần gia hạn đã lưu (chỉ có ở form sửa), hiển thị thành hàng liên kết bên dưới gói
  renewals?: ProjectRenewal[]
  isInitial?: boolean
  serviceId: string
  serviceName: string
  vendorId: string
  vendorName: string
  packageId: string | null
  packageName: string
  duration: number
  durationUnit: Period
  costPrice: number
  sellingPrice: number
  vatRate: number
  startDate: string // yyyy-MM-dd
}

// Ngày dạng yyyy-MM-dd theo giờ Việt Nam (UTC+7), khớp quy ước ngày của server.
// Không dùng toISOString().slice(0, 10) trực tiếp vì nó trả ngày UTC (sai ngày trong khoảng 0h-7h sáng giờ VN).
const VN_OFFSET_MS = 7 * 60 * 60 * 1000

export const toVnDateInput = (value: string | number | Date) => {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Date(parsed.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

export const todayInput = () => toVnDateInput(Date.now())

export const periodLabel = (p: Period) => (p === 'MONTH' ? 'tháng' : 'năm')

export const isDomain = (service?: ServiceCatalog | null) =>
  !!service && isDomainCatalog(service)

export const resolveVendor = (vendors: Vendor[], vendorId: ServicePackage['vendorId']) => {
  if (typeof vendorId === 'object' && vendorId !== null) {
    return { id: vendorId._id, name: vendorId.name }
  }
  const found = vendors.find((v) => v._id === vendorId)
  return { id: String(vendorId || ''), name: found ? found.name : 'Không xác định' }
}

export const calcLine = (item: DraftItem) => {
  const selling = item.sellingPrice * item.duration
  const vat = (selling * item.vatRate) / 100
  return { selling, vat }
}

export interface DraftTotals {
  serviceTotal: number
  vatTotal: number // VAT sau khi trừ phần giảm VAT
  discountExVat: number
  discountVat: number
  initialInvoiceTotal: number
  invoiceTotal: number
  grand: number
  profit: number
}

// Chỉ là bản XEM TRƯỚC cho người dùng; số liệu chính thức do backend tính (project.financials)
export const calcTotals = (
  items: DraftItem[],
  websiteDevFee: number,
  websiteDevCost: number,
  discount: number
): DraftTotals => {
  const lines = items.map(calcLine)
  const serviceTotal = lines.reduce((s, l) => s + l.selling, 0)
  const vatTotal = lines.reduce((s, l) => s + l.vat, 0)
  const costTotal = items.reduce((sum, item) => sum + item.costPrice * item.duration, 0)
  const invoiceTotal = websiteDevFee + serviceTotal + vatTotal

  const initialLines = items.filter((item) => item.isInitial !== false).map(calcLine)
  const initialServiceTotal = initialLines.reduce((s, l) => s + l.selling, 0)
  const initialVatTotal = initialLines.reduce((s, l) => s + l.vat, 0)
  const initialInvoiceTotal = websiteDevFee + initialServiceTotal + initialVatTotal

  // Giảm giá chỉ phân bổ lên hóa đơn gốc (phí web + các gói ban đầu, không gồm gói thêm sau)
  const appliedDiscount = Math.min(Math.max(discount, 0), initialInvoiceTotal)
  const discountExVat =
    initialInvoiceTotal > 0
      ? (appliedDiscount * (websiteDevFee + initialServiceTotal)) / initialInvoiceTotal
      : 0
  const discountVat = appliedDiscount - discountExVat
  return {
    serviceTotal,
    vatTotal: vatTotal - discountVat,
    discountExVat,
    discountVat,
    initialInvoiceTotal,
    invoiceTotal,
    grand: Math.max(0, invoiceTotal - appliedDiscount),
    profit: websiteDevFee - websiteDevCost + (serviceTotal - costTotal) - discountExVat,
  }
}

// Gói đã đăng ký: gửi kèm _id và endDate để backend giữ nguyên hạn.
// KHÔNG gửi status: backend giữ trạng thái gói theo DB.
export const toServiceItemPayload = (item: DraftItem): ProjectServiceItem => ({
  ...(item.existingId ? { _id: item.existingId } : {}),
  ...(item.existingEndDate ? { endDate: item.existingEndDate } : {}),
  serviceId: item.serviceId,
  vendorId: item.vendorId,
  packageId: item.packageId,
  packageName: item.packageName,
  duration: item.duration,
  durationUnit: item.durationUnit,
  costPrice: item.costPrice,
  sellingPrice: item.sellingPrice,
  vatRate: item.vatRate,
  // Gói cũ mà ngày bắt đầu không đổi: gửi lại đúng giá trị gốc. Nếu gửi 00:00Z của ngày đã chọn thì
  // gói có giờ lẻ sẽ bị server hiểu là "đổi ngày bắt đầu" và tính lại ngày hết hạn.
  startDate:
    item.existingStartDate && item.startDate === toVnDateInput(item.existingStartDate)
      ? item.existingStartDate
      : item.startDate && !Number.isNaN(new Date(item.startDate).getTime())
        ? new Date(item.startDate).toISOString()
        : new Date().toISOString(),
})

export const validateDiscount = (discount: number, invoiceTotal: number) =>
  discount < 0 || discount > invoiceTotal
    ? 'Giảm giá phải từ 0 và không được lớn hơn tổng hóa đơn.'
    : ''

/* ---------------------- Tên miền ---------------------- */

// Trích đuôi miền (".com", ".net", ".com.vn") từ tên gói gốc
export const extractDomainTld = (packageName: string) => {
  const trimmed = packageName.trim()
  const dotMatch = trimmed.match(/(\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)$/)
  if (dotMatch) return dotMatch[1].toLowerCase()
  const cleaned = trimmed.replace(/^tên\s*miền\s*/i, '').trim()
  if (!cleaned) return '.com'
  return cleaned.startsWith('.') ? cleaned.toLowerCase() : `.${cleaned.toLowerCase()}`
}

export const buildPreviewDomainName = (rawBase: string, packageName: string) => {
  const base = rawBase.trim().replace(/\s+/g, '') || 'TenMien'
  return `${base}${extractDomainTld(packageName)}`
}

// Tên miền đầy đủ: có dấu chấm và đuôi hợp lệ
export const isValidFullDomain = (value: string) =>
  /^(?!-)[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(value.trim())

// Tên gốc khi thuê miền: chỉ chữ, số và dấu gạch ngang ở giữa
export const isValidDomainBaseName = (value: string) =>
  /^[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/.test(value.trim())