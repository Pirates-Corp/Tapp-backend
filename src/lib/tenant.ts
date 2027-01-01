import type { Aggregate, Query, Schema } from 'mongoose'

declare module 'mongoose' {
  interface QueryOptions {
    /** Set only where a record is found by a secret of its own, such as an order's tracking token. */
    anyShop?: boolean
  }
}

/**
 * Keeps shops apart. Every query on these collections must name the shop, and one that forgets to is refused
 * before it reaches the database.
 */
export function tenant(schema: Schema) {
  schema.pre(
    ['find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'replaceOne', 'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'countDocuments', 'distinct'],
    { query: true, document: false },
    function (this: Query<unknown, unknown>) {
      if (this.getOptions().anyShop) return
      if (!this.getFilter().shopId) throw new Error(`Query on ${this.model.modelName} without shopId`)
    },
  )
  schema.pre('aggregate', function (this: Aggregate<unknown>) {
    const first = this.pipeline()[0] as { $match?: { shopId?: unknown } } | undefined
    if (!first?.$match?.shopId) throw new Error('Aggregation must start by matching shopId')
  })
}
