'use client'
import { type FormEvent, useState } from 'react'
import { Field } from '@/components/ui'
import { api } from '@/lib/api'

export default function AccountPage() {
  const [message, setMessage] = useState<{ ok: boolean; text: string }>()

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const el = e.currentTarget
    const form = new FormData(el)
    try {
      await api('POST', 'password', { current: form.get('current'), next: form.get('next') })
      el.reset()
      setMessage({ ok: true, text: 'Password changed. Other devices are logged out.' })
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message })
    }
  }

  return (
    <form className="card stack narrow" method="post" onSubmit={submit}>
      <h1>Change password</h1>
      <Field label="Current password"><input name="current" type="password" autoComplete="current-password" required /></Field>
      <Field label="New password (8 or more characters)"><input name="next" type="password" autoComplete="new-password" minLength={8} required /></Field>
      {message && <p className={message.ok ? 'good-text' : 'bad-text'} role="status">{message.text}</p>}
      <div><button className="btn">Change password</button></div>
    </form>
  )
}
