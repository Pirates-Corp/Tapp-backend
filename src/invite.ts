import { connect, disconnect } from './lib/db.js'
import { email, parse } from './lib/validate.js'
import { Invites } from './modules/auth/model.js'

/* npm run invite -- tailor@example.com another@example.com */
const emails = process.argv.slice(2).map((e) => parse(email, e))
if (!emails.length) throw new Error('Give at least one email address')
await connect()
for (const e of emails) await Invites.updateOne({ email: e }, { $setOnInsert: { email: e } }, { upsert: true })
console.log(`Invited: ${emails.join(', ')}`)
await disconnect()
