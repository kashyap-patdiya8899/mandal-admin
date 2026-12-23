'use client'
import { usePathname } from 'next/navigation'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react'
import type { AppData, User } from '@/shared/src/lib/types'
import { api } from './api'

type Method = 'POST' | 'PUT' | 'PATCH' | 'DELETE'

interface Mandal {
  id: number
  data: AppData
  users: User[]
  saving: boolean
  /** Save a change on the server and show the result. Resolves to whether it worked. */
  run: (method: Method, path: string, body?: unknown, done?: string) => Promise<boolean>
  reloadUsers: () => Promise<void>
}

const Context = createContext<Mandal | null>(null)
export const useMandal = () => useContext(Context)!

export function MandalProvider({ id, children }: { id: number; children: ReactNode }) {
  const [data, setData] = useState<AppData>()
  const [users, setUsers] = useState<User[]>()
  const [message, setMessage] = useState<{ ok: boolean; text: string; path?: string }>()
  const pathname = usePathname()
  const [saving, setSaving] = useState(false)

  const reloadUsers = useCallback(async () => setUsers((await api<{ users: User[] }>('GET', `m/${id}/users`)).users), [id])

  useEffect(() => {
    const load = () =>
      Promise.all([api<{ data: AppData }>('GET', `m/${id}/data`).then((r) => setData(r.data)), reloadUsers()]).catch((e: Error) =>
        setMessage({ ok: false, text: e.message }),
      )
    load()
    // Also show what members entered on their phones meanwhile.
    const onShow = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [id, reloadUsers])

  const run: Mandal['run'] = async (method, path, body, done) => {
    setSaving(true)
    setMessage(undefined)
    try {
      const r = await api<{ data?: AppData; users?: User[] }>(method, `m/${id}/${path}`, body)
      if (r.data) setData(r.data)
      if (r.users) setUsers(r.users)
      if (path.startsWith('accounts')) await reloadUsers() // deleting an account can remove its login
      if (done) setMessage({ ok: true, text: done, path: pathname })
      return true
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message, path: pathname })
      return false
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {/* A message about a change belongs to the tab it was made on. */}
      {message && (!message.path || message.path === pathname) && (
        <div className={message.ok ? 'notice ok' : 'notice bad'} role={message.ok ? 'status' : 'alert'}>
          {message.text}
          <button className="plain" aria-label="Close message" onClick={() => setMessage(undefined)}>✕</button>
        </div>
      )}
      {data && users ? (
        <Context value={{ id, data, users, saving, run, reloadUsers }}>{children}</Context>
      ) : (
        !message && <p className="muted">Loading…</p>
      )}
    </>
  )
}
