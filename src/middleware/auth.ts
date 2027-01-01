import type { NextFunction, Request, Response } from 'express'
import type { HydratedDocument } from 'mongoose'
import { config } from '../config/index.js'
import { AppError } from '../lib/errors.js'
import { Users, type User } from '../modules/auth/model.js'
import { sessionUserId } from '../modules/auth/session.js'
import { Shops, type ShopDoc } from '../modules/shops/model.js'

declare module 'express-serve-static-core' {
  interface Locals {
    user: HydratedDocument<User>
    shop: ShopDoc
  }
}

export const isAdmin = (email: string) => config.PLATFORM_ADMIN_EMAILS.includes(email)

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const id = await sessionUserId(req)
  const user = id && (await Users.findById(id))
  if (!user) throw new AppError(401, 'signed_out', 'Please sign in.')
  res.locals.user = user
  next()
}

export async function requireAdmin(_req: Request, res: Response, next: NextFunction) {
  if (!isAdmin(res.locals.user.email)) throw new AppError(403, 'forbidden', 'Only the platform owner can do this.')
  next()
}

/** Everything after this works only on the signed-in tailor's own shop. */
export async function requireShop(_req: Request, res: Response, next: NextFunction) {
  const shop = await Shops.findOne({ ownerId: res.locals.user._id })
  if (!shop) throw new AppError(403, 'no_shop', 'Create your shop first.')
  res.locals.shop = shop
  next()
}
