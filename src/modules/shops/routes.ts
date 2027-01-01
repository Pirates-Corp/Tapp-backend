import { Router } from 'express'
import { conflict } from '../../lib/errors.js'
import { isDuplicate } from '../../lib/util.js'
import { parse } from '../../lib/validate.js'
import { requireShop } from '../../middleware/auth.js'
import { Shops } from './model.js'
import { createShopInput, updateShopInput } from './schema.js'
import { orderPrefix, shopView } from './service.js'

export const shopRoutes = Router()
const taken = () => conflict('That link name is already used by another shop. Choose another.', 'slug_taken')

shopRoutes.post('/', async (req, res) => {
  const input = parse(createShopInput, req.body)
  const ownerId = res.locals.user._id
  if (await Shops.exists({ ownerId })) throw conflict('You already have a shop.', 'has_shop')
  try {
    const shop = await Shops.create({ ...input, ownerId, orderPrefix: orderPrefix(input.name) })
    res.status(201).json(shopView(shop))
  } catch (e) {
    throw isDuplicate(e) ? taken() : e
  }
})

shopRoutes.patch('/', requireShop, async (req, res) => {
  const shop = res.locals.shop
  shop.set(parse(updateShopInput, req.body))
  try {
    await shop.save()
  } catch (e) {
    throw isDuplicate(e) ? taken() : e
  }
  res.json(shopView(shop))
})
