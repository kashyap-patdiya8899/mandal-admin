'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export default function PanelLayout({ children }: LayoutProps<'/'>) {
  const [name, setName] = useState<string>()
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ admin: { username: string } }>('GET', 'me').then((r) => setName(r.admin.username), (e: Error) => setError(e.message))
  }, [])

  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">Mandal Admin</Link>
        {name && (
          <nav>
            <Link href="/">Mandals</Link>
            <Link href="/account">{name}</Link>
            <button className="plain" onClick={() => api('POST', 'logout').then(() => window.location.assign('/login'), (e: Error) => setError(e.message))}>Log out</button>
          </nav>
        )}
      </header>
      <main className="page">
        {error && <div className="notice bad" role="alert">{error}</div>}
        {name ? children : !error && <p className="muted">Loading…</p>}
      </main>
    </>
  )
}
