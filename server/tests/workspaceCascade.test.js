import test from 'node:test'
import assert from 'node:assert/strict'
import { completedWorkFilter } from '../services/workspaceService.js'

test('completedWorkFilter keeps a card when at least one task is completed', () => {
  const [byCard, byTask] = completedWorkFilter('w1').$or
  assert.deepEqual(byCard, { completedAt: { $ne: null } })
  assert.deepEqual(byTask, { tasks: { $elemMatch: { completedAt: { $ne: null } } } })
})
