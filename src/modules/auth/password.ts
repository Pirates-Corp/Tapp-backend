import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

/* scrypt with the settings OWASP advises for 32 MB of memory. */
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    // The same letter can be typed as different bytes on different keyboards.
    scrypt(password.normalize('NFKC'), salt, 32, COST, (e, key) => (e ? reject(e) : resolve(key))),
  )

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `${salt.toString('base64url')}.${(await derive(password, salt)).toString('base64url')}`
}

const nobody = `${Buffer.alloc(16).toString('base64url')}.${Buffer.alloc(32).toString('base64url')}`

/** Takes as long when there is no account, so that the time does not tell who has one. */
export async function passwordMatches(password: string, saved: string | undefined) {
  const [salt, key] = (saved ?? nobody).split('.').map((s) => Buffer.from(s, 'base64url')) as [Buffer, Buffer]
  return timingSafeEqual(await derive(password, salt), key) && !!saved
}
