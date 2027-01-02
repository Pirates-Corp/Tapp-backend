import { Router } from 'express'
import type { Types } from 'mongoose'
import { sendEmail } from '../../lib/email.js'
import { bad, notFound } from '../../lib/errors.js'
import { escapeRegex } from '../../lib/util.js'
import { objectId, parse } from '../../lib/validate.js'
import { requireConfirmed } from '../../middleware/auth.js'
import { emailLimit } from '../../middleware/security.js'
import { Contacts } from '../contacts/model.js'
import { emailInput } from '../contacts/schema.js'
import { contactView, mergeMeasurements } from '../contacts/service.js'
import { Orders } from './model.js'
import { createOrderInput, listInput, noteInput, paymentInput, statusInput, updateOrderInput } from './schema.js'
import { OWING, addPayment, createOrder, gather, orderView, setStatus, summary, updateOrder } from './service.js'

export const orderRoutes = Router()
const PAGE = 50

const load = async (id: unknown, shopId: Types.ObjectId) => {
  const o = await Orders.findOne({ _id: parse(objectId, id), shopId })
  if (!o) throw notFound('Order')
  return o
}

orderRoutes.get('/', async (req, res) => {
  const { view, status, contactId, q, page } = parse(listInput, req.query)
  const shopId = res.locals.shop._id
  const re = new RegExp(escapeRegex(q), 'i')
  const match = {
    shopId,
    ...(contactId && { contactId }),
    ...(status === 'owing' ? OWING : status && { status }),
    ...(q && { $or: [{ code: re }, { 'customer.name': re }, { 'customer.phone': re }, { 'items.name': re }] }),
  }
  if (view === 'board') {
    // Everything still in the shop, and what was handed over in the last 30 days.
    const recent = { $or: [{ status: { $nin: ['handed', 'cancelled'] as const } }, { status: 'handed' as const, updatedAt: { $gt: new Date(Date.now() - 30 * 864e5) } }] }
    const all = await Orders.find({ ...match, $and: [recent] }).sort({ dueDate: 1, _id: 1 }).limit(500).lean()
    return void res.json({ orders: await Promise.all(all.map(orderView)), more: false })
  }
  const found = await Orders.find(match).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * PAGE).limit(PAGE + 1).lean()
  res.json({ orders: await Promise.all(found.slice(0, PAGE).map(orderView)), more: found.length > PAGE })
})

orderRoutes.get('/summary', async (_req, res) => void res.json(await summary(res.locals.shop._id)))

orderRoutes.post('/', async (req, res) => {
  const o = await createOrder(res.locals.shop, parse(createOrderInput, req.body), 'tailor')
  res.status(201).json(await orderView(o))
})

orderRoutes.get('/:id', async (req, res) => void res.json(await orderView(await load(req.params.id, res.locals.shop._id))))

orderRoutes.put('/:id', async (req, res) => {
  const { shop } = res.locals
  const o = await updateOrder(shop, await load(req.params.id, shop._id), parse(updateOrderInput, req.body))
  res.json(await orderView(o))
})

orderRoutes.post('/:id/status', async (req, res) => {
  const { shop } = res.locals
  const { status, note, payment } = parse(statusInput, req.body)
  res.json(await orderView(await setStatus(shop, await load(req.params.id, shop._id), status, note, payment)))
})

orderRoutes.post('/:id/payments', async (req, res) => {
  const o = await addPayment(await load(req.params.id, res.locals.shop._id), parse(paymentInput, req.body))
  res.status(201).json(await orderView(o))
})

orderRoutes.delete('/:id/payments/:paymentId', async (req, res) => {
  const o = await load(req.params.id, res.locals.shop._id)
  o.payments = o.payments.filter((p) => String(p._id) !== req.params.paymentId)
  res.json(await orderView(await o.save()))
})

orderRoutes.post('/:id/notes', async (req, res) => {
  const o = await load(req.params.id, res.locals.shop._id)
  if (o.erasedAt) throw notFound('Order')
  o.set('notes', [{ text: parse(noteInput, req.body).text, at: new Date() }, ...o.notes])
  res.status(201).json(await orderView(await o.save()))
})

orderRoutes.delete('/:id/notes/:noteId', async (req, res) => {
  const o = await load(req.params.id, res.locals.shop._id)
  o.notes = o.notes.filter((n) => String(n._id) !== req.params.noteId)
  res.json(await orderView(await o.save()))
})

/* An online booking does not change a saved customer by itself. The tailor decides here. */
orderRoutes.post('/:id/save-measurements', async (req, res) => {
  const o = await load(req.params.id, res.locals.shop._id)
  const c = o.contactId && (await Contacts.findOne({ _id: o.contactId, shopId: o.shopId }))
  if (!c) throw notFound('Customer')
  const m = gather(o.items)
  if (!Object.keys(m.measurements).length) throw bad('This order has no measurements.')
  mergeMeasurements(c, m.measurements, m.unit)
  await c.save()
  res.json(contactView(c))
})

orderRoutes.post('/:id/email', requireConfirmed, emailLimit, async (req, res) => {
  const { shop } = res.locals
  const o = await load(req.params.id, shop._id)
  if (!o.customer.email) throw bad('This customer has no email address.')
  await sendEmail({ to: o.customer.email, ...parse(emailInput, req.body), fromName: shop.name, replyTo: shop.email })
  res.json({ ok: true })
})
