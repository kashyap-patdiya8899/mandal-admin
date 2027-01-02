'use client'
import { useState } from 'react'
import { Field } from '@/components/ui'
import { useMandal } from '@/lib/mandal'
import { type Claim, emiAmount, emiReceived, lastMonth, loansDueIn, monthSummary, openClaims, penaltyFor, rupee, savingReceived } from '@/shared/src/lib/calc'
import { addMonths, dayLabel, monthLabel, todayKey } from '@/shared/src/lib/months'
import type { Payment } from '@/shared/src/lib/types'

type Item = Pick<Claim, 'kind' | 'id' | 'month'> & { due: number; got: number; payment?: Payment }

export default function Payments() {
  const { data: d, run, saving } = useMandal()
  const last = lastMonth(d)
  const [month, setMonth] = useState(last)
  const [pending, setPending] = useState(false)
  const [paidOn, setPaidOn] = useState(todayKey)
  const penalty = d.settings.penalty
  const on = penalty ? paidOn : undefined
  const claims = openClaims(d)
  const s = monthSummary(d, month)
  const due = loansDueIn(d, month)
  const label = (id: number) => d.accounts.find((a) => a.id === id)?.label
  const rows = d.accounts
    .map((a) => ({
      a,
      saving: { kind: 'saving', id: a.id, month, due: d.settings.monthlySaving, got: savingReceived(d, a.id, month), payment: d.savings[month]?.[a.id] } as Item,
      emis: due.filter((l) => l.accountId === a.id).map((l): Item => ({ kind: 'emi', id: l.id, month, due: emiAmount(l, month), got: emiReceived(d, l, month), payment: d.emiPaid[l.id]?.[month] })),
    }))
    .filter((r) => !pending || [r.saving, ...r.emis].some((x) => x.got < x.due))
  const all = s.savingsPaid === d.accounts.length
  const lateSaving = all ? 0 : penaltyFor(d.settings, 'saving', month, on)

  return (
    <div className="stack">
      {claims.length > 0 && (
        <section className="card highlight">
          <div className="card-head">
            <h2>Entered by members, {rupee(claims.reduce((t, c) => t + c.claimed + c.penalty, 0))}</h2>
            <button className="btn" disabled={saving} onClick={() => confirm(`Confirm all ${claims.length} payments as received?`) && run('POST', 'review', { all: true }, 'All confirmed.')}>Confirm all</button>
          </div>
          <p className="muted">Already counted as received. Rejecting takes the payment out.</p>
          <div className="table-wrap">
            <table>
              <tbody>
                {claims.map((c) => (
                  <tr key={`${c.kind}${c.id}${c.month}`}>
                    <td>{label(c.accountId)}</td><td>{c.kind === 'saving' ? 'Monthly EMI' : 'Loan EMI'}</td><td>{monthLabel(c.month)}</td>
                    <td className="num">{rupee(c.claimed)} of {rupee(c.due)}{c.penalty > 0 && ` + ${rupee(c.penalty)} penalty`}</td>
                    <td className="row-actions">
                      {[true, false].map((accept) => (
                        <button key={String(accept)} className={accept ? 'plain' : 'plain bad-text'} disabled={saving}
                          onClick={() => run('POST', 'review', { kind: c.kind, id: c.id, month: c.month, accept })}>{accept ? 'Confirm' : 'Reject'}</button>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="card">
        <div className="card-head">
          <div className="actions">
            <button className="btn secondary" aria-label="Month before" disabled={month <= d.settings.startMonth} onClick={() => setMonth(addMonths(month, -1))}>‹</button>
            <h2>{monthLabel(month, true)}</h2>
            <button className="btn secondary" aria-label="Next month" disabled={month >= last} onClick={() => setMonth(addMonths(month, 1))}>›</button>
          </div>
          <div className="actions">
            <label className="check"><input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} />Only unpaid</label>
            <button className={all ? 'btn danger' : 'btn'} disabled={saving}
              onClick={() => confirm(all ? `Remove every ${monthLabel(month)} monthly EMI?` : `Mark the ${monthLabel(month)} monthly EMI as received for all ${d.accounts.length} accounts?${lateSaving ? ` Paid on ${dayLabel(paidOn)}, so everyone still unpaid is charged a ${rupee(lateSaving)} penalty.` : ''}`) && run('PUT', 'savings', { month, paid: !all, paidOn: on })}>
              {all ? 'Unmark all monthly EMIs' : 'Mark all monthly EMIs paid'}
            </button>
          </div>
        </div>
        <p>
          Monthly EMI {s.savingsPaid} of {d.accounts.length}, {rupee(s.savingsAmount)}. Loan EMI {s.emiPaidCount} of {s.emiDueCount}, {rupee(s.emiAmount)}.
          Received <strong>{rupee(s.savingsAmount + s.emiAmount)}</strong> of {rupee(s.savingsExpected + s.emiExpected)}{s.penalty > 0 && <>, and <strong>{rupee(s.penalty)}</strong> penalty</>}.
        </p>
        {penalty && (
          <div className="two">
            <Field label="Money received on"><input type="date" max={todayKey()} value={paidOn} onChange={(e) => setPaidOn(e.target.value || todayKey())} /></Field>
            <p className="muted small">
              Due on {dayLabel(`${month}-${String(penalty.dueDay).padStart(2, '0')}`)}. After that, {rupee(penalty.savingPerDay)} a day for the monthly EMI and {rupee(penalty.emiPerDay)} a day
              for a loan EMI. Choose the date before marking a payment. Use Edit to take less penalty.
            </p>
          </div>
        )}
        <div className="table-wrap">
          <table>
            <thead><tr><th className="num">No.</th><th>Account</th><th>Monthly EMI</th><th>Loan EMI</th></tr></thead>
            <tbody>
              {rows.map(({ a, saving: x, emis }) => (
                <tr key={a.id}>
                  <td className="num muted">{a.id}</td><td>{a.label}</td>
                  <td><Pay key={`${month}${x.got}${on}`} paidOn={on} item={x} name={`${a.label} monthly EMI`} /></td>
                  <td>{emis.length ? emis.map((e) => <Pay key={`${e.id}${month}${e.got}${on}`} paidOn={on} item={e} name={`${a.label} loan EMI`} />) : <span className="muted">–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

/** Mark as paid in one tap, or type the amount received. */
function Pay({ item: x, name, paidOn }: { item: Item; name: string; paidOn?: string }) {
  const { data: d, run, saving } = useMandal()
  const [typed, setTyped] = useState<string>()
  const full = x.got >= x.due
  // A payment already complete keeps the day it was made.
  const day = full ? (x.payment?.paidOn ?? paidOn) : paidOn
  const most = penaltyFor(d.settings, x.kind, x.month, day)
  const late = full ? (x.payment?.penalty ?? 0) : most
  const [typedPenalty, setTypedPenalty] = useState(String(late))
  const set = async (amount: number, penalty?: number) => {
    if (await run('PUT', 'payment', { kind: x.kind, id: x.id, month: x.month, amount, paidOn: day, penalty })) setTyped(undefined)
  }
  if (typed !== undefined)
    return (
      <form className="inline" onSubmit={(e) => { e.preventDefault(); set(Number(typed), most > 0 && Number(typed) >= x.due ? Number(typedPenalty) : undefined) }}>
        <input autoFocus type="number" min={0} max={x.due} required aria-label={`Amount received, ${name}`} value={typed} onChange={(e) => setTyped(e.target.value)} />
        {most > 0 && Number(typed) >= x.due && (
          <label className="small">Penalty, up to {rupee(most)} <input type="number" min={0} max={most} required value={typedPenalty} onChange={(e) => setTypedPenalty(e.target.value)} /></label>
        )}
        <button className="btn" disabled={saving}>Save</button>
        <button type="button" className="btn secondary" onClick={() => setTyped(undefined)}>Cancel</button>
      </form>
    )
  return (
    <div className="inline">
      <button className={`chip row ${full ? 'on' : x.got ? 'part' : ''}`} aria-pressed={full} aria-label={`${name} paid`} disabled={saving} onClick={() => set(full ? 0 : x.due)}>
        {full ? '✓ ' : ''}{x.got && !full ? `${rupee(x.got)} of ` : ''}{rupee(x.due)}{late > 0 && ` + ${rupee(late)} penalty`}
      </button>
      <button className="plain" aria-label={`Type amount for ${name}`} onClick={() => { setTypedPenalty(String(late)); setTyped(String(x.got || x.due)) }}>Edit</button>
    </div>
  )
}
