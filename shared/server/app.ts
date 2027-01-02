// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import { randomUUID } from 'node:crypto'
import type { Loan, Payment, Settings, User } from '../src/lib/types'
import { emiAmount, loanFigures, loanSchedule, nearestEmi, penaltyFor, periodPct } from '../src/lib/calc'
import type { Db } from './db'
import * as auth from './auth'
import * as v from './validate'
import { insertLoan, readRegister, writeRegister } from './register'
import { createAllLogins } from './logins'
import { addMembers, deleteAccount, renameMember } from './members'

const { HttpError } = v

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } })

/** Handle one API request. `path` is the part after /api, e.g. "/loans/abc". */
export const handle = (db: Db, req: Request, path: string) => respond(() => route(db, req, path))

/**
 * The same API for someone who was already checked elsewhere (the admin panel's super admin).
 * `user` decides which mandal it works on. Has no login, logout or password change.
 */
export const handleAs = (db: Db, user: User, req: Request, path: string) =>
  respond(async () => {
    const { key, id } = parsePath(req, path)
    return act(db, user, key, id, await readBody(req))
  })

/** Turn errors into answers people can read. */
export async function respond(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    const code = (e as { code?: string }).code
    if (code === '23505') return json({ error: 'That name is already used' }, 409)
    if (code === '23503') return json({ error: 'That account or loan does not exist' }, 400)
    console.error(e)
    return json({ error: 'Something went wrong on the server. Please try again.' }, 500)
  }
}

function parsePath(req: Request, path: string) {
  const [resource, id, ...rest] = path.split('/').filter(Boolean)
  if (rest.length) throw new HttpError(404, 'Not found')
  return { key: `${req.method} ${resource}${id === undefined ? '' : '/:id'}`, id }
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  if (req.method === 'GET') return {}
  // Browsers always send Origin on these; refuse other websites.
  const origin = req.headers.get('origin')
  if (origin && new URL(origin).host !== req.headers.get('host')) throw new HttpError(403, 'Not allowed')
  const raw = await req.text()
  if (raw.length > 2_000_000) throw new HttpError(413, 'Too large')
  if (!raw) return {}
  try {
    return v.obj(JSON.parse(raw))
  } catch {
    throw new HttpError(400, 'Invalid request')
  }
}

async function route(db: Db, req: Request, path: string): Promise<Response> {
  const { key, id } = parsePath(req, path)
  const body = await readBody(req)

  if (key === 'POST login') return login(db, req, body)
  if (key === 'POST logout') {
    const token = auth.sessionToken(req)
    if (token) await auth.endSession(db, token)
    return json({ ok: true }, 200, { 'set-cookie': auth.clearCookie(req) })
  }

  const user = await auth.currentUser(db, req)
  if (!user) throw new HttpError(401, 'Please log in')
  if (key === 'POST password') {
    const next = v.password(body.next)
    if (!(await auth.allowAttempt(db, `password:${user.id}`, 10))) throw new HttpError(429, 'Too many tries. Wait 15 minutes.')
    const { rows } = await db.query('select password_hash from users where id = $1', [user.id])
    if (typeof body.current !== 'string' || !(await auth.checkPassword(body.current, rows[0].password_hash)))
      throw new HttpError(400, 'Current password is wrong')
    await setPassword(db, user.id, next)
    return json({ ok: true }, 200, { 'set-cookie': await auth.startSession(db, req, user.id) })
  }
  return act(db, user, key, id, body)
}

async function act(db: Db, user: User, key: string, id: string | undefined, body: Record<string, unknown>): Promise<Response> {
  // Every query below must be limited to this mandal.
  const mandalId = user.mandalId
  const state = async () => json({ user, data: await readRegister(db, user) })

  // Everyone who is logged in
  switch (key) {
    case 'GET data':
      return state()
    // A member enters what they paid. `amount` is their own unconfirmed part; 0 takes it back.
    case 'POST claim': {
      const p = await target(db, mandalId, body, user)
      if (p.month > currentMonth()) throw new HttpError(400, 'That month has not started yet')
      const claimed = v.int(body.amount, 'amount', 0, p.due)
      await db.tx(async (t) => {
        const confirmed = await lockPayment(t, p)
        if (confirmed + claimed > p.due) throw new HttpError(400, `Only ₹${p.due - confirmed} is left to pay here`)
        if (confirmed === p.due) return // settled with the owner, penalty included
        await savePayment(t, p, confirmed + claimed, claimed, today())
      })
      return state()
    }
  }

  // Owner and admin
  if (user.role === 'member') throw new HttpError(403, 'Only the owner can do this')
  switch (key) {
    case 'PUT savings': {
      const month = v.month(body.month)
      if (v.bool(body.paid, 'payment')) {
        const settings = await readSettings(db, mandalId)
        const paidOn = settings.penalty ? paidDay(body.paidOn) : null
        // Who had already paid in full keeps their own date and penalty.
        await db.query(
          `insert into savings (mandal_id, account_id, month, amount, penalty, paid_on)
           select mandal_id, id, $2, $3, $4, $5 from accounts where mandal_id = $1
           on conflict (mandal_id, account_id, month) do update set amount = excluded.amount, claimed = 0,
             penalty = case when savings.amount >= excluded.amount then savings.penalty else excluded.penalty end,
             paid_on = case when savings.amount >= excluded.amount then savings.paid_on else excluded.paid_on end`,
          [mandalId, month, settings.monthlySaving, paidOn ? penaltyFor(settings, 'saving', month, paidOn) : 0, paidOn],
        )
      } else await db.query('delete from savings where mandal_id = $1 and month = $2', [mandalId, month])
      return state()
    }
    // What was received in total for one saving or EMI. 0 removes it.
    case 'PUT payment': {
      const p = await target(db, mandalId, body)
      const amount = v.int(body.amount, `amount, up to ₹${p.due}`, 0, p.due)
      const paidOn = paidDay(body.paidOn)
      // The owner may let someone off a part of the penalty, or all of it.
      const most = penaltyFor(p.settings, p.kind, p.month, paidOn)
      const penalty = body.penalty === undefined ? most : v.int(body.penalty, `penalty, up to ₹${most}`, 0, most)
      await db.tx(async (t) => {
        await lockPayment(t, p)
        await savePayment(t, p, amount, 0, paidOn, penalty)
      })
      return state()
    }
    case 'POST review': {
      if (body.all === true) {
        await db.tx(async (t) => {
          await t.query('update savings set claimed = 0 where mandal_id = $1 and claimed > 0', [mandalId])
          await t.query('update emi_paid set claimed = 0 where mandal_id = $1 and claimed > 0', [mandalId])
        })
        return state()
      }
      const accept = v.bool(body.accept, 'answer')
      const p = await target(db, mandalId, body)
      await db.tx(async (t) => {
        const { rows } = await t.query(`select amount, claimed, penalty, paid_on from ${p.table} where ${WHERE(p)} for update`, keyOf(p))
        if (!rows[0]?.claimed) return // already answered, or taken back
        await savePayment(t, p, accept ? rows[0].amount : rows[0].amount - rows[0].claimed, 0, rows[0].paid_on ?? today(), rows[0].penalty)
      })
      return state()
    }
    case 'POST loans': {
      const amount = v.int(body.amount, 'loan amount', 1, 100_000_000)
      const settings = await readSettings(db, mandalId)
      const tenure = v.tenure(body.tenure)
      const fixedPct = periodPct(settings, tenure)
      if (settings.loanPeriods && fixedPct === undefined)
        throw new HttpError(400, `Loans here are for ${settings.loanPeriods.map((x) => x.months).join(', ')} months`)
      const deductionPct = fixedPct ?? v.pct(body.deductionPct)
      if (amount < tenure) throw new HttpError(400, 'Loan amount is too small for that many EMIs')
      const reducing = !!settings.reducing && !settings.loanPeriods
      const loan: Loan = {
        id: body.id === undefined ? randomUUID() : v.text(body.id, 'loan id', 60),
        accountId: v.int(body.accountId, 'account', 1, 100_000),
        amount,
        deductionPct,
        tenure,
        reducing: reducing || undefined,
        ...loanFigures(amount, deductionPct, tenure, reducing),
        ...(settings.loanPeriods && { emi: nearestEmi(amount, tenure) }),
        givenMonth: v.month(body.givenMonth),
        firstEmiMonth: v.month(body.firstEmiMonth, 'first EMI month'),
        note: body.note ? v.text(body.note, 'note', 300) : undefined,
        guarantor: v.guarantors(body.guarantor, body.guarantor2, settings.guarantorsNeeded ?? 1),
      }
      if (loan.firstEmiMonth < loan.givenMonth) throw new HttpError(400, 'First EMI cannot be before the loan')
      const before = body.paidBefore === undefined ? undefined : v.month(body.paidBefore)
      await db.tx((t) => insertLoan(t, mandalId, loan, before ? fullPayments(loan, before) : {}))
      return state()
    }
    case 'PATCH loans/:id': {
      const { rows } = await db.query(
        'update loans set account_id = $3, needs_check = false where mandal_id = $1 and id = $2 returning id',
        [mandalId, id, v.int(body.accountId, 'account', 1, 100_000)],
      )
      if (!rows[0]) throw new HttpError(404, 'This loan no longer exists')
      return state()
    }
    case 'DELETE loans/:id':
      await db.query('delete from loans where mandal_id = $1 and id = $2', [mandalId, id])
      return state()
    case 'PATCH settings': {
      const patch = v.settingsPatch(body)
      await db.tx(async (t) => {
        await t.query('select 1 from mandals where id = $1 for update', [mandalId])
        if (patch.startMonth !== undefined || patch.monthlySaving !== undefined) {
          const { rows } = await t.query(
            'select 1 where exists (select 1 from savings where mandal_id = $1) or exists (select 1 from loans where mandal_id = $1)',
            [mandalId],
          )
          if (rows.length) throw new HttpError(400, 'Start month and monthly saving cannot change after the first payment or loan')
        }
        await t.query('update mandals set settings = settings || $2::jsonb where id = $1', [mandalId, JSON.stringify(patch)])
      })
      return state()
    }
  }

  // Admin only
  if (user.role !== 'admin') throw new HttpError(403, 'Only the admin can do this')
  switch (key) {
    case 'POST accounts':
      await addMembers(db, mandalId, v.memberNames(body.names))
      return state()
    case 'PATCH accounts/:id':
      await renameMember(db, mandalId, v.int(Number(id), 'account', 1, 100_000), v.memberName(body.name))
      return state()
    case 'DELETE accounts/:id':
      await deleteAccount(db, mandalId, v.int(Number(id), 'account', 1, 100_000))
      return state()
    case 'GET users':
      return users(db, mandalId)
    case 'POST users': {
      const name = v.text(body.name, 'name', 60)
      const username = v.username(body.username)
      const role = v.role(body.role)
      const accounts = v.accountIds(body.accountIds)
      const hash = await auth.hashPassword(v.password(body.password))
      await db.tx(async (t) => {
        const { rows } = await t.query(
          'insert into users (mandal_id, username, name, role, password_hash) values ($1, $2, $3, $4, $5) on conflict do nothing returning id',
          [mandalId, username, name, role, hash],
        )
        if (!rows[0]) throw new HttpError(409, 'That username is already used')
        await linkAccounts(t, mandalId, rows[0].id, accounts)
      })
      return users(db, mandalId)
    }
    case 'POST logins': {
      const created = await createAllLogins(db, mandalId)
      return json({ ...(await (await users(db, mandalId)).json()), created: created.length })
    }
    case 'PATCH users/:id': {
      const userId = v.int(Number(id), 'login', 1, 2_147_483_647)
      const role = v.role(body.role)
      const active = v.bool(body.active, 'status')
      // Keeps at least one working admin.
      if (userId === user.id && (role !== 'admin' || !active)) throw new HttpError(400, 'You cannot remove your own admin access')
      const name = v.text(body.name, 'name', 60)
      const accounts = v.accountIds(body.accountIds)
      const newPassword = body.password === undefined ? undefined : v.password(body.password)
      await db.tx(async (t) => {
        const { rows } = await t.query(
          'update users set name = $2, role = $3, active = $4 where id = $1 and mandal_id = $5 returning id',
          [userId, name, role, active, mandalId],
        )
        if (!rows[0]) throw new HttpError(404, 'This login no longer exists')
        await linkAccounts(t, mandalId, userId, accounts)
        if (newPassword) await setPassword(t, userId, newPassword)
        if (!active) await t.query('delete from sessions where user_id = $1', [userId])
      })
      return users(db, mandalId)
    }
    case 'POST restore': {
      const data = v.backup(body)
      await db.tx((t) => writeRegister(t, mandalId, data))
      return state()
    }
  }
  throw new HttpError(404, 'Not found')
}

interface Target {
  mandalId: number
  settings: Settings
  kind: 'saving' | 'emi'
  table: 'savings' | 'emi_paid'
  column: 'account_id' | 'loan_id'
  id: number | string
  month: string
  due: number
}

/** The saving or EMI a request is about. With `member`, it must belong to them. */
async function target(db: Db, mandalId: number, body: Record<string, unknown>, member?: User): Promise<Target> {
  const month = v.month(body.month)
  const settings = await readSettings(db, mandalId)
  const mine = (accountId: number) => !member || member.accountIds.includes(accountId)
  if (body.kind === 'saving') {
    const id = v.int(body.id, 'account', 1, 100_000)
    const { rows } = await db.query('select 1 from accounts where mandal_id = $1 and id = $2', [mandalId, id])
    if (!rows[0] || !mine(id)) throw new HttpError(404, 'Account not found')
    if (month < settings.startMonth) throw new HttpError(400, 'The mandal had not started in that month')
    return { mandalId, settings, kind: 'saving', table: 'savings', column: 'account_id', id, month, due: settings.monthlySaving }
  }
  const id = v.text(body.id, 'loan')
  const { rows } = await db.query('select account_id, amount, deduction_pct, reducing, emi, tenure, first_emi_month, needs_check from loans where mandal_id = $1 and id = $2', [
    mandalId,
    id,
  ])
  const l = rows[0]
  if (!l || !mine(l.account_id) || (member?.role === 'member' && l.needs_check)) throw new HttpError(404, 'This loan no longer exists')
  const loan = {
    amount: l.amount, deductionPct: l.deduction_pct, reducing: l.reducing, emi: l.emi, tenure: l.tenure, firstEmiMonth: l.first_emi_month,
  } as Loan
  if (!loanSchedule(loan).includes(month)) throw new HttpError(400, 'This loan has no EMI in that month')
  return { mandalId, settings, kind: 'emi', table: 'emi_paid', column: 'loan_id', id, month, due: emiAmount(loan, month) }
}

const WHERE = (p: Target) => `mandal_id = $1 and ${p.column} = $2 and month = $3`
const keyOf = (p: Target) => [p.mandalId, p.id, p.month]

/** Hold this payment until the transaction ends, and return what the owner has confirmed of it. */
async function lockPayment(t: Db, p: Target): Promise<number> {
  await t.query('select pg_advisory_xact_lock(hashtext($1))', [`${p.table}:${keyOf(p).join(':')}`])
  const { rows } = await t.query(`select amount - claimed as confirmed from ${p.table} where ${WHERE(p)} for update`, keyOf(p))
  return rows[0]?.confirmed ?? 0
}

const readSettings = async (db: Db, mandalId: number): Promise<Settings> =>
  (await db.query('select settings from mandals where id = $1', [mandalId])).rows[0].settings

/** The day a payment was received: today, or an earlier one. */
function paidDay(x: unknown): string {
  const on = x === undefined ? today() : v.day(x, 'payment date')
  if (on > today()) throw new HttpError(400, 'The payment date is in the future')
  return on
}

/** The day and the penalty are kept only once the payment is complete, and only where the mandal has a penalty rule. */
async function savePayment(
  db: Db, p: Target, amount: number, claimed: number, paidOn: string, penalty = penaltyFor(p.settings, p.kind, p.month, paidOn),
) {
  const complete = !!p.settings.penalty && amount >= p.due
  if (amount === 0) await db.query(`delete from ${p.table} where ${WHERE(p)}`, keyOf(p))
  else
    await db.query(
      `insert into ${p.table} (mandal_id, ${p.column}, month, amount, claimed, penalty, paid_on) values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (mandal_id, ${p.column}, month) do update
         set amount = excluded.amount, claimed = excluded.claimed, penalty = excluded.penalty, paid_on = excluded.paid_on`,
      [...keyOf(p), amount, claimed, complete ? penalty : 0, complete ? paidOn : null],
    )
}

const fullPayments = (l: Loan, before: string): Record<string, Payment> =>
  Object.fromEntries(loanSchedule(l).filter((m) => m < before).map((m) => [m, { amount: emiAmount(l, m) }]))

/** Today in India, wherever the server runs. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const currentMonth = () => today().slice(0, 7)

async function login(db: Db, req: Request, body: Record<string, unknown>) {
  const name = typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 60) : ''
  const pass = typeof body.password === 'string' ? body.password.slice(0, 200) : ''
  const ip = req.headers.get('x-real-ip') ?? 'local'
  const allowed = (await auth.allowAttempt(db, `ip:${ip}`, 60)) && (await auth.allowAttempt(db, `login:${name}:${ip}`, 8))
  if (!allowed) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.')

  const { rows } = await db.query(
    `select ${auth.USER_COLUMNS}, u.password_hash from users u where u.username = $1 and u.active`,
    [name],
  )
  const ok = await auth.checkPassword(pass, rows[0]?.password_hash ?? auth.DUMMY_HASH)
  if (!rows[0] || !ok) throw new HttpError(401, 'Wrong username or password')
  const { password_hash: _, ...user } = rows[0]
  await db.query('delete from login_attempts where key = $1', [`login:${name}:${ip}`])
  const cookie = await auth.startSession(db, req, user.id)
  return json({ user, data: await readRegister(db, user as User) }, 200, { 'set-cookie': cookie })
}

async function users(db: Db, mandalId: number) {
  const { rows } = await db.query(`select ${auth.USER_COLUMNS} from users u where u.mandal_id = $1 order by u.name`, [mandalId])
  return json({ users: rows })
}

async function linkAccounts(db: Db, mandalId: number, userId: number, ids: number[]) {
  await db.query('delete from user_accounts where user_id = $1', [userId])
  await db.query('insert into user_accounts (user_id, mandal_id, account_id) select $1, $2, unnest($3::int[])', [userId, mandalId, ids])
}

/** Set a password and log that user out everywhere. */
async function setPassword(db: Db, userId: number, password: string) {
  await db.query('update users set password_hash = $2 where id = $1', [userId, await auth.hashPassword(password)])
  await db.query('delete from sessions where user_id = $1', [userId])
}
