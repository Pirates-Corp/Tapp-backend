import { generateKeyPair, SignJWT } from 'jose'
import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { config, loadConfig } from '../src/config/index.js'
import { google } from '../src/modules/auth/google.js'
import { Invites, Users } from '../src/modules/auth/model.js'
import { PASSWORD, app, expectError, lastCode, login } from './helpers.js'
import { outbox } from './setup.js'

const post = (path: string, body: object) => request(app).post(`/api/auth/${path}`).send(body)
const email = 'tailor@example.com'

async function registered(address = email) {
  const agent = request.agent(app)
  await agent.post('/api/auth/register').send({ email: address, password: PASSWORD }).expect(201)
  return agent
}
const me = async (agent: ReturnType<typeof request.agent>) => (await agent.get('/api/auth/me').expect(200)).body.user

describe('register and log in', () => {
  it('opens an account that the same password opens again', async () => {
    const agent = await registered('Tailor@Example.com')
    expect(await me(agent)).toMatchObject({ email, isAdmin: false })
    await agent.post('/api/auth/logout')
    expect(await me(agent)).toBeNull()
    await agent.post('/api/auth/login').send({ email, password: PASSWORD }).expect(200)
    expect(await me(agent)).toMatchObject({ email })
    expect((await Users.findOne({ email }))!.passwordHash).not.toContain(PASSWORD)
  })

  it('gives the same answer for a wrong password, an unknown address and an account without a password', async () => {
    await registered()
    await Users.create({ email: 'google@example.com' })
    for (const who of [email, 'nobody@example.com', 'google@example.com']) expectError(await post('login', { email: who, password: 'wrong horse' }), 401, 'wrong_password')
  })

  it('refuses short passwords, taken addresses and the address of the platform owner', async () => {
    await registered()
    expectError(await post('register', { email: 'b@example.com', password: 'short' }), 400, 'invalid')
    expectError(await post('register', { email, password: 'another horse' }), 409, 'has_account')
    expectError(await post('register', { email: 'owner@example.com', password: PASSWORD }), 409, 'has_account')
  })

  it('lets only invited tailors register when sign-up is by invitation', async () => {
    config.SIGNUP_MODE = 'invite'
    expectError(await post('register', { email, password: PASSWORD }), 403, 'not_invited')
    await Invites.create({ email })
    await registered()
    expect((await Invites.findOne({ email }))!.usedAt).toBeTruthy()
  })

  it('gives no rights to an address that nobody confirmed', async () => {
    const agent = await registered()
    config.PLATFORM_ADMIN_EMAILS.push(email)
    try {
      expect(await me(agent)).toMatchObject({ isAdmin: false })
      await agent.get('/api/invites').expect(403)
    } finally {
      config.PLATFORM_ADMIN_EMAILS.pop()
    }
    await agent.post('/api/shop').send({ name: 'A', slug: 'a-shop', address: '' }).expect(201)
    expectError(await agent.post(`/api/orders/${'0'.repeat(24)}/email`).send({}), 403, 'unconfirmed')
  })
})

describe('forgot password', () => {
  it('sends nothing to an unknown address, without saying so', async () => {
    await post('code', { email: 'stranger@example.com' }).expect(200)
    expect(outbox).toHaveLength(0)
  })

  it('sets a new password once per code and ends other logins', async () => {
    const old = await registered()
    // Login times are kept in whole seconds.
    await new Promise((r) => setTimeout(r, 1100))
    await post('code', { email })
    const code = lastCode()
    expectError(await post('reset', { email, code, password: 'short' }), 400, 'invalid')
    await post('reset', { email, code, password: 'new horse battery' }).expect(200)
    expectError(await post('reset', { email, code, password: 'third horse' }), 400, 'wrong_code')
    expect(await me(old)).toBeNull()
    await post('login', { email, password: PASSWORD }).expect(401)
    await post('login', { email, password: 'new horse battery' }).expect(200)
  })

  it('lets the platform owner set a first password', async () => {
    const owner = await login('owner@example.com')
    expect(await me(owner)).toMatchObject({ isAdmin: true })
  })

  it('stops after 5 wrong tries, even with the right code', async () => {
    await registered()
    await post('code', { email })
    const right = lastCode()
    const wrong = right === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) await post('reset', { email, code: wrong, password: PASSWORD }).expect(400)
    await post('reset', { email, code: right, password: PASSWORD }).expect(400)
  })

  it('sends at most 5 codes an hour to one address', async () => {
    await registered()
    for (let i = 0; i < 5; i++) await post('code', { email }).expect(200)
    await post('code', { email }).expect(429)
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

  it('opens the same account as the password', async () => {
    await login('tailor@gmail.com')
    const { agent, to } = await callback(person)
    expect(to).toBe('http://localhost:3000/admin')
    expect((await agent.get('/api/auth/me')).body.user.email).toBe('tailor@gmail.com')
    expect(await Users.countDocuments()).toBe(1)
  })

  it('takes an account back from someone who registered the address of another person', async () => {
    const stranger = await registered(person.email)
    await new Promise((r) => setTimeout(r, 1100))
    const { agent } = await callback(person)
    expect(await me(agent)).toMatchObject({ email: person.email })
    expect(await me(stranger)).toBeNull()
    await post('login', { email: person.email, password: PASSWORD }).expect(401)
  })

  it('refuses people who are not invited, other states, other nonces and unconfirmed addresses', async () => {
    config.SIGNUP_MODE = 'invite'
    expect((await callback(person)).to).toContain('error=not_invited')
    await Invites.create([{ email: 'tailor@gmail.com' }, { email: 'tailor@example.com' }])
    expect((await callback(person, { state: 'other' })).to).toContain('error=google_failed')
    expect((await callback(person, { nonce: 'other' })).to).toContain('error=google_failed')
    expect((await callback({ ...person, email_verified: false })).to).toContain('error=google_failed')
    expect((await callback({ ...person, email: 'tailor@example.com' })).to).toContain('error=use_password')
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
