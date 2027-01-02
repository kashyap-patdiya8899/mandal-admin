'use client'
import { type FormEvent, useState } from 'react'
import { Field } from '@/components/ui'
import { useMandal } from '@/lib/mandal'

interface Rule {
  key: string
  min: string
  max: string
  pct: string
  tenure: string
}

export default function SettingsPage() {
  const { data: d, run, saving } = useMandal()
  const s = d.settings
  const started = d.loans.length > 0 || Object.values(d.savings).some((m) => Object.keys(m).length)
  const [name, setName] = useState(s.mandalName)
  const [start, setStart] = useState(s.startMonth)
  const [monthly, setMonthly] = useState(String(s.monthlySaving))
  const [pct, setPct] = useState(String(s.defaultDeductionPct))
  const [tenure, setTenure] = useState(String(s.defaultTenure))
  const [reducing, setReducing] = useState(!!s.reducing)
  const [rules, setRules] = useState<Rule[]>(() =>
    s.loanRules.map((r, i) => ({ key: `r${i}`, min: String(r.minAmount), max: r.maxAmount === null ? '' : String(r.maxAmount), pct: String(r.deductionPct), tenure: String(r.tenure) })),
  )
  const [periods, setPeriods] = useState(() => s.loanPeriods?.map((p, i) => ({ key: `p${i}`, months: String(p.months), pct: String(p.deductionPct) })))
  const [penalty, setPenalty] = useState(s.penalty && { dueDay: String(s.penalty.dueDay), savingPerDay: String(s.penalty.savingPerDay), emiPerDay: String(s.penalty.emiPerDay) })
  const edit = (key: string, patch: Partial<Rule>) => setRules(rules.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  function saveMandal(e: FormEvent) {
    e.preventDefault()
    run('PATCH', 'settings', { mandalName: name, ...(started ? {} : { startMonth: start, monthlySaving: Number(monthly) }) }, 'Mandal saved.')
  }
  function saveRules(e: FormEvent) {
    e.preventDefault()
    const loanRules = rules.map((r) => ({ minAmount: Number(r.min), maxAmount: r.max === '' ? null : Number(r.max), deductionPct: Number(r.pct), tenure: Number(r.tenure) }))
    run('PATCH', 'settings', { defaultDeductionPct: Number(pct), defaultTenure: Number(tenure), loanRules, reducing }, 'Loan rules saved. They apply to new loans.')
  }
  function savePeriods(e: FormEvent) {
    e.preventDefault()
    run('PATCH', 'settings', {
      loanPeriods: periods!.map((p) => ({ months: Number(p.months), deductionPct: Number(p.pct) })),
      ...(penalty && { penalty: { dueDay: Number(penalty.dueDay), savingPerDay: Number(penalty.savingPerDay), emiPerDay: Number(penalty.emiPerDay) } }),
    }, 'Loan and penalty rules saved.')
  }
  function backup() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }))
    a.download = `${s.mandalName.replace(/[^\p{L}\p{N}]+/gu, '-')}-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="stack narrow">
      <form className="card stack" onSubmit={saveMandal}>
        <h2>Mandal</h2>
        <Field label="Name"><input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="two">
          <Field label="First month"><input type="month" required disabled={started} value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Monthly saving per account (₹)"><input type="number" min={1} required disabled={started} value={monthly} onChange={(e) => setMonthly(e.target.value)} /></Field>
        </div>
        {started && <p className="muted small">The first month and monthly saving are fixed because this mandal has payments or loans.</p>}
        <div><button className="btn" disabled={saving}>Save mandal</button></div>
      </form>
      {periods && (
        <form className="card stack" onSubmit={savePeriods}>
          <h2>Loan periods</h2>
          {periods.map((p) => (
            <div key={p.key} className="rule">
              <Field label="Months"><input type="number" min={1} max={120} required value={p.months} onChange={(e) => setPeriods(periods.map((x) => (x.key === p.key ? { ...x, months: e.target.value } : x)))} /></Field>
              <Field label="Kept back (%)"><input type="number" min={0} max={99} step="any" required value={p.pct} onChange={(e) => setPeriods(periods.map((x) => (x.key === p.key ? { ...x, pct: e.target.value } : x)))} /></Field>
              {periods.length > 1 && <button type="button" className="plain bad-text" onClick={() => setPeriods(periods.filter((x) => x.key !== p.key))}>Remove</button>}
            </div>
          ))}
          {penalty && (
            <>
              <h2>Penalty for paying late</h2>
              <div className="fields">
                <Field label="Due day of the month (1–28)"><input type="number" min={1} max={28} required value={penalty.dueDay} onChange={(e) => setPenalty({ ...penalty, dueDay: e.target.value })} /></Field>
                <Field label="Monthly EMI, a day (₹)"><input type="number" min={0} required value={penalty.savingPerDay} onChange={(e) => setPenalty({ ...penalty, savingPerDay: e.target.value })} /></Field>
                <Field label="Loan EMI, a day (₹)"><input type="number" min={0} required value={penalty.emiPerDay} onChange={(e) => setPenalty({ ...penalty, emiPerDay: e.target.value })} /></Field>
              </div>
            </>
          )}
          <p className="muted small">Loans already given and penalties already received stay as they are.</p>
          <div className="actions">
            <button className="btn" disabled={saving}>Save</button>
            <button type="button" className="btn secondary" onClick={() => setPeriods([...periods, { key: crypto.randomUUID(), months: '', pct: '' }])}>Add period</button>
          </div>
        </form>
      )}
      {!periods && <form className="card stack" onSubmit={saveRules}>
        <h2>Loan rules</h2>
        <Field label="How interest is taken">
          <select value={reducing ? 'reducing' : 'kept'} onChange={(e) => setReducing(e.target.value === 'reducing')}>
            <option value="kept">Kept back when the loan is given</option>
            <option value="reducing">Every month, on what is still owed (reducing)</option>
          </select>
        </Field>
        <div className="two">
          <Field label={reducing ? 'Normal interest a month (%)' : 'Normal interest kept back (%)'}><input type="number" min={0} max={99} step="any" required value={pct} onChange={(e) => setPct(e.target.value)} /></Field>
          <Field label="Normal number of EMIs"><input type="number" min={1} max={120} required value={tenure} onChange={(e) => setTenure(e.target.value)} /></Field>
        </div>
        {rules.map((r) => (
          <div key={r.key} className="rule">
            <Field label="From (₹)"><input type="number" min={0} required value={r.min} onChange={(e) => edit(r.key, { min: e.target.value })} /></Field>
            <Field label="To (₹)"><input type="number" min={1} placeholder="No limit" value={r.max} onChange={(e) => edit(r.key, { max: e.target.value })} /></Field>
            <Field label={reducing ? 'Interest a month (%)' : 'Interest (%)'}><input type="number" min={0} max={99} step="any" required value={r.pct} onChange={(e) => edit(r.key, { pct: e.target.value })} /></Field>
            <Field label="EMIs"><input type="number" min={1} max={120} required value={r.tenure} onChange={(e) => edit(r.key, { tenure: e.target.value })} /></Field>
            <button type="button" className="plain bad-text" onClick={() => setRules(rules.filter((x) => x.key !== r.key))}>Remove</button>
          </div>
        ))}
        <div className="actions">
          <button className="btn" disabled={saving}>Save loan rules</button>
          <button type="button" className="btn secondary" onClick={() => setRules([...rules, { key: crypto.randomUUID(), min: '', max: '', pct, tenure }])}>Add rule for an amount</button>
        </div>
      </form>}
      <section className="card stack">
        <h2>Backup</h2>
        <p className="muted">Everything in this mandal except logins. The mandal&apos;s admin can restore it in the members&apos; app.</p>
        <div><button className="btn secondary" onClick={backup}>Download backup</button></div>
      </section>
    </div>
  )
}
