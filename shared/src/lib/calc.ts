// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import type { AppData, Loan, MonthKey, Settings } from './types'
import { addMonths, currentMonthKey, diffMonths, monthRange } from './months'

export const rupee = (n: number) =>
  '₹' + Math.round(n).toLocaleString('en-IN')

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0)

const savingsIn = (d: AppData, month: MonthKey) => sum(Object.values(d.savings[month] ?? {}).map((p) => p.amount))

/** Months whose instalment is due for this loan. */
export function loanSchedule(l: Loan): MonthKey[] {
  return Array.from({ length: l.tenure }, (_, i) => addMonths(l.firstEmiMonth, i))
}

/** Kept-back % and number of EMIs the owner's rules give for this amount. */
export function loanTerms(s: Settings, amount: number): { deductionPct: number; tenure: number } {
  const rule = s.loanRules.find((r) => amount >= r.minAmount && (r.maxAmount === null || amount <= r.maxAmount))
  return rule ?? { deductionPct: s.defaultDeductionPct, tenure: s.defaultTenure }
}

/** Cash handed over and monthly EMI. The EMI is rounded down; the last one collects the difference. */
export function loanFigures(amount: number, deductionPct: number, tenure: number) {
  return {
    disbursed: amount - Math.round((amount * deductionPct) / 100),
    emi: Math.floor(amount / tenure),
  }
}

/** Instalment due in `month`; the last one takes whatever rounding left over. */
export function emiAmount(l: Loan, month: MonthKey): number {
  const isLast = month === addMonths(l.firstEmiMonth, l.tenure - 1)
  return isLast ? l.amount - l.emi * (l.tenure - 1) : l.emi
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

export function loanRemaining(d: AppData, l: Loan): number {
  return Math.max(0, l.amount - loanCollected(d, l))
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
}

/** Payments members entered that the owner has not confirmed, oldest month first. */
export function openClaims(d: AppData): Claim[] {
  const out: Claim[] = []
  for (const [month, byAccount] of Object.entries(d.savings))
    for (const [id, p] of Object.entries(byAccount))
      if (p.claimed) out.push({ kind: 'saving', id: Number(id), accountId: Number(id), month, claimed: p.claimed, due: d.settings.monthlySaving })
  for (const l of d.loans)
    for (const [month, p] of Object.entries(d.emiPaid[l.id] ?? {}))
      if (p.claimed) out.push({ kind: 'emi', id: l.id, accountId: l.accountId, month, claimed: p.claimed, due: emiAmount(l, month) })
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
  cashInHand: number
  outstanding: number
  fundValue: number
  perAccount: number
  activeLoans: number
  closedLoans: number
}

export function computeStats(d: AppData): Stats {
  const savingsCollected = sum(Object.keys(d.savings).map((m) => savingsIn(d, m)))
  let emiCollected = 0
  let disbursed = 0
  let interestEarned = 0
  let outstanding = 0
  let activeLoans = 0
  for (const l of d.loans) {
    emiCollected += loanCollected(d, l)
    disbursed += l.disbursed
    interestEarned += l.amount - l.disbursed
    const rem = loanRemaining(d, l)
    outstanding += rem
    if (rem > 0) activeLoans++
  }
  const cashInHand = savingsCollected + emiCollected - disbursed
  const fundValue = cashInHand + outstanding
  return {
    savingsCollected,
    emiCollected,
    disbursed,
    interestEarned,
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
    disbursed: d.loans.filter((l) => l.givenMonth === month).reduce((s, l) => s + l.disbursed, 0),
  }
}

export interface CashBookRow {
  month: MonthKey
  savings: number
  emi: number
  opening: number
  total: number
  disbursed: number
  closing: number
}

/** Month-by-month cash book, laid out like the paper register:
 *  savings + loan EMIs + last month's balance = total, − loans given = this month's balance. */
export function cashBook(d: AppData): CashBookRow[] {
  const rows: CashBookRow[] = []
  let opening = 0
  for (const month of monthRange(d.settings.startMonth, lastMonth(d))) {
    const savings = savingsIn(d, month)
    const emi = sum(d.loans.map((l) => emiReceived(d, l, month)))
    const disbursed = d.loans.filter((l) => l.givenMonth === month).reduce((s, l) => s + l.disbursed, 0)
    const total = opening + savings + emi
    const closing = total - disbursed
    rows.push({ month, savings, emi, opening, total, disbursed, closing })
    opening = closing
  }
  return rows
}
