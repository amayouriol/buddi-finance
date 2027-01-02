# Buddi: behaviour and acceptance spec

## Users and flows

A user installs Buddi as a PWA, records personal and shared money activity in a few steps, and trusts that it is saved to their account in the cloud. Friends are names in the user's ledger and do not need to register.

### Capabilities

- Sign in with an email one-time code or Google. The session persists across visits.
- Guided first use: create accounts, optionally create a group, record a first entry. The guide can be skipped and reopened.
- Accounts with a name, group, currency and opening balance. Currency locks after a transaction references the account.
- Personal entries: expense, income, same-currency transfer and balance adjustment, all editable after saving.
- Shared expenses: group, total, category, participants, payer and an editable share, with an equal split by default. Edits update the bill and splits atomically.
- Settlements: partial or full, recorded against an account without affecting income or expense totals.
- Monthly and yearly budgets by category and income source.
- AI-assisted capture by text, voice or receipt photo (English and Spanish), always producing an editable draft.
- History import from CSV or Excel with review, transfer pairing and duplicate detection.

### Money movement by event

| Event | Account movement | Income / expense report | Shared balance |
|---|---|---|---|
| User pays a shared bill | Full bill leaves the selected account | Only the user's share is expense | Others owe their shares |
| Someone else pays | None yet | The user's share is expense | User owes that share to the payer |
| Friend repays the user | Enters the selected account | Not income | Reduces the receivable |
| User repays a friend | Leaves the selected account | Not expense | Reduces the debt |
| Transfer between own accounts | Out of source, into destination | Neither | None |
| Balance adjustment | Changes the account balance | Neither | None |

## Architecture

- **PWA frontend** in vanilla HTML, CSS and JavaScript: forms, review screens, microphone and camera capture, offline-ready app shell.
- **Supabase Auth** for identity and sessions.
- **PostgreSQL** for accounts, transactions, groups, members, budgets and import metadata, with Row Level Security on every table.
- **Private object storage** for receipt photos. No public URLs.
- **Edge Functions** call the AI provider with a server-held secret and return structured drafts.
- **AI boundary:** data is sent only after the user taps submit, raw audio is not retained, and a human confirms before anything is saved.

## Acceptance criteria

### Core
- A transaction saved on one device is available after sign-in on another.
- Another authenticated user cannot read or change the user's rows.
- Paid-by-user and paid-by-friend shared expenses produce the movements in the table above.
- Split shares sum exactly to the total, including odd-cent cases.
- Partial repayments update the remaining balance without changing expense or income totals.
- Transfers and balance adjustments change account balances but not income or expense totals.

### AI capture
- Text, voice and receipt flows produce drafts, never committed transactions.
- Every proposed field can be corrected before saving.
- If amount, currency, payer or split is ambiguous, the app asks rather than guessing.
- Manual entry remains usable when AI is unavailable or its quota is exhausted.

### Import
- Re-importing the same file never double counts.
- Ambiguous rows stay in review until approved.
- Approved rows are saved with minimal provenance and the dashboard refreshes.

## Speed targets

- A straightforward personal expense in under 15 seconds.
- A straightforward shared expense in under 30 seconds after choosing a group.
