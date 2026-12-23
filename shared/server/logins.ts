// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import { hashPassword } from './auth'
import type { Db } from './db'

/** "Kashyap/1" → "kashyap1", "Jay Bapu" → "jaybapu". Names in other scripts give an empty text. */
export const usernameFor = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20)

/**
 * Create a login for every account of the mandal that has none of its own: username from the account name.
 * The standard password "<username>-local" is easy to guess, so people should change it.
 * Accounts of the mandal's owner get the owner role. Returns the logins that were created.
 */
export async function createAllLogins(
  db: Db,
  mandalId: number,
  password = (username: string) => `${username}-local`,
): Promise<{ name: string; username: string; password: string }[]> {
  const { rows: todo } = await db.query(
    `select a.id, a.label, a.is_owner from accounts a where a.mandal_id = $1 and not exists (
       select 1 from user_accounts x where x.mandal_id = a.mandal_id and x.account_id = a.id
         and (select count(*) from user_accounts y where y.user_id = x.user_id) = 1)
     order by a.id`,
    [mandalId],
  )
  const taken = new Set((await db.query('select username from users')).rows.map((u) => u.username))
  const logins = todo.map((a) => {
    const name = usernameFor(a.label)
    const base = name.length >= 3 ? name : `member${a.id}`
    // Another mandal may have a member of the same name: "kashyap1" → "kashyap1.m2".
    let username = base
    for (let n = 1; taken.has(username); n++) username = `${base}.m${mandalId}${n > 1 ? `-${n}` : ''}`
    taken.add(username)
    return { ...a, username, password: password(username) }
  })
  const hashes = await Promise.all(logins.map((l) => hashPassword(l.password)))
  return db.tx(async (t) => {
    const created: { name: string; username: string; password: string }[] = []
    for (const [i, l] of logins.entries()) {
      const { rows } = await t.query(
        'insert into users (mandal_id, username, name, role, password_hash) values ($1, $2, $3, $4, $5) on conflict do nothing returning id',
        [mandalId, l.username, l.label, l.is_owner ? 'owner' : 'member', hashes[i]],
      )
      if (!rows[0]) continue
      await t.query('insert into user_accounts (user_id, mandal_id, account_id) values ($1, $2, $3)', [rows[0].id, mandalId, l.id])
      created.push({ name: l.label, username: l.username, password: l.password })
    }
    return created
  })
}
