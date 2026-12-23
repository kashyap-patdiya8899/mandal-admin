// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
/** Easy to read out and type: no look-alike characters. */
export function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
  // 248 is the largest multiple of 31 in a byte; skipping the rest keeps every character equally likely.
  let out = ''
  while (out.length < 10) for (const n of crypto.getRandomValues(new Uint8Array(16))) if (n < 248 && out.length < 10) out += chars[n % 31]
  return out
}
