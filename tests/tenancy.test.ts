import { beforeEach, describe, expect, it } from 'vitest'
import { Contacts } from '../src/modules/contacts/model.js'
import { Orders } from '../src/modules/orders/model.js'
import { Products } from '../src/modules/products/model.js'
import { Slots } from '../src/modules/slots/model.js'
import request from 'supertest'
import { addDays, app, book, booking, firstOrder, makeShop, type TestShop } from './helpers.js'

describe('shops are kept apart', () => {
  let a: TestShop, b: TestShop
  beforeEach(async () => {
    a = await makeShop('shop-a')
    b = await makeShop('shop-b')
    await book(a).expect(201)
  })

  it('shows another shop nothing in its lists', async () => {
    expect((await b.agent.get('/api/orders')).body.orders).toEqual([])
    expect((await b.agent.get('/api/orders?view=board')).body.orders).toEqual([])
    expect((await b.agent.get('/api/orders/summary')).body).toEqual({ counts: {}, owing: { orders: 0, amount: 0 } })
    expect((await b.agent.get('/api/contacts')).body).toEqual([])
    expect((await b.agent.get('/api/products')).body.map((p: { id: string }) => p.id)).not.toContain(a.blouse)
    expect((await b.agent.get('/api/slots')).body.map((s: { id: string }) => s.id)).not.toContain(a.slot)
  })

  it("answers 404 for another shop's records, whatever is tried", async () => {
    const o = await firstOrder(a)
    const before = JSON.stringify([await Orders.find({}, null, { anyShop: true }).lean(), await Contacts.find({}, null, { anyShop: true }).lean(), await Slots.find({}, null, { anyShop: true }).lean(), await Products.find({}, null, { anyShop: true }).lean()])
    const order = `/api/orders/${o.id}`
    const contact = `/api/contacts/${o.contactId}`
    const t = b.agent
    const tries = [
      t.get(order),
      t.put(order).send(booking(b)),
      t.post(`${order}/status`).send({ status: 'progress' }),
      t.post(`${order}/payments`).send({ amount: 1, method: 'cash' }),
      t.delete(`${order}/payments/x`),
      t.post(`${order}/notes`).send({ text: 'hello' }),
      t.delete(`${order}/notes/x`),
      t.post(`${order}/save-measurements`),
      t.post(`${order}/email`).send({ subject: 'x', text: 'x' }),
      t.get(contact),
      t.put(contact).send({ name: 'x', phone: '5550100011' }),
      t.delete(contact),
      t.post(`${contact}/email`).send({ subject: 'x', text: 'x' }),
      t.put(`/api/products/${a.blouse}`).send({ name: 'x', type: 'blouse', startingPrice: 1 }),
      t.delete(`/api/products/${a.blouse}`),
      t.put(`/api/slots/${a.slot}`).send({ from: addDays(50), to: addDays(51), capacity: 9, open: true }),
      t.delete(`/api/slots/${a.slot}`),
      // Another shop's slot inside the shop's own order.
      t.post('/api/orders').send(booking(b, { slotId: a.slot })),
      book(b, { slotId: a.slot }),
    ]
    for (const [i, r] of (await Promise.all(tries)).entries()) expect([i, r.status]).toEqual([i, 404])
    await t.post('/api/orders').send(booking(b, { items: [{ productId: a.blouse, quantity: 1 }] })).expect(400)
    const after = JSON.stringify([await Orders.find({}, null, { anyShop: true }).lean(), await Contacts.find({}, null, { anyShop: true }).lean(), await Slots.find({}, null, { anyShop: true }).lean(), await Products.find({}, null, { anyShop: true }).lean()])
    expect(after).toBe(before)
  })

  it('refuses a query that forgets the shop', async () => {
    await expect(Orders.find({})).rejects.toThrow('without shopId')
    await expect(Contacts.updateMany({}, { notes: 'x' })).rejects.toThrow('without shopId')
    await expect(Slots.deleteOne({ open: true })).rejects.toThrow('without shopId')
    await expect(Products.countDocuments({})).rejects.toThrow('without shopId')
    await expect(Orders.aggregate([{ $match: { status: 'new' } }])).rejects.toThrow('shopId')
  })

  it('needs a login for every tailor address', async () => {
    for (const p of ['products', 'slots', 'contacts', 'orders', 'orders/summary', 'invites']) await request(app).get(`/api/${p}`).expect(401)
    await request(app).post('/api/uploads').send({ kind: 'orders', contentType: 'image/png', size: 1 }).expect(401)
  })
})
