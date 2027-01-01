import { z } from 'zod'
import { day } from '../../lib/validate.js'

const inOrder = (s: { from: string; to: string }) => s.to >= s.from
const message = 'The last day must be on or after the first day.'
const capacity = z.number().int().min(1).max(1000)

export const createSlotsInput = z.object({
  capacity,
  slots: z.array(z.object({ from: day, to: day }).refine(inOrder, { error: message })).min(1).max(100),
})
export const updateSlotInput = z.object({ from: day, to: day, capacity, open: z.boolean() }).refine(inOrder, { error: message })
