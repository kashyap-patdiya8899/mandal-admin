'use client'
import Link from 'next/link'
import { Stat } from '@/components/ui'
import { useMandal } from '@/lib/mandal'
import { cashBook, computeStats, emiShort, lastMonth, loanOverdue, accountMissedMonths, monthSummary, openClaims, penaltyNow, rupee, savingShort } from '@/shared/src/lib/calc'
import { monthLabel } from '@/shared/src/lib/months'

export default function Overview() {
  const { id, data: d } = useMandal()
  const s = computeStats(d)
  const now = monthSummary(d, lastMonth(d))
  const claims = openClaims(d).length
  const label = (a: number) => d.accounts.find((x) => x.id === a)?.label
  const late = [
    ...d.accounts.map((a) => ({ key: `s${a.id}`, who: a.label, what: 'Monthly EMI', months: accountMissedMonths(d, a.id), left: savingShort(d, a.id, accountMissedMonths(d, a.id)) + penaltyNow(d, 'saving', accountMissedMonths(d, a.id)) })),
    ...d.loans.map((l) => ({ key: l.id, who: label(l.accountId), what: 'Loan EMI', months: loanOverdue(d, l), left: emiShort(d, l, loanOverdue(d, l)) + penaltyNow(d, 'emi', loanOverdue(d, l)) })),
  ].filter((x) => x.months.length)

  return (
    <div className="stack">
      {claims > 0 && <Link href={`/mandals/${id}/payments`} className="notice warn">{claims} payment{claims > 1 ? 's' : ''} entered by members to confirm</Link>}
      <section className="stats three">
        <Stat label="Cash in hand" value={rupee(s.cashInHand)} />
        <Stat label="Savings received" value={rupee(s.savingsCollected)} />
        <Stat label="Loans to collect" value={rupee(s.outstanding)} note={`${s.activeLoans} active, ${s.closedLoans} closed`} />
        <Stat label="Interest" value={rupee(s.interestEarned)} />
        {(d.settings.penalty || s.penalties > 0) && <Stat label="Penalties received" value={rupee(s.penalties)} />}
        <Stat label="Value per account" value={rupee(s.perAccount)} note={`${d.accounts.length} accounts`} />
        <Stat label={monthLabel(now.month)} value={rupee(now.savingsAmount + now.emiAmount)} note={`of ${rupee(now.savingsExpected + now.emiExpected)}`} />
      </section>
      <section className="card">
        <h2>Late from past months{d.settings.penalty && ', with penalty up to today'}</h2>
        {!late.length && <p className="muted">Nothing. All past months are paid.</p>}
        {late.length > 0 && (
          <div className="table-wrap scroll">
            <table>
              <thead><tr><th>Account</th><th>What</th><th>Months</th><th className="num">Still to pay</th></tr></thead>
              <tbody>{late.map((x) => <tr key={x.key}><td>{x.who}</td><td>{x.what}</td><td>{x.months.map((m) => monthLabel(m)).join(', ')}</td><td className="num">{rupee(x.left)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </section>
      <section className="card">
        <h2>Cash book</h2>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Month</th><th className="num">Opening</th><th className="num">Savings</th><th className="num">Loan EMI</th>{d.settings.reducing && <th className="num">Interest</th>}{d.settings.penalty && <th className="num">Penalty</th>}<th className="num">Loans given</th><th className="num">Closing</th></tr></thead>
            <tbody>
              {cashBook(d).reverse().map((r) => (
                <tr key={r.month}><td>{monthLabel(r.month)}</td><td className="num">{rupee(r.opening)}</td><td className="num">{rupee(r.savings)}</td><td className="num">{rupee(r.emi - r.interest)}</td>{d.settings.reducing && <td className="num">{rupee(r.interest)}</td>}{d.settings.penalty && <td className="num">{rupee(r.penalty)}</td>}<td className="num">{rupee(r.disbursed)}</td><td className="num strong">{rupee(r.closing)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
