import { z } from 'zod'

const customerBaseSchema = z.object({
  customerType: z.enum(['individual', 'business']),
  fullName: z.string().trim().min(1, 'Vui lòng nhập họ tên / tên doanh nghiệp'),
  phone: z.string().trim().min(1, 'Vui lòng nhập số điện thoại'),
  email: z.string().trim().email('Email không hợp lệ'),
  address: z.string(),
  cccd: z.string().trim(),
  taxCode: z.string().trim(),
  representativeName: z.string().trim(),
  representativePhone: z.string().trim(),
  // Nhân viên của công ty phụ trách (1 PM + 1 kinh doanh), gửi lên backend dạng supportStaffIds
  pmId: z.string(),
  salesId: z.string(),
})

type CustomerBaseValues = z.infer<typeof customerBaseSchema>

// Trả về danh sách lỗi theo loại khách hàng; dùng chung cho form thêm/sửa/chi tiết
const getCustomerTypeIssues = (v: CustomerBaseValues) => {
  const issues: { path: keyof CustomerBaseValues; message: string }[] = []
  if (v.customerType === 'individual') {
    if (!/^\d{12}$/.test(v.cccd)) {
      issues.push({ path: 'cccd', message: 'CCCD phải gồm 12 chữ số' })
    }
  } else {
    if (!/^\d{10}(-\d{3})?$/.test(v.taxCode)) {
      issues.push({ path: 'taxCode', message: 'Mã số thuế gồm 10 số (hoặc 10 số-3 số cho chi nhánh)' })
    }
    if (!v.representativeName) {
      issues.push({ path: 'representativeName', message: 'Vui lòng nhập tên người đại diện' })
    }
    if (!v.representativePhone) {
      issues.push({ path: 'representativePhone', message: 'Vui lòng nhập SĐT người đại diện' })
    }
  }
  return issues
}

// required = true khi tạo mới (bắt buộc đủ 1 PM + 1 kinh doanh); khi sửa chỉ cần chọn đủ cả hai hoặc không chọn
const getSupportStaffIssues = (v: CustomerBaseValues, required: boolean) => {
  const issues: { path: 'pmId' | 'salesId'; message: string }[] = []
  if (required || v.pmId || v.salesId) {
    if (!v.pmId) issues.push({ path: 'pmId', message: 'Vui lòng chọn Kĩ thuật phụ trách' })
    if (!v.salesId) {
      issues.push({ path: 'salesId', message: 'Vui lòng chọn nhân viên kinh doanh phụ trách' })
    }
  }
  return issues
}

// Dùng cho form sửa
export const customerSchema = customerBaseSchema.superRefine((v, ctx) => {
  for (const issue of [...getCustomerTypeIssues(v), ...getSupportStaffIssues(v, false)]) {
    ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
  }
})

// Dùng cho form thêm mới
export const customerCreateSchema = customerBaseSchema.superRefine((v, ctx) => {
  for (const issue of [...getCustomerTypeIssues(v), ...getSupportStaffIssues(v, true)]) {
    ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
  }
})

export type CustomerFormValues = z.infer<typeof customerSchema>

export const customerDetailSchema = customerBaseSchema
  .extend({ note: z.string() })
  .superRefine((v, ctx) => {
    for (const issue of [...getCustomerTypeIssues(v), ...getSupportStaffIssues(v, false)]) {
      ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
    }
  })

// Người hỗ trợ phía nhà cung cấp: đúng 1 PM + 1 kinh doanh
const vendorFields = {
  name: z.string().trim().min(1, 'Vui lòng nhập tên nhà cung cấp'),
  taxCode: z.string().trim().min(1, 'Vui lòng nhập mã số thuế'),
  address: z.string(),
  pmSupporterId: z.string(),
  salesSupporterId: z.string(),
}

const getSupporterPairIssues = (
  v: { pmSupporterId: string; salesSupporterId: string },
  required: boolean
) => {
  const issues: { path: 'pmSupporterId' | 'salesSupporterId'; message: string }[] = []
  if (required || v.pmSupporterId || v.salesSupporterId) {
    if (!v.pmSupporterId) {
      issues.push({ path: 'pmSupporterId', message: 'Vui lòng chọn PM phía nhà cung cấp' })
    }
    if (!v.salesSupporterId) {
      issues.push({
        path: 'salesSupporterId',
        message: 'Vui lòng chọn nhân viên kinh doanh phía nhà cung cấp',
      })
    }
  }
  return issues
}

export const vendorSchema = z.object(vendorFields).superRefine((v, ctx) => {
  for (const issue of getSupporterPairIssues(v, true)) {
    ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
  }
})

// Sửa: nhà cung cấp cũ có thể chưa đủ 2 người, chỉ bắt buộc khi đã chọn một trong hai
export const vendorEditSchema = z.object(vendorFields).superRefine((v, ctx) => {
  for (const issue of getSupporterPairIssues(v, false)) {
    ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
  }
})

export const supporterSchema = z.object({
  role: z.enum(['pm', 'sales'], { message: 'Vui lòng chọn vai trò' }),
  fullName: z.string().trim().min(1, 'Vui lòng nhập họ tên'),
  phone: z.string().trim().min(1, 'Vui lòng nhập số điện thoại'),
  email: z.string().trim().email('Email không hợp lệ').optional().or(z.literal('')),
  note: z.string(),
})

export const serviceSchema = z.object({
  name: z.string().trim().min(1, 'Vui lòng nhập tên dịch vụ'),
  code: z.string().trim().min(1, 'Vui lòng nhập mã dịch vụ'),
  description: z.string(),
})

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Vui lòng nhập tên đăng nhập'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
})

export const staffCreateSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Tên đăng nhập tối thiểu 3 ký tự')
    .max(50, 'Tên đăng nhập tối đa 50 ký tự')
    .regex(/^[a-z0-9._-]+$/, 'Tên đăng nhập chỉ gồm chữ thường không dấu, số và . _ -'),
  email: z.string().trim().email('Email không hợp lệ'),
  displayName: z.string().trim().min(1, 'Vui lòng nhập tên hiển thị'),
  phone: z.string(),
  password: z
    .string()
    .min(8, 'Mật khẩu phải có ít nhất 8 ký tự')
    .refine((v) => new TextEncoder().encode(v).length <= 72, {
      message: 'Mật khẩu tối đa 72 byte (ký tự có dấu chiếm nhiều byte hơn)',
    }),
  // Role là mẫu quyền do backend định nghĩa (có thể có mẫu mới) nên không khóa cứng danh sách
  role: z.string().min(1, 'Vui lòng chọn vai trò'),
})

export const staffEditSchema = z.object({
  displayName: z.string().trim().min(1, 'Vui lòng nhập tên hiển thị'),
  email: z.string().trim().email('Email không hợp lệ'),
  phone: z.string(),
  role: z.string().min(1, 'Vui lòng chọn vai trò'),
  isActive: z.boolean(),
})

export const packageSchema = z.object({
  vendorId: z.string().min(1, 'Vui lòng chọn nhà cung cấp'),
  packageName: z.string().trim().min(1, 'Vui lòng nhập tên gói'),
  costPrice: z.number().min(0, 'Giá vốn không được âm'),
  sellingPrice: z.number().min(0, 'Giá bán không được âm'),
  vatRate: z.number().min(0).max(100, 'VAT phải từ 0 đến 100'),
  unitPeriod: z.enum(['MONTH', 'YEAR']),
})

export const noteSchema = z.object({ reason: z.string() })
export const auditFilterSchema = z.object({
  action: z.string(),
  outcome: z.enum(['', 'success', 'failure']),
})

export const renewalSchema = z.object({
  duration: z.number().int().min(1).max(120),
  reason: z.string(),
})

export const selectedRenewalSchema = z.object({
  durations: z.record(z.string(), z.number().int().min(1).max(120)),
  reason: z.string(),
})

export const selectedItemsSchema = z.object({
  selectedItemIds: z.array(z.string()),
})

// bcrypt chỉ dùng 72 byte đầu của mật khẩu; đếm theo byte UTF-8 (không phải số ký tự)
const MAX_PASSWORD_BYTES = 72

export const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Vui lòng nhập mật khẩu hiện tại'),
    newPassword: z
      .string()
      .min(8, 'Mật khẩu mới phải có ít nhất 8 ký tự')
      .refine((v) => new TextEncoder().encode(v).length <= MAX_PASSWORD_BYTES, {
        message: `Mật khẩu mới tối đa ${MAX_PASSWORD_BYTES} byte (ký tự có dấu chiếm nhiều byte hơn)`,
      }),
    confirmPassword: z.string().min(1, 'Vui lòng nhập lại mật khẩu mới'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Mật khẩu nhập lại không khớp',
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    path: ['newPassword'],
    message: 'Mật khẩu mới phải khác mật khẩu hiện tại',
  })

export type PasswordFormValues = z.infer<typeof passwordSchema>