import { type Db, postgres } from '../shared/server/db'
import { ensurePlatform, saveSuperAdmin } from './platform'

/** The practice database that `npm run dev` of the members' app keeps open on this computer. */
const PRACTICE = 'postgres://postgres:postgres@127.0.0.1:55433/postgres'

const shared = globalThis as { panelDb?: Promise<Db> }

/** The live database when DATABASE_URL is set; during `npm run dev` without it, the practice one. */
export function openDb(): Promise<Db> {
  shared.panelDb ??= connect().catch((e) => {
    shared.panelDb = undefined // try again on the next request
    throw e
  })
  return shared.panelDb
}

async function connect(): Promise<Db> {
  const practice = !process.env.DATABASE_URL && process.env.NODE_ENV === 'development'
  const url = practice ? PRACTICE : process.env.DATABASE_URL
  if (!url) throw new Error('DATABASE_URL is not set')
  const db = postgres(url)
  await ensurePlatform(db)
  if (practice && !(await db.query('select 1 from platform_admins')).rows.length)
    await saveSuperAdmin(db, 'superadmin', 'Super Admin', 'superadmin-local')
  return db
}
