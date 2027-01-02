<div align="center">

<img src="assets/readme-banner.svg" alt="Buddi: your budget, with a buddy" width="100%" />

# Buddi

Know what is yours to spend, who owes whom, and where the month went.

[Website](https://amayouriol.github.io/buddi-finance/) · [Product context](docs/PRODUCT_CONTEXT.md) · [MVP spec](docs/MVP_SPEC.md) · [Data model](docs/DATA_MODEL.md)

![Status: prototype](https://img.shields.io/badge/status-prototype-b6e04a?style=flat-square&labelColor=1f2124)
![Stack: vanilla JS + Supabase](https://img.shields.io/badge/stack-vanilla%20JS%20%2B%20Supabase-b6e04a?style=flat-square&labelColor=1f2124)
![PWA](https://img.shields.io/badge/PWA-installable-b6e04a?style=flat-square&labelColor=1f2124)

</div>

## Why Buddi

Budgeting apps treat money as yours alone. Bill-splitting apps only know about the group. Real life mixes both: you pay for a dinner, a friend pays for the trip, and your monthly budget should still tell the truth.

Buddi keeps a **personal ledger** and a **shared-expense ledger** side by side. A shared purchase is saved once, your share shows up in your own spending, and the balances between friends are derived from the splits instead of typed in by hand.

## What it does

### Your money
- **Dashboard** with balances, safe-to-spend today, cash flow, insights, scrolling charts and your own charts built with AI.
- **Accounts organised in groups**, reorderable by drag and drop with mouse or touch.
- **Transactions**: expenses, income, same-currency transfers, balance adjustments and refunds, all editable, with search, filters and CSV export.
- **Budgets** by category and income source, monthly with a yearly view that adds up the months.
- **Multi-currency**: Each currency stays separate. Buddi never invents an exchange rate.

### Money with friends
- **Groups and people** who do not need an account.
- **Split a bill** equally or with custom shares, and record who paid.
- **Connections** between Buddi users for shared balances.
- **Repayments**, partial or full, tracked against a personal account without changing expense totals.

### Less typing, fewer mistakes
- **Capture with AI**: describe an expense by text or voice, or snap a receipt, and get an editable draft. Nothing is saved until you confirm it.
- **Buddy Chat** to ask questions about your own numbers.
- **Excel / CSV importer** with a review step, paired-transfer checks and duplicate detection so re-importing a sheet does not double count.

### Everywhere
- Installable **PWA** with an offline-ready app shell.
- Sign in with an email one-time code or Google.

## Accounting rules

1. A shared expense is stored **once**; participant splits derive what each person owes.
2. Your **share** counts as personal spending. Money you advance for others is a receivable, not spending.
3. If someone else pays, your share is still your expense and the amount you owe them is tracked separately.
4. Repayments move money between accounts and balances, never expense totals.
5. Editing an opening balance changes the starting point without rewriting history.

## Quick start

Requirements: [Docker Desktop](https://www.docker.com/products/docker-desktop/), the [Supabase CLI](https://supabase.com/docs/guides/cli) and Python 3.

```powershell
supabase start
supabase migration up
python -m http.server 3000 --bind 127.0.0.1
```

Then open <http://127.0.0.1:3000>, enter an email and read the one-time code in [Mailpit](http://127.0.0.1:54324).

On a phone browser, use **Add to Home Screen** to install it.

### Optional: AI drafts

1. Copy `supabase/functions/.env.example` to `supabase/functions/.env`.
2. Add your own Gemini API key and restart the local Supabase stack.

The key stays on the server side and `.env` is never committed. Use sample descriptions and receipts when trying it out: the Gemini free tier may use submitted content to improve Google products.

### Optional: importing your history

Copy `importer.local.example.js` to `importer.local.js` and describe rules for your export (which accounts hold shared balances, who paid, refund handling). That file is git-ignored.

## Project layout

| Path | What lives there |
|---|---|
| `index.html`, `styles.css` | App shell and the Charcoal & Soft Lime design system |
| `app.js`, `features.js`, `dashboard.js`, `bill.js`, `connections.js` | App logic by area |
| `supabase/migrations` | PostgreSQL schema with Row Level Security |
| `supabase/functions` | Edge functions for AI transaction and receipt parsing |
| `index.html` | Public home page (animated demos), served at the site root |
| `login/` | Sign-in page (Google), then it hands off to the app |
| `app/` | The app itself (what used to be the root `index.html`) |
| `website/` | Home page styles/scripts and the privacy policy |
| `assets/` | App icons, README banner and site screenshots |
| `docs/` | Product context, MVP spec, data model and shared-expense rules |

## Honest boundaries

- Buddi is an early-stage prototype, not a financial product.
- Settlements are **records**. Buddi does not send messages or move money.
- The service worker caches the app shell but does not queue offline changes.
- Cross-currency transfers wait until an exchange-rate rule is defined.
- Voice recognition depends on your browser and permissions. Every field stays editable.

## Built with

Vanilla HTML, CSS and JavaScript, [Supabase](https://supabase.com) (Auth, PostgreSQL, Storage, Edge Functions) and a pinned copy of Supabase JS in `assets/vendor`.

## Learn more

[Product context](docs/PRODUCT_CONTEXT.md) · [MVP spec](docs/MVP_SPEC.md) · [Data model](docs/DATA_MODEL.md)

## License

Buddi's own code is released under the [MIT License](LICENSE). Third-party pieces keep their own licenses: the bundled Supabase JS copy in `assets/vendor` (MIT), SheetJS (Apache-2.0, loaded from its CDN) and the Manrope and Plus Jakarta Sans fonts (SIL OFL, loaded from Google Fonts). The Buddi name, logo and mascot artwork are not covered by the MIT grant.
