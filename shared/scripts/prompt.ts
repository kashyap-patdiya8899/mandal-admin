// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import { postgres } from '../server/db'

/** Ask for something secret without showing it. With `multiline`, a paste of several lines is taken whole. */
export function askHidden(label: string, multiline = false): Promise<string> {
  return new Promise((resolve) => {
    const { stdin, stdout } = process
    stdin.setRawMode(true) // before asking, so that nothing typed is ever shown
    stdout.write(label)
    stdin.resume()
    stdin.setEncoding('utf8')
    let value = ''
    let timer: NodeJS.Timeout | undefined
    const finish = () => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.off('data', onData)
      stdout.write('\n')
      resolve(value)
    }
    const onData = (chunk: string) => {
      clearTimeout(timer)
      for (const c of chunk) {
        if (c === '\u0003') process.exit(1)
        if (c === '\r' || c === '\n') {
          if (!multiline) return finish()
          value += '\n'
          continue
        }
        value = c === '\u007f' ? value.slice(0, -1) : value + c
      }
      // The rest of a long paste may still be arriving.
      if (value.includes('\n')) timer = setTimeout(finish, 400)
    }
    stdin.on('data', onData)
  })
}

async function databaseUrl(): Promise<string> {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  if (!process.stdin.isTTY) throw new Error('DATABASE_URL is missing.')
  console.log('Copy DATABASE_URL from vercel.com > mandal-savings > Storage > your Neon database.')
  const pasted = await askHidden('Paste it here and press Enter (it will not be shown): ', true)
  // Accept the bare address, or Vercel's whole snippet of settings.
  const address = /postgres(?:ql)?:\/\/[^\s"']+/
  const url = (pasted.match(/^\s*DATABASE_URL=.*$/m)?.[0] ?? pasted).match(address)?.[0]
  if (pasted.includes('***')) throw new Error('The address was copied while hidden (****). Click "Show secret" first, then copy it.')
  if (!url) throw new Error('That is not a database address. It starts with postgresql:// (nothing was saved; run setup again)')
  return url
}

/** Connect to the live database, or stop with a plain message. */
export async function openLiveDb() {
  return postgres(
    await databaseUrl().catch((e: Error) => {
      console.error(e.message)
      process.exit(1)
    }),
  )
}
