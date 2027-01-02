import test from 'node:test'
import assert from 'node:assert/strict'
import { fail, noContent, ok, okMessage, okPaged, send } from '../utils/response.js'

const makeRes = () => {
  const res = { statusCode: null, body: undefined, ended: false }
  res.status = (code) => {
    res.statusCode = code
    return res
  }
  res.json = (body) => {
    res.body = body
    return res
  }
  res.end = () => {
    res.ended = true
    return res
  }
  return res
}

test('các helper response luôn có success và đúng khung', () => {
  let res = makeRes()
  ok(res, { a: 1 }, 201)
  assert.deepEqual([res.statusCode, res.body], [201, { success: true, data: { a: 1 } }])

  res = makeRes()
  okPaged(res, [1], { page: 1 })
  assert.deepEqual([res.statusCode, res.body], [200, { success: true, data: [1], pagination: { page: 1 } }])

  res = makeRes()
  okMessage(res, 'xong')
  assert.deepEqual(res.body, { success: true, message: 'xong' })

  res = makeRes()
  send(res, { user: { id: 1 }, accessToken: 't' }, 201)
  assert.deepEqual([res.statusCode, res.body], [201, { success: true, user: { id: 1 }, accessToken: 't' }])

  res = makeRes()
  fail(res, 400, 'sai')
  assert.deepEqual([res.statusCode, res.body], [400, { success: false, message: 'sai' }])

  res = makeRes()
  noContent(res)
  assert.deepEqual([res.statusCode, res.ended], [204, true])
})
