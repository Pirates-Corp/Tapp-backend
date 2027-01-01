import { generateKeyPair, SignJWT } from 'jose'
import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { config, loadConfig } from '../src/config/index.js'
import { google } from '../src/modules/auth/google.js'
import { Invites, Users } from '../src/modules/auth/model.js'
import { app, expectError, lastCode, login } from './helpers.js'
import { outbox } from './setup.js'

describe('email code', () => {
  it('sends nothing to someone who is not invited, without saying so', async () => {
    await request(app).post('/api/auth/code').send({ email: 'stranger@example.com' }).expect(200)
    expect(outbox).toHaveLength(0)
  })

  it('signs an invited tailor in, once per code', async () => {
    const agent = await login('tailor@example.com')
    expect((await agent.get('/api/auth/me')).body).toMatchObject({ user: { email: 'tailor@example.com', isAdmin: false }, shop: null })
    expectError(await request(app).post('/api/auth/verify').send({ email: 'tailor@example.com', code: lastCode() }), 400, 'wrong_code')
    expect((await Invites.findOne({ email: 'tailor@example.com' }))!.usedAt).toBeTruthy()
    await agent.post('/api/auth/logout')
    expect((await agent.get('/api/auth/me')).body.user).toBeNull()
  })

  it('stops after 5 wrong tries, even with the right code', async () => {
    await Invites.create({ email: 'a@example.com' })
    await request(app).post('/api/auth/code').send({ email: 'a@example.com' })
    const right = lastCode()
    const wrong = right === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/verify').send({ email: 'a@example.com', code: wrong }).expect(400)
    await request(app).post('/api/auth/verify').send({ email: 'a@example.com', code: right }).expect(400)
  })

  it('sends at most 5 codes an hour to one address', async () => {
    await Invites.create({ email: 'a@example.com' })
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/code').send({ email: 'a@example.com' }).expect(200)
    await request(app).post('/api/auth/code').send({ email: 'a@example.com' }).expect(429)
  })
})

describe('invites', () => {
  it('only the platform owner can invite', async () => {
    const tailor = await login('tailor@example.com')
    await tailor.get('/api/invites').expect(403)
    const owner = await login('owner@example.com')
    await owner.post('/api/invites').send({ email: 'New@Example.com' }).expect(201)
    expect(outbox.at(-1)!.to).toBe('new@example.com')
    expect((await owner.get('/api/invites')).body.map((i: { email: string }) => i.email)).toContain('new@example.com')
  })
})

describe('Google login', () => {
  const realKeys = google.keys
  afterEach(() => {
    vi.unstubAllGlobals()
    google.keys = realKeys
    config.GOOGLE_CLIENT_ID = config.GOOGLE_CLIENT_SECRET = undefined
  })

  /** Plays Google's part: signs an ID token for `claims` with a key made for the test. */
  async function callback(claims: object, change: { state?: string; nonce?: string } = {}) {
    config.GOOGLE_CLIENT_ID = 'client'
    config.GOOGLE_CLIENT_SECRET = 'secret'
    const agent = request.agent(app)
    const q = new URL((await agent.get('/api/auth/google').expect(302)).headers.location!).searchParams
    const { publicKey, privateKey } = await generateKeyPair('RS256')
    google.keys = (async () => publicKey) as unknown as typeof google.keys
    const id_token = await new SignJWT({ nonce: change.nonce ?? q.get('nonce')!, ...claims })
      .setProtectedHeader({ alg: 'RS256' })
      .setIssuer('https://accounts.google.com')
      .setAudience('client')
      .setExpirationTime('5m')
      .sign(privateKey)
    vi.stubGlobal('fetch', async () => Response.json({ id_token }))
    const res = await agent.get('/api/auth/google/callback').query({ code: 'x', state: change.state ?? q.get('state')! })
    return { agent, to: res.headers.location }
  }
  const person = { sub: 'g1', email: 'tailor@gmail.com', email_verified: true, name: 'Tailor' }

  it('opens the same account as the email code', async () => {
    await login('tailor@gmail.com')
    const { agent, to } = await callback(person)
    expect(to).toBe('http://localhost:3000/admin')
    expect((await agent.get('/api/auth/me')).body.user.email).toBe('tailor@gmail.com')
    expect(await Users.countDocuments()).toBe(1)
  })

  it('refuses people who are not invited, other states, other nonces and unconfirmed addresses', async () => {
    expect((await callback(person)).to).toContain('error=not_invited')
    await Invites.create([{ email: 'tailor@gmail.com' }, { email: 'tailor@example.com' }])
    expect((await callback(person, { state: 'other' })).to).toContain('error=google_failed')
    expect((await callback(person, { nonce: 'other' })).to).toContain('error=google_failed')
    expect((await callback({ ...person, email_verified: false })).to).toContain('error=google_failed')
    expect((await callback({ ...person, email: 'tailor@example.com' })).to).toContain('error=use_code')
    expect(await Users.countDocuments()).toBe(0)
  })
})

describe('safety', () => {
  it('refuses changes sent from another website', async () => {
    expectError(await request(app).post('/api/auth/logout').set('origin', 'https://evil.example'), 403, 'wrong_origin')
  })
  it('does not start in production with unsafe settings', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/SESSION_SECRET[\s\S]*APP_URL[\s\S]*RESEND/)
  })
})
