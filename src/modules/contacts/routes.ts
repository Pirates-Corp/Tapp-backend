import { Router } from 'express'
import { sendEmail } from '../../lib/email.js'
import { bad, conflict, notFound } from '../../lib/errors.js'
import { escapeRegex, phoneKey, sameName } from '../../lib/util.js'
import { objectId, parse } from '../../lib/validate.js'
import { requireConfirmed } from '../../middleware/auth.js'
import { emailLimit } from '../../middleware/security.js'
import { Orders } from '../orders/model.js'
import { Contacts, type ContactDoc } from './model.js'
import { contactInput, emailInput } from './schema.js'
import { contactView, eraseContact } from './service.js'

export const contactRoutes = Router()

contactRoutes.get('/', async (req, res) => {
  const shopId = res.locals.shop._id
  const q = String(req.query.q ?? '').trim().slice(0, 80)
  const re = new RegExp(escapeRegex(q), 'i')
  const all = await Contacts.find({ shopId, ...(q && { $or: [{ name: re }, { phone: re }, { email: re }, { phoneKey: re }] }) })
    .collation({ locale: 'en', strength: 2 })
    .sort({ name: 1 })
    .limit(2000)
    .lean()
  const counts = await Orders.aggregate<{ _id: unknown; n: number; active: number }>([
    { $match: { shopId } },
    { $group: { _id: '$contactId', n: { $sum: 1 }, active: { $sum: { $cond: [{ $in: ['$status', ['handed', 'cancelled']] }, 0, 1] } } } },
  ])
  const by = new Map(counts.map((c) => [String(c._id), c]))
  res.json(all.map((c) => ({ ...contactView(c), orders: by.get(String(c._id))?.n ?? 0, activeOrders: by.get(String(c._id))?.active ?? 0 })))
})

async function save(c: ContactDoc, body: unknown) {
  const { broadcastConsent, ...input } = parse(contactInput, body)
  const key = phoneKey(input.phone)
  const same = (await Contacts.find({ shopId: c.shopId, phoneKey: key, _id: { $ne: c._id } })).find((x) => sameName(x.name, input.name))
  if (same) throw conflict(`${same.name} is already saved under this phone number.`, 'same_person')
  const flat = (m: object, unit: string) => JSON.stringify([unit, Object.entries(m).sort()])
  const measured = flat(c.measurements, c.unit) !== flat(input.measurements, input.unit)
  c.set({ ...input, phoneKey: key })
  c.markModified('measurements')
  if (measured) c.measuredAt = Object.keys(input.measurements).length ? new Date() : undefined
  c.broadcastConsentAt = broadcastConsent ? (c.broadcastConsentAt ?? new Date()) : undefined
  await c.save()
  return contactView(c)
}

const load = async (id: unknown, shopId: ContactDoc['shopId']) => {
  const c = await Contacts.findOne({ _id: parse(objectId, id), shopId })
  if (!c) throw notFound('Customer')
  return c
}

contactRoutes.post('/', async (req, res) => {
  res.status(201).json(await save(new Contacts({ shopId: res.locals.shop._id, measurements: {} }), req.body))
})
contactRoutes.get('/:id', async (req, res) => void res.json(contactView(await load(req.params.id, res.locals.shop._id))))
contactRoutes.put('/:id', async (req, res) => void res.json(await save(await load(req.params.id, res.locals.shop._id), req.body)))
contactRoutes.delete('/:id', async (req, res) => {
  const c = await load(req.params.id, res.locals.shop._id)
  await eraseContact(c.shopId, c._id)
  res.json({ ok: true })
})

contactRoutes.post('/:id/email', requireConfirmed, emailLimit, async (req, res) => {
  const { shop } = res.locals
  const c = await load(req.params.id, shop._id)
  if (!c.email) throw bad('This customer has no email address.')
  await sendEmail({ to: c.email, ...parse(emailInput, req.body), fromName: shop.name, replyTo: shop.email })
  res.json({ ok: true })
})
