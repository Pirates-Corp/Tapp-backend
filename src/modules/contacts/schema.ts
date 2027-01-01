import { z } from 'zod'
import { measurements, optionalEmail, phone, text, unit } from '../../lib/validate.js'

export const contactInput = z.object({
  name: text(80).min(1, 'enter a name'),
  phone,
  email: optionalEmail.default(''),
  address: text(400).default(''),
  notes: text(2000).default(''),
  measurements: measurements.default({}),
  unit: unit.default('in'),
  /** The customer agreed to get festival and other shop messages. */
  broadcastConsent: z.boolean().default(false),
})

export const emailInput = z.object({ subject: text(150).min(1, 'enter a subject'), text: text(4000).min(1, 'enter a message') })
