import test from 'node:test'
import assert from 'node:assert/strict'
import { StatusCodes } from 'http-status-codes'
import {
  MAX_BULK_ITEMS,
  parseBulkIds,
  partitionObjectIds,
  respondBulkDelete,
} from '../utils/bulkDelete.js'

const createMockRes = () => {
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
  return res
}

test('parseBulkIds validates non-empty arrays, deduplicates, and enforces maxItems', () => {
  assert.ok(parseBulkIds(null).error)
  assert.ok(parseBulkIds([]).error)
  assert.ok(parseBulkIds(['   ']).error)
  assert.ok(parseBulkIds([{}]).error)

  assert.deepEqual(parseBulkIds(['a', 'b', 'a', ' b ']), {
    ids: ['a', 'b'],
  })

  const tooMany = Array.from({ length: MAX_BULK_ITEMS + 1 }, (_, i) => `id-${i}`)
  assert.ok(parseBulkIds(tooMany).error)
})

test('partitionObjectIds separates valid ObjectIds from invalid ones', () => {
  const validA = '507f1f77bcf86cd799439011'
  const validB = '507f1f77bcf86cd799439012'
  const result = partitionObjectIds([validA, 'bad-id', validB], 'Không tìm thấy')

  assert.deepEqual(result.validIds, [validA, validB])
  assert.deepEqual(result.invalidFailures, [
    { id: 'bad-id', name: 'bad-id', reason: 'Không tìm thấy' },
  ])
})

test('respondBulkDelete returns 200 on full or partial success and 409 when all fail', () => {
  const resSuccess = createMockRes()
  respondBulkDelete(resSuccess, {
    deletedIds: ['1', '2'],
    failed: [],
    entityLabel: 'khách hàng',
  })
  assert.equal(resSuccess.statusCode, StatusCodes.OK)
  assert.equal(resSuccess.body.success, true)
  assert.equal(resSuccess.body.data.deletedCount, 2)
  assert.equal(resSuccess.body.data.failedCount, 0)

  const resPartial = createMockRes()
  respondBulkDelete(resPartial, {
    deletedIds: ['1'],
    failed: [{ id: '2', name: 'KH B', reason: 'KH B: đang có dự án' }],
    entityLabel: 'khách hàng',
  })
  assert.equal(resPartial.statusCode, StatusCodes.OK)
  assert.equal(resPartial.body.success, true)
  assert.equal(resPartial.body.data.deletedCount, 1)
  assert.equal(resPartial.body.data.failedCount, 1)

  const resAllFailed = createMockRes()
  respondBulkDelete(resAllFailed, {
    deletedIds: [],
    failed: [{ id: '2', name: 'KH B', reason: 'KH B: đang có dự án' }],
    entityLabel: 'khách hàng',
  })
  assert.equal(resAllFailed.statusCode, StatusCodes.CONFLICT)
  assert.equal(resAllFailed.body.success, false)
  assert.equal(resAllFailed.body.message, 'KH B: đang có dự án')
})
