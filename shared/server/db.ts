// Copied from mandal-savings by scripts/sync-shared.mjs. Do not edit here.
import pg from 'pg'

export interface Db {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>
  /** Run `fn` in a transaction; any error rolls everything back. */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>
}

export function postgres(url: string): Db & { close(): Promise<void> } {
  const pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000 })
  // Without a listener, a dropped idle connection would crash the process.
  pool.on('error', (e) => console.error('db connection lost', e.message))
  return {
    query: (sql, params) => pool.query(sql, params),
    async tx(fn) {
      const client = await pool.connect()
      const inner: Db = {
        query: (sql, params) => client.query(sql, params),
        tx: (f) => f(inner),
      }
      try {
        await client.query('begin')
        const out = await fn(inner)
        await client.query('commit')
        return out
      } catch (e) {
        await client.query('rollback')
        throw e
      } finally {
        client.release()
      }
    },
    close: () => pool.end(),
  }
}

/** Every row of a register belongs to one mandal, and can only point to rows of that same mandal. */
const SCHEMA = [
  `create table mandals (
    id serial primary key,
    settings jsonb not null,
    created_at timestamptz not null default now()
  )`,
  `create table accounts (
    mandal_id int not null references mandals,
    id int not null,
    person text not null,
    label text not null,
    is_owner boolean not null default false,
    primary key (mandal_id, id),
    unique (mandal_id, label)
  )`,
  `create table savings (
    mandal_id int not null,
    account_id int not null,
    month text not null,
    amount int not null,
    claimed int not null default 0,
    penalty int not null default 0,
    paid_on text,
    primary key (mandal_id, account_id, month),
    foreign key (mandal_id, account_id) references accounts on delete cascade
  )`,
  `create table loans (
    mandal_id int not null,
    id text not null,
    account_id int not null,
    amount int not null,
    deduction_pct double precision not null,
    disbursed int not null,
    emi int not null,
    tenure int not null,
    given_month text not null,
    first_emi_month text not null,
    note text,
    reg_no int,
    borrower_name text,
    guarantor text,
    needs_check boolean not null default false,
    reducing boolean not null default false,
    primary key (mandal_id, id),
    foreign key (mandal_id, account_id) references accounts
  )`,
  `create table emi_paid (
    mandal_id int not null,
    loan_id text not null,
    month text not null,
    amount int not null,
    claimed int not null default 0,
    penalty int not null default 0,
    paid_on text,
    primary key (mandal_id, loan_id, month),
    foreign key (mandal_id, loan_id) references loans on delete cascade
  )`,
  // Usernames are unique across all mandals, because everyone logs in on the same page.
  `create table users (
    id serial primary key,
    mandal_id int not null references mandals,
    username text not null unique,
    name text not null,
    role text not null check (role in ('admin', 'owner', 'member')),
    password_hash text not null,
    active boolean not null default true,
    created_at timestamptz not null default now(),
    unique (id, mandal_id)
  )`,
  `create table user_accounts (
    user_id int not null,
    mandal_id int not null,
    account_id int not null,
    primary key (user_id, account_id),
    foreign key (user_id, mandal_id) references users (id, mandal_id) on delete cascade,
    foreign key (mandal_id, account_id) references accounts on delete cascade
  )`,
  `create table sessions (
    token_hash text primary key,
    user_id int not null references users on delete cascade,
    expires_at timestamptz not null
  )`,
  `create table login_attempts (
    key text primary key,
    count int not null,
    reset_at timestamptz not null
  )`,
]

/** Payments used to be only "paid or not". Every one of those was a full payment. */
const ADD_AMOUNTS = [
  'alter table savings add column amount int, add column claimed int not null default 0',
  `update savings set amount = (select (value->>'monthlySaving')::int from settings where id = 1)`,
  'alter table savings alter column amount set not null',
  'alter table emi_paid add column amount int, add column claimed int not null default 0',
  `update emi_paid e set amount = case
     when e.month = to_char(to_date(l.first_emi_month, 'YYYY-MM') + make_interval(months => l.tenure - 1), 'YYYY-MM')
     then l.amount - l.emi * (l.tenure - 1) else l.emi end
   from loans l where l.id = e.loan_id`,
  'alter table emi_paid alter column amount set not null',
]

/** The database used to hold a single mandal. It becomes mandal 1, with everything kept. */
const ADD_MANDALS = [
  SCHEMA[0],
  'insert into mandals (settings) select value from settings where id = 1',
  'alter table savings drop constraint savings_account_id_fkey, drop constraint savings_pkey',
  'alter table emi_paid drop constraint emi_paid_loan_id_fkey, drop constraint emi_paid_pkey',
  'alter table loans drop constraint loans_account_id_fkey, drop constraint loans_pkey',
  'alter table user_accounts drop constraint user_accounts_account_id_fkey, drop constraint user_accounts_user_id_fkey',
  'alter table accounts drop constraint accounts_pkey, drop constraint accounts_label_key',
  // The default only fills the existing rows.
  ...['accounts', 'savings', 'loans', 'emi_paid', 'users', 'user_accounts'].flatMap((t) => [
    `alter table ${t} add column mandal_id int not null default 1`,
    `alter table ${t} alter column mandal_id drop default`,
  ]),
  `alter table accounts add primary key (mandal_id, id), add unique (mandal_id, label),
     add foreign key (mandal_id) references mandals`,
  `alter table savings add primary key (mandal_id, account_id, month),
     add foreign key (mandal_id, account_id) references accounts on delete cascade`,
  `alter table loans add primary key (mandal_id, id), add foreign key (mandal_id, account_id) references accounts`,
  `alter table emi_paid add primary key (mandal_id, loan_id, month),
     add foreign key (mandal_id, loan_id) references loans on delete cascade`,
  'alter table users add unique (id, mandal_id), add foreign key (mandal_id) references mandals',
  `alter table user_accounts add foreign key (user_id, mandal_id) references users (id, mandal_id) on delete cascade,
     add foreign key (mandal_id, account_id) references accounts on delete cascade`,
  'drop table settings',
]

/** Loans used to have only interest that is kept back at the start. */
const ADD_REDUCING = ['alter table loans add column reducing boolean not null default false']

/** Payments used to have no penalty and no date. */
const ADD_PENALTY = ['savings', 'emi_paid'].map((t) => `alter table ${t} add column penalty int not null default 0, add column paid_on text`)

const has = async (db: Db, table: string, column: string) =>
  (
    await db.query('select 1 from information_schema.columns where table_schema = current_schema() and table_name = $1 and column_name = $2', [
      table,
      column,
    ])
  ).rows.length > 0

/** Create the tables, or bring an older database up to date. Quick when there is nothing to do. */
export async function ensureSchema(db: Db) {
  const ready = async (x: Db) => (await has(x, 'mandals', 'id')) && (await has(x, 'emi_paid', 'penalty'))
  if (await ready(db)) return
  await db.tx(async (t) => {
    await t.query('select pg_advisory_xact_lock(20250115)') // one server at a time
    if (await ready(t)) return
    const steps = (await has(t, 'mandals', 'id'))
      ? [...((await has(t, 'loans', 'reducing')) ? [] : ADD_REDUCING), ...ADD_PENALTY]
      : !(await has(t, 'settings', 'id'))
        ? SCHEMA
        : [...((await has(t, 'emi_paid', 'amount')) ? [] : ADD_AMOUNTS), ...ADD_MANDALS, ...ADD_REDUCING, ...ADD_PENALTY]
    for (const sql of steps) await t.query(sql)
  })
}
