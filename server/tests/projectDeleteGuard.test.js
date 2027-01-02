import test from 'node:test'
import assert from 'node:assert/strict'
import { getDeleteProjectBlockReason, isServiceItemUnexpired } from '#services/projectService.js'

const NOW = new Date('2026-12-16T08:00:00.000Z')
const FUTURE = new Date('2027-01-16T08:00:00.000Z')
const PAST = new Date('2026-11-16T08:00:00.000Z')

test('blocks deletion when project is not CANCELLED', () => {
  for (const status of ['DRAFT', 'ACTIVE', 'PAUSED', 'COMPLETED']) {
    assert.equal(
      getDeleteProjectBlockReason({ status, serviceItems: [] }, NOW),
      'Chỉ có thể xóa dự án đã ở trạng thái Đã hủy'
    )
  }
})

test('blocks deletion when CANCELLED project still has an unexpired service item', () => {
  const reason = getDeleteProjectBlockReason(
    {
      status: 'CANCELLED',
      serviceItems: [{ status: 'ACTIVE', endDate: FUTURE }],
    },
    NOW
  )
  assert.equal(reason, 'Không thể xóa dự án khi vẫn còn gói dịch vụ chưa hết hạn')
})

test('allows deletion when project is CANCELLED and all items are PENDING_PAYMENT, EXPIRED, CANCELLED, or past endDate', () => {
  assert.equal(
    isServiceItemUnexpired({ status: 'ACTIVE', endDate: PAST }, NOW),
    false
  )
  assert.equal(
    isServiceItemUnexpired({ status: 'PENDING_PAYMENT', endDate: FUTURE }, NOW),
    false
  )
  const reason = getDeleteProjectBlockReason(
    {
      status: 'CANCELLED',
      serviceItems: [
        { status: 'PENDING_PAYMENT', endDate: FUTURE },
        { status: 'EXPIRED', endDate: PAST },
        { status: 'CANCELLED', endDate: FUTURE },
        { status: 'ACTIVE', endDate: PAST },
      ],
    },
    NOW
  )
  assert.equal(reason, null)
})
