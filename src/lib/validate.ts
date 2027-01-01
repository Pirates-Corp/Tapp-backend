import { z } from 'zod'
import { bad } from './errors.js'
import { ALL_MEASUREMENTS } from './measurements.js'

/** Checks input and gives back typed data, or stops with a message the person can act on. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const r = schema.safeParse(input)
  if (r.success) return r.data
  const i = r.error.issues[0]!
  const field = i.path.join('.')
  throw bad(i.code === 'custom' || !field ? i.message : `Check ${field}: ${i.message}`)
}

export const text = (max: number) => z.string().trim().max(max)
export const objectId = z.string().regex(/^[0-9a-f]{24}$/, 'not a valid ID')
export const email = z.string().trim().toLowerCase().pipe(z.email('not a valid email address').max(200))
export const optionalEmail = z.union([z.literal(''), email])
export const phone = text(30).refine((p) => p.replace(/\D/g, '').length >= 10, 'enter at least 10 digits')
export const day = z.iso.date('not a valid date')
export const rupees = z.number().min(0).max(10_000_000).transform((n) => Math.round(n * 100) / 100)
export const unit = z.enum(['in', 'cm'])
export const measurements = z
  .record(text(40), text(20))
  .refine((m) => Object.keys(m).every((k) => ALL_MEASUREMENTS.includes(k)), 'unknown measurement')
  .transform((m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== '')))
