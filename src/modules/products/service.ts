import { viewLink } from '../../lib/storage.js'
import type { Product } from './model.js'

export const productView = async (p: Product) => ({
  id: String(p._id),
  name: p.name,
  description: p.description,
  type: p.type,
  startingPrice: p.startingPrice,
  photoKey: p.photoKey,
  photoUrl: await viewLink(p.photoKey),
  color: p.color,
  visible: p.visible,
})
