import { z } from 'zod'
import { optionalEmail, text } from '../../lib/validate.js'

const RESERVED = ['admin', 'api', 'login', 'new', 'shop']
const details = {
  name: text(80).min(1, 'enter the shop name'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/, 'use 3 to 40 small letters, numbers and dashes')
    .refine((s) => !RESERVED.includes(s), 'choose another link name'),
  phone: text(30),
  email: optionalEmail,
  address: text(300),
  hours: text(120),
}

export const createShopInput = z.object({
  name: details.name,
  slug: details.slug,
  phone: details.phone.default(''),
  email: details.email.default(''),
  address: details.address.default(''),
  hours: details.hours.default(''),
})
export const updateShopInput = z.object({ ...details, bookingMode: z.enum(['slots', 'open']), allowOverbooking: z.boolean() }).partial()
