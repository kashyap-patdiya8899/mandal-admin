'use client'
import { type FormEvent, useState } from 'react'
import { Field } from '@/components/ui'
import { api } from '@/lib/api'

export default function Login() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      await api('POST', 'login', { username: form.get('username'), password: form.get('password') })
      window.location.assign('/')
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <main className="login">
      <form className="card stack" method="post" onSubmit={submit}>
        <div>
          <h1>Mandal Admin</h1>
          <p className="muted">For the super admin who looks after every mandal.</p>
        </div>
        <Field label="Username"><input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required /></Field>
        <Field label="Password"><input name="password" type="password" autoComplete="current-password" required /></Field>
        {error && <p className="bad-text" role="alert">{error}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
    </main>
  )
}
