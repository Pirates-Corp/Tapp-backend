export const MEASUREMENTS = {
  blouse: ['Bust', 'Waist', 'Shoulder', 'Sleeve length', 'Armhole', 'Front neck depth', 'Back neck depth', 'Blouse length'],
  dress: ['Bust', 'Waist', 'Hip', 'Shoulder', 'Sleeve length', 'Dress length'],
  kurti: ['Bust', 'Waist', 'Hip', 'Shoulder', 'Sleeve length', 'Kurti length'],
  lehenga: ['Waist', 'Hip', 'Skirt length', 'Bust', 'Blouse length'],
  design: [],
  alter: [],
} as const satisfies Record<string, readonly string[]>

export type ProductType = keyof typeof MEASUREMENTS
export const PRODUCT_TYPES = Object.keys(MEASUREMENTS) as [ProductType, ...ProductType[]]
export const ALL_MEASUREMENTS: readonly string[] = [...new Set(Object.values(MEASUREMENTS).flat())]

export type Unit = 'in' | 'cm'
export type Measures = Record<string, string>

/** Reads "14.5" and "14 1/2". Anything else gives NaN. */
export function toNumber(v: string) {
  const m = /^\s*(\d+)\s+(\d+)\/(\d+)\s*$/.exec(v)
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3])
  return v.trim() === '' ? NaN : Number(v)
}

export function convert(m: Measures, from: Unit, to: Unit): Measures {
  if (from === to) return { ...m }
  return Object.fromEntries(
    Object.entries(m).map(([k, v]) => {
      const n = toNumber(v)
      return [k, Number.isNaN(n) ? v : String(Math.round((to === 'cm' ? n * 2.54 : n / 2.54) * 10) / 10)]
    }),
  )
}

/** Keeps only the filled-in measurements that this kind of product uses. */
export const forType = (m: Measures, type: ProductType): Measures =>
  Object.fromEntries(Object.entries(m).filter(([k, v]) => v.trim() !== '' && (MEASUREMENTS[type] as readonly string[]).includes(k)))
