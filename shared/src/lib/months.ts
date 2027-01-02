// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import type { MonthKey } from './types'

const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function toKey(year: number, month1to12: number): MonthKey {
  return `${year}-${String(month1to12).padStart(2, '0')}`
}

function toIndex(k: MonthKey): number {
  const [y, m] = k.split('-').map(Number)
  return y * 12 + (m - 1)
}

function fromIndex(i: number): MonthKey {
  return toKey(Math.floor(i / 12), (i % 12) + 1)
}

export function addMonths(k: MonthKey, n: number): MonthKey {
  return fromIndex(toIndex(k) + n)
}

/** Number of months from a to b (b − a). */
export function diffMonths(a: MonthKey, b: MonthKey): number {
  return toIndex(b) - toIndex(a)
}

export function currentMonthKey(): MonthKey {
  const d = new Date()
  return toKey(d.getFullYear(), d.getMonth() + 1)
}

/** Today as YYYY-MM-DD. */
export function todayKey(): string {
  const d = new Date()
  return `${currentMonthKey()}-${String(d.getDate()).padStart(2, '0')}`
}

/** '2027-01-25' → '25 Jan 2027' */
export const dayLabel = (day: string) => `${Number(day.slice(8))} ${monthLabel(day.slice(0, 7))}`

export function monthLabel(k: MonthKey, long = false): string {
  const [y, m] = k.split('-').map(Number)
  const name = long
    ? new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'long' })
    : NAMES[m - 1]
  return `${name} ${y}`
}

/** Inclusive list of months from `from` to `to`. */
export function monthRange(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = []
  for (let i = toIndex(from); i <= toIndex(to); i++) out.push(fromIndex(i))
  return out
}
