// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import type { AppData, Loan, Payment, User } from '../src/lib/types'
import type { Db } from './db'

const payment = (r: { amount: number; claimed: number; penalty: number; paid_on: string | null }): Payment => ({
  amount: r.amount,
  claimed: r.claimed || undefined,
  ...(r.paid_on && { paidOn: r.paid_on }),
  ...(r.penalty && { penalty: r.penalty }),
})

const columns = (p: Payment) => ({ amount: p.amount, claimed: p.claimed ?? 0, penalty: p.penalty ?? 0, paid_on: p.paidOn ?? null })

/** The register as this user may see it. Members get only their own accounts. */
export async function readRegister(db: Db, user: User): Promise<AppData> {
  const all = user.role !== 'member'
  const own = [user.mandalId, all, user.accountIds]
  const [settings, accounts, savings, loanRows, emis] = await Promise.all([
    db.query('select settings from mandals where id = $1', [user.mandalId]),
    db.query('select * from accounts where mandal_id = $1 and ($2 or id = any($3::int[])) order by id', own),
    db.query('select month, account_id, amount, claimed, penalty, paid_on from savings where mandal_id = $1 and ($2 or account_id = any($3::int[])) order by month, account_id', own),
    db.query('select * from loans where mandal_id = $1 and ($2 or account_id = any($3::int[])) order by given_month, reg_no, id', own),
    db.query(
      `select e.loan_id, e.month, e.amount, e.claimed, e.penalty, e.paid_on from emi_paid e join loans l on l.mandal_id = e.mandal_id and l.id = e.loan_id
       where e.mandal_id = $1 and ($2 or l.account_id = any($3::int[])) order by e.month`,
      own,
    ),
  ])

  // A loan matched to an account by guess may be someone else's, so members don't see it yet.
  const visible = all ? loanRows.rows : loanRows.rows.filter((l) => !l.needs_check)
  const loans = visible.map(
    (l): Loan => ({
      id: l.id,
      accountId: l.account_id,
      amount: l.amount,
      deductionPct: l.deduction_pct,
      reducing: l.reducing || undefined,
      disbursed: l.disbursed,
      emi: l.emi,
      tenure: l.tenure,
      givenMonth: l.given_month,
      firstEmiMonth: l.first_emi_month,
      note: l.note ?? undefined,
      regNo: l.reg_no ?? undefined,
      borrowerName: l.borrower_name ?? undefined,
      guarantor: l.guarantor ?? undefined,
      needsCheck: l.needs_check || undefined,
    }),
  )

  const data: AppData = {
    version: 2,
    settings: settings.rows[0].settings,
    accounts: accounts.rows.map((a) => ({
      id: a.id,
      person: a.person,
      label: a.label,
      isOwner: a.is_owner || undefined,
    })),
    savings: {},
    loans,
    emiPaid: Object.fromEntries(loans.map((l) => [l.id, {}])),
  }
  for (const s of savings.rows) (data.savings[s.month] ??= {})[s.account_id] = payment(s)
  // Loans hidden above have no entry here.
  for (const e of emis.rows) if (data.emiPaid[e.loan_id]) data.emiPaid[e.loan_id][e.month] = payment(e)
  if (!all) data.unconfirmedLoans = loanRows.rows.length - visible.length
  return data
}

/** Replace one mandal's whole register (first setup, or restoring a backup). Logins are kept. */
export async function writeRegister(db: Db, mandalId: number, d: AppData) {
  await db.query('delete from loans where mandal_id = $1', [mandalId])
  await db.query('delete from savings where mandal_id = $1', [mandalId])
  await db.query('delete from accounts where mandal_id = $1 and not (id = any($2::int[]))', [mandalId, d.accounts.map((a) => a.id)])
  // Labels are unique: move the old ones aside so that swapped labels don't collide.
  await db.query(`update accounts set label = '~' || id where mandal_id = $1`, [mandalId])
  for (const a of d.accounts) {
    await db.query(
      `insert into accounts (mandal_id, id, person, label, is_owner) values ($1, $2, $3, $4, $5)
       on conflict (mandal_id, id) do update set person = excluded.person, label = excluded.label, is_owner = excluded.is_owner`,
      [mandalId, a.id, a.person, a.label, !!a.isOwner],
    )
  }
  const savings = Object.entries(d.savings).flatMap(([month, byAccount]) =>
    Object.entries(byAccount).map(([id, p]) => ({ account_id: Number(id), month, ...columns(p) })),
  )
  await db.query(
    `insert into savings (mandal_id, account_id, month, amount, claimed, penalty, paid_on)
     select $1, account_id, month, amount, claimed, penalty, paid_on
     from jsonb_to_recordset($2::jsonb) as x(account_id int, month text, amount int, claimed int, penalty int, paid_on text)`,
    [mandalId, JSON.stringify(savings)],
  )
  for (const l of d.loans) await insertLoan(db, mandalId, l, d.emiPaid[l.id] ?? {})
  await db.query('update mandals set settings = $2::jsonb where id = $1', [mandalId, JSON.stringify(d.settings)])
}

export async function insertLoan(db: Db, mandalId: number, l: Loan, paid: Record<string, Payment>) {
  await db.query(
    `insert into loans (mandal_id, id, account_id, amount, deduction_pct, disbursed, emi, tenure, given_month, first_emi_month,
       note, reg_no, borrower_name, guarantor, needs_check, reducing)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [mandalId, l.id, l.accountId, l.amount, l.deductionPct, l.disbursed, l.emi, l.tenure, l.givenMonth, l.firstEmiMonth,
      l.note ?? null, l.regNo ?? null, l.borrowerName ?? null, l.guarantor ?? null, !!l.needsCheck, !!l.reducing],
  )
  await db.query(
    `insert into emi_paid (mandal_id, loan_id, month, amount, claimed, penalty, paid_on)
     select $1, $2, month, amount, claimed, penalty, paid_on
     from jsonb_to_recordset($3::jsonb) as x(month text, amount int, claimed int, penalty int, paid_on text)`,
    [mandalId, l.id, JSON.stringify(Object.entries(paid).map(([month, p]) => ({ month, ...columns(p) })))],
  )
}
