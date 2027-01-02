import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import { valuesMatch } from '#services/projectService.js'
import { UNCOLLECTED_STATUSES } from '#services/invoiceVoidService.js'
import { formatVND, unitLabel } from '#utils/format.js'

export const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']

export const RENEWED_ITEM_ID_FIELDS = ['serviceId', 'vendorId', 'packageId']
export const RENEWED_ITEM_LOCKED_FIELDS = [
  ...RENEWED_ITEM_ID_FIELDS,
  'packageName',
  'duration',
  'durationUnit',
  'costPrice',
  'sellingPrice',
  'vatRate',
  'startDate',
]

export const normalizeWorkspaceName = (value) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 100) : ''

const MAX_MONEY_VND = 100_000_000_000

export const validateProjectMoneyFields = (data) => {
  for (const [field, label] of [
    ['websiteDevFee', 'Phí làm web'],
    ['websiteDevCost', 'Chi phí làm web'],
    ['discount', 'Giảm giá'],
  ]) {
    if (!Object.hasOwn(data, field)) continue
    const val = data[field]
    if (typeof val !== 'number' && (typeof val !== 'string' || val.trim() === '')) {
      return `${label} phải là số nguyên không âm hợp lệ`
    }
    const num = Number(val)
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > MAX_MONEY_VND) {
      return `${label} phải là số nguyên từ 0 đến ${formatVND(MAX_MONEY_VND)}`
    }
    data[field] = num
  }
  return null
}

// Đổi Kĩ thuật phụ trách dự án thì đồng bộ lead của workspace đang liên kết (nếu có):
// PM cũ về MEMBER, PM mới lên LEAD.
export const syncLinkedWorkspaceLead = async (
  projectId,
  { previousLeadId, nextLeadId },
  actorId,
  session
) => {
  const workspace = await Workspace.findOne({ projectId, archivedAt: null })
    .select('_id')
    .session(session)
    .lean()
  if (!workspace) return
  if (previousLeadId) {
    await WorkspaceMember.updateOne(
      { workspaceId: workspace._id, userId: previousLeadId, role: 'LEAD' },
      { $set: { role: 'MEMBER' } },
      { session }
    )
  }
  if (nextLeadId) {
    await WorkspaceMember.updateOne(
      { workspaceId: workspace._id, userId: nextLeadId },
      { $set: { role: 'LEAD' }, $setOnInsert: { addedBy: actorId ?? null } },
      { upsert: true, session }
    )
  }
}

export const hasServiceItemsChanged = (beforeItems = [], afterItems = []) => {
  if (beforeItems.length !== afterItems.length) return true
  const fields = [
    '_id',
    'serviceId',
    'vendorId',
    'packageId',
    'packageName',
    'duration',
    'durationUnit',
    'costPrice',
    'sellingPrice',
    'vatRate',
    'startDate',
    'endDate',
  ]
  return beforeItems.some((before, index) => {
    const after = afterItems[index]
    return fields.some((field) => !valuesMatch(before[field], after[field]))
  })
}

export const buildDeleteProjectAuditDetails = (project) => ({
  projectName: project.projectName,
  customerId: project.customerId,
  itemCount: project.serviceItems?.length || 0,
  changes: [
    { field: 'projectName', before: project.projectName, after: null },
    { field: 'customerId', before: project.customerId, after: null },
    { field: 'websiteDevFee', before: project.websiteDevFee, after: null },
    { field: 'websiteDevCost', before: project.websiteDevCost, after: null },
    { field: 'discount', before: project.discount, after: null },
    ...(project.serviceItems || []).map((item, index) => ({
      field: `Gói dịch vụ ${index + 1}`,
      before:
        `${item.packageName}: ${item.duration} ${unitLabel(item.durationUnit)}, ` +
        `${formatVND(Number(item.sellingPrice || 0))}/đơn vị`,
      after: null,
    })),
  ],
})

export const uncollectedInvoiceFilter = (projectId) => ({
  projectId,
  paymentStatus: { $in: UNCOLLECTED_STATUSES },
  total: { $gt: 0 },
})

export const UNCOLLECTED_DELETE_REASON =
  'Dự án còn hóa đơn chưa thu tiền. Hãy xác nhận thu tiền hoặc hủy dự án trước khi xóa'
