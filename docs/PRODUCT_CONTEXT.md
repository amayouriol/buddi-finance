# Buddi product context

## Goal

Buddi combines a personal money ledger with shared-expense tracking, so one purchase can be recorded once and still tell the truth in both places: your own spending and what friends owe each other. Entry should take as few taps as possible, including by voice or receipt photo, and nothing AI suggests is saved until the user confirms it.

## Principles

- **One record per event.** A shared expense is stored once; splits derive who owes what.
- **Your share is your spending.** Money advanced for others is a receivable, not an expense.
- **Friends do not need accounts.** People in a group are names until they choose to connect their own Buddi account.
- **No invented numbers.** Currencies stay separate and Buddi never makes up an exchange rate.
- **Human in the loop.** Voice, text and receipt capture produce editable drafts.
- **Private by default.** Data is per user, enforced by Row Level Security. Receipt images stay in private storage.

## Accounting rules

1. If you pay a shared bill, the full amount leaves the selected account. Your share counts as personal spending and each other person's share becomes money owed to you.
2. If someone else pays, your share is still personal spending, but no money leaves your account at that moment. You owe the payer that share.
3. A repayment from a friend is an inflow that reduces what they owe. It is not income.
4. A repayment to a friend is an outflow that reduces your debt. It is not a new expense.
5. Transfers between your own accounts and balance adjustments never affect income or expense totals.
6. Group balances stay separate from personal spending totals.

## Capture and AI

- Input can be typed, spoken (browser speech recognition) or a receipt photo.
- A server-side Edge Function holds the AI provider key. The key is never exposed to browser code.
- Data is sent to the provider only after an explicit action, and the result is an editable draft.
- Manual entry always works when AI is unavailable.

## Scope

In scope: accounts in groups, multiple currencies, income, expenses, transfers, balance adjustments, budgets, shared groups and bill splitting, settlements, history import, installable PWA.

Out of scope: bank connections, moving real money, sending messages on the user's behalf, and automatic currency conversion.

See [MVP_SPEC.md](MVP_SPEC.md) for behaviour and acceptance criteria, [DATA_MODEL.md](DATA_MODEL.md) for the database model and [shared-expenses-reconciliation.md](shared-expenses-reconciliation.md) for connecting people and avoiding double counting.
