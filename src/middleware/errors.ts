import type { NextFunction, Request, Response } from 'express'
import mongoose from 'mongoose'
import { AppError } from '../lib/errors.js'

export function unknownRoute(_req: Request, res: Response) {
  res.status(404).json({ error: { code: 'not_found', message: 'Not found.' } })
}

export function errors(e: unknown, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(e)
  const send = (status: number, code: string, message: string) => void res.status(status).json({ error: { code, message } })
  if (e instanceof AppError) return send(e.status, e.code, e.message)
  if (e instanceof mongoose.Error.VersionError) return send(409, 'changed', 'This order was just changed somewhere else. Refresh and try again.')
  const status = (e as { status?: number }).status
  if (status && status >= 400 && status < 500) return send(status, 'bad_request', 'The request could not be read.')
  console.error(req.method, req.path, e)
  send(500, 'server_error', 'Something went wrong on our side. Please try again.')
}
