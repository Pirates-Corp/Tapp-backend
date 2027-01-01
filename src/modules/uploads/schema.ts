import { z } from 'zod'
import { MAX_PHOTO_BYTES, PHOTO_TYPES } from '../../lib/storage.js'

export const photoInput = z.object({
  contentType: z.enum(PHOTO_TYPES, { error: 'use a JPEG, PNG or WebP photo' }),
  size: z.number().int().min(1).max(MAX_PHOTO_BYTES, 'the photo is larger than 5 MB'),
})
export const uploadInput = photoInput.extend({ kind: z.enum(['orders', 'products']) })
