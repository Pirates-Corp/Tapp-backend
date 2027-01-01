import { Schema, model, type Types } from 'mongoose'
import { PRODUCT_TYPES, type ProductType } from '../../lib/measurements.js'
import { id, opts, text, type Stamps } from '../../lib/schema.js'
import { tenant } from '../../lib/tenant.js'

export interface Product extends Stamps {
  shopId: Types.ObjectId
  name: string
  description: string
  type: ProductType
  startingPrice: number
  photoKey: string
  color: string
  visible: boolean
  sortOrder: number
}
const product = new Schema<Product>(
  {
    shopId: { type: id, required: true },
    name: { type: String, required: true, trim: true },
    description: text,
    type: { type: String, enum: PRODUCT_TYPES, required: true },
    startingPrice: { type: Number, required: true, min: 0 },
    photoKey: text,
    color: { type: String, default: '#b3124f' },
    visible: { type: Boolean, default: true },
    sortOrder: { type: Number, default: () => Date.now() },
  },
  opts,
)
product.index({ shopId: 1, sortOrder: 1 })
product.plugin(tenant)
export const Products = model<Product>('Product', product)
