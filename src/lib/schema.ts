import { Schema, type Types } from 'mongoose'

/* Field definitions shared by the modules' models. */
export const id = Schema.Types.ObjectId
export const text = { type: String, default: '', trim: true }
export const day = { type: String, match: /^\d{4}-\d{2}-\d{2}$/ }
export const opts = { timestamps: true } as const

export interface Stamps {
  _id: Types.ObjectId
  createdAt: Date
  updatedAt: Date
}
