import { config } from '../config/index.js'

/** Today as YYYY-MM-DD in the shops' time zone, whatever the server's own time zone is. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: config.TIME_ZONE }).format(new Date())

export const money = (n: number) => Math.round(n * 100) / 100

/** The last 10 digits, so +91 98400 12345 and 09840012345 match. */
export const phoneKey = (phone: string) => phone.replace(/\D/g, '').slice(-10)

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const isDuplicate = (e: unknown) => (e as { code?: number })?.code === 11000
