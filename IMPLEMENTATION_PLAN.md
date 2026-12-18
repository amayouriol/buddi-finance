# Buddi implementation plan

Status: local working plan, aligned to the Notion Roadmap & Build Plan on 2026-12-07. No commits or pushes are authorized yet.

## Product goal for this build

Finish the personal-finance foundation and a safe, testable CSV/XLSX import flow. The owner should be able to select a workbook, review and correct its mapping, explicitly approve rows, import an approved batch into local Supabase, and verify the resulting account balances and transaction history. The same source batch must not import twice.

Keep the prototype at $0 recurring cost. Parse source files in the browser; do not commit or upload the original workbook. Keep phone OTP, bank connections, cross-currency conversion, and new AI/shared-expense expansion outside this build. Existing shared expenses, settlements, budgets, and AI capture remain in the prototype; stabilize them while import work takes priority.

## Current state

- The static PWA, local Supabase schema, authentication, account ledger, RLS, and local development flow exist.
- A browser-only CSV/XLSX preview detects the legacy ledger format, normalizes transfers, and shows which source accounts would be created. It is read-only; it does not persist imported rows.
- Shared expenses, settlements, budgets, and AI-assisted drafts were implemented ahead of the import-first Notion roadmap. They are prototype features, not exit criteria for the import milestone.
- Completed this session: the browser preview lets the owner choose a worksheet and header row, adjust canonical field-to-column mappings, and refresh the parsed preview without writing data.
- Completed this session: the preview lists every mapped record, preserves source account/category names, identifies which accounts the importer will create, flags assumptions, balance adjustments, duplicates, and parsing errors, and keeps approve/exclude decisions in the browser session. The owner’s screenshot confirmed 406 source rows and 75 paired transfers in the legacy workbook.
- Implemented locally this session: the explicit import action creates missing source-name/currency accounts, writes eligible approved transactions with batch/source-row provenance, excludes unsupported transaction types, and uses file-hash and source-row uniqueness for retry safety. These writes still need local migration/runtime validation.
- Not done: inline correction of parsed rows, exclusion reasons, preserving decisions across refresh, import runtime validation, and full workbook acceptance review.

## Repository structure

| Area | Responsibility |
| --- | --- |
| `index.html`, `app.js`, `styles.css` | Static PWA, screens, local transaction and import-review UI |
| `supabase/migrations/` | Versioned Postgres schema, constraints, RLS, and import-batch changes |
| `supabase/functions/` | Authenticated server-side helpers; keep importer parsing in the browser |
| `README.md` | Run instructions and current prototype boundaries |
| `PRODUCT_CONTEXT.md` | Product intent, accounting rules, privacy boundaries |
| `DATA_MODEL.md` | Workbook mapping and canonical transaction model |
| `MVP_SPEC.md` | Scope and acceptance behavior |
| `IMPLEMENTATION_PLAN.md` | Current delivery order and commit checkpoints |

## Ordered milestones

### 0. Lock the import contract — mostly complete

- Preserve native `Amount` and `Currency`; retain any USD-equivalent snapshot separately.
- Map paired `Transfer-Out` / `Transfer-In` rows into one canonical transfer.
- Treat shared-balance pseudo-accounts named in the local import profile as clearing accounts and flag ambiguous shared-balance rows for review.
- Keep the duplicate `Accounts.1` column in the browser's raw-row preview and leave it unmapped until its meaning is confirmed.
- Confirm the account opening-balance method before calculating imported balances. Never infer a balance from incomplete history.

**Exit:** mapping rules and unresolved cases are visible in `DATA_MODEL.md`; ambiguous rows remain reviewable rather than silently guessed.

### 1. Import persistence foundation — metadata and transaction-key migrations applied locally; behavior validation pending

- Add owner-scoped `import_batches` and `import_rows` metadata with RLS.
- Store source hash, worksheet, mapping version, row counts, status, and source row references.
- Store only approved normalized transaction data and minimal provenance in Supabase. Keep the workbook and unapproved raw rows in the browser.
- Add batch-level idempotency so retrying an interrupted import or confirming the same file again cannot duplicate transactions.

**Exit:** migration applies locally; an owner can create/read only their import metadata; duplicate batch attempts are rejected or resumed safely.

### 2. Parser and mapping review — implemented locally; screenshot confirms workbook counts

- Support CSV/XLSX, worksheet choice, header-row selection, and editable column mapping. Preserve source category labels and automatically create missing accounts with the source name and currency during import. (Owner screenshot confirmed 406 source rows and 75 paired transfers.)
- Show a preview before any write; preserve source row numbers and original values in browser memory for this review session.
- Normalize dates, signed amounts, currency, account, type, category, note, and optional USD-equivalent values.

**Exit:** worksheet/header/column selection and a read-only parsed preview are available locally. Automatic account creation is wired into the explicit write phase; row-level correction and durable review controls remain.

### 3. Trustworthy row review — initial local decisions implemented; correction/mapping remains

- Let the owner edit fields, approve rows, exclude rows, and resolve validation issues. (The current preview supports session-only approve/exclude; inline field edits and exclusion reasons remain.)
- Flag possible duplicates, unmatched transfer legs, card payments, unsupported balance adjustments, and other meaningful review cases. Missing accounts are created automatically by source name and currency during import.
- Never silently classify a transfer, refund, credit-card payment, or shared-balance movement as ordinary spending.

**Exit:** every row is approved or explicitly excluded with a reason; unresolved rows cannot be imported. Not reached: decisions are session-only and inline correction is not implemented.

### 4. Explicit, idempotent import — accounting rules implemented locally; runtime validation pending

- Save only approved normalized rows and the import-batch/source-row references. (Implemented locally; eligible rows require one explicit Import action.)
- Import personal expenses, income, adjustments, and canonical transfer pairs without double-counting.
- Import shared-balance transfers into personal account movements plus receivables/repayments. Apply the profile's refund rules, preserve shared-balance adjustments, and save expenses recorded on a shared-balance account as paid by the person the profile names.
- Make a repeated confirmation of the same batch a safe no-op or a clear resume, never a second copy.
- Refresh the dashboard and account balances from imported transactions.

**Exit:** a confirmed sample batch appears in the transaction list and totals; retrying it creates no duplicates. The import migrations are applied locally; the updated accounting migration is also applied. The importer still needs a browser walkthrough.

### 5. Personal-data acceptance pass — test-ready handoff

- Use an anonymized local copy of the reviewed workbook; do not put its private rows in Git or Notion.
- Account for every source row as approved or explicitly excluded. Check the selected file's actual counts because exports can differ.
- Verify USD/PEN preservation, income/expense direction, transfer pairing, automatic account creation/opening balances, counterpart tags, refunds, and credit-card payment handling.
- Review RLS and the mobile import-review layout before calling the importer ready for owner testing.

**Exit:** the owner can run the full import locally with a clear review step and inspect the imported result.

## Commit checkpoints (future; no commits made)

1. `feat(import): add private import batch schema` — migration, RLS, and idempotency.
2. `feat(import): map CSV and XLSX previews` — worksheet/header selection and mapping (implemented locally; uncommitted).
3. `feat(import): review and approve source rows` — initial session-only approve/exclude controls implemented; inline corrections, exclusions with reasons, and validation resolution remain.
4. `feat(import): persist approved batches` — normalized writes, provenance, retry safety, dashboard refresh.
5. `docs(import): record workbook acceptance results` — anonymized reconciliation and remaining issues.

Keep each checkpoint reviewable. The existing local transaction-edit changes remain uncommitted; do not bundle or commit them without the owner's explicit instruction.

## Deferred until the import milestone is test-ready

- Hosted deployment and public phone access.
- Production Google OAuth configuration; local email OTP via Mailpit remains a development login.
- Phone/SMS OTP, which is not part of the $0 target.
- New AI, shared-group collaboration, bank feeds, alerts, and cross-currency transfers.

## Session rule

Choose one milestone deliverable per work session, state its stopping point, and record actual focused time only when the owner reports it. Keep implementation local; the owner decides when to commit or push.
