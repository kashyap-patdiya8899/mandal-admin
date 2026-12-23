// Creates the super admin of the panel on the live database, or gives an existing one a new password.
import { createInterface } from 'node:readline/promises'
import { password, username } from '../shared/server/validate'
import { askHidden, openLiveDb } from '../shared/scripts/prompt'
import { ensurePlatform, saveSuperAdmin } from '../server/platform'

async function main() {
  const db = await openLiveDb()
  try {
    if (!(await db.query('select 1 from mandals')).rows.length) throw new Error('This database has no mandals yet. Set up the members\' app first.')
    await ensurePlatform(db)
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const name = username((await rl.question('Super admin username [superadmin]: ')).trim() || 'superadmin')
    rl.close()
    const pass = password(await askHidden('Password (8+ characters, not shown): '))
    if (pass !== (await askHidden('Same password again: '))) throw new Error('The passwords do not match. Nothing was changed.')
    await saveSuperAdmin(db, name, 'Super Admin', pass)
    console.log(`Done. Log in to the panel as "${name}".`)
  } catch (e) {
    console.error((e as Error).message)
    process.exitCode = 1
  } finally {
    await db.close()
  }
}

main()
