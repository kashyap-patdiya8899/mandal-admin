// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import type { Role, Settings } from '../src/lib/types'
import { hashPassword } from './auth'
import type { Db } from './db'
import { usernameFor } from './logins'
import { HttpError } from './validate'

export interface NewMandal {
  mandalName: string
  /** The owner's name, also used to make the usernames. */
  owner: string
  /** What the usernames start with, when the owner's name is taken or not in English letters. */
  usernameStart?: string
  /** Only the admin login, linked to the owner's account, and no sample member. */
  onlyAdmin?: boolean
  startMonth: string
  monthlySaving: number
  password: (username: string) => string
}

export interface NewLogin {
  role: Role
  username: string
  password: string
}

/** Create an empty mandal with the owner's account and its logins: admin only, or admin, owner and one sample member. */
export async function createMandal(db: Db, m: NewMandal): Promise<{ mandalId: number; logins: NewLogin[] }> {
  const base = usernameFor(m.usernameStart ?? m.owner)
  if (base.length < 3) throw new HttpError(400, 'Usernames need at least 3 English letters. Enter what they should start with.')
  const settings: Settings = {
    mandalName: m.mandalName,
    startMonth: m.startMonth,
    monthlySaving: m.monthlySaving,
    defaultDeductionPct: 10,
    defaultTenure: 10,
    loanRules: [],
  }
  const people = [
    { role: 'admin', username: `${base}-admin`, name: `${m.owner} Admin`, accountId: 1 },
    { role: 'owner', username: `${base}-owner`, name: m.owner, accountId: 1 },
    { role: 'member', username: `${base}-member`, name: 'Member', accountId: 2 },
  ].filter((p) => !m.onlyAdmin || p.role === 'admin') as { role: Role; username: string; name: string; accountId: number }[]
  return db.tx(async (t) => {
    const used = await t.query('select username from users where username = any($1::text[])', [people.map((p) => p.username)])
    if (used.rows.length) throw new HttpError(409, `The username "${used.rows[0].username}" is already used. Choose a different start for the usernames.`)
    const mandalId = (await t.query('insert into mandals (settings) values ($1::jsonb) returning id', [JSON.stringify(settings)])).rows[0].id
    await t.query(
      'insert into accounts (mandal_id, id, person, label, is_owner) values ($1, 1, $2, $2, true)',
      [mandalId, m.owner],
    )
    if (!m.onlyAdmin) await t.query(`insert into accounts (mandal_id, id, person, label) values ($1, 2, 'Member', 'Member')`, [mandalId])
    const logins: NewLogin[] = []
    for (const p of people) {
      const password = m.password(p.username)
      const { rows } = await t.query(
        'insert into users (mandal_id, username, name, role, password_hash) values ($1, $2, $3, $4, $5) returning id',
        [mandalId, p.username, p.name, p.role, await hashPassword(password)],
      )
      await t.query('insert into user_accounts (user_id, mandal_id, account_id) values ($1, $2, $3)', [rows[0].id, mandalId, p.accountId])
      logins.push({ role: p.role, username: p.username, password })
    }
    return { mandalId, logins }
  })
}

export interface AdminLogin {
  mandal: string
  username: string
  accounts: string
  /** Only when it was changed; otherwise the old one still works. */
  password?: string
}

/**
 * Give each mandal's admin login the name "<owner>-admin" and link it to the owner's own accounts, so that one login
 * shows both the whole mandal and the owner's own savings. A login that gets a new name also gets a new password.
 * Running it again changes nothing.
 */
export async function setUpAdmins(db: Db, newPassword: (username: string) => string): Promise<AdminLogin[]> {
  return db.tx(async (t) => {
    const out: AdminLogin[] = []
    const mandals = await t.query(`select id, settings->>'mandalName' as name from mandals order by id for update`)
    for (const { id: mandalId, name: mandal } of mandals.rows) {
      const owned = (await t.query('select id, person, label from accounts where mandal_id = $1 and is_owner order by id', [mandalId])).rows
      if (!owned.length) continue
      const username = `${usernameFor(owned[0].person)}-admin`
      const admins = (await t.query(`select id, username from users where mandal_id = $1 and role = 'admin' order by active desc, id`, [mandalId])).rows
      const admin = admins.find((u) => u.username === username) ?? admins[0]
      if (!admin) continue

      const login: AdminLogin = { mandal, username, accounts: owned.map((a) => a.label).join(', ') }
      // A name like "ram-admin", chosen when the mandal was created, is fine too.
      if (admin.username.endsWith('-admin')) login.username = admin.username
      else {
        if ((await t.query('select 1 from users where username = $1', [username])).rows.length)
          throw new Error(`The username "${username}" is already used by someone else. Nothing was changed.`)
        login.password = newPassword(username)
        await t.query('update users set username = $2, name = $3, password_hash = $4, active = true where id = $1', [
          admin.id,
          username,
          `${owned[0].person} Admin`,
          await hashPassword(login.password),
        ])
        await t.query('delete from sessions where user_id = $1', [admin.id])
      }
      await t.query(
        `insert into user_accounts (user_id, mandal_id, account_id)
         select $1, mandal_id, id from accounts where mandal_id = $2 and is_owner on conflict do nothing`,
        [admin.id, mandalId],
      )
      out.push(login)
    }
    return out
  })
}
