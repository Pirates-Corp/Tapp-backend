import type { Shop } from './model.js'

/** "Blue Thimble Tailors" gives BT, so orders read BT-1001. */
export function orderPrefix(name: string) {
  const words = name.toUpperCase().match(/[A-Z0-9]+/g) ?? []
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? '').slice(0, 2)
  return letters.length === 2 ? letters : 'OR'
}

export const publicShopView = (s: Shop) => ({
  name: s.name,
  slug: s.slug,
  phone: s.phone,
  address: s.address,
  hours: s.hours,
  bookingMode: s.bookingMode,
  allowOverbooking: s.allowOverbooking,
})

export const shopView = (s: Shop) => ({ id: String(s._id), email: s.email, ...publicShopView(s) })
