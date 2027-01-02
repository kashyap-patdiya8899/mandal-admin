// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import type { AppData, Loan, LoanPeriod, LoanRule, Payment, PenaltyRule, Role, Settings } from '../src/lib/types'
import { emiAmount, loanSchedule } from '../src/lib/calc'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Obj = Record<string, unknown>
const bad = (msg: string) => new HttpError(400, msg)

export function obj(v: unknown, what = 'request'): Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw bad(`Invalid ${what}`)
  return v as Obj
}

export function text(v: unknown, what: string, max = 100): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max) throw bad(`Enter a valid ${what}`)
  return v.trim()
}

const optText = (v: unknown, what: string) => (v === undefined || v === null || v === '' ? undefined : text(v, what, 300))

export function int(v: unknown, what: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw bad(`Enter a valid ${what}`)
  return v
}

export function bool(v: unknown, what: string): boolean {
  if (typeof v !== 'boolean') throw bad(`Invalid ${what}`)
  return v
}

export function month(v: unknown, what = 'month'): string {
  if (typeof v !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(v)) throw bad(`Enter a valid ${what}`)
  return v
}

/** A real day, as YYYY-MM-DD. */
export function day(v: unknown, what = 'date'): string {
  if (typeof v !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(v)) throw bad(`Enter a valid ${what}`)
  const d = new Date(`${v}T00:00:00Z`)
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad(`Enter a valid ${what}`)
  return v
}

export function list(v: unknown, what: string, max = 1000): unknown[] {
  if (!Array.isArray(v) || v.length > max) throw bad(`Invalid ${what}`)
  return v
}

export const accountIds = (v: unknown) => [...new Set(list(v, 'accounts').map((x) => int(x, 'account', 1, 100_000)))]

export function password(v: unknown): string {
  if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw bad('Password must be at least 8 characters')
  return v
}

export function username(v: unknown): string {
  const u = typeof v === 'string' ? v.trim().toLowerCase() : ''
  if (!/^[a-z0-9._-]{3,30}$/.test(u)) throw bad('Username must be 3–30 letters, numbers, dots or dashes')
  return u
}

export function role(v: unknown): Role {
  if (v !== 'admin' && v !== 'owner' && v !== 'member') throw bad('Choose a valid role')
  return v
}

const amount = (v: unknown, what: string) => int(v, what, 1, 100_000_000)

export function pct(v: unknown): number {
  if (typeof v !== 'number' || !(v >= 0 && v < 100)) throw bad('Interest must be from 0% to less than 100%')
  return v
}

export const tenure = (v: unknown) => int(v, 'number of EMIs', 1, 120)

export function loanRules(v: unknown): LoanRule[] {
  const rules = list(v, 'loan rules', 50)
    .map((r) => {
      const o = obj(r, 'loan rule')
      return {
        minAmount: int(o.minAmount, 'minimum amount', 0, 100_000_000),
        maxAmount: o.maxAmount === null ? null : amount(o.maxAmount, 'maximum amount'),
        deductionPct: pct(o.deductionPct),
        tenure: tenure(o.tenure),
      }
    })
    .sort((a, b) => a.minAmount - b.minAmount)
  rules.forEach((r, i) => {
    if (r.maxAmount !== null && r.maxAmount < r.minAmount) throw bad('In a loan rule, "to" must not be less than "from"')
    const next = rules[i + 1]
    if (next && (r.maxAmount === null || next.minAmount <= r.maxAmount)) throw bad('Two loan rules cover the same amount')
  })
  return rules
}

export function loanPeriods(v: unknown): LoanPeriod[] {
  const periods = list(v, 'loan periods', 20)
    .map((x) => {
      const o = obj(x, 'loan period')
      return { months: tenure(o.months), deductionPct: pct(o.deductionPct) }
    })
    .sort((a, b) => a.months - b.months)
  if (!periods.length) throw bad('Keep at least one loan period')
  if (new Set(periods.map((p) => p.months)).size !== periods.length) throw bad('The same loan period is there twice')
  return periods
}

const guarantorsNeeded = (v: unknown) => int(v, 'number of guarantors, 1 or 2', 1, 2) as 1 | 2

/** The guarantors of a new loan, as one text. The first is always needed. */
export function guarantors(first: unknown, second: unknown, needed: 1 | 2): string {
  const name = (x: unknown) => (typeof x === 'string' ? x.trim().replace(/\s+/g, ' ') : '')
  if (!name(first)) throw bad('Enter the first guarantor')
  if (needed === 2 && !name(second)) throw bad('Enter the second guarantor. This mandal needs two for every loan.')
  const names = [first, second].filter(name).map((x) => text(name(x), 'guarantor'))
  if (names.length === 2 && names[0].toLowerCase() === names[1].toLowerCase()) throw bad('The two guarantors must be different people')
  return names.join(', ')
}

export function penaltyRule(v: unknown): PenaltyRule {
  const o = obj(v, 'penalty')
  return {
    dueDay: int(o.dueDay, 'due day, from 1 to 28', 1, 28),
    savingPerDay: int(o.savingPerDay, 'penalty a day for the monthly EMI', 0, 100_000),
    emiPerDay: int(o.emiPerDay, 'penalty a day for the loan EMI', 0, 100_000),
  }
}

/** A person's name. "/" is kept for numbering their accounts, as in "Kirit/2". */
export function memberName(v: unknown): string {
  const name = text(v, 'member name', 40).replace(/\s+/g, ' ')
  if (name.includes('/')) throw bad('A member name cannot contain "/"')
  return name
}

export function memberNames(v: unknown): string[] {
  const names = list(v, 'member names', 500).map(memberName)
  if (!names.length) throw bad('Enter at least one name')
  return names
}

/** The settings the owner may change. Start month and monthly saving only before any payment (see app.ts). */
export function settingsPatch(o: Obj): Partial<Settings> {
  const out: Partial<Settings> = {}
  if (o.mandalName !== undefined) out.mandalName = text(o.mandalName, 'mandal name', 60)
  if (o.startMonth !== undefined) out.startMonth = month(o.startMonth, 'start month')
  if (o.monthlySaving !== undefined) out.monthlySaving = amount(o.monthlySaving, 'monthly saving')
  if (o.defaultDeductionPct !== undefined) out.defaultDeductionPct = pct(o.defaultDeductionPct)
  if (o.defaultTenure !== undefined) out.defaultTenure = tenure(o.defaultTenure)
  if (o.loanRules !== undefined) out.loanRules = loanRules(o.loanRules)
  if (o.loanPeriods !== undefined) out.loanPeriods = loanPeriods(o.loanPeriods)
  if (o.guarantorsNeeded !== undefined) out.guarantorsNeeded = guarantorsNeeded(o.guarantorsNeeded)
  if (o.penalty !== undefined) out.penalty = penaltyRule(o.penalty)
  if (o.reducing !== undefined) out.reducing = bool(o.reducing, 'kind of interest')
  return out
}

function payment(v: unknown, due: number): Payment {
  const p = obj(v, 'payment')
  const amount = int(p.amount, 'payment', 1, due)
  return {
    amount,
    claimed: p.claimed === undefined ? undefined : int(p.claimed, 'payment', 1, amount),
    ...(p.paidOn !== undefined && { paidOn: day(p.paidOn) }),
    ...(p.penalty !== undefined && { penalty: int(p.penalty, 'penalty', 1, 100_000_000) }),
  }
}

/** Check a backup file completely before it replaces the register. */
export function backup(v: unknown): AppData {
  const o = obj(v, 'backup')
  if (o.version !== 1 && o.version !== 2) throw bad('That file is not a mandal backup')
  const s = obj(o.settings, 'backup settings')
  const accounts = list(o.accounts, 'accounts').map((x) => {
    const a = obj(x, 'account')
    return {
      id: int(a.id, 'account number', 1, 100_000),
      person: text(a.person, 'person'),
      label: text(a.label, 'account name'),
      isOwner: a.isOwner === true || undefined,
    }
  })
  const ids = new Set(accounts.map((a) => a.id))
  if (!accounts.length || ids.size !== accounts.length || new Set(accounts.map((a) => a.label)).size !== accounts.length)
    throw bad('The backup has missing or repeated accounts')
  const known = (id: unknown) => {
    if (!ids.has(id as number)) throw bad('The backup refers to an unknown account')
    return id as number
  }

  const monthlySaving = amount(s.monthlySaving, 'monthly saving')
  const savings: AppData['savings'] = {}
  for (const [m, paid] of Object.entries(obj(o.savings, 'savings'))) {
    // Version 1 lists the accounts that paid in full.
    savings[month(m)] = Object.fromEntries(
      o.version === 1
        ? list(paid, 'savings').map((id) => [known(id), { amount: monthlySaving }])
        : Object.entries(obj(paid, 'savings')).map(([id, p]) => [known(Number(id)), payment(p, monthlySaving)]),
    )
  }

  const paidIn = obj(o.emiPaid, 'EMI records')
  const emiPaid: AppData['emiPaid'] = {}
  const loans = list(o.loans, 'loans', 10_000).map((x): Loan => {
    const l = obj(x, 'loan')
    const loan: Loan = {
      id: text(l.id, 'loan id'),
      accountId: known(l.accountId),
      amount: amount(l.amount, 'loan amount'),
      deductionPct: pct(l.deductionPct),
      reducing: l.reducing === true || undefined,
      disbursed: int(l.disbursed, 'cash given', 0, 100_000_000),
      emi: int(l.emi, 'EMI', 1, 100_000_000),
      tenure: tenure(l.tenure),
      givenMonth: month(l.givenMonth),
      firstEmiMonth: month(l.firstEmiMonth),
      note: optText(l.note, 'note'),
      regNo: l.regNo === undefined ? undefined : int(l.regNo, 'register number', 1, 1_000_000),
      borrowerName: optText(l.borrowerName, 'borrower'),
      guarantor: optText(l.guarantor, 'guarantor'),
      needsCheck: l.needsCheck === true || undefined,
    }
    if (emiPaid[loan.id]) throw bad('The backup has the same loan twice')
    const schedule = new Set(loanSchedule(loan))
    const dueIn = (m: string) => {
      if (!schedule.has(m)) throw bad('The backup has an EMI outside its loan')
      return emiAmount(loan, m)
    }
    const paid = paidIn[loan.id]
    emiPaid[loan.id] = Object.fromEntries(
      o.version === 1
        ? list(paid ?? [], 'EMI records').map((m) => [m, { amount: dueIn(m as string) }])
        : Object.entries(obj(paid ?? {}, 'EMI records')).map(([m, p]) => [m, payment(p, dueIn(m))]),
    )
    return loan
  })

  const oldPenalties =
    s.oldPenalties === undefined
      ? undefined
      : Object.fromEntries(Object.entries(obj(s.oldPenalties, 'penalties')).map(([m, x]) => [month(m), int(x, 'penalty', 0, 100_000_000)]))
  const opening = s.opening === undefined ? undefined : obj(s.opening, 'opening balance')
  return {
    version: 2,
    settings: {
      mandalName: text(s.mandalName, 'mandal name', 60),
      startMonth: month(s.startMonth),
      monthlySaving,
      defaultDeductionPct: pct(s.defaultDeductionPct),
      defaultTenure: tenure(s.defaultTenure),
      loanRules: loanRules(s.loanRules ?? []), // older backups have none
      reducing: s.reducing === true || undefined,
      opening: opening && { month: month(opening.month), cash: int(opening.cash, 'opening balance', 0, 1_000_000_000) },
      loanPeriods: s.loanPeriods === undefined ? undefined : loanPeriods(s.loanPeriods),
      penalty: s.penalty === undefined ? undefined : penaltyRule(s.penalty),
      oldPenalties,
      guarantorsNeeded: s.guarantorsNeeded === undefined ? undefined : guarantorsNeeded(s.guarantorsNeeded),
    },
    accounts,
    savings,
    loans,
    emiPaid,
  }
}
