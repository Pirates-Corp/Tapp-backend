import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import { afterAll, beforeAll, beforeEach, inject } from 'vitest'
import { config } from '../src/config/index.js'
import { connect, disconnect } from '../src/lib/db.js'
import { mailer, type Email } from '../src/lib/email.js'

export const outbox: Email[] = []

beforeAll(async () => {
  config.LOCAL_UPLOAD_DIR = `/tmp/tapp-test-${randomUUID()}`
  config.PLATFORM_ADMIN_EMAILS = ['owner@example.com']
  mailer.send = async (m) => void outbox.push(m)
  await connect(`${inject('mongo')}t${randomUUID().replaceAll('-', '')}`)
})
beforeEach(async () => {
  outbox.length = 0
  config.SIGNUP_MODE = 'invite'
  for (const c of Object.values(mongoose.connection.collections)) await c.deleteMany({})
})
afterAll(disconnect)
