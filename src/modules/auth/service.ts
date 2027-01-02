import { createHmac, randomInt } from 'node:crypto'
import type { Types } from 'mongoose'
import { config } from '../../config/index.js'
import { AppError, bad, conflict } from '../../lib/errors.js'
import { isDuplicate } from '../../lib/util.js'
import { adminEmail } from '../../middleware/auth.js'
import { Invites, LoginCodes, Users } from './model.js'
import { hashPassword, passwordMatches } from './password.js'

const MINUTES = 10
const MAX_ATTEMPTS = 5
const MAX_PER_HOUR = 5

interface CodeFor {
  purpose: 'tailor' | 'customer'
  email: string
  shopId?: Types.ObjectId
  phoneKey?: string
}

const hash = (f: CodeFor, code: string) =>
  createHmac('sha256', config.SESSION_SECRET).update([f.purpose, f.email, f.shopId ?? '', f.phoneKey ?? '', code].join('|')).digest('hex')

/** Makes a 6-digit code, or null when this address was sent too many in the last hour. */
export async function createCode(f: CodeFor) {
  const recent = await LoginCodes.countDocuments({ email: f.email, createdAt: { $gt: new Date(Date.now() - 36e5) } })
  if (recent >= MAX_PER_HOUR) return null
  const code = String(randomInt(1_000_000)).padStart(6, '0')
  await LoginCodes.create({ ...f, codeHash: hash(f, code), expiresAt: new Date(Date.now() + MINUTES * 60_000) })
  return code
}

/** True once for the newest code sent. Each try is counted in the same step that reads the code, so guesses cannot race. */
export async function useCode(f: CodeFor, code: string) {
  const latest = await LoginCodes.findOneAndUpdate(
    { purpose: f.purpose, email: f.email, ...(f.shopId && { shopId: f.shopId, phoneKey: f.phoneKey }) },
    { $inc: { attempts: 1 } },
    { sort: { createdAt: -1 }, returnDocument: 'after' },
  )
  if (!latest || latest.expiresAt < new Date() || latest.attempts > MAX_ATTEMPTS || latest.codeHash !== hash(f, code)) return false
  // Used codes stay until the hour is over, so that they still count towards the limit.
  const used = await LoginCodes.updateOne({ _id: latest._id, expiresAt: latest.expiresAt }, { expiresAt: new Date(0) })
  return used.modifiedCount === 1
}

export const wrongCode = () => bad('That code is not right, or it has expired. Check it or ask for a new one.', 'wrong_code')
export const codeEmail = (code: string, who: string) =>
  `Your ${who} code is ${code}\n\nIt works for ${MINUTES} minutes. If you did not ask for it, you can ignore this email.`

const mayJoin = async (email: string) => config.SIGNUP_MODE === 'open' || adminEmail(email) || !!(await Invites.exists({ email }))
const notInvited = () => new AppError(403, 'not_invited', 'This email is not on the invited list yet.')

/** The platform owner's address counts as taken, because its owner must confirm it with a code. */
export async function register(email: string, password: string) {
  const taken = () => conflict('This email already has an account. Log in, or choose Forgot password to set a new one.', 'has_account')
  if (adminEmail(email) || (await Users.exists({ email }))) throw taken()
  if (!(await mayJoin(email))) throw notInvited()
  try {
    const user = await Users.create({ email, passwordHash: await hashPassword(password), unconfirmed: true, lastLoginAt: new Date() })
    await Invites.updateOne({ email }, { usedAt: new Date() })
    return user
  } catch (e) {
    throw isDuplicate(e) ? taken() : e
  }
}

export async function passwordLogin(email: string, password: string) {
  const user = await Users.findOne({ email })
  if (!(await passwordMatches(password, user?.passwordHash))) throw new AppError(401, 'wrong_password', 'The email or password is not right.')
  user!.lastLoginAt = new Date()
  return user!.save()
}

export const mayReset = async (email: string) => adminEmail(email) || !!(await Users.exists({ email }))

/** Call only after the code sent to this address was right. Ends every other login. */
export async function setPassword(email: string, password: string) {
  const user = await signIn({ email })
  user.passwordHash = await hashPassword(password)
  user.sessionsFrom = new Date()
  return user.save()
}

interface GoogleProfile {
  googleId: string
  email: string
  name: string
  /** Google runs this mailbox, so its word on who owns the address is final. */
  ownedByGoogle: boolean
}

/** Finds or creates the account for an address whose owner has just been confirmed. */
export async function signIn(who: { email: string } | GoogleProfile) {
  const google = 'googleId' in who ? who : null
  let user = google && (await Users.findOne({ googleId: google.googleId }))
  if (!user) {
    user = await Users.findOne({ email: who.email })
    if (google && !google.ownedByGoogle) throw new AppError(403, 'use_password', 'Please log in with your password.')
    if (!user) {
      if (!(await mayJoin(who.email))) throw notInvited()
      try {
        user = await Users.create({ email: who.email })
      } catch (e) {
        if (!isDuplicate(e)) throw e
        user = (await Users.findOne({ email: who.email }))!
      }
      await Invites.updateOne({ email: who.email }, { usedAt: new Date() })
    }
  }
  if (google) {
    user.googleId = google.googleId
    user.name ||= google.name
  }
  if (user.unconfirmed) {
    // Whoever registered this address may not be its owner, so their password and logins end here.
    user.unconfirmed = false
    user.passwordHash = undefined
    user.sessionsFrom = new Date()
  }
  user.lastLoginAt = new Date()
  await user.save()
  return user
}
