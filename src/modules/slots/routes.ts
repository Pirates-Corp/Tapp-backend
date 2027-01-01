import { Router } from 'express'
import { conflict, notFound } from '../../lib/errors.js'
import { today } from '../../lib/util.js'
import { objectId, parse } from '../../lib/validate.js'
import { Orders } from '../orders/model.js'
import { Slots } from './model.js'
import { createSlotsInput, updateSlotInput } from './schema.js'
import { createSlots, overlapping, slotView } from './service.js'

export const slotRoutes = Router()

slotRoutes.get('/', async (_req, res) => {
  const all = await Slots.find({ shopId: res.locals.shop._id, to: { $gte: today() } }).sort({ from: 1 }).lean()
  res.json(all.map(slotView))
})

slotRoutes.post('/', async (req, res) => {
  const { slots, capacity } = parse(createSlotsInput, req.body)
  res.status(201).json({ created: await createSlots(res.locals.shop._id, slots, capacity) })
})

slotRoutes.put('/:id', async (req, res) => {
  const shopId = res.locals.shop._id
  const input = parse(updateSlotInput, req.body)
  const slot = await Slots.findOne({ _id: parse(objectId, req.params.id), shopId })
  if (!slot) throw notFound('Slot')
  if (await overlapping(shopId, input, slot._id)) throw conflict('These dates overlap another slot.', 'overlap')
  const before = slot.to
  // Only these fields are written, so a booking made at the same moment keeps its places.
  const after = await Slots.findOneAndUpdate({ _id: slot._id, shopId }, { $set: input }, { returnDocument: 'after' })
  if (!after) throw notFound('Slot')
  if (before !== after.to) await Orders.updateMany({ shopId, slotId: slot._id, dueDate: before }, { dueDate: after.to })
  res.json(slotView(after))
})

slotRoutes.delete('/:id', async (req, res) => {
  const _id = parse(objectId, req.params.id)
  const shopId = res.locals.shop._id
  const gone = await Slots.findOneAndDelete({ _id, shopId, booked: { $lte: 0 } })
  if (!gone) {
    const slot = await Slots.findOne({ _id, shopId })
    if (!slot) throw notFound('Slot')
    throw conflict(`This slot has ${slot.booked} booked. Move or cancel those orders first.`, 'slot_used')
  }
  res.json({ ok: true })
})
