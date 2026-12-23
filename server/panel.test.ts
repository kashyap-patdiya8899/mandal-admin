import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { handle } from '../shared/server/app'
import { type Db, ensureSchema } from '../shared/server/db'
import { computeStats } from '../shared/src/lib/calc'
import type { AppData, User } from '../shared/src/lib/types'
import { handlePanel, type MandalRow } from './panel'
import { ensurePlatform, saveSuperAdmin } from './platform'

interface Result {
  status: number
  cookie: string
  error?: string
  data: AppData
  users: User[]
  mandals: MandalRow[]
  mandalId: number
  logins: { role: string; username: string; password: string }[]
  created: { username: string; password: string }[]
}
let db: Db
let cookie = ''
let first: Result
let second: Result

const send = async (handler: typeof handle, as: string, method: string, path: string, body?: unknown, headers = {}): Promise<Result> => {
  const res = await handler(
    db,
    new Request(`http://localhost/api/${path}`, { method, headers: { host: 'localhost', cookie: as, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }),
    `/${path}`,
  )
  return { status: res.status, cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '', ...(await res.json()) }
}
const panel = (method: string, path: string, body?: unknown, as = cookie) => send(handlePanel, as, method, path, body)
const app = (as: string, method: string, path: string, body?: unknown) => send(handle, as, method, path, body)
const create = (owner: string, more = {}) =>
  panel('POST', 'mandals', { owner, mandalName: `${owner} Mandal`, startMonth: '2026-08', monthlySaving: 1000, ...more })

before(async () => {
  const lite = await PGlite.create()
  const wrap = (q: Pick<PGlite, 'query'>, tx: Db['tx']): Db => ({ query: (sql, params) => q.query(sql, params), tx })
  db = wrap(lite, (fn) =>
    lite.transaction((t) => {
      const inner: Db = wrap(t as unknown as PGlite, (f) => f(inner))
      return fn(inner)
    }),
  )
  await ensureSchema(db)
  await Promise.all([ensurePlatform(db), ensurePlatform(db)])
  await saveSuperAdmin(db, 'superadmin', 'Super Admin', 'super-password')
  cookie = (await panel('POST', 'login', { username: 'SuperAdmin', password: 'super-password' })).cookie
  first = await create('Ramesh')
  second = await create('Suresh', { monthlySaving: 500 })
})

test('nothing works without the super admin login, not even for a mandal admin', async () => {
  const login = first.logins[0]
  const mandalAdmin = (await app('', 'POST', 'login', login)).cookie
  assert.match(mandalAdmin, /^mandal_session=/)
  const token = mandalAdmin.split('=')[1]
  for (const as of ['', 'mandal_panel=made-up', mandalAdmin, `mandal_panel=${token}`])
    for (const [m, p] of [['GET', 'me'], ['GET', 'mandals'], ['POST', 'mandals'], ['GET', `m/${first.mandalId}/data`], ['GET', `m/${first.mandalId}/users`],
      ['POST', `m/${first.mandalId}/logins`], ['PUT', `m/${first.mandalId}/savings`], ['POST', 'password']])
      assert.equal((await panel(m, p, m === 'GET' ? undefined : {}, as)).status, 401, `${m} ${p}`)
  // A mandal login is not a panel login, and the other way round.
  assert.equal((await panel('POST', 'login', login, '')).status, 401)
  assert.equal((await app('', 'POST', 'login', { username: 'superadmin', password: 'super-password' })).status, 401)
  assert.equal((await app(cookie.replace('mandal_panel', 'mandal_session'), 'GET', 'data')).status, 401)
})

test('a new mandal gets one admin login, which works in the members app and shows only that mandal', async () => {
  assert.deepEqual(first.logins.map((l) => [l.role, l.username]), [['admin', 'ramesh-admin']])
  assert.notEqual(first.logins[0].password, second.logins[0].password)
  const r = await app('', 'POST', 'login', first.logins[0])
  assert.deepEqual([r.data.settings.mandalName, r.data.accounts.map((a) => [a.label, a.isOwner])], ['Ramesh Mandal', [['Ramesh', true]]])
})

test('wrong or taken details are refused, and nothing is left behind', async () => {
  const count = (await panel('GET', 'mandals')).mandals.length
  assert.equal((await create('Ramesh')).status, 409)
  assert.equal((await create('રમેશ')).status, 400)
  assert.equal((await create('A', { mandalName: '' })).status, 400)
  assert.equal((await create('Mahesh', { monthlySaving: 0 })).status, 400)
  assert.equal((await create('Mahesh', { startMonth: 'August' })).status, 400)
  assert.equal((await panel('GET', 'mandals')).mandals.length, count)
  const own = await create('રમેશ', { usernameStart: 'ram' })
  assert.equal(own.logins[0].username, 'ram-admin')
})

test('members, payments and loans of a mandal are managed from the panel, and only that mandal changes', async () => {
  const at = (path: string) => `m/${first.mandalId}/${path}`
  const other = await panel('GET', `m/${second.mandalId}/data`)
  await panel('POST', at('accounts'), { names: ['Mayur', 'Jay', 'Jay'] })
  for (const month of ['2026-08', '2026-09']) await panel('PUT', at('savings'), { month, paid: true })
  const loan = { id: 'l1', accountId: 2, amount: 5000, deductionPct: 10, tenure: 5, givenMonth: '2026-09', firstEmiMonth: '2026-10', paidBefore: '2026-12' }
  assert.equal((await panel('POST', at('loans'), loan)).status, 200)
  const r = await panel('PUT', at('payment'), { kind: 'emi', id: 'l1', month: '2026-12', amount: 400 })
  assert.deepEqual(r.data.accounts.map((a) => a.label), ['Ramesh', 'Mayur', 'Jay/1', 'Jay/2'])
  const s = computeStats(r.data)
  assert.deepEqual([s.savingsCollected, s.emiCollected, s.disbursed, s.cashInHand, s.outstanding], [8000, 2400, 4500, 5900, 2600])
  assert.deepEqual((await panel('GET', `m/${second.mandalId}/data`)).data, other.data)

  // The list of mandals shows the same money as the mandal itself.
  const row = (await panel('GET', 'mandals')).mandals.find((m) => m.id === first.mandalId)!
  assert.deepEqual([row.savings + row.emiReceived - row.cashGiven, row.loaned - row.emiReceived, row.activeLoans, row.accounts, row.owner], [5900, 2600, 1, 4, 'Ramesh'])

  // What a member enters in their app is waiting in the panel.
  const made = await panel('POST', at('users'), { name: 'Mayur', username: 'mayur', password: 'mayur-password', role: 'member', accountIds: [2] })
  assert.equal(made.status, 200)
  const member = (await app('', 'POST', 'login', { username: 'mayur', password: 'mayur-password' })).cookie
  await app(member, 'POST', 'claim', { kind: 'emi', id: 'l1', month: '2026-12', amount: 600 })
  assert.equal((await panel('GET', 'mandals')).mandals.find((m) => m.id === first.mandalId)!.toConfirm, 1)
  const ok = await panel('POST', at('review'), { all: true })
  assert.deepEqual(ok.data.emiPaid.l1['2026-12'], { amount: 1000 })
})

test('logins for everyone get random passwords that work', async () => {
  const at = `m/${first.mandalId}/logins`
  const { created } = await panel('POST', at)
  assert.deepEqual(created.map((c) => c.username), ['jay1', 'jay2'])
  for (const c of created) {
    assert.doesNotMatch(c.password, /local/)
    assert.equal((await app('', 'POST', 'login', c)).status, 200)
  }
  assert.equal((await panel('POST', at)).created.length, 0)
})

test('unknown mandals and addresses are not found', async () => {
  for (const [p, status] of [['m/999/data', 404], ['m/abc/data', 400], ['m/1/data/x', 404], ['m/1', 404], ['nothing', 404]] as const)
    assert.equal((await panel('GET', p)).status, status, p)
  assert.equal((await panel('POST', `m/${first.mandalId}/password`, { current: 'x', next: 'long-enough' })).status, 404)
})

test('other websites are refused, wrong passwords are blocked, and logout ends the session', async () => {
  for (const [m, p] of [['POST', 'mandals'], ['POST', 'logout'], ['POST', `m/${first.mandalId}/logins`], ['PUT', `m/${first.mandalId}/savings`]])
    assert.equal((await send(handlePanel, cookie, m, p, {}, { origin: 'https://example.com' })).status, 403, p)
  for (let i = 0; i < 8; i++) assert.equal((await panel('POST', 'login', { username: 'someone', password: 'x' })).status, 401)
  assert.equal((await panel('POST', 'login', { username: 'someone', password: 'x' })).status, 429)

  assert.equal((await panel('POST', 'password', { current: 'nope', next: 'new-password' })).status, 400)
  const changed = await panel('POST', 'password', { current: 'super-password', next: 'new-password' })
  assert.equal((await panel('GET', 'me')).status, 401, 'the old session ends')
  cookie = changed.cookie
  assert.equal((await panel('GET', 'me')).status, 200)
  await panel('POST', 'logout')
  assert.equal((await panel('GET', 'me')).status, 401)
})
