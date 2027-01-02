import { z } from 'zod'

const list = z
  .string()
  .default('')
  .transform((s) => s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))

// An empty value in a .env file means "not set".
const optional = z.preprocess((v) => (v === '' ? undefined : v), z.string().optional())

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().default(4000),
    MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/tapp'),
    /** Public address of the website, without a slash at the end. Used in links and to check where requests come from. */
    APP_URL: z.string().default('http://localhost:3000').transform((s) => s.replace(/\/+$/, '')),
    SESSION_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(32).default('development-only-secret-change-me-please')),
    /** How many proxies sit in front of this server. Needed to see each visitor's own IP address. */
    TRUST_PROXY: z.coerce.number().default(1),
    /** Shared with the website, which sends it with every request. Without it, anyone can reach this server directly. */
    PROXY_SECRET: optional,
    /** With `invite`, knowing an invited address is enough to register it. */
    SIGNUP_MODE: z.enum(['invite', 'open']).default('open'),
    /** People who can invite tailors. They can always sign in. */
    PLATFORM_ADMIN_EMAILS: list,
    GOOGLE_CLIENT_ID: optional,
    GOOGLE_CLIENT_SECRET: optional,
    RESEND_API_KEY: optional,
    EMAIL_FROM: optional,
    /** `none` runs the app without photos, such as before the S3 bucket exists. */
    STORAGE: z.enum(['local', 's3', 'none']).default('local'),
    LOCAL_UPLOAD_DIR: z.string().default('uploads'),
    S3_BUCKET: optional,
    S3_REGION: z.string().default('ap-south-1'),
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    /** Set by Vercel itself. */
    VERCEL: optional,
    TIME_ZONE: z.string().default('Asia/Kolkata'),
  })
  .superRefine((c, ctx) => {
    const need = (ok: unknown, message: string) => {
      if (!ok) ctx.addIssue({ code: 'custom', message })
    }
    need(!c.GOOGLE_CLIENT_ID === !c.GOOGLE_CLIENT_SECRET, 'Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither')
    need(c.STORAGE !== 's3' || c.S3_BUCKET, 'S3_BUCKET is required when STORAGE is s3')
    need(!c.RESEND_API_KEY || c.EMAIL_FROM, 'EMAIL_FROM is required with RESEND_API_KEY')
    need(!c.S3_ACCESS_KEY_ID === !c.S3_SECRET_ACCESS_KEY, 'Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY, or neither')
    need(!c.PROXY_SECRET || c.PROXY_SECRET.length >= 32, 'PROXY_SECRET must have at least 32 characters')
    if (c.NODE_ENV !== 'production') return
    need(!c.SESSION_SECRET.startsWith('development-only'), 'Set SESSION_SECRET to a long random text')
    need(c.APP_URL.startsWith('https://'), 'APP_URL must start with https:// in production')
    need(c.RESEND_API_KEY, 'RESEND_API_KEY is required in production, because login codes go by email')
    need(!c.VERCEL || c.STORAGE !== 'local', 'STORAGE must be s3 or none on Vercel, because files saved there are lost')
    need(!c.VERCEL || c.PROXY_SECRET, 'PROXY_SECRET is required on Vercel. Use the same value in the frontend project')
  })

export function loadConfig(env: NodeJS.ProcessEnv) {
  const r = schema.safeParse(env)
  if (!r.success) throw new Error('Bad settings:\n' + r.error.issues.map((i) => `- ${i.path.join('.')} ${i.message}`).join('\n'))
  return r.data
}

export const config = loadConfig(process.env)
