import { afterEach, beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  vi.stubEnv('STORAGE', 'none')
  vi.resetModules()
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

it('runs without photos when STORAGE is none', async () => {
  const { deletePhotos, uploadLink, viewLink } = await import('../src/lib/storage.js')
  await expect(uploadLink('k.jpg', 'image/jpeg', 10)).rejects.toMatchObject({ status: 503, code: 'photos_off' })
  expect(await viewLink('k.jpg')).toBeNull()
  await expect(deletePhotos([])).resolves.toBeUndefined()
  await expect(deletePhotos(['k.jpg'])).rejects.toThrow(/cannot be deleted/)
})
