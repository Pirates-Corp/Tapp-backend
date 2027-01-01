import type { Types } from 'mongoose'
import { conflict } from '../../lib/errors.js'
import { convert, type Measures, type Unit } from '../../lib/measurements.js'
import { deletePhotos } from '../../lib/storage.js'
import { phoneKey, sameName } from '../../lib/util.js'
import { Orders } from '../orders/model.js'
import type { CustomerProof } from '../auth/session.js'
import { Contacts, type Contact, type ContactDoc } from './model.js'

/* A contact is one person. Several people can share a phone number. */

const personFields = (c: Contact) => ({
  id: String(c._id),
  name: c.name,
  phone: c.phone,
  email: c.email,
  address: c.address,
  measurements: c.measurements,
  unit: c.unit,
  measuredAt: c.measuredAt ?? null,
  updatesBy: c.updatesBy,
  getBy: c.getBy,
})
/** What a returning customer sees about themselves. The tailor's notes stay private. */
export const personView = personFields
export const contactView = (c: Contact) => ({ ...personFields(c), notes: c.notes, broadcastConsent: !!c.broadcastConsentAt, createdAt: c.createdAt })

export function mergeMeasurements(c: ContactDoc, m: Measures, unit: Unit) {
  const now = convert(c.measurements, c.unit, unit)
  if (!Object.entries(m).some(([k, v]) => now[k] !== v)) return
  c.measurements = { ...now, ...m }
  c.markModified('measurements')
  c.unit = unit
  c.measuredAt = new Date()
}

export interface FromOrder {
  contactId?: string
  name: string
  phone: string
  email: string
  deliveryAddress: string
  updatesBy: Contact['updatesBy']
  getBy: Contact['getBy']
  measurements: Measures
  unit: Unit
  consent: boolean
  broadcastConsent: boolean
}

/** The people a confirmed customer may see and change: same phone number, and the email address that got the code. */
export const provenPeople = (shopId: Types.ObjectId, p: CustomerProof) => ({ shopId, phoneKey: p.phoneKey, email: p.email })

/**
 * Finds the contact an order belongs to, or creates it.
 * - The tailor, and a customer who confirmed a code, also update the saved details.
 * - Anyone else may have typed somebody else's name and phone number, so an existing contact is left as it is.
 * `was` is the order before an edit. Only what the edit changed is saved, so that correcting an old order
 * does not bring back an old address or old measurements.
 */
export async function contactForOrder(shopId: Types.ObjectId, o: FromOrder, by: 'tailor' | CustomerProof | null, was?: FromOrder) {
  const key = phoneKey(o.phone)
  const proof = by && by !== 'tailor' && by.phoneKey === key ? by : null
  const trusted = by === 'tailor' || !!proof
  const scope = proof ? provenPeople(shopId, proof) : { shopId }

  let c: ContactDoc | null = null
  if (trusted && o.contactId) {
    c = await Contacts.findOne({ ...scope, _id: o.contactId })
    // A new name together with a new number means a different person.
    if (c && c.phoneKey !== key && !sameName(c.name, o.name)) c = null
  }
  c ??= (await Contacts.find({ ...scope, phoneKey: key })).find((x) => sameName(x.name, o.name)) ?? null
  if (c && !trusted) return c._id

  // Another person than before gets everything.
  const old = c && was?.contactId === String(c._id) ? was : undefined
  c ??= new Contacts({ shopId, measurements: {}, email: proof?.email ?? o.email })
  const changed = (k: 'name' | 'phone' | 'email' | 'deliveryAddress' | 'updatesBy' | 'getBy') => !old || old[k] !== o[k]
  if (changed('name')) c.name = o.name
  if (changed('phone')) c.set({ phone: o.phone, phoneKey: key })
  if (changed('updatesBy')) c.updatesBy = o.updatesBy
  if (changed('getBy')) c.getBy = o.getBy
  if (by === 'tailor' && o.email && changed('email')) c.email = o.email
  if (o.deliveryAddress && changed('deliveryAddress')) c.address = o.deliveryAddress
  const before = old ? convert(old.measurements, old.unit, o.unit) : {}
  const taken = Object.fromEntries(Object.entries(o.measurements).filter(([k, v]) => before[k] !== v))
  if (Object.keys(taken).length) mergeMeasurements(c, taken, o.unit)
  if (o.consent) c.consentAt ??= new Date()
  if (o.broadcastConsent) c.broadcastConsentAt ??= new Date()
  await c.save()
  return c._id
}

/** Deletes a customer and their details in past orders. Order numbers, products, prices, payments and dates stay. */
export async function eraseContact(shopId: Types.ObjectId, contactId: Types.ObjectId) {
  const mine = { shopId, contactId }
  if (await Orders.exists({ ...mine, status: { $nin: ['handed', 'cancelled'] } }))
    throw conflict('This customer has an unfinished order. Hand it over or cancel it first.', 'active_order')
  const orders = await Orders.find(mine, { 'items.photoKeys': 1 }).lean()
  await deletePhotos(orders.flatMap((o) => o.items.flatMap((i) => i.photoKeys)))
  await Orders.updateMany(mine, {
    $set: {
      customer: { name: '', phone: '', email: '' },
      'items.$[].measurements': {},
      'items.$[].photoKeys': [],
      request: '',
      notes: [],
      deliveryAddress: '',
      erasedAt: new Date(),
    },
    $unset: { contactId: 1 },
  })
  await Contacts.deleteOne({ _id: contactId, shopId })
}
