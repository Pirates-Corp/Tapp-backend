import { Router } from 'express'
import { config } from '../../config/index.js'
import { sendEmail } from '../../lib/email.js'
import { objectId, parse } from '../../lib/validate.js'
import { requireAdmin } from '../../middleware/auth.js'
import { Invites } from './model.js'
import { inviteInput } from './schema.js'

/* Tailors the platform owner invited. With SIGNUP_MODE=invite, only they can register. */
export const inviteRoutes = Router()
inviteRoutes.use(requireAdmin)

inviteRoutes.get('/', async (_req, res) => {
  const all = await Invites.find().sort({ createdAt: -1 }).lean()
  res.json(all.map((i) => ({ id: String(i._id), email: i.email, usedAt: i.usedAt ?? null, createdAt: i.createdAt })))
})

inviteRoutes.post('/', async (req, res) => {
  const { email } = parse(inviteInput, req.body)
  const r = await Invites.updateOne({ email }, { $setOnInsert: { email } }, { upsert: true })
  if (r.upsertedCount)
    await sendEmail({ to: email, subject: 'You are invited to open your tailor shop online', text: `You can now create your shop, take bookings by link and follow your orders.\n\nRegister with this email address: ${config.APP_URL}/register` })
  res.status(201).json({ ok: true })
})

/* Stops a tailor from joining. Someone who already has an account keeps it. */
inviteRoutes.delete('/:id', async (req, res) => {
  await Invites.deleteOne({ _id: parse(objectId, req.params.id) })
  res.json({ ok: true })
})
