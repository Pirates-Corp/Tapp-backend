import request from 'supertest'
import { expect } from 'vitest'
import { createApp } from '../src/app.js'
import { Users } from '../src/modules/auth/model.js'
import { today } from '../src/lib/util.js'
import { outbox } from './setup.js'

export const app = createApp()
export const addDays = (n: number, from = today()) => new Date(Date.parse(from) + n * 864e5).toISOString().slice(0, 10)
export const lastCode = () => /\d{6}/.exec(outbox.at(-1)!.subject)![0]

export const PASSWORD = 'correct horse'

/** A tailor who has confirmed their address. */
export async function login(email: string) {
  await Users.updateOne({ email }, { email }, { upsert: true })
  const agent = request.agent(app)
  await agent.post('/api/auth/code').send({ email }).expect(200)
  await agent.post('/api/auth/reset').send({ email, code: lastCode(), password: PASSWORD }).expect(200)
  return agent
}

/** A tailor with a shop, a blouse at 650, a lehenga at 4500 and one slot for `capacity` pieces. */
export async function makeShop(slug = 'blue-thimble', capacity = 2) {
  const agent = await login(`${slug}@example.com`)
  await agent.post('/api/shop').send({ name: 'Blue Thimble Tailors', slug, address: '22 Market Road' }).expect(201)
  const product = async (name: string, type: string, startingPrice: number) =>
    (await agent.post('/api/products').send({ name, type, startingPrice }).expect(201)).body.id as string
  const blouse = await product('Blouse', 'blouse', 650)
  const lehenga = await product('Lehenga', 'lehenga', 4500)
  await agent.post('/api/slots').send({ capacity, slots: [{ from: addDays(1), to: addDays(5) }] }).expect(201)
  const slot = (await agent.get('/api/slots')).body[0].id as string
  return { agent, slug, blouse, lehenga, slot }
}
export type TestShop = Awaited<ReturnType<typeof makeShop>>

export const booking = (s: TestShop, x: object = {}) => ({
  items: [{ productId: s.blouse, quantity: 1, measurements: { Bust: '36' } }],
  slotId: s.slot,
  customer: { name: 'Anitha R', phone: '+91 55501 00011', email: 'anitha@example.com' },
  consent: true,
  ...x,
})
export const book = (s: TestShop, x: object = {}) => request(app).post(`/api/public/shops/${s.slug}/orders`).send(booking(s, x))
export const booked = async (s: TestShop) => (await s.agent.get('/api/slots')).body[0]?.booked as number
export const firstOrder = async (s: TestShop) => (await s.agent.get('/api/orders').expect(200)).body.orders[0]

export const expectError = (r: { status: number; body: { error: { code: string } } }, status: number, code: string) =>
  expect([r.status, r.body.error?.code]).toEqual([status, code])
