import mongoose from 'mongoose'
import { StatusCodes } from 'http-status-codes'

export const MAX_BULK_ITEMS = 100

/**
 * Validate and deduplicate an array of entity IDs from a bulk request body.
 */
export const parseBulkIds = (rawIds, { maxItems = MAX_BULK_ITEMS } = {}) => {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return { error: 'Vui lòng chọn ít nhất một mục để xóa' }
  }

  const seen = new Set()
  const ids = []
  for (const raw of rawIds) {
    if (typeof raw !== 'string' && typeof raw !== 'number') {
      return { error: 'Danh sách ID không hợp lệ' }
    }
    const id = String(raw).trim()
    if (!id) continue
    if (!seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }

  if (ids.length === 0) {
    return { error: 'Vui lòng chọn ít nhất một mục để xóa' }
  }
  if (ids.length > maxItems) {
    return { error: `Chỉ có thể xóa tối đa ${maxItems} mục mỗi lượt` }
  }

  return { ids }
}

/**
 * Split IDs into valid ObjectIds and invalid ID failures, preserving input order.
 */
const HEX_OBJECT_ID = /^[0-9a-fA-F]{24}$/

export const partitionObjectIds = (ids, notFoundLabel = 'Không tìm thấy mục') => {
  const validIds = []
  const invalidFailures = []

  for (const id of ids) {
    if (HEX_OBJECT_ID.test(id)) {
      validIds.push(id)
    } else {
      invalidFailures.push({ id, name: id, reason: notFoundLabel })
    }
  }

  return { validIds, invalidFailures }
}

/**
 * Build a consistent HTTP response for bulk delete / bulk archive endpoints.
 */
export const respondBulkDelete = (
  res,
  { deletedIds, failed, entityLabel, verb = 'xóa' }
) => {
  const deletedCount = deletedIds.length
  const failedCount = failed.length

  if (deletedCount === 0 && failedCount > 0) {
    const summaryReasons = failed
      .slice(0, 3)
      .map((item) => item.reason)
      .join('; ')
    const suffix = failedCount > 3 ? ` (và ${failedCount - 3} mục khác)` : ''
    const message =
      failedCount === 1
        ? failed[0].reason
        : `Không thể ${verb} ${failedCount} ${entityLabel}: ${summaryReasons}${suffix}`

    return res.status(StatusCodes.CONFLICT).json({
      success: false,
      message,
      data: {
        deletedIds,
        failed,
        deletedCount,
        failedCount,
      },
    })
  }

  const message =
    failedCount > 0
      ? `Đã ${verb} ${deletedCount} ${entityLabel}, ${failedCount} mục không thể ${verb}.`
      : `Đã ${verb} ${deletedCount} ${entityLabel}`

  return res.status(StatusCodes.OK).json({
    success: true,
    message,
    data: {
      deletedIds,
      failed,
      deletedCount,
      failedCount,
    },
  })
}
