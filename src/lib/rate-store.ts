import { createHmac } from 'node:crypto'
import { Schema, model } from 'mongoose'
import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit'
import { config } from '../config/index.js'
import { isDuplicate } from './util.js'

interface Count {
  _id: string
  hits: number
  expiresAt: Date
}
const count = new Schema<Count>({ _id: String, hits: { type: Number, required: true }, expiresAt: { type: Date, required: true } }, { versionKey: false })
count.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })
export const RateCounts = model<Count>('RateCount', count)

/** Counts tries in the database, so that the limits hold when several copies of the server run. */
export class RateStore implements Store {
  private windowMs = 60_000
  constructor(public prefix: string) {}

  init(options: Options) {
    this.windowMs = options.windowMs
  }

  /** IP addresses are not stored readably. */
  private id = (key: string) => `${this.prefix}:${createHmac('sha256', config.SESSION_SECRET).update(key).digest('base64url')}`

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const now = new Date()
    const going = { $gt: ['$expiresAt', now] }
    const add = () =>
      RateCounts.findOneAndUpdate(
        { _id: this.id(key) },
        [{ $set: { hits: { $cond: [going, { $add: ['$hits', 1] }, 1] }, expiresAt: { $cond: [going, '$expiresAt', new Date(now.getTime() + this.windowMs)] } } }],
        { upsert: true, returnDocument: 'after', updatePipeline: true },
      ).lean()
    // Two first tries at the same moment can both try to create the count.
    const c = await add().catch((e) => (isDuplicate(e) ? add() : Promise.reject(e)))
    return { totalHits: c!.hits, resetTime: c!.expiresAt }
  }

  async decrement(key: string) {
    await RateCounts.updateOne({ _id: this.id(key), hits: { $gt: 0 } }, { $inc: { hits: -1 } })
  }

  async resetKey(key: string) {
    await RateCounts.deleteOne({ _id: this.id(key) })
  }
}
