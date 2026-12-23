'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Stat } from '@/components/ui'
import { api } from '@/lib/api'
import type { MandalRow } from '@/server/panel'
import { rupee } from '@/shared/src/lib/calc'
import { monthLabel } from '@/shared/src/lib/months'

const cash = (m: MandalRow) => m.savings + m.emiReceived - m.cashGiven
const due = (m: MandalRow) => m.loaned - m.emiReceived

export default function Mandals() {
  const [mandals, setMandals] = useState<MandalRow[]>()
  const [error, setError] = useState('')
  useEffect(() => {
    api<{ mandals: MandalRow[] }>('GET', 'mandals').then((r) => setMandals(r.mandals), (e: Error) => setError(e.message))
  }, [])

  if (error) return <div className="notice bad" role="alert">{error}</div>
  if (!mandals) return <p className="muted">Loading…</p>
  const total = (f: (m: MandalRow) => number) => mandals.reduce((s, m) => s + f(m), 0)

  return (
    <div className="stack">
      <div className="card-head">
        <h1>Mandals</h1>
        <Link href="/mandals/new" className="btn">New mandal</Link>
      </div>
      <section className="stats">
        <Stat label="Mandals" value={String(mandals.length)} />
        <Stat label="Accounts" value={String(total((m) => m.accounts))} />
        <Stat label="Cash in hand, all" value={rupee(total(cash))} />
        <Stat label="Loans to collect, all" value={rupee(total(due))} />
      </section>
      <section className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Mandal</th><th>Owner</th><th>Started</th><th className="num">Accounts</th><th className="num">Logins</th>
              <th className="num">Savings</th><th className="num">Active loans</th><th className="num">Loans to collect</th><th className="num">Cash in hand</th>
            </tr>
          </thead>
          <tbody>
            {mandals.map((m) => (
              <tr key={m.id}>
                <td>
                  <Link href={`/mandals/${m.id}`} className="strong">{m.name}</Link>
                  {m.toConfirm > 0 && <div><Link href={`/mandals/${m.id}/payments`} className="tag warn">{m.toConfirm} to confirm</Link></div>}
                </td>
                <td>{m.owner ?? '–'}</td>
                <td>{monthLabel(m.startMonth)}</td>
                <td className="num">{m.accounts}</td>
                <td className="num">{m.logins}</td>
                <td className="num">{rupee(m.savings)}</td>
                <td className="num">{m.activeLoans}</td>
                <td className="num">{rupee(due(m))}</td>
                <td className="num strong">{rupee(cash(m))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}
