'use client'
import { type FormEvent, Fragment, useState } from 'react'
import { Field } from '@/components/ui'
import { useMandal } from '@/lib/mandal'
import { computeStats, emiAmount, emiInterest, emiReceived, emisLeft, isEmiPaid, loanOverdue, loanPreview, loanRemaining, loanSchedule, loanTerms, nearestEmi, penaltyFor, periodPct, rupee } from '@/shared/src/lib/calc'
import { addMonths, currentMonthKey, monthLabel } from '@/shared/src/lib/months'
import type { Loan } from '@/shared/src/lib/types'

export default function Loans() {
  const { data: d } = useMandal()
  const [show, setShow] = useState<'active' | 'all' | 'check'>('active')
  const [open, setOpen] = useState<string>()
  const [adding, setAdding] = useState(false)
  const label = (id: number) => d.accounts.find((a) => a.id === id)?.label
  const check = d.loans.filter((l) => l.needsCheck).length
  const rows = d.loans
    .filter((l) => show === 'all' || (show === 'check' ? l.needsCheck : loanRemaining(d, l) > 0))
    .sort((a, b) => b.givenMonth.localeCompare(a.givenMonth) || (b.regNo ?? 0) - (a.regNo ?? 0))

  return (
    <div className="stack">
      {adding ? <LoanForm onDone={() => setAdding(false)} /> : <div><button className="btn" onClick={() => setAdding(true)}>Give loan</button></div>}
      <section className="card">
        <div className="card-head">
          <h2>{rows.length} loan{rows.length === 1 ? '' : 's'}</h2>
          <div className="segmented" role="group" aria-label="Which loans">
            {([['active', 'Active'], ['all', 'All'], ['check', `Check account (${check})`]] as const).map(([k, t]) => (
              <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{t}</button>
            ))}
          </div>
        </div>
        {!rows.length && <p className="muted">No loans here.</p>}
        {rows.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Account</th><th>Borrower</th><th>Given</th><th className="num">Loan</th><th className="num">Cash given</th><th className="num">EMI</th><th className="num">EMIs left</th><th className="num">To repay</th><th /></tr></thead>
              <tbody>
                {rows.map((l) => (
                  <Fragment key={l.id}>
                    <tr>
                      <td>{label(l.accountId)} {l.needsCheck && <span className="tag warn">Check account</span>}</td>
                      <td>{l.borrowerName ?? '–'}{l.guarantor && <div className="muted small">Guarantor {l.guarantor}</div>}</td>
                      <td>{monthLabel(l.givenMonth)}</td>
                      <td className="num">{rupee(l.amount)}</td>
                      <td className="num">{rupee(l.disbursed)}</td>
                      <td className="num">{rupee(l.emi)}{l.reducing && <div className="muted small">+ {l.deductionPct}% a month</div>}</td>
                      <td className="num">{emisLeft(d, l)} of {l.tenure}{loanOverdue(d, l).length > 0 && <div><span className="tag bad">{loanOverdue(d, l).length} late</span></div>}</td>
                      <td className="num strong">{rupee(loanRemaining(d, l))}</td>
                      <td className="row-actions"><button className="plain" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? undefined : l.id)}>{open === l.id ? 'Close' : 'Open'}</button></td>
                    </tr>
                    {open === l.id && <tr className="detail"><td colSpan={9}><LoanDetail loan={l} /></td></tr>}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

function LoanDetail({ loan: l }: { loan: Loan }) {
  const { data: d, run, saving } = useMandal()
  const [account, setAccount] = useState(l.accountId)
  return (
    <div className="stack">
      <div className="chips">
        {loanSchedule(l).map((m) => {
          const paid = isEmiPaid(d, l, m)
          const got = emiReceived(d, l, m)
          const penalty = paid ? (d.emiPaid[l.id]?.[m]?.penalty ?? 0) : penaltyFor(d.settings, 'emi', m)
          return (
            <button key={m} disabled={saving} className={`chip ${paid ? 'on' : got ? 'part' : ''}`} aria-pressed={paid}
              onClick={() => run('PUT', 'payment', { kind: 'emi', id: l.id, month: m, amount: paid ? 0 : emiAmount(l, m) })}>
              {monthLabel(m)}<span>{paid ? '✓ ' : got ? `${rupee(got)} of ` : ''}{rupee(emiAmount(l, m))}{l.reducing && ` (interest ${rupee(emiInterest(l, m))})`}{penalty > 0 && ` + ${rupee(penalty)} penalty`}</span>
            </button>
          )
        })}
      </div>
      <p className="muted small">Tap a month to mark its EMI as received or not. For a part payment, use Payments.{d.settings.penalty && ' A tap counts as paid today; for another day, use Payments too.'}</p>
      {l.note && <p>{l.note}</p>}
      <div className="actions">
        <select aria-label="Account" value={account} onChange={(e) => setAccount(Number(e.target.value))}>
          {d.accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select>
        <button className="btn secondary" disabled={saving || (account === l.accountId && !l.needsCheck)}
          onClick={() => run('PATCH', `loans/${encodeURIComponent(l.id)}`, { accountId: account }, 'Account saved.')}>
          {l.needsCheck ? 'Confirm account' : 'Move to this account'}
        </button>
        <button className="btn danger" disabled={saving}
          onClick={() => confirm(`Delete this ${rupee(l.amount)} loan and all its EMIs? This cannot be undone.`) && run('DELETE', `loans/${encodeURIComponent(l.id)}`, undefined, 'Loan deleted.')}>
          Delete loan
        </button>
      </div>
    </div>
  )
}

function LoanForm({ onDone }: { onDone: () => void }) {
  const { data: d, run, saving } = useMandal()
  const now = currentMonthKey()
  const [accountId, setAccountId] = useState('')
  const [amount, setAmount] = useState('50000')
  const [given, setGiven] = useState(now)
  const [first, setFirst] = useState(addMonths(now, 1))
  const [own, setOwn] = useState<{ pct?: string; tenure?: string }>({})
  const [guarantor, setGuarantor] = useState('')
  const [guarantor2, setGuarantor2] = useState('')
  const needTwo = d.settings.guarantorsNeeded === 2
  const [note, setNote] = useState('')
  const [before, setBefore] = useState(true)
  const terms = loanTerms(d.settings, Number(amount))
  const periods = d.settings.loanPeriods
  const tenure = Number(own.tenure ?? (periods && periodPct(d.settings, terms.tenure) === undefined ? periods[0].months : terms.tenure))
  const pct = periods ? (periodPct(d.settings, tenure) ?? 0) : Number(own.pct ?? terms.deductionPct)
  const reducing = terms.reducing && !periods
  const figures = tenure > 0 ? loanPreview(Number(amount), pct, tenure, reducing) : { disbursed: 0, emi: 0, interest: 0, first: 0, last: 0 }
  const emi = periods ? nearestEmi(Number(amount), tenure) : figures.emi
  const cash = computeStats(d).cashInHand

  async function submit(e: FormEvent) {
    e.preventDefault()
    const body = {
      id: crypto.randomUUID(), accountId: Number(accountId), amount: Number(amount), deductionPct: pct, tenure, givenMonth: given, firstEmiMonth: first,
      guarantor: guarantor.trim(), guarantor2: guarantor2.trim() || undefined, note: note.trim() || undefined, paidBefore: first < now && before ? now : undefined,
    }
    if (await run('POST', 'loans', body, 'Loan added.')) onDone()
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>Give loan</h2>
      <div className="fields">
        <Field label="Account">
          <select required value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Choose…</option>
            {d.accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </Field>
        <Field label="Loan amount (₹)"><input type="number" min={1} required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        {periods ? (
          <Field label="Loan period">
            <select value={tenure} onChange={(e) => setOwn({ tenure: e.target.value })}>
              {periods.map((p) => <option key={p.months} value={p.months}>{p.months} months, {p.deductionPct}% kept back</option>)}
            </select>
          </Field>
        ) : <>
        <Field label={reducing ? 'Interest a month, reducing (%)' : 'Interest kept back (%)'}><input type="number" min={0} max={99} step="any" required value={own.pct ?? terms.deductionPct} onChange={(e) => setOwn({ ...own, pct: e.target.value })} /></Field>
        <Field label="Number of EMIs"><input type="number" min={1} max={120} required value={own.tenure ?? terms.tenure} onChange={(e) => setOwn({ ...own, tenure: e.target.value })} /></Field>
        </>}
        <Field label="Month given"><input type="month" required value={given} onChange={(e) => { setGiven(e.target.value); if (e.target.value) setFirst(addMonths(e.target.value, 1)) }} /></Field>
        <Field label="First EMI month"><input type="month" required min={given} value={first} onChange={(e) => setFirst(e.target.value)} /></Field>
        <Field label="Guarantor 1 (required)"><input required maxLength={100} value={guarantor} onChange={(e) => setGuarantor(e.target.value)} /></Field>
        <Field label={needTwo ? 'Guarantor 2 (required)' : 'Guarantor 2 (optional)'}><input required={needTwo} maxLength={100} value={guarantor2} onChange={(e) => setGuarantor2(e.target.value)} /></Field>
        <Field label="Note (optional)"><input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      {first < now && (
        <label className="check"><input type="checkbox" checked={before} onChange={(e) => setBefore(e.target.checked)} />EMIs before {monthLabel(now)} are already received</label>
      )}
      <p>Cash given <strong>{rupee(figures.disbursed)}</strong>, EMI <strong>{rupee(emi)}</strong>{reducing ? <> plus interest: <strong>{rupee(figures.first)}</strong> first, <strong>{rupee(figures.last)}</strong> last, {rupee(figures.interest)} interest in all.</> : ' a month.'} Cash in hand now: {rupee(cash)}.</p>
      {figures.disbursed > cash && <p className="bad-text">This is more than the cash in hand.</p>}
      <div className="actions">
        <button className="btn" disabled={saving}>Give loan</button>
        <button type="button" className="btn secondary" onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}
