import { describe, it, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

import OtpChallenge from '../../models/OtpChallenge.js'
import { generateChallengeToken, hashChallengeToken, hashOtp } from '../../utils/otp.js'
import { useTestDB, api, createUser, expectStatus } from '../setup/apiHelpers.js'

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
