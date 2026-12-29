// utils/jobLock.js
import { randomUUID } from 'node:crypto'
import JobLock from '#models/JobLock.js'
import logger from '#utils/logger.js'

const DUPLICATE_KEY = 11000

// Cố giữ khóa `name` trong `ttlMs`. Trả { release } nếu giữ được, null nếu job đang chạy ở nơi khác.
// Khóa tự hết hạn sau ttlMs để server chết giữa chừng không làm job kẹt mãi.
export const acquireJobLock = async (name, ttlMs, now = new Date()) => {
  const owner = randomUUID()
  try {
    // Chỉ khớp khi chưa có khóa hoặc khóa đã hết hạn. Khóa còn hiệu lực thì filter không khớp,
    // upsert thử chèn cùng _id và bị E11000 -> coi như đang có job khác chạy.
    await JobLock.findOneAndUpdate(
      { _id: name, lockedUntil: { $lte: now } },
      { $set: { owner, lockedUntil: new Date(now.getTime() + ttlMs) } },
      { upsert: true }
    )
  } catch (error) {
    if (error?.code === DUPLICATE_KEY) return null
    throw error
  }
  return {
    owner,
    release: () =>
      JobLock.updateOne({ _id: name, owner }, { $set: { lockedUntil: new Date(0) } }).catch(
        (error) => logger.error(`[JobLock] Không nhả được khóa ${name}:`, error.message)
      ),
  }
}

// Chạy fn khi giữ được khóa. Trả { locked: true } (không chạy) nếu job đang chạy ở nơi khác.
// Tự động gia hạn khóa định kỳ mỗi ttlMs/3 để job chạy lâu hơn ttlMs không bị instance khác chạy chồng.
export const runWithJobLock = async (name, ttlMs, fn) => {
  const lock = await acquireJobLock(name, ttlMs)
  if (!lock) return { locked: true }
  const renewIntervalMs = Math.max(1000, Math.floor(ttlMs / 3))
  const timer = setInterval(() => {
    JobLock.updateOne(
      { _id: name, owner: lock.owner },
      { $set: { lockedUntil: new Date(Date.now() + ttlMs) } }
    ).catch((error) => logger.error(`[JobLock] Không gia hạn được khóa ${name}:`, error.message))
  }, renewIntervalMs)
  if (typeof timer.unref === 'function') timer.unref()
  try {
    return { locked: false, result: await fn() }
  } finally {
    clearInterval(timer)
    await lock.release()
  }
}
