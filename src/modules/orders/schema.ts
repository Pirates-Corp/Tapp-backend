import { z } from 'zod'
import { day, measurements, objectId, optionalEmail, phone, rupees, text, unit } from '../../lib/validate.js'
import { PAY_METHODS, STATUSES } from './model.js'

const itemInput = z.object({
  /** Set when changing an item that is already in the order. */
  id: objectId.optional(),
  productId: objectId,
  quantity: z.number().int().min(1).max(50),
  measureMode: z.enum(['now', 'shop', 'sample']).default('now'),
  measurements: measurements.default({}),
  unit: unit.default('in'),
  photoKeys: z.array(text(200)).max(4, 'add up to 4 photos for each item').default([]),
})
export type ItemInput = z.output<typeof itemInput>

const common = z.object({
  items: z.array(itemInput).min(1, 'choose at least one item').max(10),
  slotId: objectId.nullish(),
  contactId: objectId.nullish(),
  customer: z.object({ name: text(80).min(1, 'enter a name'), phone, email: optionalEmail.default('') }),
  updatesBy: z.enum(['whatsapp', 'email']).default('whatsapp'),
  getBy: z.enum(['pickup', 'delivery']).default('pickup'),
  deliveryAddress: text(400).default(''),
  request: text(2000).default(''),
  consent: z.boolean().default(false),
  broadcastConsent: z.boolean().default(false),
})
type Common = z.output<typeof common>

const rules = (o: Common, ctx: z.RefinementCtx) => {
  if (o.updatesBy === 'email' && !o.customer.email) ctx.addIssue({ code: 'custom', message: 'Enter an email address, or choose WhatsApp for updates.' })
  if (o.getBy === 'delivery' && !o.deliveryAddress) ctx.addIssue({ code: 'custom', message: 'Enter the delivery address.' })
}

const payment = z.object({ amount: rupees.refine((n) => n > 0, 'enter the amount received'), method: z.enum(PAY_METHODS) })
const requestId = z.uuid().optional()
const tailorFields = { dueDate: z.union([z.literal(''), day]).default(''), agreedTotal: rupees.nullish() }

export const bookingInput = common
  .extend({ requestId })
  .superRefine(rules)
  .refine((o) => o.consent, { error: 'Please agree to the shop keeping your details, so that it can make your order.' })
export const createOrderInput = common.extend({ requestId, ...tailorFields, advance: payment.nullish() }).superRefine(rules)
export const updateOrderInput = common.extend(tailorFields).superRefine(rules)
export type OrderInput = Common & { requestId?: string; dueDate?: string; agreedTotal?: number | null; advance?: z.output<typeof payment> | null }

export const statusInput = z.object({ status: z.enum(STATUSES), note: text(1000).default(''), payment: payment.nullish() })
export const paymentInput = payment
export const noteInput = z.object({ text: text(1000).min(1, 'write a note first') })
export const deliveryInput = z
  .object({ getBy: z.enum(['pickup', 'delivery']), deliveryAddress: text(400).default('') })
  .refine((o) => o.getBy === 'pickup' || o.deliveryAddress, { error: 'Enter the delivery address.' })
export const listInput = z.object({
  view: z.enum(['board', 'list']).default('list'),
  status: z.enum([...STATUSES, 'owing', '']).default(''),
  contactId: objectId.optional(),
  q: text(80).default(''),
  page: z.coerce.number().int().min(1).default(1),
})
