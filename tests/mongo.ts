import { MongoMemoryServer } from 'mongodb-memory-server-core'
import type { TestProject } from 'vitest/node'

/* One throwaway MongoDB for the whole run. The first run downloads it. */
export default async function start(project: TestProject) {
  const server = await MongoMemoryServer.create()
  project.provide('mongo', server.getUri())
  return () => server.stop()
}

declare module 'vitest' {
  export interface ProvidedContext {
    mongo: string
  }
}
