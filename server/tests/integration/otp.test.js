import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import bcrypt from 'bcrypt'
import OtpChallenge from '../../models/OtpChallenge.js'
import AuditLog from '../../models/AuditLog.js'
import { generateChallengeToken, hashChallengeToken, hashOtp } from '../../utils/otp.js'
import {
    useTestDB,
    api,
    createUser,
    createCustomer,
    loginAs,
    expectStatus,
    PASSWORD,
} from '../setup/apiHelpers.js'

const URL = '/api/v1/auth'

describe('OTP API', () => {
    useTestDB()

    let challengeToken

    // Tạo sẵn challenge trong DB để không phải gửi email thật
    beforeEach(async () => {
        const user = await createUser('dev')
        challengeToken = generateChallengeToken()
        const tokenHash = hashChallengeToken(challengeToken)
        await OtpChallenge.create({
            userId: user._id,
            tokenHash,
            otpHash: hashOtp('123456', tokenHash),
            expiresAt: new Date(Date.now() + 60000),
            resendAvailableAt: new Date(Date.now() + 30000),
        })
    })

    const verify = (body) => api().post(`${URL}/verify-otp`).send(body)

    it('should return 400 for missing token or malformed code', async () => {
        expectStatus(await verify({ otp: '123456' }), 400)
        expectStatus(await verify({ challengeToken, otp: '12' }), 400)
    })

    it('should sign in with a correct code, only once', async () => {
        const body = expectStatus(await verify({ challengeToken, otp: '123456' }), 200)
        assert.ok(body.accessToken)
        expectStatus(await verify({ challengeToken, otp: '123456' }), 404)
    })

    it('should lock the challenge after 5 wrong codes', async () => {
        for (let i = 0; i < 4; i += 1) {
            expectStatus(await verify({ challengeToken, otp: '000000' }), 401)
        }
        expectStatus(await verify({ challengeToken, otp: '000000' }), 429)
        assert.equal(await OtpChallenge.countDocuments(), 0)
    })

    it('should enforce the resend cooldown', async () => {
        expectStatus(await api().post(`${URL}/resend-otp`).send({ challengeToken }), 429)
    })
})

describe('Per-account 2FA toggle API', () => {
    useTestDB()

    const PORTAL_PASSWORD = 'PortalPassword123!'

    const seedChallenge = async (userId, principalType) => {
        const token = generateChallengeToken()
        const tokenHash = hashChallengeToken(token)
        await OtpChallenge.create({
            userId,
            principalType,
            tokenHash,
            otpHash: hashOtp('654321', tokenHash),
            expiresAt: new Date(Date.now() + 60000),
            resendAvailableAt: new Date(Date.now() + 30000),
        })
    }

    const withOtpEnabled = async (fn) => {
        const prev = process.env.OTP_ENABLED
        process.env.OTP_ENABLED = 'true'
        try {
            return await fn()
        } finally {
            if (prev === undefined) delete process.env.OTP_ENABLED
            else process.env.OTP_ENABLED = prev
        }
    }

    it('lets admin and staff toggle 2FA with password verification to disable and bypass OTP on sign-in', async () => {
        for (const role of ['admin', 'pm']) {
            const session = await loginAs(role)

            await withOtpEnabled(async () => {
                const me = expectStatus(await session.get(`${URL}/me`), 200)
                assert.equal(me.user.twoFactorEnabled, true)
                assert.equal(me.systemOtpEnabled, true)

                // Invalid enabled value
                expectStatus(
                    await session.patch(`${URL}/me/two-factor`, { enabled: 'no' }),
                    400
                )

                // Missing password when disabling
                expectStatus(
                    await session.patch(`${URL}/me/two-factor`, { enabled: false }),
                    400
                )

                // Wrong password when disabling -> 400 (not 401) + audit failure + stays enabled
                expectStatus(
                    await session.patch(`${URL}/me/two-factor`, {
                        enabled: false,
                        password: 'WrongPassword!',
                    }),
                    400
                )
                const failedAudit = await AuditLog.findOne({
                    action: 'USER_TWO_FACTOR_UPDATE',
                    targetId: session.user._id,
                    outcome: 'failure',
                })
                assert.ok(failedAudit)
                assert.equal(expectStatus(await session.get(`${URL}/me`), 200).user.twoFactorEnabled, true)

                // Correct password -> disables 2FA, clears pending OTP challenge, logs success
                await seedChallenge(session.user._id, 'user')
                const disabled = expectStatus(
                    await session.patch(`${URL}/me/two-factor`, {
                        enabled: false,
                        password: PASSWORD,
                    }),
                    200
                )
                assert.equal(disabled.user.twoFactorEnabled, false)
                assert.equal(disabled.systemOtpEnabled, true)
                assert.equal(
                    await OtpChallenge.countDocuments({ userId: session.user._id, principalType: 'user' }),
                    0
                )
                const okAudit = await AuditLog.findOne({
                    action: 'USER_TWO_FACTOR_UPDATE',
                    targetId: session.user._id,
                    outcome: 'success',
                })
                assert.ok(okAudit)

                // Sign-in skips OTP while OTP_ENABLED=true because account disabled 2FA
                const signInBody = expectStatus(
                    await api().post(`${URL}/signin`).send({
                        username: session.user.username,
                        password: PASSWORD,
                    }),
                    200
                )
                assert.ok(signInBody.accessToken)
                assert.equal(signInBody.requiresOtp, undefined)
                assert.equal(signInBody.user.twoFactorEnabled, false)

                // Turn back ON without password
                const enabled = expectStatus(
                    await session.patch(`${URL}/me/two-factor`, { enabled: true }),
                    200
                )
                assert.equal(enabled.user.twoFactorEnabled, true)
            })
        }
    })

    it('lets customer toggle 2FA, bypass OTP on sign-in when disabled, and blocks while mustChangePassword is true', async () => {
        const hashedPassword = await bcrypt.hash(PORTAL_PASSWORD, 4)
        const customer = await createCustomer({
            username: 'khach.2fa',
            hashedPassword,
            portalEnabled: true,
            mustChangePassword: false,
        })

        const signInRes = expectStatus(
            await api().post('/api/v1/portal/auth/signin').send({
                username: customer.username,
                password: PORTAL_PASSWORD,
            }),
            200
        )
        const auth = (req) => req.set('Authorization', `Bearer ${signInRes.accessToken}`)

        await withOtpEnabled(async () => {
            const me = expectStatus(await auth(api().get('/api/v1/portal/auth/me')), 200)
            assert.equal(me.customer.twoFactorEnabled, true)
            assert.equal(me.systemOtpEnabled, true)

            expectStatus(
                await auth(api().patch('/api/v1/portal/auth/two-factor')).send({ enabled: false }),
                400
            )
            expectStatus(
                await auth(api().patch('/api/v1/portal/auth/two-factor')).send({
                    enabled: false,
                    password: 'WrongPassword!',
                }),
                400
            )
            const failedAudit = await AuditLog.findOne({
                action: 'CUSTOMER_PORTAL_TWO_FACTOR_UPDATE',
                targetId: customer._id,
                outcome: 'failure',
            })
            assert.ok(failedAudit)

            await seedChallenge(customer._id, 'customer')
            const disabled = expectStatus(
                await auth(api().patch('/api/v1/portal/auth/two-factor')).send({
                    enabled: false,
                    password: PORTAL_PASSWORD,
                }),
                200
            )
            assert.equal(disabled.customer.twoFactorEnabled, false)
            assert.equal(
                await OtpChallenge.countDocuments({ userId: customer._id, principalType: 'customer' }),
                0
            )
            const okAudit = await AuditLog.findOne({
                action: 'CUSTOMER_PORTAL_TWO_FACTOR_UPDATE',
                targetId: customer._id,
                outcome: 'success',
            })
            assert.ok(okAudit)

            // Sign-in skips OTP while OTP_ENABLED=true
            const bypass = expectStatus(
                await api().post('/api/v1/portal/auth/signin').send({
                    username: customer.username,
                    password: PORTAL_PASSWORD,
                }),
                200
            )
            assert.ok(bypass.accessToken)
            assert.equal(bypass.requiresOtp, undefined)
            assert.equal(bypass.customer.twoFactorEnabled, false)

            // Re-enable without password
            const reEnabled = expectStatus(
                await auth(api().patch('/api/v1/portal/auth/two-factor')).send({ enabled: true }),
                200
            )
            assert.equal(reEnabled.customer.twoFactorEnabled, true)
        })

        // mustChangePassword customer is blocked (403)
        const tempCustomer = await createCustomer({
            username: 'khach.temp',
            hashedPassword,
            portalEnabled: true,
            mustChangePassword: true,
        })
        const tempSignIn = expectStatus(
            await api().post('/api/v1/portal/auth/signin').send({
                username: tempCustomer.username,
                password: PORTAL_PASSWORD,
            }),
            200
        )
        expectStatus(
            await api()
                .patch('/api/v1/portal/auth/two-factor')
                .set('Authorization', `Bearer ${tempSignIn.accessToken}`)
                .send({ enabled: false, password: PORTAL_PASSWORD }),
            403
        )
    })

    it('enforces /signin OTP cooldown, account-level OTP verify lockout, failure audit on change-password, and passwordCheckLimiter', async () => {
        const prevOtpEnabled = process.env.OTP_ENABLED
        const prevBrevoKey = process.env.BREVO_API_KEY
        const prevMailFrom = process.env.MAIL_FROM_EMAIL
        const origFetch = globalThis.fetch
        let sentCount = 0

        process.env.OTP_ENABLED = 'true'
        process.env.BREVO_API_KEY = 'test-brevo-key'
        process.env.MAIL_FROM_EMAIL = 'noreply@test.local'
        globalThis.fetch = async (url, init) => {
            if (String(url).includes('api.brevo.com')) {
                sentCount += 1
                return new Response(JSON.stringify({ messageId: `msg-${sentCount}` }), {
                    status: 201,
                    headers: { 'Content-Type': 'application/json' },
                })
            }
            return origFetch(url, init)
        }

        try {
            const user = await createUser('dev')
            // H1: first /signin issues OTP, immediate second /signin is blocked by cooldown and does not reset challenge
            const firstSignIn = expectStatus(
                await api().post(`${URL}/signin`).send({ username: user.username, password: PASSWORD }),
                200
            )
            assert.equal(firstSignIn.requiresOtp, true)
            assert.equal(sentCount, 1)

            expectStatus(
                await api().post(`${URL}/signin`).send({ username: user.username, password: PASSWORD }),
                429
            )
            assert.equal(sentCount, 1)
            const stored = await OtpChallenge.findOne({ userId: user._id, principalType: 'user' }).lean()
            assert.ok(stored)
            assert.equal(stored.tokenHash, hashChallengeToken(firstSignIn.challengeToken))

            // Account-wide OTP verify failure lockout across distinct challenges (10 wrong guesses -> 3rd challenge blocked)
            await OtpChallenge.deleteMany({ userId: user._id, principalType: 'user' })
            const makeChallenge = async () => {
                const tok = generateChallengeToken()
                const tHash = hashChallengeToken(tok)
                await OtpChallenge.create({
                    userId: user._id,
                    principalType: 'user',
                    tokenHash: tHash,
                    otpHash: hashOtp('123456', tHash),
                    expiresAt: new Date(Date.now() + 60000),
                    resendAvailableAt: new Date(Date.now() + 30000),
                })
                return tok
            }

            const ch1 = await makeChallenge()
            for (let i = 0; i < 4; i += 1) {
                expectStatus(await api().post(`${URL}/verify-otp`).send({ challengeToken: ch1, otp: '000000' }), 401)
            }
            expectStatus(await api().post(`${URL}/verify-otp`).send({ challengeToken: ch1, otp: '000000' }), 429)

            const ch2 = await makeChallenge()
            for (let i = 0; i < 4; i += 1) {
                expectStatus(await api().post(`${URL}/verify-otp`).send({ challengeToken: ch2, otp: '000000' }), 401)
            }
            expectStatus(await api().post(`${URL}/verify-otp`).send({ challengeToken: ch2, otp: '000000' }), 429)

            // Even with the CORRECT OTP on a brand new challenge, account is locked (429)
            const ch3 = await makeChallenge()
            expectStatus(await api().post(`${URL}/verify-otp`).send({ challengeToken: ch3, otp: '123456' }), 429)
        } finally {
            globalThis.fetch = origFetch
            if (prevOtpEnabled === undefined) delete process.env.OTP_ENABLED
            else process.env.OTP_ENABLED = prevOtpEnabled
            if (prevBrevoKey === undefined) delete process.env.BREVO_API_KEY
            else process.env.BREVO_API_KEY = prevBrevoKey
            if (prevMailFrom === undefined) delete process.env.MAIL_FROM_EMAIL
            else process.env.MAIL_FROM_EMAIL = prevMailFrom
        }

        // M1: wrong currentPassword in change-password writes failure audit and hits passwordCheckLimiter after 10 fails
        const target = await loginAs('pm')
        for (let i = 0; i < 10; i += 1) {
            expectStatus(
                await target.post(`${URL}/change-password`, {
                    currentPassword: 'WrongPassword!',
                    newPassword: 'BrandNewPassword123!',
                }),
                400
            )
        }
        const changeFailAudit = await AuditLog.findOne({
            action: 'USER_CHANGE_PASSWORD',
            targetId: target.user._id,
            outcome: 'failure',
        })
        assert.ok(changeFailAudit)
        expectStatus(
            await target.post(`${URL}/change-password`, {
                currentPassword: PASSWORD,
                newPassword: 'BrandNewPassword123!',
            }),
            429
        )
    })
})
