// Copies the mandal rules (money, members, logins, checks) from the members' app into shared/, so that both apps
// always work the same way. Change them there, then run `npm run sync`. With --check it only reports differences.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(here, '../mandal-savings')
const FILES = [
  ...['app', 'auth', 'db', 'logins', 'mandals', 'members', 'register', 'validate'].map((f) => `server/${f}.ts`),
  ...['calc', 'months', 'password', 'types'].map((f) => `src/lib/${f}.ts`),
  'scripts/prompt.ts',
]
const check = process.argv.includes('--check')
if (!existsSync(from)) {
  console.log('The members\' app is not next to this folder; shared/ is left as it is.')
  process.exit(0)
}
const NOTE = '// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.\n'
const old = []
for (const f of FILES) {
  // Next.js wants relative imports without the ".js" ending.
  const text = NOTE + readFileSync(join(from, f), 'utf8').replace(/(from '\.[^']*)\.js'/g, "$1'")
  const to = join(here, 'shared', f)
  if (existsSync(to) && readFileSync(to, 'utf8') === text) continue
  old.push(f)
  if (check) continue
  mkdirSync(dirname(to), { recursive: true })
  writeFileSync(to, text)
}
if (check && old.length) {
  console.error(`shared/ is out of date: ${old.join(', ')}. Run "npm run sync".`)
  process.exit(1)
}
console.log(old.length ? `Updated ${old.length} files.` : 'shared/ is up to date.')
