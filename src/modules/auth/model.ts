import { Schema, model, type Types } from 'mongoose'
import { id, opts, text, type Stamps } from '../../lib/schema.js'

export interface User extends Stamps {
  email: string
  name: string
  googleId?: string
  passwordHash?: string
  /** Registered with a password, and nobody has shown yet that they read this mailbox. */
  unconfirmed?: boolean
  /** Logins from before this moment no longer count. */
  sessionsFrom?: Date
  lastLoginAt?: Date
}
const user = new Schema<User>(
  { email: { type: String, required: true, unique: true, lowercase: true, trim: true }, name: text, googleId: String, passwordHash: String, unconfirmed: Boolean, sessionsFrom: Date, lastLoginAt: Date },
  opts,
)
user.index({ googleId: 1 }, { unique: true, partialFilterExpression: { googleId: { $type: 'string' } } })
export const Users = model<User>('User', user)

export interface Invite extends Stamps {
  email: string
  usedAt?: Date
}
export const Invites = model<Invite>(
  'Invite',
  new Schema<Invite>({ email: { type: String, required: true, unique: true, lowercase: true, trim: true }, usedAt: Date }, opts),
)

export interface LoginCode extends Stamps {
  purpose: 'tailor' | 'customer'
  email: string
  shopId?: Types.ObjectId
  phoneKey?: string
  codeHash: string
  attempts: number
  expiresAt: Date
}
const loginCode = new Schema<LoginCode>(
  {
    purpose: { type: String, enum: ['tailor', 'customer'], required: true },
    email: { type: String, required: true, lowercase: true },
    shopId: id,
    phoneKey: String,
    codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  opts,
)
// Kept for an hour after sending, so that the number of codes sent can be limited.
loginCode.index({ createdAt: 1 }, { expireAfterSeconds: 3600 })
loginCode.index({ email: 1, createdAt: 1 })
export const LoginCodes = model<LoginCode>('LoginCode', loginCode)
