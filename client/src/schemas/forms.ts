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

export const customerSchema = customerBaseSchema.superRefine((v, ctx) => {
  for (const issue of getCustomerTypeIssues(v)) {
    ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
  }
})

export type CustomerFormValues = z.infer<typeof customerSchema>

export const customerDetailSchema = customerBaseSchema
  .extend({ note: z.string() })
  .superRefine((v, ctx) => {
    for (const issue of getCustomerTypeIssues(v)) {
      ctx.addIssue({ code: 'custom', path: [issue.path], message: issue.message })
    }
  })

export const vendorSchema = z.object({
  name: z.string().trim().min(1, 'Vui lòng nhập tên nhà cung cấp'),
  taxCode: z.string().trim().min(1, 'Vui lòng nhập mã số thuế'),
  address: z.string(),
  supporterId: z.string(),
})

export const vendorEditSchema = z.object({
  name: z.string().trim().min(1, 'Vui lòng nhập tên nhà cung cấp'),
  taxCode: z.string().trim().min(1, 'Vui lòng nhập mã số thuế'),
  address: z.string(),
  supporterId: z.string(),
})

export const supporterSchema = z.object({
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
  username: z.string().trim().min(1, 'Vui lòng nhập tên đăng nhập'),
  email: z.string().trim().email('Email không hợp lệ'),
  displayName: z.string().trim().min(1, 'Vui lòng nhập tên hiển thị'),
  phone: z.string(),
  password: z.string().min(8, 'Mật khẩu phải có ít nhất 8 ký tự'),
  role: z.enum(['pm', 'dev']),
})

export const staffEditSchema = z.object({
  displayName: z.string().trim().min(1, 'Vui lòng nhập tên hiển thị'),
  email: z.string().trim().email('Email không hợp lệ'),
  phone: z.string(),
  role: z.enum(['pm', 'dev']),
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