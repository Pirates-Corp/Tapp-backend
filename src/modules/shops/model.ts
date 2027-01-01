import { Schema, model, type Types, type HydratedDocument } from 'mongoose'
import { id, opts, text, type Stamps } from '../../lib/schema.js'

export interface Shop extends Stamps {
  ownerId: Types.ObjectId
  name: string
  slug: string
  phone: string
  email: string
  address: string
  hours: string
  bookingMode: 'slots' | 'open'
  allowOverbooking: boolean
  orderPrefix: string
  lastOrderNumber: number
}
const shop = new Schema<Shop>(
  {
    // One shop per tailor for now. Drop this unique index to allow several.
    ownerId: { type: id, ref: 'User', required: true, unique: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true },
    phone: text,
    email: text,
    address: text,
    hours: text,
    bookingMode: { type: String, enum: ['slots', 'open'], default: 'slots' },
    allowOverbooking: { type: Boolean, default: false },
    orderPrefix: { type: String, required: true },
    lastOrderNumber: { type: Number, default: 1000 },
  },
  opts,
)
export const Shops = model<Shop>('Shop', shop)
export type ShopDoc = HydratedDocument<Shop>
