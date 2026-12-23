// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import type { Db } from './db'
import { HttpError } from './validate'

/** Hold the mandal's member list, so that two changes at once cannot give out the same number. */
async function lockMembers(t: Db, mandalId: number): Promise<{ id: number; person: string; label: string; is_owner: boolean }[]> {
  await t.query('select 1 from mandals where id = $1 for update', [mandalId])
  return (await t.query('select id, person, label, is_owner from accounts where mandal_id = $1 order by id', [mandalId])).rows
}

/**
 * Add one account per name. A name given twice, or already in the mandal, is the same person with another account:
 * "Mayur" becomes "Mayur/1" and the new one "Mayur/2".
 */
export async function addMembers(db: Db, mandalId: number, names: string[]) {
  await db.tx(async (t) => {
    const accounts = await lockMembers(t, mandalId)
    if (accounts.length + names.length > 1000) throw new HttpError(400, 'A mandal can have at most 1,000 accounts')
    let nextId = Math.max(0, ...accounts.map((a) => a.id)) + 1

    const groups = new Map<string, { person: string; count: number }>()
    for (const name of names) {
      const key = name.toLowerCase()
      const group = groups.get(key) ?? { person: accounts.find((a) => a.person.toLowerCase() === key)?.person ?? name, count: 0 }
      groups.set(key, { ...group, count: group.count + 1 })
    }

    for (const { person, count } of groups.values()) {
      const own = accounts.filter((a) => a.person === person)
      const labels = new Set(own.map((a) => a.label))
      const single = own.find((a) => a.label === person)
      if (single) {
        let n = 1
        while (labels.has(`${person}/${n}`)) n++
        labels.add(`${person}/${n}`)
        await t.query('update accounts set label = $3 where mandal_id = $1 and id = $2', [mandalId, single.id, `${person}/${n}`])
      }
      let n = 1
      for (let i = 0; i < count; i++) {
        while (labels.has(`${person}/${n}`)) n++
        const label = own.length + count === 1 ? person : `${person}/${n}`
        labels.add(label)
        await t.query('insert into accounts (mandal_id, id, person, label) values ($1, $2, $3, $4)', [mandalId, nextId++, person, label])
      }
    }
  })
}

/** Rename the person who holds this account, on all of their accounts. */
export async function renameMember(db: Db, mandalId: number, id: number, name: string) {
  await db.tx(async (t) => {
    const accounts = await lockMembers(t, mandalId)
    const person = accounts.find((a) => a.id === id)?.person
    if (person === undefined) throw new HttpError(404, 'Account not found')
    if (accounts.some((a) => a.person !== person && a.person.toLowerCase() === name.toLowerCase()))
      throw new HttpError(409, 'Another member already has that name. Add a surname.')
    const own = accounts.filter((a) => a.person === person)
    for (const [i, a] of own.entries()) {
      const number = a.label.match(/\/\d+$/)?.[0] ?? (own.length > 1 ? `/${i + 1}` : '')
      await t.query('update accounts set person = $3, label = $4 where mandal_id = $1 and id = $2', [mandalId, a.id, name, name + number])
    }
  })
}

/** Remove an account added by mistake. One with any payment or loan stays, since the totals depend on it. */
export async function deleteAccount(db: Db, mandalId: number, id: number) {
  await db.tx(async (t) => {
    const account = (await lockMembers(t, mandalId)).find((a) => a.id === id)
    if (!account) throw new HttpError(404, 'Account not found')
    if (account.is_owner) throw new HttpError(400, "The owner's account cannot be deleted")
    const { rows } = await t.query(
      `select 1 where exists (select 1 from savings where mandal_id = $1 and account_id = $2)
         or exists (select 1 from loans where mandal_id = $1 and account_id = $2)`,
      [mandalId, id],
    )
    if (rows.length) throw new HttpError(400, 'This account has payments or loans, so it cannot be deleted')
    // Member logins that were only for this account go with it.
    await t.query(
      `delete from users u where u.mandal_id = $1 and u.role = 'member'
         and array(select account_id from user_accounts where user_id = u.id) = array[$2::int]`,
      [mandalId, id],
    )
    await t.query('delete from accounts where mandal_id = $1 and id = $2', [mandalId, id])
  })
}
