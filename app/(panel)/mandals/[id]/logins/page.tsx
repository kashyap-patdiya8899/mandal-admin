'use client'
import { type FormEvent, useState } from 'react'
import { Field, NewLogins, type ShownLogin } from '@/components/ui'
import { api } from '@/lib/api'
import { useMandal } from '@/lib/mandal'
import { randomPassword } from '@/shared/src/lib/password'
import type { Role, User } from '@/shared/src/lib/types'

const ROLES: [Role, string][] = [
  ['member', 'Member: sees own accounts only'],
  ['owner', 'Owner: whole mandal, payments and loans'],
  ['admin', 'Admin: owner, plus members and logins'],
]

export default function Logins() {
  const { id, data: d, users, reloadUsers } = useMandal()
  const [editing, setEditing] = useState<User | 'new'>()
  const [shown, setShown] = useState<ShownLogin[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const label = (a: number) => d.accounts.find((x) => x.id === a)?.label
  // The same rule as the server: an account has its own login when one is linked to nothing else.
  const without = d.accounts.filter((a) => !users.some((u) => u.accountIds.length === 1 && u.accountIds[0] === a.id)).length

  async function createAll() {
    if (!confirm(`Create a login with a random password for ${without} account${without > 1 ? 's' : ''} without one of their own? The usernames are made from the account names, so put in the real names first.`)) return
    setBusy(true)
    setNote('')
    try {
      const { created } = await api<{ created: ShownLogin[] }>('POST', `m/${id}/logins`)
      setShown(created)
      await reloadUsers()
    } catch (e) {
      setNote((e as Error).message)
    }
    setBusy(false)
  }

  return (
    <div className="stack">
      {shown.length > 0 && <NewLogins logins={shown} onClose={() => setShown([])} />}
      {note && <div className="notice bad" role="alert">{note}</div>}
      {editing ? (
        <LoginForm key={editing === 'new' ? 'new' : editing.id} user={editing === 'new' ? undefined : editing}
          onDone={(login) => { setEditing(undefined); if (login) setShown([login]) }} />
      ) : (
        <div className="actions">
          <button className="btn" onClick={() => setEditing('new')}>New login</button>
          {without > 0 && <button className="btn secondary" disabled={busy} onClick={createAll}>{busy ? 'Creating…' : `Create logins for ${without} accounts`}</button>}
        </div>
      )}
      <section className="card">
        <h2>{users.length} login{users.length === 1 ? '' : 's'}</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Accounts</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td><td>{u.username}</td>
                  <td>{u.role[0].toUpperCase() + u.role.slice(1)} {!u.active && <span className="tag bad">Turned off</span>}</td>
                  <td>{u.accountIds.map(label).join(', ') || '–'}</td>
                  <td className="row-actions"><button className="plain" onClick={() => { setEditing(u); window.scrollTo(0, 0) }}>Edit</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function LoginForm({ user, onDone }: { user?: User; onDone: (login?: ShownLogin) => void }) {
  const { data: d, run, saving } = useMandal()
  const [name, setName] = useState(user?.name ?? '')
  const [username, setUsername] = useState(user?.username ?? '')
  const [password, setPassword] = useState(() => (user ? '' : randomPassword()))
  const [role, setRole] = useState<Role>(user?.role ?? 'member')
  const [active, setActive] = useState(user?.active ?? true)
  const [ids, setIds] = useState(user?.accountIds ?? [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const body = { name, role, active, accountIds: ids, password: password || undefined }
    const ok = user ? await run('PATCH', `users/${user.id}`, body, 'Login saved.') : await run('POST', 'users', { ...body, username })
    if (ok) onDone(password ? { name: name.trim(), username: username.trim().toLowerCase(), password } : undefined)
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>{user ? `Edit ${user.name}` : 'New login'}</h2>
      <div className="fields">
        <Field label="Name"><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Username"><input required disabled={!!user} autoCapitalize="none" autoComplete="off" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
        <Field label="Role">
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map(([r, t]) => <option key={r} value={r}>{t}</option>)}</select>
        </Field>
        <Field label={user ? 'New password (empty keeps the old one)' : 'Password (8 or more characters)'}>
          <span className="inline">
            <input className="mono" minLength={8} required={!user} autoComplete="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button type="button" className="btn secondary" onClick={() => setPassword(randomPassword())}>Generate</button>
          </span>
        </Field>
      </div>
      {user && <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />Can log in</label>}
      <fieldset>
        <legend>Their accounts ({ids.length})</legend>
        <div className="pick">
          {d.accounts.map((a) => (
            <label key={a.id} className="check">
              <input type="checkbox" checked={ids.includes(a.id)} onChange={(e) => setIds(e.target.checked ? [...ids, a.id] : ids.filter((i) => i !== a.id))} />{a.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="actions">
        <button className="btn" disabled={saving}>{user ? 'Save login' : 'Create login'}</button>
        <button type="button" className="btn secondary" onClick={() => onDone()}>Cancel</button>
      </div>
    </form>
  )
}
