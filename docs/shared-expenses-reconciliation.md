# Connecting people and reconciling shared expenses

How Buddi links two people who already share expenses, without double counting and without changing anyone's account balance.

## The problem

Person A already has shared expenses recorded with person B. A invites B by email and B accepts. B then imports a CSV of their own bank movements. Some of those rows may be the same purchases A recorded as shared. If both are imported as independent expenses, B sees the same expense twice and their totals are wrong.

**Requirement: linking shared history must never change the final balance B gets from their own import.**

## Flow

1. A invites B and chooses whether to share earlier shared history.
2. B accepts. Nothing is shown or linked before that.
3. B imports a personal CSV. Buddi records the last date the import covers.
4. Buddi suggests matches between imported rows and shared expenses B takes part in.
5. B reviews each suggestion. Date and amount alone are never enough to link automatically.
6. A confirmed match links the existing records; no second expense is created.
7. Payments after the import's last date follow the normal rules and count as new activity.

## Example

A recorded a 20.00 shared subscription split 10.00 / 10.00. When B imports a CSV containing a 20.00 row from the same merchant and confirms the match, Buddi links the bank row to the shared expense. The real payer, the total and each person's share are all kept, and the bank movement is not counted a second time.

## No match

- An imported row with no match stays a normal personal transaction.
- A shared expense with no match in the CSV stays a shared historical expense and does not create a bank movement.
- A doubtful match waits for review. Nothing is deleted or merged automatically.

## Matching signals

Close dates, amount and currency, normalised merchant or description, who paid, and participants with their shares. Ambiguous cases always need user review.

## Conceptual model

Keep these separate:

1. **Bank transaction:** an imported movement on the importer's account.
2. **Shared expense:** the original bill, stored once, with payer and participants.
3. **Participant share:** each person's responsibility within the expense.
4. **Reconciliation link:** connects a bank transaction to a shared expense when they are the same event.
5. **Import snapshot:** the last date and final balance of an import, so the invariant can be checked.

Never copy a shared expense into each participant's account as another transaction.

## Acceptance criteria

- [ ] The other person sees no shared history until they accept.
- [ ] Accepting does not import the inviter's personal income and expenses.
- [ ] Importing a CSV preserves the computed final balance.
- [ ] Linking earlier shared expenses does not change that balance.
- [ ] A confirmed match never creates a duplicate expense.
- [ ] Doubtful cases require review.
- [ ] A shared expense missing from the CSV does not become a bank transaction.
- [ ] Movements after the import's last date can be added as new activity.
- [ ] The real payer, total and each share are preserved.
- [ ] Settlements are not counted as new expenses.

## Implementation notes

The current implementation is in `supabase/migrations/202612230001_shared_reconciliation.sql`: `connections.share_from`, `connections.opening`, `accounts.history_through` and `shared_items.original` carry the rules above. See [DATA_MODEL.md](DATA_MODEL.md).
