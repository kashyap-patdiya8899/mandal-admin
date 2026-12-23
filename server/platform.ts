// Super admins: they manage every mandal, and are kept apart from the logins of the mandals themselves.
import { createHash, randomBytes } from 'node:crypto'
import { hashPassword } from '../shared/server/auth'
import type { Db } from '../shared/server/db'

const COOKIE = 'mandal_panel'
const SESSION_DAYS = 7

export interface SuperAdmin {
  id: number
  username: string
  name: string
}

/** Adds the panel's own two tables to the mandal database. Nothing else in it is changed. */
export async function ensurePlatform(db: Db) {
  await db.tx(async (t) => {
    await t.query('select pg_advisory_xact_lock(20261223)') // one server at a time
    await t.query(`create table if not exists platform_admins (
      id serial primary key,
      username text not null unique,
      name text not null,
      password_hash text not null,
      created_at timestamptz not null default now()
    )`)
    await t.query(`create table if not exists platform_sessions (
      token_hash text primary key,
      admin_id int not null references platform_admins on delete cascade,
      expires_at timestamptz not null
    )`)
  })
}

export async function saveSuperAdmin(db: Db, username: string, name: string, password: string) {
  const { rows } = await db.query(
    `insert into platform_admins (username, name, password_hash) values ($1, $2, $3)
     on conflict (username) do update set password_hash = excluded.password_hash returning id`,
    [username, name, await hashPassword(password)],
  )
  await db.query('delete from platform_sessions where admin_id = $1', [rows[0].id])
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

const tokenOf = (req: Request) => req.headers.get('cookie')?.match(new RegExp(`(?:^|; *)${COOKIE}=([^;]+)`))?.[1]

function cookie(req: Request, value: string, maxAge: number) {
  const https = (req.headers.get('x-forwarded-proto') ?? new URL(req.url).protocol).startsWith('https')
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${https ? '; Secure' : ''}`
}

/** Start a session and return its Set-Cookie value. Only a hash of the token is stored. */
export async function startSession(db: Db, req: Request, adminId: number) {
  const token = randomBytes(32).toString('hex')
  await db.query('delete from platform_sessions where expires_at < now()')
  await db.query(
    `insert into platform_sessions (token_hash, admin_id, expires_at) values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [sha256(token), adminId],
  )
  return cookie(req, token, SESSION_DAYS * 86400)
}

export async function endSession(db: Db, req: Request) {
  const token = tokenOf(req)
  if (token) await db.query('delete from platform_sessions where token_hash = $1', [sha256(token)])
  return cookie(req, '', 0)
}

export async function currentAdmin(db: Db, req: Request): Promise<SuperAdmin | undefined> {
  const token = tokenOf(req)
  if (!token) return undefined
  const { rows } = await db.query(
    `select a.id, a.username, a.name from platform_sessions s join platform_admins a on a.id = s.admin_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)],
  )
  return rows[0]
}
