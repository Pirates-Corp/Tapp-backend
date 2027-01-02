import { Router } from 'express'
import { config } from '../../config/index.js'
import { sendEmail } from '../../lib/email.js'
import { AppError } from '../../lib/errors.js'
import { parse } from '../../lib/validate.js'
import { isAdmin } from '../../middleware/auth.js'
import { limit, limitEmail } from '../../middleware/security.js'
import { Shops } from '../shops/model.js'
import { shopView } from '../shops/service.js'
import { finishGoogle, googleEnabled, startGoogle } from './google.js'
import { loginInput, registerInput, resetInput, sendCodeInput } from './schema.js'
import { codeEmail, createCode, mayReset, passwordLogin, register, setPassword, signIn, useCode, wrongCode } from './service.js'
import { cookieOptions, endSession, readState, sessionUser, signState, startSession } from './session.js'

const GOOGLE_COOKIE = 'tapp_google'
export const authRoutes = Router()

authRoutes.get('/me', async (req, res) => {
  const user = await sessionUser(req)
  const shop = user && (await Shops.findOne({ ownerId: user._id }))
  res.json({
    user: user ? { email: user.email, name: user.name, isAdmin: isAdmin(user) } : null,
    shop: shop ? shopView(shop) : null,
    google: googleEnabled(),
  })
})

authRoutes.post('/register', limit('register', 10, 60), async (req, res) => {
  const { email, password } = parse(registerInput, req.body)
  await startSession(res, String((await register(email, password))._id))
  res.status(201).json({ ok: true })
})

authRoutes.post('/login', limit('login', 30, 15), limitEmail('login-email', 20, 15), async (req, res) => {
  const { email, password } = parse(loginInput, req.body)
  await startSession(res, String((await passwordLogin(email, password))._id))
  res.json({ ok: true })
})

/* Forgot password: a code by email, then a new password. */
authRoutes.post('/code', limit('login-code', 10, 15), async (req, res) => {
  const { email } = parse(sendCodeInput, req.body)
  if (await mayReset(email)) {
    const code = await createCode({ purpose: 'tailor', email })
    if (!code) throw new AppError(429, 'too_many', 'Several codes were sent already. Use the newest one, or try again in an hour.')
    await sendEmail({ to: email, subject: `${code} is your code for a new password`, text: codeEmail(code, 'password') })
  }
  res.json({ ok: true })
})

authRoutes.post('/reset', limit('login-verify', 20, 15), async (req, res) => {
  const { email, code, password } = parse(resetInput, req.body)
  if (!(await useCode({ purpose: 'tailor', email }, code))) throw wrongCode()
  await startSession(res, String((await setPassword(email, password))._id))
  res.json({ ok: true })
})

authRoutes.post('/logout', (_req, res) => {
  endSession(res)
  res.json({ ok: true })
})

authRoutes.get('/google', limit('google', 30, 15), async (_req, res) => {
  if (!googleEnabled()) throw new AppError(404, 'not_found', 'Google login is not set up yet.')
  const { url, secrets } = startGoogle()
  res.cookie(GOOGLE_COOKIE, await signState(secrets), cookieOptions(600_000))
  res.redirect(url)
})

authRoutes.get('/google/callback', limit('google-callback', 30, 15), async (req, res) => {
  const fail = (why: string) => res.redirect(`${config.APP_URL}/login?error=${why}`)
  const secrets = (await readState(req.cookies?.[GOOGLE_COOKIE])) as { state: string; nonce: string; verifier: string } | null
  res.clearCookie(GOOGLE_COOKIE, { path: '/' })
  if (req.query.error) return fail('google_cancelled')
  if (!googleEnabled() || !secrets || typeof req.query.code !== 'string' || req.query.state !== secrets.state) return fail('google_failed')
  try {
    const user = await signIn(await finishGoogle(req.query.code, secrets))
    await startSession(res, String(user._id))
    res.redirect(`${config.APP_URL}/admin`)
  } catch (e) {
    if (e instanceof AppError) return fail(e.code)
    console.error('Google login failed', e)
    fail('google_failed')
  }
})
