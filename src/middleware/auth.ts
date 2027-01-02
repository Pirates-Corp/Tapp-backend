import type { NextFunction, Request, Response } from 'express'
import type { HydratedDocument } from 'mongoose'
import { config } from '../config/index.js'
import { AppError } from '../lib/errors.js'
import type { User } from '../modules/auth/model.js'
import { sessionUser } from '../modules/auth/session.js'
import { Shops, type ShopDoc } from '../modules/shops/model.js'

declare module 'express-serve-static-core' {
  interface Locals {
    user: HydratedDocument<User>
    shop: ShopDoc
  }
}

export const adminEmail = (email: string) => config.PLATFORM_ADMIN_EMAILS.includes(email)
/** An address that nobody has confirmed gives no rights. */
export const isAdmin = (user: User) => adminEmail(user.email) && !user.unconfirmed

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const user = await sessionUser(req)
  if (!user) throw new AppError(401, 'signed_out', 'Please sign in.')
  res.locals.user = user
  next()
}

export async function requireAdmin(_req: Request, res: Response, next: NextFunction) {
  if (!isAdmin(res.locals.user)) throw new AppError(403, 'forbidden', 'Only the platform owner can do this.')
  next()
}

/** Stops people who registered with someone else's address from sending email to others. */
export function requireConfirmed(_req: Request, res: Response, next: NextFunction) {
  if (res.locals.user.unconfirmed) throw new AppError(403, 'unconfirmed', 'To send email from here, confirm your own address first: sign out, then choose Forgot password.')
  next()
}

/** Everything after this works only on the signed-in tailor's own shop. */
export async function requireShop(_req: Request, res: Response, next: NextFunction) {
  const shop = await Shops.findOne({ ownerId: res.locals.user._id })
  if (!shop) throw new AppError(403, 'no_shop', 'Create your shop first.')
  res.locals.shop = shop
  next()
}
