import { z } from 'zod'
import { email } from '../../lib/validate.js'

export const sendCodeInput = z.object({ email })
export const code = z.string().trim().regex(/^\d{6}$/, 'the code has 6 digits')
const newPassword = z.string().min(8, 'use at least 8 characters').max(200, 'use at most 200 characters')
export const registerInput = z.object({ email, password: newPassword })
export const loginInput = z.object({ email, password: z.string().min(1, 'type your password').max(200, 'use at most 200 characters') })
export const resetInput = z.object({ email, code, password: newPassword })
export const inviteInput = z.object({ email })
