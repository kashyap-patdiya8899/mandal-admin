# Mandal Admin

The super admin's panel for every savings mandal. It uses the same database as the members' app (`mandal-savings`), so a mandal made here works in that app at once.

- Create mandals, each with its own admin login
- Per mandal: overview and cash book, members, loans, payments, logins, loan rules, backup

## Run on this computer (practice data)

1. In `mandal-savings`: `npm run dev`. It holds the practice database, so keep it running.
2. In this folder: `npm run dev`, then log in as `superadmin` / `superadmin-local`.

This login exists only in the practice database.

## Live

1. `npm run setup` asks for the live database address and a password, and creates the super admin.
2. Set `DATABASE_URL` in the hosting settings to the same address and deploy.

Run `npm run setup` again to replace a forgotten password.

## Shared rules

`shared/` is a copy of the money and login rules from `mandal-savings`. Change them there, then run `npm run sync` here. `npm test` fails when the copy is out of date.
