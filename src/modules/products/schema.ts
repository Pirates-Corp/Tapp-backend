import { z } from 'zod'
import { PRODUCT_TYPES } from '../../lib/measurements.js'
import { rupees, text } from '../../lib/validate.js'

export const productInput = z.object({
  name: text(80).min(1, 'enter a name'),
  description: text(200).default(''),
  type: z.enum(PRODUCT_TYPES),
  startingPrice: rupees,
  photoKey: text(200).default(''),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).default('#b3124f'),
  visible: z.boolean().default(true),
})
