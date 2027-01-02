import ExcelJS from 'exceljs'
import { VN_OFFSET_MS } from '#utils/time.js'

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } }
const HEADER_FONT = { bold: true, color: { argb: 'FFFFFFFF' } }

const fmtDate = (value) => {
  const d = new Date(new Date(value).getTime() + VN_OFFSET_MS)
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
}

const fmtTime = (value) => {
  const d = new Date(new Date(value).getTime() + VN_OFFSET_MS)
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`
}

const styleHeader = (sheet) => {
  const row = sheet.getRow(1)
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL
    cell.font = HEADER_FONT
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  row.height = 32
  sheet.views = [{ state: 'frozen', ySplit: 1 }]
}

// Phòng ngừa formula injection khi dữ liệu được xuất/mở lại qua CSV hoặc bảng tính cũ
const neutralizeCell = (value) =>
  typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value

const sanitizeRow = (row) => {
  if (Array.isArray(row)) return row.map(neutralizeCell)
  if (row && typeof row === 'object') {
    return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, neutralizeCell(v)]))
  }
  return neutralizeCell(row)
}

const addTable = (workbook, name, columns, rows) => {
  const sheet = workbook.addWorksheet(name)
  sheet.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 14 }))
  for (const row of rows) sheet.addRow(sanitizeRow(row))
  columns.forEach((c, index) => {
    if (c.format) sheet.getColumn(index + 1).numFmt = c.format
  })
  styleHeader(sheet)
  return sheet
}

const byScoreDesc = (a, b) => (b.score ?? -1) - (a.score ?? -1)
const isV2 = (item) => item?.schemaVersion === 2 || Array.isArray(item?.sections)

const SECTION_SHEETS = [
  {
    key: 'execution',
    name: 'Thực thi công việc',
    columns: [
      { header: 'Họ tên', key: 'name', width: 24 },
      { header: 'Tài khoản', key: 'username', width: 16 },
      { header: 'Điểm nhóm', key: 'sectionScore' },
      { header: 'Thẻ hoàn thành', key: 'cardsDone' },
      { header: 'Task hoàn thành', key: 'tasksDone' },
      { header: 'Giờ ước lượng', key: 'effortHours' },
      { header: 'Đúng hạn', key: 'onTimeRate', format: '0%' },
      { header: 'Thẻ trễ hạn', key: 'overdueOpen' },
      { header: 'Thẻ đang mở', key: 'openCards' },
      { header: 'Task đang mở', key: 'openTasks' },
      { header: 'Trung vị xử lý (ngày)', key: 'medianCycleDays' },
      { header: 'Bình luận', key: 'comments' },
    ],
  },
  {
    key: 'attendance',
    name: 'Hiện diện',
    columns: [
      { header: 'Họ tên', key: 'name', width: 24 },
      { header: 'Tài khoản', key: 'username', width: 16 },
      { header: 'Điểm nhóm', key: 'sectionScore' },
      { header: 'Giờ online', key: 'onlineHours' },
      { header: 'Ngày có hoạt động', key: 'activeDays' },
      { header: 'Ngày làm việc', key: 'workingDays' },
      { header: 'Mốc phút tối thiểu', key: 'minMinutes' },
    ],
  },
  {
    key: 'workspace',
    name: 'Workspace',
    columns: [
      { header: 'Họ tên', key: 'name', width: 24 },
      { header: 'Tài khoản', key: 'username', width: 16 },
      { header: 'Điểm nhóm', key: 'sectionScore' },
      { header: 'Số workspace', key: 'workspaceCount' },
      { header: 'Tiến độ bảng', key: 'progress', format: '0%' },
      { header: 'Thẻ mở trễ hạn', key: 'overdueOpen' },
      { header: 'Thẻ chưa gán', key: 'unassignedOpen' },
      { header: 'Thẻ để quên', key: 'staleOpen' },
      { header: 'Lập kế hoạch', key: 'planningRate', format: '0%' },
      { header: 'Thẻ nhóm xong', key: 'teamCardsDone' },
      { header: 'Task nhóm xong', key: 'teamTasksDone' },
    ],
  },
  {
    key: 'project',
    name: 'Dự án',
    columns: [
      { header: 'Họ tên', key: 'name', width: 24 },
      { header: 'Tài khoản', key: 'username', width: 16 },
      { header: 'Điểm nhóm', key: 'sectionScore' },
      { header: 'Dự án phụ trách', key: 'projectsTotal' },
      { header: 'Mới trong kỳ', key: 'created' },
      { header: 'Hoàn thành', key: 'completed' },
      { header: 'Hủy', key: 'cancelled' },
      { header: 'Tạm dừng', key: 'paused' },
      { header: 'Bàn giao đúng hạn', key: 'onTimeRate', format: '0%' },
      { header: 'Gia hạn', key: 'renewals' },
      { header: 'Rời bỏ', key: 'churn' },
      { header: 'Giữ chân dịch vụ', key: 'retentionRate', format: '0%' },
    ],
  },
  {
    key: 'ticket',
    name: 'Ticket',
    columns: [
      { header: 'Họ tên', key: 'name', width: 24 },
      { header: 'Tài khoản', key: 'username', width: 16 },
      { header: 'Điểm nhóm', key: 'sectionScore' },
      { header: 'Ticket đang mở', key: 'openInScope' },
      { header: 'Ticket quá hạn chờ', key: 'staleInScope' },
      { header: 'Đã duyệt', key: 'reviewedByMe' },
      { header: 'Đã hoàn thành', key: 'completedByMe' },
      { header: 'Đã từ chối', key: 'rejectedByMe' },
      { header: 'Phản hồi đã gửi', key: 'messagesByMe' },
    ],
  },
  {
    key: 'invoice',
    name: 'Hóa đơn',
    columns: [
      { header: 'Họ tên', key: 'name', width: 24 },
      { header: 'Tài khoản', key: 'username', width: 16 },
      { header: 'Chế độ', key: 'modeLabel', width: 18 },
      { header: 'Điểm nhóm', key: 'sectionScore' },
      { header: 'HĐ đã thu', key: 'paidCount' },
      { header: 'HĐ khả thu', key: 'collectibleCount' },
      { header: 'Tiền đã thu', key: 'paidAmount', format: '#,##0' },
      { header: 'Tỷ lệ thu', key: 'collectionRate', format: '0%' },
      { header: 'HĐ chờ thu hiện tại', key: 'outstandingCount' },
      { header: 'Tiền chờ thu', key: 'outstandingAmount', format: '#,##0' },
      { header: 'Ticket TT chờ', key: 'paymentTicketsOpen' },
      { header: 'Ticket TT đã xử lý', key: 'paymentTicketsReviewedByMe' },
    ],
  },
  {
    key: 'customer',
    name: 'Khách hàng',
    columns: [
      { header: 'Họ tên', key: 'name', width: 24 },
      { header: 'Tài khoản', key: 'username', width: 16 },
      { header: 'Điểm nhóm', key: 'sectionScore' },
      { header: 'Khách phụ trách', key: 'assignedCustomers' },
      { header: 'Khách đã bật portal', key: 'activePortalCustomers' },
      { header: 'Tỷ lệ phủ portal', key: 'portalCoverageRate', format: '0%' },
      { header: 'Khách mới tạo', key: 'newCustomersInPeriod' },
      { header: 'Tài khoản portal đã cấp', key: 'portalAccountsProvisioned' },
    ],
  },
  {
    key: 'satisfaction',
    name: 'Đánh giá KH',
    columns: [
      { header: 'Họ tên', key: 'name', width: 24 },
      { header: 'Tài khoản', key: 'username', width: 16 },
      { header: 'Điểm nhóm', key: 'sectionScore' },
      { header: 'Số lượt đánh giá', key: 'reviewCount' },
      { header: 'Điểm sao TB', key: 'avgStars' },
      { header: 'Đánh giá ≤ 2★', key: 'lowCount' },
      { header: 'Ngưỡng tối thiểu', key: 'minReviewsForScore' },
    ],
  },
]

export const buildKpiWorkbook = (items, { from, to, generatedAt = new Date() }) => {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'ItVungTauAgency'
  workbook.created = generatedAt

  const lastDay = new Date(new Date(to).getTime() - 1)
  const periodText = `${fmtDate(from)} - ${fmtDate(lastDay)}`
  const sortedItems = [...items].sort(byScoreDesc)

  const info = workbook.addWorksheet('Thông tin')
  info.columns = [{ width: 28 }, { width: 90 }]
  info.addRows([
    ['Báo cáo KPI nhân sự', ''],
    ['Kỳ báo cáo', periodText],
    ['Thời điểm xuất', `${fmtDate(generatedAt)} ${fmtTime(generatedAt)} (giờ Việt Nam)`],
    ['Số nhân sự', items.length],
    ['', ''],
    [
      'Cách tính điểm',
      'Trung bình có trọng số của các thành phần thuộc những nhóm quyền được cấp và có dữ liệu trong kỳ (trọng số = 0 hoặc chưa có dữ liệu không tính vào điểm).',
    ],
    [
      'Chú ý',
      'Điểm chỉ mang tính tham khảo, nên đọc cùng các số liệu thô trong các sheet còn lại.',
    ],
  ])
  info.getRow(1).font = { bold: true, size: 14 }
  info.getColumn(1).font = { bold: true }
  info.getColumn(2).alignment = { wrapText: true, vertical: 'top' }

  if (sortedItems.length > 0) {
    addTable(
      workbook,
      'Tổng hợp',
      [
        { header: 'Họ tên', key: 'name', width: 24 },
        { header: 'Tài khoản', key: 'username', width: 16 },
        { header: 'Chức danh', key: 'role', width: 14 },
        { header: 'Điểm KPI', key: 'score', width: 12 },
        { header: 'Nhóm KPI áp dụng', key: 'sections', width: 48 },
        { header: 'Phiên bản', key: 'version', width: 12 },
      ],
      sortedItems.map((item) => ({
        name: item.user.displayName,
        username: item.user.username,
        role: item.role,
        score: item.score,
        sections: isV2(item)
          ? item.sections.map((section) => section.label).join(', ')
          : item.role === 'pm'
            ? 'PM (bản chốt cũ)'
            : 'Dev (bản chốt cũ)',
        version: isV2(item) ? 'v2' : 'v1',
      }))
    )
  }

  const v2Items = sortedItems.filter(isV2)
  for (const def of SECTION_SHEETS) {
    const rows = []
    for (const item of v2Items) {
      const section = item.sections.find((s) => s.key === def.key)
      if (!section) continue
      rows.push({
        name: item.user.displayName,
        username: item.user.username,
        sectionScore: section.score,
        modeLabel:
          def.key === 'invoice'
            ? section.mode === 'action'
              ? 'Đối soát & duyệt'
              : 'Chỉ theo dõi'
            : undefined,
        ...section.metrics,
      })
    }
    if (rows.length > 0) {
      addTable(workbook, def.name, def.columns, rows)
    }
  }

  const legacyDevs = sortedItems.filter((item) => !isV2(item) && item.role === 'dev')
  const legacyPms = sortedItems.filter((item) => !isV2(item) && item.role === 'pm')
  if (legacyDevs.length > 0) {
    addTable(
      workbook,
      'Developer (cũ)',
      [
        { header: 'Họ tên', key: 'name', width: 24 },
        { header: 'Tài khoản', key: 'username', width: 16 },
        { header: 'Điểm KPI', key: 'score' },
        { header: 'Thẻ hoàn thành', key: 'cardsDone' },
        { header: 'Task hoàn thành', key: 'tasksDone' },
        { header: 'Đúng hạn', key: 'onTimeRate', format: '0%' },
        { header: 'Giờ online', key: 'onlineHours' },
      ],
      legacyDevs.map((item) => ({
        name: item.user.displayName,
        username: item.user.username,
        score: item.score,
        ...item.metrics,
      }))
    )
  }
  if (legacyPms.length > 0) {
    addTable(
      workbook,
      'PM (cũ)',
      [
        { header: 'Họ tên', key: 'name', width: 24 },
        { header: 'Tài khoản', key: 'username', width: 16 },
        { header: 'Điểm KPI', key: 'score' },
        { header: 'Dự án phụ trách', key: 'projectsTotal' },
        { header: 'Hoàn thành', key: 'completed' },
        { header: 'Bàn giao đúng hạn', key: 'onTimeRate', format: '0%' },
        { header: 'Tiến độ bảng', key: 'progress', format: '0%' },
      ],
      legacyPms.map((item) => ({
        name: item.user.displayName,
        username: item.user.username,
        score: item.score,
        ...item.metrics,
      }))
    )
  }

  const componentRows = []
  for (const item of sortedItems) {
    for (const component of item.components || []) {
      componentRows.push({
        name: item.user.displayName,
        section: component.sectionLabel || (item.role === 'pm' ? 'PM (cũ)' : 'Dev (cũ)'),
        label: component.label,
        weight: component.weight,
        value: component.value,
        detail: component.detail,
      })
    }
  }
  if (componentRows.length > 0) {
    const sheet = addTable(
      workbook,
      'Thành phần điểm',
      [
        { header: 'Họ tên', key: 'name', width: 24 },
        { header: 'Nhóm KPI', key: 'section', width: 24 },
        { header: 'Thành phần', key: 'label', width: 30 },
        { header: 'Trọng số', key: 'weight' },
        { header: 'Kết quả', key: 'value', format: '0%' },
        { header: 'Chi tiết', key: 'detail', width: 80 },
      ],
      componentRows
    )
    sheet.getColumn(6).alignment = { wrapText: true, vertical: 'top' }
  }

  return workbook
}
