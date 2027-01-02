import type { Request, Response } from 'express'
import { SignJWT, jwtVerify } from 'jose'
import { config } from '../../config/index.js'
import { Users } from './model.js'

const key = new TextEncoder().encode(config.SESSION_SECRET)
const COOKIE = 'tapp_session'
const DAYS = 30

const sign = (audience: string, claims: Record<string, unknown>, expires: string) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'HS256' }).setAudience(audience).setIssuedAt().setExpirationTime(expires).sign(key)

async function verify(audience: string, token: string | undefined) {
  if (!token) return null
  try {
    return (await jwtVerify(token, key, { audience, algorithms: ['HS256'] })).payload
  } catch {
    return null
  }
}

export const cookieOptions = (maxAge: number) =>
  ({ httpOnly: true, sameSite: 'lax', secure: config.NODE_ENV === 'production', path: '/', maxAge }) as const

export async function startSession(res: Response, userId: string) {
  res.cookie(COOKIE, await sign('tailor', { uid: userId }, `${DAYS}d`), cookieOptions(DAYS * 864e5))
}

export const endSession = (res: Response) => res.clearCookie(COOKIE, { ...cookieOptions(0), maxAge: undefined })

export async function sessionUser(req: Request) {
  const session = await verify('tailor', req.cookies?.[COOKIE])
  const user = session && (await Users.findById(session.uid))
  // Login times are kept in whole seconds.
  return user && session.iat! >= Math.floor((user.sessionsFrom?.getTime() ?? 0) / 1000) ? user : null
}

/** What a returning customer has proved: that they read email at `email`, saved under `phoneKey`, in one shop. */
export interface CustomerProof {
  shopId: string
  phoneKey: string
  email: string
}

export const customerToken = (p: CustomerProof) => sign('customer', { ...p }, '1h')

export async function customerProof(req: Request, shopId: string): Promise<CustomerProof | null> {
  const p = await verify('customer', req.get('authorization')?.replace(/^Bearer /, ''))
  return p?.shopId === shopId ? (p as unknown as CustomerProof) : null
}

export const signState = (claims: Record<string, unknown>) => sign('google', claims, '10m')
export const readState = (token: string | undefined) => verify('google', token)
