import { randomBytes } from 'node:crypto'
import { Types } from 'mongoose'
import { bad, conflict } from '../../lib/errors.js'
import { convert, forType, type Measures, type Unit } from '../../lib/measurements.js'
import { isPhotoKey, viewLink } from '../../lib/storage.js'
import { isDuplicate, money } from '../../lib/util.js'
import type { CustomerProof } from '../auth/session.js'
import { contactForOrder } from '../contacts/service.js'
import { Products } from '../products/model.js'
import { Shops, type Shop } from '../shops/model.js'
import { publicShopView } from '../shops/service.js'
import { Slots } from '../slots/model.js'
import { freePlaces, takePlaces } from '../slots/service.js'
import { Orders, type Order, type OrderDoc, type OrderItem, type Payment, type Status } from './model.js'
import type { ItemInput, OrderInput } from './schema.js'

/* ---------- Money. The balance is always worked out, never stored. ---------- */
type Priced = { items: { unitPrice: number; quantity: number }[]; agreedTotal?: number | null }
export const totalOf = (o: Priced) => o.agreedTotal ?? money(o.items.reduce((n, i) => n + i.unitPrice * i.quantity, 0))
export const paidOf = (o: { payments: { amount: number }[] }) => money(o.payments.reduce((n, p) => n + p.amount, 0))
export const balanceOf = (o: Order) => (o.status === 'cancelled' ? 0 : money(totalOf(o) - paidOf(o)))
const rs = (n: number) => '₹' + n.toLocaleString('en-IN')

/* ---------- What the apps see ---------- */
const itemView = async (i: OrderItem) => ({
  id: String(i._id),
  productId: String(i.productId),
  name: i.name,
  type: i.type,
  quantity: i.quantity,
  unitPrice: i.unitPrice,
  measureMode: i.measureMode,
  measurements: i.measurements,
  unit: i.unit,
  photos: await Promise.all(i.photoKeys.map(async (key) => ({ key, url: await viewLink(key) }))),
})

const billView = (o: Order) => ({
  code: o.code,
  status: o.status,
  history: o.history,
  dueDate: o.dueDate,
  agreedTotal: o.agreedTotal ?? null,
  payments: o.payments.map((p) => ({ id: String(p._id), amount: p.amount, method: p.method, at: p.at })),
  total: totalOf(o),
  paid: paidOf(o),
  balance: balanceOf(o),
  notes: o.notes.map((n) => ({ id: String(n._id), text: n.text, at: n.at })),
  getBy: o.getBy,
  deliveryAddress: o.deliveryAddress,
  createdAt: o.createdAt,
})

export const orderView = async (o: Order) => ({
  id: String(o._id),
  ...billView(o),
  contactId: o.contactId ? String(o.contactId) : null,
  slotId: o.slotId ? String(o.slotId) : null,
  trackingToken: o.trackingToken,
  source: o.source,
  overbooked: o.overbooked,
  customer: { name: o.customer.name || 'Deleted customer', phone: o.customer.phone, email: o.customer.email },
  items: await Promise.all(o.items.map(itemView)),
  request: o.request,
  updatesBy: o.updatesBy,
  erased: !!o.erasedAt,
})

/** The tracking page: no phone number, email, measurements or photos, because links get forwarded. */
export const trackView = (o: Order, shop: Shop) => ({
  ...billView(o),
  customerName: o.customer.name,
  items: o.items.map((i) => ({ id: String(i._id), name: i.name, type: i.type, quantity: i.quantity, unitPrice: i.unitPrice })),
  shop: publicShopView(shop),
})

/* ---------- Creating and changing orders ---------- */
async function buildItems(shopId: Types.ObjectId, input: ItemInput[], by: 'customer' | 'tailor', old: OrderItem[] = []) {
  const products = await Products.find({ shopId, _id: { $in: input.map((i) => i.productId) }, ...(by === 'customer' && { visible: true }) }).lean()
  return input.map((i) => {
    const was = old.find((x) => String(x._id) === i.id && String(x.productId) === i.productId)
    const product = products.find((p) => String(p._id) === i.productId)
    // An item that stays in the order keeps the name and price it was ordered at.
    const from = was ?? (product && { name: product.name, type: product.type, unitPrice: product.startingPrice })
    if (!from) throw bad('One of the items is no longer offered. Choose another.', 'product_gone')
    if (!i.photoKeys.every((k) => isPhotoKey(k, String(shopId), 'orders'))) throw bad('Upload the photo again.')
    return {
      _id: was?._id ?? new Types.ObjectId(),
      productId: new Types.ObjectId(i.productId),
      name: from.name,
      type: from.type,
      unitPrice: from.unitPrice,
      quantity: i.quantity,
      measureMode: i.measureMode,
      measurements: i.measureMode === 'now' ? forType(i.measurements, from.type) : {},
      unit: i.unit,
      photoKeys: i.photoKeys,
    } satisfies OrderItem
  })
}

/** One person's measurements, gathered from every item in the order. */
export function gather(items: Pick<OrderItem, 'measurements' | 'unit'>[]): { measurements: Measures; unit: Unit } {
  const unit = items.find((i) => Object.keys(i.measurements).length)?.unit ?? 'in'
  return { unit, measurements: Object.assign({}, ...items.map((i) => convert(i.measurements, i.unit, unit))) }
}

const toContact = (input: OrderInput, m: ReturnType<typeof gather>) => ({
  ...input.customer,
  ...m,
  contactId: input.contactId ?? undefined,
  deliveryAddress: input.getBy === 'delivery' ? input.deliveryAddress : '',
  updatesBy: input.updatesBy,
  getBy: input.getBy,
  consent: input.consent,
  broadcastConsent: input.broadcastConsent,
})

const newPayment = (p: { amount: number; method: Payment['method'] }) => ({ _id: new Types.ObjectId(), ...p, at: new Date() })
const piecesIn = (items: { quantity: number }[]) => items.reduce((n, i) => n + i.quantity, 0)

export async function createOrder(shop: Shop, input: OrderInput, by: 'tailor' | 'customer', proof: CustomerProof | null = null) {
  const again = () => (input.requestId ? Orders.findOne({ shopId: shop._id, requestId: input.requestId }) : null)
  const existing = await again()
  if (existing) return existing

  const items = await buildItems(shop._id, input.items, by)
  const pieces = piecesIn(items)
  const total = totalOf({ items, agreedTotal: input.agreedTotal })
  if (input.advance && input.advance.amount > total) throw bad('The advance is more than the total. Check both amounts.')

  const slotId = shop.bookingMode === 'slots' ? input.slotId : null
  if (shop.bookingMode === 'slots' && !slotId) throw bad('Choose a slot.')
  const taken = slotId ? await takePlaces(shop, slotId, pieces, by) : null
  try {
    const contactId = await contactForOrder(shop._id, toContact(input, gather(items)), by === 'tailor' ? 'tailor' : proof)
    const numbered = await Shops.findByIdAndUpdate(shop._id, { $inc: { lastOrderNumber: 1 } }, { returnDocument: 'after' })
    const now = new Date()
    return await Orders.create({
      shopId: shop._id,
      contactId,
      slotId: taken?.slot._id,
      code: `${numbered!.orderPrefix}-${numbered!.lastOrderNumber}`,
      trackingToken: randomBytes(24).toString('base64url'),
      requestId: input.requestId,
      history: [{ status: 'new', at: now }],
      source: by === 'tailor' ? 'shop' : 'link',
      overbooked: taken?.overbooked ?? false,
      dueDate: input.dueDate || taken?.slot.to || '',
      customer: input.customer,
      items,
      pieces,
      agreedTotal: input.agreedTotal ?? undefined,
      payments: input.advance ? [newPayment(input.advance)] : [],
      request: input.request,
      updatesBy: input.updatesBy,
      getBy: input.getBy,
      deliveryAddress: input.getBy === 'delivery' ? input.deliveryAddress : '',
      consentAt: input.consent ? now : undefined,
    })
  } catch (e) {
    await freePlaces(shop._id, taken?.slot._id, pieces)
    const first = isDuplicate(e) && (await again())
    if (first) return first
    throw e
  }
}

const stillThere = (o: OrderDoc) => {
  if (o.erasedAt) throw conflict("This customer's details were deleted, so the order can no longer be changed.", 'erased')
}

export async function updateOrder(shop: Shop, o: OrderDoc, input: OrderInput) {
  stillThere(o)
  const items = await buildItems(shop._id, input.items, 'tailor', o.items)
  const pieces = piecesIn(items)
  const paid = paidOf(o)
  if (totalOf({ items, agreedTotal: input.agreedTotal }) < paid) throw bad(`${rs(paid)} is already paid on this order, so the total cannot be less than that.`)
  const slotId = input.slotId ?? undefined
  if (shop.bookingMode === 'slots' && !slotId && o.slotId) throw bad('Choose a slot.')

  // A cancelled order holds no places.
  const live = o.status !== 'cancelled'
  const oldSlot = o.slotId
  const same = String(oldSlot ?? '') === (slotId ?? '')
  const held = live && same ? o.pieces : 0
  const extra = live ? pieces - held : 0
  const taken = slotId && extra > 0 ? await takePlaces(shop, slotId, extra, 'tailor') : null
  const toFree = same ? { slot: oldSlot, n: live ? Math.max(0, -extra) : 0 } : { slot: oldSlot, n: live ? o.pieces : 0 }
  try {
    const slot = taken?.slot ?? (slotId ? await Slots.findOne({ _id: slotId, shopId: shop._id }) : null)
    if (slotId && !slot && !same) throw bad('Choose a slot.')
    const contactId = o.contactId && String(o.contactId)
    const { name, phone, email } = o.customer
    const was = { name, phone, email, ...gather(o.items), contactId, deliveryAddress: o.deliveryAddress, updatesBy: o.updatesBy, getBy: o.getBy, consent: false, broadcastConsent: false }
    o.contactId = await contactForOrder(shop._id, toContact({ ...input, contactId: input.contactId ?? contactId }, gather(items)), 'tailor', was)
    o.set({
      items,
      pieces,
      customer: input.customer,
      slotId: slot?._id,
      overbooked: taken ? taken.overbooked : same ? o.overbooked && !(slot && slot.booked - toFree.n <= slot.capacity) : false,
      dueDate: input.dueDate || slot?.to || '',
      agreedTotal: input.agreedTotal ?? undefined,
      request: input.request,
      updatesBy: input.updatesBy,
      getBy: input.getBy,
      deliveryAddress: input.getBy === 'delivery' ? input.deliveryAddress : '',
    })
    await o.save()
  } catch (e) {
    if (taken) await freePlaces(shop._id, taken.slot._id, extra)
    throw e
  }
  await freePlaces(shop._id, toFree.slot, toFree.n)
  return o
}

function pay(o: OrderDoc, p: { amount: number; method: Payment['method'] }) {
  const due = balanceOf(o)
  if (o.status === 'cancelled') throw bad('This order was cancelled.')
  if (p.amount > due) throw bad(due > 0 ? `Only ${rs(due)} is due. Check the amount.` : 'This order is already paid.')
  o.payments.push(newPayment(p))
}

export async function addPayment(o: OrderDoc, p: { amount: number; method: Payment['method'] }) {
  pay(o, p)
  return o.save()
}

export async function setStatus(shop: Shop, o: OrderDoc, status: Status, note = '', payment?: { amount: number; method: Payment['method'] } | null) {
  stillThere(o)
  if (o.status === status) return o
  const was = o.status
  let back: Awaited<ReturnType<typeof takePlaces>> | null = null
  if (was === 'cancelled' && o.slotId) {
    if (await Slots.exists({ _id: o.slotId, shopId: shop._id })) {
      back = await takePlaces(shop, o.slotId, o.pieces, 'tailor')
      o.overbooked = back.overbooked
    } else o.slotId = undefined
  }
  try {
    o.status = status
    if (payment) pay(o, payment)
    o.history.push({ status, at: new Date() })
    if (note) o.notes.unshift({ _id: new Types.ObjectId(), text: note, at: new Date() })
    await o.save()
  } catch (e) {
    if (back) await freePlaces(shop._id, o.slotId, o.pieces)
    throw e
  }
  if (status === 'cancelled') await freePlaces(shop._id, o.slotId, o.pieces)
  return o
}

/* ---------- Totals worked out inside the database ---------- */
const TOTAL = {
  $ifNull: ['$agreedTotal', { $sum: { $map: { input: '$items', as: 'i', in: { $multiply: ['$$i.unitPrice', '$$i.quantity'] } } } }],
}
const BALANCE = { $subtract: [TOTAL, { $sum: '$payments.amount' }] }
export const OWING = { status: { $ne: 'cancelled' as const }, $expr: { $gt: [BALANCE, 0.004] } }

export async function summary(shopId: Types.ObjectId) {
  const [counts, owing] = await Promise.all([
    Orders.aggregate<{ _id: Status; n: number }>([{ $match: { shopId } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Orders.aggregate<{ n: number; amount: number }>([{ $match: { shopId, ...OWING } }, { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: BALANCE } } }]),
  ])
  return {
    counts: Object.fromEntries(counts.map((c) => [c._id, c.n])),
    owing: { orders: owing[0]?.n ?? 0, amount: money(owing[0]?.amount ?? 0) },
  }
}
