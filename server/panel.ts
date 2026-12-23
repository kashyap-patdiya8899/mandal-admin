import { handleAs, json, readBody, respond } from '../shared/server/app'
import { allowAttempt, checkPassword, DUMMY_HASH } from '../shared/server/auth'
import type { Db } from '../shared/server/db'
import { createAllLogins } from '../shared/server/logins'
import { createMandal } from '../shared/server/mandals'
import { HttpError, int, memberName, month, password, text, username } from '../shared/server/validate'
import { randomPassword } from '../shared/src/lib/password'
import type { User } from '../shared/src/lib/types'
import { currentAdmin, endSession, saveSuperAdmin, startSession } from './platform'

/** Handle one request to the panel. `path` is the part after /api, e.g. "/m/2/data". */
export const handlePanel = (db: Db, req: Request, path: string) => respond(() => route(db, req, path))

async function route(db: Db, req: Request, path: string): Promise<Response> {
  const parts = path.split('/').filter(Boolean)
  const key = `${req.method} ${parts.join('/')}`

  if (key === 'POST login') return login(db, req, await readBody(req))
  if (key === 'POST logout') {
    await readBody(req) // refuses other websites
    return json({ ok: true }, 200, { 'set-cookie': await endSession(db, req) })
  }

  const admin = await currentAdmin(db, req)
  if (!admin) throw new HttpError(401, 'Please log in')

  // Everything about one mandal: /m/<mandal id>/<the members' app API>
  if (parts[0] === 'm') {
    const mandalId = int(Number(parts[1]), 'mandal', 1, 2_147_483_647)
    if (!(await db.query('select 1 from mandals where id = $1', [mandalId])).rows.length) throw new HttpError(404, 'This mandal does not exist')
    const user: User = { id: 0, mandalId, username: admin.username, name: admin.name, role: 'admin', active: true, accountIds: [] }
    if (parts.length === 3 && req.method === 'POST' && parts[2] === 'logins') {
      await readBody(req)
      return json({ created: await createAllLogins(db, mandalId, randomPassword) })
    }
    return handleAs(db, user, req, parts.slice(2).join('/'))
  }

  switch (key) {
    case 'GET me':
      return json({ admin })
    case 'GET mandals':
      return json({ mandals: await listMandals(db) })
    case 'POST mandals': {
      const body = await readBody(req)
      const owner = memberName(body.owner)
      return json(
        await createMandal(db, {
          owner,
          mandalName: text(body.mandalName, 'mandal name', 60),
          startMonth: month(body.startMonth, 'start month'),
          monthlySaving: int(body.monthlySaving, 'monthly saving', 1, 100_000_000),
          usernameStart: body.usernameStart ? text(body.usernameStart, 'start of the usernames', 20) : undefined,
          onlyAdmin: true,
          password: randomPassword,
        }),
      )
    }
    case 'POST password': {
      const body = await readBody(req)
      const next = password(body.next)
      if (!(await allowAttempt(db, `panel-password:${admin.id}`, 10))) throw new HttpError(429, 'Too many tries. Wait 15 minutes.')
      const { rows } = await db.query('select password_hash from platform_admins where id = $1', [admin.id])
      if (typeof body.current !== 'string' || !(await checkPassword(body.current, rows[0].password_hash)))
        throw new HttpError(400, 'Current password is wrong')
      await saveSuperAdmin(db, admin.username, admin.name, next)
      return json({ ok: true }, 200, { 'set-cookie': await startSession(db, req, admin.id) })
    }
  }
  throw new HttpError(404, 'Not found')
}

async function login(db: Db, req: Request, body: Record<string, unknown>) {
  const name = typeof body.username === 'string' ? body.username.trim().toLowerCase().slice(0, 60) : ''
  const pass = typeof body.password === 'string' ? body.password.slice(0, 200) : ''
  const ip = req.headers.get('x-real-ip') ?? 'local'
  const attempts = `panel:${name}:${ip}`
  if (!(await allowAttempt(db, `panel-ip:${ip}`, 30)) || !(await allowAttempt(db, attempts, 8)))
    throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.')
  const { rows } = await db.query('select id, username, name, password_hash from platform_admins where username = $1', [name])
  const ok = await checkPassword(pass, rows[0]?.password_hash ?? DUMMY_HASH)
  if (!rows[0] || !ok) throw new HttpError(401, 'Wrong username or password')
  await db.query('delete from login_attempts where key = $1', [attempts])
  const { password_hash: _, ...admin } = rows[0]
  return json({ admin }, 200, { 'set-cookie': await startSession(db, req, admin.id) })
}

export interface MandalRow {
  id: number
  name: string
  owner: string | null
  startMonth: string
  monthlySaving: number
  accounts: number
  logins: number
  savings: number
  emiReceived: number
  cashGiven: number
  /** All loans, as the amount to repay. */
  loaned: number
  activeLoans: number
  /** Payments entered by members that nobody has confirmed. */
  toConfirm: number
}

/** Every mandal with its totals. Cash in hand = savings + EMIs received − cash given. */
export async function listMandals(db: Db): Promise<MandalRow[]> {
  const { rows } = await db.query(
    `select m.id, m.settings->>'mandalName' as name, m.settings->>'startMonth' as "startMonth", (m.settings->>'monthlySaving')::int as "monthlySaving",
       (select person from accounts x where x.mandal_id = m.id and x.is_owner order by x.id limit 1) as owner,
       (select count(*) from accounts x where x.mandal_id = m.id)::int as accounts,
       (select count(*) from users x where x.mandal_id = m.id and x.active)::int as logins,
       (select coalesce(sum(amount), 0) from savings x where x.mandal_id = m.id)::float8 as savings,
       (select coalesce(sum(amount), 0) from emi_paid x where x.mandal_id = m.id)::float8 as "emiReceived",
       (select coalesce(sum(disbursed), 0) from loans x where x.mandal_id = m.id)::float8 as "cashGiven",
       (select coalesce(sum(amount), 0) from loans x where x.mandal_id = m.id)::float8 as loaned,
       (select count(*) from loans l where l.mandal_id = m.id and l.amount >
          (select coalesce(sum(amount), 0) from emi_paid e where e.mandal_id = l.mandal_id and e.loan_id = l.id))::int as "activeLoans",
       (select count(*) from savings x where x.mandal_id = m.id and x.claimed > 0)::int
         + (select count(*) from emi_paid x where x.mandal_id = m.id and x.claimed > 0)::int as "toConfirm"
     from mandals m order by m.id`,
  )
  return rows
}
