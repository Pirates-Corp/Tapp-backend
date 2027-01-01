import type { Types } from 'mongoose'
import { conflict, notFound } from '../../lib/errors.js'
import { isDuplicate, today } from '../../lib/util.js'
import type { Shop } from '../shops/model.js'
import { Slots, type Slot } from './model.js'

export const slotView = (s: Slot) => ({ id: String(s._id), from: s.from, to: s.to, capacity: s.capacity, booked: s.booked, open: s.open })

export const overlapping = (shopId: Types.ObjectId, s: { from: string; to: string }, except?: Types.ObjectId) =>
  Slots.exists({ shopId, from: { $lte: s.to }, to: { $gte: s.from }, ...(except && { _id: { $ne: except } }) })

/** Adds the slots that do not overlap another one. Returns how many were added. */
export async function createSlots(shopId: Types.ObjectId, slots: { from: string; to: string }[], capacity: number) {
  let created = 0
  for (const s of slots) {
    if (await overlapping(shopId, s)) continue
    try {
      await Slots.create({ ...s, shopId, capacity })
      created++
    } catch (e) {
      if (!isDuplicate(e)) throw e
    }
  }
  return created
}

/**
 * Takes places in a slot. The limit is checked in the same database step that takes them, so two customers
 * cannot both get the last place. Returns whether the slot is now over its limit.
 */
export async function takePlaces(shop: Shop, slotId: Types.ObjectId | string, pieces: number, by: 'customer' | 'tailor') {
  const anyNumber = shop.allowOverbooking || shop.bookingMode === 'open'
  const slot = await Slots.findOneAndUpdate(
    {
      _id: slotId,
      shopId: shop._id,
      ...(by === 'customer' && { open: true, to: { $gte: today() } }),
      ...(!anyNumber && { $expr: { $lte: [{ $add: ['$booked', pieces] }, '$capacity'] } }),
    },
    { $inc: { booked: pieces } },
    { returnDocument: 'after' },
  )
  if (slot) return { slot, overbooked: slot.booked > slot.capacity }

  const now = await Slots.findOne({ _id: slotId, shopId: shop._id })
  if (!now) throw notFound('Slot')
  if (by === 'customer' && (!now.open || now.to < today())) throw conflict('That slot is closed. Choose another slot.', 'slot_closed')
  throw conflict(
    by === 'tailor'
      ? 'That slot does not have enough room. Choose another slot, or turn on Allow overbooking.'
      : 'That slot does not have enough room. Choose another slot or fewer pieces.',
    'slot_full',
  )
}

export async function freePlaces(shopId: Types.ObjectId, slotId: Types.ObjectId | string | undefined, pieces: number) {
  if (slotId && pieces > 0) await Slots.updateOne({ _id: slotId, shopId }, { $inc: { booked: -pieces } })
}
