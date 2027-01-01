import { createHash, randomBytes } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { config } from '../../config/index.js'

/* Google login by redirect. It also works inside an installed PWA, where pop-ups often do not. */
export const google = {
  tokenUrl: 'https://oauth2.googleapis.com/token',
  keys: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')) as JWTVerifyGetKey,
}

export const googleEnabled = () => !!config.GOOGLE_CLIENT_ID
const redirectUri = () => `${config.APP_URL}/api/auth/google/callback`
const random = () => randomBytes(32).toString('base64url')

export function startGoogle() {
  const secrets = { state: random(), nonce: random(), verifier: random() }
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state: secrets.state,
    nonce: secrets.nonce,
    code_challenge: createHash('sha256').update(secrets.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString()
  return { url: url.toString(), secrets }
}

export async function finishGoogle(code: string, secrets: { nonce: string; verifier: string }) {
  const res = await fetch(google.tokenUrl, {
    method: 'POST',
    body: new URLSearchParams({
      code,
      client_id: config.GOOGLE_CLIENT_ID!,
      client_secret: config.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
      code_verifier: secrets.verifier,
    }),
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`Google answered ${res.status}`)
  const { id_token } = (await res.json()) as { id_token: string }
  const { payload: p } = await jwtVerify(id_token, google.keys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience: config.GOOGLE_CLIENT_ID!,
  })
  if (p.nonce !== secrets.nonce || !p.sub || typeof p.email !== 'string' || p.email_verified !== true) throw new Error('Google login could not be confirmed')
  const email = p.email.toLowerCase()
  return { googleId: p.sub, email, name: typeof p.name === 'string' ? p.name : '', ownedByGoogle: email.endsWith('@gmail.com') || !!p.hd }
}
