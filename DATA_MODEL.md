# Buddi data model proposal

Status: local Supabase has the schema, import-batch metadata, and transaction-level source keys applied. The browser preview can import approved supported rows and create missing accounts by source name and currency. No workbook rows have been imported and no hosted Supabase project is connected. New accounts start at zero; imported history does not infer an opening balance. See migrations in `supabase/migrations/`.

## What the reviewed exports tell us

The newly supplied 2026 workbook has 406 source rows, including personal expense/income records and 75 mirrored transfer pairs. An earlier reviewed workbook had 316 rows and 58 pairs, so counts vary by export period. The 2026 file contains USD and PEN, a native `Amount`/`Currency` pair, a separate USD-equivalent field, and a `Note` column; `Description` and `Subcategory` are often blank.

| Existing export field / pattern | Meaning for the new model |
|---|---|
| `Period` | Transaction date/time (`occurred_at`). |
| `Income/Expense = Exp.` | Personal expense, unless the row is a balance correction that needs separate treatment. |
| `Income/Expense = Income` | Personal income. |
| `Transfer-Out` + `Transfer-In` | Two mirrored account legs for one transfer. The 2026 export has 75 of each (75 pairs); the earlier export had 58 pairs. Store one canonical transfer with source and destination account IDs; create both account balance effects from that record. |
| `Accounts` and `Category` on transfer rows | The row's account and its counterpart account, rather than an expense category. Normalize these into `source_account_id` and `destination_account_id`. |
| `Category` on expense/income rows | Expense/income category. Keep category and account as separate fields. |
| `Note` | Preserve as a memo or fallback description when `Description` is blank. When both legs have a note, equal notes disambiguate same-date, same-amount transfer pairs. |
| Shared-balance pseudo-account (for example an account named after a bill-splitting app) | A clearing representation for shared balances, not a personal cash account. The owner names these accounts in a local, git-ignored import profile (`importer.local.js`; see `importer.local.example.js`). A transfer from a personal account to it with a person's name in `Note` increases the amount that person owes the owner; the reverse direction records a repayment and reduces that receivable. Store one shared-balance movement per mirrored pair, with the personal account movement on the same canonical transaction. The profile can map note values to people and mark specific repayments as purchase refunds. |
| Expenses recorded on a shared-balance account | When the profile names who paid them, they are the owner's own expenses paid by that person. Import each as a posted shared expense paid by that person with a single owner split for the full bill: it counts fully in personal spending and its category, moves no personal account, and adds the full amount to what the owner owes the payer. The owner can edit one later if it was actually split. Without a named payer they stay in review. |
| `Balance Update` on a shared-balance account | A shared-balance adjustment. Preserve its direction as a separate shared-ledger adjustment; do not invent a personal-account movement. The owner may later assign it to the person it applies to. |
| `Amount` + `Currency` | Original amount and currency. Preserve the source values exactly. |
| `USD` | USD-equivalent snapshot. Preserve it as a historical converted value; do not recompute historical values using today's exchange rate. |
| `Balance Update` category | Owner confirmed this is an account-balance adjustment, separate from income and expense reporting. Normalize as `balance_adjustment`; preserve the source row's direction (`Income` increases the account, `Exp.` decreases it) while excluding it from income/expense totals. |
| Counterpart / tag column | A counterpart account label on some exports. It does not identify the group, members, or each person's share by itself. When absent, the transfer counterpart may appear in `Category`. |
| `Accounts.1` | A second field with a duplicate header and numeric values. Its business meaning is unclear; exclude from the canonical model until the owner explains it. |
| `Subcategory` | Empty in the reviewed export; make optional and do not require it for the MVP. |

For the 2026 workbook, date, direction, account pair, native amount, currency, and USD-equivalent values reconcile across all 75 transfer pairs. The three pairs sharing the same date and amount are distinguishable by matching `Note` values. This supports saving each transfer once and applying one debit plus one credit. Missing source accounts should be created by name and currency; opening balances still need a reconciliation rule.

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

`AUTH_USER` is the single owner in the first release. A `GROUP_MEMBER` is normally just a name; its optional auth-user link stays empty until multi-user collaboration is a separate feature. The owner's allocation is represented by one `splits` row with `is_owner = true` and no `group_member_id`; `group_members` contains the named friends.

## Proposed records

### `profiles`

- `user_id` (primary key and auth identity)
- `display_name`, `locale`, `time_zone`, `default_currency`
- `onboarding_completed_at` or a small onboarding state

### `accounts`

- `id`, `owner_id`, `name`, owner-defined `group_name`, `currency`, `opening_balance`, `is_active`
- The app calculates a current balance from the opening balance and posted account movements. It does not overwrite the opening balance when a transaction is added.

### `groups` and `group_members`

- `groups`: `id`, `owner_id`, `name`, `created_at`
- `group_members`: `id`, `group_id`, `display_name`, nullable `linked_user_id`
- The owner is represented by an explicit owner split row, allowing every shared bill to have one allocation for the owner and one for each friend.
- A group name such as the legacy `Splitwise` account must not be assumed to equal a particular trip, household, or friend group.

### `transactions`

One canonical record per event. Suggested columns:

- Identity/ownership: `id`, `owner_id`, `type` (including `balance_adjustment`), `status` (`draft` or `posted`)
- Description: `description`, `occurred_at`, optional `note`, `capture_source`
- Money: `amount`, `currency`, optional `usd_amount_snapshot`, optional `usd_rate_snapshot`
- Personal classification: optional `category_id`, optional `account_id`
- Transfers: optional `source_account_id`, `destination_account_id`
- Import provenance: nullable `import_batch_id` and `import_source_row_number`; a unique batch/source-row key prevents a retry from duplicating the transaction.
- Shared expense: optional `group_id`, `payer_member_id`, and the account used only when the owner paid
- Settlement: `type` (`settlement_received` or `settlement_paid`), optional `group_id`, `counterparty_member_id`, and `account_id`

Use an exact decimal type in the database, not binary floating point. The initial enabled currencies are USD and PEN (two decimal places). If a transfer moves value between accounts denominated in different currencies, the schema must capture the source amount/currency and destination amount/currency plus the applied rate and any fee; the current export review did not establish that rule.

### `splits`

- `transaction_id`, `group_member_id`, `share_amount`
- Shared expenses include the owner's split and the other participants' splits. The sum must equal the shared bill in its original currency, with cent rounding allocated deterministically.
- The owner's split is the personal expense amount. The group's other shares drive receivables when the owner paid.
- A shared expense is created as a draft, its split rows are added, then it is marked posted. A deferred database constraint checks one owner allocation and that all allocations sum to the bill total at commit.

### Settlement transactions

- Store settlements as rows in `transactions` with `type` set to `settlement_received` or `settlement_paid`.
- Include `group_id`, `counterparty_member_id`, and `account_id`; the shared transaction fields hold amount, currency, date, and note.
- A received settlement credits a personal account and reduces a receivable; a paid settlement debits an account and reduces a debt. Neither is categorized as new income or expense.
- Partial settlement is supported. The remaining balance is derived from shared expense obligations and settlements, rather than manually zeroed.

### `attachments`

- `id`, `owner_id`, `transaction_id`, `private_storage_path`, `mime_type`, `created_at`
- Keep receipt objects private and authorize access through the owner's session. Store AI extraction suggestions only as draft data until confirmed.

### Import metadata: `import_batches` and `import_rows`

- `import_batches` stores owner, lowercase SHA-256 of the source file, format, selected worksheet, column-mapping configuration/version, status, row counts, and timestamps.
- A unique `(owner_id, source_sha256)` key makes the same source file resume or return its existing batch rather than create a second import.
- `import_rows` stores the batch/owner, worksheet and source row number, review/import outcome, a machine-readable outcome code, and an optional link to the resulting transaction.
- A unique `(import_batch_id, source_sheet, source_row_number)` key prevents one source row from being recorded twice within a batch.
- Keep workbook bytes and original/unapproved cell values in browser memory only. Persist approved normalized transactions and minimal provenance; do not place descriptions, raw rows, or free-text errors in import metadata.
- Both tables have owner-scoped RLS. The initial migration grants authenticated users select/insert/update and no delete; deletion/recovery behavior can be designed with the import UI later.

The import metadata migration is `supabase/migrations/202612070001_import_batches.sql`. It has been applied to the local Supabase stack. Owner-level access and duplicate-batch behavior still need application-level validation before importing source rows.

## Account and report calculations

- Personal expense: debit its selected account; add the full amount to expense reporting.
- Personal income: credit its selected account; add the full amount to income reporting.
- Purchase refund: credit the account and reduce expense reporting when matched to the original purchase; do not count the refund as ordinary income. A refund that differs by a few cents from a same-day cashback income row needs duplicate review.
- Transfer: debit the source account and credit the destination account; affect neither income nor expense reporting.
- Balance adjustment: increase or decrease the selected account using the recorded direction; affect neither income nor expense reporting.
- Shared bill paid by owner: debit the selected account by the full bill; report only the owner's split as personal expense; add other participants' shares to receivables.
- Shared bill paid by someone else: no owner account movement; report the owner's split as personal expense; add the owner's amount owed to that payer.
- Expense paid entirely for the owner by someone else: a shared expense with the payer and only an owner split equal to the bill. Report the full amount as personal expense in its category and add it to what the owner owes the payer.
- Shared-balance adjustment: may name the group member it applies to (an increase means they owe the owner more). Without a person it stays an unassigned shared-ledger adjustment.
- Multi-currency accounts: accounts with the same name in one group are shown as one account with a balance per currency and an approximate USD total from each movement's stored USD snapshot (never a current rate). A user setting for the total and its rate source is planned.
- Received/paid settlement: post a personal account credit/debit and reduce the matching group balance; exclude it from income/expense reports.
- Shared-balance receivable: debit the named personal account and increase the named person's receivable in one canonical transaction; it is neither a transfer to a real account nor ordinary expense/income.
- Purchase refund: credit the destination personal account and subtract from personal spending; keep a possible matching cashback row in review to prevent double counting.
- Shared-balance adjustment: preserve the direction without changing a personal account or assigning an unknown person.
- Balance correction: use a dedicated `balance_adjustment` type and preserve whether it increases or decreases the account. Do not classify it as income/expense.

## Security and service boundary

- Use the authenticated user ID as `owner_id` on every personal row and enforce Row Level Security on all database tables and private storage.
- Do not trust an `owner_id` supplied by the browser; derive access from the authenticated session.
- Keep the Gemini secret in a server-side function. The browser submits a deliberate capture request and receives a structured draft; only the owner's confirmation creates a posted transaction.
- Configure OTP rate limits and CAPTCHA and check SMS costs for the owner's country before live phone sign-in.

## Decisions to close before production use and any historical import

1. What is the meaning of the numeric `Accounts.1` duplicate field? Until resolved, ignore it for import.
2. Does the owner need historical group/member/split data migrated, or should the MVP start with new group records only? A shared-balance account label alone does not contain those details.
3. Which exchange-rate source and precision should be used for new PEN-to-USD snapshots? Preserve the export's existing `USD` values during any later import.
4. Are cross-currency transfers allowed, and if so, how are both account-side amounts, rate, and fees recorded?

The owner has confirmed how `Balance Update` is classified. Its direction can be carried over from the existing `Income/Expense` field. Imported expenses on a shared-balance account are posted as paid by the person the profile names; the owner can edit any that were actually split.

## Expense types, icons and categories

- A **type** says what an expense is (bar, taxi, pharmacy). Types are the same for every user and live in `EXPENSE_TYPES` in `icons.js`. Each type has one icon, used on every screen. Type keys are stored, so they are never renamed.
- A **category** belongs to each person. `categoryForType(type)` returns the category that person uses most for a type, or the usual one while they have little history.
- The type is worked out from the description, then the category. It is not stored on transactions. `type_rules` stores what the owner fixed by hand, for one name or a whole category (`source = 'user'`), and what the AI answered about a name the rules did not know (`source = 'ai'`). The owner's choice always wins.
- An unknown name is sent once to Google AI (Gemini) through `parse-transaction`, with the type list and the owner's category names. Amounts, dates, accounts, history and names of known people are not sent.
- Prepared for later, not built: when shared expenses reach a friend's own Buddi, the expense will need to carry its type, and the friend's app will choose the friend's category with `categoryForType`.

## Shared expenses and imported history

Migration: `supabase/migrations/202612230001_shared_reconciliation.sql`. Apply it before publishing the matching app version.

- **What travels.** `connections.share_from` is the day of the invitation: expenses dated on or after it are shared. `first_transaction_id` is the expense the person was invited from, which is also shared. Connections made before this rule have no `share_from` and keep the earlier one.
- **What was pending.** `connections.opening` holds one amount per currency, sent only if the inviter chooses to and recorded only if the recipient accepts it. It is a shared-balance adjustment with a note: no account moves and it is not spending.
- **One payment, one record.** Linking a shared payment to a row that is already in an account turns that row into the shared expense or settlement, with the same account and amount, so the balance does not move. `shared_items.original` keeps the row as it was, to restore it if the link is undone.
- **Closed history.** `accounts.history_through` is the last day an import covers. A shared payment dated on or before it is linked or changes only the debt; it cannot be added to that account as a new movement. Later payments count normally.
- **Edits by the other person.** They never move the recipient's account. The item becomes `changed` or `withdrawn` and the recipient decides.
