import { timingSafeEqual } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { config } from '../config/index.js'
import { AppError } from '../lib/errors.js'

const SECRET = 'x-tapp-proxy-secret'
const VISITOR = 'x-tapp-visitor'

const same = (a: string, b: string) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

/** With PROXY_SECRET set, only our own website can use this server, although its address is public. */
export function onlyFromWebsite(req: Request, _res: Response, next: NextFunction) {
  if (config.PROXY_SECRET && !same(req.get(SECRET) ?? '', config.PROXY_SECRET)) throw new AppError(403, 'wrong_door', 'Please use the website.')
  next()
}

/**
 * The visitor's IP address. Some hosts, such as Vercel, replace X-Forwarded-For with the website's own address,
 * so the website sends the visitor's in a header. It is only believed together with the secret.
 */
export const visitorIp = (req: Request) => (config.PROXY_SECRET && req.get(VISITOR)) || req.ip || 'unknown'
