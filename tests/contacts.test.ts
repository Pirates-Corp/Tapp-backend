import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { app, book, booking, expectError, firstOrder, lastCode, makeShop, type TestShop } from './helpers.js'
import { outbox } from './setup.js'

let s: TestShop
beforeEach(async () => {
  s = await makeShop('blue-thimble', 20)
})
const people = async () => (await s.agent.get('/api/contacts').expect(200)).body
const askCode = (phone: string) => request(app).post(`/api/public/shops/${s.slug}/returning/code`).send({ phone }).expect(200, { ok: true })
const verify = (phone: string, code: string) => request(app).post(`/api/public/shops/${s.slug}/returning/verify`).send({ phone, code })

describe('saved automatically', () => {
  it('makes one contact per person, and several can share a phone', async () => {
    await book(s)
    await book(s, { customer: { name: ' anitha r ', phone: '05550100011' } })
    await book(s, { customer: { name: 'Kavya', phone: '5550100011' } })
    const all = await people()
    expect(all.map((c: { name: string; orders: number }) => [c.name, c.orders])).toEqual([['Anitha R', 2], ['Kavya', 1]])
    expect(all[0].measurements).toEqual({ Bust: '36' })
  })

  it('an unconfirmed booking never changes a saved customer', async () => {
    await book(s)
    const before = await people()
    await book(s, {
      customer: { name: 'Anitha R', phone: '5550100011', email: 'thief@example.com' },
      items: [{ productId: s.blouse, quantity: 1, measurements: { Bust: '50', Waist: '50' } }],
      getBy: 'delivery',
      deliveryAddress: 'Elsewhere',
      broadcastConsent: true,
    }).expect(201)
    expect(await people()).toEqual(before.map((c: object) => ({ ...c, orders: 2, activeOrders: 2 })))
    // The tailor can accept the new measurements.
    await s.agent.post(`/api/orders/${(await firstOrder(s)).id}/save-measurements`).expect(200)
    expect((await people())[0].measurements).toEqual({ Bust: '50', Waist: '50' })
  })

  it('the tailor updates a contact through an order, in either unit', async () => {
    await book(s)
    const [c] = await people()
    await s.agent.post('/api/orders').send(booking(s, { contactId: c.id, customer: { name: 'Anitha Rao', phone: c.phone, email: '' }, items: [{ productId: s.blouse, quantity: 1, unit: 'cm', measurements: { Waist: '80' } }] })).expect(201)
    const [after] = await people()
    expect(after).toMatchObject({ id: c.id, name: 'Anitha Rao', email: 'anitha@example.com', unit: 'cm', measurements: { Bust: '91.4', Waist: '80' } })
  })

  it('correcting an old order leaves newer saved details alone', async () => {
    await book(s)
    const old = await firstOrder(s)
    const [c] = await people()
    await s.agent.put(`/api/contacts/${c.id}`).send({ ...c, address: '9 New Street', measurements: { Bust: '38', Waist: '32' } }).expect(200)
    const edit = booking(s, { contactId: c.id, request: 'Add piping', getBy: 'delivery', deliveryAddress: '9 New Street', items: [{ ...old.items[0], photoKeys: [], measurements: { Bust: '36', Shoulder: '14' } }] })
    await s.agent.put(`/api/orders/${old.id}`).send(edit).expect(200)
    expect((await people())[0]).toMatchObject({ address: '9 New Street', measurements: { Bust: '38', Waist: '32', Shoulder: '14' } })
  })
})

describe('returning customer', () => {
  it('opens saved details with the emailed code, and can update them', async () => {
    await book(s)
    await askCode('55501 00011')
    expect(outbox.at(-1)!.to).toBe('anitha@example.com')
    const r = (await verify('5550100011', lastCode()).expect(200)).body
    expect(r.people).toHaveLength(1)
    expect(r.people[0]).toMatchObject({ name: 'Anitha R', measurements: { Bust: '36' } })
    expect(r.people[0]).not.toHaveProperty('notes')
    await verify('5550100011', lastCode()).expect(400)

    await book(s, { contactId: r.people[0].id, items: [{ productId: s.blouse, quantity: 1, measurements: { Waist: '31' } }] }).set('authorization', `Bearer ${r.token}`).expect(201)
    expect((await people())[0].measurements).toEqual({ Bust: '36', Waist: '31' })
  })

  it('says the same for an unknown number, and sends nothing', async () => {
    await askCode('9999999999')
    expect(outbox).toHaveLength(1) // only the tailor's own login code
  })

  it("does not show a person to someone else's email on the same phone number", async () => {
    await book(s)
    await book(s, { customer: { name: 'Thief', phone: '5550100011', email: 'thief@example.com' } })
    outbox.length = 0
    await askCode('5550100011')
    const mail = outbox.find((m) => m.to === 'thief@example.com')!
    const r = (await verify('5550100011', /\d{6}/.exec(mail.subject)![0]).expect(200)).body
    expect(r.people.map((p: { name: string }) => p.name)).toEqual(['Thief'])
    const [anitha] = await people()
    await book(s, { contactId: anitha.id, items: [{ productId: s.blouse, quantity: 1, measurements: { Bust: '99' } }] }).set('authorization', `Bearer ${r.token}`).expect(201)
    expect((await people()).find((c: { id: string }) => c.id === anitha.id).measurements).toEqual({ Bust: '36' })
  })

  it('a code from one shop does not work in another', async () => {
    const other = await makeShop('other-shop')
    await book(s)
    await book(other)
    await askCode('5550100011')
    const { token } = (await verify('5550100011', lastCode())).body
    await request(app).get(`/api/public/shops/${other.slug}/returning`).set('authorization', `Bearer ${token}`).expect(401)
    await request(app).get(`/api/public/shops/${s.slug}/returning`).set('authorization', `Bearer ${token}`).expect(200)
  })
})

describe('deleting a customer', () => {
  it('waits for unfinished orders, then removes the details and keeps the bill', async () => {
    const photo = (await s.agent.post('/api/uploads').send({ kind: 'orders', contentType: 'image/png', size: 4 }).expect(201)).body
    await request(app).put(photo.url).set(photo.headers).send(Buffer.from('test')).expect(200)
    const { trackingToken } = (await book(s, { request: 'For Anitha', getBy: 'delivery', deliveryAddress: '8 Lake View Road', items: [{ productId: s.blouse, quantity: 2, measurements: { Bust: '36' }, photoKeys: [photo.key] }] })).body
    const o = await firstOrder(s)
    await request(app).get(o.items[0].photos[0].url).expect(200)
    const del = () => s.agent.delete(`/api/contacts/${o.contactId}`)
    expectError(await del(), 409, 'active_order')
    await s.agent.post(`/api/orders/${o.id}/status`).send({ status: 'handed', note: 'Given to Anitha', payment: { amount: 1000, method: 'cash' } }).expect(200)
    await del().expect(200)

    const after = await firstOrder(s)
    expect(after).toMatchObject({ code: o.code, total: 1300, paid: 1000, balance: 300, erased: true, contactId: null, customer: { name: 'Deleted customer' } })
    expect(JSON.stringify(after)).not.toMatch(/Anitha|anitha|5550|Lake|Bust|png/)
    expect(await people()).toEqual([])
    await request(app).get(`/api/public/track/${trackingToken}`).expect(404)
    await request(app).get(o.items[0].photos[0].url).expect(404)
    await s.agent.put(`/api/orders/${o.id}`).send(booking(s)).expect(409)
  })
})

describe('contacts page', () => {
  it('adds, changes and searches', async () => {
    const c = (await s.agent.post('/api/contacts').send({ name: 'Meera', phone: '5550100013', notes: 'Wedding', broadcastConsent: true }).expect(201)).body
    expect(c.broadcastConsent).toBe(true)
    expectError(await s.agent.post('/api/contacts').send({ name: 'meera', phone: '+91 5550100013' }), 409, 'same_person')
    const put = (await s.agent.put(`/api/contacts/${c.id}`).send({ name: 'Meera S', phone: c.phone, measurements: { Hip: '37', Waist: '' } }).expect(200)).body
    expect(put).toMatchObject({ measurements: { Hip: '37' }, broadcastConsent: false, notes: '' })
    expect(put.measuredAt).toBeTruthy()
    await s.agent.put(`/api/contacts/${c.id}`).send({ name: 'M', phone: c.phone, measurements: { $where: '1' } }).expect(400)
    expect((await s.agent.get('/api/contacts?q=meera')).body).toHaveLength(1)
  })
})

describe('photos', () => {
  it('only signed links work, with the promised size', async () => {
    const { url, headers } = (await request(app).post(`/api/public/shops/${s.slug}/uploads`).send({ contentType: 'image/jpeg', size: 3 }).expect(201)).body
    await request(app).put(url).set(headers).send(Buffer.from('four')).expect(400)
    await request(app).put(url.replace(/sig=.*/, 'sig=00')).set(headers).send(Buffer.from('abc')).expect(403)
    await request(app).get(url).expect(403)
    await request(app).post(`/api/public/shops/${s.slug}/uploads`).send({ contentType: 'image/svg+xml', size: 3 }).expect(400)
    await request(app).post(`/api/public/shops/${s.slug}/uploads`).send({ contentType: 'image/jpeg', size: 6e6 }).expect(400)
  })
  it("refuses a photo from another shop's folder", async () => {
    await book(s, { items: [{ productId: s.blouse, quantity: 1, photoKeys: [`shops/${'a'.repeat(24)}/orders/${crypto.randomUUID()}.jpg`] }] }).expect(400)
  })
})

describe('messages', () => {
  it('emails the customer in the name of the shop', async () => {
    await book(s)
    const o = await firstOrder(s)
    await s.agent.post(`/api/orders/${o.id}/email`).send({ subject: 'Started', text: 'Hello' }).expect(200)
    expect(outbox.at(-1)).toMatchObject({ to: 'anitha@example.com', fromName: 'Blue Thimble Tailors', subject: 'Started' })
  })
})
