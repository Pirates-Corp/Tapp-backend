import { z } from 'zod'
import { email } from '../../lib/validate.js'

export const sendCodeInput = z.object({ email })
export const code = z.string().trim().regex(/^\d{6}$/, 'the code has 6 digits')
export const verifyInput = z.object({ email, code })
export const inviteInput = z.object({ email })
