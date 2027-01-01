import express, { Router } from 'express'
import { AppError, notFound } from '../../lib/errors.js'
import { MAX_PHOTO_BYTES, PHOTO_TYPES, checkLocalUrl, localPath, newPhotoKey, saveLocal, uploadLink } from '../../lib/storage.js'
import { parse } from '../../lib/validate.js'
import { uploadInput } from './schema.js'

export const uploadRoutes = Router()

uploadRoutes.post('/', async (req, res) => {
  const { kind, contentType, size } = parse(uploadInput, req.body)
  res.status(201).json(await uploadLink(newPhotoKey(String(res.locals.shop._id), kind, contentType), contentType, size))
})

/* Stands in for S3 on a developer's computer. Not used when STORAGE is s3. */
export const fileRoutes = Router()
const keyOf = (req: express.Request) => req.path.slice(1)

fileRoutes.use((req, _res, next) => {
  if (!checkLocalUrl(req.method === 'HEAD' ? 'GET' : req.method, keyOf(req), req.query)) throw new AppError(403, 'bad_link', 'This link has expired.')
  next()
})
fileRoutes.put('/*key', express.raw({ type: [...PHOTO_TYPES], limit: MAX_PHOTO_BYTES }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.length !== Number(req.query.size)) throw new AppError(400, 'bad_size', 'The photo did not arrive whole.')
  await saveLocal(keyOf(req), req.body)
  res.json({ ok: true })
})
fileRoutes.get('/*key', (req, res, next) => {
  res.set('cache-control', 'private, max-age=3600')
  res.sendFile(localPath(keyOf(req)), (e) => {
    if (e) next(notFound('Photo'))
  })
})
