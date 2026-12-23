'use client'
import { type FormEvent, useState } from 'react'
import { Field } from '@/components/ui'
import { useMandal } from '@/lib/mandal'
import { accountMissedMonths, accountSavingsTotal, loanRemaining, rupee } from '@/shared/src/lib/calc'
import type { Account } from '@/shared/src/lib/types'

export default function Members() {
  const { data: d, users, saving, run } = useMandal()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<number>()
  const names = text.split('\n').map((n) => n.trim()).filter(Boolean)
  const rows = d.accounts.filter((a) => a.label.toLowerCase().includes(q.trim().toLowerCase()))

  async function add(e: FormEvent) {
    e.preventDefault()
    if (await run('POST', 'accounts', { names }, `${names.length} account${names.length > 1 ? 's' : ''} added.`)) setText('')
  }

  const remove = (a: Account) => {
    if (confirm(`Delete ${a.label}? A member login used only for this account is deleted too.`)) run('DELETE', `accounts/${a.id}`, undefined, `${a.label} deleted.`)
  }

  return (
    <div className="stack">
      <form className="card stack" onSubmit={add}>
        <h2>Add members</h2>
        <Field label="Names, one on each line" hint="For two accounts, write the name twice. If two people have the same name, add a surname.">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div><button className="btn" disabled={!names.length || saving}>Add {names.length || ''} account{names.length === 1 ? '' : 's'}</button></div>
      </form>
      <section className="card">
        <div className="card-head">
          <h2>{new Set(d.accounts.map((a) => a.person)).size} members, {d.accounts.length} accounts</h2>
          <input className="search" type="search" placeholder="Search" aria-label="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th className="num">No.</th><th>Account</th><th className="num">Saved</th><th className="num">Months missed</th><th className="num">Loan to repay</th><th>Login</th><th /></tr></thead>
            <tbody>
              {rows.map((a) => {
                const loans = d.loans.filter((l) => l.accountId === a.id)
                const saved = accountSavingsTotal(d, a.id)
                const missed = accountMissedMonths(d, a.id).length
                const logins = users.filter((u) => u.accountIds.includes(a.id)).map((u) => u.username)
                return (
                  <tr key={a.id}>
                    <td className="num muted">{a.id}</td>
                    <td>
                      {editing === a.id ? <Rename account={a} onDone={() => setEditing(undefined)} /> : <>{a.label} {a.isOwner && <span className="tag">Owner</span>}</>}
                    </td>
                    <td className="num">{rupee(saved)}</td>
                    <td className="num">{missed ? <span className="tag warn">{missed}</span> : 0}</td>
                    <td className="num">{rupee(loans.reduce((s, l) => s + loanRemaining(d, l), 0))}</td>
                    <td className="muted">{logins.join(', ') || 'None'}</td>
                    <td className="row-actions">
                      {editing !== a.id && <button className="plain" onClick={() => setEditing(a.id)}>Rename</button>}
                      {!a.isOwner && !saved && !loans.length && <button className="plain bad-text" onClick={() => remove(a)}>Delete</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function Rename({ account: a, onDone }: { account: Account; onDone: () => void }) {
  const { run } = useMandal()
  const [name, setName] = useState(a.person)
  return (
    <form className="inline" onSubmit={async (e) => { e.preventDefault(); if (await run('PATCH', `accounts/${a.id}`, { name }, 'Name saved.')) onDone() }}>
      <input autoFocus required maxLength={40} aria-label={`New name for ${a.person}`} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn">Save</button>
      <button type="button" className="btn secondary" onClick={onDone}>Cancel</button>
    </form>
  )
}
