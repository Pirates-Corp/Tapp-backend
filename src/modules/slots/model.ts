import { Schema, model, type Types } from 'mongoose'
import { day, id, opts, type Stamps } from '../../lib/schema.js'
import { tenant } from '../../lib/tenant.js'

export interface Slot extends Stamps {
  shopId: Types.ObjectId
  from: string
  to: string
  capacity: number
  booked: number
  open: boolean
}
const slot = new Schema<Slot>(
  {
    shopId: { type: id, required: true },
    from: { ...day, required: true },
    to: { ...day, required: true },
    capacity: { type: Number, required: true, min: 1 },
    booked: { type: Number, default: 0 },
    open: { type: Boolean, default: true },
  },
  opts,
)
slot.index({ shopId: 1, from: 1 }, { unique: true })
slot.plugin(tenant)
export const Slots = model<Slot>('Slot', slot)
