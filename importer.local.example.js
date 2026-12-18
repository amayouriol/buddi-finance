// Copy to importer.local.js (ignored by git) to add your own history-import rules.
// Every field is optional; without this file the importer only uses the generic columns.
window.BUDDI_IMPORT_PROFILE = {
  // Source accounts that track balances with other people instead of holding money.
  sharedBalanceAccounts:['Shared balances'],
  // Group that receives the people and balances read from those accounts.
  sharedGroupName:'Imported shared balances',
  // Values in the Note column that stand for a person.
  personAliases:{ other:'Alex' },
  // Who paid the expenses recorded directly on a shared-balance account.
  defaultPayer:'Alex',
  // Repayments that are really purchase refunds (for example store cashback).
  refundRules:[{ note:'cashback', descriptionIncludes:'store' }]
};
