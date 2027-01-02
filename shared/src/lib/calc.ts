// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import type { AppData, Loan, MonthKey, Settings } from './types'
import { addMonths, currentMonthKey, diffMonths, monthRange, todayKey } from './months'

export const rupee = (n: number) =>
  '₹' + Math.round(n).toLocaleString('en-IN')

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)

const savingsIn = (d: AppData, month: MonthKey) => sum(Object.values(d.savings[month] ?? {}).map((p) => p.amount))

/** Months whose instalment is due for this loan. */
export function loanSchedule(l: Loan): MonthKey[] {
  return Array.from({ length: l.tenure }, (_, i) => addMonths(l.firstEmiMonth, i))
}

/** Kept-back % and number of EMIs the owner's rules give for this amount. */
export function loanTerms(s: Settings, amount: number): { deductionPct: number; tenure: number; reducing: boolean } {
  const rule = s.loanRules.find((r) => amount >= r.minAmount && (r.maxAmount === null || amount <= r.maxAmount))
  return { deductionPct: rule?.deductionPct ?? s.defaultDeductionPct, tenure: rule?.tenure ?? s.defaultTenure, reducing: !!s.reducing }
}

/** What is kept back for a loan of this length, or undefined when the mandal does not offer it. */
export const periodPct = (s: Settings, months: number) => s.loanPeriods?.find((p) => p.months === months)?.deductionPct

/** EMI to the nearest rupee, as mandals with loan periods count it: 1,00,000 in 15 EMIs → 6,667. */
export function nearestEmi(amount: number, tenure: number) {
  const emi = Math.round(amount / tenure)
  return emi * (tenure - 1) < amount ? emi : Math.floor(amount / tenure)
}

/** Penalty for paying what is due in `month` on the day `on`. */
export function penaltyFor(s: Settings, kind: Claim['kind'], month: MonthKey, on: string = todayKey()): number {
  if (!s.penalty) return 0
  const due = `${month}-${String(s.penalty.dueDay).padStart(2, '0')}`
  const days = Math.round((Date.parse(on) - Date.parse(due)) / 86_400_000)
  return Math.max(0, days) * (kind === 'saving' ? s.penalty.savingPerDay : s.penalty.emiPerDay)
}

/** Penalty that would come on top if these unpaid months were paid today. */
export const penaltyNow = (d: AppData, kind: Claim['kind'], months: MonthKey[]) => sum(months.map((m) => penaltyFor(d.settings, kind, m)))

/** Penalties received for what was due in `month`. */
function penaltyIn(d: AppData, month: MonthKey): number {
  const paid = [...Object.values(d.savings[month] ?? {}), ...d.loans.flatMap((l) => d.emiPaid[l.id]?.[month] ?? [])]
  return (d.settings.oldPenalties?.[month] ?? 0) + sum(paid.map((p) => p.penalty ?? 0))
}

/** Cash handed over and monthly EMI. The EMI is rounded down; the last one collects the difference. */
export function loanFigures(amount: number, deductionPct: number, tenure: number, reducing = false) {
  return {
    disbursed: reducing ? amount : amount - Math.round((amount * deductionPct) / 100),
    emi: Math.floor(amount / tenure),
  }
}

type Terms = Pick<Loan, 'amount' | 'emi' | 'tenure' | 'deductionPct' | 'reducing'>

/** Interest in the instalment number `i` (from 0): a month's percent of what is still owed before it. */
const interestAt = (l: Terms, i: number) => (l.reducing ? Math.round(((l.amount - l.emi * i) * l.deductionPct) / 100) : 0)

/** The loan part of an instalment; the last one takes whatever rounding left over. */
const principalAt = (l: Terms, i: number) => (i === l.tenure - 1 ? l.amount - l.emi * (l.tenure - 1) : l.emi)

/** Interest due in `month` on top of the loan part. 0 when the interest was kept back at the start. */
export const emiInterest = (l: Loan, month: MonthKey) => interestAt(l, diffMonths(l.firstEmiMonth, month))

/** Instalment due in `month`, with its interest. */
export function emiAmount(l: Loan, month: MonthKey): number {
  const i = diffMonths(l.firstEmiMonth, month)
  return principalAt(l, i) + interestAt(l, i)
}

/** All interest of a loan, when it is paid on time. */
export const loanInterest = (l: Terms & Pick<Loan, 'disbursed'>) =>
  l.amount - l.disbursed + sum(Array.from({ length: l.tenure }, (_, i) => interestAt(l, i)))

/** What a new loan would look like. */
export function loanPreview(amount: number, deductionPct: number, tenure: number, reducing: boolean) {
  const l = { amount, deductionPct, tenure, reducing, ...loanFigures(amount, deductionPct, tenure, reducing) }
  const at = (i: number) => principalAt(l, i) + interestAt(l, i)
  return { disbursed: l.disbursed, emi: l.emi, interest: loanInterest(l), first: at(0), last: at(tenure - 1) }
}

export function emiReceived(d: AppData, l: Loan, month: MonthKey): number {
  return d.emiPaid[l.id]?.[month]?.amount ?? 0
}

export function savingReceived(d: AppData, accountId: number, month: MonthKey): number {
  return d.savings[month]?.[accountId]?.amount ?? 0
}

/** Months whose instalment is fully paid. */
export function loanPaidMonths(d: AppData, l: Loan): MonthKey[] {
  return loanSchedule(l).filter((m) => isEmiPaid(d, l, m))
}

export function loanCollected(d: AppData, l: Loan): number {
  return sum(Object.values(d.emiPaid[l.id] ?? {}).map((p) => p.amount))
}

/** The part of a month's payment that is interest. A part payment covers the interest first. */
const interestReceived = (d: AppData, l: Loan, month: MonthKey) => Math.min(emiReceived(d, l, month), emiInterest(l, month))

/** Loan still owed, without interest of the months to come. */
export function loanRemaining(d: AppData, l: Loan): number {
  const interest = sum(Object.keys(d.emiPaid[l.id] ?? {}).map((m) => interestReceived(d, l, m)))
  return Math.max(0, l.amount - (loanCollected(d, l) - interest))
}

/** Number of instalments still to be paid. */
export function emisLeft(d: AppData, l: Loan): number {
  return l.tenure - loanPaidMonths(d, l).length
}

export function loanIsClosed(d: AppData, l: Loan): boolean {
  return loanRemaining(d, l) === 0
}

/** Instalments due before `month` that have not been fully received. */
export function loanOverdue(d: AppData, l: Loan, month: MonthKey = currentMonthKey()): MonthKey[] {
  return loanSchedule(l).filter((m) => m < month && !isEmiPaid(d, l, m))
}

export function loansDueIn(d: AppData, month: MonthKey): Loan[] {
  return d.loans.filter((l) => loanSchedule(l).includes(month))
}

/** Still to be paid on the given instalments. */
export function emiShort(d: AppData, l: Loan, months: MonthKey[]): number {
  return sum(months.map((m) => emiAmount(l, m) - emiReceived(d, l, m)))
}

export function isEmiPaid(d: AppData, l: Loan, month: MonthKey): boolean {
  return emiReceived(d, l, month) >= emiAmount(l, month)
}

export function isSavingPaid(d: AppData, accountId: number, month: MonthKey): boolean {
  return savingReceived(d, accountId, month) >= d.settings.monthlySaving
}

/** Last month the mandal tracks: the current month (never before the start month). */
export function lastMonth(d: AppData): MonthKey {
  const cur = currentMonthKey()
  return cur < d.settings.startMonth ? d.settings.startMonth : cur
}

export function monthNumber(d: AppData, month: MonthKey): number {
  return diffMonths(d.settings.startMonth, month) + 1
}

export function accountSavingsMonths(d: AppData, accountId: number): MonthKey[] {
  return monthRange(d.settings.startMonth, lastMonth(d)).filter((m) => isSavingPaid(d, accountId, m))
}

export function accountSavingsTotal(d: AppData, accountId: number): number {
  return sum(Object.values(d.savings).map((m) => m[accountId]?.amount ?? 0))
}

/** Still to be paid on the given months' savings. */
export function savingShort(d: AppData, accountId: number, months: MonthKey[]): number {
  return sum(months.map((m) => d.settings.monthlySaving - savingReceived(d, accountId, m)))
}

export interface Claim {
  kind: 'saving' | 'emi'
  /** Account id for a saving, loan id for an EMI. */
  id: number | string
  accountId: number
  month: MonthKey
  claimed: number
  due: number
  /** Comes on top of `claimed`. */
  penalty: number
}

/** Payments members entered that the owner has not confirmed, oldest month first. */
export function openClaims(d: AppData): Claim[] {
  const out: Claim[] = []
  for (const [month, byAccount] of Object.entries(d.savings))
    for (const [id, p] of Object.entries(byAccount))
      if (p.claimed) out.push({ kind: 'saving', id: Number(id), accountId: Number(id), month, claimed: p.claimed, due: d.settings.monthlySaving, penalty: p.penalty ?? 0 })
  for (const l of d.loans)
    for (const [month, p] of Object.entries(d.emiPaid[l.id] ?? {}))
      if (p.claimed) out.push({ kind: 'emi', id: l.id, accountId: l.accountId, month, claimed: p.claimed, due: emiAmount(l, month), penalty: p.penalty ?? 0 })
  return out.sort((a, b) => a.month.localeCompare(b.month) || a.accountId - b.accountId)
}

/** Months before the current one whose saving the account has not fully paid. */
export function accountMissedMonths(d: AppData, accountId: number): MonthKey[] {
  const cur = lastMonth(d)
  return monthRange(d.settings.startMonth, addMonths(cur, -1)).filter((m) => !isSavingPaid(d, accountId, m))
}

export interface Stats {
  savingsCollected: number
  emiCollected: number
  disbursed: number
  interestEarned: number
  penalties: number
  cashInHand: number
  outstanding: number
  fundValue: number
  perAccount: number
  activeLoans: number
  closedLoans: number
}

/** Every month that can have a penalty. */
const penaltyMonths = (d: AppData): MonthKey[] => [
  ...new Set([...Object.keys(d.savings), ...Object.keys(d.settings.oldPenalties ?? {}), ...d.loans.flatMap((l) => Object.keys(d.emiPaid[l.id] ?? {}))]),
]

/** Everything received less everything given; from the opening balance on, if there is one. */
function cashNow(d: AppData): number {
  const { month: from, cash } = d.settings.opening ?? { month: '', cash: 0 }
  const months = Object.keys(d.savings).filter((m) => m >= from)
  const penalties = sum(penaltyMonths(d).filter((m) => m >= from).map((m) => penaltyIn(d, m)))
  const emis = d.loans.flatMap((l) => Object.entries(d.emiPaid[l.id] ?? {})).filter(([m]) => m >= from)
  return cash + penalties + sum(months.map((m) => savingsIn(d, m))) + sum(emis.map(([, p]) => p.amount))
    - sum(d.loans.filter((l) => l.givenMonth >= from).map((l) => l.disbursed))
}

export function computeStats(d: AppData): Stats {
  const savingsCollected = sum(Object.keys(d.savings).map((m) => savingsIn(d, m)))
  let emiCollected = 0
  let disbursed = 0
  let outstanding = 0
  let activeLoans = 0
  for (const l of d.loans) {
    emiCollected += loanCollected(d, l)
    disbursed += l.disbursed
    const rem = loanRemaining(d, l)
    outstanding += rem
    if (rem > 0) activeLoans++
  }
  const cashInHand = cashNow(d)
  const fundValue = cashInHand + outstanding
  const penalties = sum(penaltyMonths(d).map((m) => penaltyIn(d, m)))
  return {
    savingsCollected,
    emiCollected,
    disbursed,
    // Whatever the fund holds beyond the members' own savings and the penalties.
    interestEarned: fundValue - savingsCollected - penalties,
    penalties,
    cashInHand,
    outstanding,
    fundValue,
    perAccount: d.accounts.length ? fundValue / d.accounts.length : 0,
    activeLoans,
    closedLoans: d.loans.length - activeLoans,
  }
}

export interface MonthSummary {
  month: MonthKey
  savingsPaid: number
  savingsAmount: number
  savingsExpected: number
  emiAmount: number
  emiExpected: number
  emiPaidCount: number
  emiDueCount: number
  disbursed: number
  penalty: number
}

export function monthSummary(d: AppData, month: MonthKey): MonthSummary {
  const savingsPaid = d.accounts.filter((a) => isSavingPaid(d, a.id, month)).length
  const due = loansDueIn(d, month)
  const paidLoans = due.filter((l) => isEmiPaid(d, l, month))
  return {
    month,
    savingsPaid,
    savingsAmount: savingsIn(d, month),
    savingsExpected: d.accounts.length * d.settings.monthlySaving,
    emiAmount: sum(due.map((l) => emiReceived(d, l, month))),
    emiExpected: due.reduce((s, l) => s + emiAmount(l, month), 0),
    emiPaidCount: paidLoans.length,
    emiDueCount: due.length,
    penalty: penaltyIn(d, month),
    disbursed: d.loans.filter((l) => l.givenMonth === month).reduce((s, l) => s + l.disbursed, 0),
  }
}

export interface CashBookRow {
  month: MonthKey
  savings: number
  /** Loan EMIs received, with interest. */
  emi: number
  /** The interest in `emi`. */
  interest: number
  penalty: number
  opening: number
  total: number
  disbursed: number
  closing: number
}

/** Month-by-month cash book, laid out like the paper register:
 *  savings + loan EMIs + last month's balance = total, − loans given = this month's balance. */
export function cashBook(d: AppData): CashBookRow[] {
  const rows: CashBookRow[] = []
  let opening = d.settings.opening?.cash ?? 0
  for (const month of monthRange(d.settings.opening?.month ?? d.settings.startMonth, lastMonth(d))) {
    const savings = savingsIn(d, month)
    const emi = sum(d.loans.map((l) => emiReceived(d, l, month)))
    const interest = sum(d.loans.map((l) => interestReceived(d, l, month)))
    const disbursed = d.loans.filter((l) => l.givenMonth === month).reduce((s, l) => s + l.disbursed, 0)
    const penalty = penaltyIn(d, month)
    const total = opening + savings + emi + penalty
    const closing = total - disbursed
    rows.push({ month, savings, emi, interest, penalty, opening, total, disbursed, closing })
    opening = closing
  }
  return rows
}
