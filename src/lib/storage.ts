import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { config } from '../config/index.js'
import { AppError } from './errors.js'

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const
export type PhotoType = keyof typeof EXT
export const PHOTO_TYPES = Object.keys(EXT) as [PhotoType, ...PhotoType[]]
type Kind = 'orders' | 'products'

const VIEW_SECONDS = 3600
const UPLOAD_SECONDS = 300

const { S3_ACCESS_KEY_ID: accessKeyId, S3_SECRET_ACCESS_KEY: secretAccessKey } = config
// Without these, the SDK finds the keys itself, such as the server's AWS role.
const keys = accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : undefined
const s3 =
  config.STORAGE === 's3'
    ? // The browser sends only the photo, so the SDK must not expect a checksum with it.
      new S3Client({ region: config.S3_REGION, requestChecksumCalculation: 'WHEN_REQUIRED', credentials: keys })
    : null

export const newPhotoKey = (shopId: string, kind: Kind, type: PhotoType) => `shops/${shopId}/${kind}/${randomUUID()}.${EXT[type]}`

export const isPhotoKey = (key: string, shopId: string, kind: Kind) =>
  key.startsWith(`shops/${shopId}/${kind}/`) && /^shops\/[0-9a-f]{24}\/(orders|products)\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key)

/* Local storage stands in for S3 on a developer's computer. Its links are signed and expire in the same way. */
const localSignature = (method: string, key: string, expires: number, size: number) =>
  createHmac('sha256', config.SESSION_SECRET).update(`${method}\n${key}\n${expires}\n${size}`).digest('hex')

function localUrl(method: 'GET' | 'PUT', key: string, seconds: number, size = 0) {
  // View links stay the same for a while, so that browsers can keep the photo.
  const now = Math.floor(Date.now() / 1000)
  const expires = method === 'GET' ? (Math.floor(now / seconds) + 2) * seconds : now + seconds
  return `/api/files/${key}?expires=${expires}&size=${size}&sig=${localSignature(method, key, expires, size)}`
}

export function checkLocalUrl(method: string, key: string, q: { expires?: unknown; size?: unknown; sig?: unknown }) {
  const expires = Number(q.expires)
  if (!(expires > Date.now() / 1000)) return false
  const want = Buffer.from(localSignature(method, key, expires, Number(q.size)))
  const got = Buffer.from(String(q.sig))
  return want.length === got.length && timingSafeEqual(want, got)
}

export const localPath = (key: string) => path.resolve(config.LOCAL_UPLOAD_DIR, key)

export async function saveLocal(key: string, body: Buffer) {
  await mkdir(path.dirname(localPath(key)), { recursive: true })
  await writeFile(localPath(key), body)
}

/** A short-lived link that lets the browser upload one photo of exactly this size and type. */
export async function uploadLink(key: string, type: PhotoType, size: number) {
  if (config.STORAGE === 'none') throw new AppError(503, 'photos_off', 'Photos can’t be added yet. You can carry on without one.')
  const url = s3
    ? await getSignedUrl(s3, new PutObjectCommand({ Bucket: config.S3_BUCKET, Key: key, ContentType: type, ContentLength: size }), {
        expiresIn: UPLOAD_SECONDS,
        signableHeaders: new Set(['content-type', 'content-length']),
      })
    : localUrl('PUT', key, UPLOAD_SECONDS, size)
  return { key, url, headers: { 'content-type': type } }
}

export async function viewLink(key: string | null | undefined) {
  if (!key || config.STORAGE === 'none') return null
  return s3 ? getSignedUrl(s3, new GetObjectCommand({ Bucket: config.S3_BUCKET, Key: key }), { expiresIn: VIEW_SECONDS }) : localUrl('GET', key, VIEW_SECONDS)
}

export async function deletePhotos(keys: string[]) {
  if (!keys.length) return
  // Photos saved earlier are still in S3, so never act as if they were deleted.
  if (config.STORAGE === 'none') throw new Error('Photos cannot be deleted while STORAGE is none')
  if (!s3) {
    await Promise.all(keys.map((k) => rm(localPath(k), { force: true })))
    return
  }
  for (let i = 0; i < keys.length; i += 1000) {
    const r = await s3.send(new DeleteObjectsCommand({ Bucket: config.S3_BUCKET, Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })) } }))
    if (r.Errors?.length) throw new Error(`S3 could not delete ${r.Errors.length} photos: ${r.Errors[0]?.Message}`)
  }
}
