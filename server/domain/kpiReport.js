import ExcelJS from 'exceljs'
import { VN_OFFSET_MS } from '#utils/time.js'

// Dựng file Excel báo cáo KPI từ kết quả computeStaffKpi (mỗi phần tử là KPI của một nhân sự)

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F2937' } }
const HEADER_FONT = { bold: true, color: { argb: 'FFFFFFFF' } }

const fmtDate = (value) => {
  // Hiển thị theo giờ Việt Nam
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

// Cột: { header, key, width, format? }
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

export const buildKpiWorkbook = (items, { from, to, generatedAt = new Date() }) => {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'ItVungTauAgency'
  workbook.created = generatedAt

  const lastDay = new Date(new Date(to).getTime() - 1)
  const periodText = `${fmtDate(from)} - ${fmtDate(lastDay)}`

  const devs = items.filter((item) => item.role === 'dev').sort(byScoreDesc)
  const pms = items.filter((item) => item.role === 'pm').sort(byScoreDesc)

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
      'Trung bình có trọng số của các thành phần có dữ liệu trong kỳ; thành phần chưa có dữ liệu không tính vào điểm.',
    ],
    [
      'Chú ý',
      'Điểm chỉ mang tính tham khảo, nên đọc cùng các số liệu thô trong các sheet còn lại.',
    ],
  ])
  info.getRow(1).font = { bold: true, size: 14 }
  info.getColumn(1).font = { bold: true }
  info.getColumn(2).alignment = { wrapText: true, vertical: 'top' }

  if (devs.length > 0) {
    addTable(
      workbook,
      'Developer',
      [
        { header: 'Họ tên', key: 'name', width: 24 },
        { header: 'Tài khoản', key: 'username', width: 16 },
        { header: 'Điểm KPI', key: 'score' },
        { header: 'Thẻ hoàn thành', key: 'cardsDone' },
        { header: 'Task hoàn thành', key: 'tasksDone' },
        { header: 'Giờ ước lượng đã xong', key: 'effortHours' },
        { header: 'Đúng hạn', key: 'onTimeRate', format: '0%' },
        { header: 'Thẻ đang trễ hạn', key: 'overdueOpen' },
        { header: 'Thẻ đang mở', key: 'openCards' },
        { header: 'Task đang mở', key: 'openTasks' },
        { header: 'Xử lý thẻ trung vị (ngày)', key: 'medianCycleDays' },
        { header: 'Giờ online', key: 'onlineHours' },
        { header: 'Ngày có online', key: 'activeDays' },
        { header: 'Ngày làm việc', key: 'workingDays' },
        { header: 'Bình luận', key: 'comments' },
      ],
      devs.map((item) => ({
        name: item.user.displayName,
        username: item.user.username,
        score: item.score,
        ...item.metrics,
      }))
    )
  }

  if (pms.length > 0) {
    addTable(
      workbook,
      'PM',
      [
        { header: 'Họ tên', key: 'name', width: 24 },
        { header: 'Tài khoản', key: 'username', width: 16 },
        { header: 'Điểm KPI', key: 'score' },
        { header: 'Dự án phụ trách', key: 'projectsTotal' },
        { header: 'Đang hoạt động', key: 'active' },
        { header: 'Hoàn thành trong kỳ', key: 'completed' },
        { header: 'Hủy trong kỳ', key: 'cancelled' },
        { header: 'Tạm dừng trong kỳ', key: 'paused' },
        { header: 'Bàn giao đúng hạn', key: 'onTimeRate', format: '0%' },
        { header: 'Tiến độ bảng', key: 'progress', format: '0%' },
        { header: 'Thẻ mở trễ hạn', key: 'overdueOpen' },
        { header: 'Thẻ mở chưa gán', key: 'unassignedOpen' },
        { header: 'Thẻ mở để quên', key: 'staleOpen' },
        { header: 'Lập kế hoạch', key: 'planningRate', format: '0%' },
        { header: 'Thẻ nhóm hoàn thành', key: 'teamCardsDone' },
        { header: 'Task nhóm hoàn thành', key: 'teamTasksDone' },
        { header: 'Gia hạn', key: 'renewals' },
        { header: 'Rời bỏ', key: 'churn' },
      ],
      pms.map((item) => ({
        name: item.user.displayName,
        username: item.user.username,
        score: item.score,
        active: item.metrics.byStatus.ACTIVE,
        ...item.metrics,
      }))
    )
  }

  const componentRows = []
  for (const item of [...devs, ...pms]) {
    for (const component of item.components) {
      componentRows.push({
        name: item.user.displayName,
        role: item.role === 'pm' ? 'PM' : 'Developer',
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
        { header: 'Vai trò', key: 'role', width: 12 },
        { header: 'Thành phần', key: 'label', width: 30 },
        { header: 'Trọng số (%)', key: 'weight' },
        { header: 'Kết quả', key: 'value', format: '0%' },
        { header: 'Chi tiết', key: 'detail', width: 80 },
      ],
      componentRows
    )
    sheet.getColumn(6).alignment = { wrapText: true, vertical: 'top' }
  }

  return workbook
}