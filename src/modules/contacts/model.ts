import { Schema, model, type Types, type HydratedDocument } from 'mongoose'
import { type Measures, type Unit } from '../../lib/measurements.js'
import { id, opts, text, type Stamps } from '../../lib/schema.js'
import { tenant } from '../../lib/tenant.js'

export interface Contact extends Stamps {
  shopId: Types.ObjectId
  name: string
  phone: string
  phoneKey: string
  email: string
  address: string
  measurements: Measures
  unit: Unit
  measuredAt?: Date
  notes: string
  updatesBy: 'whatsapp' | 'email'
  getBy: 'pickup' | 'delivery'
  consentAt?: Date
  broadcastConsentAt?: Date
}
const contact = new Schema<Contact>(
  {
    shopId: { type: id, required: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    phoneKey: { type: String, required: true },
    email: { ...text, lowercase: true },
    address: text,
    measurements: { type: Schema.Types.Mixed, default: () => ({}) },
    unit: { type: String, enum: ['in', 'cm'], default: 'in' },
    measuredAt: Date,
    notes: text,
    updatesBy: { type: String, enum: ['whatsapp', 'email'], default: 'whatsapp' },
    getBy: { type: String, enum: ['pickup', 'delivery'], default: 'pickup' },
    consentAt: Date,
    broadcastConsentAt: Date,
  },
  { ...opts, minimize: false },
)
contact.index({ shopId: 1, phoneKey: 1 })
contact.index({ shopId: 1, name: 1 })
contact.plugin(tenant)
export const Contacts = model<Contact>('Contact', contact)
export type ContactDoc = HydratedDocument<Contact>
