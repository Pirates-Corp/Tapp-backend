import mongoose from 'mongoose'
import { config } from '../config/index.js'
import { Invites, LoginCodes, Users } from '../modules/auth/model.js'
import { Contacts } from '../modules/contacts/model.js'
import { Orders } from '../modules/orders/model.js'
import { Products } from '../modules/products/model.js'
import { RateCounts } from './rate-store.js'
import { Shops } from '../modules/shops/model.js'
import { Slots } from '../modules/slots/model.js'

const MODELS = [Users, Invites, LoginCodes, Shops, Products, Slots, Contacts, Orders, RateCounts]

export async function connect(uri = config.MONGODB_URI) {
  mongoose.set('strictQuery', true)
  await mongoose.connect(uri, { autoIndex: false, serverSelectionTimeoutMS: 10000, maxPoolSize: 10 })
  // The unique indexes are part of the rules, so the server does not start without them.
  await Promise.all(MODELS.map((m) => m.createIndexes()))
}

export const disconnect = () => mongoose.disconnect()
