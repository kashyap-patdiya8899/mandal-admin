'use client'
import Link from 'next/link'
import { type FormEvent, useState } from 'react'
import { Field, NewLogins, type ShownLogin } from '@/components/ui'
import { api } from '@/lib/api'
import { currentMonthKey } from '@/shared/src/lib/months'

export default function NewMandal() {
  const [owner, setOwner] = useState('')
  const [name, setName] = useState('')
  const [start, setStart] = useState(currentMonthKey)
  const [saving, setSaving] = useState('1000')
  const [prefix, setPrefix] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<{ mandalId: number; logins: ShownLogin[] }>()
  const usernames = (prefix || owner).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const r = await api<{ mandalId: number; logins: ShownLogin[] }>('POST', 'mandals', {
        owner, mandalName: name || `${owner.trim()} Mandal`, startMonth: start, monthlySaving: Number(saving), usernameStart: prefix || undefined,
      })
      setMade(r)
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  if (made)
    return (
      <div className="stack narrow">
        <h1>{name || `${owner} Mandal`} is ready</h1>
        <NewLogins logins={made.logins.map(({ username, password }) => ({ username, password }))} />
        <p>This is the mandal&apos;s admin login for the members&apos; app. It also shows {owner}&apos;s own savings.</p>
        <div className="actions">
          <Link href={`/mandals/${made.mandalId}/members`} className="btn">Add members</Link>
          <Link href="/" className="btn secondary">All mandals</Link>
        </div>
      </div>
    )

  return (
    <form className="stack narrow" onSubmit={submit}>
      <h1>New mandal</h1>
      <section className="card stack">
        <Field label="Owner's name" hint="They get the first account.">
          <input required maxLength={40} value={owner} onChange={(e) => setOwner(e.target.value)} />
        </Field>
        <Field label="Mandal name">
          <input maxLength={60} placeholder={owner ? `${owner.trim()} Mandal` : ''} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="two">
          <Field label="First month"><input type="month" required value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Monthly saving per account (₹)">
            <input type="number" min={1} required value={saving} onChange={(e) => setSaving(e.target.value)} />
          </Field>
        </div>
        <p className="muted small">The first month and monthly saving can be changed until the first payment or loan.</p>
        <Field label="Username starts with (optional)" hint={usernames.length >= 3 ? `The admin login will be ${usernames}-admin` : 'Needed when the owner\'s name is not in English letters.'}>
          <input maxLength={20} value={prefix} autoCapitalize="none" onChange={(e) => setPrefix(e.target.value)} />
        </Field>
      </section>
      {error && <p className="bad-text" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create mandal'}</button>
        <Link href="/" className="btn secondary">Cancel</Link>
      </div>
    </form>
  )
}
