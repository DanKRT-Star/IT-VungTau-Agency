import Board from '#models/Board.js'
import Card from '#models/Card.js'
import Customer from '#models/Customer.js'
import Invoice from '#models/Invoice.js'
import InvoiceAdjustment from '#models/InvoiceAdjustment.js'
import InvoiceSettlement from '#models/InvoiceSettlement.js'
import Project from '#models/Project.js'
import Workspace from '#models/Workspace.js'
import WorkspaceMember from '#models/WorkspaceMember.js'
import Ticket from '#modules/ticket/Ticket.js'
import CustomerReview from '#modules/review/CustomerReview.js'
import { computeInvoiceBalance } from '#domain/invoiceBalance.js'
import { toIdString } from '#utils/ids.js'
import { num } from '#utils/numbers.js'
import { DAY_MS } from '#utils/time.js'

const round = (v) => Math.round(v)
const rate = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null)
const inRange = (d, from, to) => d && new Date(d) >= from && new Date(d) <= to

const emptyInvoiceStats = () => ({
  available: false,
  outstandingNow: {
    count: 0,
    amount: 0,
    unpaidCount: 0,
    unpaidAmount: 0,
    draftCount: 0,
    draftAmount: 0,
    adjustmentDueCount: 0,
    adjustmentDueAmount: 0,
    refundDueCount: 0,
    refundDueAmount: 0,
  },
  inPeriod: {
    totalCount: 0,
    totalAmount: 0,
    collectibleCount: 0,
    collectibleAmount: 0,
    paidCount: 0,
    paidAmount: 0,
    unpaidCount: 0,
    unpaidAmount: 0,
    draftCount: 0,
    draftAmount: 0,
    voidCount: 0,
    voidAmount: 0,
    collectionRatePct: null,
  },
})

export const loadInvoiceStats = async (invoiceScope, canViewInvoices, from, to) => {
  if (!canViewInvoices || !invoiceScope) return emptyInvoiceStats()

  const invoiceDocs = await Invoice.find(invoiceScope)
    .select('_id paymentStatus total issuedAt')
    .lean()
  const paidInvoiceIds = invoiceDocs
    .filter((inv) => inv.paymentStatus === 'PAID')
    .map((inv) => inv._id)
  const [invAdjustments, invSettlements] =
    paidInvoiceIds.length > 0
      ? await Promise.all([
          InvoiceAdjustment.find({ invoiceId: { $in: paidInvoiceIds } })
            .select('invoiceId issuedAt after.total delta.total paymentStatus')
            .lean(),
          InvoiceSettlement.find({ invoiceId: { $in: paidInvoiceIds } })
            .select('invoiceId amount')
            .lean(),
        ])
      : [[], []]

  const groupByInv = (docs) => {
    const map = new Map()
    for (const doc of docs) {
      const key = String(doc.invoiceId)
      if (!map.has(key)) map.set(key, [])
      map.get(key).push(doc)
    }
    return map
  }
  const adjByInv = groupByInv(invAdjustments)
  const settByInv = groupByInv(invSettlements)

  const paidPeriod = { count: 0, amount: 0, collectible: 0, cappedForRate: 0 }
  const unpaidPeriod = { count: 0, amount: 0 }
  const draftPeriod = { count: 0, amount: 0 }
  const voidPeriod = { count: 0, amount: 0 }
  const unpaidNow = { count: 0, amount: 0 }
  const draftNow = { count: 0, amount: 0 }
  const adjustmentDueNow = { count: 0, amount: 0 }
  const refundDueNow = { count: 0, amount: 0 }

  for (const inv of invoiceDocs) {
    const invTotal = num(inv.total)
    const inPeriodFlag = inv.issuedAt ? inRange(new Date(inv.issuedAt), from, to) : false

    if (inv.paymentStatus === 'PAID') {
      const key = String(inv._id)
      const adjs = adjByInv.get(key) || []
      const setts = settByInv.get(key) || []
      const ordered = [...adjs].sort(
        (a, b) =>
          new Date(a.issuedAt) - new Date(b.issuedAt) || String(a._id).localeCompare(String(b._id))
      )
      const latestTotal = ordered.length ? num(ordered[ordered.length - 1].after?.total) : invTotal
      const balance = computeInvoiceBalance({ invoice: inv, adjustments: adjs, settlements: setts }) ?? 0
      const collected = latestTotal - balance

      if (balance > 0) {
        adjustmentDueNow.count += 1
        adjustmentDueNow.amount += balance
      } else if (balance < 0) {
        refundDueNow.count += 1
        refundDueNow.amount += Math.abs(balance)
      }
      if (inPeriodFlag) {
        paidPeriod.count += 1
        paidPeriod.amount += collected
        paidPeriod.collectible += latestTotal
        paidPeriod.cappedForRate += Math.min(collected, latestTotal)
      }
    } else if (inv.paymentStatus === 'UNPAID') {
      unpaidNow.count += 1
      unpaidNow.amount += invTotal
      if (inPeriodFlag) {
        unpaidPeriod.count += 1
        unpaidPeriod.amount += invTotal
      }
    } else if (inv.paymentStatus === 'DRAFT') {
      draftNow.count += 1
      draftNow.amount += invTotal
      if (inPeriodFlag) {
        draftPeriod.count += 1
        draftPeriod.amount += invTotal
      }
    } else if (inv.paymentStatus === 'VOID' && inPeriodFlag) {
      voidPeriod.count += 1
      voidPeriod.amount += invTotal
    }
  }

  const collectibleCount = paidPeriod.count + unpaidPeriod.count + draftPeriod.count
  const collectibleAmount = paidPeriod.collectible + unpaidPeriod.amount + draftPeriod.amount

  return {
    available: true,
    outstandingNow: {
      count: unpaidNow.count + draftNow.count + adjustmentDueNow.count,
      amount: round(unpaidNow.amount + draftNow.amount + adjustmentDueNow.amount),
      unpaidCount: unpaidNow.count,
      unpaidAmount: round(unpaidNow.amount),
      draftCount: draftNow.count,
      draftAmount: round(draftNow.amount),
      adjustmentDueCount: adjustmentDueNow.count,
      adjustmentDueAmount: round(adjustmentDueNow.amount),
      refundDueCount: refundDueNow.count,
      refundDueAmount: round(refundDueNow.amount),
    },
    inPeriod: {
      totalCount: collectibleCount + voidPeriod.count,
      totalAmount: round(collectibleAmount + voidPeriod.amount),
      collectibleCount,
      collectibleAmount: round(collectibleAmount),
      paidCount: paidPeriod.count,
      paidAmount: round(paidPeriod.amount),
      unpaidCount: unpaidPeriod.count,
      unpaidAmount: round(unpaidPeriod.amount),
      draftCount: draftPeriod.count,
      draftAmount: round(draftPeriod.amount),
      voidCount: voidPeriod.count,
      voidAmount: round(voidPeriod.amount),
      collectionRatePct: rate(paidPeriod.cappedForRate, collectibleAmount),
    },
  }
}

export const loadTicketStats = async (ticketScope, canViewTickets, from, to) => {
  if (!canViewTickets || !ticketScope) {
    return {
      available: false,
      openNow: { total: 0, open: 0, inReview: 0, needsInfo: 0, approved: 0 },
      inPeriod: {
        total: 0,
        active: 0,
        done: 0,
        rejected: 0,
        cancelled: 0,
        resolutionRatePct: null,
        byType: [],
      },
    }
  }
  const agg = await Ticket.aggregate([
    { $match: ticketScope },
    {
      $facet: {
        openNow: [
          { $match: { status: { $in: ['OPEN', 'IN_REVIEW', 'NEEDS_INFO', 'APPROVED'] } } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ],
        periodByStatus: [
          { $match: { createdAt: { $gte: from, $lte: to } } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
        ],
        periodByType: [
          { $match: { createdAt: { $gte: from, $lte: to } } },
          { $group: { _id: '$type', count: { $sum: 1 } } },
        ],
      },
    },
  ])
  const facet = agg[0] || {}
  const toCountMap = (rows = []) => new Map(rows.map((row) => [row._id, num(row.count)]))
  const openMap = toCountMap(facet.openNow)
  const statusMap = toCountMap(facet.periodByStatus)
  const openCount = openMap.get('OPEN') || 0
  const inReviewCount = openMap.get('IN_REVIEW') || 0
  const needsInfoCount = openMap.get('NEEDS_INFO') || 0
  const approvedCount = openMap.get('APPROVED') || 0
  const done = statusMap.get('DONE') || 0
  const rejected = statusMap.get('REJECTED') || 0
  const cancelled = statusMap.get('CANCELLED') || 0
  const active =
    (statusMap.get('OPEN') || 0) +
    (statusMap.get('IN_REVIEW') || 0) +
    (statusMap.get('NEEDS_INFO') || 0) +
    (statusMap.get('APPROVED') || 0)
  const total = active + done + rejected + cancelled
  const byType = (facet.periodByType || [])
    .map((row) => ({ type: row._id, count: num(row.count) }))
    .filter((row) => row.type && row.count > 0)
    .sort((a, b) => b.count - a.count)

  return {
    available: true,
    openNow: {
      total: openCount + inReviewCount + needsInfoCount + approvedCount,
      open: openCount,
      inReview: inReviewCount,
      needsInfo: needsInfoCount,
      approved: approvedCount,
    },
    inPeriod: {
      total,
      active,
      done,
      rejected,
      cancelled,
      resolutionRatePct: rate(done, done + rejected + active),
      byType,
    },
  }
}

export const loadReviewStats = async (matchFilter, from, to) => {
  const agg = await CustomerReview.aggregate([
    { $match: matchFilter },
    {
      $facet: {
        inPeriod: [
          { $match: { createdAt: { $gte: from, $lte: to } } },
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              avgResultRating: { $avg: '$resultRating' },
              avgStaffRating: { $avg: '$staffRating' },
              lowCount: { $sum: { $cond: ['$flaggedLow', 1, 0] } },
            },
          },
        ],
        lowAllTime: [{ $match: { flaggedLow: true } }, { $count: 'count' }],
        distributionInPeriod: [
          { $match: { createdAt: { $gte: from, $lte: to } } },
          { $group: { _id: '$resultRating', count: { $sum: 1 } } },
        ],
        staffDistributionInPeriod: [
          {
            $match: {
              createdAt: { $gte: from, $lte: to },
              staffRating: { $gte: 1, $lte: 5 },
            },
          },
          { $group: { _id: '$staffRating', count: { $sum: 1 } } },
        ],
      },
    },
  ])
  const facet = agg[0] || {}
  const revPeriod = facet.inPeriod?.[0] || {
    total: 0,
    avgResultRating: null,
    avgStaffRating: null,
    lowCount: 0,
  }
  const round1 = (val) =>
    typeof val === 'number' && Number.isFinite(val) ? Math.round(val * 10) / 10 : null
  const buildDist = (rows) => {
    const map = new Map()
    let total = 0
    for (const row of rows || []) {
      const rating = Number(row._id)
      const count = Number(row.count || 0)
      if (rating >= 1 && rating <= 5 && count > 0) {
        map.set(rating, count)
        total += count
      }
    }
    return [5, 4, 3, 2, 1].map((rating) => {
      const count = map.get(rating) || 0
      return {
        rating,
        count,
        sharePct: total > 0 ? Math.round((count / total) * 1000) / 10 : 0,
      }
    })
  }

  return {
    inPeriod: {
      total: Number(revPeriod.total || 0),
      avgResultRating: round1(revPeriod.avgResultRating),
      avgStaffRating: round1(revPeriod.avgStaffRating),
      lowCount: Number(revPeriod.lowCount || 0),
      ratingDistribution: buildDist(facet.distributionInPeriod),
      staffRatingDistribution: buildDist(facet.staffDistributionInPeriod),
    },
    lowCountAllTime: Number(facet.lowAllTime?.[0]?.count || 0),
  }
}

export const loadPersonalWorkspaceSnapshot = async (userId, now) => {
  const [memberWsIds, openCardsRaw] = await Promise.all([
    WorkspaceMember.distinct('workspaceId', { userId }),
    Card.find({ assignees: userId, completedAt: null })
      .select('workspaceId boardId columnId deadline')
      .lean(),
  ])
  const activeWorkspaces =
    memberWsIds.length > 0
      ? await Workspace.find({ _id: { $in: memberWsIds }, archivedAt: null }).select('_id').lean()
      : []
  const openBoardIds = [...new Set(openCardsRaw.map((c) => toIdString(c.boardId)).filter(Boolean))]
  const doneColumnIds = new Set()
  if (openBoardIds.length > 0) {
    const boards = await Board.find({ _id: { $in: openBoardIds } }).select('columns').lean()
    for (const board of boards) {
      for (const col of board.columns || []) {
        if (col.isDone) doneColumnIds.add(String(col._id))
      }
    }
  }
  const activeWsSet = new Set(activeWorkspaces.map((w) => String(w._id)))
  const openCards = openCardsRaw.filter(
    (card) =>
      activeWsSet.has(String(card.workspaceId)) && !doneColumnIds.has(String(card.columnId))
  )
  const overdueCards = openCards.filter(
    (card) => card.deadline && new Date(card.deadline) < now
  ).length

  return {
    workspaceCount: activeWorkspaces.length,
    openCards: openCards.length,
    overdueCards,
  }
}

export const loadProjectCountSnapshot = async (projectScope, canViewProjects, now) => {
  if (!canViewProjects || !projectScope) {
    return {
      available: false,
      total: 0,
      active: 0,
      completed: 0,
      paused: 0,
      draft: 0,
      expiringSoon30: 0,
    }
  }
  const docs = await Project.find(projectScope)
    .select('status serviceItems.status serviceItems.endDate')
    .lean()
  let active = 0
  let completed = 0
  let paused = 0
  let draft = 0
  let expiringSoon30 = 0
  const in30Days = new Date(now.getTime() + 30 * DAY_MS)
  for (const project of docs) {
    if (project.status === 'ACTIVE') active += 1
    else if (project.status === 'COMPLETED') completed += 1
    else if (project.status === 'PAUSED') paused += 1
    else if (project.status === 'DRAFT') draft += 1
    if (project.status === 'ACTIVE') {
      for (const item of project.serviceItems || []) {
        if (
          ['ACTIVE', 'EXPIRING_SOON'].includes(item.status) &&
          item.endDate &&
          new Date(item.endDate) > now &&
          new Date(item.endDate) <= in30Days
        ) {
          expiringSoon30 += 1
        }
      }
    }
  }
  return {
    available: true,
    total: docs.length,
    active,
    completed,
    paused,
    draft,
    expiringSoon30,
  }
}

export const loadCustomerCountSnapshot = async (customerScope, canViewCustomers) => {
  if (!canViewCustomers || !customerScope) {
    return { available: false, total: 0, portalEnabled: 0 }
  }
  const [total, portalEnabled] = await Promise.all([
    Customer.countDocuments(customerScope),
    Customer.countDocuments({ ...customerScope, portalEnabled: true }),
  ])
  return { available: true, total, portalEnabled }
}
