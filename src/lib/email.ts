import { config } from '../config/index.js'
import { AppError } from './errors.js'

export interface Email {
  to: string
  subject: string
  text: string
  /** Shown as the sender's name, such as the shop's. */
  fromName?: string
  replyTo?: string
}

async function viaResend(m: Email) {
  const address = /<(.+)>/.exec(config.EMAIL_FROM!)?.[1] ?? config.EMAIL_FROM!
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${config.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: m.fromName ? `"${m.fromName.replace(/["\\\r\n<>]/g, '')}" <${address}>` : config.EMAIL_FROM,
      to: [m.to],
      subject: m.subject,
      text: m.text,
      reply_to: m.replyTo || undefined,
    }),
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${await res.text()}`)
}

async function toConsole(m: Email) {
  console.log(`\n--- Email to ${m.to} (not sent, RESEND_API_KEY is empty) ---\n${m.subject}\n\n${m.text}\n---\n`)
}

export const mailer = { send: config.RESEND_API_KEY ? viaResend : toConsole }

export async function sendEmail(m: Email) {
  try {
    await mailer.send({ ...m, subject: m.subject.replace(/[\r\n]+/g, ' ') })
  } catch (e) {
    console.error('Email failed', e)
    throw new AppError(502, 'email_failed', 'The email could not be sent. Please try again in a minute.')
  }
}
