import { createApp } from './app.js'
import { config } from './config/index.js'
import { connect, disconnect } from './lib/db.js'

await connect()
const server = createApp().listen(config.PORT, () => console.log(`Tapp backend is running on port ${config.PORT}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    server.close(async () => {
      await disconnect()
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 10000).unref()
  })
