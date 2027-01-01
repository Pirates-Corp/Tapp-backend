import { waitUntil } from '@vercel/functions'
import { Router } from 'express'
import { config } from '../../config/index.js'
import { sendEmail } from '../../lib/email.js'
import { AppError, conflict, notFound } from '../../lib/errors.js'
import { newPhotoKey, uploadLink } from '../../lib/storage.js'
import { phoneKey, today } from '../../lib/util.js'
import { parse } from '../../lib/validate.js'
import { limit } from '../../middleware/security.js'
import { codeEmail, createCode, useCode, wrongCode } from '../auth/service.js'
import { customerProof, customerToken, type CustomerProof } from '../auth/session.js'
import { Contacts } from '../contacts/model.js'
import { personView, provenPeople } from '../contacts/service.js'
import { Orders } from '../orders/model.js'
import { bookingInput, deliveryInput } from '../orders/schema.js'
import { createOrder, trackView } from '../orders/service.js'
import { Products } from '../products/model.js'
import { productView } from '../products/service.js'
import { Shops, type ShopDoc } from '../shops/model.js'
import { publicShopView } from '../shops/service.js'
import { Slots } from '../slots/model.js'
import { slotView } from '../slots/service.js'
import { photoInput } from '../uploads/schema.js'
import { returningCodeInput, returningVerifyInput } from './schema.js'

/* Everything here is open to anyone with the link. */
export const publicRoutes = Router()

const shopBySlug = async (slug: unknown) => {
  const shop = await Shops.findOne({ slug: String(slug) })
  if (!shop) throw notFound('Shop')
  return shop
}

publicRoutes.get('/shops/:slug', async (req, res) => {
  const shop = await shopBySlug(req.params.slug)
  const [products, slots] = await Promise.all([
    Products.find({ shopId: shop._id, visible: true }).sort({ sortOrder: 1 }).lean(),
    shop.bookingMode === 'slots' ? Slots.find({ shopId: shop._id, open: true, to: { $gte: today() } }).sort({ from: 1 }).limit(60).lean() : [],
  ])
  res.json({ shop: publicShopView(shop), products: await Promise.all(products.map(productView)), slots: slots.map(slotView) })
})

publicRoutes.post('/shops/:slug/uploads', limit('uploads', 30, 15), async (req, res) => {
  const shop = await shopBySlug(req.params.slug)
  const { contentType, size } = parse(photoInput, req.body)
  res.status(201).json(await uploadLink(newPhotoKey(String(shop._id), 'orders', contentType), contentType, size))
})

publicRoutes.post('/shops/:slug/orders', limit('orders', 20, 15), async (req, res) => {
  const shop = await shopBySlug(req.params.slug)
  const input = parse(bookingInput, req.body)
  const o = await createOrder(shop, input, 'customer', await customerProof(req, String(shop._id)))
  res.status(201).json({ code: o.code, trackingToken: o.trackingToken, dueDate: o.dueDate })
})

/* ---------- Returning customers ---------- */
const savedEmails = (shop: ShopDoc, key: string) => Contacts.distinct('email', { shopId: shop._id, phoneKey: key, email: { $ne: '' } })

/* The answer is the same whether or not the number is saved, so nobody can look up who is a customer. */
publicRoutes.post('/shops/:slug/returning/code', limit('customer-code', 10, 15), async (req, res) => {
  const shop = await shopBySlug(req.params.slug)
  const key = phoneKey(parse(returningCodeInput, req.body).phone)
  const send = async () => {
    for (const email of (await savedEmails(shop, key)).slice(0, 5)) {
      const code = await createCode({ purpose: 'customer', email, shopId: shop._id, phoneKey: key })
      if (code) await sendEmail({ to: email, subject: `${code} is your code for ${shop.name}`, text: codeEmail(code, shop.name), fromName: shop.name })
    }
  }
  const sending = send().catch((e) => console.error('Customer code not sent', e))
  // Vercel would otherwise stop the work once the answer is sent.
  waitUntil(sending)
  if (config.NODE_ENV === 'test') await sending
  res.json({ ok: true })
})

const people = async (shop: ShopDoc, p: CustomerProof) => (await Contacts.find(provenPeople(shop._id, p)).sort({ createdAt: 1 }).lean()).map(personView)

publicRoutes.post('/shops/:slug/returning/verify', limit('customer-verify', 20, 15), async (req, res) => {
  const shop = await shopBySlug(req.params.slug)
  const input = parse(returningVerifyInput, req.body)
  const key = phoneKey(input.phone)
  for (const email of (await savedEmails(shop, key)).slice(0, 5)) {
    if (!(await useCode({ purpose: 'customer', email, shopId: shop._id, phoneKey: key }, input.code))) continue
    const proof = { shopId: String(shop._id), phoneKey: key, email }
    return void res.json({ token: await customerToken(proof), people: await people(shop, proof) })
  }
  throw wrongCode()
})

publicRoutes.get('/shops/:slug/returning', async (req, res) => {
  const shop = await shopBySlug(req.params.slug)
  const proof = await customerProof(req, String(shop._id))
  if (!proof) throw new AppError(401, 'signed_out', 'Please confirm your phone number again.')
  res.json({ people: await people(shop, proof) })
})

/* ---------- Tracking ---------- */
const byToken = async (token: unknown) => {
  const o = await Orders.findOne({ trackingToken: String(token), erasedAt: { $exists: false } }, null, { anyShop: true })
  const shop = o && (await Shops.findById(o.shopId))
  if (!o || !shop) throw notFound('Order')
  return { o, shop }
}

publicRoutes.get('/track/:token', async (req, res) => {
  const { o, shop } = await byToken(req.params.token)
  res.json(trackView(o, shop))
})

publicRoutes.put('/track/:token/delivery', limit('delivery', 20, 15), async (req, res) => {
  const { o, shop } = await byToken(req.params.token)
  if (o.status === 'handed' || o.status === 'cancelled') throw conflict('This order is finished, so this can no longer be changed.')
  const { getBy, deliveryAddress } = parse(deliveryInput, req.body)
  o.set({ getBy, deliveryAddress: getBy === 'delivery' ? deliveryAddress : '' })
  await o.save()
  res.json(trackView(o, shop))
})
