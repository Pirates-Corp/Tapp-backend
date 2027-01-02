import type { NextFunction, Request, Response } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { config } from '../config/index.js'
import { AppError } from '../lib/errors.js'
import { RateStore } from '../lib/rate-store.js'
import { visitorIp } from './visitor.js'

/** Refuses changes sent by other websites. Login cookies are also SameSite=Lax; this is a second lock. */
export function sameOrigin(req: Request, _res: Response, next: NextFunction) {
  const origin = req.get('origin')
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && origin !== config.APP_URL)
    throw new AppError(403, 'wrong_origin', 'This request came from another website.')
  next()
}

const counter = (name: string, max: number, minutes: number, keyGenerator: (req: Request) => string) =>
  rateLimit({
    windowMs: minutes * 60_000,
    limit: max,
    store: new RateStore(name),
    keyGenerator,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => config.NODE_ENV === 'test',
    handler: (_req, res) => void res.status(429).json({ error: { code: 'too_many', message: 'Too many tries. Please wait a few minutes.' } }),
  })

/** Limits how often one visitor can do something that sends email or creates records. */
export const limit = (name: string, max: number, minutes: number) => counter(name, max, minutes, (req) => ipKeyGenerator(visitorIp(req)))

/** Limits tries for one account, also when they come from many places. */
export const limitEmail = (name: string, max: number, minutes: number) => counter(name, max, minutes, (req) => String(req.body?.email).trim().toLowerCase())

/** Emails a shop may send its customers in a day, so that one shop cannot use up everyone's sending limit. */
export const emailLimit = rateLimit({
  windowMs: 24 * 3600_000,
  limit: 50,
  store: new RateStore('shop-email'),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (_req, res) => String(res.locals.shop._id),
  skip: () => config.NODE_ENV === 'test',
  handler: (_req, res) => void res.status(429).json({ error: { code: 'too_many', message: 'Your shop has sent 50 emails today. Please use WhatsApp, or send more tomorrow.' } }),
})
