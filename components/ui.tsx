'use client'
import { type ReactNode, useState } from 'react'

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {note && <div className="muted small">{note}</div>}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <span className="muted small">{hint}</span>}
    </label>
  )
}

export interface ShownLogin {
  name?: string
  username: string
  password: string
}

/** New logins, shown once with a button to copy them all. */
export function NewLogins({ logins, onClose }: { logins: ShownLogin[]; onClose?: () => void }) {
  const [copied, setCopied] = useState(false)
  const text = logins.map((l) => `${l.name ? `${l.name}: ` : ''}username ${l.username}, password ${l.password}`).join('\n')
  return (
    <section className="card highlight">
      <div className="card-head">
        <h2>{logins.length === 1 ? 'New login' : `${logins.length} new logins`}</h2>
        <div className="actions">
          <button className="btn" onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy'}</button>
          {onClose && <button className="btn secondary" onClick={onClose}>Done</button>}
        </div>
      </div>
      <p>Save {logins.length === 1 ? 'this password' : 'these passwords'} now. {logins.length === 1 ? 'It is' : 'They are'} not shown again.</p>
      <div className="table-wrap">
        <table>
          <thead><tr>{logins.some((l) => l.name) && <th>Name</th>}<th>Username</th><th>Password</th></tr></thead>
          <tbody>
            {logins.map((l) => (
              <tr key={l.username}>{logins.some((x) => x.name) && <td>{l.name}</td>}<td>{l.username}</td><td className="mono">{l.password}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
