# Buddi data model

This document describes the core database model behind Buddi: accounts, transactions, shared expenses, settlements and imports. The schema lives in `supabase/migrations/`, and every table is protected by Row Level Security.

## History import mapping

Buddi can import a CSV or Excel export of past transactions. Column names vary between tools, so the importer maps them in a review step before anything is saved. A typical export maps like this:

| Source field / pattern | Meaning in Buddi |
|---|---|
| Date / period | `occurred_at`. |
| Expense row | Personal expense, unless it is a balance correction. |
| Income row | Personal income. |
| Transfer-out + transfer-in rows | Two mirrored legs of one transfer. Stored once, with a source and a destination account; both balance effects derive from that record. |
| Account and category on transfer rows | The row's account and its counterpart account, normalised into `source_account_id` and `destination_account_id`. |
| Category on expense/income rows | Expense or income category, kept separate from the account. |
| Note | Memo or fallback description. Equal notes disambiguate same-date, same-amount transfer pairs. |
| Shared-balance account (for example one named after a bill-splitting app) | A clearing account for shared balances, not a cash account. Which accounts these are, who paid and how refunds are treated are described in a local, git-ignored import profile (`importer.local.js`; see `importer.local.example.js`). A transfer into it that names a person increases what that person owes the user; the reverse direction records a repayment. |
| Expenses recorded on a shared-balance account | When the profile names who paid, they are imported as shared expenses paid by that person with a single split for the user: the full amount counts as personal spending and adds to what the user owes the payer. Without a named payer they stay in review. |
| Balance update on a shared-balance account | A shared-ledger adjustment that keeps its direction and moves no personal account. It can later be assigned to a person. |
| Amount + currency | Original amount and currency, preserved exactly. |
| USD-equivalent column | Historical converted value, kept as a snapshot and never recomputed with today's rate. |
| Balance update category | A balance adjustment (`balance_adjustment`): income direction raises the account, expense direction lowers it, and it is excluded from income and expense totals. |
| Subcategory | Optional. |
| Unrecognised columns | Excluded from the canonical model until mapped. |

Transfer pairs are matched by date, direction, account pair, amount and currency. Missing accounts are created by name and currency, and imported history never infers an opening balance.

## Entity relationships

```mermaid
erDiagram
    AUTH_USER ||--|| PROFILE : owns
    AUTH_USER ||--o{ ACCOUNT : owns
    AUTH_USER ||--o{ GROUP : owns
    GROUP ||--o{ GROUP_MEMBER : contains
    AUTH_USER ||--o{ TRANSACTION : records
    ACCOUNT o|--o{ TRANSACTION : affects
    GROUP o|--o{ TRANSACTION : contextualizes
    GROUP_MEMBER o|--o{ TRANSACTION : pays_or_receives
    TRANSACTION ||--o{ SPLIT : allocates
    GROUP_MEMBER ||--o{ SPLIT : assigned_to
    TRANSACTION ||--o{ ATTACHMENT : has
    ACCOUNT o|--o{ TRANSACTION : receives_or_pays_settlement
    GROUP_MEMBER o|--o{ TRANSACTION : settlement_counterparty
```

`AUTH_USER` is the account holder. A `GROUP_MEMBER` is normally just a name; its optional auth-user link is filled when that person connects their own Buddi account. The holder's allocation is represented by one `splits` row with `is_user = true` and no `group_member_id`; `group_members` contains the named friends.

## Proposed records

### `profiles`

- `user_id` (primary key and auth identity)
- `display_name`, `locale`, `time_zone`, `default_currency`
- `onboarding_completed_at` or a small onboarding state

### `accounts`

- `id`, `owner_id`, `name`, user-defined `group_name`, `currency`, `opening_balance`, `is_active`
- The app calculates a current balance from the opening balance and posted account movements. It does not overwrite the opening balance when a transaction is added.

### `groups` and `group_members`

- `groups`: `id`, `owner_id`, `name`, `created_at`
- `group_members`: `id`, `group_id`, `display_name`, nullable `linked_user_id`
- The user is represented by an explicit user split row, allowing every shared bill to have one allocation for the user and one for each friend.
- A shared-balance account label must not be assumed to equal a particular trip, household or friend group.

### `transactions`

One canonical record per event. Suggested columns:

- Identity/ownership: `id`, `owner_id`, `type` (including `balance_adjustment`), `status` (`draft` or `posted`)
- Description: `description`, `occurred_at`, optional `note`, `capture_source`
- Money: `amount`, `currency`, optional `usd_amount_snapshot`, optional `usd_rate_snapshot`
- Personal classification: optional `category_id`, optional `account_id`
- Transfers: optional `source_account_id`, `destination_account_id`
- Import provenance: nullable `import_batch_id` and `import_source_row_number`; a unique batch/source-row key prevents a retry from duplicating the transaction.
- Shared expense: optional `group_id`, `payer_member_id`, and the account used only when the user paid
- Settlement: `type` (`settlement_received` or `settlement_paid`), optional `group_id`, `counterparty_member_id`, and `account_id`

Use an exact decimal type in the database, not binary floating point. Amounts carry their own currency and are never converted implicitly. If a transfer moves value between accounts denominated in different currencies, the schema must capture the source amount/currency and destination amount/currency plus the applied rate and any fee; Buddi does not invent exchange rates.

### `splits`

- `transaction_id`, `group_member_id`, `share_amount`
- Shared expenses include the user's split and the other participants' splits. The sum must equal the shared bill in its original currency, with cent rounding allocated deterministically.
- The user's split is the personal expense amount. The group's other shares drive receivables when the user paid.
- A shared expense is created as a draft, its split rows are added, then it is marked posted. A deferred database constraint checks one user allocation and that all allocations sum to the bill total at commit.

### Settlement transactions

- Store settlements as rows in `transactions` with `type` set to `settlement_received` or `settlement_paid`.
- Include `group_id`, `counterparty_member_id`, and `account_id`; the shared transaction fields hold amount, currency, date, and note.
- A received settlement credits a personal account and reduces a receivable; a paid settlement debits an account and reduces a debt. Neither is categorized as new income or expense.
- Partial settlement is supported. The remaining balance is derived from shared expense obligations and settlements, rather than manually zeroed.

### `attachments`

- `id`, `owner_id`, `transaction_id`, `private_storage_path`, `mime_type`, `created_at`
- Keep receipt objects private and authorize access through the user's session. Store AI extraction suggestions only as draft data until confirmed.

### Import metadata: `import_batches` and `import_rows`

- `import_batches` stores the user, lowercase SHA-256 of the source file, format, selected worksheet, column-mapping configuration/version, status, row counts, and timestamps.
- A unique `(owner_id, source_sha256)` key makes the same source file resume or return its existing batch rather than create a second import.
- `import_rows` stores the batch and user, worksheet and source row number, review/import outcome, a machine-readable outcome code, and an optional link to the resulting transaction.
- A unique `(import_batch_id, source_sheet, source_row_number)` key prevents one source row from being recorded twice within a batch.
- Keep source-file bytes and original/unapproved cell values in browser memory only. Persist approved normalized transactions and minimal provenance; do not place descriptions, raw rows, or free-text errors in import metadata.
- Both tables have user-scoped RLS. The initial migration grants authenticated users select/insert/update and no delete; deletion/recovery behavior can be designed with the import UI later.

The import metadata migration is `supabase/migrations/202612070001_import_batches.sql`.

## Account and report calculations

- Personal expense: debit its selected account; add the full amount to expense reporting.
- Personal income: credit its selected account; add the full amount to income reporting.
- Purchase refund: credit the account and reduce expense reporting when matched to the original purchase; do not count the refund as ordinary income. A refund that differs by a few cents from a same-day cashback income row needs duplicate review.
- Transfer: debit the source account and credit the destination account; affect neither income nor expense reporting.
- Balance adjustment: increase or decrease the selected account using the recorded direction; affect neither income nor expense reporting.
- Shared bill paid by the user: debit the selected account by the full bill; report only the user's split as personal expense; add other participants' shares to receivables.
- Shared bill paid by someone else: no user account movement; report the user's split as personal expense; add the user's amount owed to that payer.
- Expense paid entirely for the user by someone else: a shared expense with the payer and only an user split equal to the bill. Report the full amount as personal expense in its category and add it to what the user owes the payer.
- Shared-balance adjustment: may name the group member it applies to (an increase means they owe the user more). Without a person it stays an unassigned shared-ledger adjustment.
- Multi-currency accounts: accounts with the same name in one group are shown as one account with a balance per currency and an approximate USD total from each movement's stored USD snapshot (never a current rate). A user setting for the total and its rate source is planned.
- Received/paid settlement: post a personal account credit/debit and reduce the matching group balance; exclude it from income/expense reports.
- Shared-balance receivable: debit the named personal account and increase the named person's receivable in one canonical transaction; it is neither a transfer to a real account nor ordinary expense/income.
- Purchase refund: credit the destination personal account and subtract from personal spending; keep a possible matching cashback row in review to prevent double counting.
- Shared-balance adjustment: preserve the direction without changing a personal account or assigning an unknown person.
- Balance correction: use a dedicated `balance_adjustment` type and preserve whether it increases or decreases the account. Do not classify it as income/expense.

## Security and service boundary

- Use the authenticated user ID as `owner_id` on every personal row and enforce Row Level Security on all database tables and private storage.
- Do not trust an `owner_id` supplied by the browser; derive access from the authenticated session.
- Keep the Gemini secret in a server-side function. The browser submits a deliberate capture request and receives a structured draft; only the user's confirmation creates a posted transaction.
- Configure OTP rate limits and CAPTCHA before enabling any live sign-in.

## Open design questions

1. Which exchange-rate source and precision to use for new USD snapshots. Imported snapshots are always preserved.
2. Whether cross-currency transfers are allowed and how both account-side amounts, rate and fees are recorded.

## Expense types, icons and categories

- A **type** says what an expense is (bar, taxi, pharmacy). Types are the same for every user and live in `EXPENSE_TYPES` in `icons.js`. Each type has one icon, used on every screen. Type keys are stored, so they are never renamed.
- A **category** belongs to each person. `categoryForType(type)` returns the category that person uses most for a type, or the usual one while they have little history.
- The type is worked out from the description, then the category. It is not stored on transactions. `type_rules` stores what the user fixed by hand, for one name or a whole category (`source = 'user'`), and what the AI answered about a name the rules did not know (`source = 'ai'`). The user's choice always wins.
- An unknown name is sent once to Google AI (Gemini) through `parse-transaction`, with the type list and the user's category names. Amounts, dates, accounts, history and names of known people are not sent.
- Prepared for later, not built: when shared expenses reach a friend's own Buddi, the expense will need to carry its type, and the friend's app will choose the friend's category with `categoryForType`.

## Shared expenses and imported history

Migration: `supabase/migrations/202612230001_shared_reconciliation.sql`. Apply it before publishing the matching app version.

- **What travels.** `connections.share_from` is the day of the invitation: expenses dated on or after it are shared. `first_transaction_id` is the expense the person was invited from, which is also shared. Connections made before this rule have no `share_from` and keep the earlier one.
- **What was pending.** `connections.opening` holds one amount per currency, sent only if the inviter chooses to and recorded only if the recipient accepts it. It is a shared-balance adjustment with a note: no account moves and it is not spending.
- **One payment, one record.** Linking a shared payment to a row that is already in an account turns that row into the shared expense or settlement, with the same account and amount, so the balance does not move. `shared_items.original` keeps the row as it was, to restore it if the link is undone.
- **Closed history.** `accounts.history_through` is the last day an import covers. A shared payment dated on or before it is linked or changes only the debt; it cannot be added to that account as a new movement. Later payments count normally.
- **Edits by the other person.** They never move the recipient's account. The item becomes `changed` or `withdrawn` and the recipient decides.
