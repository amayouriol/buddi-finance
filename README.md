# Buddi

**Your budget, with a buddy.**

Buddi is an early-stage portfolio prototype exploring a single experience for everyday budgeting and friend-to-friend expense sharing. The goal is to make personal transactions, shared bills, and who-owes-whom balances feel like one coherent picture.

![Buddi product concept preview showing a personal money overview, shared expense split, and review-before-saving capture flow](assets/buddi-concept-preview.svg)

This repository contains a browser-based prototype connected to a local Supabase stack for single-owner sign-in, groups, and personal/shared expense records.

See [PRODUCT_CONTEXT.md](PRODUCT_CONTEXT.md) for the agreed first-release scope, accounting rules, and AI direction.
The confirmed MVP flows and acceptance criteria are in [MVP_SPEC.md](MVP_SPEC.md).
The proposed ledger entities and export mapping are in [DATA_MODEL.md](DATA_MODEL.md).
The current delivery order and future commit checkpoints are in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Prototype features

- Overview dashboard for balances, monthly spending, categories, and recent activity
- Personal and shared expense entry
- Create reusable groups and add people without requiring them to register
- Shared account names with a default equal split and editable personal share
- Payer tracking: expenses you pay create receivables; expenses paid by someone else create an amount you owe
- Optional browser speech recognition to start filling an expense form
- Split preview that separates your personal expense from personal-account movement and group balances
- Friend balance list derived from recorded shared splits
- Searchable transaction list and mobile layout
- Installable PWA shell with a home-screen icon and cached app interface
- Email one-time-code sign-in captured locally by Mailpit
- Supabase Auth, PostgreSQL, and Row Level Security for local data persistence
- Guided first-use setup for accounts, optional groups, and a first transaction
- Personal account creation with currency and starting balance
- Account editing for name and opening balance; currency locks once an account has transaction history
- Personal income, same-currency transfers, and balance adjustments in the transaction ledger
- Partial and full shared-balance repayments, recorded against a personal account without changing expense totals
- Currency-aware balances and spending charts that keep USD and PEN separate without inventing exchange rates
- Monthly budgets by spending category and income source in USD or PEN, with different amounts for specific months, a yearly view that adds up the months, one table to edit them all, and progress based on personal spending plus the owner's share of shared expenses
- Transaction search and type/currency/date filters, with CSV export of the matching rows
- Local Excel/CSV history preview with normalized expense/income/adjustment rows, paired-transfer checks, and account-mapping warnings; preview does not write to Supabase
- Edit posted personal expenses, income, balance adjustments, transfers, shared expenses, and repayments. Shared-expense edits update the bill and split rows atomically; repayment edits keep the related balance and account movement in sync.

## Run it

Start Docker Desktop and the local Supabase stack from this repository with `supabase start`, then apply pending migrations with `supabase migration up`. Serve this folder on loopback port 3000 with `python -m http.server 3000 --bind 127.0.0.1` and open [http://127.0.0.1:3000](http://127.0.0.1:3000). On a supported phone browser, use its Add to Home Screen or Install option. Enter an email, open [Mailpit](http://127.0.0.1:54324), and enter the one-time code shown in the message. The Supabase JavaScript client is bundled in `assets/vendor`; sign-in and data access need a reachable Supabase server. The service worker caches the app shell; it does not queue offline changes. The app and database remain local; this does not connect a hosted Supabase project.

## Important prototype boundaries

- First-use setup creates a personal account with its currency and starting balance; if setup is skipped, Buddi creates a zero-balance `Cash` account in USD. No Excel rows are imported.
- The history-file preview keeps source category labels and creates missing personal accounts by source name and currency. The explicit import action stores regular transactions, paired transfers, shared-balance receivables/repayments, and refunds using the shared/personal ledger rules. Owner-specific rules (which accounts hold shared balances, who paid, refund rules) go in a git-ignored `importer.local.js`; copy `importer.local.example.js` to start. Without them, rows on a shared-balance account stay in review; opening balances start at zero and need separate reconciliation.
- Editing an opening balance changes the account's starting point without rewriting transactions. Budgets are monthly and category-based; cross-currency transfers remain unavailable until the exchange-rate rule is defined.
- Voice recognition support depends on the browser and permission; all fields remain editable.
- Phone OTP and hosted storage are not connected yet. Receipt images can be attached to a transaction and stored in the local private Supabase bucket. Reading a receipt sends an optimized copy to Gemini only after the user taps **Read receipt**; text and voice suggestions send the description only after the user taps **Suggest fields**. Both require a user-provided local Gemini key.
- To enable local AI drafts, copy `supabase/functions/.env.example` to `supabase/functions/.env`, add your Gemini API key, and restart the local Supabase stack. Never put the key in browser code or commit the `.env` file. Use sample descriptions and receipts while evaluating: Google's Gemini API free tier may use submitted content to improve its products.
- Settlement entries track repayments in Buddi; the app does not send messages or move money externally.

## Product direction

The intended product model keeps personal financial accounts and categories separate from the shared-expense ledger. A shared purchase is saved once, shows the owner's share in personal spending, and derives amounts owed from participant splits. If another person pays, the owner's share remains a personal expense while the amount owed to that payer is tracked separately. This local slice does not import the source workbook or connect to hosted services.

## Stack

Vanilla HTML, CSS, and JavaScript, with a pinned copy of Supabase JS in `assets/vendor`.
