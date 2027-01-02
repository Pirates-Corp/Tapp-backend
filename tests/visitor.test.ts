import request from 'supertest'
import { afterEach, describe, expect, it } from 'vitest'
import type { Options } from 'express-rate-limit'
import { config, loadConfig } from '../src/config/index.js'
import { RateCounts, RateStore } from '../src/lib/rate-store.js'
import { visitorIp } from '../src/middleware/visitor.js'
import { app, expectError } from './helpers.js'

const SECRET = 's'.repeat(40)
afterEach(() => {
  config.PROXY_SECRET = undefined
})

it('with a secret, only the website gets in', async () => {
  config.PROXY_SECRET = SECRET
  expectError(await request(app).get('/api/auth/me'), 403, 'wrong_door')
  expectError(await request(app).get('/api/auth/me').set('x-tapp-proxy-secret', 'wrong'), 403, 'wrong_door')
  await request(app).get('/api/auth/me').set('x-tapp-proxy-secret', SECRET).expect(200)
  await request(app).get('/api/health').expect(200)
})

it('believes the visitor header only together with a secret', () => {
  const req = { ip: '10.0.0.1', get: () => '203.0.113.7' } as unknown as Parameters<typeof visitorIp>[0]
  expect(visitorIp(req)).toBe('10.0.0.1')
  config.PROXY_SECRET = SECRET
  expect(visitorIp(req)).toBe('203.0.113.7')
})

it('on Vercel, the settings must include S3 and the secret', () => {
  const env = { NODE_ENV: 'production', APP_URL: 'https://x.example', SESSION_SECRET: 'a'.repeat(40), RESEND_API_KEY: 'k', EMAIL_FROM: 'a@x.example' }
  expect(() => loadConfig(env)).not.toThrow()
  expect(() => loadConfig({ ...env, VERCEL: '1' })).toThrow(/STORAGE[\s\S]*PROXY_SECRET/)
  expect(() => loadConfig({ ...env, VERCEL: '1', STORAGE: 's3', S3_BUCKET: 'b', PROXY_SECRET: SECRET })).not.toThrow()
  expect(() => loadConfig({ ...env, VERCEL: '1', STORAGE: 'none', PROXY_SECRET: SECRET })).not.toThrow()
})

describe('counting tries in the database', () => {
  const store = (name: string, windowMs = 60_000) => {
    const s = new RateStore(name)
    s.init({ windowMs } as Options)
    return s
  }
  it('two servers share one count, also at the same moment', async () => {
    const [a, b] = [store('x'), store('x')]
    const hits = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).increment('203.0.113.7')))
    expect(hits.map((h) => h.totalHits).sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect((await store('y').increment('203.0.113.7')).totalHits).toBe(1)
    expect(JSON.stringify(await RateCounts.find().lean())).not.toContain('203.0.113.7')
  })
  it('starts again after the time is over', async () => {
    const s = store('z', 30)
    await s.increment('k')
    await s.increment('k')
    await new Promise((r) => setTimeout(r, 50))
    expect((await s.increment('k')).totalHits).toBe(1)
  })
})
