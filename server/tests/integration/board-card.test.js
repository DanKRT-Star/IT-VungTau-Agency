import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import Board from '../../models/Board.js'
import Card from '../../models/Card.js'
import { useTestDB, loginAs, expectStatus } from '../setup/apiHelpers.js'

describe('Board & Card API', () => {
    useTestDB()

    let pm, dev, base, columns

    beforeEach(async () => {
        pm = await loginAs('pm')
        dev = await loginAs('dev')
        const workspace = expectStatus(
            await pm.post('/api/v1/workspace', { name: 'Board test' }), 201
        ).data
        expectStatus(await pm.post(`/api/v1/workspace/${workspace._id}/members`, {
            userId: String(dev.user._id),
        }), 201)
        base = `/api/v1/workspace/${workspace._id}/board`
        columns = expectStatus(await pm.get(base), 200).data.columns
    })

    const createCard = async (session = pm, extra = {}) => expectStatus(
        await session.post(`${base}/cards`, {
            columnId: columns[0]._id, title: 'Thẻ 1', ...extra,
        }), 201
    ).data

    // ---------------- Cột ----------------

    it('should create a board with 4 default columns', () => {
        assert.equal(columns.length, 4)
        assert.equal(columns.at(-1).isDone, true)
    })

    it('should create, rename and delete a column', async () => {
        const created = expectStatus(await pm.post(`${base}/columns`, { name: 'QA' }), 201)
        const column = created.data.columns.find((c) => c.name === 'QA')

        expectStatus(await pm.post(`${base}/columns`, { name: 'qa' }), 409)
        expectStatus(await pm.patch(`${base}/columns/${column._id}`, { name: 'Test' }), 200)
        expectStatus(await pm.delete(`${base}/columns/${column._id}`), 200)
    })

    it('should reorder columns', async () => {
        const ids = columns.map((c) => c._id).reverse()
        const body = expectStatus(
            await pm.patch(`${base}/columns/reorder`, { columnIds: ids }), 200
        )
        assert.deepEqual(body.data.columns.map((c) => c._id), ids)
    })

    it('should not delete the only done column or a column with cards', async () => {
        await createCard()
        expectStatus(await pm.delete(`${base}/columns/${columns.at(-1)._id}`), 400)
        expectStatus(await pm.delete(`${base}/columns/${columns[0]._id}`), 409)
    })

    it('should return 403 when dev manages columns', async () => {
        expectStatus(await dev.post(`${base}/columns`, { name: 'X' }), 403)
    })

    // ---------------- Thẻ ----------------

    it('should create, list, get, update and delete a card', async () => {
        const card = await createCard()
        const url = `${base}/cards/${card._id}`

        assert.equal(expectStatus(await pm.get(`${base}/cards`), 200).data.length, 1)
        expectStatus(await pm.get(url), 200)
        const updated = expectStatus(await pm.patch(url, { title: 'Đổi tên', estimate: 4 }), 200)
        assert.equal(updated.data.title, 'Đổi tên')
        expectStatus(await pm.delete(url), 200)
        assert.equal(await Card.countDocuments(), 0)
    })

    it('should return 400 when card title is empty', async () => {
        expectStatus(
            await pm.post(`${base}/cards`, { columnId: columns[0]._id, title: '' }), 400
        )
    })

    it('should let dev move own card but not into the done column', async () => {
        const card = await createCard(dev)
        const url = `${base}/cards/${card._id}/move`

        expectStatus(await dev.patch(url, { targetColumnId: columns[1]._id }), 200)
        expectStatus(await dev.patch(url, { targetColumnId: columns.at(-1)._id }), 403)
        expectStatus(await pm.patch(url, { targetColumnId: columns.at(-1)._id }), 200)
        assert.ok((await Card.findById(card._id)).completedAt)
    })

    it('should not let dev move a card assigned to someone else', async () => {
        const card = await createCard()
        expectStatus(await dev.patch(`${base}/cards/${card._id}/move`, {
            targetColumnId: columns[1]._id,
        }), 403)
    })

    // ---------------- Task & bình luận ----------------

    it('should create, complete and delete a task', async () => {
        const card = await createCard(dev)
        const url = `${base}/cards/${card._id}/tasks`

        const created = expectStatus(await dev.post(url, { title: 'Việc nhỏ' }), 201)
        const [task] = created.data.tasks

        const done = expectStatus(await dev.patch(`${url}/${task._id}`, { isDone: true }), 200)
        assert.equal(done.data.tasks[0].isDone, true)

        const removed = expectStatus(await dev.delete(`${url}/${task._id}`), 200)
        assert.equal(removed.data.tasks.length, 0)
    })

    it('should add a comment', async () => {
        const card = await createCard()
        const url = `${base}/cards/${card._id}`

        expectStatus(await pm.post(`${url}/comments`, { content: '' }), 400)
        expectStatus(await pm.post(`${url}/comments`, { content: 'Ok nhé' }), 201)
        expectStatus(await dev.post(`${url}/comments`, { content: 'Không được' }), 403)
        assert.equal(expectStatus(await pm.get(url), 200).data.comments.length, 1)
    })

    it('Cluster C: enforces Board/Card optimistic concurrency (H11/M14), KPI history locks (H12), and task delete assignee check (M14)', async () => {
        const admin = await loginAs('admin')
        assert.equal(Board.schema.options.optimisticConcurrency, true)
        assert.equal(Card.schema.options.optimisticConcurrency, true)

        // H11: tạo 2 cột done rồi xóa song song -> luôn còn ít nhất 1 cột done
        const extraDone = expectStatus(
            await pm.post(`${base}/columns`, { name: 'Done 2', isDone: true }),
            201
        ).data.columns.find((c) => c.name === 'Done 2')
        const origDone = columns.find((c) => c.isDone)
        const [d1, d2] = await Promise.all([
            pm.delete(`${base}/columns/${origDone._id}`),
            pm.delete(`${base}/columns/${extraDone._id}`),
        ])
        assert.equal([d1.status, d2.status].filter((s) => s === 200).length, 1)
        const afterCols = expectStatus(await pm.get(base), 200).data.columns
        assert.ok(afterCols.filter((c) => c.isDone).length >= 1)
        const activeDone = afterCols.find((c) => c.isDone)

        // H12: bật isDone cho cột có thẻ updatedAt cũ -> dùng thời điểm hiện tại, không lùi về updatedAt
        const oldCol = columns[0]
        const cardOld = await createCard(pm, { title: 'Thẻ cũ' })
        const twoMonthsAgo = new Date(Date.now() - 65 * 24 * 60 * 60 * 1000)
        await Card.collection.updateOne(
            { _id: (await Card.findById(cardOld._id))._id },
            { $set: { updatedAt: twoMonthsAgo } }
        )
        expectStatus(await pm.patch(`${base}/columns/${oldCol._id}`, { isDone: true }), 200)
        const stamped = await Card.findById(cardOld._id).lean()
        assert.ok(stamped.completedAt.getTime() > twoMonthsAgo.getTime() + 30 * 24 * 60 * 60 * 1000)

        // H12: thẻ đã hoàn thành ở tháng trước -> PM không thể tắt isDone của cột, không thể move ra khỏi done; Admin move phải có reason
        const pastDoneCard = await createCard(pm, { columnId: activeDone._id, title: 'Đã xong tháng trước' })
        const lastMonth = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000)
        await Card.collection.updateOne(
            { _id: (await Card.findById(pastDoneCard._id))._id },
            { $set: { completedAt: lastMonth } }
        )
        expectStatus(await pm.patch(`${base}/columns/${activeDone._id}`, { isDone: false }), 403)
        expectStatus(
            await pm.patch(`${base}/cards/${pastDoneCard._id}/move`, { targetColumnId: columns[1]._id }),
            403
        )
        expectStatus(
            await admin.patch(`${base}/cards/${pastDoneCard._id}/move`, { targetColumnId: columns[1]._id }),
            400
        )
        expectStatus(
            await admin.patch(`${base}/cards/${pastDoneCard._id}/move`, {
                targetColumnId: columns[1]._id,
                reason: 'Mở lại theo yêu cầu khách',
            }),
            200
        )
        // Giữ previousCompletion -> xóa thẻ vẫn archive, không mất dấu KPI
        const movedOut = await Card.findById(pastDoneCard._id).lean()
        assert.ok(movedOut.previousCompletion?.completedAt)
        expectStatus(await pm.delete(`${base}/cards/${pastDoneCard._id}`), 200)
        const archived = await Card.findById(pastDoneCard._id).setOptions({ withArchived: true }).lean()
        assert.ok(archived?.archivedAt)

        // M14: dev tạo task rồi bị gỡ khỏi thẻ -> không thể xóa task đó nữa
        const cardOwned = await createCard(dev, { columnId: columns[1]._id, title: 'Thẻ giao dev' })
        const taskCreated = expectStatus(
            await dev.post(`${base}/cards/${cardOwned._id}/tasks`, { title: 'Task của dev' }),
            201
        ).data.tasks[0]
        expectStatus(await pm.patch(`${base}/cards/${cardOwned._id}`, { assignees: [] }), 200)
        expectStatus(await dev.delete(`${base}/cards/${cardOwned._id}/tasks/${taskCreated._id}`), 403)
    })
})
