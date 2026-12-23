// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { User } from '../src/lib/types'
import type { Db } from './db'

const COOKIE = 'mandal_session'
const SESSION_DAYS = 30

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 32, (err, key) => (err ? reject(err) : resolve(key))),
  )

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':').map((h) => Buffer.from(h, 'hex'))
  return timingSafeEqual(await derive(password, salt), key)
}

/** Compared against when the username doesn't exist, so both cases take the same time. */
export const DUMMY_HASH = `${'00'.repeat(16)}:${'00'.repeat(32)}`

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

export function sessionToken(req: Request): string | undefined {
  return req.headers.get('cookie')?.match(new RegExp(`(?:^|; *)${COOKIE}=([^;]+)`))?.[1]
}

function cookie(req: Request, value: string, maxAge: number) {
  const https = (req.headers.get('x-forwarded-proto') ?? new URL(req.url).protocol).startsWith('https')
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${https ? '; Secure' : ''}`
}

export const clearCookie = (req: Request) => cookie(req, '', 0)

/** Start a session and return its Set-Cookie value. Only a hash of the token is stored. */
export async function startSession(db: Db, req: Request, userId: number): Promise<string> {
  const token = randomBytes(32).toString('hex')
  await db.query('delete from sessions where expires_at < now()')
  await db.query(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [sha256(token), userId],
  )
  return cookie(req, token, SESSION_DAYS * 86400)
}

export async function endSession(db: Db, token: string) {
  await db.query('delete from sessions where token_hash = $1', [sha256(token)])
}

export const USER_COLUMNS = `u.id, u.mandal_id as "mandalId", u.username, u.name, u.role, u.active,
  array(select account_id from user_accounts where user_id = u.id order by account_id) as "accountIds"`

export async function currentUser(db: Db, req: Request): Promise<User | undefined> {
  const token = sessionToken(req)
  if (!token) return undefined
  const { rows } = await db.query(
    `select ${USER_COLUMNS} from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now() and u.active`,
    [sha256(token)],
  )
  return rows[0]
}

/** Count a login attempt; false once there are more than `max` within 15 minutes. */
export async function allowAttempt(db: Db, key: string, max: number): Promise<boolean> {
  const { rows } = await db.query(
    `insert into login_attempts as a (key, count, reset_at) values ($1, 1, now() + interval '15 minutes')
     on conflict (key) do update set
       count = case when a.reset_at < now() then 1 else a.count + 1 end,
       reset_at = case when a.reset_at < now() then now() + interval '15 minutes' else a.reset_at end
     returning count`,
    [key],
  )
  return rows[0].count <= max
}
