import { z } from 'zod'
import { phone } from '../../lib/validate.js'
import { code } from '../auth/schema.js'

export const returningCodeInput = z.object({ phone })
export const returningVerifyInput = z.object({ phone, code })
