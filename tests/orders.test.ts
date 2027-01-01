import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { Contacts } from '../src/modules/contacts/model.js'
import { Orders } from '../src/modules/orders/model.js'
import { Slots } from '../src/modules/slots/model.js'
import { addDays, app, book, booked, booking, expectError, firstOrder, makeShop, type TestShop } from './helpers.js'

let s: TestShop
beforeEach(async () => {
  s = await makeShop()
})
const overbook = (on: boolean) => s.agent.patch('/api/shop').send({ allowOverbooking: on }).expect(200)
const status = (id: string, x: object) => s.agent.post(`/api/orders/${id}/status`).send(x)

describe('slots', () => {
  it('gives the last places to only as many customers as fit, at the same moment', async () => {
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => book(s, { customer: { name: `C${i}`, phone: `55501000${10 + i}` } })))
    expect(all.filter((r) => r.status === 201)).toHaveLength(2)
    for (const r of all.filter((r) => r.status !== 201)) expectError(r, 409, 'slot_full')
    expect(await booked(s)).toBe(2)
    expect(new Set((await s.agent.get('/api/orders')).body.orders.map((o: { code: string }) => o.code)).size).toBe(2)
  })

  it('takes more with overbooking on, and marks those orders', async () => {
    await overbook(true)
    await book(s, { items: [{ productId: s.blouse, quantity: 2 }] }).expect(201)
    expect((await firstOrder(s)).overbooked).toBe(false)
    await book(s).expect(201)
    expect((await firstOrder(s)).overbooked).toBe(true)
    await overbook(false)
    expectError(await book(s), 409, 'slot_full')
  })

  it('does not let customers use a closed or past slot, but lets the tailor', async () => {
    await s.agent.put(`/api/slots/${s.slot}`).send({ from: addDays(1), to: addDays(5), capacity: 2, open: false }).expect(200)
    expectError(await book(s), 409, 'slot_closed')
    await s.agent.post('/api/orders').send(booking(s)).expect(201)
    await Slots.updateOne({ _id: s.slot }, { open: true, from: addDays(-5), to: addDays(-1) }).setOptions({ anyShop: true })
    expectError(await book(s), 409, 'slot_closed')
  })

  it('frees places on cancel, and takes them back only if they are still there', async () => {
    await book(s, { items: [{ productId: s.blouse, quantity: 2 }] })
    const o = await firstOrder(s)
    await Promise.all([status(o.id, { status: 'cancelled' }), status(o.id, { status: 'cancelled' })])
    expect(await booked(s)).toBe(0)
    await book(s).expect(201)
    expectError(await status(o.id, { status: 'new' }), 409, 'slot_full')
    expect(await booked(s)).toBe(1)
  })

  it('moves places when an order changes slot or size', async () => {
    await s.agent.post('/api/slots').send({ capacity: 3, slots: [{ from: addDays(6), to: addDays(9) }, { from: addDays(3), to: addDays(7) }] }).expect(201, { created: 1 })
    const second = (await s.agent.get('/api/slots')).body[1].id
    await book(s)
    const o = await firstOrder(s)
    const edit = (x: object) => s.agent.put(`/api/orders/${o.id}`).send(booking(s, { items: [{ id: o.items[0].id, productId: s.blouse, quantity: 1 }], ...x }))
    const counts = async () => (await s.agent.get('/api/slots')).body.map((x: { booked: number }) => x.booked)

    const moved = await edit({ slotId: second, items: [{ productId: s.blouse, quantity: 3 }] }).expect(200)
    expect(moved.body.dueDate).toBe(addDays(9))
    expect(await counts()).toEqual([0, 3])
    expectError(await edit({ slotId: s.slot, items: [{ productId: s.blouse, quantity: 3 }] }), 409, 'slot_full')
    expect(await counts()).toEqual([0, 3])
    await edit({ slotId: second }).expect(200)
    expect(await counts()).toEqual([0, 1])
  })

  it('keeps a used slot, and moves due dates with the slot', async () => {
    await book(s)
    expectError(await s.agent.delete(`/api/slots/${s.slot}`), 409, 'slot_used')
    await s.agent.put(`/api/slots/${s.slot}`).send({ from: addDays(1), to: addDays(7), capacity: 2, open: true }).expect(200)
    expect((await firstOrder(s)).dueDate).toBe(addDays(7))
  })

  it('needs no slot in open booking', async () => {
    await s.agent.patch('/api/shop').send({ bookingMode: 'open' })
    for (let i = 0; i < 4; i++) await book(s, { slotId: null }).expect(201)
    expect(await booked(s)).toBe(0)
  })
})

describe('booking', () => {
  it('holds several products, each with its own measurements, and uses the listed price', async () => {
    const r = await book(s, {
      items: [
        { productId: s.blouse, quantity: 1, unitPrice: 1, measurements: { Bust: '36', 'Skirt length': '40' } },
        { productId: s.lehenga, quantity: 1, measurements: { 'Skirt length': '40' } },
      ],
    }).expect(201)
    expect(r.body.code).toBe('BT-1001')
    const o = await firstOrder(s)
    expect(o).toMatchObject({ total: 5150, balance: 5150, source: 'link', dueDate: addDays(5) })
    expect(o.items.map((i: { measurements: object }) => i.measurements)).toEqual([{ Bust: '36' }, { 'Skirt length': '40' }])
    expect(await booked(s)).toBe(2)
  })

  it('makes one order when Book is pressed twice', async () => {
    const requestId = crypto.randomUUID()
    const two = await Promise.all([book(s, { requestId }), book(s, { requestId })])
    expect(two.map((r) => r.status)).toEqual([201, 201])
    expect(two[0]!.body.code).toBe(two[1]!.body.code)
    expect(await booked(s)).toBe(1)
  })

  it('needs consent, a phone number, and details that match the choices', async () => {
    for (const x of [{ consent: false }, { customer: { name: 'A', phone: '123' } }, { getBy: 'delivery' }, { updatesBy: 'email', customer: { name: 'A', phone: '5550100011' } }, { items: [] }, { slotId: null }])
      await book(s, x).expect(400)
    expect(await booked(s)).toBe(0)
  })

  it('does not offer hidden products to customers', async () => {
    await s.agent.put(`/api/products/${s.blouse}`).send({ name: 'Blouse', type: 'blouse', startingPrice: 650, visible: false }).expect(200)
    expect((await request(app).get(`/api/public/shops/${s.slug}`)).body.products).toHaveLength(1)
    expectError(await book(s), 400, 'product_gone')
  })
})

describe('tracking', () => {
  it('follows the order, without private details', async () => {
    const { trackingToken } = (await book(s, { request: 'Zari border' })).body
    const o = await firstOrder(s)
    await status(o.id, { status: 'progress', note: 'Fabric washed' }).expect(200)
    const t = (await request(app).get(`/api/public/track/${trackingToken}`).expect(200)).body
    expect(t).toMatchObject({ status: 'progress', customerName: 'Anitha R', shop: { name: 'Blue Thimble Tailors' } })
    expect(t.notes[0].text).toBe('Fabric washed')
    expect(JSON.stringify(t)).not.toMatch(/5550|anitha@|Bust/)
    await request(app).get('/api/public/track/BT-1001').expect(404)
  })

  it('lets the customer change pickup or delivery until the order is finished', async () => {
    const { trackingToken } = (await book(s)).body
    const change = (x: object) => request(app).put(`/api/public/track/${trackingToken}/delivery`).send(x)
    await change({ getBy: 'delivery' }).expect(400)
    await change({ getBy: 'delivery', deliveryAddress: '8 Lake View Road' }).expect(200)
    const o = await firstOrder(s)
    expect(o.deliveryAddress).toBe('8 Lake View Road')
    await status(o.id, { status: 'cancelled' })
    await change({ getBy: 'pickup' }).expect(409)
  })
})

describe('payments', () => {
  it('works out the balance from the payments', async () => {
    const o = (await s.agent.post('/api/orders').send(booking(s, { agreedTotal: 700.5, advance: { amount: 200, method: 'upi' } })).expect(201)).body
    expect(o).toMatchObject({ total: 700.5, paid: 200, balance: 500.5, source: 'shop' })
    await s.agent.post(`/api/orders/${o.id}/payments`).send({ amount: 501, method: 'cash' }).expect(400)
    expect((await s.agent.get('/api/orders/summary')).body.owing).toEqual({ orders: 1, amount: 500.5 })
    expect((await s.agent.get('/api/orders?status=owing')).body.orders).toHaveLength(1)
    expect((await status(o.id, { status: 'handed', payment: { amount: 500.5, method: 'cash' } }).expect(200)).body.balance).toBe(0)
    expect((await s.agent.get('/api/orders?status=owing')).body.orders).toHaveLength(0)
    const paid = (await firstOrder(s)).payments
    expect((await s.agent.delete(`/api/orders/${o.id}/payments/${paid[0].id}`)).body.balance).toBe(200)
  })

  it('does not take the same money twice, or let the total fall below what is paid', async () => {
    const o = (await s.agent.post('/api/orders').send(booking(s)).expect(201)).body
    const two = await Promise.all([1, 2].map(() => s.agent.post(`/api/orders/${o.id}/payments`).send({ amount: 650, method: 'cash' })))
    expect(two.filter((r) => r.status === 201)).toHaveLength(1)
    await s.agent.put(`/api/orders/${o.id}`).send(booking(s, { agreedTotal: 100 })).expect(400)
  })

  it('keeps the price an order was made at', async () => {
    const o = (await s.agent.post('/api/orders').send(booking(s)).expect(201)).body
    await s.agent.put(`/api/products/${s.blouse}`).send({ name: 'Blouse', type: 'blouse', startingPrice: 900 })
    const same = { id: o.items[0].id, productId: s.blouse, quantity: 1 }
    expect((await s.agent.put(`/api/orders/${o.id}`).send(booking(s, { items: [same] }))).body.total).toBe(650)
    expect((await s.agent.put(`/api/orders/${o.id}`).send(booking(s, { items: [same, { productId: s.blouse, quantity: 1 }] }))).body.total).toBe(1550)
  })
})

describe('board and list', () => {
  it('searches safely and filters', async () => {
    await book(s)
    const n = async (q: string) => (await s.agent.get('/api/orders').query({ q })).body.orders.length
    expect([await n('anitha'), await n('bt-1001'), await n('blouse'), await n('.*'), await n('(')]).toEqual([1, 1, 1, 0, 0])
    expect((await s.agent.get('/api/orders?view=board')).body.orders).toHaveLength(1)
    await s.agent.get('/api/orders?status=nonsense').expect(400)
  })
})

it('leaves nothing behind when an order fails after its place was taken', async () => {
  const taken = await Orders.find({}, null, { anyShop: true })
  expect(taken).toHaveLength(0)
  await Contacts.collection.createIndex({ shopId: 1 }, { unique: true, name: 'test_only' })
  try {
    await book(s).expect(201)
    await book(s, { customer: { name: 'Someone else', phone: '5550100099' } }).expect(500)
    expect(await booked(s)).toBe(1)
  } finally {
    await Contacts.collection.dropIndex('test_only')
  }
})
