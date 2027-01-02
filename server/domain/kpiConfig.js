// Danh mục chuẩn cho 8 nhóm KPI theo module quyền & cấu hình trọng số mặc định (admin chỉnh qua /auth/kpi-config).
// Tất cả khóa dùng camelCase (không chứa dấu chấm) để lưu an toàn trong MongoDB Mixed object.

export const KPI_SECTION_CATALOG = [
  {
    key: 'execution',
    label: 'Thực thi công việc',
    permissionHint: 'Có quyền project.view hoặc có thẻ / task được gán trong kỳ',
    description: 'Đánh giá tiến độ, đúng hạn và khối lượng hoàn thành thẻ / task cá nhân.',
    components: [
      {
        key: 'executionDelivery',
        label: 'Hoàn thành công việc',
        description: 'Tỷ lệ thẻ xong trên tổng thẻ xong + thẻ đang trễ hạn.',
        defaultWeight: 40,
      },
      {
        key: 'executionOnTime',
        label: 'Đúng hạn thẻ',
        description: 'Tỷ lệ thẻ có deadline hoàn thành đúng hạn.',
        defaultWeight: 30,
      },
      {
        key: 'executionThroughput',
        label: 'Khối lượng so với kỳ vọng',
        description: 'Tổng giờ ước lượng hoàn thành so với định mức ngày làm việc.',
        defaultWeight: 20,
      },
    ],
  },
  {
    key: 'attendance',
    label: 'Chuyên cần / Hiện diện',
    permissionHint: 'presence.track',
    description: 'Theo dõi thời gian hoạt động và số ngày làm việc có mặt.',
    components: [
      {
        key: 'attendanceActiveDays',
        label: 'Chuyên cần (online)',
        description: 'Tỷ lệ ngày làm việc có thời gian online đạt mức tối thiểu.',
        defaultWeight: 10,
      },
    ],
  },
  {
    key: 'workspace',
    label: 'Quản lý Workspace',
    permissionHint: 'workspace.manage / workspace.access_all',
    description: 'Đánh giá chất lượng điều phối bảng công việc và lập kế hoạch của các workspace phụ trách.',
    components: [
      {
        key: 'workspaceBoardHealth',
        label: 'Sức khỏe bảng công việc',
        description: 'Đo mức độ kiểm soát thẻ trễ hạn, chưa gán người và thẻ để quên.',
        defaultWeight: 35,
      },
      {
        key: 'workspacePlanning',
        label: 'Chất lượng lập kế hoạch',
        description: 'Tỷ lệ thẻ mở có đủ người phụ trách, deadline và giờ ước lượng.',
        defaultWeight: 20,
      },
    ],
  },
  {
    key: 'project',
    label: 'Quản lý Dự án',
    permissionHint: 'project.lead / project.manage',
    description: 'Đo hiệu quả hoàn thành dự án, bàn giao đúng hạn và giữ chân gói dịch vụ.',
    components: [
      {
        key: 'projectCompletion',
        label: 'Hoàn thành dự án',
        description: 'Tỷ lệ dự án hoàn thành trên tổng hoàn thành + hủy bởi nhân sự.',
        defaultWeight: 25,
      },
      {
        key: 'projectOnTime',
        label: 'Bàn giao dự án đúng hạn',
        description: 'Tỷ lệ dự án có hạn bàn giao được hoàn thành đúng hạn.',
        defaultWeight: 20,
      },
      {
        key: 'projectRetention',
        label: 'Giữ chân dịch vụ',
        description: 'Tỷ lệ gia hạn thành công trên tổng gói gia hạn + rời bỏ trong kỳ.',
        defaultWeight: 15,
      },
    ],
  },
  {
    key: 'ticket',
    label: 'Xử lý Ticket & Yêu cầu',
    permissionHint: 'ticket.manage / ticket.approve_service / ticket.approve_profile',
    description: 'Theo dõi hiệu quả phản hồi, xử lý tồn đọng và duyệt ticket trong phạm vi phụ trách.',
    components: [
      {
        key: 'ticketBacklogHealth',
        label: 'Kiểm soát ticket tồn đọng',
        description: 'Tỷ lệ ticket đang mở còn cập nhật mới (chưa quá hạn chờ xử lý).',
        defaultWeight: 20,
      },
      {
        key: 'ticketResolution',
        label: 'Xử lý ticket trong kỳ',
        description: 'Tỷ lệ ticket do nhân sự xử lý / duyệt so với ticket quá hạn chờ trong phạm vi.',
        defaultWeight: 15,
      },
    ],
  },
  {
    key: 'invoice',
    label: 'Hóa đơn & Đối soát thanh toán',
    permissionHint: 'invoice.view (theo dõi) · invoice.update_payment (chấm đối soát)',
    description:
      'Người chỉ có invoice.view chỉ được theo dõi số liệu kiểm kê; người có invoice.update_payment được chấm thêm KPI duyệt đối soát ticket thanh toán.',
    components: [
      {
        key: 'invoiceCollection',
        label: 'Tỷ lệ thu hóa đơn',
        description: 'Tỷ lệ tiền đã thu trên tổng giá trị hóa đơn khả thu trong phạm vi phụ trách.',
        defaultWeight: 15,
      },
      {
        key: 'invoiceReconciliation',
        label: 'Đối soát ticket thanh toán',
        description: 'Chỉ chấm điểm cho tài khoản có quyền invoice.update_payment.',
        defaultWeight: 20,
      },
    ],
  },
  {
    key: 'customer',
    label: 'Chăm sóc Khách hàng',
    permissionHint: 'customer.manage / customer.account_manage',
    description: 'Theo dõi số khách phụ trách, khách mới tạo và tỷ lệ kích hoạt cổng khách hàng.',
    components: [
      {
        key: 'customerPortalCoverage',
        label: 'Độ phủ cổng khách hàng',
        description: 'Tỷ lệ khách hàng phụ trách đã được cấp và kích hoạt tài khoản portal.',
        defaultWeight: 10,
      },
    ],
  },
  {
    key: 'satisfaction',
    label: 'Đánh giá khách hàng (CSAT)',
    permissionHint: 'project.lead / ticket.manage / ticket.approve_* / customer.manage',
    description: 'Điểm hài lòng trung bình do khách hàng đánh giá sau khi hoàn thành dự án hoặc ticket.',
    components: [
      {
        key: 'customerSatisfaction',
        label: 'Điểm hài lòng khách hàng',
        description: 'Chỉ tính vào điểm tổng khi đạt số lượt đánh giá tối thiểu trong kỳ.',
        defaultWeight: 15,
      },
    ],
  },
]

export const DEFAULT_KPI_WEIGHTS = Object.fromEntries(
  KPI_SECTION_CATALOG.flatMap((section) =>
    section.components.map((component) => [component.key, component.defaultWeight])
  )
)

export const DEFAULT_KPI_TARGETS = {
  devHoursPerDay: 4,
  activeDayMinMinutes: 30,
  staleCardDays: 14,
  staleTicketDays: 3,
  minReviewsForScore: 3,
}

export const KPI_WEIGHT_KEYS = Object.keys(DEFAULT_KPI_WEIGHTS)

export const KPI_TARGET_LIMITS = {
  devHoursPerDay: { min: 1, max: 16, label: 'Định mức giờ ước lượng / ngày làm việc' },
  activeDayMinMinutes: { min: 5, max: 480, label: 'Số phút online tối thiểu tính 1 ngày làm việc' },
  staleCardDays: { min: 1, max: 90, label: 'Số ngày không cập nhật tính là thẻ để quên' },
  staleTicketDays: { min: 1, max: 60, label: 'Số ngày không cập nhật tính là ticket quá hạn chờ' },
  minReviewsForScore: { min: 1, max: 20, label: 'Số lượt đánh giá tối thiểu để tính điểm CSAT' },
}

export const resolveKpiConfig = (doc) => {
  const weights = { ...DEFAULT_KPI_WEIGHTS }
  if (doc?.weights && typeof doc.weights === 'object') {
    for (const key of KPI_WEIGHT_KEYS) {
      const value = doc.weights[key]
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100) {
        weights[key] = Math.round(value)
      }
    }
  }

  const targets = { ...DEFAULT_KPI_TARGETS }
  if (doc?.targets && typeof doc.targets === 'object') {
    for (const [key, limits] of Object.entries(KPI_TARGET_LIMITS)) {
      const value = doc.targets[key]
      if (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= limits.min &&
        value <= limits.max
      ) {
        targets[key] = Math.round(value)
      }
    }
  }

  return { weights, targets }
}

export const validateKpiConfigPayload = (body) => {
  const rawWeights = body?.weights
  const rawTargets = body?.targets
  if (!rawWeights || typeof rawWeights !== 'object' || Array.isArray(rawWeights)) {
    return { error: 'Trọng số KPI phải là một đối tượng hợp lệ.' }
  }

  const weights = { ...DEFAULT_KPI_WEIGHTS }
  for (const key of Object.keys(rawWeights)) {
    if (!Object.hasOwn(DEFAULT_KPI_WEIGHTS, key)) {
      return { error: `Thành phần KPI không hợp lệ: ${key.slice(0, 60)}` }
    }
  }
  for (const key of KPI_WEIGHT_KEYS) {
    const raw = rawWeights[key]
    if (raw === undefined) continue
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 100) {
      return { error: `Trọng số "${key}" phải là số từ 0 đến 100.` }
    }
    weights[key] = Math.round(raw)
  }

  const targets = { ...DEFAULT_KPI_TARGETS }
  if (rawTargets !== undefined) {
    if (!rawTargets || typeof rawTargets !== 'object' || Array.isArray(rawTargets)) {
      return { error: 'Cấu hình ngưỡng KPI phải là một đối tượng hợp lệ.' }
    }
    for (const key of Object.keys(rawTargets)) {
      if (!Object.hasOwn(KPI_TARGET_LIMITS, key)) {
        return { error: `Ngưỡng KPI không hợp lệ: ${key.slice(0, 60)}` }
      }
    }
    for (const [key, limits] of Object.entries(KPI_TARGET_LIMITS)) {
      const raw = rawTargets[key]
      if (raw === undefined) continue
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < limits.min || raw > limits.max) {
        return { error: `${limits.label} phải nằm trong khoảng ${limits.min} - ${limits.max}.` }
      }
      targets[key] = Math.round(raw)
    }
  }

  return { weights, targets }
}
