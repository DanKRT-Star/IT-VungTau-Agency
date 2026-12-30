import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'

import { toPortalChatMessageDto, toPortalConversationDto } from '#modules/chat/chatDto.js'
import { sanitizeChatBody } from '#modules/chat/chatService.js'
import { validateEnv } from '#utils/env.js'
import { isValidPeriodKey } from '#utils/periodKey.js'
import { getVnMonthRange } from '#domain/kpiMonth.js'
import { resolveAutoStatus } from '#domain/projectAutoStatus.js'
import { buildKpiWorkbook } from '#domain/kpiReport.js'
import { hashOtp, verifyOtpHash } from '#utils/otp.js'
import User from '#models/User.js'
import { roleFromScope } from '#domain/projectAccess.js'

describe('Low hardening fixes', () => {
  it('masks admin role and staff ObjectIds in portal chat DTOs', () => {
    const adminId = new mongoose.Types.ObjectId()
    const pmId = new mongoose.Types.ObjectId()
    const custId = new mongoose.Types.ObjectId()
    const convId = new mongoose.Types.ObjectId()

    const convDto = toPortalConversationDto(
      { _id: convId },
      {
        _id: custId,
        fullName: 'Khách A',
        supportStaffIds: [
          { _id: adminId, displayName: 'Boss', role: 'admin' },
          { _id: pmId, displayName: 'PM Nam', role: 'pm' },
        ],
      }
    )
    assert.deepEqual(
      convDto.participants.map((p) => p.role),
      ['customer', 'pm']
    )

    const msgDto = toPortalChatMessageDto({
      _id: new mongoose.Types.ObjectId(),
      conversationId: convId,
      senderType: 'user',
      senderUserId: adminId,
      senderName: 'Boss',
      senderRole: 'admin',
      body: 'Chào bạn',
      readBy: [
        { principalType: 'user', principalId: adminId, readAt: new Date() },
        { principalType: 'customer', principalId: custId, readAt: new Date() },
      ],
      createdAt: new Date(),
    })
    assert.equal(msgDto.senderId, null)
    assert.equal(msgDto.senderRole, 'support')
    assert.equal(msgDto.readBy[0].principalId, null)
    assert.equal(String(msgDto.readBy[1].principalId), String(custId))
  })

  it('strips HTML tags while preserving plain &, <, > characters in chat body', () => {
    const result = sanitizeChatBody('<img src=x onerror=alert(1)>A & B, 1 < 2 & 3 > 2')
    assert.equal(result.value, 'A & B, 1 < 2 & 3 > 2')
  })

  it('enforces strong ACCESS_TOKEN_SECRET in production and warns when OTP_SECRET is unset', () => {
    assert.throws(() =>
      validateEnv({
        NODE_ENV: 'production',
        MONGO_URI: 'mongodb://localhost/test',
        ACCESS_TOKEN_SECRET: 'too-short',
      })
    )
    const prod = validateEnv({
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb://localhost/test',
      ACCESS_TOKEN_SECRET: 'x'.repeat(32),
      CLIENT_URL: 'https://example.com',
      SEED_ADMIN_PASSWORD: 'SecretPassword123!',
      BREVO_API_KEY: 'key',
    })
    assert.ok(prod.warnings.some((w) => w.includes('OTP_SECRET')))
  })

  it('validates ISO W53 week keys and rejects years below 1000', () => {
    assert.equal(isValidPeriodKey('WEEKLY', '2025-W53'), false)
    assert.equal(isValidPeriodKey('WEEKLY', '2026-W53'), true)
    assert.equal(isValidPeriodKey('MONTHLY', '0026-01'), false)
    assert.equal(getVnMonthRange('0026-01'), null)
    assert.ok(getVnMonthRange('2026-01'))
  })

  it('resumes autoPaused project when all items are CANCELLED and websiteDevFee > 0', () => {
    const next = resolveAutoStatus({
      status: 'PAUSED',
      autoPaused: true,
      websiteDevFee: 5_000_000,
      serviceItems: [{ status: 'CANCELLED' }],
    })
    assert.equal(next?.status, 'ACTIVE')
    assert.equal(next?.autoPaused, false)
  })

  it('neutralizes CSV/Excel formula prefixes in KPI workbook string cells', () => {
    const wb = buildKpiWorkbook(
      [
        {
          role: 'dev',
          user: { displayName: '=HYPERLINK("http://evil")', username: 'dev1' },
          score: 80,
          metrics: {
            cardsDone: 1,
            tasksDone: 1,
            effortHours: 2,
            onTimeRate: 1,
            overdueOpen: 0,
            openCards: 0,
            openTasks: 0,
            medianCycleDays: 1,
            onlineHours: 4,
            activeDays: 1,
            workingDays: 1,
            comments: 0,
          },
          components: [],
        },
      ],
      { from: new Date('2026-12-01T00:00:00.000Z'), to: new Date('2026-12-31T00:00:00.000Z') }
    )
    const sheet = wb.getWorksheet('Developer')
    assert.equal(sheet.getRow(2).getCell(1).value, `'=HYPERLINK("http://evil")`)
  })

  it('derives OTP HMAC key cleanly when OTP_SECRET is absent', () => {
    const prevOtp = process.env.OTP_SECRET
    const prevAccess = process.env.ACCESS_TOKEN_SECRET
    try {
      delete process.env.OTP_SECRET
      process.env.ACCESS_TOKEN_SECRET = 'fallback-secret-for-unit-test-only'
      const h = hashOtp('123456', 'tokhash')
      assert.equal(verifyOtpHash('123456', 'tokhash', h), true)
      assert.equal(verifyOtpHash('654321', 'tokhash', h), false)
    } finally {
      if (prevOtp === undefined) delete process.env.OTP_SECRET
      else process.env.OTP_SECRET = prevOtp
      if (prevAccess === undefined) delete process.env.ACCESS_TOKEN_SECRET
      else process.env.ACCESS_TOKEN_SECRET = prevAccess
    }
  })

  it('validates User.username format and returns null from roleFromScope when out of scope', () => {
    const badUser = new User({
      username: 'ab',
      hashedPassword: 'h',
      email: 'ab@example.com',
      displayName: 'AB',
      role: 'dev',
    })
    assert.ok(badUser.validateSync()?.errors?.username)

    const badChars = new User({
      username: 'bad user!',
      hashedPassword: 'h',
      email: 'bad@example.com',
      displayName: 'Bad',
      role: 'dev',
    })
    assert.ok(badChars.validateSync()?.errors?.username)

    assert.equal(
      roleFromScope(
        { _id: new mongoose.Types.ObjectId(), role: 'dev', permissions: [] },
        { leadId: new mongoose.Types.ObjectId() }
      ),
      null
    )
  })
})
