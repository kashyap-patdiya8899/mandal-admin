// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
/** Month key in the form 'YYYY-MM', e.g. '2026-12'. Sorts correctly as a string. */
export type MonthKey = string

export interface Account {
  id: number
  /** Person who owns the account, e.g. "Kashyap". One person can hold several accounts. */
  person: string
  /** Display label, e.g. "Kashyap/1" or "Mayur". */
  label: string
  isOwner?: boolean
}

export interface Loan {
  id: string
  accountId: number
  /** Amount the member repays in total, e.g. 50,000. */
  amount: number
  /** Percent kept back when the loan is given, e.g. 10 → 5,000 kept on a 50,000 loan. With `reducing`: percent a month. */
  deductionPct: number
  /**
   * Nothing is kept back; each month the member pays `emi` plus interest on what was still owed.
   * 50,000 at 1% in 10 EMIs: 5,000 + 500, then 5,000 + 450, … and 5,000 + 50 last.
   */
  reducing?: boolean
  /** Cash actually handed over, e.g. 45,000. */
  disbursed: number
  /** Monthly instalment, e.g. 5,000. With `reducing`, the interest comes on top. */
  emi: number
  /** Number of instalments, e.g. 10. */
  tenure: number
  /** Month the loan was given. */
  givenMonth: MonthKey
  /** Month of the first instalment (normally the month after givenMonth). */
  firstEmiMonth: MonthKey
  note?: string
  /** Row number in the paper loan register. */
  regNo?: number
  /** Name as written in the paper register, e.g. "Kashyap Soni". */
  borrowerName?: string
  /** Guarantors (સાક્ષી), one or two: "Nitin Rathor, Jaysinh Zala". */
  guarantor?: string
  /** True when the account was guessed from the register name and still needs the admin to confirm. */
  needsCheck?: boolean
}

/** Terms for loans whose amount falls between minAmount and maxAmount (both included). */
export interface LoanRule {
  minAmount: number
  /** null = no upper limit. */
  maxAmount: number | null
  deductionPct: number
  tenure: number
}

/** A loan length the mandal offers, with what is kept back for it: 5 months → 5%, 10 months → 10%. */
export interface LoanPeriod {
  months: number
  deductionPct: number
}

/** A fixed amount for each day a payment is late. */
export interface PenaltyRule {
  /** Day of the month on which everything is due, 1–28. */
  dueDay: number
  savingPerDay: number
  /** For a loan EMI, whatever the size of the loan. */
  emiPerDay: number
}

export interface Settings {
  mandalName: string
  startMonth: MonthKey
  monthlySaving: number
  defaultDeductionPct: number
  defaultTenure: number
  /** Amount-based terms; the defaults above apply when none matches. */
  loanRules: LoanRule[]
  /** New loans are of the `reducing` kind, and every loan percentage above is a month's interest. */
  reducing?: boolean
  /** For a mandal that was already running: cash at the start of this month. The cash book begins here. */
  opening?: { month: MonthKey; cash: number }
  /** When set, every new loan has one of these lengths, and the percentage follows from it. */
  loanPeriods?: LoanPeriod[]
  penalty?: PenaltyRule
  /** How many guarantors a new loan must have. One when not set; a second can always be given. */
  guarantorsNeeded?: 1 | 2
  /** Penalties taken over from the paper register, where it does not say who paid them. */
  oldPenalties?: Record<MonthKey, number>
}

/** admin: everything, including logins. owner: whole register and loan rules. member: own accounts, read only. */
export type Role = 'admin' | 'owner' | 'member'

export interface User {
  id: number
  mandalId: number
  username: string
  name: string
  role: Role
  active: boolean
  accountIds: number[]
}

export interface Payment {
  /** Received in total for this month, including `claimed`. Less than what is due = part payment. */
  amount: number
  /** The part a member entered themselves and the owner has not confirmed yet. */
  claimed?: number
  /** Only with a penalty rule: the day it was paid in full, as YYYY-MM-DD, and the penalty received on top of `amount`. */
  paidOn?: string
  penalty?: number
}

export interface AppData {
  /** 1 (older backups) only recorded whether a month was paid; 2 records amounts. */
  version: 2
  settings: Settings
  accounts: Account[]
  /** Monthly saving received: month → account id → payment. */
  savings: Record<MonthKey, Record<number, Payment>>
  loans: Loan[]
  /** Instalments received, with interest for `reducing` loans: loan id → month → payment. */
  emiPaid: Record<string, Record<MonthKey, Payment>>
  /** Members only: loans on their accounts that are hidden until the admin confirms whose they are. */
  unconfirmedLoans?: number
}
