import { Schema, model, type Types, type HydratedDocument } from 'mongoose'
import { PRODUCT_TYPES, type Measures, type ProductType, type Unit } from '../../lib/measurements.js'
import { id, opts, text, type Stamps } from '../../lib/schema.js'
import { tenant } from '../../lib/tenant.js'

export const STATUSES = ['new', 'progress', 'stitching', 'done', 'handed', 'cancelled'] as const
export type Status = (typeof STATUSES)[number]
export const PAY_METHODS = ['cash', 'upi', 'card'] as const

export interface OrderItem {
  _id: Types.ObjectId
  productId: Types.ObjectId
  name: string
  type: ProductType
  quantity: number
  unitPrice: number
  measureMode: 'now' | 'shop' | 'sample'
  measurements: Measures
  unit: Unit
  photoKeys: string[]
}
export interface Payment {
  _id: Types.ObjectId
  amount: number
  method: (typeof PAY_METHODS)[number]
  at: Date
}
export interface Order extends Stamps {
  shopId: Types.ObjectId
  contactId?: Types.ObjectId
  slotId?: Types.ObjectId
  code: string
  trackingToken: string
  /** Made by the browser once per form, so that pressing Book twice gives one order. */
  requestId?: string
  status: Status
  history: { status: Status; at: Date }[]
  source: 'link' | 'shop'
  overbooked: boolean
  dueDate: string
  customer: { name: string; phone: string; email: string }
  items: OrderItem[]
  pieces: number
  agreedTotal?: number | null
  payments: Payment[]
  request: string
  notes: { _id: Types.ObjectId; text: string; at: Date }[]
  updatesBy: 'whatsapp' | 'email'
  getBy: 'pickup' | 'delivery'
  deliveryAddress: string
  /** When the customer agreed, while booking online, to the shop keeping their details. */
  consentAt?: Date
  /** Set when the customer's details were removed. The bill stays. */
  erasedAt?: Date
}
const order = new Schema<Order>(
  {
    shopId: { type: id, required: true },
    contactId: id,
    slotId: id,
    code: { type: String, required: true },
    trackingToken: { type: String, required: true, unique: true },
    requestId: String,
    status: { type: String, enum: STATUSES, default: 'new' },
    history: [{ _id: false, status: { type: String, enum: STATUSES }, at: Date }],
    source: { type: String, enum: ['link', 'shop'], required: true },
    overbooked: { type: Boolean, default: false },
    dueDate: text,
    customer: { name: text, phone: text, email: text },
    items: {
      type: [
        {
          productId: { type: id, required: true },
          name: { type: String, required: true },
          type: { type: String, enum: PRODUCT_TYPES, required: true },
          quantity: { type: Number, required: true, min: 1 },
          unitPrice: { type: Number, required: true, min: 0 },
          measureMode: { type: String, enum: ['now', 'shop', 'sample'], default: 'now' },
          measurements: { type: Schema.Types.Mixed, default: () => ({}) },
          unit: { type: String, enum: ['in', 'cm'], default: 'in' },
          photoKeys: [String],
        },
      ],
      validate: (v: unknown[]) => v.length > 0,
    },
    pieces: { type: Number, required: true, min: 1 },
    agreedTotal: { type: Number, min: 0 },
    payments: [{ amount: { type: Number, required: true }, method: { type: String, enum: PAY_METHODS, required: true }, at: { type: Date, required: true } }],
    request: text,
    notes: [{ text: { type: String, required: true }, at: { type: Date, required: true } }],
    updatesBy: { type: String, enum: ['whatsapp', 'email'], default: 'whatsapp' },
    getBy: { type: String, enum: ['pickup', 'delivery'], default: 'pickup' },
    deliveryAddress: text,
    consentAt: Date,
    erasedAt: Date,
  },
  // Two people changing one order at the same moment: the second save fails instead of undoing the first.
  { ...opts, minimize: false, optimisticConcurrency: true },
)
order.index({ shopId: 1, status: 1, dueDate: 1 })
order.index({ shopId: 1, code: 1 }, { unique: true })
order.index({ shopId: 1, contactId: 1 })
order.index({ slotId: 1 })
order.index({ shopId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } })
order.plugin(tenant)
export const Orders = model<Order>('Order', order)
export type OrderDoc = HydratedDocument<Order>
