'use client'
import Link from 'next/link'
import { useParams, usePathname } from 'next/navigation'
import { MandalProvider, useMandal } from '@/lib/mandal'

const TABS = [['', 'Overview'], ['/members', 'Members'], ['/loans', 'Loans'], ['/payments', 'Payments'], ['/logins', 'Logins'], ['/settings', 'Settings']]

export default function MandalLayout({ children }: LayoutProps<'/mandals/[id]'>) {
  const id = Number(useParams<{ id: string }>().id)
  return (
    // The key starts fresh for another mandal, so that one never shows the other's data.
    <MandalProvider key={id} id={id}>
      <Head id={id} />
      {children}
    </MandalProvider>
  )
}

function Head({ id }: { id: number }) {
  const { data, saving } = useMandal()
  const path = usePathname()
  return (
    <div className="mandal-head">
      <Link href="/" className="small">‹ All mandals</Link>
      <h1>{data.settings.mandalName}{saving && <span className="muted small"> Saving…</span>}</h1>
      <nav className="tabs">
        {TABS.map(([to, label]) => (
          <Link key={to} href={`/mandals/${id}${to}`} aria-current={path === `/mandals/${id}${to}` ? 'page' : undefined}>{label}</Link>
        ))}
      </nav>
    </div>
  )
}
