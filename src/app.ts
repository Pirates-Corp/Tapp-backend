import cookieParser from 'cookie-parser'
import express from 'express'
import helmet from 'helmet'
import mongoose from 'mongoose'
import { config } from './config/index.js'
import { requireShop, requireUser } from './middleware/auth.js'
import { errors, unknownRoute } from './middleware/errors.js'
import { sameOrigin } from './middleware/security.js'
import { onlyFromWebsite } from './middleware/visitor.js'
import { authRoutes } from './modules/auth/routes.js'
import { inviteRoutes } from './modules/auth/invites.js'
import { contactRoutes } from './modules/contacts/routes.js'
import { orderRoutes } from './modules/orders/routes.js'
import { productRoutes } from './modules/products/routes.js'
import { publicRoutes } from './modules/public/routes.js'
import { shopRoutes } from './modules/shops/routes.js'
import { slotRoutes } from './modules/slots/routes.js'
import { fileRoutes, uploadRoutes } from './modules/uploads/routes.js'

export function createApp() {
  const app = express()
  app.set('trust proxy', config.TRUST_PROXY)
  app.disable('x-powered-by')
  app.use(helmet())

  const api = express.Router()
  api.get('/health', (_req, res) => {
    const ok = mongoose.connection.readyState === 1
    res.status(ok ? 200 : 503).json({ ok })
  })
  api.use(onlyFromWebsite)
  if (config.STORAGE === 'local') api.use('/files', fileRoutes)

  api.use((_req, res, next) => {
    res.set('cache-control', 'no-store')
    next()
  })
  api.use(sameOrigin, express.json({ limit: '200kb' }), cookieParser())
  api.use('/auth', authRoutes)
  api.use('/public', publicRoutes)

  // Tailors only, from here on.
  api.use(requireUser)
  api.use('/invites', inviteRoutes)
  api.use('/shop', shopRoutes)
  api.use(requireShop)
  api.use('/products', productRoutes)
  api.use('/slots', slotRoutes)
  api.use('/contacts', contactRoutes)
  api.use('/orders', orderRoutes)
  api.use('/uploads', uploadRoutes)

  app.use('/api', api)
  app.use(unknownRoute)
  app.use(errors)
  return app
}
