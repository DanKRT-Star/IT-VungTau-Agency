import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPaginationMeta,
  buildSearchRegex,
  parsePagination,
  readSearchQuery,
} from '../utils/pagination.js'

test('parsePagination uses defaults, supports all=true, and validates bounds', () => {
  assert.deepEqual(parsePagination({}), { all: false, page: 1, pageSize: 20, skip: 0 })
  assert.deepEqual(parsePagination({ page: '3', pageSize: '15' }), {
    all: false,
    page: 3,
    pageSize: 15,
    skip: 30,
  })
  assert.deepEqual(parsePagination({ all: 'true' }), {
    all: true,
    page: 1,
    pageSize: null,
    skip: 0,
  })

  assert.ok(parsePagination({ page: '0' }).error)
  assert.ok(parsePagination({ page: '1.5' }).error)
  assert.ok(parsePagination({ pageSize: '101' }).error)
  assert.ok(parsePagination({ pageSize: '0' }).error)
})

test('buildPaginationMeta computes totalPages accurately for paged and all modes', () => {
  assert.deepEqual(buildPaginationMeta({ all: false, page: 2, pageSize: 20 }, 45), {
    page: 2,
    pageSize: 20,
    total: 45,
    totalPages: 3,
  })
  assert.deepEqual(buildPaginationMeta({ all: true, page: 1, pageSize: null }, 12), {
    page: 1,
    pageSize: 12,
    total: 12,
    totalPages: 1,
  })
  assert.deepEqual(buildPaginationMeta({ all: true, page: 1, pageSize: null }, 0), {
    page: 1,
    pageSize: 0,
    total: 0,
    totalPages: 0,
  })
})

test('buildSearchRegex matches Vietnamese text regardless of diacritics and case', () => {
  const regex = buildSearchRegex('nguyen van a')
  assert.ok(regex.test('Nguyễn Văn A'))
  assert.ok(regex.test('NGUYEN VAN A'))
  assert.equal(regex.test('Trần Thị B'), false)

  const dRegex = buildSearchRegex('du an')
  assert.ok(dRegex.test('Dự án Website'))

  const escaped = buildSearchRegex('shop-abc.vn (v1)')
  assert.ok(escaped.test('shop-abc.vn (v1)'))
  assert.equal(escaped.test('shopXabcXvn (v1)'), false)
})

test('readSearchQuery trims input and enforces maxLength', () => {
  assert.deepEqual(readSearchQuery('  hello  '), { value: 'hello' })
  assert.ok(readSearchQuery('x'.repeat(101)).error)
})
