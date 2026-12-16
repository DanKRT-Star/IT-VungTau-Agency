import test from 'node:test'
import assert from 'node:assert/strict'
import { getDeleteProjectBlockReason, isServiceItemUnexpired } from '#services/projectService.js'

const NOW = new Date('2026-12-16T08:00:00.000Z')
const FUTURE = new Date('2027-01-16T08:00:00.000Z')
const PAST = new Date('2026-11-16T08:00:00.000Z')

test('blocks deletion when project is ACTIVE even without service items', () => {
  const reason = getDeleteProjectBlockReason({ status: 'ACTIVE', serviceItems: [] }, NOW)
  assert.equal(reason, 'Không thể xóa dự án đang ở trạng thái hoạt động')
})

test('blocks deletion when project has an unexpired service item even if COMPLETED', () => {
  const reason = getDeleteProjectBlockReason(
    {
      status: 'COMPLETED',
      serviceItems: [{ status: 'ACTIVE', endDate: FUTURE }],
    },
    NOW
  )
  assert.equal(reason, 'Không thể xóa dự án khi vẫn còn gói dịch vụ chưa hết hạn')
})

test('blocks deletion with combined message when project is ACTIVE and has unexpired item', () => {
  const reason = getDeleteProjectBlockReason(
    {
      status: 'ACTIVE',
      serviceItems: [{ status: 'EXPIRING_SOON', endDate: FUTURE }],
    },
    NOW
  )
  assert.equal(reason, 'Không thể xóa dự án đang hoạt động và vẫn còn gói dịch vụ chưa hết hạn')
})

test('allows deletion when project is not ACTIVE and all items are EXPIRED, CANCELLED, or past endDate', () => {
  assert.equal(
    isServiceItemUnexpired({ status: 'ACTIVE', endDate: PAST }, NOW),
    false
  )
  const reason = getDeleteProjectBlockReason(
    {
      status: 'CANCELLED',
      serviceItems: [
        { status: 'EXPIRED', endDate: PAST },
        { status: 'CANCELLED', endDate: FUTURE },
        { status: 'ACTIVE', endDate: PAST },
      ],
    },
    NOW
  )
  assert.equal(reason, null)
})
