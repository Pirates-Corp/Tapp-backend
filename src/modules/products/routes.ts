import { Router } from 'express'
import type { Types } from 'mongoose'
import { bad, notFound } from '../../lib/errors.js'
import { deletePhotos, isPhotoKey } from '../../lib/storage.js'
import { objectId, parse } from '../../lib/validate.js'
import { Products } from './model.js'
import { productInput } from './schema.js'
import { productView } from './service.js'

export const productRoutes = Router()

function read(body: unknown, shopId: Types.ObjectId) {
  const input = parse(productInput, body)
  if (input.photoKey && !isPhotoKey(input.photoKey, String(shopId), 'products')) throw bad('Upload the photo again.')
  return input
}

productRoutes.get('/', async (_req, res) => {
  const all = await Products.find({ shopId: res.locals.shop._id }).sort({ sortOrder: 1 }).lean()
  res.json(await Promise.all(all.map(productView)))
})

productRoutes.post('/', async (req, res) => {
  const shopId = res.locals.shop._id
  res.status(201).json(await productView(await Products.create({ ...read(req.body, shopId), shopId })))
})

productRoutes.put('/:id', async (req, res) => {
  const shopId = res.locals.shop._id
  const input = read(req.body, shopId)
  const before = await Products.findOneAndUpdate({ _id: parse(objectId, req.params.id), shopId }, input)
  if (!before) throw notFound('Product')
  if (before.photoKey && before.photoKey !== input.photoKey) await deletePhotos([before.photoKey])
  res.json(await productView((await Products.findOne({ _id: before._id, shopId }))!))
})

/* Past orders keep their own copy of the name and price. */
productRoutes.delete('/:id', async (req, res) => {
  const gone = await Products.findOneAndDelete({ _id: parse(objectId, req.params.id), shopId: res.locals.shop._id })
  if (!gone) throw notFound('Product')
  if (gone.photoKey) await deletePhotos([gone.photoKey])
  res.json({ ok: true })
})
