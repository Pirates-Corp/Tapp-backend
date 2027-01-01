/** An error whose message is safe and useful to show to the person using the app. */
export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

export const bad = (message: string, code = 'invalid') => new AppError(400, code, message)
export const notFound = (what: string) => new AppError(404, 'not_found', `${what} not found.`)
export const conflict = (message: string, code = 'conflict') => new AppError(409, code, message)
