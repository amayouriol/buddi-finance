const db = window.buddiSupabase;
const state = { user: null, accounts: [], archivedAccounts: [], archivedOpen: false, loansOpen: false, groups: [], members: [], transactions: [], attachments: [], budgets: [], budgetPeriod: { unit:'month', anchor:null }, budgetCurrency: null, editingBudgetId: null, editingAccountId: null, editingTransactionId: null, editingSettlementId: null, friends: [], pendingReceipt: null, receiptPreviewUrl: null, entryKind: 'personal_expense', spendCurrency: null, myShareEdited: false, settlementMemberId: null, settlementCurrency: null, authStep: 'email', onboardingCompleted: false, onboardingStep: 0, onboardingFinishing: false };
state.prefs = {};
state.mainCurrency = 'USD';
let installPrompt = null;
const categories = [
  { name: 'Groceries', color: '#30E48D' }, { name: 'Eating Out', color: '#201F1F' },
  { name: 'Transport', color: '#61A4F4' }, { name: 'House', color: '#CEF62E' },
  { name: 'Fun', color: '#A8A59C' }, { name: 'Life style', color: '#77746C' },
  { name: 'Utilities', color: '#D2CFC6' }, { name: 'Electronics', color: '#C4C1B8' }, { name: 'Other expense', color: '#E4E4E4' }
];
const BUILT_IN_EXPENSE = categories.map(item => ({ ...item }));
let xlsxLoadPromise = null;
let historyPreviewContext = null;
let collapsedAccountGroups = new Set();
let activeAccountDrag = null;
let touchAccountDrag = null;
try { collapsedAccountGroups = new Set(JSON.parse(localStorage.getItem('buddi-collapsed-account-groups') || '[]')); } catch {}
// "$" alone could be any of several countries, so dollars are written US$. A space that never breaks the line goes before the amount.
const money = (amount, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.round((Number(amount) || 0) * 100) / 100 || 0).replace(/^(-?)\$/, '$1US$$\u00a0');
const formatMoney = money;
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const dateLabel = value => new Date(String(value).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric' });
const monthKey = value => String(value).slice(0, 7);
const currentMonth = new Date().toLocaleDateString('en-CA').slice(0, 7);
const accountFor = id => state.accounts.find(account => account.id === id) || state.archivedAccounts.find(account => account.id === id);
// Accounts offered when editing a movement: the active ones, plus any archived account that movement already uses.
const accountsForEdit = tx => state.accounts.concat(state.archivedAccounts.filter(account => tx && [tx.accountId, tx.sourceAccountId, tx.destinationAccountId].includes(account.id)));
const accountTransactions = id => state.transactions.filter(tx => tx.accountId === id || tx.sourceAccountId === id || tx.destinationAccountId === id);
const groupFor = id => state.groups.find(group => group.id === id) || (state.directGroup?.id === id ? state.directGroup : undefined);
// Shared money with people outside any group lives in one hidden "direct" group per owner.
const DIRECT_LABEL = 'Individual';
const isDirectGroup = group => Boolean(group?.is_direct);
const memberFor = id => state.members.find(member => member.id === id);
const splitCents = (amount, count) => { const cents = Math.max(0, Math.round(Number(amount) * 100)); const base = Math.floor(cents / count); const rem = cents % count; return Array.from({ length:count }, (_, i) => (base + (i < rem ? 1 : 0)) / 100); };
// "Me", "yo", "myself"… are always the person using Buddi, who is already in every split. They are never a second person.
const SELF_WORDS = new Set(['me', 'myself', 'i', 'my', 'mine', 'you', 'yourself', 'yo', 'mi', 'conmigo', 'yo mismo', 'yo misma', 'moi', 'self', 'owner', 'user']);
const isSelfName = name => SELF_WORDS.has(String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim());
const participantNames = () => { const seen = new Set(); return document.getElementById('friends').value.split(',').map(v => v.trim()).filter(v => { const k = v.toLowerCase(); if (!v || isSelfName(v) || seen.has(k)) return false; seen.add(k); return true; }); };

function setBusy(button, busy, label) { button.disabled = busy; if (label) button.innerHTML = busy ? 'Please wait…' : label; }
function showAuthError(message) { const box = document.getElementById('auth-error'); box.textContent = message; box.classList.remove('hidden'); }
function showAuth() { document.getElementById('app-shell').classList.add('hidden'); document.getElementById('auth-gate').classList.remove('hidden'); }
function setAuthStep(step) {
  state.authStep = step;
  const codeStep = step === 'code';
  document.getElementById('auth-title').textContent = codeStep ? (window.buddiIsLocal ? 'Check your local inbox' : 'Check your email') : 'Sign in to your space';
  document.getElementById('auth-description').textContent = codeStep ? 'Enter the one-time code sent to ' + document.getElementById('auth-email').value.trim() + '.' : (window.buddiIsLocal ? 'Enter your email. We’ll send a one-time code to the local inbox.' : 'Enter your email. We’ll send you a one-time code.');
  document.getElementById('auth-email-field').classList.toggle('hidden', codeStep);
  document.getElementById('auth-code-field').classList.toggle('hidden', !codeStep);
  document.getElementById('auth-code').required = codeStep;
  document.getElementById('mailpit-link').classList.toggle('hidden', !codeStep || !window.buddiIsLocal);
  document.getElementById('auth-submit').innerHTML = codeStep ? 'Verify code <span>→</span>' : 'Send sign-in code <span>→</span>';
  document.getElementById('auth-error').classList.add('hidden');
  document.getElementById('auth-links')?.classList.toggle('hidden', !codeStep);
}

async function beginAuthentication(event) {
  event.preventDefault();
  const button = document.getElementById('auth-submit');
  const original = state.authStep === 'email' ? 'Send sign-in code →' : 'Verify code →';
  setBusy(button, true);
  try {
    const email = document.getElementById('auth-email').value.trim().toLowerCase();
    if (state.authStep === 'email') {
      const result = await db.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (result.error) throw result.error;
      setAuthStep('code');
      document.getElementById('auth-code').focus();
    } else {
      const result = await db.auth.verifyOtp({ email, token: document.getElementById('auth-code').value.trim(), type: 'email' });
      if (result.error) throw result.error;
      if (!result.data.session) throw new Error('No session was returned. Check the code and try again.');
      await openWorkspace(result.data.session);
    }
  } catch (error) { showAuthError(/signups? not allowed/i.test(error.message || '') ? 'This email does not have access to Buddi yet.' : /expired|invalid/i.test(error.message || '') ? 'That code did not work. Check the digits, or send a new code.' : error.message || 'Could not sign in. Try again.'); }
  finally { setBusy(button, false, original); }
}

/* ---------- Preferences: how things are shown, never what is recorded ---------- */
// Kept on this device and on the sign-in account, so they survive signing out and reach other devices.
const preferencesKey = () => 'buddi-preferences:' + state.user.id;
let preferencesTimer = null;
function loadPreferences(user) {
  let local = {};
  try { local = JSON.parse(localStorage.getItem(preferencesKey()) || '{}') || {}; } catch {}
  const account = user.user_metadata?.buddi_preferences || {};
  state.prefs = Object.assign({ multi:'separate', rate:null }, (local.savedAt || 0) >= (account.savedAt || 0) ? local : account);
  state.budgetCurrency = null;
}
async function syncPreferences() {
  if (!preferencesTimer) return;
  clearTimeout(preferencesTimer);
  preferencesTimer = null;
  try { await db.auth.updateUser({ data:{ buddi_preferences:state.prefs } }); } catch {} // the copy on this device still works
}
function savePreferences(changes) {
  Object.assign(state.prefs, changes, { savedAt:Date.now() });
  try { localStorage.setItem(preferencesKey(), JSON.stringify(state.prefs)); } catch {}
  clearTimeout(preferencesTimer);
  preferencesTimer = setTimeout(syncPreferences, 800);
}
// The currency a view starts with: the last one chosen there, then the main currency.
const startingCurrency = (chosen, available) => [chosen, state.mainCurrency].find(currency => available.includes(currency)) || available[0];

function showOwnerName(user, displayName) {
  const name = displayName || (user.email || 'Buddi owner').split('@')[0].replace(/[._-]+/g, ' ').trim() || 'Buddi owner';
  const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'B';
  state.ownerName = name;
  document.getElementById('owner-name').textContent = name.split(' ')[0];
  document.getElementById('profile-name').textContent = name;
  document.getElementById('profile-avatar').textContent = initials;
}

// The session kept in the browser can be older than the preferences saved from another device, so ask for the account as it is now.
async function freshUser(cached) {
  try {
    const late = new Promise(resolve => setTimeout(resolve, 4000, null));
    const result = await Promise.race([db.auth.getUser(), late]);
    return result?.data?.user?.id === cached.id ? result.data.user : cached;
  } catch { return cached; }
}

async function openWorkspace(session) {
  document.getElementById('auth-gate').classList.add('hidden');
  document.getElementById('app-shell').classList.add('hidden');
  state.user = session.user;
  try {
    const profile = await db.from('profiles').upsert({ id:session.user.id, locale:navigator.language?.slice(0, 2) || 'en', default_currency:'USD' }, { onConflict:'id', ignoreDuplicates:true });
    if (profile.error) throw profile.error;
    const profileResult = await db.from('profiles').select('onboarding_completed_at, display_name, default_currency').eq('id', session.user.id).single();
    if (profileResult.error) throw profileResult.error;
    state.onboardingCompleted = Boolean(profileResult.data.onboarding_completed_at);
    state.mainCurrency = profileResult.data.default_currency || 'USD';
    loadPreferences(await freshUser(session.user));
    await loadWorkspaceData();
    if (state.onboardingCompleted && !state.accounts.length) {
      await ensureStarterAccount();
      await loadWorkspaceData();
    }
    showOwnerName(session.user, profileResult.data.display_name);
    renderAll();
    document.getElementById('app-shell').classList.remove('hidden');
    if (!state.onboardingCompleted) openSetup(0);
  } catch (error) {
    showAuth();
    showAuthError('Could not load your workspace: ' + (error.message || error));
  }
}

async function ensureStarterAccount() {
  const result = await db.from('accounts').select('id').limit(1);
  if (result.error) throw result.error;
  if (result.data.length) return;
  const inserted = await db.from('accounts').insert({ name:'Cash', currency:'USD', opening_balance:0 });
  if (inserted.error) throw inserted.error;
}

// The API returns at most 1000 rows per request, so long histories are read page by page.
async function selectAll(buildQuery, pageSize = 1000) {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const result = await buildQuery().range(from, from + pageSize - 1);
    if (result.error) return result;
    rows.push(...result.data);
    if (result.data.length < pageSize) return { data:rows, error:null };
  }
}

async function loadWorkspaceData() {
  const results = await Promise.all([
    db.from('accounts').select('*').order('created_at'),
    db.from('groups').select('*').order('created_at', { ascending:false }),
    db.from('group_members').select('*').order('created_at'),
    selectAll(() => db.from('transactions').select('*').or('status.eq.posted,and(status.eq.draft,capture_source.eq.import)').order('occurred_at', { ascending:false }).order('created_at', { ascending:false }).order('id')),
    selectAll(() => db.from('transaction_splits').select('*').order('id')),
    db.from('attachments').select('id, transaction_id, storage_path, mime_type'),
    db.from('budgets').select('*').order('category'),
    loadTypeRules(),
    loadUserCategories()
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [accounts, groups, members, savedTransactions, splits, attachments, budgets] = results.map(result => result.data);
  const transactions = savedTransactions.filter(row => row.id !== pendingDelete?.tx.id);
  state.accounts = accounts.filter(account => account.is_active);
  state.archivedAccounts = accounts.filter(account => !account.is_active);
  state.attachments = attachments;
  state.budgets = budgets;
  state.members = members;
  const withMembers = groups.map(group => Object.assign({}, group, { members:members.filter(member => member.group_id === group.id) }));
  state.directGroup = withMembers.find(isDirectGroup) || null;
  state.groups = withMembers.filter(group => !isDirectGroup(group));
  const splitMap = new Map();
  for (const split of splits) { const rows = splitMap.get(split.transaction_id) || []; rows.push(split); splitMap.set(split.transaction_id, rows); }
  state.transactions = transactions.map(row => {
    const own = accountFor(row.account_id);
    const group = groupFor(row.group_id);
    const payer = memberFor(row.payer_member_id);
    const txSplits = splitMap.get(row.id) || [];
    const ownerSplit = txSplits.find(split => split.is_owner);
    return {
      id:row.id, title:row.description, note:row.note || '', category:row.category || '', account:own?.name || '', accountId:row.account_id, status:row.status, captureSource:row.capture_source,
      currency:row.currency, date:String(row.occurred_at).slice(0, 10), amount:Number(row.amount), usdAmount:row.usd_amount_snapshot === null || row.usd_amount_snapshot === undefined ? null : Number(row.usd_amount_snapshot),
      kind:row.type === 'shared_expense' ? 'shared' : row.type, mine:Number(ownerSplit?.share_amount ?? (row.status === 'draft' ? 0 : row.amount)),
      sourceAccountId:row.source_account_id, sourceAccount:accountFor(row.source_account_id)?.name || '',
      destinationAccountId:row.destination_account_id, destinationAccount:accountFor(row.destination_account_id)?.name || '',
      destinationAmount:Number(row.destination_amount ?? row.amount), destinationCurrency:row.destination_currency || row.currency, adjustmentDirection:row.adjustment_direction,
      friends:txSplits.filter(split => !split.is_owner).map(split => memberFor(split.group_member_id)?.display_name).filter(Boolean).concat(row.status === 'draft' && payer ? [payer.display_name] : []),
      groupName:isDirectGroup(group) ? DIRECT_LABEL : group?.name || '', payerName:payer?.display_name || 'You', payerMemberId:row.payer_member_id,
      counterpartyMemberId:row.counterparty_member_id, counterpartyName:memberFor(row.counterparty_member_id)?.display_name || '',
      groupId:row.group_id, splits:txSplits.filter(split => !split.is_owner),
      receiptPath:attachments.find(attachment => attachment.transaction_id === row.id)?.storage_path || ''
    };
  });
  calculateFriendBalances();
  await adoptUsedCategories();
}

const avatarColors = ['coral', 'lavender', 'yellow', 'blue', 'teal'];
function memberColor(memberId) {
  const index = state.members.findIndex(member => member.id === memberId);
  return avatarColors[Math.max(0, index) % avatarColors.length];
}

function calculateFriendBalances() {
  const balances = new Map();
  const addBalance = (memberId, groupId, currency, amount) => {
    const member = memberFor(memberId);
    if (!member) return;
    const key = memberId + ':' + currency;
    const current = balances.get(key) || { memberId, groupId, currency, name:member.display_name, balance:0 };
    current.balance += amount;
    balances.set(key, current);
  };
  for (const tx of state.transactions) {
    if (tx.status === 'draft') continue;
    if (tx.kind === 'shared') {
      if (tx.payerMemberId) addBalance(tx.payerMemberId, tx.groupId, tx.currency, -tx.mine);
      else for (const split of tx.splits) addBalance(split.group_member_id, tx.groupId, tx.currency, Number(split.share_amount));
    } else if (tx.kind === 'shared_receivable') {
      addBalance(tx.counterpartyMemberId, tx.groupId, tx.currency, tx.amount);
    } else if (tx.kind === 'settlement_received') {
      addBalance(tx.counterpartyMemberId, tx.groupId, tx.currency, -tx.amount);
    } else if (tx.kind === 'settlement_paid') {
      addBalance(tx.counterpartyMemberId, tx.groupId, tx.currency, tx.amount);
    } else if (tx.kind === 'shared_balance_adjustment' && tx.counterpartyMemberId) {
      addBalance(tx.counterpartyMemberId, tx.groupId, tx.currency, tx.adjustmentDirection === 'decrease' ? -tx.amount : tx.amount);
    }
  }
  state.friends = [...balances.values()].filter(friend => Math.abs(friend.balance) >= 0.005).map(friend => {
    const group = groupFor(friend.groupId);
    return Object.assign(friend, {
      initial:friend.name.charAt(0).toUpperCase(), color:memberColor(friend.memberId), note:(isDirectGroup(group) ? DIRECT_LABEL : group?.name || 'Shared expenses') + ' · ' + friend.currency,
      amount:Math.abs(friend.balance), owes:friend.balance >= 0
    });
  });
}

function sharedBalanceFor(memberId, currency, excludingTransactionId = null) {
  let balance = 0;
  for (const tx of state.transactions) {
    if (tx.id === excludingTransactionId || tx.currency !== currency || tx.status === 'draft') continue;
    if (tx.kind === 'shared_receivable' && tx.counterpartyMemberId === memberId) balance += tx.amount;
    else if (tx.kind === 'shared') {
      if (tx.payerMemberId === memberId) balance -= tx.mine;
      else if (!tx.payerMemberId) {
        for (const split of tx.splits) if (split.group_member_id === memberId) balance += Number(split.share_amount);
      }
    } else if (tx.counterpartyMemberId === memberId && tx.kind === 'settlement_received') balance -= tx.amount;
    else if (tx.counterpartyMemberId === memberId && tx.kind === 'settlement_paid') balance += tx.amount;
    else if (tx.counterpartyMemberId === memberId && tx.kind === 'shared_balance_adjustment') balance += tx.adjustmentDirection === 'decrease' ? -tx.amount : tx.amount;
  }
  return balance;
}

function accountBalance(account, until = '') {
  let balance = Number(account.opening_balance || 0);
  for (const tx of state.transactions) {
    if (tx.status === 'draft' || (until && tx.date > until)) continue;
    if (tx.kind === 'transfer') {
      if (tx.sourceAccountId === account.id) balance -= tx.amount;
      if (tx.destinationAccountId === account.id) balance += tx.destinationAmount;
      continue;
    }
    if (tx.accountId !== account.id) continue;
    if (tx.kind === 'settlement_received' || tx.kind === 'income' || tx.kind === 'expense_refund' || (tx.kind === 'balance_adjustment' && tx.adjustmentDirection === 'increase')) balance += tx.amount;
    else balance -= tx.amount;
  }
  return balance;
}

// Any three-letter capital code is a currency (EUR, MXN, JPY…); the voice and receipt readers return one, or 'unknown'.
const isCurrencyCode = code => /^[A-Z]{3}$/.test(String(code || ''));
const accountCurrencyOrder = currency => currency === 'PEN' ? 0 : currency === 'USD' ? 1 : 2;
function accountClusterKey(account) { return String(account.name || '').trim().toLowerCase(); }
// Accounts that share a name inside one group are one real account held in several currencies (for example a dual-currency card).
function clusterAccounts(accounts) {
  const clusters = [];
  for (const account of accounts) {
    const existing = clusters.find(cluster => cluster.key === accountClusterKey(account));
    if (existing) existing.members.push(account);
    else clusters.push({ key:accountClusterKey(account), primary:account, members:[account] });
  }
  for (const cluster of clusters) cluster.members.sort((a, b) => accountCurrencyOrder(a.currency) - accountCurrencyOrder(b.currency));
  return clusters;
}
function balanceSummary(accounts) {
  const byCurrency = new Map();
  for (const account of accounts) {
    byCurrency.set(account.currency, (byCurrency.get(account.currency) || 0) + accountBalance(account));
  }
  const currencies = [...byCurrency.keys()].sort((a, b) => accountCurrencyOrder(a) - accountCurrencyOrder(b));
  return { currencies, byCurrency, mixed:currencies.length > 1 };
}
// features.js fills these in with the one exchange rate from Settings.
function approxUsdLabel() { return ''; }
function approxTitle() { return ''; }

function accountLayout() {
  const key = 'buddi-account-layout:' + (state.user?.id || 'local');
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return { key, groups:Array.isArray(saved.groups) ? saved.groups.filter(group => typeof group === 'string' && group.trim()) : [], accountOrder:saved.accountOrder && typeof saved.accountOrder === 'object' ? saved.accountOrder : {}, groupTypes:saved.groupTypes && typeof saved.groupTypes === 'object' ? saved.groupTypes : {} };
  } catch { return { key, groups:[], accountOrder:{}, groupTypes:{} }; }
}
function saveAccountLayout(layout) {
  try { localStorage.setItem(layout.key, JSON.stringify({ groups:layout.groups, accountOrder:layout.accountOrder, groupTypes:layout.groupTypes || {} })); } catch {}
}
// The type of a group decides what its accounts are. A credit card group gets statements and payment alerts.
const GROUP_TYPES = [
  { id:'cash', label:'Cash' }, { id:'credit', label:'Credit card' }, { id:'accounts', label:'Accounts' }, { id:'savings', label:'Savings' },
  { id:'investments', label:'Investments' }, { id:'debit', label:'Debit card' }, { id:'prepaid', label:'Top-up / Prepaid' },
  { id:'overdraft', label:'Overdrafts' }, { id:'loan', label:'Loan' }, { id:'insurance', label:'Insurance' }, { id:'other', label:'Other' }
];
const GROUP_TYPE_ALIASES = { card:'credit', 'credit card':'credit', 'debit card':'debit', 'top-up/prepaid':'prepaid', 'top-up / prepaid':'prepaid', 'prepaid card':'prepaid', 'top up':'prepaid', overdraft:'overdraft', overdrafts:'overdraft', others:'other' };
function defaultGroupType(name) {
  const key = String(name || '').trim().toLowerCase();
  return GROUP_TYPE_ALIASES[key] || (GROUP_TYPES.find(type => type.label.toLowerCase() === key || type.id === key)?.id) || '';
}
function groupTypeOf(name) {
  const saved = accountLayout().groupTypes[String(name || '').trim().toLowerCase()];
  return GROUP_TYPES.some(type => type.id === saved) ? saved : defaultGroupType(name) || 'other';
}
function accountGroupName(account) { return String(account.group_name || 'Other').trim() || 'Other'; }

// The kind the person chose for the group decides its icon; without one, its name does.
function groupIcon(name) {
  const byType = { cash:'coins', credit:'credit-card', debit:'credit-card', accounts:'landmark', savings:'landmark', investments:'landmark' }[groupTypeOf(name)];
  return byType || (/card|tarjeta/i.test(name) ? 'credit-card' : /bank|banco|saving|ahorro/i.test(name) ? 'landmark' : /cash|efectivo/i.test(name) ? 'coins' : 'wallet');
}
// Every amount sits under its currency, in the same column all the way down the page. Nothing is mixed: a card in soles and dollars keeps its two balances.
function accountColumns(currencies, cell) { return '<span class="account-columns">' + currencies.map(currency => cell(currency) || '<span class="account-none" aria-hidden="true">–</span>').join('') + '</span>'; }
const plainAmount = (amount, currency) => money(amount, currency).replace(/^(-?)[^\d-]+/, '$1');
// Everything the person has: accounts, minus cards and accounts below zero, plus what friends owe, minus what is owed to friends.
// Nothing counts twice: a repayment adds to an account and takes the same amount off the debt.
// Loan money raised an account when it arrived, so what is left to pay back is taken away. A loan payment lowers both.
function wholeWorth() {
  const parts = { accounts:new Map(), below:new Map(), owed:new Map(), due:new Map(), loans:new Map(), lent:new Map() }, total = new Map();
  const add = (part, currency, amount) => { if (Math.abs(amount) < 0.005) return; parts[part].set(currency, (parts[part].get(currency) || 0) + amount); total.set(currency, (total.get(currency) || 0) + amount); };
  for (const account of state.accounts) { const balance = accountBalance(account); add(balance < 0 ? 'below' : 'accounts', account.currency, balance); }
  for (const friend of state.friends) add(friend.balance > 0 ? 'owed' : 'due', friend.currency, friend.balance);
  const loans = new Map();
  for (const tx of state.transactions) if (tx.status !== 'draft' && tx.kind === 'balance_adjustment' && tx.category === 'Loan') loans.set(tx.currency, (loans.get(tx.currency) || 0) + (tx.adjustmentDirection === 'increase' ? -tx.amount : tx.amount));
  for (const [currency, amount] of loans) add(amount < 0 ? 'loans' : 'lent', currency, amount);
  return { ...parts, total };
}
// One figure in the main currency when the person chose one total and there is a rate. Otherwise each currency apart.
function worthText(map) {
  const rows = [...map].sort((a, b) => mainFirst(a[0], b[0])), each = rows.map(([currency, amount]) => money(amount, currency)), convert = viewRate() ? intoCurrency(state.mainCurrency) : null;
  if (!rows.length) return { main:[money(0, state.mainCurrency)], each:[] };
  return convert && rows.some(([currency]) => currency !== state.mainCurrency) ? { main:[money(rows.reduce((sum, [currency, amount]) => sum + convert(amount, currency), 0), state.mainCurrency)], each } : { main:each, each:[] };
}
// Loans taken or given, one row for each name: what moved, and what is left.
function loanList() {
  const map = new Map();
  for (const tx of state.transactions) {
    if (tx.status === 'draft' || tx.kind !== 'balance_adjustment' || tx.category !== 'Loan') continue;
    const key = (tx.title || 'Loan') + '|' + tx.currency, item = map.get(key) || { title:tx.title || 'Loan', currency:tx.currency, first:String(tx.date).slice(0, 10), got:0, gave:0, back:0, paid:0 };
    const day = String(tx.date).slice(0, 10); if (day < item.first) item.first = day;
    if (tx.adjustmentDirection === 'increase') { if (item.gave > 0 && !item.got) item.back += tx.amount; else item.got += tx.amount; } else { if (item.got > 0 && !item.gave) item.paid += tx.amount; else item.gave += tx.amount; }
    map.set(key, item);
  }
  return [...map.values()].map(item => Object.assign(item, { left:item.got - item.paid - (item.gave - item.back), owes:item.got > 0 || item.paid > 0 })).filter(item => Math.abs(item.left) > 0.004 || item.got || item.gave).sort((a, b) => a.first.localeCompare(b.first));
}
function renderAccountLoans() {
  const box = document.getElementById('account-loans'), list = loanList();
  box.classList.toggle('hidden', !list.length);
  if (!list.length) return;
  const owed = list.filter(item => item.owes && item.left > 0.004), totals = new Map();
  for (const item of owed) totals.set(item.currency, (totals.get(item.currency) || 0) + item.left);
  const total = [...totals].map(([currency, amount]) => money(amount, currency)).join(' · ');
  const row = item => '<div class="loan-row"><span class="account-page-name"><strong>' + esc(item.title) + '</strong><small>' + (item.owes ? 'You borrowed ' + money(item.got, item.currency) + ' on ' + new Date(item.first + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }) + ' · paid back ' + money(item.paid, item.currency) : 'You lent ' + money(item.gave, item.currency) + ' · paid back to you ' + money(item.back, item.currency)) + '</small></span><span class="loan-left">' + (Math.abs(item.left) < 0.005 ? '<small>All paid</small><b>' + money(0, item.currency) + '</b>' : '<small>' + (item.owes ? 'Still to pay' : 'Still to receive') + '</small><b>' + money(Math.abs(item.left), item.currency) + '</b>') + '</span></div>';
  box.innerHTML = '<button type="button" class="account-group-heading" data-toggle-loans aria-expanded="' + state.loansOpen + '"><span class="account-group-caret">' + (state.loansOpen ? '⌄' : '›') + '</span><span>Loans</span><small>' + list.length + (total ? ' · you owe ' + total : '') + '</small></button><div' + (state.loansOpen ? '' : ' hidden') + '><p class="archived-note">The money from a loan is already in the account where it arrived, so what is left to pay is taken away from what you have.</p>' + list.map(row).join('') + '</div>';
}
function renderAccountWorth() {
  const box = document.getElementById('account-worth'), worth = wholeWorth(), spans = list => list.map(text => '<span>' + esc(text) + '</span>').join('');
  box.classList.toggle('hidden', !state.accounts.length);
  const flip = map => new Map([...map].map(([currency, amount]) => [currency, Math.abs(amount)]));
  const join = (...maps) => { const sum = new Map(); for (const map of maps) for (const [currency, amount] of map) sum.set(currency, (sum.get(currency) || 0) + amount); return sum; };
  const have = join(worth.accounts, worth.owed, worth.lent), owe = join(flip(worth.below), flip(worth.due), flip(worth.loans));
  const line = (label, help, map, sign) => { if (!map.size) return ''; const text = worthText(sign === '−' ? flip(map) : map); return '<li><span>' + label + '<small>' + help + '</small></span><div><b>' + spans(text.main.map(item => sign + item)) + '</b>' + (text.each.length ? '<small>' + spans(text.each.map(item => sign + item)) + '</small>' : '') + '</div></li>'; };
  const block = (title, map, rows, tone) => { const text = worthText(map); return '<div class="worth-block ' + tone + '"><h3><span>' + title + '</span><b>' + spans(text.main) + '</b></h3><ul class="account-worth-parts">' + rows + '</ul></div>'; };
  const all = worthText(worth.total);
  box.innerHTML = '<div class="worth-head"><div><h2>What is yours</h2><p>What you have, minus what you owe.</p></div><strong>' + spans(all.main) + '</strong></div>' + (all.each.length ? '<p class="account-worth-each">' + spans(all.each) + '</p>' : '') +
    '<div class="worth-blocks">' + block('You have', have,
      line('In your accounts', 'Money in banks, cash and savings.', worth.accounts, '+') + line('Friends owe you', 'What you paid for them and they have not returned.', worth.owed, '+') + line('Money you lent', 'Loans you gave and are still waiting for.', worth.lent, '+'), 'is-have') +
    block('You owe', owe,
      line('Cards and accounts below zero', 'Cards you have not paid yet and overdrafts.', worth.below, '−') + line('You owe friends', 'Your share of what they paid for you.', worth.due, '−') + line('Loans to pay back', 'What is left to pay of the loans you took. See the list of loans below.', worth.loans, '−'), 'is-owe') + '</div>';
}
function renderAccounts() {
  const layout = accountLayout(), everything = balanceSummary(state.accounts), currencies = everything.currencies;
  document.getElementById('account-page-list').style.setProperty('--currencies', currencies.length || 1);
  renderAccountWorth(); renderAccountLoans();
  for (const account of state.accounts) {
    const name = accountGroupName(account);
    if (!layout.groups.some(group => group.toLowerCase() === name.toLowerCase())) layout.groups.push(name);
  }
  const groupsInOrder = layout.groups.filter((group, index, all) => all.findIndex(candidate => candidate.toLowerCase() === group.toLowerCase()) === index);
  layout.groups = groupsInOrder;
  saveAccountLayout(layout);
  const groups = groupsInOrder.map(groupName => [groupName, state.accounts.filter(account => accountGroupName(account).toLowerCase() === groupName.toLowerCase())]);
  document.getElementById('account-page-list').innerHTML = groups.map(([groupName, accounts]) => {
    const collapsed = collapsedAccountGroups.has(groupName);
    const clusters = clusterAccounts([...accounts].sort((a, b) => (layout.accountOrder[a.id] ?? Number.MAX_SAFE_INTEGER) - (layout.accountOrder[b.id] ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name) || a.currency.localeCompare(b.currency)));
    const rows = clusters.map(({ primary:account, members }) => {
      const balances = accountColumns(currencies, currency => members.filter(member => member.currency === currency).map(member => { const amount = accountBalance(member); return '<button type="button" class="account-currency-balance' + (amount < -0.004 ? ' is-debt' : '') + '" data-open-account="' + esc(member.id) + '" title="See the movements of ' + esc(member.name) + ' · ' + esc(member.currency) + '" aria-label="' + esc(member.name + ', ' + money(amount, currency)) + '">' + plainAmount(amount, currency) + '</button>'; }).join(''));
      return '<div class="account-page-row" data-account-id="' + esc(account.id) + '" data-account-group="' + esc(groupName) + '" data-drop-account="' + esc(account.id) + '" data-swipe="' + esc(account.id) + '" data-swipe-edit data-swipe-account><span class="account-drag-handle" draggable="true" data-drag-account="' + esc(account.id) + '" title="Drag to move this account" aria-label="Drag ' + esc(account.name) + '">⠿</span><span class="account-dot"></span><span class="account-page-name"><strong><button type="button" class="row-title" data-open-account="' + esc(account.id) + '" title="See the movements of ' + esc(account.name) + '">' + esc(account.name) + '</button></strong>' + accountCardNote(members, groupName, accountClusterKey(account)) + '</span>' + balances + '</div>';
    }).join('');
    const groupSummary = balanceSummary(accounts);
    const groupTotals = accounts.length ? accountColumns(currencies, currency => '<span class="account-group-total"><small>' + (currency === 'USD' ? 'US$' : esc(currency)) + '</small>' + (groupSummary.byCurrency.has(currency) ? '<b' + (groupSummary.byCurrency.get(currency) < -0.004 ? ' class="is-debt"' : '') + '>' + plainAmount(groupSummary.byCurrency.get(currency), currency) + '</b>' : '<b class="account-none">–</b>') + '</span>') : '';
    const together = groupSummary.mixed ? '<small class="account-approx-total" title="' + esc(approxTitle(groupSummary)) + '">' + approxUsdLabel(groupSummary) + '</small>' : '';
    return '<section class="panel account-page-group is-' + groupIcon(groupName) + '" data-drop-group="' + esc(groupName) + '"><div class="account-page-group-toolbar"><button type="button" class="account-group-drag-handle" data-drag-group="' + esc(groupName) + '" title="Drag to move this group" aria-label="Move the group ' + esc(groupName) + ' with the up and down arrows, or drag it">⠿</button><button type="button" class="account-group-heading" data-toggle-account-group="' + esc(groupName) + '" aria-expanded="' + (!collapsed) + '"><span class="account-group-caret">' + (collapsed ? '›' : '⌄') + '</span>' + icon(groupIcon(groupName)) + '<span>' + esc(groupName) + together + '</span></button><button type="button" class="account-group-rename" data-rename-account-group="' + esc(groupName) + '" title="Rename group" aria-label="Rename the group ' + esc(groupName) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button><button type="button" class="account-group-rename" data-delete-account-group="' + esc(groupName) + '" title="Delete group" aria-label="Delete the group ' + esc(groupName) + '"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>' + groupTotals + '</div><div class="account-group-items"' + (collapsed ? ' hidden' : '') + '>' + rows + '</div></section>';
  }).join('');
    document.getElementById('account').innerHTML = state.accounts.map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  document.getElementById('fee-account').innerHTML = state.accounts.map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  document.getElementById('source-account').innerHTML = state.accounts.map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  updateTransferDestinationOptions();
  renderArchivedAccounts();
  renderAccountFilter();
  if (accountDetailKey && !document.getElementById('account-detail-view').classList.contains('hidden')) renderAccountDetail();
  renderCardAlerts();
}

function renderArchivedAccounts() {
  const box = document.getElementById('archived-accounts');
  const archived = [...state.archivedAccounts].sort((a, b) => a.name.localeCompare(b.name) || a.currency.localeCompare(b.currency));
  box.classList.toggle('hidden', !archived.length);
  const rows = archived.map(account => {
    const history = accountTransactions(account.id);
    const last = history.reduce((latest, tx) => tx.date > latest ? tx.date : latest, '');
    const activity = history.length ? history.length.toLocaleString('en-US') + (history.length === 1 ? ' transaction' : ' transactions') + ' · last in ' + new Date(last + 'T12:00:00').toLocaleDateString('en-US', { month:'short', year:'numeric' }) : 'No transactions';
    return '<div class="archived-row"><span class="account-page-name"><strong>' + esc(account.name) + '</strong><small>' + esc(account.currency) + ' · ' + activity + '</small></span><span class="account-page-balance">' + money(accountBalance(account), account.currency) + '</span><span class="archived-actions">' +
      (history.length ? '<button type="button" class="account-page-edit" data-account-history="' + esc(account.id) + '" aria-label="View history of ' + esc(account.name) + ' ' + esc(account.currency) + '">View history</button>' : '') +
      '<button type="button" class="account-page-edit" data-reactivate-account="' + esc(account.id) + '" aria-label="Reactivate ' + esc(account.name) + ' ' + esc(account.currency) + '">Reactivate</button></span></div>';
  }).join('');
  box.innerHTML = '<button type="button" class="account-group-heading" data-toggle-archived aria-expanded="' + state.archivedOpen + '"><span class="account-group-caret">' + (state.archivedOpen ? '⌄' : '›') + '</span><span>Archived</span><small>' + archived.length + '</small></button><div' + (state.archivedOpen ? '' : ' hidden') + '><p class="archived-note">Hidden from your balances and from new entries. Their history is kept.</p>' + rows + '</div>';
}

// The filter lists each account once, by name. A card held in soles and dollars is one entry that shows both.
function accountIdsLike(id) {
  const account = accountFor(id), key = account ? accountClusterKey(account) : '';
  return new Set(account ? state.accounts.concat(state.archivedAccounts).filter(other => accountClusterKey(other) === key).map(other => other.id) : [id]);
}
function renderAccountFilter() {
  const select = document.getElementById('filter-account');
  const previous = select.value || 'all';
  const options = accounts => clusterAccounts([...accounts].sort((a, b) => a.name.localeCompare(b.name) || a.currency.localeCompare(b.currency))).map(cluster => '<option value="' + esc(cluster.primary.id) + '">' + esc(cluster.primary.name) + '</option>').join('');
  select.innerHTML = '<option value="all">All accounts</option><optgroup label="Active">' + options(state.accounts) + '</optgroup>' + (state.archivedAccounts.length ? '<optgroup label="Archived">' + options(state.archivedAccounts) + '</optgroup>' : '');
  const wanted = previous === 'all' || !accountFor(previous) ? 'all' : previous;
  const same = wanted === 'all' ? null : [...select.options].find(option => option.value !== 'all' && accountIdsLike(option.value).has(wanted));
  select.value = same ? same.value : 'all';
}


/* ---------- One account: its movements and, for a card, what to pay ---------- */
const ymd = (year, month, day) => year + '-' + String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
const clampMonthDay = (year, month, day) => Math.min(day, new Date(year, month + 1, 0).getDate());
const todayIso = () => new Date().toLocaleDateString('en-CA');
function lastClosingOn(closeDay, today) {
  let year = Number(today.slice(0, 4)), month = Number(today.slice(5, 7)) - 1;
  let closing = ymd(year, month, clampMonthDay(year, month, closeDay));
  if (closing > today) { month -= 1; if (month < 0) { month = 11; year -= 1; } closing = ymd(year, month, clampMonthDay(year, month, closeDay)); }
  return closing;
}
function dayBefore(iso) { const date = new Date(iso + 'T12:00:00'); date.setDate(date.getDate() - 1); return date.toLocaleDateString('en-CA'); }
function dueAfter(closing, dueDay) {
  let year = Number(closing.slice(0, 4)), month = Number(closing.slice(5, 7)) - 1;
  let due = ymd(year, month, clampMonthDay(year, month, dueDay));
  if (due <= closing) { month += 1; if (month > 11) { month = 0; year += 1; } due = ymd(year, month, clampMonthDay(year, month, dueDay)); }
  return due;
}
function cardCycles() { try { return JSON.parse(localStorage.getItem('buddi-card-cycle:' + (state.user?.id || 'local')) || '{}'); } catch { return {}; } }
function saveCardCycle(key, cycle) {
  const all = cardCycles();
  if (cycle) all[key] = cycle; else delete all[key];
  try { localStorage.setItem('buddi-card-cycle:' + (state.user?.id || 'local'), JSON.stringify(all)); } catch {}
}
// Money that came into this account after a date, and money that left it.
function accountFlowAfter(account, after) {
  let inflow = 0, outflow = 0;
  for (const tx of state.transactions) {
    if (tx.status === 'draft' || tx.date <= after) continue;
    if (tx.kind === 'transfer') { if (tx.sourceAccountId === account.id) outflow += tx.amount; if (tx.destinationAccountId === account.id) inflow += tx.destinationAmount; continue; }
    if (tx.accountId !== account.id) continue;
    if (tx.kind === 'settlement_received' || tx.kind === 'income' || tx.kind === 'expense_refund' || (tx.kind === 'balance_adjustment' && tx.adjustmentDirection === 'increase')) inflow += tx.amount; else outflow += tx.amount;
  }
  return { inflow, outflow };
}
// What the card asks for: what was owed when the statement closed, minus what has been paid since.
function cardStatement(members, cycle, today = todayIso()) {
  const closing = lastClosingOn(cycle.close, today), previous = lastClosingOn(cycle.close, dayBefore(closing)), due = dueAfter(closing, cycle.due);
  // The closing day itself is not in the statement: what is bought that day goes to the next one.
  const cut = dayBefore(closing), previousCut = dayBefore(previous);
  const lines = members.map(account => {
    const owedAtClosing = Math.max(0, -accountBalance(account, cut)), flow = accountFlowAfter(account, cut);
    return { account, currency:account.currency, statement:owedAtClosing, paid:flow.inflow, toPay:Math.max(0, owedAtClosing - flow.inflow), spentSince:flow.outflow, owedNow:Math.max(0, -accountBalance(account)) };
  });
  return { closing, previous, cut, previousCut, due, lines, overdue:due < today && lines.some(line => line.toPay > 0.004) };
}
// Opens a transfer into the card with the amount that is due already filled in. The account it is paid from is the one with most money in that currency, and can be changed.
function openCardPayment(cardId, amount) {
  const card = accountFor(cardId);
  if (!card) return;
  const sameCard = accountClusterKey(card);
  const others = state.accounts.filter(account => account.id !== card.id && accountClusterKey(account) !== sameCard);
  // The account most often used to pay this card; with no payments yet, the one with most money in the card's currency.
  const cardIds = new Set(state.accounts.concat(state.archivedAccounts).filter(account => accountClusterKey(account) === sameCard).map(account => account.id));
  const paidFrom = new Map();
  for (const tx of state.transactions) if (tx.kind === 'transfer' && cardIds.has(tx.destinationAccountId) && tx.status !== 'draft') paidFrom.set(tx.sourceAccountId, (paidFrom.get(tx.sourceAccountId) || 0) + 1);
  const payers = others.filter(account => account.currency === card.currency && groupTypeOf(accountGroupName(account)) !== 'credit')
    .sort((a, b) => (paidFrom.get(b.id) || 0) - (paidFrom.get(a.id) || 0) || accountBalance(b) - accountBalance(a));
  const source = payers[0] || others.find(account => account.currency === card.currency) || others[0];
  if (!source) { showToast('Add another account to pay this card from.'); return; }
  openModal('transfer');
  document.getElementById('source-account').value = source.id;
  updateTransferDestinationOptions();
  document.getElementById('destination-account').value = card.id;
  document.getElementById('amount').value = Number(amount).toFixed(2);
  document.getElementById('description').value = 'Payment: ' + card.name;
  syncReceivedAmount();
}
function clusterByKey(key) { const accounts = state.accounts.concat(state.archivedAccounts).filter(account => accountClusterKey(account) === key); return accounts.length ? clusterAccounts(accounts)[0] : null; }
let accountDetailKey = '', accountDetailRange = 'open', accountDetailShown = 100;
function openAccountDetail(accountId) {
  const account = accountFor(accountId);
  if (!account) return;
  accountDetailKey = accountClusterKey(account); accountDetailShown = 100;
  accountDetailRange = 'open';
  renderAccountDetail();
  setView('account-detail');
}
function renderAccountDetail() {
  const panel = document.getElementById('account-detail-view');
  if (!panel || !accountDetailKey) return;
  const cluster = clusterByKey(accountDetailKey);
  if (!cluster) { setView('accounts'); accountDetailKey = ''; return; }
  const members = cluster.members, name = cluster.primary.name, groupName = accountGroupName(cluster.primary);
  const archived = members.every(member => !state.accounts.includes(member));
  const saved = cardCycles()[accountDetailKey] || {}, card = groupTypeOf(groupName) === 'credit', cycle = card && saved.close && saved.due ? saved : null;
  const statement = cycle ? cardStatement(members, cycle) : null;
  const ids = new Set(members.map(member => member.id));
  let rows = state.transactions.filter(tx => ids.has(tx.accountId) || ids.has(tx.sourceAccountId) || ids.has(tx.destinationAccountId));
  const range = statement ? accountDetailRange : 'all';
  if (range === 'open') rows = rows.filter(tx => tx.date > statement.cut);
  else if (range === 'last') rows = rows.filter(tx => tx.date > statement.previousCut && tx.date <= statement.cut);
  const balances = members.map(member => '<div class="account-detail-balance' + (accountBalance(member) < -0.004 ? ' is-debt' : '') + '"><small>' + esc(member.currency) + '</small><strong>' + money(accountBalance(member), member.currency) + '</strong></div>').join('');
  const longDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' });
  let cardPanel = '';
  if (!card) cardPanel = '';
  else {
    const field = (id, label, value) => '<label class="field-label">' + label + '<select id="' + id + '">' + Array.from({ length:31 }, (_, index) => '<option value="' + (index + 1) + '"' + (Number(value) === index + 1 ? ' selected' : '') + '>' + (index + 1) + '</option>').join('') + '</select></label>';
    const setup = '<form class="card-cycle-form" id="card-cycle-form"><div class="form-row">' + field('card-close-day', 'Statement closes on day', saved.close || 25) + field('card-due-day', 'Payment due on day', saved.due || 10) + '</div><button type="submit" class="secondary-button">' + (cycle ? 'Save dates' : 'Save and show the amount to pay') + '</button></form>';
    cardPanel = '<section class="panel account-detail-card"><h2>Card statement</h2>' + (statement ? '<p class="subtitle"><b>Statement to pay</b> · up to ' + longDate(statement.cut) + ' · pay by <b' + (statement.overdue ? ' class="is-debt"' : '') + '>' + longDate(statement.due) + '</b>' + (statement.overdue ? ' (past due)' : '') + '</p><div class="card-statement-lines">' + statement.lines.map(line => '<div class="card-statement-col"><small>' + esc(line.currency) + '</small><strong' + (line.toPay > 0.004 ? ' class="is-debt"' : '') + '>' + money(line.toPay, line.currency) + '</strong>' + (line.toPay > 0.004 ? '<button type="button" class="primary-button card-pay-button" data-pay-card="' + esc(line.account.id) + '" data-pay-amount="' + line.toPay.toFixed(2) + '">Pay ' + esc(line.currency) + '</button>' : '<span class="card-paid">Nothing to pay</span>') + '</div>').join('') + '</div>' : '<p class="subtitle">Tell Buddi when this card closes and when it is paid, and it will show what to pay.</p>') + '<details class="card-cycle-details"' + (cycle ? '' : ' open') + '><summary>' + (cycle ? 'Change dates' : 'Set dates') + '</summary>' + setup + '</details></section>';
  }
  const tabs = statement ? '<div class="account-detail-tabs" role="tablist">' + [['open', 'After closing'], ['last', 'Last statement'], ['all', 'All']].map(([value, label]) => '<button type="button" role="tab" aria-selected="' + (range === value) + '" data-account-range="' + value + '">' + label + '</button>').join('') + '</div>' : '';
  const shown = rows.slice(0, accountDetailShown);
  let day = '';
  const list = shown.map(tx => { const heading = tx.date === day ? '' : '<h3 class="tx-result-day">' + new Date(tx.date + 'T12:00:00').toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric', year:'numeric' }) + '</h3>'; day = tx.date; return heading + rowMarkup(tx, true, true); }).join('');
  panel.innerHTML = '<div class="page-heading compact-heading"><div><button type="button" class="secondary-button account-back" id="account-detail-back">‹ Accounts</button><h1>' + esc(name) + '</h1><p class="subtitle">' + esc(groupName) + (archived ? ' · archived' : '') + '</p></div><div class="account-page-actions">' + members.map(member => '<button type="button" class="secondary-button" data-edit-account="' + esc(member.id) + '">Edit' + (members.length > 1 ? ' ' + esc(member.currency) : '') + '</button>').join('') + '</div></div><section class="account-detail-balances">' + balances + '</section>' + cardPanel + '<section class="panel account-detail-moves"><h2>Movements</h2>' + tabs + (list || '<div class="empty-state">No movements here yet.</div>') + (rows.length > shown.length ? '<div class="show-more-row"><button type="button" class="secondary-button" data-more-account-moves>Show more (' + (rows.length - shown.length) + ')</button></div>' : '') + '</section>';
}
// What is due soon on the cards the person set up: shown at the top of Home.
function cardPaymentAlerts(today = todayIso()) {
  const alerts = [];
  const cycles = cardCycles();
  for (const cluster of clusterAccounts(state.accounts)) {
    const cycle = cycles[cluster.key];
    if (groupTypeOf(accountGroupName(cluster.primary)) !== 'credit' || !cycle?.close || !cycle.due) continue;
    const statement = cardStatement(cluster.members.filter(member => state.accounts.includes(member)), cycle, today);
    const owing = statement.lines.filter(line => line.toPay > 0.004);
    if (!owing.length) continue;
    const days = Math.round((new Date(statement.due + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
    if (days > 7) continue;
    alerts.push({ id:cluster.primary.id, name:cluster.primary.name, amounts:owing.map(line => money(line.toPay, line.currency)).join(' · '), days, due:statement.due });
  }
  return alerts.sort((a, b) => a.days - b.days);
}
function renderCardAlerts() {
  const box = document.getElementById('card-alerts');
  if (!box) return;
  const alerts = cardPaymentAlerts();
  box.classList.toggle('hidden', !alerts.length);
  box.innerHTML = alerts.map(alert => '<button type="button" class="card-alert' + (alert.days <= 0 ? ' is-urgent' : '') + '" data-open-account="' + esc(alert.id) + '"><strong>' + (alert.days < 0 ? 'Past due: pay ' : alert.days === 0 ? 'Today: pay ' : 'Pay ') + esc(alert.name) + ' ' + alert.amounts + '</strong><small>' + (alert.days < 0 ? 'It was due ' + dateLabel(alert.due) : alert.days === 0 ? 'Due today' : 'Due ' + dateLabel(alert.due) + ' · in ' + alert.days + (alert.days === 1 ? ' day' : ' days')) + '</small></button>').join('');
}
function accountCardNote(members, groupName, key) {
  const cycle = cardCycles()[key];
  if (groupTypeOf(groupName) !== 'credit' || !cycle?.close || !cycle.due) return '';
  const statement = cardStatement(members, cycle), owing = statement.lines.filter(line => line.toPay > 0.004);
  return owing.length ? '<small class="account-card-note' + (statement.overdue ? ' is-debt' : '') + '">Pay ' + owing.map(line => money(line.toPay, line.currency)).join(' · ') + ' by ' + dateLabel(statement.due) + '</small>' : '<small class="account-card-note">Nothing to pay from the last statement</small>';
}

function openAccountHistory(accountId) {
  document.getElementById('clear-transaction-filters').click();
  document.getElementById('filter-account').value = accountId;
  document.getElementById('transaction-filters').classList.remove('hidden');
  document.getElementById('transaction-filters-toggle').setAttribute('aria-expanded', 'true');
  renderTransactions();
  setView('transactions');
}

async function setAccountArchived(account, archived) {
  const result = await db.from('accounts').update({ is_active:!archived }).eq('id', account.id).select('id').single();
  if (result.error) throw result.error;
  await loadWorkspaceData();
  renderAll();
}

async function archiveEditingAccount() {
  const account = state.accounts.find(item => item.id === state.editingAccountId);
  if (!account) return;
  if (!accountMovements(account.id)) { closeAccountModal(); askDeleteAccount(account.id); return; }
  const errorBox = document.getElementById('account-form-error');
  if (state.accounts.length === 1) { errorBox.textContent = 'Keep at least one active account.'; errorBox.classList.remove('hidden'); return; }
  const balance = accountBalance(account);
  const warning = Math.abs(balance) >= 0.005 ? '\n\nIt still has a balance of ' + money(balance, account.currency) + ', which will leave your total balance.' : '';
  if (!window.confirm('Archive ' + account.name + ' · ' + account.currency + '? Its history is kept and you can reactivate it any time.' + warning)) return;
  const button = document.getElementById('archive-account');
  button.disabled = true;
  try {
    await setAccountArchived(account, true);
    closeAccountModal();
    showToast(account.name + ' archived.');
  } catch (error) { errorBox.textContent = error.message || 'Could not archive this account.'; errorBox.classList.remove('hidden'); }
  finally { button.disabled = false; }
}

function sortedAccountsInGroup(groupName) {
  const order = accountLayout().accountOrder;
  return state.accounts.filter(account => accountGroupName(account).toLowerCase() === groupName.toLowerCase())
    .sort((a, b) => (order[a.id] ?? Number.MAX_SAFE_INTEGER) - (order[b.id] ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name) || a.currency.localeCompare(b.currency));
}

function ensureAccountGroup(name) {
  const clean = name.trim() || 'Other';
  const layout = accountLayout();
  const existing = layout.groups.find(group => group.toLowerCase() === clean.toLowerCase());
  if (existing) return existing;
  layout.groups.push(clean);
  saveAccountLayout(layout);
  return clean;
}

// One small form for a group: pick the type first, then the name, which starts as the type and can be changed.
let groupEditor = null;
function openGroupEditor(mode, groupName = '', onDone = null) {
  const type = groupName ? groupTypeOf(groupName) : 'accounts';
  groupEditor = { mode, groupName, onDone, nameTouched:Boolean(groupName) && groupName.toLowerCase() !== (GROUP_TYPES.find(item => item.id === type)?.label || '').toLowerCase() };
  document.getElementById('group-edit-title').textContent = mode === 'edit' ? 'Edit account group' : 'New account group';
  const select = document.getElementById('group-edit-type');
  select.innerHTML = GROUP_TYPES.map(item => '<option value="' + item.id + '">' + esc(item.label) + '</option>').join('');
  select.value = type;
  document.getElementById('group-edit-name').value = groupName || GROUP_TYPES.find(item => item.id === type).label;
  document.getElementById('group-edit-error').classList.add('hidden');
  document.getElementById('group-edit-modal').classList.remove('hidden');
  setTimeout(() => document.getElementById('group-edit-name').select(), 60);
}
function closeGroupEditor() { document.getElementById('group-edit-modal').classList.add('hidden'); groupEditor = null; }
async function saveGroupEditor(event) {
  event.preventDefault();
  if (!groupEditor) return;
  const { mode, groupName, onDone } = groupEditor, errorBox = document.getElementById('group-edit-error');
  const clean = document.getElementById('group-edit-name').value.trim(), type = document.getElementById('group-edit-type').value;
  const fail = message => { errorBox.textContent = message; errorBox.classList.remove('hidden'); };
  if (!clean) return fail('Enter a name for the group.');
  const same = name => name.toLowerCase() === groupName.toLowerCase();
  if (accountLayout().groups.some(group => (mode === 'create' || !same(group)) && group.toLowerCase() === clean.toLowerCase())) return fail('You already have a group called ' + clean + '.');
  try {
    if (mode === 'create') {
      const created = ensureAccountGroup(clean);
      const layout = accountLayout(); layout.groupTypes[created.toLowerCase()] = type; saveAccountLayout(layout);
      closeGroupEditor(); renderAccounts(); showToast(created + ' group created.');
      onDone?.(created);
      return;
    }
    if (clean !== groupName) {
      const ids = state.accounts.concat(state.archivedAccounts).filter(account => same(accountGroupName(account))).map(account => account.id);
      if (ids.length) {
        const result = await db.from('accounts').update({ group_name:clean }).in('id', ids);
        if (result.error) return fail('Could not rename the group: ' + result.error.message);
      }
    }
    const layout = accountLayout();
    layout.groups = layout.groups.map(group => same(group) ? clean : group);
    delete layout.groupTypes[groupName.toLowerCase()];
    layout.groupTypes[clean.toLowerCase()] = type;
    saveAccountLayout(layout);
    if (clean !== groupName && collapsedAccountGroups.delete(groupName)) { collapsedAccountGroups.add(clean); localStorage.setItem('buddi-collapsed-account-groups', JSON.stringify([...collapsedAccountGroups])); }
    closeGroupEditor();
    await loadWorkspaceData();
    renderAll();
    showToast(clean !== groupName ? 'The group is now called ' + clean + '.' : 'Group saved.');
  } catch (error) { fail(error.message || 'Could not save this group.'); }
}
const createAccountGroup = () => openGroupEditor('create');

// The accounts stay in the group, in the same order: only the name changes, also for archived ones.
const renameAccountGroup = groupName => openGroupEditor('edit', groupName);

/* ---------- Delete a group: its accounts move to another one first ---------- */
let removingGroup = null;
function askDeleteAccountGroup(groupName) {
  const same = name => name.toLowerCase() === groupName.toLowerCase(), others = accountLayout().groups.filter(group => !same(group));
  const inside = state.accounts.filter(account => same(accountGroupName(account))), archived = state.archivedAccounts.filter(account => same(accountGroupName(account)));
  const all = inside.concat(archived), target = document.getElementById('remove-group-target');
  if (all.length && !others.length) { showToast('This is your only group. Create another one first, so its accounts have a place.'); return; }
  removingGroup = { name:groupName, ids:all.map(account => account.id) };
  document.getElementById('remove-group-title').textContent = 'Delete the group ' + groupName + '?';
  const count = [inside.length ? inside.length + (inside.length === 1 ? ' account' : ' accounts') : '', archived.length ? archived.length + ' archived' : ''].filter(Boolean).join(' and ');
  document.getElementById('remove-group-text').textContent = all.length ? 'It has ' + count + '. They move to the group you choose. No account, balance or transaction is deleted.' : 'It is empty. No account or transaction is deleted.';
  target.innerHTML = others.map(group => '<option value="' + esc(group) + '">' + esc(group) + '</option>').join('');
  document.getElementById('remove-group-field').classList.toggle('hidden', !all.length);
  document.getElementById('remove-group-confirm').textContent = all.length ? 'Move and delete group' : 'Delete group';
  document.getElementById('remove-group-modal').classList.remove('hidden');
  document.getElementById('remove-group-cancel').focus();
}
function closeRemoveGroup() { document.getElementById('remove-group-modal').classList.add('hidden'); removingGroup = null; }
async function removeAccountGroup() {
  if (!removingGroup) return;
  const { name, ids } = removingGroup, target = document.getElementById('remove-group-target').value, button = document.getElementById('remove-group-confirm');
  if (ids.length) {
    button.disabled = true;
    const result = await db.from('accounts').update({ group_name:target }).in('id', ids);
    button.disabled = false;
    if (result.error) { closeRemoveGroup(); showToast('Could not delete the group: ' + result.error.message); return; }
  }
  closeRemoveGroup();
  const layout = accountLayout();
  // The accounts that arrive go after the ones already there, in the order they had.
  sortedAccountsInGroup(target).concat(sortedAccountsInGroup(name)).forEach((account, index) => { if (ids.length) layout.accountOrder[account.id] = index; });
  layout.groups = layout.groups.filter(group => group.toLowerCase() !== name.toLowerCase());
  saveAccountLayout(layout);
  if (collapsedAccountGroups.delete(name)) localStorage.setItem('buddi-collapsed-account-groups', JSON.stringify([...collapsedAccountGroups]));
  await loadWorkspaceData();
  renderAll();
  showToast('The group ' + name + ' was deleted.' + (ids.length ? ' Its accounts are now in ' + target + '.' : ''));
}

/* ---------- Delete an account: always with a warning, and never its history ---------- */
const accountMovements = id => state.transactions.filter(tx => [tx.accountId, tx.sourceAccountId, tx.destinationAccountId].includes(id)).length;
let removingAccounts = null;
// One row can hold the same account in soles and dollars, so the question covers all of it.
async function askDeleteAccount(accountId) {
  await commitDelete();
  const account = state.accounts.find(item => item.id === accountId);
  if (!account) return;
  const members = clusterAccounts(sortedAccountsInGroup(accountGroupName(account))).find(cluster => cluster.members.some(item => item.id === accountId)).members;
  if (members.length === state.accounts.length) { showToast('Keep at least one active account.'); return; }
  const movements = members.reduce((sum, item) => sum + accountMovements(item.id), 0), archive = movements > 0;
  const balance = members.filter(item => Math.abs(accountBalance(item)) >= 0.005).map(item => money(accountBalance(item), item.currency)).join(' and ');
  removingAccounts = { ids:members.map(item => item.id), name:account.name, archive };
  document.getElementById('remove-account-title').textContent = archive ? 'Archive ' + account.name + ' instead?' : 'Delete ' + account.name + '?';
  document.getElementById('remove-account-text').textContent = (archive
    ? 'You are about to delete this account' + (members.length > 1 ? ', in ' + members.map(item => item.currency).join(' and ') : '') + ', but it has ' + movements.toLocaleString('en-US') + (movements === 1 ? ' transaction' : ' transactions') + '. Deleting it would break your history. If you archive it, it leaves your list, every transaction stays, and you can bring it back any time.'
    : 'You are about to delete this account' + (members.length > 1 ? ', in ' + members.map(item => item.currency).join(' and ') : '') + '. It has no transactions. This cannot be undone.')
    + (balance ? ' Its balance of ' + balance + ' will leave your total.' : '');
  document.getElementById('remove-account-confirm').textContent = archive ? 'Archive account' : 'Delete account';
  document.getElementById('remove-account-modal').classList.remove('hidden');
  document.getElementById('remove-account-cancel').focus();
}
function closeRemoveAccount() { document.getElementById('remove-account-modal').classList.add('hidden'); removingAccounts = null; }
async function removeAccounts() {
  if (!removingAccounts) return;
  const { ids, name, archive } = removingAccounts, button = document.getElementById('remove-account-confirm');
  button.disabled = true;
  const result = archive ? await db.from('accounts').update({ is_active:false }).in('id', ids) : await db.from('accounts').delete().in('id', ids);
  button.disabled = false;
  closeRemoveAccount();
  if (result.error) { showToast('Could not ' + (archive ? 'archive' : 'delete') + ' ' + name + ': ' + result.error.message); return; }
  await loadWorkspaceData();
  renderAll();
  showToast(name + (archive ? ' archived. Its transactions are still here.' : ' deleted.'));
}

async function moveAccount(accountId, targetGroupName, referenceAccountId = null, placement = 'before') {
  const moving = state.accounts.find(account => account.id === accountId);
  const layout = accountLayout();
  const targetGroup = layout.groups.find(group => group.toLowerCase() === targetGroupName.toLowerCase());
  if (!moving || !targetGroup) return;
  const sourceGroupName = accountGroupName(moving);
  // A multi-currency account is shown as one row, so its currency siblings in the same group move with it.
  const siblings = sortedAccountsInGroup(sourceGroupName).filter(account => account.id !== accountId && accountClusterKey(account) === accountClusterKey(moving));
  const movingIds = new Set([accountId, ...siblings.map(account => account.id)]);
  if (movingIds.has(referenceAccountId)) return;
  const originalOrder = sortedAccountsInGroup(sourceGroupName).map(account => account.id).join('|');
  const sourceAccounts = sortedAccountsInGroup(sourceGroupName).filter(account => !movingIds.has(account.id));
  const sameGroup = sourceGroupName.toLowerCase() === targetGroupName.toLowerCase();
  const targetAccounts = sameGroup ? sourceAccounts : sortedAccountsInGroup(targetGroupName).filter(account => !movingIds.has(account.id));
  const referenceAccount = targetAccounts.find(account => account.id === referenceAccountId);
  let referenceIndex = referenceAccountId ? targetAccounts.findIndex(account => account.id === referenceAccountId) : -1;
  if (referenceAccount && placement === 'after') targetAccounts.forEach((account, index) => { if (accountClusterKey(account) === accountClusterKey(referenceAccount)) referenceIndex = Math.max(referenceIndex, index); });
  const targetIndex = referenceIndex < 0 ? targetAccounts.length : referenceIndex + (placement === 'after' ? 1 : 0);
  targetAccounts.splice(targetIndex, 0, moving, ...siblings);
  if (sameGroup && targetAccounts.map(account => account.id).join('|') === originalOrder) return;
  try {
    if (!sameGroup) {
      const moved = await db.from('accounts').update({ group_name:targetGroup }).in('id', [...movingIds]);
      if (moved.error) throw moved.error;
    }
    if (!sameGroup) sourceAccounts.forEach((account, index) => { layout.accountOrder[account.id] = index; });
    targetAccounts.forEach((account, index) => { layout.accountOrder[account.id] = index; });
    saveAccountLayout(layout);
    await loadWorkspaceData();
    renderAll();
  } catch (error) {
    await loadWorkspaceData();
    renderAll();
    showToast(error.message || 'Could not move this account.');
  }
}

/* ---------- Drag a whole group: the groups fold into short rows and make room while it moves (mouse or finger) ---------- */
const accountGroupSections = () => [...document.querySelectorAll('#account-page-list > [data-drop-group]')];
function saveAccountGroupOrder() {
  const layout = accountLayout();
  layout.groups = accountGroupSections().map(section => section.dataset.dropGroup);
  saveAccountLayout(layout);
  renderAccounts();
}
let groupDrag = null;
function placeDraggedGroup() {
  const { section, y } = groupDrag;
  for (const other of accountGroupSections()) {
    if (other === section) continue;
    const box = other.getBoundingClientRect(), middle = box.top + box.height / 2, below = section.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING;
    if (below && y > middle) other.after(section);
    else if (!below && y < middle) { other.before(section); return; }
  }
}
function scrollWhileDragging() {
  if (!groupDrag?.started) return;
  const edge = 70, { y } = groupDrag, speed = y < edge ? -Math.ceil((edge - y) / 5) : y > window.innerHeight - edge ? Math.ceil((y - window.innerHeight + edge) / 5) : 0;
  if (speed) { window.scrollBy(0, speed); placeDraggedGroup(); }
  requestAnimationFrame(scrollWhileDragging);
}
function startGroupDrag(event) {
  const handle = event.target.closest('[data-drag-group]');
  // A mouse can hold the whole title bar; a finger needs the handle, so the page can still scroll.
  const bar = handle || (event.pointerType === 'mouse' && !event.target.closest('.account-group-rename') && event.target.closest('.account-page-group-toolbar'));
  if (!bar || event.button || event.isPrimary === false) return;
  groupDrag = { section:bar.closest('[data-drop-group]'), pointer:event.pointerId, startX:event.clientX, startY:event.clientY, y:event.clientY, started:false };
}
function moveGroupDrag(event) {
  if (!groupDrag || event.pointerId !== groupDrag.pointer) return;
  groupDrag.y = event.clientY;
  if (!groupDrag.started) {
    if (Math.hypot(event.clientX - groupDrag.startX, event.clientY - groupDrag.startY) < 6) return;
    const list = document.getElementById('account-page-list');
    groupDrag.started = true;
    list.classList.add('reordering-groups');
    groupDrag.section.classList.add('dragging');
    window.getSelection()?.removeAllRanges();
    window.scrollBy(0, groupDrag.section.getBoundingClientRect().top + 24 - event.clientY); // stay under the pointer once folded
    try { list.setPointerCapture(event.pointerId); } catch {}
    requestAnimationFrame(scrollWhileDragging);
  }
  event.preventDefault();
  placeDraggedGroup();
}
function endGroupDrag(event) {
  if (!groupDrag || (event && event.pointerId !== groupDrag.pointer)) return;
  const { started, section } = groupDrag;
  groupDrag = null;
  if (!started) return;
  swipedAt = Date.now(); // the click that ends the drag must not fold the group
  document.getElementById('account-page-list').classList.remove('reordering-groups');
  section.classList.remove('dragging');
  const name = section.dataset.dropGroup;
  if (event?.type === 'pointerup') saveAccountGroupOrder(); else renderAccounts();
  accountGroupSections().find(item => item.dataset.dropGroup === name)?.scrollIntoView({ block:'nearest' });
}
function moveGroupWithKeys(event) {
  const handle = event.target.closest('[data-drag-group]'), step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
  if (!handle || !step) return;
  event.preventDefault();
  const section = handle.closest('[data-drop-group]'), other = step < 0 ? section.previousElementSibling : section.nextElementSibling, name = section.dataset.dropGroup;
  if (!other) return;
  if (step < 0) other.before(section); else other.after(section);
  saveAccountGroupOrder();
  accountGroupSections().find(item => item.dataset.dropGroup === name)?.querySelector('[data-drag-group]').focus();
}

// Where a dragged item lands relative to the element under the pointer: upper half = before, lower half = after.
function accountDropPlacement(element, clientY) {
  const box = element.getBoundingClientRect();
  return clientY > box.top + box.height / 2 ? 'after' : 'before';
}

function accountDropTargetAt(target, clientY) {
  if (!activeAccountDrag || !target) return null;
  const rowTarget = target.closest('[data-drop-account]');
  const groupTarget = target.closest('[data-drop-group]');
  if (rowTarget) return { element:rowTarget, group:rowTarget.dataset.accountGroup, referenceId:rowTarget.dataset.dropAccount, placement:accountDropPlacement(rowTarget, clientY) };
  // Over a group's heading, the account goes to the top of that group; elsewhere in the group, to its end.
  const firstRow = target.closest('.account-page-group-toolbar') && groupTarget?.querySelector('.account-group-items:not([hidden]) [data-drop-account]');
  if (firstRow) return { element:firstRow, group:firstRow.dataset.accountGroup, referenceId:firstRow.dataset.dropAccount, placement:'before' };
  return groupTarget ? { element:groupTarget, group:groupTarget.dataset.dropGroup, referenceId:null, placement:'after' } : null;
}

function clearAccountDropMarkers() {
  document.querySelectorAll('.account-drop-target').forEach(element => element.classList.remove('account-drop-target', 'account-drop-before', 'account-drop-after'));
}

function markAccountDropTarget(drop) {
  clearAccountDropMarkers();
  if (!drop) return;
  drop.element.classList.add('account-drop-target');
  if (drop.referenceId) drop.element.classList.add(drop.placement === 'after' ? 'account-drop-after' : 'account-drop-before');
}

function dropAccountDragAt(target, clientY, fallback = null) {
  const drop = accountDropTargetAt(target, clientY) || fallback;
  if (!drop) return;
  moveAccount(activeAccountDrag.id, drop.group, drop.referenceId, drop.placement);
}

// While dragging with a finger, the handle blocks native scrolling, so scroll the page near the viewport edges.
let accountDragScrollFrame = null;
// Marks where a finger drag would land and remembers it, so a drop over the header or a gap still lands there.
function trackTouchAccountDrop() {
  const drop = accountDropTargetAt(document.elementFromPoint(touchAccountDrag.lastX, touchAccountDrag.lastY), touchAccountDrag.lastY);
  if (drop) touchAccountDrag.lastDrop = drop;
  markAccountDropTarget(drop || touchAccountDrag.lastDrop);
}
function updateAccountDragAutoScroll(clientY) {
  const edge = 70;
  const top = 0;
  const speed = clientY < top + edge ? -Math.ceil((top + edge - clientY) / 5) : clientY > window.innerHeight - edge ? Math.ceil((clientY - (window.innerHeight - edge)) / 5) : 0;
  if (accountDragScrollFrame) cancelAnimationFrame(accountDragScrollFrame);
  accountDragScrollFrame = null;
  if (!speed || !touchAccountDrag?.started) return;
  const step = () => {
    if (!touchAccountDrag?.started) { accountDragScrollFrame = null; return; }
    window.scrollBy(0, speed);
    trackTouchAccountDrop();
    accountDragScrollFrame = requestAnimationFrame(step);
  };
  accountDragScrollFrame = requestAnimationFrame(step);
}
function stopAccountDragAutoScroll() {
  if (accountDragScrollFrame) cancelAnimationFrame(accountDragScrollFrame);
  accountDragScrollFrame = null;
}

function updateTransferDestinationOptions() {
  const source = accountFor(document.getElementById('source-account').value);
  const destinationSelect = document.getElementById('destination-account');
  const previous = destinationSelect.value;
  const editing = state.transactions.find(tx => tx.id === state.editingTransactionId);
  const options = accountsForEdit(editing).filter(account => source && account.id !== source.id)
    .sort((a, b) => (b.currency === source.currency) - (a.currency === source.currency));
  destinationSelect.innerHTML = options.length
    ? options.map(account => '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>').join('')
    : '<option value="">Add another account</option>';
  if (options.some(account => account.id === previous)) destinationSelect.value = previous;
  syncReceivedAmount();
}

// Moving money between currencies needs the amount that arrived; the rate comes from the two amounts.
function syncReceivedAmount() {
  const source = accountFor(document.getElementById('source-account').value), destination = accountFor(document.getElementById('destination-account').value);
  const exchange = Boolean(source && destination && source.currency !== destination.currency);
  const input = document.getElementById('received-amount'), help = document.getElementById('transfer-help');
  document.getElementById('received-field').classList.toggle('hidden', !exchange);
  document.getElementById('transfer-fee-row').classList.toggle('hidden', Boolean(state.editingTransactionId));
  const feeSelect = document.getElementById('fee-account');
  if (source && !feeSelect.dataset.touched) feeSelect.value = source.id;
  document.getElementById('received-field').firstChild.textContent = exchange ? 'Amount received in ' + destination.currency : 'Amount received';
  input.required = exchange && state.entryKind === 'transfer';
  syncDollarMark(source, destination, exchange);
  if (!destination) { help.textContent = 'Add another account before recording a transfer.'; return; }
  if (!exchange) { help.textContent = 'Money moves between your own accounts, so it is not income or spending.'; return; }
  const sent = Number(document.getElementById('amount').value), received = Number(input.value);
  const rate = sent > 0 && received > 0 ? exchangeRate(sent, source.currency, received) : null;
  help.textContent = rate ? 'Rate: ' + rate.toFixed(3) + ' soles per dollar. Any fee goes in the Fee field below.' : 'Enter the amount above in ' + source.currency + ' and what arrived in ' + destination.currency + '. Buddi works out the rate.';
}
// A transfer between soles and dollars can carry a mark, so purchases can be followed later. It changes no amount and no balance.
const DOLLAR_MARKS = { buy:'Dollar purchase', sell:'Dollar sale' };
const dollarMark = tx => tx.kind === 'transfer' && Object.values(DOLLAR_MARKS).includes(tx.category) ? tx.category : '';
function syncDollarMark(source, destination, exchange) {
  const box = document.getElementById('dollar-mark');
  document.getElementById('dollar-mark-field').classList.toggle('hidden', !exchange);
  if (!exchange) return;
  document.getElementById('dollar-mark-label').textContent = source.currency === 'PEN' ? 'This is a dollar purchase' : 'This is a dollar sale';
  // Suggested for new transfers. Shared balances and cards are not where dollars are bought.
  if (!state.dollarMarkSet) box.checked = ![source, destination].some(account => /splitwise|credit|card|tarjeta|\btc\b/i.test(account.name));
}
function exchangeRate(sent, currency, received) { return currency === 'PEN' ? sent / received : received / sent; }

function renderGroupOptions() {
  document.getElementById('group-options').innerHTML = state.groups.map(group => '<option value="' + esc(group.name) + '"></option>').join('');
}
// Net balance of one group, one entry per currency; positive means the group owes the owner.
function groupNets(groupId) {
  const nets = new Map();
  for (const friend of state.friends.filter(item => item.groupId === groupId)) nets.set(friend.currency, (nets.get(friend.currency) || 0) + Number(friend.balance || 0));
  return [...nets.entries()].filter(([, value]) => Math.abs(value) >= 0.005).map(([currency, balance]) => ({ currency, balance }));
}
function groupNetLabel(groupId) {
  const nets = groupNets(groupId);
  return nets.length ? ' · ' + nets.map(net => (net.balance > 0 ? 'owed to you ' : 'you owe ') + money(Math.abs(net.balance), net.currency)).join(' · ') : ' · settled';
}
function openGroup(groupId) {
  if (!groupFor(groupId)) return;
  if (state.openGroupId !== groupId) Object.assign(state.groupChart, { pick:'', currency:'', settled:false });
  state.openGroupId = groupId;
  renderGroupDetail();
  setView('group');
}
// Someone with a record in the group stays in it, so past splits never lose a person.
const memberInUse = id => state.transactions.some(tx => tx.payerMemberId === id || tx.counterpartyMemberId === id || tx.splits?.some(split => split.group_member_id === id));
function renderGroupDetail() {
  const group = groupFor(state.openGroupId);
  if (!group) return;
  const people = state.friends.filter(friend => friend.groupId === group.id);
  const activity = state.transactions.filter(tx => tx.groupId === group.id).sort((a, b) => b.date.localeCompare(a.date));
  const nets = groupNets(group.id);
  document.getElementById('group-detail-name').textContent = group.name;
  const face = (name, color, tag, attributes) => '<' + tag + ' class="group-face"' + attributes + '><span class="friend-avatar ' + color + '">' + esc(name.charAt(0).toUpperCase()) + '</span><small>' + esc(name) + '</small></' + tag + '>';
  document.getElementById('group-detail-members').innerHTML = face('You', 'muted', 'span', '') +
    group.members.map(member => face(member.display_name, memberColor(member.id), 'button', ' type="button" data-face-person="' + esc(member.display_name.trim().toLowerCase()) + '" title="Open ' + esc(member.display_name) + '"')).join('') +
    '<button type="button" class="group-face group-face-add" id="group-add-person"><span class="friend-avatar" aria-hidden="true">+</span><small>Add</small></button>';
  document.getElementById('group-detail-add').dataset.useGroup = group.name;
  const side = (label, rows, tone) => rows.length ? '<div class="pg-sum ' + tone + '"><span>' + label + '</span><div>' + rows.map(net => '<strong>' + money(Math.abs(net.balance), net.currency) + '</strong>').join('') + '</div></div>' : '';
  document.getElementById('group-detail-totals').innerHTML = (side('The group owes you', nets.filter(net => net.balance > 0.004), 'is-owed') + side('You owe the group', nets.filter(net => net.balance < -0.004), 'is-due') || '<div class="pg-sum"><span>With this group</span><div><strong>Settled up</strong></div></div>') +
    '<div class="pg-sum is-note"><span>Activity</span><div><b>' + activity.length + (activity.length === 1 ? ' record' : ' records') + '</b>' + (activity.length ? '<small>since ' + dateLabel(activity[activity.length - 1].date) + '</small>' : '') + '</div></div>';
  const personRows = group.members.map(member => ({ member, lines:people.filter(friend => friend.memberId === member.id) }))
    .sort((a, b) => (b.lines.length ? 1 : 0) - (a.lines.length ? 1 : 0) || a.member.display_name.localeCompare(b.member.display_name));
  document.getElementById('group-detail-people').closest('details').classList.toggle('hidden', !people.length && group.members.every(member => memberInUse(member.id)));
  document.getElementById('group-detail-people').innerHTML = personRows.map(({ member, lines }) => {
    const initial = esc(member.display_name.charAt(0).toUpperCase());
    if (!lines.length) return '<div class="friend-row group-person"><span class="friend-avatar muted">' + initial + '</span><span class="friend-name"><strong>' + esc(member.display_name) + '</strong><small>No open balance</small></span><span class="group-person-lines"><span class="group-person-line"><strong class="settled-label">Settled up</strong>' + (memberInUse(member.id) ? '' : '<button type="button" class="subtle-button" data-remove-member="' + esc(member.id) + '" aria-label="Remove ' + esc(member.display_name) + ' from this group">Remove</button>') + '</span></span></div>';
    return '<div class="friend-row group-person"><span class="friend-avatar ' + memberColor(member.id) + '">' + initial + '</span><span class="friend-name"><strong>' + esc(member.display_name) + '</strong></span><span class="group-person-lines">' + lines.map(line => {
      const balance = Number(line.balance || 0);
      const hasAccount = state.accounts.some(account => account.currency === line.currency);
      return '<span class="group-person-line"><strong class="' + (balance > 0 ? 'positive' : 'negative') + '">' + (balance > 0 ? 'Owes you ' : 'You owe ') + money(Math.abs(balance), line.currency) + '</strong><button class="settle-button" type="button" data-settle-member="' + esc(line.memberId) + '" data-settle-currency="' + esc(line.currency) + '" aria-label="Settle up: record a ' + esc(line.currency) + ' payment ' + (balance > 0 ? 'from ' : 'to ') + esc(member.display_name) + '" ' + (hasAccount ? '' : 'disabled title="Add a ' + esc(line.currency) + ' account to record this payment"') + '>Settle up</button></span>';
    }).join('') + '</span></div>';
  }).join('')
    || '<div class="empty-state">Nobody else yet. Tap the + under the group name to add people.</div>';
  // The list shows what the chart shows: same dates, currency and, after a tap on a bar, that month.
  document.getElementById('group-detail-chart').innerHTML = groupChartMarkup(group, activity);
  const scope = state.groupChart.scope;
  const listed = scope ? activity.filter(tx => tx.currency === scope.currency && (!scope.from || tx.date.slice(0, 7) >= scope.from) && tx.date.slice(0, 7) <= scope.to && !(scope.mine && tx.kind === 'shared' && !(tx.mine > 0))) : activity;
  // Like Splitwise: what was paid before the last time everyone was even stays folded.
  const settledOn = scope && !scope.picked ? groupSettledOn(group, scope.currency) : '';
  const old = settledOn ? listed.filter(tx => tx.date <= settledOn).length : 0, open = old && !state.groupChart.settled ? listed.filter(tx => tx.date > settledOn) : listed;
  const fold = document.getElementById('group-settled');
  fold.classList.toggle('hidden', !old);
  fold.textContent = (state.groupChart.settled ? 'Hide ' : 'Show ') + old + ' settled';
  document.getElementById('group-detail-count').textContent = (scope ? scope.label + ' · ' + scope.currency + ' · ' : '') + open.length + (open.length === 1 ? ' record' : ' records');
  document.getElementById('group-detail-activity').innerHTML = open.length ? open.map(tx => paymentRow(tx) || rowMarkup(tx)).join('') : '<div class="empty-state">' + (old ? 'All settled up since ' + dateLabel(settledOn) + '.' : activity.length ? 'Nothing here. Try another period or currency.' : 'No activity in this group yet.') + '</div>';
  document.getElementById('group-range-clear').classList.toggle('hidden', !scope?.picked);
}

// Spending together over time, one bar per month (Splitwise shows the same idea). Tap a bar to see who paid in that month.
state.groupChart = { range:6, mine:false, currency:'', pick:'' };
const monthShort = key => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleString('en-US', { month:'short' });
const nextMonth = key => { const date = new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 1); return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0'); };
function groupChartMarkup(group, activity) {
  state.groupChart.scope = null;
  const config = state.groupChart, rows = state.transactions.filter(tx => tx.groupId === group.id && tx.kind === 'shared' && tx.status !== 'draft');
  if (!rows.length) return '<div class="empty-state">Nothing shared yet. Once you add expenses, each month shows up here.</div>';
  const counts = new Map();
  for (const tx of rows) counts.set(tx.currency, (counts.get(tx.currency) || 0) + 1);
  for (const tx of activity) if (!counts.has(tx.currency)) counts.set(tx.currency, 0); // payments alone still need their currency here
  const currencies = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a));
  const currency = currencies.includes(config.currency) ? config.currency : currencies[0];
  const own = rows.filter(tx => tx.currency === currency), value = tx => config.mine ? tx.mine : tx.amount;
  const today = localToday().slice(0, 7), first = own.reduce((low, tx) => tx.date.slice(0, 7) < low ? tx.date.slice(0, 7) : low, today), lastTx = own.reduce((high, tx) => tx.date.slice(0, 7) > high ? tx.date.slice(0, 7) : high, today);
  // A fixed window ends this month, so empty months show as empty bars; "All" starts at the first expense.
  const months = [];
  for (let key = first; key <= lastTx && months.length < 240; key = nextMonth(key)) months.push(key);
  while (config.range && months.length < config.range) { const before = new Date(Number(months[0].slice(0, 4)), Number(months[0].slice(5, 7)) - 2, 1); months.unshift(before.getFullYear() + '-' + String(before.getMonth() + 1).padStart(2, '0')); }
  const shown = months.slice(config.range ? -config.range : 0);
  const totals = new Map(shown.map(key => [key, 0])), counted = new Map(shown.map(key => [key, 0]));
  for (const tx of own) { const key = tx.date.slice(0, 7); if (totals.has(key)) { totals.set(key, totals.get(key) + value(tx)); counted.set(key, counted.get(key) + 1); } }
  const biggest = Math.max(...totals.values(), 0.01);
  const pick = totals.has(config.pick) ? config.pick : '';
  const sum = [...totals.values()].reduce((a, b) => a + b, 0), average = sum / Math.max(1, shown.filter(key => key <= today).length);
  const bars = shown.map((key, index) => {
    const amount = totals.get(key), year = key.slice(0, 4), label = monthShort(key) + (index === 0 || key.slice(5) === '01' ? ' ’' + year.slice(2) : '');
    return '<button type="button" class="gc-col' + (!pick || key === pick ? ' is-picked' : '') + '" data-gchart-month="' + key + '" aria-pressed="' + (key === pick) + '" aria-label="' + monthShort(key) + ' ' + year + ': ' + esc(money(amount, currency)) + '"><span class="gc-bar"><i style="height:' + (amount ? Math.max(4, Math.round(amount / biggest * 100)) : 0) + '%"></i></span><small>' + esc(label) + '</small></button>';
  }).join('');
  const inMonth = own.filter(tx => pick ? tx.date.slice(0, 7) === pick : totals.has(tx.date.slice(0, 7))), paid = new Map();
  for (const tx of inMonth) paid.set(tx.payerName, (paid.get(tx.payerName) || 0) + tx.amount);
  const paidRows = [...paid.entries()].sort((a, b) => b[1] - a[1]), paidMax = Math.max(...paid.values(), 0.01);
  const long = key => monthShort(key) + ' ' + key.slice(0, 4);
  config.scope = { currency, mine:config.mine, picked:Boolean(pick), from:pick || (config.range ? shown[0] : ''), to:pick || shown.at(-1), label:pick ? long(pick) : config.range ? long(shown[0]) + ' – ' + long(shown.at(-1)) : 'All time' };
  const pickOne = (name, label, options, value) => '<label class="pg-filter"><select data-gchart="' + name + '" aria-label="' + label + '">' + options.map(([key, text]) => '<option value="' + esc(String(key)) + '"' + (String(key) === String(value) ? ' selected' : '') + '>' + esc(text) + '</option>').join('') + '</select></label>';
  return '<div class="pg-filters">' + pickOne('range', 'Period', [[6, '6 months'], [12, '12 months'], [0, 'All time']], config.range) + pickOne('mine', 'What to add up', [[0, 'Group total'], [1, 'My share']], config.mine ? 1 : 0) + (currencies.length > 1 ? pickOne('currency', 'Currency', currencies.map(code => [code, code]), currency) : '') + '</div>'
    + '<div class="gc-body"><div class="gc-chart" role="group" aria-label="Spending together by month">' + bars + '</div>'
    + '<div class="gc-side">'
    + '<div class="gc-summary"><div><span>' + (config.range ? 'Last ' + config.range + ' months' : 'All time') + '</span><strong>' + money(sum, currency) + '</strong></div><div><span>Monthly average</span><strong>' + money(average, currency) + '</strong></div></div>'
    + (inMonth.length || pick ? '<div class="gc-month"><strong>' + (pick ? monthShort(pick) + ' ' + pick.slice(0, 4) + ' · ' + money(totals.get(pick) || 0, currency) : 'Who paid') + '</strong><small>' + inMonth.length + ' ' + (inMonth.length === 1 ? 'expense' : 'expenses') + (config.mine ? ' · your share' : ' · whole group') + '</small>'
      + paidRows.map(([name, amount]) => '<div class="gc-paid"><span>' + esc(name === 'You' ? 'You paid' : name + ' paid') + '</span><span class="gc-paid-bar"><i style="width:' + Math.max(3, Math.round(amount / paidMax * 100)) + '%"></i></span><b>' + money(amount, currency) + '</b></div>').join('') + '</div>' : '') + '</div></div>';
}
document.getElementById('group-detail-chart').addEventListener('change', event => {
  const name = event.target.dataset.gchart, value = event.target.value;
  if (!name) return;
  state.groupChart[name] = name === 'range' ? Number(value) : name === 'mine' ? value === '1' : value;
  renderGroupDetail();
  document.querySelector('[data-gchart="' + name + '"]')?.focus();
});
document.getElementById('group-detail-chart').addEventListener('click', event => {
  const month = event.target.closest('[data-gchart-month]');
  if (!month) return;
  const key = month.dataset.gchartMonth;
  state.groupChart.pick = state.groupChart.pick === key ? '' : key;
  renderGroupDetail();
  document.querySelector('[data-gchart-month="' + key + '"]')?.focus();
});
document.getElementById('group-settled').addEventListener('click', () => { state.groupChart.settled = !state.groupChart.settled; renderGroupDetail(); });
document.getElementById('group-range-clear').addEventListener('click', () => { state.groupChart.pick = ''; renderGroupDetail(); });

function renderGroups() {
  const list = document.getElementById('group-list');
  if (!state.groups.length) {
    list.innerHTML = '<div class="group-empty">No groups yet. Create one for a household, trip, or event, then add shared expenses to it. <button type="button" data-create-group>Create your first group</button></div>';
    return;
  }
  list.innerHTML = '<div class="group-list">' + state.groups.map(group =>
    '<article class="group-card" data-open-group="' + esc(group.id) + '" role="button" tabindex="0" title="Open ' + esc(group.name) + '"><button type="button" class="group-icon icon-edit" data-icon-group="' + esc(group.id) + '" title="Change icon" aria-label="Change the icon of ' + esc(group.name) + '">' + icon(groupIconOf(group)) + '</button><span class="group-card-copy"><strong>' + esc(group.name) + '</strong><small>' + group.members.length + ' ' + (group.members.length === 1 ? 'person' : 'people') + '</small></span><span class="person-totals">' + (groupNets(group.id).map(net => '<span class="' + (net.balance > 0 ? 'owes-you' : 'you-owe') + '">' + (net.balance > 0 ? 'owed to you ' : 'you owe ') + '<b>' + money(Math.abs(net.balance), net.currency) + '</b></span>').join('') || '<span class="settled">settled</span>') + '</span><button type="button" class="pg-plus group-expense-button" data-use-group="' + esc(group.name) + '" aria-label="Add an expense to ' + esc(group.name) + '"><b>Add expense</b>' + icon('plus') + '</button></article>'
  ).join('') + '</div>';
}
// grouped: the row sits under its day's heading, so the date is not repeated in it. Lists without a heading keep the date.
// Money that changed currency is an exchange, unless the person gave it a name of their own. The rate is inside, when it is opened.
function shownTitle(tx) {
  const exchange = tx.kind === 'transfer' && tx.destinationCurrency && tx.currency !== tx.destinationCurrency;
  return exchange && /^(transfer(encia)?)?$/i.test(String(tx.title || '').trim()) ? 'Currency exchange' : tx.title;
}
function rowMarkup(tx, grouped, onAccount) {
  const shared = tx.kind === 'shared';
  const settlement = tx.kind === 'settlement_received' || tx.kind === 'settlement_paid';
  const transfer = tx.kind === 'transfer';
  const adjustment = tx.kind === 'balance_adjustment' || tx.kind === 'shared_balance_adjustment';
  const when = grouped === true ? '' : ' · ' + dateLabel(tx.date);
  const inGroup = tx.groupName && tx.groupName !== DIRECT_LABEL ? tx.groupName : '';
  const parts = list => list.filter(Boolean).join(' · ');
  const detail = tx.status === 'draft'
    ? parts(['Needs your share and split', esc(tx.groupName || 'Imported shared balance')]) + when
    : tx.kind === 'shared_receivable'
    ? esc(tx.account || 'Personal account') + when
    : tx.kind === 'shared_balance_adjustment'
    ? esc(tx.groupName || 'Imported shared balance') + when + (tx.note ? '<span class="row-note">' + esc(tx.note) + '</span>' : '')
    : settlement
    ? parts([esc(inGroup), esc(tx.account || 'Personal account')]) + when
    : transfer
    ? esc(tx.sourceAccount || 'Source') + ' → ' + esc(tx.destinationAccount || 'Destination') + when
    : shared
    ? (grouped === true ? esc(tx.payerMemberId ? tx.payerName + ' paid' : tx.account || 'You paid') : parts([esc(tx.account), esc(inGroup), esc(tx.payerMemberId ? tx.payerName + ' paid' : 'You paid')])) + when
    : parts([esc(tx.account || 'Personal')]) + when;
  const incoming = tx.kind === 'settlement_received';
  const positive = incoming || tx.kind === 'income' || tx.kind === 'expense_refund' || (adjustment && tx.adjustmentDirection === 'increase');
  const label = tx.status === 'draft' ? 'Needs split' : settlement ? (incoming ? 'Paid you back' : 'You paid back') : transfer ? 'Transfer' : tx.kind === 'shared_receivable' ? 'Owed to you' : adjustment ? (tx.category === 'Loan' ? (tx.adjustmentDirection === 'increase' ? 'You borrowed' : 'You lent') : grouped === true ? (tx.adjustmentDirection === 'increase' ? 'Adjusted up' : 'Adjusted down') : 'Balance adjustment') : shared ? 'Your share' : tx.kind === 'income' ? 'Income' : tx.kind === 'expense_refund' ? 'Purchase refund' : 'Expense';
  const tone = tx.status === 'draft' ? 'is-draft' : onAccount === true ? 'is-flat' : transfer || adjustment || tx.kind === 'shared_receivable' || tx.kind === 'settlement_paid' ? 'is-flat' : positive ? 'is-in' : 'is-out';
  const sign = transfer || tx.status === 'draft' || (grouped === true && adjustment) ? '' : positive ? '+' : '−';
  const title = esc(shownTitle(tx)) + (shared ? '<span class="shared-tag">SHARED</span>' : '') + (tx.status === 'draft' ? '<span class="shared-tag">NEEDS REVIEW</span>' : '');
  const editable = ['personal_expense', 'income', 'balance_adjustment', 'transfer', 'shared', 'settlement_received', 'settlement_paid', 'shared_receivable', 'expense_refund'].includes(tx.kind);
  return '<div class="transaction-row ' + tone + '" data-swipe="' + esc(tx.id) + '"' + (editable ? ' data-swipe-edit' : '') + '>' + iconTile(tx, 'transaction-icon') + '<div class="transaction-info"><strong>' + (editable ? '<button type="button" class="row-title" data-edit-transaction="' + esc(tx.id) + '" title="Edit ' + esc(tx.title) + '">' + title + '</button>' : title) + '</strong><small>' + [esc(tx.kind === 'shared_receivable' ? 'Shared balance' : settlement || transfer ? label : tx.category || label), detail].filter(Boolean).join(' · ') + '</small>' + (tx.receiptPath ? '<button type="button" class="receipt-open" data-receipt-path="' + esc(tx.receiptPath) + '">View receipt</button>' : '') + '</div><div class="transaction-meta"><strong>' + sign + money(shared && tx.status !== 'draft' && !onAccount ? tx.mine : tx.amount, tx.currency) + '</strong><small>' + (grouped === true && !onAccount && (settlement || transfer || tx.kind === 'personal_expense' || tx.kind === 'income') && tx.status !== 'draft' ? '' : onAccount && shared && tx.status !== 'draft' && Math.abs(tx.amount - tx.mine) > 0.004 ? 'Your share ' + money(tx.mine, tx.currency) : label) + '</small>' + '</div></div>';
}

function clearReceiptSelection() {
  if (state.receiptPreviewUrl) URL.revokeObjectURL(state.receiptPreviewUrl);
  state.receiptPreviewUrl = null;
  state.pendingReceipt = null;
  document.getElementById('receipt-file').value = document.getElementById('receipt-camera').value = '';
  document.getElementById('receipt-preview').classList.add('hidden');
  document.getElementById('receipt-preview-image').removeAttribute('src');
  document.getElementById('receipt-ai-status').textContent = '';
}

async function compactReceiptImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = Math.max(bitmap.width, bitmap.height);
    let scale = Math.min(1, 1500 / maxSide);
    for (let attempt = 0; attempt < 2; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', attempt ? 0.72 : 0.82));
      if (!blob) throw new Error('Could not prepare this image. Try another photo.');
      if (blob.size <= 1536 * 1024) return blob;
      scale *= 0.65;
    }
  } finally { bitmap.close(); }
  throw new Error('This receipt image is too large to read. Try a smaller photo.');
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read this image. Try again.'));
    reader.readAsDataURL(blob);
  });
}

async function readReceiptWithAi() {
  const button = document.getElementById('read-receipt');
  const status = document.getElementById('receipt-ai-status');
  if (!state.pendingReceipt) { status.textContent = 'Choose a receipt photo first.'; return; }
  setBusy(button, true, 'Read receipt');
  status.textContent = 'Preparing the image…';
  try {
    const image = await compactReceiptImage(state.pendingReceipt);
    const imageBase64 = await blobToBase64(image);
    status.textContent = 'Sending this receipt image to Google AI…';
    const result = await db.functions.invoke('parse-receipt', { body: { mimeType:'image/jpeg', imageBase64 } });
    if (result.error) {
      let message = result.error.message || 'Could not read the receipt. Enter details manually.';
      try { message = (await result.error.context.json()).error || message; } catch {}
      throw new Error(message);
    }
    const draft = result.data?.draft;
    if (!draft) throw new Error('No receipt draft was returned. Enter details manually.');
    if (draft.description) document.getElementById('description').value = draft.description;
    if (Number(draft.amount) > 0) document.getElementById('amount').value = draft.amount;
    if (/^\d{4}-\d{2}-\d{2}$/.test(draft.date || '')) document.getElementById('date').value = draft.date;
    if ([...document.getElementById('category').options].some(option => option.value === draft.category || option.text === draft.category)) document.getElementById('category').value = draft.category;
    if (isCurrencyCode(draft.currency)) {
      const matchingAccount = state.accounts.find(account => account.currency === draft.currency);
      if (matchingAccount) document.getElementById('account').value = matchingAccount.id;
    }
    updateSplitPreview();
    status.textContent = (draft.clarifyingQuestion ? draft.clarifyingQuestion + ' ' : '') + 'Draft filled in. Check the date, currency, account, and every field before saving.';
  } catch (error) {
    status.textContent = error.message || 'Could not read the receipt. Enter details manually.';
  } finally { setBusy(button, false, 'Read receipt'); }
}

async function attachReceipt(transactionId) {
  const file = state.pendingReceipt;
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG, or WebP receipt photo.');
  // Phone photos weigh several MB. A smaller copy reads just as well; the original is kept only if it is lighter.
  let photo = file;
  try { const compact = await compactReceiptImage(file); if (compact.size < file.size) photo = compact; } catch {}
  const extension = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' }[photo.type];
  const path = state.user.id + '/' + transactionId + '/' + crypto.randomUUID() + '.' + extension;
  const bucket = db.storage.from('buddi-receipts');
  const uploaded = await bucket.upload(path, photo, { contentType:photo.type, cacheControl:'3600', upsert:false });
  if (uploaded.error) throw uploaded.error;
  const attached = await db.from('attachments').insert({ transaction_id:transactionId, storage_path:path, mime_type:photo.type });
  if (attached.error) {
    await bucket.remove([path]);
    throw attached.error;
  }
  return path;
}

// Deletes every receipt photo and its link. The transactions are never touched.
async function deleteReceiptPhotos() {
  let deleted = 0;
  while (true) {
    const page = await db.from('attachments').select('id, storage_path').order('id').limit(100);
    if (page.error) throw page.error;
    if (!page.data.length) return deleted;
    const files = await db.storage.from('buddi-receipts').remove(page.data.map(row => row.storage_path));
    if (files.error) throw files.error;
    const rows = await db.from('attachments').delete().in('id', page.data.map(row => row.id)).select('id');
    if (rows.error) throw rows.error;
    if (!rows.data.length) throw new Error('The photo list did not change.');
    deleted += rows.data.length;
  }
}
async function removeReceiptPath(path) {
  if (path) await db.storage.from('buddi-receipts').remove([path]);
}

async function openPrivateReceipt(path) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) { showToast('Allow pop-ups to view this private receipt.'); return; }
  try {
    const result = await db.storage.from('buddi-receipts').createSignedUrl(path, 60);
    if (result.error) throw result.error;
    tab.location.href = result.data.signedUrl;
  } catch (error) {
    tab.close();
    showToast(error.message || 'Could not open this receipt.');
  }
}
// Search ignores accents, so "peluqueria" finds "Peluquería".
const searchable = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function filteredTransactions() {
  const search = searchable(document.getElementById('transaction-search').value.trim());
  const type = document.getElementById('filter-type').value;
  const currency = document.getElementById('filter-currency').value;
  const accountId = document.getElementById('filter-account').value || 'all';
  const category = document.getElementById('filter-category').value || 'all';
  const start = document.getElementById('filter-start-date').value;
  const end = document.getElementById('filter-end-date').value;
  const status = document.getElementById('transaction-filter-status');
  if (start && end && start > end) {
    status.textContent = 'Start date must be on or before the end date.';
    status.classList.add('filter-error');
    return [];
  }
  status.classList.remove('filter-error');
  const accountIds = accountId === 'all' ? null : accountIdsLike(accountId);
  const matches = state.transactions.filter(tx => {
    const kindMatch = type === 'all' || (type === 'settlement' ? tx.kind.startsWith('settlement_') : tx.kind === type);
    const searchText = [tx.title, shownTitle(tx), tx.category, tx.account, tx.sourceAccount, tx.destinationAccount, tx.groupName, tx.payerName, tx.counterpartyName, ...tx.friends].join(' ');
    return kindMatch && (category === 'all' || (tx.category || 'Uncategorized') === category) && (!accountIds || accountIds.has(tx.accountId) || accountIds.has(tx.sourceAccountId) || accountIds.has(tx.destinationAccountId)) && (currency === 'all' || tx.currency === currency) && (!start || tx.date >= start) && (!end || tx.date <= end) && (!search || searchable(searchText).includes(search));
  });
  status.textContent = matches.length === state.transactions.length
    ? matches.length + ' transactions'
    : 'Showing ' + matches.length + ' of ' + state.transactions.length + ' transactions';
  return matches;
}

// A long history is drawn in parts so the page stays quick on a phone. Totals and the CSV always use every row.
const TRANSACTIONS_PAGE = 100;
let transactionsShown = TRANSACTIONS_PAGE;
function refilterTransactions() { transactionsShown = TRANSACTIONS_PAGE; renderTransactions(); }
const txFiltersActive = () => Boolean(document.getElementById('transaction-search').value.trim() || ['filter-type', 'filter-currency', 'filter-account', 'filter-category'].some(id => document.getElementById(id).value !== 'all') || document.getElementById('filter-start-date').value || document.getElementById('filter-end-date').value);
// Search results cross months, so they are grouped by day with the year.
function resultsMarkup(rows) {
  let day = '';
  return rows.map(tx => {
    const heading = tx.date === day ? '' : '<h3 class="tx-result-day">' + new Date(tx.date + 'T12:00:00').toLocaleDateString('en-US', { weekday:'short', month:'short', day:'numeric', year:'numeric' }) + '</h3>';
    day = tx.date;
    return heading + rowMarkup(tx, true);
  }).join('');
}
function renderTransactions() {
  const empty = '<div class="empty-state">No transactions yet. Add one to start your personal ledger.</div>';
  document.getElementById('recent-transactions').innerHTML = state.transactions.length ? state.transactions.slice(0, 5).map(rowMarkup).join('') : empty;
  const matches = filteredTransactions();
  const hasFilters = txFiltersActive();
  document.getElementById('transaction-results').classList.toggle('hidden', !hasFilters);
  document.getElementById('transaction-board').classList.toggle('hidden', hasFilters);
  document.getElementById('all-transactions').innerHTML = !hasFilters ? '' : matches.length ? resultsMarkup(matches.slice(0, transactionsShown)) + (matches.length > transactionsShown ? '<div class="show-more-row"><button type="button" class="secondary-button" data-more-transactions>Show more (' + (matches.length - transactionsShown) + ')</button></div>' : '') : '<div class="empty-state">No transactions match.</div>';
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text.trimStart())) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function exportTransactionsCsv(rows) {
  if (!rows.length) { showToast('There are no matching transactions to export.'); return; }
  const labels = { personal_expense:'Expense', income:'Income', expense_refund:'Purchase refund', shared:'Shared expense', shared_receivable:'Shared balance', shared_balance_adjustment:'Shared balance adjustment', transfer:'Transfer', balance_adjustment:'Balance adjustment', settlement_received:'Repayment received', settlement_paid:'Repayment sent' };
  const header = ['Date', 'Type', 'Description', 'Category', 'Total amount', 'Currency', 'Account', 'From account', 'To account', 'Group', 'Paid by', 'Your share', 'Received amount', 'Received currency', 'USD value', 'With'];
  const lines = [header, ...rows.map(tx => [
    tx.date, labels[tx.kind] || tx.kind, tx.title, tx.category,
    Number(tx.amount).toFixed(2), tx.currency, tx.account, tx.sourceAccount, tx.destinationAccount,
    tx.groupName, tx.kind === 'shared' ? tx.payerName : '', tx.kind === 'shared' ? Number(tx.mine).toFixed(2) : '',
    tx.kind === 'transfer' ? Number(tx.destinationAmount).toFixed(2) : '', tx.kind === 'transfer' ? tx.destinationCurrency : '',
    tx.usdAmount === null ? '' : Number(tx.usdAmount).toFixed(2), [...tx.friends, tx.counterpartyName].filter(Boolean).join('; ')
  ])].map(row => row.map(csvCell).join(','));
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type:'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'buddi-transactions-' + localToday() + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(rows.length + ' transactions exported.');
}

function loadSpreadsheetParser() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (xlsxLoadPromise) return xlsxLoadPromise;
  xlsxLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
    script.onload = () => {
      if (window.XLSX) resolve(window.XLSX);
      else { xlsxLoadPromise = null; reject(new Error('The spreadsheet parser did not load.')); }
    };
    script.onerror = () => { xlsxLoadPromise = null; reject(new Error('Could not load the spreadsheet parser. Check your internet connection and try again.')); };
    document.head.appendChild(script);
  });
  return xlsxLoadPromise;
}

function normalizeImportHeader(value) { return String(value ?? '').normalize('NFD').trim().toLowerCase().replace(/[^a-z0-9]/g, ''); }

const IMPORT_SHORT_DATE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/;
// 05/12 is May or December depending on the country. The column tells which one when some day is above 12; otherwise the owner chooses.
function importDateOrder(values) {
  const short = values.map(value => typeof value === 'string' ? value.trim().match(IMPORT_SHORT_DATE) : null).filter(Boolean);
  const dayFirst = short.some(match => Number(match[1]) > 12), monthFirst = short.some(match => Number(match[2]) > 12);
  return { needed:short.length > 0, order:dayFirst === monthFirst ? '' : dayFirst ? 'dmy' : 'mdy', example:short[0]?.[0] || '' };
}

function parseImportDate(value, XLSX, order = 'mdy') {
  const build = (year, month, day) => {
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : '';
  };
  if (value instanceof Date && !Number.isNaN(value.getTime())) return build(value.getFullYear(), value.getMonth() + 1, value.getDate());
  if (typeof value === 'number') {
    const parts = XLSX.SSF.parse_date_code(value);
    return parts ? build(parts.y, parts.m, parts.d) : '';
  }
  const text = String(value ?? '').trim();
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return build(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const short = text.match(IMPORT_SHORT_DATE);
  if (short) {
    const year = Number(short[3]) < 100 ? Number(short[3]) + (Number(short[3]) < 70 ? 2000 : 1900) : Number(short[3]);
    return order === 'dmy' ? build(year, Number(short[2]), Number(short[1])) : build(year, Number(short[1]), Number(short[2]));
  }
  const parsed = /[a-z]/i.test(text) ? new Date(text) : new Date(NaN);
  return Number.isNaN(parsed.getTime()) ? '' : build(parsed.getFullYear(), parsed.getMonth() + 1, parsed.getDate());
}

function parseImportNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value ?? '').trim().replace(/S\/\.?|US\$|USD|PEN/gi, '').replace(/[\s$£€]/g, '');
  if (!text) return null;
  const negativeParens = /^\(.*\)$/.test(text);
  text = text.replace(/[()]/g, '');
  if (/^-?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(text)) text = text.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d+,\d{1,2}$/.test(text) && !text.includes('.')) text = text.replace(',', '.');
  else text = text.replace(/,/g, '');
  const number = Number(text);
  if (!Number.isFinite(number)) return null;
  return negativeParens ? -Math.abs(number) : number;
}

function importType(flowValue, categoryValue) {
  const flow = String(flowValue ?? '').normalize('NFD').trim().toLowerCase().replace(/[^a-z]/g, '');
  // Records with other people need their split, so a file cannot bring them in.
  if (/^(shared|repayment|purchaserefund)/.test(flow)) return 'unknown';
  if (['transfer', 'transferencia'].includes(flow)) return 'transfer';
  if (['balanceincrease', 'startingbalance', 'openingbalance'].includes(flow)) return 'balance_adjustment_increase';
  if (flow === 'balancedecrease') return 'balance_adjustment_decrease';
  const category = String(categoryValue ?? '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (flow.includes('transferout') || flow === 'outgoingtransfer') return 'transfer_out';
  if (flow.includes('transferin') || flow === 'incomingtransfer') return 'transfer_in';
  if (category === 'balanceupdate' || category === 'balanceadjustment') {
    if (flow.includes('income')) return 'balance_adjustment_increase';
    if (flow === 'exp' || flow.includes('expense')) return 'balance_adjustment_decrease';
    return 'unknown';
  }
  if (flow.includes('income') || flow === 'ingreso') return 'income';
  if (flow === 'exp' || flow.includes('expense') || ['gasto', 'egreso'].includes(flow)) return 'personal_expense';
  return 'unknown';
}

// Owner-specific import rules are optional and live in importer.local.js, which git ignores
// (see importer.local.example.js). Without them the reader only uses the generic columns and
// treats every pair of transfer legs as a movement between two of the owner's accounts.
const importProfile = Object.assign({
  sharedBalanceAccounts:[],   // source account names that hold balances with other people, e.g. a Splitwise account
  sharedGroupName:'Imported shared balances',
  personAliases:{},           // note value -> person name, e.g. { other:'Alex' }
  defaultPayer:'',            // person who paid expenses recorded on a shared-balance account
  refundRules:[]              // [{ note:'cashback', descriptionIncludes:'store' }] turns a repayment into a purchase refund
}, window.BUDDI_IMPORT_PROFILE || {});
const isSharedBalanceAccount = name => importProfile.sharedBalanceAccounts.some(item => item.toLowerCase() === String(name || '').toLowerCase());

const historyFields = [
  { key:'period', label:'Date', aliases:['period', 'date', 'transactiondate', 'fecha'] },
  { key:'incomeexpense', label:'Type', aliases:['incomeexpense', 'type', 'transactiontype', 'flow', 'tipo'] },
  { key:'amount', label:'Amount', aliases:['amount', 'totalamount', 'value', 'total', 'monto', 'importe'] },
  { key:'currency', label:'Currency', aliases:['currency', 'curr', 'moneda', 'divisa'] },
  { key:'accounts', label:'Account', aliases:['accounts', 'account', 'accountname', 'cuenta'] },
  { key:'category', label:'Category', aliases:['category', 'categoria'] },
  { key:'description', label:'Description', aliases:['description', 'memo', 'merchant', 'descripcion', 'detalle', 'concepto'] },
  { key:'toaccount', label:'To account', aliases:['toaccount', 'destinationaccount', 'cuentadestino', 'cuentadedestino'] },
  { key:'toamount', label:'To amount', aliases:['toamount', 'receivedamount', 'amountreceived', 'montodestino', 'montorecibido'] },
  { key:'tocurrency', label:'To currency', aliases:['tocurrency', 'receivedcurrency', 'monedadestino'] },
  { key:'fromaccount', label:'From account', aliases:['fromaccount', 'cuentaorigen', 'cuentadeorigen'], extra:true },
  { key:'note', label:'Note / person', aliases:['note', 'notes', 'person', 'counterparty', 'nota'], extra:true },
  { key:'usd', label:'Historical USD value', aliases:['usd', 'usdamount', 'usdvalue'], extra:true },
  { key:'splitwise', label:'Counterpart account / tag', aliases:['splitwise', 'tag', 'counterpart'], extra:true }
];
const HISTORY_REQUIRED = ['period', 'incomeexpense', 'amount', 'currency', 'accounts'];
const TEMPLATE_EXAMPLE = 'Example, delete this row';
const hasHistoryHeaders = headers => { const index = historyColumnMap(headers); return HISTORY_REQUIRED.every(key => index[key] !== undefined); };
const importCurrency = value => {
  const text = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
  return ['S/', 'S/.', 'SOL', 'SOLES'].includes(text) ? 'PEN' : ['$', 'US$', 'DOLAR', 'DOLARES', 'DOLLAR', 'DOLLARS'].includes(text) ? 'USD' : text;
};

// The columns Buddi understands, with one example of each type of row.
function downloadHistoryTemplate() {
  const day = localToday();
  const lines = [
    ['Date', 'Type', 'Amount', 'Currency', 'Account', 'Category', 'Description', 'To account', 'To amount', 'To currency'],
    [day, 'Expense', '25.50', 'PEN', 'Cash', 'Eating Out', TEMPLATE_EXAMPLE, '', '', ''],
    [day, 'Income', '1500.00', 'USD', 'Checking', 'Salary', TEMPLATE_EXAMPLE, '', '', ''],
    [day, 'Transfer', '200.00', 'PEN', 'Savings', '', TEMPLATE_EXAMPLE, 'Cash', '', ''],
    [day, 'Transfer', '370.00', 'PEN', 'Savings', '', TEMPLATE_EXAMPLE, 'Checking', '100.00', 'USD'],
    [day, 'Balance increase', '800.00', 'PEN', 'Savings', '', TEMPLATE_EXAMPLE, '', '', '']
  ].map(row => row.map(csvCell).join(','));
  const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type:'text/csv;charset=utf-8' })), link = document.createElement('a');
  link.href = url; link.download = 'buddi-import-template.csv';
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function historySheetInfo(workbook, XLSX, sheetName) {
  const grid = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header:1, raw:true, defval:'' });
  const rows = [];
  for (let rowIndex = 0; rowIndex < Math.min(grid.length, 25); rowIndex++) {
    if (grid[rowIndex].some(value => String(value ?? '').trim())) rows.push(rowIndex);
  }
  const detected = rows.find(rowIndex => hasHistoryHeaders(grid[rowIndex]));
  return { sheetName, grid, rows, headerRow:detected ?? rows[0] ?? 0 };
}

function historyColumnMap(headers) {
  const normalized = headers.map(normalizeImportHeader);
  const index = {};
  for (const field of historyFields) {
    const found = normalized.findIndex(header => field.aliases.includes(header));
    if (found >= 0) index[field.key] = found;
  }
  if (normalized.includes('accounts1')) index.accounts1 = normalized.indexOf('accounts1');
  return index;
}

function findHistorySheet(workbook, XLSX) {
  for (const sheetName of workbook.SheetNames) {
    const info = historySheetInfo(workbook, XLSX, sheetName);
    if (info.rows.some(rowIndex => hasHistoryHeaders(info.grid[rowIndex]))) return info;
  }
  return workbook.SheetNames.length ? historySheetInfo(workbook, XLSX, workbook.SheetNames[0]) : null;
}

function analyzeHistoryWorkbook(workbook, XLSX, located) {
  located ||= findHistorySheet(workbook, XLSX);
  if (!located) throw new Error('This file does not contain a worksheet to preview.');
  located.index = located.index || historyColumnMap(located.grid[located.headerRow] || []);
  const missing = HISTORY_REQUIRED.filter(key => located.index[key] === undefined);
  if (missing.length) throw new Error('Choose which column of your file has: ' + missing.map(key => historyFields.find(field => field.key === key).label).join(', ') + '. Then press Update preview.');
  const dates = importDateOrder(located.grid.slice(located.headerRow + 1).map(cells => cells?.[located.index.period]));
  const dateOrder = located.dateOrder || dates.order;
  if (dates.needed && !dateOrder) throw new Error('Choose how the dates are written: ' + dates.example + ' can be read in two ways. Then press Update preview.');
  const get = (cells, key) => located.index[key] === undefined ? '' : cells[located.index[key]];
  const sourceRows = [];
  for (let i = located.headerRow + 1; i < located.grid.length; i++) {
    const cells = located.grid[i];
    if (!cells || cells.every(value => String(value ?? '').trim() === '')) continue;
    const flow = get(cells, 'incomeexpense');
    const category = get(cells, 'category');
    const amountValue = parseImportNumber(get(cells, 'amount'));
    const date = parseImportDate(get(cells, 'period'), XLSX, dateOrder);
    const currency = importCurrency(get(cells, 'currency'));
    const kind = importType(flow, category);
    const text = key => String(get(cells, key) ?? '').trim();
    const account = text('accounts') || (kind === 'transfer' ? text('fromaccount') : '');
    const toAmount = parseImportNumber(get(cells, 'toamount'));
    const usdAmount = parseImportNumber(get(cells, 'usd'));
    sourceRows.push({
      negative:amountValue < 0, toAccount:text('toaccount'), toAmount:toAmount ? Math.abs(toAmount) : null, toCurrency:importCurrency(get(cells, 'tocurrency')),
      sourceRow:i + 1, date, kind, amount:amountValue === null ? 0 : Math.abs(amountValue), currency,
      account, category:String(category ?? '').trim(), description:String(get(cells, 'description') ?? '').trim(),
      note:String(get(cells, 'note') ?? '').trim(),
      usdAmount:usdAmount !== null && usdAmount > 0 ? usdAmount : null,
      counterpartCandidates:[String(get(cells, 'category') ?? '').trim(), String(get(cells, 'splitwise') ?? '').trim()].filter(Boolean),
      issue:text('description') === TEMPLATE_EXAMPLE ? 'example row from the template' : !date ? 'date not understood' : amountValue === null || amountValue === 0 ? 'amount missing or zero' : !['USD', 'PEN'].includes(currency) ? 'currency is not PEN or USD' : !account ? 'account missing' : kind === 'unknown' ? 'type not imported' : ''
    });
  }
  const sourceAccounts = [...new Map(sourceRows.filter(row => row.account).map(row => [row.account.toLowerCase() + ':' + row.currency, { name:row.account, currency:row.currency }])).values()];
  const sourceAccountNames = new Set(sourceAccounts.map(item => item.name.toLowerCase()));
  for (const row of sourceRows) {
    row.counterpart = row.counterpartCandidates.find(name => name.toLowerCase() !== row.account.toLowerCase() && sourceAccountNames.has(name.toLowerCase())) || '';
  }

  // Some files write every expense as a negative number. When only some are, those may be refunds.
  const mixedSigns = new Set(['personal_expense', 'income'].filter(kind => { const rows = sourceRows.filter(row => row.kind === kind && !row.issue); return rows.some(row => row.negative) && rows.some(row => !row.negative); }));
  const knownAccounts = [...state.accounts, ...sourceAccounts].map(account => ({ name:account.name.toLowerCase(), currency:account.currency }));
  const knownCategory = (kind, name) => categoryNames(kind).find(known => known.toLowerCase() === name.toLowerCase()) || name;

  const records = [];
  const needsReview = [];
  let transferPairCount = 0;
  const pendingIn = new Set(sourceRows.filter(row => row.kind === 'transfer_in' && !row.issue));
  for (const row of sourceRows) {
    if (row.kind === 'transfer_in') { if (row.issue) needsReview.push(row); continue; }
    if (row.kind === 'transfer') {
      // One row for the whole movement. An account keeps one currency, so a different amount means the other currency.
      const other = row.currency === 'PEN' ? 'USD' : 'PEN', named = knownAccounts.filter(account => account.name === row.toAccount.toLowerCase());
      const toCurrency = row.toCurrency || (row.toAmount && row.toAmount !== row.amount || named.length && named.every(account => account.currency === other) ? other : row.currency);
      const issue = row.issue || (!row.toAccount ? 'transfer without a To account' : !['USD', 'PEN'].includes(toCurrency) ? 'To currency is not PEN or USD'
        : toCurrency === row.currency && row.account.toLowerCase() === row.toAccount.toLowerCase() ? 'both accounts are the same'
        : toCurrency !== row.currency && !row.toAmount ? 'write the amount received in To amount'
        : toCurrency === row.currency && row.toAmount && row.toAmount !== row.amount ? 'same currency, but a different amount received'
        : isSharedBalanceAccount(row.account) || isSharedBalanceAccount(row.toAccount) ? 'Shared-balance transfer needs a person' : '');
      if (issue) { needsReview.push({ ...row, issue }); continue; }
      records.push({
        sourceRow:row.sourceRow, date:row.date, kind:'transfer', description:row.description || row.note, amount:row.amount, currency:row.currency,
        account:row.account, destination:row.toAccount, toAmount:toCurrency === row.currency ? row.amount : row.toAmount, toCurrency, category:'', usdAmount:row.usdAmount, counterparty:''
      });
      continue;
    }
    if (row.kind === 'transfer_out') {
      if (row.issue) { needsReview.push(row); continue; }
      const candidates = [...pendingIn].filter(inRow => !inRow.issue && row.date === inRow.date && row.amount === inRow.amount && row.currency === inRow.currency && row.account.toLowerCase() !== inRow.account.toLowerCase() && (!row.counterpart || row.counterpart.toLowerCase() === inRow.account.toLowerCase()) && (!inRow.counterpart || inRow.counterpart.toLowerCase() === row.account.toLowerCase()) && (row.counterpart || inRow.counterpart) && (!row.note || !inRow.note || row.note.toLowerCase() === inRow.note.toLowerCase()));
      if (candidates.length !== 1) { needsReview.push({ ...row, issue:candidates.length ? 'ambiguous transfer pair' : 'unpaired transfer' }); continue; }
      const paired = candidates[0];
      pendingIn.delete(paired);
      transferPairCount++;
      const sourceIsShared = isSharedBalanceAccount(row.account);
      const destinationIsShared = isSharedBalanceAccount(paired.account);
      let kind = destinationIsShared ? 'shared_receivable' : sourceIsShared ? 'shared_repayment' : 'transfer';
      let counterparty = row.note || paired.note;
      const description = row.description || paired.description || row.note || paired.note;
      if (kind === 'shared_receivable' && importProfile.personAliases[counterparty.toLowerCase()]) counterparty = importProfile.personAliases[counterparty.toLowerCase()];
      if (kind === 'shared_repayment' && importProfile.refundRules.some(rule => counterparty.toLowerCase() === String(rule.note || '').toLowerCase() && description.toLowerCase().includes(String(rule.descriptionIncludes || '').toLowerCase()))) { kind = 'expense_refund'; counterparty = ''; }
      if (['shared_receivable', 'shared_repayment'].includes(kind) && (!counterparty || ['other', 'cashback', 'payment', 'fees'].includes(counterparty.toLowerCase()))) {
        needsReview.push({ ...row, issue:'Shared-balance transfer needs a person' });
        continue;
      }
      records.push({
        sourceRow:row.sourceRow, date:row.date, kind, description,
        sourceRows:[row.sourceRow, paired.sourceRow],
        amount:row.amount, currency:row.currency, account:row.account, destination:paired.account,
        category:'', usdAmount:row.usdAmount || paired.usdAmount,
        counterparty:['shared_receivable', 'shared_repayment'].includes(kind) ? counterparty : ''
      });
      continue;
    }
    if (isSharedBalanceAccount(row.account) && row.kind.startsWith('balance_adjustment') && !row.issue) {
      records.push({
        sourceRow:row.sourceRow, date:row.date, kind:'shared_balance_adjustment',
        description:row.description || row.note || 'Shared balance adjustment', amount:row.amount, currency:row.currency,
        account:row.account, destination:'', category:'Balance adjustment',
        adjustmentDirection:row.kind === 'balance_adjustment_increase' ? 'increase' : 'decrease',
        usdAmount:row.usdAmount, assumption:'Shared-balance adjustment without a person; assign it later if you know who it was with.'
      });
      continue;
    }
    if (isSharedBalanceAccount(row.account) && row.kind === 'personal_expense' && !row.issue && importProfile.defaultPayer) {
      records.push({
        sourceRow:row.sourceRow, date:row.date, kind:'shared_expense_assumed', description:row.description || row.note,
        amount:row.amount, currency:row.currency, account:row.account, destination:'', category:row.category,
        counterparty:importProfile.defaultPayer, assumption:'Paid by ' + importProfile.defaultPayer + ' for you; counts fully as your expense. Confirm the person.', usdAmount:row.usdAmount
      });
      continue;
    }
    if (isSharedBalanceAccount(row.account)) {
      needsReview.push({ ...row, issue:'Shared-balance row needs the person who paid' });
      continue;
    }
    if (row.issue) { needsReview.push(row); continue; }
    const adjustment = row.kind.startsWith('balance_adjustment');
    records.push({
      sourceRow:row.sourceRow, date:row.date, kind:adjustment ? 'balance_adjustment' : row.kind,
      description:row.description || row.note, amount:row.amount, currency:row.currency, account:row.account,
      destination:'', category:adjustment ? 'Balance adjustment' : row.category && knownCategory(row.kind === 'income' ? 'income' : 'expense', row.category),
      caution:mixedSigns.has(row.kind) && row.negative ? 'Negative amount, maybe a refund. Approve it only if it is ' + (row.kind === 'income' ? 'income' : 'an expense') : '',
      adjustmentDirection:row.kind === 'balance_adjustment_increase' ? 'increase' : row.kind === 'balance_adjustment_decrease' ? 'decrease' : '',
      usdAmount:row.usdAmount
    });
  }
  for (const row of pendingIn) needsReview.push({ ...row, issue:'unpaired transfer' });

  const possibleDuplicates = [];
  for (let i = 0; i < records.length; i++) for (let j = i + 1; j < records.length; j++) {
    const first = records[i], second = records[j];
    const firstAccount = first.kind === 'expense_refund' ? first.destination : first.account;
    const secondAccount = second.kind === 'expense_refund' ? second.destination : second.account;
    if ((first.kind === 'income' && second.kind === 'expense_refund' || first.kind === 'expense_refund' && second.kind === 'income') && first.date === second.date && first.currency === second.currency && firstAccount?.toLowerCase() === secondAccount?.toLowerCase() && first.description.trim().toLowerCase() === second.description.trim().toLowerCase() && Math.abs(first.amount - second.amount) <= 0.02) possibleDuplicates.push({ first:first.sourceRow, second:second.sourceRow, description:first.description });
  }
  const duplicateRows = new Set(possibleDuplicates.flatMap(item => [item.first, item.second]));
  const reviewItems = records.map(record => {
    const flags = [];
    const supported = ['personal_expense', 'income', 'balance_adjustment', 'transfer', 'shared_receivable', 'shared_repayment', 'shared_balance_adjustment', 'expense_refund', 'shared_expense_assumed'].includes(record.kind);
    if (record.assumption) flags.push(record.kind === 'shared_expense_assumed' ? 'Paid by ' + (record.counterparty || 'another person') + ' for you: counts fully as your expense and as money you owe them. Edit it later if it was split.' : record.kind === 'shared_balance_adjustment' ? 'Origin unknown; direction is preserved without assigning a person' : 'Assumption needs confirmation');
    if (duplicateRows.has(record.sourceRow)) flags.push('Possible duplicate');
    if (record.caution) flags.push(record.caution);
    if (!supported) flags.push('Not supported in this import pass');
    const needsDecision = record.caution || duplicateRows.has(record.sourceRow) || (record.assumption && !['shared_expense_assumed', 'shared_balance_adjustment'].includes(record.kind));
    return { record, sourceRows:record.sourceRows || [record.sourceRow], status:!supported ? 'excluded' : needsDecision ? 'pending' : 'approved', canApprove:supported, flags };
  });
  for (const row of needsReview) reviewItems.push({ record:row, sourceRows:[row.sourceRow], status:'excluded', canApprove:false, flags:[row.issue || 'Could not map row'] });
  reviewItems.sort((a, b) => a.sourceRows[0] - b.sourceRows[0]);
  return {
    sheetName:located.sheetName, sourceRowCount:sourceRows.length, records, needsReview, reviewItems,
    reviewCount:reviewItems.filter(item => item.status === 'pending' && item.flags.length).length,
    transferPairCount,
    paidByOtherCount:records.filter(row => row.kind === 'shared_expense_assumed').length,
    possibleDuplicates,
    snapshotCount:records.filter(row => row.usdAmount !== null).length,
    duplicateHeaderIgnored:located.index.accounts1 !== undefined
  };
}

// The ledger shape an approved preview record is saved as. Used both to insert new rows and to
// recognise rows that an earlier import of the same (or an updated) file already saved.
function historyLedgerShape(row) {
  const description = row.description || row.kind.replace(/_/g, ' ');
  const base = { description, category:undefined, direction:'', counterparty:'', accounts:{} };
  if (row.kind === 'transfer') return { ...base, type:'transfer', accounts:{ source:row.account, destination:row.destination } };
  if (row.kind === 'shared_receivable') return { ...base, type:'shared_receivable', accounts:{ account:row.account }, counterparty:row.counterparty || '' };
  if (row.kind === 'shared_repayment') return { ...base, type:'settlement_received', accounts:{ account:row.destination }, counterparty:row.counterparty || '' };
  if (row.kind === 'expense_refund') return { ...base, type:'expense_refund', accounts:{ account:row.destination }, category:row.category || 'Purchase refund' };
  if (row.kind === 'shared_balance_adjustment') return { ...base, type:'shared_balance_adjustment', direction:row.adjustmentDirection || '' };
  if (row.kind === 'shared_expense_assumed') return { ...base, type:'shared_expense', category:row.category || 'Other expense', counterparty:row.counterparty || importProfile.defaultPayer || '' };
  if (row.kind === 'balance_adjustment') return { ...base, type:'balance_adjustment', accounts:{ account:row.account }, category:'Balance adjustment', direction:row.adjustmentDirection || '' };
  if (row.kind === 'personal_expense') return { ...base, type:'personal_expense', accounts:{ account:row.account }, category:row.category || 'Other expense' };
  if (row.kind === 'income') return { ...base, type:'income', accounts:{ account:row.account }, category:row.category || null };
  return { ...base, type:row.kind, accounts:{ account:row.account } };
}

const historyMatchText = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const historyMatchAmount = value => Number(value || 0).toFixed(2);
// Where a movement happened: two rows can only be the same record if this part is identical.
const historyPlaceKey = entry => [entry.type, entry.date, entry.currency, historyMatchText(entry.accounts.account), historyMatchText(entry.accounts.source), historyMatchText(entry.accounts.destination), entry.direction || ''].join('|');
const historyCompareFields = [
  { key:'amount', label:'amount', value:entry => historyMatchAmount(entry.amount), show:entry => historyMatchAmount(entry.amount) },
  { key:'received', label:'amount received', value:entry => historyMatchAmount(entry.toAmount), show:entry => historyMatchAmount(entry.toAmount), skip:sheet => !sheet.toCurrency || sheet.toCurrency === sheet.currency },
  { key:'description', label:'description', value:entry => historyMatchText(entry.description), show:entry => entry.description || '(none)' },
  { key:'category', label:'category', value:entry => historyMatchText(entry.category), show:entry => entry.category || '(none)', skip:(sheet, saved) => sheet.category === undefined },
  { key:'counterparty', label:'person', value:entry => historyMatchText(entry.counterparty), show:entry => entry.counterparty || '(none)', skip:(sheet, saved) => !sheet.counterparty && !saved.counterparty }
];
function historyDifferences(sheet, saved) {
  return historyCompareFields.filter(field => !field.skip?.(sheet, saved) && field.value(sheet) !== field.value(saved))
    .map(field => ({ key:field.key, label:field.label, from:field.show(saved), to:field.show(sheet) }));
}

// Reads the saved transactions so the preview can tell new rows from rows already in Buddi: those of an
// earlier import (any file) and those written by hand. Only the fingerprint of the new file is sent.
async function loadImportedLedger(sourceHash) {
  const results = await Promise.all([
    selectAll(() => db.from('transactions').select('*').or('capture_source.eq.import,status.eq.posted').order('id')),
    db.from('accounts').select('*'),
    db.from('group_members').select('*'),
    selectAll(() => db.from('transaction_splits').select('*').order('id')),
    db.from('import_batches').select('id, source_sheet').or('source_sha256.eq.' + sourceHash + ',column_mapping->>file.eq.' + sourceHash)
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [transactions, accounts, members, splits, batches] = results.map(result => result.data || []);
  const accountName = id => accounts.find(account => account.id === id)?.name || '';
  const memberName = id => members.find(member => member.id === id)?.display_name || '';
  return transactions.map(tx => ({
    id:tx.id, manual:tx.capture_source !== 'import', toAmount:Number(tx.destination_amount || 0),
    // The row of this same file it came from, even if it was edited in Buddi afterwards.
    fileRow:batches.some(batch => batch.id === tx.import_batch_id) ? (batches.find(batch => batch.id === tx.import_batch_id).source_sheet || '') + '|' + tx.import_source_row_number : '',
    importBatchId:tx.import_batch_id, groupId:tx.group_id, status:tx.status, payerMemberId:tx.payer_member_id, accountId:tx.account_id,
    type:tx.type, date:String(tx.occurred_at || '').slice(0, 10), currency:tx.currency, amount:Number(tx.amount),
    description:tx.description || '', category:tx.category ?? null, direction:tx.adjustment_direction || '',
    accounts:tx.type === 'transfer' ? { source:accountName(tx.source_account_id), destination:accountName(tx.destination_account_id) } : { account:accountName(tx.account_id) },
    counterparty:memberName(tx.type === 'shared_expense' ? tx.payer_member_id : tx.counterparty_member_id),
    splits:splits.filter(split => split.transaction_id === tx.id)
  }));
}

// Marks preview records that are already in the ledger. Exact matches are skipped; records in the same
// place (type, date, currency, accounts) that share their amount or description but differ elsewhere are
// treated as edited in the source file and wait for the owner to choose what to do with them.
function matchHistoryWithLedger(preview, saved) {
  const ledger = saved.filter(entry => !entry.manual), byHand = saved.filter(entry => entry.manual);
  const pool = new Map();
  for (const saved of ledger) {
    const key = historyPlaceKey(saved);
    if (!pool.has(key)) pool.set(key, []);
    pool.get(key).push(saved);
  }
  const used = new Set();
  const candidates = preview.reviewItems.filter(item => item.canApprove !== false && item.status !== 'excluded').map(item => {
    const row = item.record;
    const shape = historyLedgerShape(row);
    return { item, sheet:{ ...shape, date:row.date, currency:row.currency, amount:Number(row.amount), toAmount:row.toAmount, toCurrency:row.toCurrency } };
  });
  const fileRows = new Map(ledger.filter(entry => entry.fileRow).map(entry => [entry.fileRow, entry]));
  const sameRow = entry => fileRows.get(preview.sheetName + '|' + entry.item.sourceRows[0]);
  for (const entry of candidates) { const from = sameRow(entry); if (from) used.add(from.id); }
  for (const entry of candidates) {
    const saved = sameRow(entry) || (pool.get(historyPlaceKey(entry.sheet)) || []).find(option => !used.has(option.id) && !historyDifferences(entry.sheet, option).length);
    if (!saved) continue;
    used.add(saved.id);
    entry.item.match = { state:'existing', transactionId:saved.id, differences:[] };
    entry.item.flags = [];
    entry.item.status = 'existing';
  }
  // An imported row that was later recognised as a shared payment has another type, but it is still that row.
  const paidFrom = entry => entry.accounts.account && (['personal_expense', 'shared_expense', 'settlement_paid'].includes(entry.type) ? 'out' : ['income', 'settlement_received'].includes(entry.type) ? 'in' : '');
  const samePayment = (sheet, saved) => ['personal_expense', 'income'].includes(sheet.type) && ['shared_expense', 'settlement_paid', 'settlement_received'].includes(saved.type) && Boolean(paidFrom(saved)) && paidFrom(sheet) === paidFrom(saved)
    && sheet.currency === saved.currency && historyMatchAmount(sheet.amount) === historyMatchAmount(saved.amount) && historyMatchText(sheet.accounts.account) === historyMatchText(saved.accounts.account);
  for (const entry of candidates) {
    if (entry.item.match) continue;
    const same = ledger.filter(option => !used.has(option.id) && option.date === entry.sheet.date && samePayment(entry.sheet, option)), saved = same.find(option => historyMatchText(option.description) === historyMatchText(entry.sheet.description)) || same[0];
    if (!saved) continue;
    used.add(saved.id);
    if (historyMatchText(saved.description) === historyMatchText(entry.sheet.description)) { entry.item.match = { state:'existing', transactionId:saved.id, differences:[] }; entry.item.flags = []; entry.item.status = 'existing'; }
    else { entry.item.byHand = true; entry.item.status = 'pending'; entry.item.flags = [...entry.item.flags, 'You already have “' + (saved.description || 'one like it') + '” with this day, amount and account']; }
  }
  for (const entry of candidates) {
    if (entry.item.match || entry.item.byHand) continue;
    const options = (pool.get(historyPlaceKey(entry.sheet)) || []).filter(option => !used.has(option.id))
      .map(option => ({ option, differences:historyDifferences(entry.sheet, option) }))
      .filter(({ differences }) => !differences.some(item => item.key === 'amount') || !differences.some(item => item.key === 'description'))
      .sort((a, b) => a.differences.length - b.differences.length);
    if (!options.length) continue;
    const { option:saved, differences } = options[0];
    used.add(saved.id);
    // A shared expense someone split later in Buddi is not overwritten from the sheet: its shares would no longer add up.
    const splitChanged = saved.type === 'shared_expense' && !(saved.payerMemberId && !saved.accountId && saved.splits.every(split => split.is_owner));
    entry.item.match = { state:'changed', transactionId:saved.id, groupId:saved.groupId, type:saved.type, saved, differences, canUpdate:!splitChanged };
    entry.item.status = 'pending';
    entry.item.flags = ['Changed since the last import: ' + differences.map(item => item.label + ' ' + item.from + ' → ' + item.to).join(', ') + (splitChanged ? '. Its split was edited in Buddi, so update it there if needed' : '')];
  }
  // Written by hand before: same day, amount and account. It waits for the owner, because two equal purchases can happen.
  const nameKey = entry => [entry.date, entry.currency, historyMatchAmount(entry.amount), entry.type === 'shared_expense' ? 'personal_expense' : entry.type, historyMatchText(entry.accounts.account), historyMatchText(entry.accounts.source), historyMatchText(entry.accounts.destination)].join('|');
  const handPool = new Map();
  for (const entry of byHand) handPool.set(nameKey(entry), [...(handPool.get(nameKey(entry)) || []), entry]);
  for (const entry of candidates) {
    const twin = entry.item.match || entry.item.byHand ? null : handPool.get(nameKey(entry.sheet))?.shift();
    if (!twin) continue;
    used.add(twin.id);
    entry.item.byHand = true; entry.item.status = 'pending';
    entry.item.flags = [...entry.item.flags, 'You already recorded “' + (twin.description || 'one like it') + '” with this day, amount and account'];
  }
  // A bank can show a shared payment some days after it was recorded.
  const daysAfter = (later, earlier) => Math.round((Date.parse(later) - Date.parse(earlier)) / 864e5);
  for (const entry of candidates) {
    if (entry.item.match || entry.item.byHand) continue;
    const near = byHand.filter(option => !used.has(option.id) && samePayment(entry.sheet, option) && daysAfter(entry.sheet.date, option.date) >= -1 && daysAfter(entry.sheet.date, option.date) <= 5)
      .sort((a, b) => Math.abs(daysAfter(entry.sheet.date, a.date)) - Math.abs(daysAfter(entry.sheet.date, b.date)))[0];
    if (!near) continue;
    used.add(near.id);
    entry.item.byHand = true; entry.item.status = 'pending';
    entry.item.flags = [...entry.item.flags, 'It may be “' + (near.description || 'a shared payment') + '”, which you already have on ' + dateLabel(near.date) + ' with this amount and account'];
  }
  const dates = candidates.map(entry => entry.sheet.date).filter(Boolean).sort();
  preview.ledgerChecked = true;
  preview.existingCount = preview.reviewItems.filter(item => item.match?.state === 'existing').length;
  preview.changedCount = preview.reviewItems.filter(item => item.match?.state === 'changed').length;
  preview.missingFromFileCount = dates.length ? ledger.filter(saved => !used.has(saved.id) && saved.date >= dates[0] && saved.date <= dates.at(-1)).length : 0;
  preview.reviewCount = preview.reviewItems.filter(item => item.status === 'pending' && item.flags.length).length;
  return preview;
}

async function checkHistoryAgainstLedger(preview) {
  try {
    return matchHistoryWithLedger(preview, await loadImportedLedger(historyPreviewContext.sourceHash));
  } catch (error) {
    preview.ledgerChecked = false;
    preview.ledgerError = error.message || 'Could not read your earlier imports.';
    return preview;
  }
}

function selectedHistorySheetInfo(sheetName, headerRow) {
  const context = historyPreviewContext;
  const info = historySheetInfo(context.workbook, context.XLSX, sheetName);
  info.headerRow = Number(headerRow);
  info.index = historyColumnMap(info.grid[info.headerRow] || []);
  return info;
}

function renderHistoryMappingControls(sheetName, headerRow) {
  const info = selectedHistorySheetInfo(sheetName, headerRow);
  const headers = info.grid[info.headerRow] || [];
  const width = Math.max(headers.length, ...info.grid.slice(0, 25).map(row => row.length), 0);
  const autoMap = historyColumnMap(headers);
  const sheetOptions = historyPreviewContext.workbook.SheetNames.map(name => '<option value="' + esc(name) + '"' + (name === info.sheetName ? ' selected' : '') + '>' + esc(name) + '</option>').join('');
  const rowOptions = info.rows.map(row => '<option value="' + row + '"' + (row === info.headerRow ? ' selected' : '') + '>Row ' + (row + 1) + '</option>').join('');
  const columnOptions = '<option value="">Not in my file</option>' + Array.from({ length:width }, (_, column) => '<option value="' + column + '">' + esc(String(headers[column] ?? '').trim() || 'Column ' + (column + 1)) + '</option>').join('');
  const control = field => '<label><span>' + esc(field.label) + (HISTORY_REQUIRED.includes(field.key) ? ' <b aria-hidden="true">*</b>' : '') + '</span><select data-history-field="' + field.key + '"' + (HISTORY_REQUIRED.includes(field.key) ? ' aria-required="true"' : '') + '>' + columnOptions + '</select><small data-history-sample="' + field.key + '"></small></label>';
  const container = document.getElementById('history-mapping');
  container.innerHTML = '<div class="history-mapping-top">' + (historyPreviewContext.workbook.SheetNames.length > 1 ? '<label>Worksheet<select id="history-sheet-select">' + sheetOptions + '</select></label>' : '<input type="hidden" id="history-sheet-select" value="' + esc(info.sheetName) + '" />') + '<label>Row with the column names<select id="history-header-row">' + rowOptions + '</select></label><label class="hidden" id="history-date-field">How dates are written<select id="history-date-order"><option value="">Choose</option><option value="dmy">Day first (31/12)</option><option value="mdy">Month first (12/31)</option></select></label></div>'
    + '<p class="history-mapping-title">Which column of your file is each one? <b>*</b> is always needed.</p><div class="history-mapping-grid">' + historyFields.filter(field => !field.extra).map(control).join('') + '</div>'
    + '<details class="history-mapping-more"' + (historyFields.some(field => field.extra && autoMap[field.key] !== undefined) ? ' open' : '') + '><summary>More columns</summary><div class="history-mapping-grid">' + historyFields.filter(field => field.extra).map(control).join('') + '</div></details>'
    + '<div class="history-mapping-actions"><button type="button" class="secondary-button" id="apply-history-mapping">Update preview</button></div>';
  for (const field of historyFields) {
    const select = container.querySelector('[data-history-field="' + field.key + '"]');
    if (autoMap[field.key] !== undefined) select.value = String(autoMap[field.key]);
  }
  refreshHistorySamples();
}

// Under each choice, the first value of that column, and the question about dates only when they can be read in two ways.
function refreshHistorySamples() {
  const container = document.getElementById('history-mapping');
  const info = selectedHistorySheetInfo(document.getElementById('history-sheet-select').value, document.getElementById('history-header-row').value), below = info.grid.slice(info.headerRow + 1);
  container.querySelectorAll('[data-history-field]').forEach(select => {
    const value = select.value === '' ? '' : below.map(cells => cells[Number(select.value)]).find(cell => String(cell ?? '').trim()) ?? '';
    container.querySelector('[data-history-sample="' + select.dataset.historyField + '"]').textContent = value === '' ? '' : 'e.g. ' + (value instanceof Date ? parseImportDate(value) : String(value).slice(0, 40));
  });
  const period = container.querySelector('[data-history-field="period"]').value;
  const dates = importDateOrder(period === '' ? [] : below.map(cells => cells[Number(period)]));
  document.getElementById('history-date-field').classList.toggle('hidden', !dates.needed);
  if (dates.needed && dates.order) document.getElementById('history-date-order').value = dates.order;
}

async function applyHistoryMapping() {
  const container = document.getElementById('history-mapping');
  const sheetName = document.getElementById('history-sheet-select').value;
  const headerRow = document.getElementById('history-header-row').value;
  const info = selectedHistorySheetInfo(sheetName, headerRow);
  info.index = {};
  container.querySelectorAll('[data-history-field]').forEach(select => {
    if (select.value !== '') info.index[select.dataset.historyField] = Number(select.value);
  });
  info.dateOrder = document.getElementById('history-date-order').value;
  const error = document.getElementById('history-mapping-error');
  if (error) error.remove();
  document.getElementById('history-summary').innerHTML = '';
  document.getElementById('history-warnings').innerHTML = '';
  document.getElementById('history-preview-rows').innerHTML = '';
  try {
    historyPreviewContext.mapping = { sheetName:info.sheetName, headerRow:info.headerRow, index:{ ...info.index }, dateOrder:info.dateOrder };
    const context = historyPreviewContext;
    const preview = await checkHistoryAgainstLedger(analyzeHistoryWorkbook(context.workbook, context.XLSX, info));
    if (historyPreviewContext !== context) return;
    context.mappingDirty = false;
    renderHistoryPreview(preview, context.fileName);
  } catch (exception) {
    const message = document.createElement('p');
    message.id = 'history-mapping-error';
    message.className = 'history-import-error';
    message.textContent = exception.message || 'Review the selected columns and try again.';
    container.append(message);
  }
}

function historyAccountsToCreate(preview) {
  const candidates = new Map();
  for (const item of preview.reviewItems) {
    if (item.status === 'excluded' || item.canApprove === false || (item.match && item.status !== 'approved')) continue;
    const row = item.record;
    const names = row.kind === 'transfer' ? [row.account, row.destination]
      : ['shared_repayment', 'expense_refund'].includes(row.kind) ? [row.destination]
      : ['shared_receivable', 'personal_expense', 'income', 'balance_adjustment'].includes(row.kind) ? [row.account] : [];
    for (const [index, name] of names.entries()) {
      if (!name) continue;
      const currency = index && row.toCurrency || row.currency, key = name.toLowerCase() + ':' + currency;
      if (!isSharedBalanceAccount(name)) candidates.set(key, { name, currency });
    }
  }
  return [...candidates.values()].filter(source => !state.accounts.some(account => account.name.toLowerCase() === source.name.toLowerCase() && account.currency === source.currency));
}

function renderHistoryPreview(preview, fileName) {
  if (historyPreviewContext) historyPreviewContext.preview = preview;
  const approvedCount = preview.reviewItems.filter(item => item.status === 'approved' && item.canApprove !== false).length;
  const updateCount = preview.reviewItems.filter(item => item.status === 'update').length;
  const pendingCount = preview.reviewItems.filter(item => item.status === 'pending').length;
  const changedPending = preview.reviewItems.filter(item => item.status === 'pending' && item.match?.state === 'changed').length;
  const importButton = document.getElementById('import-history');
  const actionLabel = [approvedCount ? approvedCount + ' new' : '', updateCount ? updateCount + ' updated' : ''].filter(Boolean).join(' + ');
  importButton.textContent = historyPreviewContext?.imported ? 'Import complete' : preview.ledgerChecked === false ? 'Cannot check earlier imports' : pendingCount ? 'Decide on ' + pendingCount + ' rows first' : actionLabel ? 'Import ' + actionLabel + ' records' : 'Nothing new to import';
  importButton.disabled = historyPreviewContext?.imported || historyPreviewContext?.mappingDirty || preview.ledgerChecked === false || pendingCount > 0 || approvedCount + updateCount === 0;
  document.getElementById('history-preview-filename').textContent = fileName + ' · worksheet: ' + preview.sheetName;
  document.getElementById('history-summary').innerHTML = [
    [approvedCount, 'New records to import'],
    [preview.existingCount || 0, 'Already in Buddi (skipped)'],
    [preview.changedCount || 0, 'Changed since last import'],
    [preview.reviewCount, 'Rows needing a decision']
  ].map(([value, label]) => '<div class="history-summary-item"><strong>' + esc(value) + '</strong><small>' + esc(label) + '</small></div>').join('');
  const warnings = [];
  if (preview.ledgerChecked === false) warnings.push('Could not check which rows are already in Buddi (' + esc(preview.ledgerError) + '). Importing is paused so nothing is duplicated; close the preview and try again.');
  warnings.push(esc(preview.sourceRowCount) + ' source rows read: ' + esc(preview.records.length) + ' records' + (preview.transferPairCount ? ', including ' + esc(preview.transferPairCount) + ' transfers written in two rows' : '') + '.');
  if (preview.existingCount) warnings.push(preview.existingCount + ' records match transactions saved by an earlier import and will be skipped. Choose "Import as new" on a row only if it really happened twice.');
  if (changedPending) warnings.push(changedPending + ' records look edited in the file since they were imported. For each one choose: update the saved transaction, keep it as it is, or import the row as a new transaction.');
  if (preview.missingFromFileCount) warnings.push(preview.missingFromFileCount + ' transactions imported earlier in this file\'s date range are not in this file. Buddi does not delete them; review them in Transactions if they were removed on purpose.');
  if (preview.duplicateHeaderIgnored) warnings.push('The duplicate Accounts.1 column is ignored.');
  const newAccounts = historyAccountsToCreate(preview);
  if (newAccounts.length) warnings.push('New accounts that the importer will create: ' + newAccounts.map(item => esc(item.name + ' (' + item.currency + ')')).join(', ') + '.');
  const handCount = preview.reviewItems.filter(item => item.byHand && item.status === 'pending').length;
  if (handCount) warnings.push(handCount + (handCount === 1 ? ' row looks' : ' rows look') + ' like something you already recorded in Buddi. Decide below, or <button type="button" class="history-row-action" data-history-hand="excluded">Skip ' + (handCount === 1 ? 'it' : 'all ' + handCount) + '</button><button type="button" class="history-row-action" data-history-hand="approved">Import ' + (handCount === 1 ? 'it' : 'all ' + handCount) + ' anyway</button>');
  if (preview.reviewCount > changedPending + handCount) warnings.push((preview.reviewCount - changedPending - handCount) + ' compatible records need a decision below. Other mappable rows are approved; invalid or unmatched source rows, if any, are listed separately.');
  if (preview.needsReview.length) warnings.push(preview.needsReview.length + ' source rows could not be mapped because of invalid values or transfer legs that could not be paired.');
  const excludedRecords = preview.reviewItems.filter(item => item.status === 'excluded').length;
  if (excludedRecords) warnings.push(excludedRecords + ' records are excluded from this import pass. Their source rows remain visible below and are not written to the ledger.');
  if (preview.needsReview.length) warnings.push('Rows to inspect: ' + preview.needsReview.slice(0, 12).map(row => 'row ' + row.sourceRow + ' (' + row.issue + ')').map(esc).join(', ') + (preview.needsReview.length > 12 ? ', …' : '') + '.');
  if (preview.snapshotCount) warnings.push(preview.snapshotCount + ' records have a historical USD value; the preview preserves the source values and does not recalculate exchange rates.');
  if (preview.paidByOtherCount) warnings.push(preview.paidByOtherCount + ' expenses on a shared-balance account will be saved as paid by ' + esc(importProfile.defaultPayer) + ' for you: each counts fully in your spending and category, moves no account of yours, and adds to what you owe them. Edit one later if it was split.');
  if (preview.possibleDuplicates.length) warnings.push('Possible duplicate income/refund rows: ' + preview.possibleDuplicates.map(item => 'rows ' + item.first + ' and ' + item.second + ' (' + esc(item.description) + ')').join(', ') + '. They differ by only a few cents; confirm before import.');
  if (importProfile.sharedBalanceAccounts.length) warnings.push('Named transfers to/from ' + esc(importProfile.sharedBalanceAccounts.join(', ')) + ' are treated as shared balances owed to you or repayments.');
  if (newAccounts.length) warnings.push('New accounts start at zero. If one had money before the first row, add a row with the type Balance increase, or set its balance later in Accounts.');
  document.getElementById('history-warnings').innerHTML = warnings.map(message => '<p>' + message + '</p>').join('');
  document.getElementById('history-preview-rows').innerHTML = historyRowsShown(preview).map(index => {
    const item = preview.reviewItems[index], row = item.record;
    const typeLabel = row.kind === 'balance_adjustment' ? 'Balance adjustment · ' + row.adjustmentDirection : row.kind === 'shared_balance_adjustment' ? 'Shared balance adjustment · ' + row.adjustmentDirection : row.kind === 'shared_receivable' ? 'Shared balance · owed to you' : row.kind === 'shared_repayment' ? 'Shared repayment received' : row.kind === 'expense_refund' ? 'Purchase refund' : row.kind === 'shared_expense_assumed' ? 'Shared expense · paid by someone else' : row.kind.replace(/_/g, ' ');
    const accountLabel = row.kind === 'transfer' ? row.account + ' → ' + (row.destination || row.toAccount || '?') + (row.toCurrency && row.toCurrency !== row.currency ? ' (' + money(row.toAmount, row.toCurrency) + ')' : '') : row.kind === 'shared_receivable' ? row.account + ' → shared balance (' + row.counterparty + ' owes you)' : row.kind === 'shared_repayment' ? 'shared balance → ' + row.destination + ' (' + row.counterparty + ' paid you)' : row.kind === 'expense_refund' ? 'Shared balance → ' + row.destination + ' (purchase refund)' : row.kind === 'shared_expense_assumed' ? 'Shared-balance account · ' + row.counterparty + ' (review split)' : row.kind === 'shared_balance_adjustment' ? 'Shared balance' : row.account;
    const action = (status, label, extra = '') => '<button type="button" class="history-row-action' + extra + '" data-history-review="' + status + '" data-history-index="' + index + '"' + (item.status === status ? ' aria-pressed="true"' : '') + '>' + label + '</button>';
    let actions;
    if (item.match?.state === 'changed') actions = (item.match.canUpdate ? action('update', 'Update saved') : '') + action('existing', 'Keep saved') + action('approved', 'Import as new');
    else if (item.match?.state === 'existing') actions = action('existing', 'Skip') + action('approved', 'Import as new');
    else {
      const approve = item.canApprove === false ? '<button type="button" class="history-row-action" disabled title="This type is excluded from the current import pass">' + (item.status === 'excluded' ? 'Not imported' : 'Needs correction') + '</button>' : action('approved', 'Approve');
      actions = approve + action('excluded', 'Exclude', ' history-row-exclude');
    }
    const flags = item.match?.state === 'existing' ? [item.status === 'existing' ? 'Already in Buddi from an earlier import' : 'Matches a saved transaction; it will be saved again as a new one'] : item.flags;
    const issueLabel = flags.length ? flags.join(' · ') : 'No detected issues';
    const statusLabel = { approved:item.match ? 'import as new' : 'new', existing:item.match?.state === 'changed' ? 'keep saved' : 'already imported', update:'update saved', pending:'needs decision', excluded:'excluded' }[item.status] || item.status;
    return '<tr class="history-review-' + item.status + '"><td>' + esc(item.sourceRows.join(', ')) + '</td><td>' + esc(row.date || '—') + '</td><td>' + esc(typeLabel) + '</td><td>' + esc(row.description || row.note || '(no description)') + '</td><td>' + esc(Number(row.amount).toFixed(2)) + '</td><td>' + esc(accountLabel || row.account || '—') + (row.currency ? ' · ' + esc(row.currency) : '') + '</td><td>' + esc(issueLabel) + '</td><td><span class="history-review-status">' + esc(statusLabel) + '</span>' + actions + '</td></tr>';
  }).join('') + (preview.reviewItems.length > HISTORY_ROWS_SHOWN ? '<tr><td colspan="8">Showing ' + HISTORY_ROWS_SHOWN + ' of ' + preview.reviewItems.length + ' rows, first the ones that need you. All of them count for the import.</td></tr>' : '') || '<tr><td colspan="8">No source rows could be mapped.</td></tr>';
}
// A long history would freeze a phone: the rows that need attention go first, then the rest up to a limit.
const HISTORY_ROWS_SHOWN = 400;
function historyRowsShown(preview) {
  const all = preview.reviewItems.map((item, index) => index);
  if (all.length <= HISTORY_ROWS_SHOWN) return all;
  const needs = index => { const item = preview.reviewItems[index]; return item.byHand || item.match?.state === 'changed' || item.flags.length > 0; };
  return [...all.filter(needs), ...all.filter(index => !needs(index))].slice(0, HISTORY_ROWS_SHOWN);
}

// Excel often saves CSV files in an older encoding, which would break the accents.
function historyText(buffer) {
  try { return new TextDecoder('utf-8', { fatal:true }).decode(buffer); } catch { return new TextDecoder('windows-1252').decode(buffer); }
}

// First the columns the file needs; then, with a file chosen, its preview.
function openHistoryImport(start = true) {
  document.getElementById('history-closing').classList.add('hidden');
  document.getElementById('history-start').classList.toggle('hidden', !start);
  document.getElementById('history-review').classList.toggle('hidden', start);
  document.getElementById('history-preview-title').textContent = start ? 'Import a history file' : 'History file preview';
  if (start) document.getElementById('history-preview-filename').textContent = 'Excel or CSV. You review everything before it is saved.';
  document.getElementById('history-preview-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

async function previewHistoryFile(file) {
  await commitDelete(); // the comparison reads the saved records
  openHistoryImport(false);
  document.getElementById('history-mapping').innerHTML = '';
  document.getElementById('import-history').disabled = true;
  document.getElementById('history-preview-filename').textContent = file.name;
  document.getElementById('history-summary').innerHTML = '<p>Reading the selected file locally…</p>';
  document.getElementById('history-warnings').innerHTML = '';
  document.getElementById('history-preview-rows').innerHTML = '';
  try {
    if (file.size > 25 * 1024 * 1024) throw new Error('Choose a file smaller than 25 MB.');
    const XLSX = await loadSpreadsheetParser();
    const fileBuffer = await file.arrayBuffer();
    const sourceHash = await sha256Hex(fileBuffer);
    // Text files are read as written: letting the reader guess would turn 05/12 into a date of the wrong country.
    const plain = /\.(csv|tsv|txt)$/i.test(file.name);
    const workbook = plain ? XLSX.read(historyText(fileBuffer), { type:'string', raw:true }) : XLSX.read(fileBuffer, { cellDates:true });
    historyPreviewContext = { workbook, XLSX, fileName:file.name, sourceHash, sourceFormat:/\.(csv|tsv)$/i.test(file.name) ? 'csv' : 'xlsx', mappingDirty:false };
    const located = findHistorySheet(workbook, XLSX);
    historyPreviewContext.mapping = { sheetName:located.sheetName, headerRow:located.headerRow, index:historyColumnMap(located.grid[located.headerRow] || []) };
    renderHistoryMappingControls(located.sheetName, located.headerRow);
    const context = historyPreviewContext;
    const preview = await checkHistoryAgainstLedger(analyzeHistoryWorkbook(workbook, XLSX, { ...located }));
    if (historyPreviewContext === context) renderHistoryPreview(preview, file.name);
  } catch (error) {
    document.getElementById('history-summary').innerHTML = '<div class="history-import-error">' + esc(error.message || 'Could not read this file.') + '</div>';
    document.getElementById('history-warnings').innerHTML = '<p>Nothing was saved. The template in Settings shows the columns Buddi needs.</p>';
  }
}

function historyColumnMappingMetadata(context) {
  const info = context.mapping;
  const headers = info ? info.index : {};
  const headerRow = context.workbook.Sheets[info.sheetName] ? context.workbook.Sheets[info.sheetName] : null;
  const row = headerRow ? context.XLSX.utils.sheet_to_json(headerRow, { header:1, raw:true, defval:'' })[info.headerRow] || [] : [];
  return { header_row_number:info.headerRow + 1, ...(info.dateOrder ? { date_order:info.dateOrder } : {}), ...Object.fromEntries(Object.entries(headers).filter(([, column]) => Number.isInteger(column)).map(([field, column]) => [field, String(row[column] ?? 'Column ' + (column + 1))])) };
}

// An expense recorded on a shared-balance pseudo-account (such as Splitwise) was paid by another person for the owner:
// it is the owner's full expense in its category, no personal account moves, and the owner owes the payer the whole amount.
async function postPaidByOtherForOwner(transactionId) {
  const found = await db.from('transactions').select('id, status, amount, group_id').eq('id', transactionId).single();
  if (found.error) throw found.error;
  if (found.data.status === 'posted') return;
  const splits = await db.from('transaction_splits').select('id').eq('transaction_id', transactionId);
  if (splits.error) throw splits.error;
  if (!splits.data.length) {
    const ownerSplit = await db.from('transaction_splits').insert({ transaction_id:transactionId, group_id:found.data.group_id, is_owner:true, group_member_id:null, share_amount:Number(found.data.amount) });
    if (ownerSplit.error) throw ownerSplit.error;
  }
  const posted = await db.from('transactions').update({ status:'posted', confirmed_at:new Date().toISOString() }).eq('id', transactionId);
  if (posted.error) throw posted.error;
}

async function ensureImportedAccount(name, currency, accounts) {
  const key = name.toLowerCase() + ':' + currency;
  let account = accounts.find(item => item.name.toLowerCase() + ':' + item.currency === key);
  if (account) {
    if (!account.is_active) {
      const activated = await db.from('accounts').update({ is_active:true }).eq('id', account.id).select('*').single();
      if (activated.error) throw activated.error;
      Object.assign(account, activated.data);
    }
    return account;
  }
  const inserted = await db.from('accounts').insert({ name, currency, opening_balance:0 }).select('*').single();
  if (inserted.error) {
    if (inserted.error.code === '23505') {
      const refreshed = await db.from('accounts').select('*');
      if (refreshed.error) throw refreshed.error;
      accounts.splice(0, accounts.length, ...refreshed.data);
      account = accounts.find(item => item.name.toLowerCase() + ':' + item.currency === key);
      if (account) return account;
    }
    throw inserted.error;
  }
  accounts.push(inserted.data);
  return inserted.data;
}

// Applies the values the owner confirmed for a record that changed in the source file since it was
// imported. Only the fields that differ are written; accounts, dates and types never change here.
async function applyHistoryUpdate(item) {
  const { match, record:row } = item;
  const patch = {};
  for (const difference of match.differences) {
    if (difference.key === 'amount') {
      patch.amount = Number(row.amount);
      patch.usd_amount_snapshot = row.usdAmount;
      if (match.type === 'transfer') patch.destination_amount = Number(row.toAmount ?? row.amount);
    }
    if (difference.key === 'received') patch.destination_amount = Number(row.toAmount);
    if (difference.key === 'description') patch.description = historyLedgerShape(row).description;
    if (difference.key === 'category') patch.category = historyLedgerShape(row).category;
    if (difference.key === 'counterparty' && match.groupId) {
      const member = await upsertMember(match.groupId, historyLedgerShape(row).counterparty);
      patch[match.type === 'shared_expense' ? 'payer_member_id' : 'counterparty_member_id'] = member.id;
    }
  }
  if (!Object.keys(patch).length) return;
  if (match.type === 'shared_expense') {
    // Paid by someone else entirely for the owner: the owner share is the whole bill, so it moves with the amount.
    const saved = match.saved;
    const amount = patch.amount ?? saved.amount;
    const updated = await db.rpc('update_shared_expense', {
      p_transaction_id:match.transactionId, p_description:patch.description ?? saved.description, p_occurred_at:saved.date + 'T12:00:00',
      p_amount:amount, p_category:patch.category ?? saved.category, p_account_id:null,
      p_payer_member_id:patch.payer_member_id ?? saved.payerMemberId, p_owner_share:amount, p_participant_splits:[]
    });
    if (updated.error) throw updated.error;
    if (patch.amount !== undefined) {
      const snapshot = await db.from('transactions').update({ usd_amount_snapshot:patch.usd_amount_snapshot }).eq('id', match.transactionId);
      if (snapshot.error) throw snapshot.error;
    }
    return;
  }
  const updated = await db.from('transactions').update(patch).eq('id', match.transactionId);
  if (updated.error) throw updated.error;
}

async function sha256Hex(bytes) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join(''); }

// The last day this file has for each account, by name and currency.
function historyCoverage(preview) {
  const covered = new Map();
  const add = (name, currency, date) => { const key = String(name || '').toLowerCase() + ':' + currency; if (name && date && !(covered.get(key) >= date)) covered.set(key, date); };
  for (const { record:row, status } of preview.reviewItems) {
    if (!['approved', 'existing', 'update'].includes(status)) continue;
    add(row.account, row.currency, row.date);
    if (row.destination) add(row.destination, row.toCurrency || row.currency, row.date);
  }
  return covered;
}
// After an import: up to which day each account is complete, and what the bank says it had that day.
function renderHistoryClosing(ids) {
  const box = document.getElementById('history-closing'), accounts = state.accounts.filter(account => ids.includes(account.id) && account.history_through);
  box.classList.toggle('hidden', !accounts.length);
  box.innerHTML = !accounts.length ? '' : '<h3>Does it match your bank?</h3><p>Check the last day your file covers and the balance your bank shows for that day. If you change a balance, Buddi corrects the starting balance of that account. Shared payments up to that day will not move it again.</p>'
    + accounts.map(account => '<div class="history-closing-row" data-closing-account="' + esc(account.id) + '"><b>' + esc(account.name) + ' · ' + esc(account.currency) + '</b><label>Covered up to<input type="date" data-closing-day value="' + esc(account.history_through) + '" /></label><label>Balance that day<input type="number" step="0.01" inputmode="decimal" data-closing-balance value="' + accountBalance(account, account.history_through).toFixed(2) + '" /></label></div>').join('')
    + '<p class="form-error hidden" id="history-closing-error" role="alert"></p><button type="button" class="primary-button" id="history-closing-save">Save</button>';
  if (accounts.length) box.scrollIntoView({ block:'nearest' });
}
async function saveHistoryClosing() {
  const box = document.getElementById('history-closing'), error = document.getElementById('history-closing-error'), button = document.getElementById('history-closing-save');
  const rows = [...box.querySelectorAll('[data-closing-account]')].map(row => ({ account:state.accounts.find(account => account.id === row.dataset.closingAccount), day:row.querySelector('[data-closing-day]').value, balance:row.querySelector('[data-closing-balance]').value.trim() }));
  error.classList.add('hidden');
  if (rows.some(row => !row.account || !row.day || row.balance === '' || !Number.isFinite(Number(row.balance)))) { error.textContent = 'Write a day and a balance for each account.'; error.classList.remove('hidden'); return; }
  setBusy(button, true);
  try {
    for (const { account, day, balance } of rows) {
      const difference = Math.round((Number(balance) - accountBalance(account, day)) * 100) / 100;
      const saved = await db.from('accounts').update({ history_through:day, opening_balance:Math.round((Number(account.opening_balance || 0) + difference) * 100) / 100 }).eq('id', account.id);
      if (saved.error) throw saved.error;
    }
    await loadWorkspaceData();
    renderAll();
    box.innerHTML = ''; box.classList.add('hidden');
    showToast('Saved. Your accounts match your bank.');
  } catch (problem) { error.textContent = problem.message || 'Could not save. Try again.'; error.classList.remove('hidden'); setBusy(button, false, 'Save'); }
}

async function importHistoryPreview() {
  const context = historyPreviewContext;
  const preview = context?.preview;
  const button = document.getElementById('import-history');
  if (!context || !preview || button.disabled) return;
  if (preview.ledgerChecked === false) return;
  const approved = preview.reviewItems.filter(item => item.status === 'approved' && item.canApprove !== false);
  const updates = preview.reviewItems.filter(item => item.status === 'update' && item.match?.canUpdate);
  const skipped = preview.reviewItems.filter(item => item.status === 'existing');
  const excluded = preview.reviewItems.filter(item => item.status === 'excluded');
  const pending = preview.reviewItems.filter(item => item.status === 'pending');
  if (pending.length || !(approved.length + updates.length)) return;
  const classifiedRows = [...approved, ...updates, ...skipped, ...excluded].reduce((sum, item) => sum + item.sourceRows.length, 0);
  if (classifiedRows !== preview.sourceRowCount) {
    showToast('Import paused: not every source row has an approved or excluded decision.');
    return;
  }

  const originalLabel = button.textContent;
  setBusy(button, true);
  let batch = null;
  try {
    const columnMapping = historyColumnMappingMetadata(context);
    const mappingSignature = JSON.stringify(Object.entries(columnMapping).sort(([a], [b]) => a.localeCompare(b)));
    const counts = {
      source_row_count:preview.sourceRowCount,
      approved_row_count:[...approved, ...updates].reduce((sum, item) => sum + item.sourceRows.length, 0),
      excluded_row_count:[...skipped, ...excluded].reduce((sum, item) => sum + item.sourceRows.length, 0)
    };
    // One batch per try of the same file. A finished one, or one with other columns, is left as it is: its rows were recognised in the preview.
    const fresh = { source_format:context.sourceFormat, source_sheet:preview.sheetName, mapping_version:'v3', ...counts, status:'in_progress' };
    for (let attempt = 0; !batch; attempt++) {
      if (attempt > 50) throw new Error('This file was imported too many times. Save a copy with another change and try again.');
      const hash = attempt ? await sha256Hex(new TextEncoder().encode(context.sourceHash + ':' + attempt)) : context.sourceHash;
      const found = await db.from('import_batches').select('*').eq('source_sha256', hash).maybeSingle();
      if (found.error) throw found.error;
      if (found.data) {
        const { file, ...savedMapping } = found.data.column_mapping || {};
        const savedSignature = JSON.stringify(Object.entries(savedMapping).sort(([a], [b]) => a.localeCompare(b)));
        if (found.data.status === 'completed' || found.data.source_sheet !== preview.sheetName || savedSignature !== mappingSignature) continue;
        const resumed = await db.from('import_batches').update({ ...fresh, finished_at:null, failed_row_count:0 }).eq('id', found.data.id).select('*').single();
        if (resumed.error) throw resumed.error;
        batch = resumed.data;
      } else {
        const inserted = await db.from('import_batches').insert({ ...fresh, source_sha256:hash, column_mapping:attempt ? { ...columnMapping, file:context.sourceHash } : columnMapping }).select('*').single();
        if (inserted.error && inserted.error.code !== '23505') throw inserted.error;
        batch = inserted.data;
      }
    }

    const listedAccounts = await db.from('accounts').select('*');
    if (listedAccounts.error) throw listedAccounts.error;
    const accounts = [...listedAccounts.data];
    const transactionIds = new Map();
    let importedSharedGroup = null;
    const sharedMember = async name => {
      if (!importedSharedGroup) importedSharedGroup = await ensureDirectGroup();
      return upsertMember(importedSharedGroup.id, name);
    };
    // Rows that do not involve other people go in groups: a long history one by one would take many minutes.
    const waiting = [];
    let done = 0;
    const progress = count => { done += count; if (approved.length > 100) button.textContent = 'Importing ' + done.toLocaleString('en-US') + ' of ' + approved.length.toLocaleString('en-US') + '…'; };
    const flush = async () => {
      while (waiting.length) {
        const shape = Object.keys(waiting[0].transaction).join(), group = waiting.filter(entry => Object.keys(entry.transaction).join() === shape).slice(0, 200);
        const saved = await db.from('transactions').insert(group.map(entry => entry.transaction)).select('id, import_source_row_number');
        if (saved.error) throw saved.error;
        for (const entry of group) { transactionIds.set(entry.item, saved.data.find(row => row.import_source_row_number === entry.transaction.import_source_row_number).id); waiting.splice(waiting.indexOf(entry), 1); }
        progress(group.length);
      }
    };
    const already = await selectAll(() => db.from('transactions').select('id, import_source_row_number').eq('import_batch_id', batch.id).order('id'));
    if (already.error) throw already.error;
    const savedRows = new Map((already.data || []).map(row => [row.import_source_row_number, row.id]));
    for (const item of approved) {
      const row = item.record;
      const sourceRow = item.sourceRows[0];
      if (savedRows.has(sourceRow)) {
        if (row.kind === 'shared_expense_assumed') await postPaidByOtherForOwner(savedRows.get(sourceRow));
        transactionIds.set(item, savedRows.get(sourceRow));
        progress(1);
        continue;
      }

      const shape = historyLedgerShape(row);
      let transaction = {
        description:shape.description,
        note:null,
        occurred_at:row.date + 'T12:00:00',
        amount:Number(row.amount),
        currency:row.currency,
        usd_amount_snapshot:row.usdAmount,
        capture_source:'import',
        status:row.kind === 'shared_expense_assumed' ? 'draft' : 'posted',
        import_batch_id:batch.id,
        import_source_row_number:sourceRow
      };
      if (row.kind === 'transfer') {
        const source = await ensureImportedAccount(row.account, row.currency, accounts);
        const destination = await ensureImportedAccount(row.destination, row.toCurrency || row.currency, accounts);
        transaction = { ...transaction, type:'transfer', source_account_id:source.id, destination_account_id:destination.id, destination_amount:Number(row.toAmount ?? row.amount), destination_currency:row.toCurrency || row.currency };
      } else if (row.kind === 'shared_receivable') {
        const account = await ensureImportedAccount(row.account, row.currency, accounts);
        const member = await sharedMember(row.counterparty);
        transaction = { ...transaction, type:'shared_receivable', account_id:account.id, group_id:importedSharedGroup.id, counterparty_member_id:member.id };
      } else if (row.kind === 'shared_repayment') {
        const account = await ensureImportedAccount(row.destination, row.currency, accounts);
        const member = await sharedMember(row.counterparty);
        transaction = { ...transaction, type:'settlement_received', account_id:account.id, group_id:importedSharedGroup.id, counterparty_member_id:member.id };
      } else if (row.kind === 'expense_refund') {
        const account = await ensureImportedAccount(row.destination, row.currency, accounts);
        transaction = { ...transaction, type:'expense_refund', account_id:account.id, category:shape.category };
      } else if (row.kind === 'shared_balance_adjustment') {
        transaction = { ...transaction, type:'shared_balance_adjustment', status:'posted', adjustment_direction:row.adjustmentDirection };
      } else if (row.kind === 'shared_expense_assumed') {
        const member = await sharedMember(shape.counterparty);
        transaction = { ...transaction, type:'shared_expense', group_id:importedSharedGroup.id, payer_member_id:member.id, category:shape.category };
      } else {
        const account = await ensureImportedAccount(row.account, row.currency, accounts);
        transaction = { ...transaction, type:row.kind, account_id:account.id };
        if (shape.category !== undefined) transaction.category = shape.category;
        if (row.kind === 'balance_adjustment') transaction.adjustment_direction = row.adjustmentDirection;
      }
      if (row.kind !== 'shared_expense_assumed') { waiting.push({ item, transaction }); if (waiting.length >= 600) await flush(); continue; }
      const saved = await db.from('transactions').insert(transaction).select('id').single();
      if (saved.error) {
        if (saved.error.code === '23505') {
          const repeated = await db.from('transactions').select('id').eq('import_batch_id', batch.id).eq('import_source_row_number', sourceRow).maybeSingle();
          if (repeated.error) throw repeated.error;
          if (repeated.data) { transactionIds.set(item, repeated.data.id); continue; }
        }
        throw saved.error;
      }
      if (row.kind === 'shared_expense_assumed') await postPaidByOtherForOwner(saved.data.id);
      transactionIds.set(item, saved.data.id);
      progress(1);
    }
    await flush();

    for (const item of updates) await applyHistoryUpdate(item);

    const sourceRefs = [];
    for (const item of approved) item.sourceRows.forEach((sourceRow, index) => sourceRefs.push({
      import_batch_id:batch.id,
      source_sheet:preview.sheetName,
      source_row_number:sourceRow,
      status:'imported',
      outcome_code:index > 0 && item.sourceRows.length > 1 ? 'paired_transfer_leg' : 'imported',
      transaction_id:transactionIds.get(item)
    }));
    for (const item of updates) item.sourceRows.forEach(sourceRow => sourceRefs.push({
      import_batch_id:batch.id, source_sheet:preview.sheetName, source_row_number:sourceRow,
      status:'imported', outcome_code:'updated_existing', transaction_id:item.match.transactionId
    }));
    for (const item of skipped) item.sourceRows.forEach(sourceRow => sourceRefs.push({
      import_batch_id:batch.id, source_sheet:preview.sheetName, source_row_number:sourceRow,
      status:'excluded', outcome_code:item.match?.state === 'changed' ? 'kept_existing' : 'already_imported', transaction_id:item.match?.transactionId || null
    }));
    for (const item of excluded) item.sourceRows.forEach(sourceRow => sourceRefs.push({
      import_batch_id:batch.id,
      source_sheet:preview.sheetName,
      source_row_number:sourceRow,
      status:'excluded',
      outcome_code:item.canApprove === false ? 'unsupported_or_invalid' : 'owner_excluded',
      transaction_id:null
    }));
    for (let from = 0; from < sourceRefs.length; from += 500) {
      const savedRefs = await db.from('import_rows').upsert(sourceRefs.slice(from, from + 500), { onConflict:'import_batch_id,source_sheet,source_row_number' });
      if (savedRefs.error) throw savedRefs.error;
    }
    const finished = await db.from('import_batches').update({
      ...counts,
      imported_row_count:counts.approved_row_count,
      failed_row_count:0,
      status:'completed',
      finished_at:new Date().toISOString()
    }).eq('id', batch.id);
    if (finished.error) throw finished.error;
    context.imported = true;
    const covered = historyCoverage(preview), closed = [];
    for (const account of accounts) {
      const last = covered.get(account.name.toLowerCase() + ':' + account.currency);
      if (!last) continue;
      closed.push(account.id);
      if (account.history_through && account.history_through >= last) continue;
      const saved = await db.from('accounts').update({ history_through:last }).eq('id', account.id);
      if (saved.error) throw saved.error;
    }
    await loadWorkspaceData();
    renderAll();
    renderHistoryClosing(closed);
    showToast([approved.length + ' new records imported', updates.length ? updates.length + ' updated' : '', skipped.length ? skipped.length + ' already in Buddi were skipped' : ''].filter(Boolean).join(', ') + '.');
    renderHistoryPreview(preview, context.fileName);
  } catch (error) {
    if (batch?.id) await db.from('import_batches').update({ status:'failed', failed_row_count:1, finished_at:new Date().toISOString() }).eq('id', batch.id);
    showToast(error.message || 'Could not import this file. Retry is safe; imported source rows will not be duplicated.');
    setBusy(button, false, originalLabel);
  }
}

function closeHistoryPreview() {
  document.getElementById('history-preview-modal').classList.add('hidden');
  document.body.style.overflow = '';
  document.getElementById('history-file').value = '';
  historyPreviewContext = null;
}
function personalSpend(tx) { return tx.status === 'draft' ? 0 : tx.kind === 'shared' ? tx.mine : tx.kind === 'personal_expense' ? tx.amount : tx.kind === 'expense_refund' ? -tx.amount : 0; }

// The main currency always goes first.
const mainFirst = (a, b) => (b === state.mainCurrency) - (a === state.mainCurrency) || a.localeCompare(b);
function formatCurrencyTotals(rows, fallbackCurrency = 'USD') {
  const totals = new Map();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) || 0) + row.amount);
  return totals.size ? [...totals].sort((a, b) => mainFirst(a[0], b[0])).map(([currency, amount]) => money(amount, currency)).join(' · ') : money(0, fallbackCurrency);
}

function setCurrencyTotal(elementId, value) {
  const element = document.getElementById(elementId);
  // Each amount stays on one line, minus sign included.
  element.innerHTML = value.split(' · ').map(part => '<span class="one-amount">' + esc(part) + '</span>').join(' · ');
  element.classList.toggle('multi-currency', value.includes(' · '));
}

function renderSummary() {
  const monthly = state.transactions.filter(tx => monthKey(tx.date) === currentMonth);
  const currency = state.mainCurrency;
  const spendingTotals = new Map();
  for (const tx of monthly) spendingTotals.set(tx.currency, (spendingTotals.get(tx.currency) || 0) + personalSpend(tx));
  const spending = [...spendingTotals].map(([currency, amount]) => ({ currency, amount })).filter(row => row.amount !== 0);
  const repayments = monthly.filter(tx => tx.kind === 'settlement_received' || tx.kind === 'settlement_paid').map(tx => ({ currency:tx.currency, amount:tx.amount }));
  const owedRows = state.friends.filter(friend => friend.balance > 0).map(friend => ({ currency:friend.currency, amount:friend.balance }));
  const dueRows = state.friends.filter(friend => friend.balance < 0).map(friend => ({ currency:friend.currency, amount:Math.abs(friend.balance) }));
  const worth = wholeWorth(), friendsPart = new Map(worth.owed);
  for (const [key, amount] of worth.due) friendsPart.set(key, (friendsPart.get(key) || 0) + amount);
  setCurrencyTotal('total-balance', worthText(worth.total).main.join(' · '));
  const inAccounts = new Map(worth.accounts);
  for (const [key, amount] of worth.below) inAccounts.set(key, (inAccounts.get(key) || 0) + amount);
  document.getElementById('balance-note').textContent = 'Accounts ' + worthText(inAccounts).main.join(' · ') + (friendsPart.size ? ' · Friends ' + worthText(friendsPart).main.join(' · ') : '') + (worth.loans.size ? ' · Loans ' + worthText(worth.loans).main.join(' · ') : '') + (worth.lent.size ? ' · Lent ' + worthText(worth.lent).main.join(' · ') : '');
  const spentText = formatCurrencyTotals(spending, currency);
  setCurrencyTotal('spent-total', spentText);
  document.getElementById('spend-caption').textContent = spentText;
  document.getElementById('spend-period').textContent = new Date().toLocaleDateString('en-US', { month:'long', year:'numeric' });
  setCurrencyTotal('owed-total', formatCurrencyTotals(owedRows, currency));
  const peopleCount = rows => new Set(rows.map(friend => friend.memberId)).size;
  const owingPeople = peopleCount(state.friends.filter(friend => friend.balance > 0));
  // With nothing to collect, the card shows what the owner owes, so a debt never looks like zero.
  const duePeople = peopleCount(state.friends.filter(friend => friend.balance < 0)), onlyDue = !owingPeople && duePeople > 0, dueText = formatCurrencyTotals(dueRows, currency);
  document.getElementById('owed-title').textContent = onlyDue ? 'You owe friends' : 'Friends owe you';
  if (onlyDue) setCurrencyTotal('owed-total', dueText);
  document.getElementById('owed-caption').textContent = onlyDue ? 'To ' + duePeople + (duePeople === 1 ? ' person' : ' people') : owingPeople ? owingPeople + (owingPeople === 1 ? ' person owes you' : ' people owe you') + (duePeople ? ' · you owe ' + dueText : '') : 'No outstanding group balances';
  setCurrencyTotal('shared-owed', formatCurrencyTotals(owedRows, currency));
  setCurrencyTotal('shared-due', formatCurrencyTotals(dueRows, currency));
  document.getElementById('shared-owed-count').textContent = owingPeople + (owingPeople === 1 ? ' person' : ' people');
  const owedPeople = peopleCount(state.friends.filter(friend => friend.balance < 0));
  document.getElementById('shared-due-count').textContent = owedPeople + (owedPeople === 1 ? ' person' : ' people');
  setCurrencyTotal('settled-total', formatCurrencyTotals(repayments, currency));
  document.getElementById('settled-caption').textContent = repayments.length + ' repayments this month';
  document.getElementById('spend-progress-bar').style.width = '0%';
}

function renderLegend() {
  const currencySelect = document.getElementById('spend-currency');
  const availableCurrencies = [...new Set([
    ...state.accounts.map(account => account.currency),
    ...state.transactions.filter(tx => personalSpend(tx) !== 0).map(tx => tx.currency)
  ])].sort();
  if (!availableCurrencies.length) availableCurrencies.push('USD');
  if (!availableCurrencies.includes(state.spendCurrency)) state.spendCurrency = availableCurrencies.includes(state.accounts[0]?.currency) ? state.accounts[0].currency : availableCurrencies[0];
  currencySelect.innerHTML = availableCurrencies.map(currency => '<option value="' + esc(currency) + '">' + esc(currency) + '</option>').join('');
  currencySelect.value = state.spendCurrency;
  const monthly = state.transactions.filter(tx => monthKey(tx.date) === currentMonth && tx.currency === state.spendCurrency);
  const totals = new Map();
  for (const tx of monthly) if (personalSpend(tx) !== 0 && tx.category) totals.set(tx.category, (totals.get(tx.category) || 0) + personalSpend(tx));
  const total = [...totals.values()].reduce((sum, amount) => sum + amount, 0);
  const active = categories.filter(category => (totals.get(category.name) || 0) > 0);
  document.getElementById('chart-total').textContent = money(total, state.spendCurrency);
  if (!active.length) {
    document.getElementById('category-legend').innerHTML = '<div class="empty-state">Your category breakdown will appear here.</div>';
    document.getElementById('spend-donut').style.background = 'conic-gradient(#EEEEE9 0 100%)';
    return;
  }
  let stop = 0;
  const segments = active.map(category => { const start = stop; stop += totals.get(category.name) / total * 100; return category.color + ' ' + start + '% ' + stop + '%'; });
  document.getElementById('spend-donut').style.background = 'conic-gradient(' + segments.join(',') + ')';
  document.getElementById('category-legend').innerHTML = active.map(category =>
    '<div class="legend-row"><span class="legend-dot" style="background:' + category.color + '"></span>' + esc(category.name) + '<strong>' + Math.round(totals.get(category.name) / total * 100) + '%</strong></div>'
  ).join('');
}
function renderFriends() {
  const list = document.getElementById('friend-list');
  list.innerHTML = state.friends.length ? state.friends.map(friend => {
    const balance = Number(friend.balance || 0);
    const hasAccount = state.accounts.some(account => account.currency === friend.currency);
    return '<div class="friend-row"><span class="friend-avatar ' + friend.color + '">' + esc(friend.initial) + '</span><span class="friend-name"><strong>' + esc(friend.name) + '</strong><small>' + esc(friend.note) + '</small></span><span class="friend-balance"><strong class="' + (balance > 0 ? 'positive' : '') + '">' + (balance > 0 ? 'Owes you ' : 'You owe ') + money(Math.abs(balance), friend.currency) + '</strong><button class="settle-button" type="button" data-settle-member="' + esc(friend.memberId) + '" data-settle-currency="' + esc(friend.currency) + '" ' + (hasAccount ? '' : 'disabled title="Add a ' + esc(friend.currency) + ' account to record this repayment"') + '>Record payment</button></span></div>';
  }).join('') : '<div class="empty-state">People and balances appear here when you add a shared expense to a group.</div>';
  // Net balance of each group and currency, comparable with a single shared-balance account such as Splitwise.
  const nets = new Map();
  for (const friend of state.friends) {
    const key = friend.groupId + ':' + friend.currency;
    const net = nets.get(key) || { groupId:friend.groupId, name:groupFor(friend.groupId)?.name || 'Shared expenses', currency:friend.currency, balance:0, people:0 };
    net.balance += Number(friend.balance || 0);
    net.people += 1;
    nets.set(key, net);
  }
  const netRows = [...nets.values()].filter(net => net.people > 1).map(net =>
    '<div class="friend-group-net" data-open-group="' + esc(net.groupId) + '" role="button" tabindex="0"><span>' + esc(net.name) + ' · ' + esc(net.currency) + ' · net</span><strong class="' + (net.balance > 0 ? 'positive' : '') + '">' + (Math.abs(net.balance) < 0.005 ? 'Settled' : (net.balance > 0 ? 'Owed to you ' : 'You owe ') + money(Math.abs(net.balance), net.currency)) + '</strong></div>'
  ).join('');
  if (netRows) list.insertAdjacentHTML('afterbegin', netRows);
  document.getElementById('shared-count').textContent = new Set(state.friends.filter(friend => friend.balance > 0).map(friend => friend.memberId)).size;
}
// Budgets are stored as monthly amounts. The year is always the sum of its twelve months.
// month_amounts holds calendar months with a different amount, such as a payment due every January.
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const roundCents = value => Math.round(value * 100) / 100;
const specialMonths = budget => Object.entries(budget.month_amounts || {}).map(([month, amount]) => [Number(month), Number(amount)]).sort((a, b) => a[0] - b[0]);
const budgetForMonth = (budget, month) => { const special = budget.month_amounts?.[month]; return Number(special ?? budget.monthly_limit); };
const yearlyBudget = budget => roundCents(MONTH_NAMES.reduce((sum, name, index) => sum + budgetForMonth(budget, index + 1), 0));
// A budget with no usual amount only covers specific payments, so it never counts as everyday money.
const isEverydayBudget = budget => Number(budget.monthly_limit) > 0;
const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Interest gain', 'Reimbursement', 'Other income'];
const BUILT_IN_INCOME = [...INCOME_CATEGORIES];
// The app falls back on these two when nothing else fits, so they stay.
const PROTECTED_CATEGORIES = new Set(['Other expense', 'Other income']);

// The category lists are the person's own. They start as the built-in ones and are saved in user_categories.
// Both lists are changed in place because the rest of the app reads them directly.
function applyUserCategories(rows) {
  const of = kind => rows.filter(row => row.kind === kind).sort((a, b) => a.position - b.position || String(a.created_at).localeCompare(String(b.created_at)));
  categories.splice(0, categories.length, ...of('expense').map(row => ({ name:row.name, color:row.color || BUILT_IN_EXPENSE.find(item => item.name === row.name)?.color })));
  INCOME_CATEGORIES.splice(0, INCOME_CATEGORIES.length, ...of('income').map(row => row.name));
  state.userCategories = rows;
  refreshExpenseCategoryOptions();
}

// A saved record keeps its category in the form even when that name is no longer on the list.
function setExpenseCategory(name) {
  const select = document.getElementById('category');
  if (name && ![...select.options].some(option => option.value === name)) select.add(new Option(name, name));
  select.value = name || select.value;
}

function refreshExpenseCategoryOptions() {
  const select = document.getElementById('category');
  if (!select) return;
  const current = select.value;
  select.innerHTML = categories.map(item => '<option>' + esc(item.name) + '</option>').join('');
  if (current && [...select.options].some(option => option.value === current)) select.value = current;
}

// Categories already used in records or budgets join the list, so everything can be renamed or removed from one place.
async function adoptUsedCategories() {
  if (!state.categoriesEditable) return;
  const missing = [];
  for (const kind of ['expense', 'income']) {
    const have = new Set(state.userCategories.filter(row => row.kind === kind).map(row => row.name.trim().toLowerCase()));
    const base = state.userCategories.filter(row => row.kind === kind).length;
    for (const name of categoryNames(kind)) {
      const key = name.trim().toLowerCase();
      if (!key || have.has(key)) continue;
      have.add(key);
      missing.push({ kind, name:name.trim(), position:base + missing.filter(row => row.kind === kind).length });
    }
  }
  if (!missing.length) return;
  const saved = await db.from('user_categories').insert(missing).select();
  if (saved.error) { console.warn('Buddi could not add your used categories to the list:', saved.error.message); return; }
  applyUserCategories(state.userCategories.concat(saved.data));
}

async function loadUserCategories() {
  const result = await db.from('user_categories').select('*').order('position').order('created_at');
  if (result.error) { console.warn('Buddi categories are not editable yet:', result.error.message); state.categoriesEditable = false; return { data:[], error:null }; }
  state.categoriesEditable = true;
  let rows = result.data;
  if (!rows.length) {
    const seed = [...BUILT_IN_EXPENSE.map(item => ({ kind:'expense', name:item.name, color:item.color })), ...BUILT_IN_INCOME.map(name => ({ kind:'income', name, color:null }))].map((row, index) => ({ ...row, position:index }));
    let saved = await db.from('user_categories').insert(seed).select();
    // Another load may have saved them a moment ago; then just read what is there.
    if (saved.error) saved = await db.from('user_categories').select('*').order('position').order('created_at');
    if (saved.error || !saved.data.length) { console.warn('Buddi could not save the starting categories:', saved.error?.message); state.categoriesEditable = false; return { data:[], error:null }; }
    rows = saved.data;
  }
  applyUserCategories(rows);
  return result;
}
const budgetKind = budget => budget.kind === 'income' ? 'income' : 'expense';
// A year uses its own budget, or the latest one made before it. Making the one for next year leaves this year as it is.
const thisYear = () => new Date().getFullYear();
const viewedYear = () => Number(budgetRange().start.slice(0, 4));
const budgetStart = budget => Number(budget.from_year || 0);
const planStart = year => state.budgets.map(budgetStart).filter(start => start <= year).reduce((latest, start) => Math.max(latest, start), 0);
const budgetsOf = year => { const start = planStart(year); return state.budgets.filter(budget => budgetStart(budget) === start); };
const spendingBudgets = (year = thisYear()) => budgetsOf(year).filter(budget => budgetKind(budget) === 'expense');
const incomeBudgets = (year = thisYear()) => budgetsOf(year).filter(budget => budgetKind(budget) === 'income');
const budgetAmount = (budget, unit, range) => unit === 'year' ? yearlyBudget(budget) : budgetForMonth(budget, Number(range.start.slice(5, 7)));
// Only real income counts: loans, repayments, transfers and balance adjustments have other kinds.
function personalIncome(tx) { return tx.kind === 'income' && tx.status !== 'draft' ? tx.amount : 0; }
// With one total in the main currency, budgets and what was spent are added up at the rate in Settings. Only for showing: what is saved stays in its currency.
// features.js gives the rate. Without one, each currency is kept apart.
let viewRate = () => null;
function intoCurrency(target) {
  const rate = viewRate();
  return (amount, from) => from === target ? amount : rate ? (target === 'USD' ? amount / rate : amount * rate) : null;
}
// One plan per category. Groceries in dollars and Groceries in soles are one plan with two sources.
function budgetPlans(kind, currency, year = thisYear()) {
  const convert = intoCurrency(currency), plans = new Map();
  for (const budget of kind === 'income' ? incomeBudgets(year) : spendingBudgets(year)) {
    if (convert(1, budget.currency) !== null) plans.set(budget.category, (plans.get(budget.category) || []).concat(budget));
  }
  return [...plans].map(([category, sources]) => {
    if (sources.length === 1 && sources[0].currency === currency) return { ...sources[0], sources };
    const sum = pick => sources.reduce((total, budget) => total + convert(pick(budget), budget.currency), 0);
    const months = [...new Set(sources.flatMap(budget => Object.keys(budget.month_amounts || {})))];
    return { kind, category, currency, sources, monthly_limit:sum(budget => Number(budget.monthly_limit)), month_amounts:Object.fromEntries(months.map(month => [month, sum(budget => budgetForMonth(budget, month))])) };
  });
}
const budgetActual = (tx, kind) => kind === 'income' ? personalIncome(tx) : personalSpend(tx);
const isoDay = date => date.toLocaleDateString('en-CA');

function budgetRange() {
  const { unit } = state.budgetPeriod;
  const anchor = new Date((state.budgetPeriod.anchor || isoDay(new Date())) + 'T12:00:00');
  const year = anchor.getFullYear(), month = anchor.getMonth();
  if (unit === 'year') return { start:year + '-01-01', end:year + '-12-31', label:String(year) };
  return { start:isoDay(new Date(year, month, 1, 12)), end:isoDay(new Date(year, month + 1, 0, 12)), label:anchor.toLocaleDateString('en-US', { month:'long', year:'numeric' }) };
}

function moveBudgetPeriod(step) {
  const { unit } = state.budgetPeriod;
  const anchor = new Date((state.budgetPeriod.anchor || isoDay(new Date())) + 'T12:00:00');
  anchor.setDate(1);
  anchor.setMonth(anchor.getMonth() + step * (unit === 'year' ? 12 : 1));
  state.budgetPeriod.anchor = isoDay(anchor);
  renderBudgets();
}

function budgetCategoryTotals(kind, currency, range) {
  const totals = new Map(), convert = intoCurrency(currency);
  for (const tx of state.transactions) {
    if (tx.date < range.start || tx.date > range.end) continue;
    const amount = convert(budgetActual(tx, kind), tx.currency);
    if (amount) totals.set(tx.category || 'Uncategorized', (totals.get(tx.category || 'Uncategorized') || 0) + amount);
  }
  return totals;
}

const specialMonthsText = budget => specialMonths(budget).map(([month, amount]) => MONTH_NAMES[month - 1].slice(0, 3) + ' ' + money(amount, budget.currency)).join(', ');

function budgetRow(budget, actual, total, unit, range) {
  const income = budgetKind(budget) === 'income';
  const plan = budgetAmount(budget, unit, range);
  const percent = plan > 0 ? Math.round(actual / plan * 100) : null;
  const width = percent === null ? (actual > 0 && !income ? 100 : 0) : Math.min(100, Math.max(0, percent));
  const left = roundCents(plan - actual);
  const over = !income && left < 0;
  const special = specialMonthsText(budget);
  const saved = budget.sources, several = saved.length > 1, converted = !several && saved[0].currency !== budget.currency;
  const original = source => isEverydayBudget(source) ? money(source.monthly_limit, source.currency) + ' per month' : specialMonthsText(source);
  const base = several ? '' : [converted ? 'Saved as ' + original(saved[0]) : unit === 'month' || !isEverydayBudget(budget) ? '' : money(budget.monthly_limit, budget.currency) + ' per month', special].filter(Boolean).join(' · ');
  const status = plan === 0 && !actual ? 'Nothing planned this ' + unit : income ? (left > 0 ? money(left, budget.currency) + ' to go' : left < 0 ? money(-left, budget.currency) + ' above plan' : 'Plan reached') : money(Math.abs(left), budget.currency) + (over ? ' over' : ' left');
  const share = total > 0 && actual > 0 ? Math.round(actual / total * 100) + '% of ' + (income ? 'income' : 'spending') : '';
  // A category with a budget in each currency has two amounts to edit.
  return (several ? '<div class="budget-row ' : '<button type="button" class="budget-row ') + (income ? 'income-budget' : over ? 'over-budget' : '') + (several ? '">' : '" data-edit-budget="' + esc(saved[0].id) + '">') +
    '<span class="budget-row-top"><strong class="with-icon">' + icon(categoryIcon(budget.category)) + esc(budget.category) + '</strong><span><b>' + money(actual, budget.currency) + '</b> of ' + money(plan, budget.currency) + '</span></span>' +
    '<span class="budget-row-bar"><span class="budget-bar"><span style="width:' + width + '%"></span></span><em>' + (percent === null ? '–' : percent + '%') + '</em></span>' +
    '<span class="budget-row-note"><span>' + status + '</span><span>' + share + '</span></span>' +
    (base ? '<span class="budget-base">' + base + '</span>' : '') +
    (several ? '<span class="budget-sources">' + saved.map(source => '<button type="button" class="text-link" data-edit-budget="' + esc(source.id) + '" aria-label="Edit ' + esc(source.category + ', ' + original(source)) + '">' + original(source) + '</button>').join('') + '</span></div>' : '</button>');
}

function budgetSection(kind, currency, range, unit) {
  const income = kind === 'income';
  const totals = budgetCategoryTotals(kind, currency, range);
  const total = [...totals.values()].reduce((sum, amount) => sum + amount, 0);
  const budgets = budgetPlans(kind, currency, viewedYear())
    .sort((a, b) => Number(b.monthly_limit) - Number(a.monthly_limit) || a.category.localeCompare(b.category));
  const planned = new Set(budgets.map(budget => budget.category));
  const rest = [...totals].filter(([name, amount]) => !planned.has(name) && Math.abs(amount) >= 0.005).sort((a, b) => b[1] - a[1]);
  const plan = budgets.reduce((sum, budget) => sum + budgetAmount(budget, unit, range), 0);
  const cards = budgets.length ? '<div class="budget-list">' + budgets.map(budget => budgetRow(budget, totals.get(budget.category) || 0, total, unit, range)).join('') + '</div>'
    : '<div class="empty-state">' + (income ? 'No income plan yet.' : 'No budgets yet.') + '</div>';
  const others = rest.length ? '<div class="budget-rest"><h3>Without a budget</h3>' + rest.map(([name, amount]) =>
    '<div class="budget-rest-row"><span class="with-icon">' + icon(categoryIcon(name)) + esc(name) + '</span><small>' + (total > 0 && amount > 0 ? Math.round(amount / total * 100) + '%' : '') + '</small><b>' + money(amount, currency) + '</b>' +
    (name === 'Uncategorized' ? '<i></i>' : '<button type="button" data-plan-kind="' + kind + '" data-plan-category="' + esc(name) + '" aria-label="Set a monthly budget for ' + esc(name) + '">Set budget</button>') + '</div>').join('') + '</div>' : '';
  return { total, plan, html:'<section class="budget-section"><div class="budget-section-head"><h2>' + (income ? 'Income <small>by source</small>' : 'Spending <small>by category</small>') + '</h2><button type="button" class="budget-add" data-add-budget="' + kind + '" aria-label="' + (income ? 'Add income source' : 'Add spending category') + '"><span>' + (income ? 'Add source' : 'Add category') + '</span>' + icon('plus') + '</button></div>' + cards + others + '</section>' };
}

/* ---------- Next year's budget ---------- */
// It starts as a copy of the one before it. Until it is made, this year's amounts continue.
function renderBudgetYear() {
  const box = document.getElementById('budget-year'), year = viewedYear(), own = year > thisYear() && planStart(year) === year, before = year - 1;
  box.classList.toggle('hidden', year <= thisYear() || !state.budgets.length);
  if (box.classList.contains('hidden')) { box.innerHTML = ''; return; }
  box.innerHTML = own
    ? '<div><b>This is your ' + year + ' budget</b><small>What you change here does not touch ' + before + '.</small></div><div class="budget-year-actions"><button type="button" class="text-link" data-budget-year="drop">Delete it</button><button type="button" class="secondary-button" data-budget-year="edit">Edit amounts</button></div>'
    : '<div><b>You have no ' + year + ' budget yet</b><small>These are your ' + before + ' amounts, which continue until you make one. Changing them here changes ' + before + ' too.</small></div><div class="budget-year-actions"><button type="button" class="primary-button" data-budget-year="copy">Copy ' + before + ' to start</button></div>';
}
function showBudgetYear(year) {
  state.budgetPeriod = { unit:'year', anchor:year + '-01-01' };
  setView('budgets');
  renderBudgets();
}
async function copyBudgetYear(year) {
  if (planStart(year) === year) return;
  const rows = budgetsOf(year).map(({ kind, category, currency, monthly_limit, month_amounts }) => ({ kind, category, currency, monthly_limit, month_amounts, from_year:year }));
  const result = await db.from('budgets').insert(rows).select();
  if (result.error) { showToast('Could not make the ' + year + ' budget: ' + result.error.message); return; }
  state.budgets = state.budgets.concat(result.data);
  renderBudgets(); renderSummary();
  showToast('Your ' + year + ' budget is ready. Change the amounts you need.');
}
async function dropBudgetYear(year) {
  if (!window.confirm('Delete your ' + year + ' budget? Your ' + (year - 1) + ' amounts will continue instead.')) return;
  const result = await db.from('budgets').delete().eq('from_year', year);
  if (result.error) { showToast('Could not delete it: ' + result.error.message); return; }
  state.budgets = state.budgets.filter(budget => budgetStart(budget) !== year);
  renderBudgets(); renderSummary();
  showToast('Your ' + year + ' budget was deleted.');
}

function renderBudgets() {
  const { unit } = state.budgetPeriod;
  const range = budgetRange();
  const currencies = [...new Set([...state.accounts.map(account => account.currency), ...state.budgets.map(budget => budget.currency)])].sort();
  if (!currencies.length) currencies.push('USD');
  if (!currencies.includes(state.budgetCurrency)) state.budgetCurrency = [state.mainCurrency, state.budgets[0]?.currency].find(currency => currencies.includes(currency)) || currencies[0];
  const currency = state.budgetCurrency;
  const select = document.getElementById('budget-view-currency');
  select.innerHTML = currencies.map(item => '<option value="' + esc(item) + '">' + esc(item) + '</option>').join('');
  select.value = currency;
  document.getElementById('budget-period-label').textContent = range.label;
  document.querySelectorAll('[data-budget-unit]').forEach(button => { const active = button.dataset.budgetUnit === unit; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
  document.getElementById('budget-period-note').textContent = '';
  const income = budgetSection('income', currency, range, unit);
  const spending = budgetSection('expense', currency, range, unit);
  const signed = value => (value < -0.004 ? '−' : '') + money(Math.abs(value), currency);
  // Income − spending = what is left. Each one says in a few words how it goes against its plan.
  const stat = (sign, label, actual, note, tone = '') => '<article class="shared-stat' + tone + '"><i aria-hidden="true">' + sign + '</i><span>' + label + '</span><strong>' + signed(actual) + '</strong><small>' + note + '</small></article>';
  const saved = income.total - spending.total, gap = roundCents(spending.plan - spending.total);
  const earned = income.plan > 0 ? 'of ' + money(income.plan, currency) + ' expected' : 'What came in';
  const spent = spending.plan > 0 ? 'of ' + money(spending.plan, currency) + ' budgeted' + (gap < 0 ? ' · <b>' + money(-gap, currency) + ' over</b>' : '') : 'What went out';
  document.getElementById('budget-summary').innerHTML = stat('', 'Income', income.total, earned) + stat('−', 'Spending', spending.total, spent) + stat('=', saved < -0.004 ? 'Short' : 'Left over', saved, saved < -0.004 ? 'You spent more than came in' : income.total > 0 ? Math.round(saved / income.total * 100) + '% of your income' : 'Income minus spending', Math.abs(saved) > 0.004 ? saved < 0 ? ' stat-neg' : ' stat-pos' : '');
  renderBudgetYear();
  document.getElementById('budget-grid').innerHTML = '<div class="budget-columns">' + income.html + spending.html + '</div>';
}
function renderAll() { renderAccounts(); renderTransactions(); renderLegend(); renderFriends(); renderBudgets(); renderGroupOptions(); renderGroups(); renderGroupDetail(); renderSummary(); }

const NEW_BUDGET_CATEGORY = '__new__';
// Categories offered for a kind: the built-in ones, those already used in the ledger, and those with a budget.
function categoryNames(kind) {
  const names = new Set(kind === 'income' ? INCOME_CATEGORIES : categories.map(category => category.name));
  const used = new Set(state.budgets.filter(budget => budgetKind(budget) === kind).map(budget => budget.category));
  for (const tx of state.transactions) if (tx.category && budgetActual(tx, kind)) used.add(tx.category);
  [...used].sort((a, b) => a.localeCompare(b)).forEach(name => names.add(name));
  return [...names];
}

function refreshIncomeCategoryOptions(selected = '') {
  const select = document.getElementById('income-category');
  const names = categoryNames('income');
  if (selected && !names.includes(selected)) names.push(selected);
  select.innerHTML = '<option value="">Choose a source</option>' + names.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('');
  select.value = selected;
}

function refreshBudgetCategoryOptions(selected = '') {
  const kind = document.getElementById('budget-kind').value;
  const currency = document.getElementById('budget-currency').value;
  const taken = new Set(budgetsOf(viewedYear()).filter(budget => budgetKind(budget) === kind && budget.currency === currency && budget.id !== state.editingBudgetId).map(budget => budget.category));
  const available = categoryNames(kind).filter(name => !taken.has(name));
  const select = document.getElementById('budget-category');
  select.innerHTML = available.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('') + (kind === 'income' ? '<option value="' + NEW_BUDGET_CATEGORY + '">＋ New source…</option>' : '');
  if (available.includes(selected) || (selected === NEW_BUDGET_CATEGORY && kind === 'income')) select.value = selected;
  syncBudgetForm();
}

function syncBudgetForm() {
  const income = document.getElementById('budget-kind').value === 'income';
  const custom = document.getElementById('budget-category').value === NEW_BUDGET_CATEGORY;
  const field = document.getElementById('budget-new-category');
  field.closest('label').classList.toggle('hidden', !custom);
  field.required = custom;
  document.getElementById('budget-category-label').textContent = income ? 'Income source' : 'Category';
  document.getElementById('budget-limit-label').textContent = income ? 'Expected per month' : 'Monthly limit';
  document.getElementById('budget-modal-help').textContent = income ? 'Set what you expect from this source each month and compare it with what comes in.' : 'Budgets track your expenses and your share of shared ones.';
  const currency = document.getElementById('budget-currency').value;
  const draft = { monthly_limit:Number(document.getElementById('budget-limit').value) || 0, month_amounts:readBudgetMonths().amounts };
  document.getElementById('budget-limit').min = specialMonths(draft).length ? '0' : '0.01';
  const yearly = yearlyBudget(draft);
  document.getElementById('budget-derived').textContent = yearly > 0 && currency ? 'Equals ' + money(yearly, currency) + ' per year' + (draft.monthly_limit > 0 ? '.' : '. Not counted in your daily amount.') : 'The yearly amount adds up the twelve months.';
}

function addBudgetMonthRow(month = null, amount = '') {
  const list = document.getElementById('budget-months');
  const used = new Set([...list.querySelectorAll('select')].map(select => Number(select.value)));
  const chosen = month || MONTH_NAMES.findIndex((name, index) => !used.has(index + 1)) + 1;
  if (!chosen) return;
  list.insertAdjacentHTML('beforeend', '<div class="budget-month-row"><select aria-label="Month">' + MONTH_NAMES.map((name, index) => '<option value="' + (index + 1) + '"' + (index + 1 === chosen ? ' selected' : '') + '>' + name + '</option>').join('') + '</select><input type="number" min="0" step="0.01" placeholder="0.00" required aria-label="Amount that month" value="' + esc(amount) + '" /><button type="button" data-remove-month aria-label="Remove this month">×</button></div>');
  syncBudgetForm();
}

function readBudgetMonths() {
  const amounts = {};
  let error = '';
  for (const row of document.querySelectorAll('#budget-months .budget-month-row')) {
    const month = row.querySelector('select').value, text = row.querySelector('input').value, amount = roundCents(Number(text));
    if (month in amounts) error = MONTH_NAMES[month - 1] + ' appears twice. Keep one amount for each month.';
    if (text === '' || !Number.isFinite(amount) || amount < 0) { error = error || 'Enter an amount for ' + MONTH_NAMES[month - 1] + '.'; continue; }
    amounts[month] = amount;
  }
  return { amounts, error };
}

function openBudgetModal(budget = null, preset = {}) {
  state.editingBudgetId = budget?.id || null;
  const form = document.getElementById('budget-form');
  form.reset();
  document.getElementById('budget-form-error').classList.add('hidden');
  document.getElementById('budget-modal-title').textContent = budget ? 'Edit budget' : 'Create a budget';
  document.getElementById('save-budget').innerHTML = budget ? 'Save changes <span>→</span>' : 'Save budget <span>→</span>';
  document.getElementById('budget-months').innerHTML = '';
  const kindSelect = document.getElementById('budget-kind');
  kindSelect.value = budget ? budgetKind(budget) : preset.kind || 'expense';
  kindSelect.disabled = Boolean(budget);
  document.getElementById('delete-budget').classList.toggle('hidden', !budget);
  const currencies = [...new Set([...state.accounts.map(account => account.currency), ...state.budgets.map(item => item.currency)])];
  document.getElementById('budget-currency').innerHTML = currencies.map(currency => '<option value="' + esc(currency) + '">' + esc(currency) + '</option>').join('');
  const preferredCurrency = budget?.currency || [state.budgetCurrency, state.mainCurrency].find(currency => currencies.includes(currency)) || currencies[0] || 'USD';
  if (currencies.includes(preferredCurrency)) document.getElementById('budget-currency').value = preferredCurrency;
  if (budget) document.getElementById('budget-limit').value = Number(budget.monthly_limit).toFixed(2);
  if (budget) specialMonths(budget).forEach(([month, amount]) => addBudgetMonthRow(month, amount.toFixed(2)));
  refreshBudgetCategoryOptions(budget?.category || preset.category || '');
  document.getElementById('budget-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById(preset.category ? 'budget-limit' : 'budget-category').focus(), 80);
}

function closeBudgetModal() {
  document.getElementById('budget-modal').classList.add('hidden');
  document.body.style.overflow = '';
  document.getElementById('budget-form').reset();
  document.getElementById('budget-form-error').classList.add('hidden');
  state.editingBudgetId = null;
}

async function saveBudget(event) {
  event.preventDefault();
  const errorBox = document.getElementById('budget-form-error');
  const kind = document.getElementById('budget-kind').value;
  const chosen = document.getElementById('budget-category').value;
  const typed = document.getElementById('budget-new-category').value.trim();
  const category = chosen === NEW_BUDGET_CATEGORY ? categoryNames(kind).find(name => name.toLowerCase() === typed.toLowerCase()) || typed : chosen;
  const currency = document.getElementById('budget-currency').value;
  const limit = Math.round(Number(document.getElementById('budget-limit').value) * 100) / 100;
  const months = readBudgetMonths();
  errorBox.classList.add('hidden');
  if (months.error) { errorBox.textContent = months.error; errorBox.classList.remove('hidden'); return; }
  if (!category || !currency || !Number.isFinite(limit) || limit < 0 || (limit === 0 && !Object.keys(months.amounts).length)) {
    errorBox.textContent = 'Choose a category and currency, then enter a monthly amount above zero.';
    errorBox.classList.remove('hidden');
    return;
  }
  if (budgetsOf(viewedYear()).some(budget => budget.id !== state.editingBudgetId && budgetKind(budget) === kind && budget.category === category && budget.currency === currency)) {
    errorBox.textContent = 'A budget already exists for this category and currency. Edit that budget instead.';
    errorBox.classList.remove('hidden');
    return;
  }
  const button = document.getElementById('save-budget');
  const label = state.editingBudgetId ? 'Save changes →' : 'Save budget →';
  setBusy(button, true);
  try {
    const result = state.editingBudgetId
      ? await db.from('budgets').update({ kind, category, currency, monthly_limit:limit, month_amounts:months.amounts }).eq('id', state.editingBudgetId).select().single()
      : await db.from('budgets').insert({ kind, category, currency, monthly_limit:limit, month_amounts:months.amounts, from_year:planStart(viewedYear()) }).select().single();
    if (result.error) throw result.error;
    const index = state.budgets.findIndex(budget => budget.id === result.data.id);
    if (index < 0) state.budgets.push(result.data); else state.budgets[index] = result.data;
    state.budgetCurrency = currency;
    closeBudgetModal();
    renderBudgets();
    renderSummary();
    showToast('Monthly budget saved.');
  } catch (error) {
    errorBox.textContent = error.message || 'Could not save this budget.';
    errorBox.classList.remove('hidden');
  } finally { setBusy(button, false, label); }
}

// Budget settings: every category in one list, edited as a monthly or a yearly amount.
const budgetSettings = { unit:'month', month:0, currency:null, drafts:new Map(), baseline:new Map() }; // month 0 = every month

// The amount typed for a year is turned into the monthly base. Months with their own amount keep it;
// a budget made only of such months is scaled instead.
function budgetFromYear(draft, yearly) {
  const special = specialMonths(draft);
  const fixed = special.reduce((sum, item) => sum + item[1], 0);
  if (special.length && (draft.monthly_limit === 0 || special.length === 12)) {
    const ratio = fixed > 0 ? yearly / fixed : 0;
    return { ...draft, month_amounts:Object.fromEntries(special.map(([month, amount]) => [month, roundCents(fixed > 0 ? amount * ratio : yearly / special.length)])) };
  }
  if (yearly < fixed) return null;
  return { ...draft, monthly_limit:roundCents((yearly - fixed) / (12 - special.length)) };
}

function openBudgetSettings() {
  budgetSettings.unit = state.budgetPeriod.unit === 'year' ? 'year' : 'month';
  budgetSettings.month = 0;
  budgetSettings.currency = state.budgetCurrency;
  budgetSettings.drafts = new Map();
  document.getElementById('budget-settings-currency').innerHTML = document.getElementById('budget-view-currency').innerHTML;
  document.getElementById('budget-settings-currency').value = budgetSettings.currency;
  renderBudgetSettings();
  document.getElementById('budget-settings-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeBudgetSettings() {
  const modal = document.getElementById('budget-settings-modal');
  if (modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  document.body.style.overflow = '';
}

const savedBudget = (kind, category, currency) => budgetsOf(viewedYear()).find(budget => budgetKind(budget) === kind && budget.category === category && budget.currency === currency);
function budgetDraft(kind, category, currency) {
  const saved = savedBudget(kind, category, currency);
  return budgetSettings.drafts.get(JSON.stringify([kind, category, currency])) || { kind, category, currency, monthly_limit:Number(saved?.monthly_limit || 0), month_amounts:{ ...saved?.month_amounts } };
}

const settingsAmount = draft => budgetSettings.unit === 'year' ? yearlyBudget(draft) : budgetSettings.month ? budgetForMonth(draft, budgetSettings.month) : draft.monthly_limit;

function renderBudgetSettings() {
  const { unit, month, currency } = budgetSettings;
  budgetSettings.baseline = new Map(budgetSettings.drafts);
  const monthSelect = document.getElementById('budget-settings-month');
  monthSelect.innerHTML = '<option value="0">Every month</option>' + MONTH_NAMES.map((name, index) => '<option value="' + (index + 1) + '">Only ' + name + '</option>').join('');
  monthSelect.value = String(month);
  monthSelect.classList.toggle('hidden', unit === 'year');
  document.querySelectorAll('[data-settings-unit]').forEach(button => { const active = button.dataset.settingsUnit === unit; button.classList.toggle('active', active); button.setAttribute('aria-pressed', String(active)); });
  document.getElementById('budget-settings-help').textContent = unit === 'year' ? 'Amounts for the whole year. Buddi spreads them over the months, to the cent.' : month ? 'Amounts for ' + MONTH_NAMES[month - 1] + ', every year. Clear one to go back to the usual month.' : 'Amounts for a usual month. They repeat all year.';
  const elsewhere = [...new Set(budgetsOf(viewedYear()).map(budget => budget.currency))].filter(other => other !== currency);
  if (elsewhere.length) document.getElementById('budget-settings-help').textContent += ' These are the ones saved in ' + currency + '. You also have some in ' + elsewhere.join(' and ') + '.';
  document.getElementById('budget-settings-error').classList.add('hidden');
  const section = kind => '<h3>' + (kind === 'income' ? 'Income' : 'Spending') + '</h3>' + categoryNames(kind).map(category => {
    const draft = budgetDraft(kind, category, currency), special = specialMonthsText(draft);
    const own = unit === 'month' && month && draft.month_amounts[month] !== undefined;
    const value = draft.invalid ?? settingsAmount(draft);
    return '<label class="budget-settings-row"><span>' + esc(category) + (special ? '<small>' + special + '</small>' : '') + '</span><input type="number" min="0" step="0.01" inputmode="decimal" placeholder="No budget" data-plan-key="' + esc(JSON.stringify([kind, category, currency])) + '" value="' + (Number(value) || own ? Number(value).toFixed(2) : '') + '" /><button type="button" class="category-icon icon-edit" data-icon-category="' + esc(category) + '" title="Change icon" aria-label="Change the icon of ' + esc(category) + '">' + icon(categoryIcon(category)) + '</button></label>';
  }).join('');
  document.getElementById('budget-settings-list').innerHTML = section('expense') + section('income');
  updateBudgetSettingsTotal();
}

function updateBudgetSettingsTotal() {
  const { unit, month, currency } = budgetSettings;
  const total = kind => categoryNames(kind).reduce((sum, category) => sum + settingsAmount(budgetDraft(kind, category, currency)), 0);
  document.getElementById('budget-settings-total').textContent = 'Spending ' + money(total('expense'), currency) + ' · Income ' + money(total('income'), currency) + (unit === 'year' ? ' per year' : month ? ' in ' + MONTH_NAMES[month - 1] : ' in a usual month');
}

function updateBudgetDraft(input) {
  const [kind, category, currency] = JSON.parse(input.dataset.planKey);
  const current = budgetDraft(kind, category, currency);
  const amount = Math.max(0, roundCents(Number(input.value) || 0));
  const clean = { ...current };
  delete clean.invalid;
  let next;
  if (budgetSettings.unit === 'month' && budgetSettings.month) {
    const month_amounts = { ...clean.month_amounts };
    if (input.value === '' || amount === clean.monthly_limit) delete month_amounts[budgetSettings.month]; else month_amounts[budgetSettings.month] = amount;
    next = { ...clean, month_amounts };
  } else if (budgetSettings.unit === 'month') next = { ...clean, monthly_limit:amount };
  else if (amount === 0) next = { ...clean, monthly_limit:0, month_amounts:{} };
  else {
    // Start from the amounts shown when the list was drawn, so typing digit by digit never rescales an in-between value.
    const saved = savedBudget(kind, category, currency);
    const start = budgetSettings.baseline.get(input.dataset.planKey) || { kind, category, currency, monthly_limit:Number(saved?.monthly_limit || 0), month_amounts:{ ...saved?.month_amounts } };
    next = budgetFromYear({ ...start, invalid:undefined }, amount) || { ...start, invalid:amount };
  }
  budgetSettings.drafts.set(input.dataset.planKey, next);
  updateBudgetSettingsTotal();
}

async function saveBudgetSettings(event) {
  event.preventDefault();
  const errorBox = document.getElementById('budget-settings-error');
  const fail = message => { errorBox.textContent = message; errorBox.classList.remove('hidden'); };
  errorBox.classList.add('hidden');
  const drafts = [...budgetSettings.drafts.values()];
  const invalid = drafts.find(draft => draft.invalid !== undefined);
  if (invalid) return fail('The yearly amount for ' + invalid.category + ' is lower than its months with their own amount (' + specialMonthsText(invalid) + ').');
  const isEmpty = draft => draft.monthly_limit === 0 && !Object.values(draft.month_amounts).some(amount => amount > 0);
  const rows = drafts.filter(draft => !isEmpty(draft)).map(({ kind, category, currency, monthly_limit, month_amounts }) => ({ kind, category, currency, monthly_limit, month_amounts, from_year:planStart(viewedYear()) }));
  const removed = drafts.filter(isEmpty).map(draft => savedBudget(draft.kind, draft.category, draft.currency)).filter(Boolean);
  if (removed.length && !window.confirm('Remove the budget for ' + removed.map(budget => budget.category).join(', ') + '?')) return;
  const button = document.getElementById('save-budget-settings');
  setBusy(button, true);
  try {
    if (rows.length) { const result = await db.from('budgets').upsert(rows, { onConflict:'owner_id,from_year,kind,category,currency' }); if (result.error) throw result.error; }
    if (removed.length) { const result = await db.from('budgets').delete().in('id', removed.map(budget => budget.id)); if (result.error) throw result.error; }
    const fresh = await db.from('budgets').select('*').order('category');
    if (fresh.error) throw fresh.error;
    state.budgets = fresh.data;
    state.budgetCurrency = budgetSettings.currency;
    closeBudgetSettings();
    renderBudgets();
    renderSummary();
    showToast('Budgets saved.');
  } catch (error) { fail(error.message || 'Could not save these budgets.'); }
  finally { setBusy(button, false, 'Save budgets <span>→</span>'); }
}

async function deleteBudget(budgetId) {
  const budget = state.budgets.find(item => item.id === budgetId);
  if (!budget || !window.confirm('Delete the ' + budget.category + (budgetKind(budget) === 'income' ? ' income' : '') + ' budget for ' + budget.currency + '?')) return;
  const result = await db.from('budgets').delete().eq('id', budgetId);
  if (result.error) { showToast(result.error.message || 'Could not delete this budget.'); return; }
  state.budgets = state.budgets.filter(item => item.id !== budgetId);
  closeBudgetModal();
  renderBudgets();
  renderSummary();
  showToast('Budget deleted.');
}

function openSettlementModal(memberId, currency = null) {
  const friend = state.friends.find(item => item.memberId === memberId && (!currency || item.currency === currency));
  if (!friend) return;
  state.settlementMemberId = memberId;
  state.settlementCurrency = friend.currency;
  state.editingSettlementId = null;
  const incoming = friend.balance > 0;
  const amount = Math.abs(friend.balance);
  const matchingAccounts = state.accounts.filter(account => account.currency === friend.currency);
  document.getElementById('settlement-form').reset();
  clearSettlementVoice();
  document.getElementById('settlement-modal-title').textContent = incoming ? 'Record money received' : 'Record a repayment';
  document.getElementById('settlement-context').textContent = incoming
    ? friend.name + ' is paying you back · ' + friend.note
    : 'You are paying ' + friend.name + ' · ' + friend.note;
  document.getElementById('settlement-amount').value = amount.toFixed(2);
  document.getElementById('settlement-amount').max = amount.toFixed(2);
  document.getElementById('settlement-date').value = localToday();
  document.getElementById('settlement-account-label').textContent = incoming ? 'Deposit into' : 'Pay from';
  document.getElementById('settlement-account').innerHTML = matchingAccounts.map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  if (matchingAccounts.length) document.getElementById('settlement-account').value = usualAccount(friend.currency, incoming).account.id;
  document.getElementById('settlement-account').disabled = !matchingAccounts.length;
  document.getElementById('settlement-help').textContent = matchingAccounts.length
    ? 'This payment reduces the outstanding balance. You can record a smaller amount for a partial payment.'
    : 'Add a ' + friend.currency + ' account before recording this payment.';
  document.getElementById('settlement-error').classList.add('hidden');
  document.getElementById('save-settlement').innerHTML = 'Record payment <span>→</span>';
  document.getElementById('save-settlement').disabled = !matchingAccounts.length;
  document.getElementById('settlement-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('settlement-amount').focus(), 80);
}

function openSettlementEdit(transactionId) {
  const tx = state.transactions.find(item => item.id === transactionId);
  if (!tx || !['settlement_received', 'settlement_paid', 'shared_receivable'].includes(tx.kind)) return;
  const member = memberFor(tx.counterpartyMemberId);
  if (!member) { showToast('This repayment is no longer available to edit.'); return; }
  state.settlementMemberId = tx.counterpartyMemberId;
  state.settlementCurrency = tx.currency;
  state.editingSettlementId = tx.id;
  const group = groupFor(tx.groupId);
  const baseBalance = sharedBalanceFor(tx.counterpartyMemberId, tx.currency, tx.id);
  const maxAmount = tx.kind === 'shared_receivable' ? Number(tx.amount) : Math.abs(baseBalance);
  const incoming = tx.kind === 'settlement_received';
  document.getElementById('settlement-form').reset();
  clearSettlementVoice();
  document.getElementById('settlement-modal-title').textContent = tx.kind === 'shared_receivable' ? 'Edit shared balance' : incoming ? 'Edit money received' : 'Edit repayment';
  document.getElementById('settlement-context').textContent = member.display_name + ' · ' + (group?.name || 'Shared expenses') + ' · ' + tx.currency;
  document.getElementById('settlement-amount').value = Number(tx.amount).toFixed(2);
  document.getElementById('settlement-amount').max = maxAmount.toFixed(2);
  document.getElementById('settlement-date').value = tx.date;
  document.getElementById('settlement-account-label').textContent = incoming ? 'Deposit into' : 'Paid from';
  document.getElementById('settlement-account').innerHTML = accountsForEdit(tx).filter(account => account.currency === tx.currency).map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  document.getElementById('settlement-account').value = tx.accountId;
  document.getElementById('settlement-account').disabled = !accountsForEdit(tx).some(account => account.currency === tx.currency);
  document.getElementById('settlement-help').textContent = tx.kind === 'shared_receivable' ? 'Change the date, amount, or personal account used for this shared balance.' : 'You can change the date, amount, or account. The payment cannot exceed the balance available before this repayment.';
  document.getElementById('settlement-error').classList.add('hidden');
  document.getElementById('save-settlement').disabled = document.getElementById('settlement-account').disabled;
  document.getElementById('save-settlement').innerHTML = 'Save changes →';
  document.getElementById('delete-settlement').classList.remove('hidden');
  document.getElementById('settlement-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('settlement-amount').focus(), 80);
}

function closeSettlementModal() {
  document.getElementById('settlement-modal').classList.add('hidden');
  document.body.style.overflow = '';
  document.getElementById('settlement-form').reset();
  document.getElementById('settlement-error').classList.add('hidden');
  state.settlementMemberId = null;
  state.settlementCurrency = null;
  state.editingSettlementId = null;
  document.getElementById('delete-settlement').classList.add('hidden');
  document.getElementById('save-settlement').innerHTML = 'Record payment <span>→</span>';
}

async function saveSettlement(event) {
  event.preventDefault();
  const editing = state.transactions.find(item => item.id === state.editingSettlementId);
  // A person can owe in more than one currency, so the balance is identified by person and currency.
  const existingFriend = state.friends.find(item => item.memberId === state.settlementMemberId && item.currency === (editing?.currency || state.settlementCurrency));
  const editingMember = editing ? memberFor(editing.counterpartyMemberId) : null;
  const editingGroup = editing ? groupFor(editing.groupId) : null;
  const friend = existingFriend || (editing && editingMember ? {
    memberId:editing.counterpartyMemberId,
    name:editingMember.display_name,
    balance:sharedBalanceFor(editing.counterpartyMemberId, editing.currency),
    currency:editing.currency,
    groupId:editing.groupId,
    note:(editingGroup?.name || 'Shared expenses') + ' · ' + editing.currency
  } : null);
  const errorBox = document.getElementById('settlement-error');
  errorBox.classList.add('hidden');
  if (!friend) { closeSettlementModal(); return; }
  const amount = Math.round(Number(document.getElementById('settlement-amount').value) * 100) / 100;
  const date = document.getElementById('settlement-date').value;
  const account = accountFor(document.getElementById('settlement-account').value);
  const availableBalance = editing
    ? sharedBalanceFor(editing.counterpartyMemberId, editing.currency, editing.id)
    : friend.balance;
  if (!amount || amount <= 0 || (editing?.kind !== 'shared_receivable' && amount - Math.abs(availableBalance) > 0.001) || !date || !account || account.currency !== friend.currency) {
    errorBox.textContent = 'Enter a valid amount up to the available balance and choose an account in ' + friend.currency + '.';
    errorBox.classList.remove('hidden');
    return;
  }
  const incoming = editing ? editing.kind === 'settlement_received' : friend.balance > 0;
  const button = document.getElementById('save-settlement');
  setBusy(button, true);
  try {
    const changes = {
      type:editing?.kind === 'shared_receivable' ? 'shared_receivable' : incoming ? 'settlement_received' : 'settlement_paid', status:'posted',
      description:editing?.kind === 'shared_receivable' ? editing.title : incoming ? 'Repayment from ' + friend.name : 'Repayment to ' + friend.name,
      occurred_at:date + 'T12:00:00', amount, currency:friend.currency,
      account_id:account.id, group_id:editing?.groupId || friend.groupId,
      counterparty_member_id:editing?.counterpartyMemberId || friend.memberId,
      confirmed_at:new Date().toISOString()
    };
    if (editing) Object.assign(changes, usdValueAfterEdit(editing, amount, editing.currency));
    const result = editing
      ? await db.from('transactions').update(changes).eq('id', editing.id).select('id').single()
      : await db.from('transactions').insert(changes).select('id').single();
    if (result.error) throw result.error;
    await loadWorkspaceData();
    renderAll();
    closeSettlementModal();
    showToast(editing ? 'Repayment and shared balance updated.' : 'Payment recorded. The shared balance and account were updated.');
  } catch (error) {
    errorBox.textContent = error.message || 'Could not record this payment.';
    errorBox.classList.remove('hidden');
  } finally { setBusy(button, false, editing ? 'Save changes →' : 'Record payment →'); }
}

function openSetup(step = 0) {
  state.onboardingStep = step;
  document.getElementById('setup-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  renderSetupStep();
}
function closeSetup() {
  document.getElementById('setup-modal').classList.add('hidden');
  document.body.style.overflow = '';
}
async function skipSetup() {
  try {
    if (!state.accounts.length) {
      const inserted = await db.from('accounts').insert({ name:'Cash', currency:'USD', opening_balance:0 });
      if (inserted.error) throw inserted.error;
      await loadWorkspaceData();
      renderAll();
    }
    await completeOnboarding();
    showToast(state.accounts.length ? 'Setup skipped. Reopen it from your profile menu, under Setup guide.' : 'Setup skipped. We added an empty Cash account in dollars so you can start; rename it or add yours in Accounts.');
  } catch (error) { setupError(error.message || 'Could not skip setup.'); }
}
function renderSetupStep() {
  const step = state.onboardingStep;
  const titles = ['Set up your first account', 'Create a group', 'You’re ready to go'];
  const descriptions = [
    state.accounts.length ? 'Your account is ready. You can add other accounts now or later.' : 'Choose where you keep your money. You can add more accounts any time.',
    'Groups keep shared expenses organized. Add one now or skip this step.',
    'Start with a transaction, or finish setup and explore Buddi first.'
  ];
  document.getElementById('setup-kicker').textContent = 'STEP ' + (step + 1) + ' OF 3';
  document.getElementById('setup-title').textContent = titles[step];
  document.getElementById('setup-description').textContent = descriptions[step];
  document.querySelectorAll('[data-setup-progress]').forEach(item => item.classList.toggle('complete', Number(item.dataset.setupProgress) <= step));
  document.getElementById('setup-error').classList.add('hidden');

  if (step === 0 && state.accounts.length) {
    document.getElementById('setup-content').innerHTML = '<div class="setup-account-list">' + state.accounts.map(account => '<div class="setup-account-row"><span class="account-dot"></span><span><strong>' + esc(account.name) + '</strong><small>' + esc(account.currency) + ' · starting balance ' + money(account.opening_balance, account.currency) + '</small></span></div>').join('') + '</div>';
    document.getElementById('setup-actions').innerHTML = '<button class="setup-link" type="button" data-setup-close>Do this later</button><button class="primary-button" type="button" data-setup-next>Continue <span>→</span></button>';
  } else if (step === 0) {
    document.getElementById('setup-content').innerHTML = '<form id="setup-account-form"><label class="field-label">Account name<input name="name" placeholder="Cash" value="Cash" required /></label><div class="form-row"><label class="field-label">Currency<select name="currency"><option value="USD">USD · US Dollar</option><option value="PEN">PEN · Peruvian Sol</option></select></label><label class="field-label">Starting balance<input name="balance" type="number" step="0.01" value="0.00" required /></label></div></form>';
    document.getElementById('setup-actions').innerHTML = '<button class="setup-link" type="button" data-setup-close>Do this later</button><button class="primary-button" type="submit" form="setup-account-form">Save account <span>→</span></button>';
    document.getElementById('setup-account-form').addEventListener('submit', saveSetupAccount);
  } else if (step === 1) {
    document.getElementById('setup-content').innerHTML = '<form id="setup-group-form"><label class="field-label">Group name <small class="field-hint">Optional</small><input name="name" placeholder="e.g. Home or Trip" /></label><label class="field-label">People in this group <small class="field-hint">Separate names with commas.</small><input name="members" placeholder="e.g. Jamie, Alex" /></label></form>';
    document.getElementById('setup-actions').innerHTML = '<button class="setup-link" type="button" data-setup-back>Back</button><button class="setup-link" type="button" data-setup-skip>Skip group</button><button class="primary-button" type="button" data-setup-group-next>Continue <span>→</span></button>';
  } else {
    document.getElementById('setup-content').innerHTML = '<div class="setup-ready"><span class="setup-ready-icon">' + icon('check') + '</span><div><strong>Your workspace is ready</strong><small>Your entries stay in your private Buddi ledger.</small></div></div>';
    document.getElementById('setup-actions').innerHTML = '<button class="setup-link" type="button" data-setup-back>Back</button><button class="setup-link" type="button" data-setup-finish>Finish setup</button><button class="primary-button" type="button" data-setup-transaction>' + (state.transactions.length ? 'Add a transaction' : 'Add first transaction') + ' <span>→</span></button>';
  }
}
function setupError(message) {
  const box = document.getElementById('setup-error');
  box.textContent = message;
  box.classList.remove('hidden');
}
async function saveSetupAccount(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const name = String(data.get('name') || '').trim();
  const balance = Number(data.get('balance'));
  if (!name || !Number.isFinite(balance)) { setupError('Enter a name and a valid starting balance.'); return; }
  const button = document.querySelector('#setup-actions button[type="submit"]');
  setBusy(button, true);
  try {
    const inserted = await db.from('accounts').insert({ name, currency:data.get('currency'), opening_balance:balance }).select().single();
    if (inserted.error) throw inserted.error;
    await loadWorkspaceData();
    renderAll();
    state.onboardingStep = 1;
    renderSetupStep();
  } catch (error) { setupError(error.message || 'Could not save this account.'); }
  finally { if (button.isConnected) setBusy(button, false, 'Save account →'); }
}
async function continueSetupWithGroup() {
  const form = document.getElementById('setup-group-form');
  const data = new FormData(form);
  const name = String(data.get('name') || '').trim();
  if (name && state.groups.some(group => group.name.toLowerCase() === name.toLowerCase())) {
    setupError('A group with this name already exists. Choose another name or skip this step.');
    return;
  }
  const button = document.querySelector('[data-setup-group-next]');
  setBusy(button, true);
  try {
    if (name) {
      const names = [...new Map(String(data.get('members') || '').split(',').map(value => value.trim()).filter(Boolean).map(value => [value.toLowerCase(), value])).values()];
      await findOrCreateGroup(name, names);
      renderAll();
    }
    state.onboardingStep = 2;
    renderSetupStep();
  } catch (error) { setupError(error.message || 'Could not create this group.'); }
  finally { if (button.isConnected) setBusy(button, false, 'Continue →'); }
}
async function completeOnboarding() {
  const result = await db.from('profiles').update({ onboarding_completed_at:new Date().toISOString() }).eq('id', state.user.id);
  if (result.error) throw result.error;
  state.onboardingCompleted = true;
  closeSetup();
}

// Someone starting out, with nothing organized yet, can keep each currency in its own group from the second currency on.
const currencyGroupName = currency => currency === 'USD' ? 'Dollars' : currency === 'PEN' ? 'Soles' : currency;
function canSplitByCurrency() {
  const all = state.accounts.concat(state.archivedAccounts);
  return !state.editingAccountId && all.length > 0 && all.length <= 6 && all.every(account => accountGroupName(account) === 'Other') && all.some(account => account.currency !== document.getElementById('new-account-currency').value);
}
function showSplitOffer() { document.getElementById('split-offer').classList.toggle('hidden', !canSplitByCurrency()); }
function openAccountModal(account = null) {
  state.editingAccountId = account?.id || null;
  document.getElementById('account-form').reset();
  document.getElementById('account-modal-title').textContent = account ? 'Edit account' : 'Add an account';
  document.querySelector('#account-form button[type="submit"]').innerHTML = account ? 'Save changes <span>→</span>' : 'Save account <span>→</span>';
  document.getElementById('archive-account').classList.toggle('hidden', !account);
  document.getElementById('archive-account').textContent = account && !accountMovements(account.id) ? 'Delete account' : 'Archive account';
  document.getElementById('new-account-balance').value = account ? Number(account.opening_balance).toFixed(2) : '0.00';
  document.getElementById('new-account-name').value = account?.name || '';
  fillAccountGroupSelect(account?.group_name || 'Other');
  document.getElementById('new-account-currency').value = account?.currency || 'USD';
  const hasHistory = account && state.transactions.some(tx => tx.accountId === account.id || tx.sourceAccountId === account.id || tx.destinationAccountId === account.id);
  document.getElementById('new-account-currency').disabled = Boolean(hasHistory);
  document.getElementById('account-currency-help').textContent = hasHistory
    ? 'This account has transactions. Its currency is locked so the existing amounts stay accurate.'
    : 'Changing the currency affects how this account\'s balance is shown. It can\'t change after transactions are recorded.';
  document.getElementById('account-form-error').classList.add('hidden');
  showSplitOffer();
  document.getElementById('account-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('new-account-name').focus(), 80);
}
function closeAccountModal() {
  document.getElementById('account-modal').classList.add('hidden');
  document.body.style.overflow = '';
  document.getElementById('account-form').reset();
  document.getElementById('new-account-currency').disabled = false;
  document.getElementById('account-form-error').classList.add('hidden');
  state.editingAccountId = null;
}
// The account form only picks a group; creating or changing a group is done in the group form.
function fillAccountGroupSelect(selected) {
  const select = document.getElementById('new-account-group'), names = [...accountLayout().groups];
  for (const name of ['Other', selected]) if (name && !names.some(group => group.toLowerCase() === name.toLowerCase())) names.push(name);
  select.innerHTML = names.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('') + '<option value="__new__">＋ New group…</option>';
  select.value = names.find(name => name.toLowerCase() === String(selected || 'Other').toLowerCase()) || names[0];
  select.dataset.previous = select.value;
}
async function saveAccount(event) {
  event.preventDefault();
  const name = document.getElementById('new-account-name').value.trim();
  const groupName = document.getElementById('new-account-group').value.trim() || 'Other';
  const currency = document.getElementById('new-account-currency').value;
  const balance = Number(document.getElementById('new-account-balance').value);
  const errorBox = document.getElementById('account-form-error');
  const existing = state.accounts.find(account => account.id === state.editingAccountId);
  errorBox.classList.add('hidden');
  if (!name || !Number.isFinite(balance)) { errorBox.textContent = 'Enter an account name and a valid starting balance.'; errorBox.classList.remove('hidden'); return; }
  if (state.accounts.some(account => account.id !== existing?.id && account.name.toLowerCase() === name.toLowerCase() && account.currency === currency)) { errorBox.textContent = 'An account with this name and currency already exists.'; errorBox.classList.remove('hidden'); return; }
  if (state.archivedAccounts.some(account => account.name.toLowerCase() === name.toLowerCase() && account.currency === currency)) { errorBox.textContent = 'An archived account already has this name and currency. Reactivate it from Accounts → Archived, or use another name.'; errorBox.classList.remove('hidden'); return; }
  const hasHistory = existing && state.transactions.some(tx => tx.accountId === existing.id || tx.sourceAccountId === existing.id || tx.destinationAccountId === existing.id);
  if (hasHistory && currency !== existing.currency) { errorBox.textContent = 'Currency is locked because this account has recorded transactions.'; errorBox.classList.remove('hidden'); return; }
  const button = document.querySelector('#account-form button[type="submit"]');
  const label = existing ? 'Save changes →' : 'Save account →';
  setBusy(button, true);
  try {
    const splitting = !existing && canSplitByCurrency() && document.getElementById('split-currencies').checked;
    const canonicalGroupName = ensureAccountGroup(splitting ? currencyGroupName(currency) : groupName);
    const result = existing
      ? await db.from('accounts').update({ name, group_name:canonicalGroupName, currency, opening_balance:balance }).eq('id', existing.id).select('id').single()
      : await db.from('accounts').insert({ name, group_name:canonicalGroupName, currency, opening_balance:balance }).select('id').single();
    if (result.error) throw result.error;
    const savedAccountId = result.data.id;
    if (splitting) for (const code of new Set(state.accounts.map(account => account.currency))) {
      const moved = await db.from('accounts').update({ group_name:ensureAccountGroup(currencyGroupName(code)) }).in('id', state.accounts.filter(account => account.currency === code).map(account => account.id));
      if (moved.error) throw moved.error;
    }
    if (splitting) { const layout = accountLayout(); layout.groups = layout.groups.filter(group => group !== 'Other'); saveAccountLayout(layout); }
    if (!existing || accountGroupName(existing).toLowerCase() !== canonicalGroupName.toLowerCase()) {
      const layout = accountLayout();
      const groupAccounts = sortedAccountsInGroup(canonicalGroupName).filter(account => account.id !== savedAccountId);
      groupAccounts.forEach((account, index) => { layout.accountOrder[account.id] = index; });
      layout.accountOrder[savedAccountId] = groupAccounts.length;
      saveAccountLayout(layout);
    }
    await loadWorkspaceData();
    renderAll();
    closeAccountModal();
    showToast(existing ? name + ' account updated.' : name + ' account added.');
  } catch (error) { errorBox.textContent = error.message || 'Could not save this account.'; errorBox.classList.remove('hidden'); }
  finally { setBusy(button, false, label); }
}

function setView(view) {
  document.querySelectorAll('.view-panel').forEach(panel => panel.classList.add('hidden'));
  document.getElementById(view + '-view')?.classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  if (view === 'group') document.querySelector('.nav-item[data-view="shared"]')?.classList.add('active');
  if (view === 'account-detail') document.querySelector('.nav-item[data-view="accounts"]')?.classList.add('active');
  document.getElementById('sidebar').classList.remove('open');
  window.scrollTo({ top:0, behavior:'smooth' });
}
function openModal(kind = 'personal_expense', groupName = '') {
  document.getElementById('transfer-fee').value = ''; delete document.getElementById('fee-account').dataset.touched;
  clearReceiptSelection();
  resetVoiceCapture();
  // A plain "Add transaction" (no preset type or group) asks audio or manual first.
  setEntryMode(arguments.length ? 'manual' : 'choose');
  document.getElementById('transaction-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.querySelector('#expense-form button[type="submit"]').innerHTML = 'Save transaction <span>→</span>';
  state.myShareEdited = false; state.myShareAll = false; state.dollarMarkSet = false;
  resetSplit();
  setKind(kind);
  document.getElementById('date').value = localToday();
  renderGroupOptions();
  if (groupName) {
    document.getElementById('group-name').value = groupName;
    const group = state.groups.find(item => item.name.toLowerCase() === groupName.toLowerCase());
    if (group?.members?.length) document.getElementById('friends').value = group.members.map(member => member.display_name).join(', ');
  }
  updateSplitPreview();
  setTimeout(() => document.getElementById('description').focus(), 80);
}

// A saved record can change between these types. A transfer moves two accounts and an adjustment is not spending, so those stay as they are.
const CHANGEABLE_TYPES = ['personal_expense', 'income', 'expense_refund', 'shared_expense'];
const typeOf = tx => tx.kind === 'shared' ? 'shared_expense' : tx.kind;
function limitTypeChoices(tx) {
  const select = document.getElementById('entry-kind'), changeable = tx && CHANGEABLE_TYPES.includes(typeOf(tx));
  select.disabled = Boolean(tx) && !changeable;
  for (const option of select.options) option.disabled = option.hidden = Boolean(changeable) && !CHANGEABLE_TYPES.includes(option.value);
  document.getElementById('type-change-note').classList.add('hidden');
}
// Says what changing the type of a saved record will do, before it is saved.
function showTypeChange() {
  const tx = state.transactions.find(item => item.id === state.editingTransactionId), note = document.getElementById('type-change-note');
  if (!tx) return;
  const from = typeOf(tx), to = state.entryKind, group = document.getElementById('group-name'), account = document.getElementById('account');
  document.getElementById('modal-title').textContent = 'Edit transaction';
  group.readOnly = from === 'shared_expense' && to === from;
  const unset = account.querySelector('option[value=""]');
  if (from === 'shared_expense' && to !== from && !tx.accountId && !unset) { account.insertAdjacentHTML('afterbegin', '<option value="">Choose the account</option>'); account.value = ''; }
  else if (to === from && unset) { unset.remove(); }
  note.textContent = to === from ? '' : to === 'shared_expense' ? 'This same record becomes shared. Choose who it is with and check your share. What they owe you is added when you save.'
    : from === 'shared_expense' ? 'This record stops being shared. The whole ' + money(tx.amount, tx.currency) + ' becomes ' + (to === 'personal_expense' ? 'your expense' : 'yours') + ', and what is owed for it is removed when you save.'
    : to === 'personal_expense' ? 'This will count as money you spent.' : 'This will count as money that came into the account.';
  note.classList.toggle('hidden', to === from);
}
// Rewrites one record as another type. It is a draft, which counts nowhere, until its parts are complete.
async function rewriteEntry(id, fields, splits) {
  const check = result => { if (result.error) throw result.error; return result.data; };
  const now = check(await db.from('transactions').select('type').eq('id', id).single());
  if (now.type === 'shared_expense') {
    check(await db.from('transactions').update({ status:'draft' }).eq('id', id));
    check(await db.from('transaction_splits').delete().eq('transaction_id', id));
  }
  if (!splits.length) { check(await db.from('transactions').update(fields).eq('id', id).select('id').single()); return; }
  check(await db.from('transactions').update({ ...fields, status:'draft' }).eq('id', id).select('id').single());
  check(await db.from('transaction_splits').insert(splits.map(split => ({ ...split, transaction_id:id }))));
  if (fields.status !== 'draft') check(await db.from('transactions').update({ status:fields.status, confirmed_at:fields.confirmed_at }).eq('id', id).select('id').single());
}
async function changeEntryType(id, fields, splits) {
  const [row, parts] = await Promise.all([db.from('transactions').select('*').eq('id', id).single(), db.from('transaction_splits').select('group_id, group_member_id, is_owner, share_amount').eq('transaction_id', id)]);
  if (row.error || parts.error) throw row.error || parts.error;
  const before = Object.fromEntries(['type', 'status', 'description', 'occurred_at', 'amount', 'currency', 'category', 'account_id', 'group_id', 'payer_member_id', 'usd_amount_snapshot', 'confirmed_at'].map(key => [key, row.data[key]]));
  try { await rewriteEntry(id, { ...fields, status:'posted', confirmed_at:new Date().toISOString() }, splits); }
  catch (error) {
    try { await rewriteEntry(id, before, parts.data); }
    catch { await loadWorkspaceData().then(renderAll).catch(() => {}); throw new Error('The connection failed halfway, so this record may show as “Needs split”. Nothing is lost: open it and save it again.'); }
    throw error;
  }
}
function openTransactionEdit(transactionId) {
  const tx = state.transactions.find(item => item.id === transactionId);
  if (!tx) return;
  if (['settlement_received', 'settlement_paid', 'shared_receivable'].includes(tx.kind)) { openSettlementEdit(transactionId); return; }
  if (!['personal_expense', 'income', 'balance_adjustment', 'transfer', 'shared', 'expense_refund'].includes(tx.kind)) return;
  state.editingTransactionId = tx.id;
  openModal(tx.kind === 'shared' ? 'shared' : tx.kind);
  limitTypeChoices(tx);
  document.getElementById('modal-title').textContent = 'Edit transaction';
  document.getElementById('description').value = tx.title;
  document.getElementById('amount').value = Number(tx.amount).toFixed(2);
  document.getElementById('date').value = tx.date;
  document.querySelector('#expense-form button[type="submit"]').innerHTML = 'Save changes <span>→</span>';
  document.getElementById('delete-transaction').classList.remove('hidden');
  if (tx.kind === 'shared') {
    const group = groupFor(tx.groupId);
    document.getElementById('group-name').value = isDirectGroup(group) ? '' : group?.name || tx.groupName;
    document.getElementById('group-name').readOnly = true;
    document.getElementById('friends').value = tx.friends.join(', ');
    setExpenseCategory(tx.category);
    document.getElementById('my-share').value = Number(tx.mine).toFixed(2);
    document.getElementById('shared-payer').value = tx.payerMemberId ? 'someone-else' : 'you';
    document.getElementById('payer-name').value = tx.payerName === 'You' ? '' : tx.payerName;
    document.getElementById('account').innerHTML = accountsForEdit(tx).filter(account => account.currency === tx.currency).map(account =>
      '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
    ).join('');
    if (tx.accountId) document.getElementById('account').value = tx.accountId;
    document.querySelector('.voice-entry').classList.add('hidden');
    document.querySelector('.ai-privacy-note').classList.add('hidden');
    document.querySelector('.receipt-picker').classList.add('hidden');
    syncPayerFields();
    // An equal split stays equal when the amount or the people change, and an expense that is all yours stays all yours.
    // Only a share typed by hand is left as it was.
    state.myShareAll = Math.abs(tx.mine - tx.amount) < 0.005;
    const parts = tx.splits.map(split => Number(split.share_amount));
    state.myShareEdited = Math.abs(tx.mine - equalShare(tx.amount)) >= 0.015 || (parts.length > 1 && Math.max(...parts) - Math.min(...parts) >= 0.015);
    if (parts.length > 1 && Math.max(...parts) - Math.min(...parts) >= 0.015) {
      state.split.mode = 'exact';
      state.split.values[''] = { value:Number(tx.mine).toFixed(2), joins:false };
      for (const split of tx.splits) { const name = memberFor(split.group_member_id)?.display_name; if (name) state.split.values[splitKey(name)] = { value:Number(split.share_amount).toFixed(2), joins:false }; }
    }
    updateSplitPreview();
  } else if (tx.kind === 'transfer') {
    document.getElementById('source-account').innerHTML = accountsForEdit(tx).map(account => '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>').join('');
    document.getElementById('source-account').value = tx.sourceAccountId;
    updateTransferDestinationOptions();
    document.getElementById('destination-account').value = tx.destinationAccountId;
    document.getElementById('received-amount').value = tx.currency !== tx.destinationCurrency ? Number(tx.destinationAmount).toFixed(2) : '';
    // A saved record shows what it has. It is never marked on its own.
    if (tx.currency !== tx.destinationCurrency) { state.dollarMarkSet = true; document.getElementById('dollar-mark').checked = Boolean(dollarMark(tx)); }
    syncReceivedAmount();
  } else {
    document.getElementById('account').innerHTML = accountsForEdit(tx).filter(account => account.currency === tx.currency).map(account =>
      '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
    ).join('');
    document.getElementById('account').value = tx.accountId;
    if (tx.kind === 'personal_expense') setExpenseCategory(tx.category);
    if (tx.kind === 'expense_refund') setExpenseCategory(tx.category);
    if (tx.kind === 'income') refreshIncomeCategoryOptions(tx.category);
    if (tx.kind === 'balance_adjustment') {
      document.getElementById('adjustment-direction').value = tx.adjustmentDirection;
      document.getElementById('adjustment-category').value = tx.category === 'Loan' ? 'Loan' : 'Balance adjustment';
      syncLoanFields();
    }
  }
  if (typeof tripEditFill === 'function') tripEditFill(tx);
}

function closeModal() {
  resetVoiceCapture();
  document.getElementById('transaction-modal').classList.add('hidden');
  document.body.style.overflow = '';
  document.getElementById('expense-form').reset();
  limitTypeChoices(null);
  document.getElementById('group-name').readOnly = false;
  document.querySelector('.voice-entry').classList.remove('hidden');
  document.querySelector('.ai-privacy-note').classList.remove('hidden');
  document.querySelector('.receipt-picker').classList.remove('hidden');
  state.editingTransactionId = null;
  document.getElementById('delete-transaction').classList.add('hidden');
  clearReceiptSelection();
  document.getElementById('form-error').classList.add('hidden');
  state.myShareEdited = false;
  resetSplit();
  state.onboardingFinishing = false;
  setKind('personal_expense');
  renderAccounts();
}
function openGroupModal() { document.getElementById('group-modal').classList.remove('hidden'); document.body.style.overflow = 'hidden'; document.getElementById('group-form-error').classList.add('hidden'); setTimeout(() => document.getElementById('new-group-name').focus(), 80); }
function closeGroupModal() { document.getElementById('group-modal').classList.add('hidden'); document.body.style.overflow = ''; document.getElementById('group-form').reset(); document.getElementById('group-form-error').classList.add('hidden'); }
function setKind(kind) {
  if (kind === 'personal') kind = 'personal_expense';
  if (kind === 'shared') kind = 'shared_expense';
  state.entryKind = kind;
  document.getElementById('entry-kind').value = kind;
  const shared = kind === 'shared_expense';
  const transfer = kind === 'transfer';
  const adjustment = kind === 'balance_adjustment';
  const expense = kind === 'personal_expense';
  const refund = kind === 'expense_refund';
  document.getElementById('shared-fields').classList.toggle('hidden', !shared);
  document.getElementById('category-field').classList.toggle('hidden', !(expense || shared || refund));
  const income = kind === 'income';
  document.getElementById('income-category-field').classList.toggle('hidden', !income);
  document.getElementById('income-category').required = income;
  if (income) refreshIncomeCategoryOptions(document.getElementById('income-category').value);
  document.getElementById('transfer-fields').classList.toggle('hidden', !transfer);
  document.getElementById('adjustment-fields').classList.toggle('hidden', !adjustment);
  document.querySelector('.voice-entry').classList.remove('hidden');
  document.querySelector('.ai-privacy-note').classList.remove('hidden');
  const titles = { personal_expense:'Add transaction', income:'Add transaction', expense_refund:'Add transaction', transfer:'Add transaction', balance_adjustment:'Add transaction', shared_expense:'Add transaction' };
  document.getElementById('modal-title').textContent = titles[kind] || 'Add transaction';
  document.getElementById('category').required = expense || shared;
  document.getElementById('source-account').required = transfer;
  document.getElementById('destination-account').required = transfer;
  syncReceivedAmount();
  syncPayerFields();
  if (shared) updateSplitPreview();
  if (typeof syncTripFields === 'function') syncTripFields();
}
// A loan must say which account the money reached, so no account is assumed for a new one.
function syncLoanFields() {
  const select = document.getElementById('account');
  const loan = state.entryKind === 'balance_adjustment' && document.getElementById('adjustment-category').value === 'Loan';
  const blank = select.querySelector('option[value=""]');
  if (loan && !state.editingTransactionId && !blank) {
    select.insertAdjacentHTML('afterbegin', '<option value="">Choose the account</option>');
    select.value = '';
    select.dispatchEvent(new Event('change', { bubbles:true }));
  } else if (!loan && blank) {
    const unset = !select.value;
    blank.remove();
    if (unset && select.options.length) select.selectedIndex = 0;
    select.dispatchEvent(new Event('change', { bubbles:true }));
  }
  if (state.entryKind === 'balance_adjustment') document.getElementById('account-field').firstChild.textContent = !loan ? 'Account' : document.getElementById('adjustment-direction').value === 'decrease' ? 'Paid from' : 'Deposited into';
}
function syncPayerFields() {
  const shared = state.entryKind === 'shared_expense';
  const other = shared && document.getElementById('shared-payer').value === 'someone-else';
  document.getElementById('payer-name-field').classList.toggle('hidden', !other);
  const currencyField = document.getElementById('shared-currency-field'), currencySelect = document.getElementById('shared-currency');
  const editingTx = state.transactions.find(tx => tx.id === state.editingTransactionId);
  if (editingTx) currencySelect.value = editingTx.currency;
  else if (other && currencyField.classList.contains('hidden')) currencySelect.value = accountFor(document.getElementById('account').value)?.currency || 'USD';
  currencySelect.disabled = Boolean(editingTx); // like an account's currency, it is fixed once recorded
  currencyField.classList.toggle('hidden', !other);
  const needsAccount = !['shared_expense', 'transfer'].includes(state.entryKind) || (shared && !other);
  document.getElementById('account-field').classList.toggle('hidden', !needsAccount);
  document.getElementById('account').required = needsAccount;
  document.getElementById('account-field').firstChild.textContent = ['income', 'expense_refund'].includes(state.entryKind) ? 'Deposit into' : state.entryKind === 'balance_adjustment' ? 'Account' : 'Paid from';
  syncLoanFields();
}
function showToast(message) { const toast = document.getElementById('toast'); toast.textContent = message; toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 2600); }
// Someone else paid: no account of the owner moves, so the currency is chosen on its own.
const sharedPaidByOther = () => state.entryKind === 'shared_expense' && document.getElementById('shared-payer').value === 'someone-else';
const entryCurrency = () => sharedPaidByOther() ? document.getElementById('shared-currency').value : accountFor(document.getElementById('account').value)?.currency || 'USD';
// When the only other person is the payer and the owner's share is the whole bill, nobody else shares it.
function withoutSolePayer(names, amount, mine) {
  const payer = document.getElementById('payer-name').value.trim().toLowerCase();
  return sharedPaidByOther() && names.length === 1 && names[0].toLowerCase() === payer && amount > 0 && Math.abs(mine - amount) < 0.005 ? [] : names;
}
// What each of the others owes. An expense saved with different parts, such as a bill split by what each one had, keeps those proportions.
function sharesOfOthers(rest, names, editing) {
  const before = names.map(name => Number(editing?.splits?.find(split => memberFor(split.group_member_id)?.display_name.trim().toLowerCase() === name.trim().toLowerCase())?.share_amount || 0));
  if (!editing || before.length !== editing.splits.length || before.some(share => !share) || Math.max(...before) - Math.min(...before) < 0.015) return splitCents(rest, names.length);
  const cents = Math.round(rest * 100), sum = before.reduce((total, share) => total + share, 0), parts = before.map(share => Math.max(1, Math.floor(cents * share / sum + 1e-6)));
  let left = cents - parts.reduce((total, part) => total + part, 0);
  for (let i = 0; left > 0; i = (i + 1) % parts.length) { parts[i] += 1; left -= 1; }
  while (left < 0) { parts[parts.indexOf(Math.max(...parts))] -= 1; left += 1; }
  return parts.map(part => part / 100);
}
const equalShare = total => Math.round(total * 100 / (participantNames().length + 1)) / 100;
// ---- How the expense is divided: equally, by amounts, percentages, parts, or fixed amounts plus the rest shared equally.
// "Equally" keeps the original "Your share" field. The other ways fill one row per person and only save when the parts add up to the total.
const splitKey = name => name.trim().toLowerCase();
const SPLIT_HINTS = {
  equal:'', exact:'Type what each person owes. The amounts must add up to the total.', percent:'Type each person’s percentage. They must add up to 100.',
  shares:'Type the parts each person takes: 2 pays double what 1 pays. Empty counts as 1.', fixed:'Type a fixed amount for whoever has one. Tick who shares what is left, in equal parts.'
};
function resetSplit() { state.split = { mode:'equal', values:{}, question:'' }; }
resetSplit();
const splitPeople = () => [{ key:'', name:'You' }, ...participantNames().map(name => ({ key:splitKey(name), name }))];
function customSplitResult() {
  const mode = state.split.mode, total = Number(document.getElementById('amount').value || 0);
  const rows = splitPeople().map(person => {
    const entry = state.split.values[person.key] || {};
    const blank = entry.value === undefined || entry.value === '' || entry.value === null;
    return { name:person.name, value:blank ? (mode === 'shares' ? 1 : null) : Number(entry.value), joins:Boolean(entry.joins) };
  });
  return BuddiSplit.compute({ mode, total, rows });
}
function renderSplitTable() {
  const box = document.getElementById('split-table'), mode = state.split.mode, people = splitPeople(), currency = entryCurrency();
  const signature = [mode, currency, ...people.map(person => person.key)].join('|');
  if (box.dataset.signature === signature) return;
  box.dataset.signature = signature;
  const unit = mode === 'percent' ? '%' : mode === 'shares' ? 'parts' : currency;
  box.innerHTML = people.map(person => {
    const entry = state.split.values[person.key] || (state.split.values[person.key] = { value:'', joins:false });
    return '<div class="split-row" data-split-key="' + esc(person.key) + '"><span class="split-name">' + esc(person.name) + '</span>'
      + '<input type="number" inputmode="decimal" min="0" step="' + (mode === 'shares' ? '0.5' : '0.01') + '" data-split-value placeholder="' + (mode === 'shares' ? '1' : mode === 'fixed' ? 'none' : '0') + '" aria-label="' + esc(person.name) + ' · ' + esc(unit) + '" value="' + esc(entry.value) + '" />'
      + '<output class="split-result"></output>'
      + (mode === 'fixed' ? '<label class="split-join"><input type="checkbox" data-split-joins ' + (entry.joins ? 'checked' : '') + ' /> ' + esc(person.name) + (person.key ? ' shares' : ' share') + ' what is left</label>' : '') + '</div>';
  }).join('');
}
function showCustomSplit() {
  const mode = state.split.mode, money = amount => formatMoney(amount, entryCurrency());
  document.querySelectorAll('[data-split-mode]').forEach(button => { const on = button.dataset.splitMode === mode; button.classList.toggle('active', on); button.setAttribute('aria-pressed', String(on)); });
  const custom = mode !== 'equal';
  const hint = document.getElementById('split-hint'); hint.textContent = SPLIT_HINTS[mode]; hint.classList.toggle('hidden', !custom);
  for (const id of ['split-table', 'split-status']) document.getElementById(id).classList.toggle('hidden', !custom);
  document.getElementById('my-share-field').classList.toggle('hidden', custom);
  const question = document.getElementById('split-question'); question.textContent = custom ? state.split.question : ''; question.classList.toggle('hidden', !custom || !state.split.question);
  if (!custom) return null;
  renderSplitTable();
  const result = customSplitResult(), status = document.getElementById('split-status');
  const people = splitPeople();
  document.querySelectorAll('#split-table .split-row').forEach((row, index) => { row.querySelector('.split-result').textContent = result.ok ? '= ' + money(result.amounts[index]) : (result.cents?.[index] ? '= ' + money(result.cents[index] / 100) : ''); });
  status.classList.toggle('good', result.ok);
  status.textContent = result.ok ? 'Adds up to ' + money(Number(document.getElementById('amount').value)) + '.' : result.error;
  if (result.ok) document.getElementById('my-share').value = result.amounts[0].toFixed(2);
  return { result, people, money };
}
// What each person gets, by lowercase name ('' is you), for the faces. Null while the total or the split is not complete.
function shareAmountsByPerson() {
  const total = Number(document.getElementById('amount').value || 0), people = splitPeople();
  if (!(total > 0)) return null;
  let amounts = null;
  if (state.split.mode !== 'equal') { const result = customSplitResult(); amounts = result.ok ? result.amounts : null; }
  else {
    const names = participantNames(), mine = Number(document.getElementById('my-share').value || 0);
    if (!names.length || !(mine > 0)) return null;
    amounts = mine >= total - 0.005 ? [mine, ...names.map(() => 0)] : [mine, ...sharesOfOthers(total - mine, names, state.transactions.find(tx => tx.id === state.editingTransactionId))];
  }
  if (!amounts) return null;
  return new Map(people.map((person, index) => [person.key, amounts[index]]));
}
function updateSplitPreview() {
  const currency = entryCurrency(), money = amount => formatMoney(amount, currency);
  const total = Number(document.getElementById('amount').value || 0);
  const custom = showCustomSplit();
  if (custom) {
    const preview = document.getElementById('split-preview'), { result, people } = custom;
    if (!result.ok) { preview.textContent = 'Nothing is saved until the parts add up to the total.'; return; }
    const payer = document.getElementById('payer-name').value.trim(), other = sharedPaidByOther();
    preview.textContent = other
      ? 'Your expense: ' + money(result.amounts[0]) + (payer ? ' · paid by ' + payer + ' · you owe ' + money(result.amounts[0]) + ' to ' + payer : '') + '. Your personal account does not move.'
      : 'Your expense: ' + money(result.amounts[0]) + ' · ' + money(total) + ' leaves your account · ' + people.slice(1).map((person, index) => person.name + ' owes ' + money(result.amounts[index + 1])).join(', ') + '.';
    return;
  }
  let names = participantNames();
  const mineField = document.getElementById('my-share');
  if (state.myShareAll && sharedPaidByOther()) { if (total > 0) mineField.value = total.toFixed(2); }
  else if (!state.myShareEdited && total > 0) mineField.value = equalShare(total).toFixed(2);
  document.getElementById('split-equally').classList.toggle('hidden', !names.length || !total || Math.abs(Number(mineField.value || 0) - equalShare(total)) < 0.015);
  const mine = Number(mineField.value || 0);
  names = withoutSolePayer(names, total, mine);
  const group = document.getElementById('group-name').value.trim();
  const other = document.getElementById('shared-payer').value === 'someone-else';
  const payer = document.getElementById('payer-name').value.trim();
  const preview = document.getElementById('split-preview');
  const allMine = other && !names.length;
  if (allMine && total > 0 && !state.myShareEdited) mineField.value = total.toFixed(2);
  if (allMine && payer && total > 0 && Math.abs(Number(mineField.value || 0) - total) < 0.005) { preview.textContent = 'All of it is your expense: ' + money(total) + ' · paid by ' + payer + ' · you owe ' + money(total) + ' to ' + payer + '. Your personal account does not move.'; return; }
  if (!total || !names.length || mine <= 0 || mine >= total) { preview.textContent = other ? 'Enter the total and who paid. If all of it was yours, make your share the full amount.' : 'Enter a total, at least one person, and your share to preview the split.'; return; }
  if (other && !payer) { preview.textContent = 'Your expense: ' + money(mine) + '. Add who paid to see the balance.'; return; }
  if (other) { preview.textContent = 'Your expense: ' + money(mine) + ' · paid by ' + payer + ' · you owe ' + money(mine) + ' to ' + payer + '. Your personal account does not move.'; return; }
  const shares = sharesOfOthers(total - mine, names, state.transactions.find(tx => tx.id === state.editingTransactionId));
  const low = Math.min(...shares), high = Math.max(...shares);
  preview.textContent = 'Your expense: ' + money(mine) + ' · ' + money(total) + ' leaves your account · each other person owes ' + (low === high ? money(low) : money(low) + '–' + money(high)) + '.';
}

async function upsertMember(groupId, name) {
  const clean = name.trim();
  const existing = state.members.find(member => member.group_id === groupId && member.display_name.toLowerCase() === clean.toLowerCase());
  if (existing) return existing;
  const result = await db.from('group_members').insert({ group_id:groupId, display_name:clean }).select().single();
  if (result.error) throw result.error;
  state.members.push(result.data);
  const group = groupFor(groupId);
  if (group) group.members.push(result.data);
  return result.data;
}
async function ensureDirectGroup() {
  if (!state.directGroup) {
    const result = await db.from('groups').insert({ name:DIRECT_LABEL, is_direct:true }).select().single();
    if (result.error) throw result.error;
    state.directGroup = Object.assign({}, result.data, { members:[] });
  }
  return state.directGroup;
}
// A blank group name records the expense with people directly, outside any group.
async function findOrCreateGroup(name, names = []) {
  if (!name.trim()) {
    const direct = await ensureDirectGroup();
    for (const memberName of names) await upsertMember(direct.id, memberName);
    return direct;
  }
  let group = state.groups.find(item => item.name.toLowerCase() === name.toLowerCase());
  if (!group) {
    const result = await db.from('groups').insert({ name }).select().single();
    if (result.error) throw result.error;
    group = Object.assign({}, result.data, { members:[] });
    state.groups.push(group);
  }
  for (const memberName of names) await upsertMember(group.id, memberName);
  return group;
}
async function saveGroup(event) {
  event.preventDefault();
  const name = document.getElementById('new-group-name').value.trim();
  const names = [...new Map(document.getElementById('new-group-members').value.split(',').map(v => v.trim()).filter(Boolean).map(v => [v.toLowerCase(), v])).values()];
  const errorBox = document.getElementById('group-form-error');
  errorBox.classList.add('hidden');
  if (state.groups.some(group => group.name.toLowerCase() === name.toLowerCase())) { errorBox.textContent = 'A group with this name already exists. Choose it from the list or use another name.'; errorBox.classList.remove('hidden'); return; }
  const button = document.querySelector('#group-form button[type="submit"]');
  setBusy(button, true);
  try { await findOrCreateGroup(name, names); renderAll(); closeGroupModal(); showToast(name + ' group saved.'); }
  catch (error) { errorBox.textContent = error.message || 'Could not save this group.'; errorBox.classList.remove('hidden'); }
  finally { setBusy(button, false, 'Create group →'); }
}

// The saved USD value belongs to the saved amount. When an edit changes the amount, keep the same rate.
function usdValueAfterEdit(tx, amount, currency) {
  if (tx.usdAmount === null || tx.usdAmount === undefined) return {};
  if (currency !== tx.currency) return { usd_amount_snapshot:currency === 'USD' ? amount : null };
  if (Math.abs(amount - tx.amount) < 0.005) return {};
  return { usd_amount_snapshot:Math.max(0.01, Math.round(tx.usdAmount * amount / tx.amount * 100) / 100) };
}

/* ---------- Delete, with time to undo ---------- */
// The record leaves the screen at once and the database only when the undo time ends, so undoing never has to rebuild it.
// Balances are always worked out from the records: a transfer goes back on both accounts and a shared bill clears its debts.
const UNDO_SECONDS = 7;
let pendingDelete = null;
function refreshAfterDelete() { calculateFriendBalances(); renderAll(); }
async function deleteTransaction(id) {
  await commitDelete();
  const index = state.transactions.findIndex(tx => tx.id === id);
  if (index < 0) return;
  const [tx] = state.transactions.splice(index, 1);
  pendingDelete = { tx, timer:setTimeout(commitDelete, UNDO_SECONDS * 1000) };
  refreshAfterDelete();
  const effect = tx.kind === 'transfer' ? ' Both accounts were updated.' : tx.kind.startsWith('settlement_') ? ' That debt is open again.' : tx.kind.startsWith('shared') ? ' Shared balances were updated.' : '';
  document.getElementById('undo-text').textContent = '“' + tx.title + '” deleted.' + effect;
  document.getElementById('undo-bar').classList.add('show');
}
function undoDelete() {
  if (!pendingDelete || pendingDelete.saving) return;
  const { tx, timer } = pendingDelete;
  clearTimeout(timer);
  pendingDelete = null;
  document.getElementById('undo-bar').classList.remove('show');
  // A save may have reloaded the list meanwhile, so the place is found again instead of remembered.
  const at = state.transactions.findIndex(other => other.date < tx.date);
  state.transactions.splice(at < 0 ? state.transactions.length : at, 0, tx);
  refreshAfterDelete();
  loadWorkspaceData().then(renderAll).catch(() => {}); // back to the saved order
  showToast('“' + tx.title + '” is back.');
}
async function commitDelete() {
  const current = pendingDelete;
  if (!current) return;
  if (current.saving) return current.saving;
  clearTimeout(current.timer);
  document.getElementById('undo-bar').classList.remove('show');
  current.saving = (async () => {
    const result = await db.from('transactions').delete().eq('id', current.tx.id).select('id');
    if (pendingDelete === current) pendingDelete = null;
    if (result.error || !result.data?.length) {
      showToast('Could not delete “' + current.tx.title + '”. It is still in your records.');
      try { await loadWorkspaceData(); renderAll(); } catch {}
      return;
    }
    try { await removeReceiptPath(current.tx.receiptPath); } catch {}
  })();
  return current.saving;
}

async function saveTransaction(event) {
  event.preventDefault();
  const errorBox = document.getElementById('form-error');
  errorBox.classList.add('hidden');
  const type = state.entryKind;
  const shared = type === 'shared_expense';
  const transfer = type === 'transfer';
  const amount = Math.round(Number(document.getElementById('amount').value) * 100) / 100;
  const custom = shared && state.split.mode !== 'equal';
  const customResult = custom ? customSplitResult() : null;
  const mine = custom && customResult.ok ? customResult.amounts[0] : Math.round(Number(document.getElementById('my-share').value) * 100) / 100;
  const title = document.getElementById('description').value.trim();
  const category = document.getElementById('category').value;
  const date = document.getElementById('date').value;
  const account = accountFor(document.getElementById('account').value);
  const sourceAccount = accountFor(document.getElementById('source-account').value);
  const destinationAccount = accountFor(document.getElementById('destination-account').value);
  const names = custom ? participantNames() : withoutSolePayer(participantNames(), amount, mine);
  const groupName = document.getElementById('group-name').value.trim();
  const paidByOther = document.getElementById('shared-payer').value === 'someone-else';
  const payerName = document.getElementById('payer-name').value.trim();
  if (!title || !amount || amount <= 0 || !date || (!shared && !transfer && !account) || (shared && !paidByOther && !account)) { errorBox.textContent = 'Enter the description, amount, date, and a valid account.'; errorBox.classList.remove('hidden'); return; }
  if (custom && !customResult.ok) { errorBox.textContent = 'The split is not saved yet. ' + customResult.error; errorBox.classList.remove('hidden'); return; }
  if (transfer && (!sourceAccount || !destinationAccount || sourceAccount.id === destinationAccount.id)) { errorBox.textContent = 'Choose two different accounts.'; errorBox.classList.remove('hidden'); return; }
  const exchange = transfer && sourceAccount.currency !== destinationAccount.currency;
  const mark = exchange && document.getElementById('dollar-mark').checked ? DOLLAR_MARKS[sourceAccount.currency === 'PEN' ? 'buy' : 'sell'] : '';
  const received = Math.round(Number(document.getElementById('received-amount').value) * 100) / 100;
  if (exchange && !(received > 0)) { errorBox.textContent = 'Enter how much arrived in ' + destinationAccount.currency + '.'; errorBox.classList.remove('hidden'); return; }
  const arrival = exchange
    ? { destination_amount:received, destination_currency:destinationAccount.currency, usd_amount_snapshot:sourceAccount.currency === 'USD' ? amount : received }
    : { destination_amount:amount, destination_currency:sourceAccount?.currency };
  // Someone else paid and nobody else shares it: the whole bill is the owner's expense, owed to the payer.
  const allMine = shared && paidByOther && !names.length && !custom;
  if (shared && allMine && (!payerName || Math.abs(mine - amount) >= 0.005)) { errorBox.textContent = 'Add who paid. With nobody else in the split, your share must be the full amount.'; errorBox.classList.remove('hidden'); return; }
  if (shared && !allMine && (!names.length || (!custom && (mine <= 0 || mine >= amount || amount - mine < names.length * 0.01)) || (paidByOther && !payerName))) { errorBox.textContent = !names.length ? 'Choose who you are splitting with: tap a face, or type a name and add it.' : (paidByOther && !payerName) ? 'Tap the coin on the face of the person who paid.' : 'Your share must be more than zero and less than the total.'; errorBox.classList.remove('hidden'); return; }
  const button = document.querySelector('#expense-form button[type="submit"]');
  const submitLabel = state.editingTransactionId ? 'Save changes →' : 'Save transaction →';
  setBusy(button, true);
  try {
    const editing = state.transactions.find(tx => tx.id === state.editingTransactionId);
    if (state.editingTransactionId && !editing) throw new Error('This transaction is no longer available. Refresh and try again.');
    // A draft left by a change that did not finish is completed the same way.
    if (editing && (typeOf(editing) !== type || (editing.kind === 'shared' && editing.status === 'draft' && editing.captureSource !== 'import'))) {
      if (![typeOf(editing), type].every(kind => CHANGEABLE_TYPES.includes(kind))) throw new Error('This record cannot change to that type. Delete it and add it again.');
      const currency = shared && paidByOther ? editing.currency : account.currency;
      const fields = { type, description:title, occurred_at:date + 'T12:00:00', amount, currency, account_id:shared && paidByOther ? null : account.id, group_id:null, payer_member_id:null, ...usdValueAfterEdit(editing, amount, currency),
        category:type === 'income' ? document.getElementById('income-category').value || 'Other income' : category || (type === 'expense_refund' ? 'Purchase refund' : 'Other expense') };
      let splits = [];
      if (shared) {
        const group = await findOrCreateGroup(groupName, paidByOther ? names.concat([payerName]) : names), memberRows = [];
        for (const name of names) memberRows.push(await upsertMember(group.id, name));
        const parts = custom ? customResult.amounts.slice(1) : splitCents(amount - mine, memberRows.length);
        fields.group_id = group.id;
        fields.payer_member_id = paidByOther ? (await upsertMember(group.id, payerName)).id : null;
        splits = [{ group_id:group.id, is_owner:true, group_member_id:null, share_amount:mine }, ...memberRows.map((member, index) => ({ group_id:group.id, is_owner:false, group_member_id:member.id, share_amount:parts[index] }))];
      }
      const same = typeOf(editing) === type;
      await changeEntryType(editing.id, fields, splits);
      await applyTripFields(editing.id);
      await loadWorkspaceData();
      renderAll();
      closeModal();
      showToast(shared ? 'Now a shared expense. Balances updated.' : same ? 'Transaction updated.' : 'Type changed. Balances updated.');
      return;
    }
    if (editing?.kind === 'shared') {
      const existingGroup = groupFor(editing.groupId);
      if (!existingGroup || (isDirectGroup(existingGroup) ? groupName !== '' : existingGroup.name.toLowerCase() !== groupName.toLowerCase())) throw new Error('The shared group changed. Refresh and try again.');
      const group = await findOrCreateGroup(groupName, paidByOther ? names.concat([payerName]) : names);
      const memberRows = [];
      for (const name of names) memberRows.push(await upsertMember(group.id, name));
      const payer = paidByOther ? await upsertMember(group.id, payerName) : null;
      const otherShares = custom ? customResult.amounts.slice(1) : sharesOfOthers(amount - mine, names, editing);
      const splits = memberRows.map((member, index) => ({ group_member_id:member.id, share_amount:otherShares[index] }));
      const updated = await db.rpc('update_shared_expense', {
        p_transaction_id:editing.id,
        p_description:title,
        p_occurred_at:date + 'T12:00:00',
        p_amount:amount,
        p_category:category,
        p_account_id:paidByOther ? null : account.id,
        p_payer_member_id:payer?.id || null,
        p_owner_share:mine,
        p_participant_splits:splits
      });
      if (updated.error) throw updated.error;
      await applyTripFields(editing.id);
      const usdValue = usdValueAfterEdit(editing, amount, editing.currency);
      if ('usd_amount_snapshot' in usdValue) {
        const snapshot = await db.from('transactions').update(usdValue).eq('id', editing.id);
        if (snapshot.error) throw snapshot.error;
      }
      await loadWorkspaceData();
      renderAll();
      closeModal();
      showToast('Shared expense and balances updated.');
      return;
    }
    if (editing) {
      let updates;
      if (transfer) updates = {
        description:title, occurred_at:date + 'T12:00:00', amount, currency:sourceAccount.currency,
        source_account_id:sourceAccount.id, destination_account_id:destinationAccount.id, ...usdValueAfterEdit(editing, amount, sourceAccount.currency), ...arrival,
        ...(mark !== dollarMark(editing) ? { category:mark || null } : {}),
        confirmed_at:new Date().toISOString()
      };
      else {
        updates = { description:title, occurred_at:date + 'T12:00:00', amount, currency:account.currency, account_id:account.id, ...usdValueAfterEdit(editing, amount, account.currency), confirmed_at:new Date().toISOString() };
        if (type === 'personal_expense') updates.category = category;
        if (type === 'expense_refund') updates.category = category || 'Purchase refund';
        if (type === 'personal_expense' || type === 'expense_refund') Object.assign(updates, tripFields());
        if (type === 'income') updates.category = document.getElementById('income-category').value || editing.category || null;
        if (type === 'balance_adjustment') {
          updates.category = document.getElementById('adjustment-category').value;
          updates.adjustment_direction = document.getElementById('adjustment-direction').value;
        }
      }
      const updated = await db.from('transactions').update(updates).eq('id', editing.id).select('id').single();
      if (updated.error) throw updated.error;
      await loadWorkspaceData();
      renderAll();
      closeModal();
      showToast('Transaction updated.');
      return;
    }
    if (transfer) {
      const result = await db.from('transactions').insert({
        type:'transfer', status:'posted', description:title, occurred_at:date + 'T12:00:00', amount,
        currency:sourceAccount.currency, source_account_id:sourceAccount.id, destination_account_id:destinationAccount.id, ...arrival, category:mark || null,
        capture_source:state.pendingReceipt ? 'receipt' : 'manual', confirmed_at:new Date().toISOString()
      }).select('id').single();
      if (result.error) throw result.error;
      // A fee is real spending: it is its own expense, in the currency of the account that paid it.
      const fee = Math.round(Number(document.getElementById('transfer-fee').value) * 100) / 100, feeAccount = accountFor(document.getElementById('fee-account').value);
      if (fee > 0 && feeAccount) {
        const feeResult = await db.from('transactions').insert({
          type:'personal_expense', status:'posted', description:'Fee: ' + title, occurred_at:date + 'T12:00:00', amount:fee, currency:feeAccount.currency,
          account_id:feeAccount.id, category:'Fees', capture_source:'manual', confirmed_at:new Date().toISOString()
        });
        if (feeResult.error) { await db.from('transactions').delete().eq('id', result.data.id); throw feeResult.error; }
      }
      try { await attachReceipt(result.data.id); }
      catch (error) { await db.from('transactions').delete().eq('id', result.data.id); throw error; }
    } else if (shared) {
      const group = await findOrCreateGroup(groupName, paidByOther ? names.concat([payerName]) : names);
      const memberRows = [];
      for (const name of names) memberRows.push(await upsertMember(group.id, name));
      const payer = paidByOther ? await upsertMember(group.id, payerName) : null;
      const created = await db.from('transactions').insert({
        type:'shared_expense', status:'draft', description:title, occurred_at:date + 'T12:00:00', amount,
        currency:entryCurrency(), category, account_id:paidByOther ? null : account.id,
        group_id:group.id, payer_member_id:payer?.id || null, capture_source:state.pendingReceipt ? 'receipt' : 'manual', ...tripFields()
      }).select().single();
      if (created.error) throw created.error;
      const transaction = created.data;
      const otherShares = custom ? customResult.amounts.slice(1) : splitCents(amount - mine, memberRows.length);
      const splitRows = [
        { transaction_id:transaction.id, group_id:group.id, is_owner:true, group_member_id:null, share_amount:mine },
        ...memberRows.map((member, index) => ({ transaction_id:transaction.id, group_id:group.id, is_owner:false, group_member_id:member.id, share_amount:otherShares[index] }))
      ];
      const splitResult = await db.from('transaction_splits').insert(splitRows);
      if (splitResult.error) { await db.from('transactions').delete().eq('id', transaction.id); throw splitResult.error; }
      let receiptPath = '';
      try { receiptPath = await attachReceipt(transaction.id) || ''; }
      catch (error) { await db.from('transactions').delete().eq('id', transaction.id); throw error; }
      const posted = await db.from('transactions').update({ status:'posted', confirmed_at:new Date().toISOString() }).eq('id', transaction.id);
      if (posted.error) { await removeReceiptPath(receiptPath); await db.from('transactions').delete().eq('id', transaction.id); throw posted.error; }
    } else {
      const row = {
        type, status:'posted', description:title, occurred_at:date + 'T12:00:00', amount,
        currency:account.currency, account_id:account.id, capture_source:state.pendingReceipt ? 'receipt' : 'manual', confirmed_at:new Date().toISOString()
      };
      if (type === 'personal_expense') row.category = category;
      if (type === 'expense_refund') row.category = category || 'Purchase refund';
      if (type === 'personal_expense' || type === 'expense_refund') Object.assign(row, tripFields());
      if (type === 'income') row.category = document.getElementById('income-category').value || 'Other income';
      if (type === 'balance_adjustment') {
        row.category = document.getElementById('adjustment-category').value;
        row.adjustment_direction = document.getElementById('adjustment-direction').value;
      }
      const result = await db.from('transactions').insert(row).select('id').single();
      if (result.error) throw result.error;
      try { await attachReceipt(result.data.id); }
      catch (error) { await db.from('transactions').delete().eq('id', result.data.id); throw error; }
    }
    await loadWorkspaceData();
    renderAll();
    const finishGuide = state.onboardingFinishing;
    state.onboardingFinishing = false;
    closeModal();
    if (finishGuide) {
      try { await completeOnboarding(); }
      catch (error) { showToast('Transaction saved. Finish setup from your profile menu, under Setup guide.'); return; }
    }
    showToast(shared ? 'Shared expense saved.' : transfer ? 'Transfer saved.' : 'Transaction saved.');
  } catch (error) { errorBox.textContent = error.message || 'Could not save this transaction.'; errorBox.classList.remove('hidden'); }
  finally { setBusy(button, false, submitLabel); }
}

document.getElementById('today-label').textContent = new Date().toLocaleDateString('en-US', { weekday:'long', month:'long', day:'numeric' });
document.getElementById('auth-form').addEventListener('submit', beginAuthentication);
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  document.querySelectorAll('.install-row').forEach(button => button.classList.remove('hidden'));
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  document.querySelectorAll('.install-row').forEach(button => button.classList.add('hidden'));
  showToast('Buddi was added to your home screen.');
});
// Safari on iPhone and iPad never offers to install; the person adds the page from the Share menu.
const isAppleTouch = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (isAppleTouch && !navigator.standalone) document.querySelectorAll('.install-row').forEach(button => button.classList.remove('hidden'));
document.querySelectorAll('.install-app').forEach(button => button.addEventListener('click', async () => {
  if (!installPrompt) { showToast('In Safari, tap Share, then “Add to Home Screen”.'); return; }
  await installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  document.querySelectorAll('.install-row').forEach(item => item.classList.add('hidden'));
}));
document.getElementById('sign-out').addEventListener('click', async () => { await commitDelete(); await syncPreferences(); await db.auth.signOut(); state.user = null; showAuth(); setAuthStep('email'); });
document.getElementById('auth-email').addEventListener('input', () => { if (state.authStep === 'code') setAuthStep('email'); });
document.querySelectorAll('.nav-item,[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
document.getElementById('mobile-menu').addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
document.addEventListener('click', event => {
  const sidebar = document.getElementById('sidebar');
  if (sidebar.classList.contains('open') && !sidebar.contains(event.target) && !event.target.closest('#mobile-menu')) sidebar.classList.remove('open');
});
// Selecting text in a field and releasing outside the form must not close it and lose what was typed.
let pressedOn = null;
document.addEventListener('pointerdown', event => { pressedOn = event.target; }, true);
document.addEventListener('click', event => {
  if (event.target.classList?.contains('modal-backdrop') && pressedOn && pressedOn !== event.target) event.stopPropagation();
}, true);
document.querySelectorAll('[data-quick-add]').forEach(button => button.addEventListener('click', () => {
  if (button.dataset.quickAdd === 'bill') { openBill(); return; }
  if (button.dataset.quickAdd === 'voice') { openModal(); toggleVoiceRecording(); return; }
  openModal('personal_expense');
  document.getElementById('description').focus();
}));
document.getElementById('history-file').addEventListener('change', event => {
  const file = event.target.files?.[0];
  if (file) previewHistoryFile(file);
  event.target.value = '';
});
document.getElementById('add-shared-expense').addEventListener('click', () => openModal('shared'));
document.getElementById('close-modal').addEventListener('click', closeModal);
document.getElementById('cancel-modal').addEventListener('click', closeModal);
document.getElementById('transaction-modal').addEventListener('click', event => { if (event.target.id === 'transaction-modal') closeModal(); });
document.getElementById('create-group').addEventListener('click', openGroupModal);
document.getElementById('close-group-modal').addEventListener('click', closeGroupModal);
document.getElementById('cancel-group-modal').addEventListener('click', closeGroupModal);
document.getElementById('group-modal').addEventListener('click', event => { if (event.target.id === 'group-modal') closeGroupModal(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeModal(); closeGroupModal(); closeAccountModal(); closeSettlementModal(); closeBudgetModal(); closeBudgetSettings(); closeHistoryPreview(); if (!document.getElementById('setup-modal').classList.contains('hidden')) skipSetup(); } });
document.getElementById('group-form').addEventListener('submit', saveGroup);
document.getElementById('setup-close').addEventListener('click', skipSetup);
document.getElementById('setup-modal').addEventListener('click', event => {
  if (event.target.id === 'setup-modal') skipSetup();
  if (event.target.closest('[data-setup-close]')) skipSetup();
  if (event.target.closest('[data-setup-next]')) { state.onboardingStep = 1; renderSetupStep(); }
  if (event.target.closest('[data-setup-back]')) { state.onboardingStep = Math.max(0, state.onboardingStep - 1); renderSetupStep(); }
  if (event.target.closest('[data-setup-skip]')) { state.onboardingStep = 2; renderSetupStep(); }
  if (event.target.closest('[data-setup-group-next]')) continueSetupWithGroup();
  if (event.target.closest('[data-setup-finish]')) completeOnboarding().catch(error => setupError(error.message || 'Could not finish setup.'));
  if (event.target.closest('[data-setup-transaction]')) { state.onboardingFinishing = true; closeSetup(); openModal(); }
});
document.getElementById('close-account-modal').addEventListener('click', closeAccountModal);
document.getElementById('cancel-account-modal').addEventListener('click', closeAccountModal);
document.getElementById('account-modal').addEventListener('click', event => { if (event.target.id === 'account-modal') closeAccountModal(); });
document.getElementById('account-form').addEventListener('submit', saveAccount);
document.getElementById('archive-account').addEventListener('click', archiveEditingAccount);
document.getElementById('account-loans').addEventListener('click', event => { if (event.target.closest('[data-toggle-loans]')) { state.loansOpen = !state.loansOpen; renderAccountLoans(); } });
document.getElementById('archived-accounts').addEventListener('click', async event => {
  if (event.target.closest('[data-toggle-archived]')) { state.archivedOpen = !state.archivedOpen; renderArchivedAccounts(); return; }
  const history = event.target.closest('[data-account-history]');
  if (history) { openAccountHistory(history.dataset.accountHistory); return; }
  const button = event.target.closest('[data-reactivate-account]');
  const account = button && accountFor(button.dataset.reactivateAccount);
  if (!account) return;
  button.disabled = true;
  try { await setAccountArchived(account, false); showToast(account.name + ' is active again, in ' + accountGroupName(account) + '.'); }
  catch (error) { button.disabled = false; showToast(error.message || 'Could not reactivate this account.'); }
});
document.getElementById('create-account-group').addEventListener('click', createAccountGroup);
document.getElementById('new-account-group').addEventListener('change', event => {
  const select = event.target;
  if (select.value !== '__new__') { select.dataset.previous = select.value; return; }
  select.value = select.dataset.previous || 'Other';
  openGroupEditor('create', '', created => { fillAccountGroupSelect(created); });
});
document.getElementById('group-edit-form').addEventListener('submit', saveGroupEditor);
document.getElementById('group-edit-cancel').addEventListener('click', closeGroupEditor);
document.getElementById('group-edit-close').addEventListener('click', closeGroupEditor);
document.getElementById('group-edit-modal').addEventListener('click', event => { if (event.target.id === 'group-edit-modal') closeGroupEditor(); });
document.getElementById('group-edit-type').addEventListener('change', event => {
  if (!groupEditor || groupEditor.nameTouched) return;
  document.getElementById('group-edit-name').value = GROUP_TYPES.find(item => item.id === event.target.value).label;
});
document.getElementById('group-edit-name').addEventListener('input', () => { if (groupEditor) groupEditor.nameTouched = true; });
document.getElementById('account-page-list').addEventListener('click', event => {
  const groupButton = event.target.closest('[data-toggle-account-group]');
  if (groupButton) {
    const groupName = groupButton.dataset.toggleAccountGroup;
    if (collapsedAccountGroups.has(groupName)) collapsedAccountGroups.delete(groupName);
    else collapsedAccountGroups.add(groupName);
    localStorage.setItem('buddi-collapsed-account-groups', JSON.stringify([...collapsedAccountGroups]));
    renderAccounts();
    return;
  }
  const rename = event.target.closest('[data-rename-account-group]');
  if (rename) { renameAccountGroup(rename.dataset.renameAccountGroup); return; }
  const removeGroup = event.target.closest('[data-delete-account-group]');
  if (removeGroup) { askDeleteAccountGroup(removeGroup.dataset.deleteAccountGroup); return; }
  const open = event.target.closest('[data-open-account]');
  if (open) { openAccountDetail(open.dataset.openAccount); return; }
  const button = event.target.closest('[data-edit-account]');
  if (button) openAccountModal(accountFor(button.dataset.editAccount));
});
document.getElementById('card-alerts').addEventListener('click', event => { const open = event.target.closest('[data-open-account]'); if (open) openAccountDetail(open.dataset.openAccount); });
document.getElementById('account-detail-view').addEventListener('click', event => {
  if (event.target.closest('#account-detail-back')) { setView('accounts'); return; }
  const edit = event.target.closest('[data-edit-account]');
  if (edit) { openAccountModal(accountFor(edit.dataset.editAccount)); return; }
  const pay = event.target.closest('[data-pay-card]');
  if (pay) { openCardPayment(pay.dataset.payCard, pay.dataset.payAmount); return; }
  const range = event.target.closest('[data-account-range]');
  if (range) { accountDetailRange = range.dataset.accountRange; accountDetailShown = 100; renderAccountDetail(); return; }
  if (event.target.closest('[data-more-account-moves]')) { accountDetailShown += 100; renderAccountDetail(); return; }
  const receipt = event.target.closest('[data-receipt-path]');
  if (receipt) openPrivateReceipt(receipt.dataset.receiptPath);
  const editTx = event.target.closest('[data-edit-transaction]');
  if (editTx) openTransactionEdit(editTx.dataset.editTransaction);
});
document.getElementById('account-detail-view').addEventListener('submit', event => {
  if (event.target.id !== 'card-cycle-form') return;
  event.preventDefault();
  saveCardCycle(accountDetailKey, { close:Number(document.getElementById('card-close-day').value), due:Number(document.getElementById('card-due-day').value) });
  renderAccounts();
});
document.getElementById('account-page-list').addEventListener('pointerdown', startGroupDrag);
document.getElementById('account-page-list').addEventListener('keydown', moveGroupWithKeys);
document.addEventListener('pointermove', moveGroupDrag);
document.addEventListener('pointerup', endGroupDrag);
document.addEventListener('pointercancel', endGroupDrag);
document.getElementById('remove-account-confirm').addEventListener('click', removeAccounts);
document.getElementById('new-account-currency').addEventListener('change', showSplitOffer);
document.getElementById('remove-account-cancel').addEventListener('click', closeRemoveAccount);
document.getElementById('remove-account-modal').addEventListener('click', event => { if (event.target.id === 'remove-account-modal') closeRemoveAccount(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeRemoveAccount(); closeRemoveGroup(); } });
document.getElementById('remove-group-confirm').addEventListener('click', removeAccountGroup);
document.getElementById('remove-group-cancel').addEventListener('click', closeRemoveGroup);
document.getElementById('remove-group-modal').addEventListener('click', event => { if (event.target.id === 'remove-group-modal') closeRemoveGroup(); });
document.getElementById('account-page-list').addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch') return;
  const accountHandle = event.target.closest('[data-drag-account]');
  if (!accountHandle) return;
  event.preventDefault();
  touchAccountDrag = {
    drag:{ id:accountHandle.dataset.dragAccount },
    handle:accountHandle,
    startX:event.clientX,
    startY:event.clientY,
    lastX:event.clientX,
    lastY:event.clientY,
    started:false
  };
  try { accountHandle.setPointerCapture(event.pointerId); } catch {}
});
document.getElementById('account-page-list').addEventListener('pointermove', event => {
  if (!touchAccountDrag) return;
  touchAccountDrag.lastX = event.clientX;
  touchAccountDrag.lastY = event.clientY;
  const distance = Math.hypot(event.clientX - touchAccountDrag.startX, event.clientY - touchAccountDrag.startY);
  if (!touchAccountDrag.started && distance < 8) return;
  event.preventDefault();
  if (!touchAccountDrag.started) {
    touchAccountDrag.started = true;
    activeAccountDrag = touchAccountDrag.drag;
    touchAccountDrag.handle.closest('.account-page-row')?.classList.add('dragging');
  }
  trackTouchAccountDrop();
  updateAccountDragAutoScroll(event.clientY);
});
// Holding an account or a group title picks it up. A quick swipe, a scroll or a tap does what it always did.
const HOLD_TO_MOVE = 380;
let hold = null;
const endHold = () => { clearTimeout(hold?.timer); hold = null; };
function pickUp() {
  const { row, bar, event } = hold;
  hold = null;
  window.getSelection()?.removeAllRanges();
  try { navigator.vibrate?.(12); } catch {}
  if (bar) { groupDrag = { section:bar.closest('[data-drop-group]'), pointer:event.pointerId, startX:event.clientX, startY:event.clientY, y:event.clientY, started:false }; bar.closest('[data-drop-group]').classList.add('dragging'); return; }
  swipe = null;
  touchAccountDrag = { drag:{ id:row.dataset.accountId }, handle:row, startX:event.clientX, startY:event.clientY, lastX:event.clientX, lastY:event.clientY, started:true };
  activeAccountDrag = touchAccountDrag.drag;
  row.classList.add('dragging');
  try { row.setPointerCapture(event.pointerId); } catch {}
}
document.getElementById('account-page-list').addEventListener('pointerdown', event => {
  endHold();
  if (event.button || event.isPrimary === false || event.target.closest('[data-drag-account], [data-drag-group], .account-group-rename')) return;
  const row = event.target.closest('.account-page-row'), bar = !row && event.pointerType === 'touch' && event.target.closest('.account-page-group-toolbar');
  if (row || bar) hold = { row, bar, event, timer:setTimeout(pickUp, HOLD_TO_MOVE) };
});
document.addEventListener('pointermove', event => { if (hold && Math.hypot(event.clientX - hold.event.clientX, event.clientY - hold.event.clientY) > 8) endHold(); });
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { endHold(); if (groupDrag && !groupDrag.started) groupDrag.section.classList.remove('dragging'); }, true);
// Once something is picked up, the finger moves it and not the page.
document.addEventListener('touchmove', event => { if ((touchAccountDrag?.started || groupDrag) && event.cancelable) event.preventDefault(); }, { passive:false });
document.getElementById('account-page-list').addEventListener('contextmenu', event => { if (hold || touchAccountDrag || groupDrag) event.preventDefault(); });
function endTouchAccountDrag() {
  if (touchAccountDrag?.started) swipedAt = Date.now(); // the click that ends the drag must not open the account
  stopAccountDragAutoScroll();
  touchAccountDrag = null;
  activeAccountDrag = null;
  clearAccountDropMarkers();
  document.querySelectorAll('.dragging').forEach(element => element.classList.remove('dragging'));
}
document.getElementById('account-page-list').addEventListener('pointerup', event => {
  if (!touchAccountDrag) return;
  if (touchAccountDrag.started) dropAccountDragAt(document.elementFromPoint(event.clientX, event.clientY), event.clientY, touchAccountDrag.lastDrop);
  endTouchAccountDrag();
});
document.getElementById('account-page-list').addEventListener('pointercancel', () => {
  if (touchAccountDrag) endTouchAccountDrag();
});
document.getElementById('account-page-list').addEventListener('dragstart', event => {
  if (touchAccountDrag) { event.preventDefault(); return; } // finger drags use the pointer handlers above
  const accountHandle = event.target.closest('[data-drag-account]');
  if (!accountHandle) return;
  activeAccountDrag = { id:accountHandle.dataset.dragAccount };
  accountHandle.closest('.account-page-row')?.classList.add('dragging');
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', JSON.stringify(activeAccountDrag));
  }
});
document.getElementById('account-page-list').addEventListener('dragover', event => {
  if (!activeAccountDrag || touchAccountDrag) return;
  const drop = accountDropTargetAt(event.target, event.clientY);
  if (!drop) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  markAccountDropTarget(drop);
});
document.getElementById('account-page-list').addEventListener('drop', event => {
  if (!activeAccountDrag || touchAccountDrag) return;
  event.preventDefault();
  dropAccountDragAt(event.target, event.clientY);
  activeAccountDrag = null;
  clearAccountDropMarkers();
  document.querySelectorAll('.dragging').forEach(element => element.classList.remove('dragging'));
});
document.getElementById('account-page-list').addEventListener('dragend', () => {
  if (touchAccountDrag) return;
  activeAccountDrag = null;
  clearAccountDropMarkers();
  document.querySelectorAll('.dragging').forEach(element => element.classList.remove('dragging'));
});
document.getElementById('close-budget-modal').addEventListener('click', closeBudgetModal);
document.getElementById('cancel-budget-modal').addEventListener('click', closeBudgetModal);
document.getElementById('budget-modal').addEventListener('click', event => { if (event.target.id === 'budget-modal') closeBudgetModal(); });
document.getElementById('budget-form').addEventListener('submit', saveBudget);
for (const id of ['budget-kind', 'budget-currency']) document.getElementById(id).addEventListener('change', () => refreshBudgetCategoryOptions(document.getElementById('budget-category').value));
document.getElementById('budget-category').addEventListener('change', syncBudgetForm);
document.getElementById('budget-limit').addEventListener('input', syncBudgetForm);
for (const type of ['input', 'change']) document.getElementById('budget-months').addEventListener(type, syncBudgetForm);
document.getElementById('budget-months').addEventListener('click', event => { if (event.target.closest('[data-remove-month]')) { event.target.closest('.budget-month-row').remove(); syncBudgetForm(); } });
document.getElementById('add-budget-month').addEventListener('click', () => addBudgetMonthRow());
document.getElementById('budget-prev').addEventListener('click', () => moveBudgetPeriod(-1));
document.getElementById('budget-next').addEventListener('click', () => moveBudgetPeriod(1));
document.getElementById('budget-now').addEventListener('click', () => { state.budgetPeriod.anchor = null; renderBudgets(); });
document.getElementById('budget-year').addEventListener('click', async event => {
  const button = event.target.closest('[data-budget-year]'), year = viewedYear();
  if (!button) return;
  if (button.dataset.budgetYear === 'edit') { openBudgetSettings(); return; }
  button.disabled = true;
  await (button.dataset.budgetYear === 'copy' ? copyBudgetYear(year) : dropBudgetYear(year));
  button.disabled = false;
});
document.getElementById('budget-view-currency').addEventListener('change', event => { state.budgetCurrency = event.target.value; renderBudgets(); });
document.querySelectorAll('[data-budget-unit]').forEach(button => button.addEventListener('click', () => { state.budgetPeriod.unit = button.dataset.budgetUnit; renderBudgets(); }));
document.getElementById('budget-grid').addEventListener('click', event => {
  const edit = event.target.closest('[data-edit-budget]');
  if (edit) openBudgetModal(state.budgets.find(budget => budget.id === edit.dataset.editBudget));
  const plan = event.target.closest('[data-plan-category]');
  const add = event.target.closest('[data-add-budget]');
  if (plan) openBudgetModal(null, { kind:plan.dataset.planKind, category:plan.dataset.planCategory });
  if (add) openBudgetModal(null, { kind:add.dataset.addBudget });
});
document.getElementById('close-history-preview').addEventListener('click', closeHistoryPreview);
document.getElementById('dismiss-history-preview').addEventListener('click', closeHistoryPreview);
document.getElementById('import-history').addEventListener('click', importHistoryPreview);
document.getElementById('history-closing').addEventListener('click', event => { if (event.target.id === 'history-closing-save') saveHistoryClosing(); });
document.getElementById('history-closing').addEventListener('input', event => {
  // Another day has another balance, unless the person already wrote theirs.
  const row = event.target.closest('[data-closing-account]'), balance = row?.querySelector('[data-closing-balance]');
  if (event.target === balance) balance.dataset.typed = 'yes';
  else if (balance && !balance.dataset.typed && event.target.value) balance.value = accountBalance(state.accounts.find(account => account.id === row.dataset.closingAccount), event.target.value).toFixed(2);
});
document.getElementById('history-preview-modal').addEventListener('click', event => { if (event.target.id === 'history-preview-modal') closeHistoryPreview(); });
document.getElementById('history-mapping').addEventListener('change', event => {
  if (historyPreviewContext) historyPreviewContext.mappingDirty = true;
  document.getElementById('import-history').disabled = true;
  if (event.target.id === 'history-sheet-select') {
    const info = selectedHistorySheetInfo(event.target.value, historySheetInfo(historyPreviewContext.workbook, historyPreviewContext.XLSX, event.target.value).headerRow);
    renderHistoryMappingControls(event.target.value, info.headerRow);
  } else if (event.target.id === 'history-header-row') {
    renderHistoryMappingControls(document.getElementById('history-sheet-select').value, event.target.value);
  } else refreshHistorySamples();
});
document.getElementById('history-template').addEventListener('click', downloadHistoryTemplate);
document.getElementById('history-choose').addEventListener('click', () => document.getElementById('history-file').click());
document.getElementById('history-warnings').addEventListener('click', event => {
  const status = event.target.closest('[data-history-hand]')?.dataset.historyHand, preview = historyPreviewContext?.preview;
  if (!status || !preview) return;
  for (const item of preview.reviewItems) if (item.byHand && item.status === 'pending') item.status = status;
  preview.reviewCount = preview.reviewItems.filter(row => row.status === 'pending' && row.flags.length).length;
  renderHistoryPreview(preview, historyPreviewContext.fileName);
});
document.getElementById('history-mapping').addEventListener('click', event => {
  if (event.target.id === 'apply-history-mapping') applyHistoryMapping();
});
document.getElementById('history-preview-rows').addEventListener('click', event => {
  const button = event.target.closest('[data-history-review][data-history-index]');
  const preview = historyPreviewContext?.preview;
  if (!button || !preview) return;
  const item = preview.reviewItems[Number(button.dataset.historyIndex)];
  if (!item) return;
  item.status = button.dataset.historyReview;
  preview.reviewCount = preview.reviewItems.filter(row => row.status === 'pending' && row.flags.length).length;
  renderHistoryPreview(preview, historyPreviewContext.fileName);
});
document.getElementById('group-list').addEventListener('click', event => {
  if (event.target.closest('[data-create-group]')) openGroupModal();
  const button = event.target.closest('[data-use-group]');
  if (button) return openModal('shared', button.dataset.useGroup);
  const card = event.target.closest('[data-open-group]');
  if (card) openGroup(card.dataset.openGroup);
});
document.getElementById('group-list').addEventListener('keydown', event => {
  const card = event.target.closest('[data-open-group]');
  if (card && (event.key === 'Enter' || event.key === ' ') && !event.target.closest('button')) { event.preventDefault(); openGroup(card.dataset.openGroup); }
});
document.getElementById('group-detail-add').addEventListener('click', event => openModal('shared', event.currentTarget.dataset.useGroup));
document.getElementById('group-detail-people').addEventListener('click', event => {
  const button = event.target.closest('[data-settle-member]');
  if (button && !button.disabled) openSettlementModal(button.dataset.settleMember, button.dataset.settleCurrency);
});
for (const id of ['group-detail-activity', 'shared-recent']) document.getElementById(id).addEventListener('click', event => {
  const receipt = event.target.closest('[data-receipt-path]');
  if (receipt) openPrivateReceipt(receipt.dataset.receiptPath);
  const edit = event.target.closest('[data-edit-transaction]');
  if (edit) openTransactionEdit(edit.dataset.editTransaction);
});
document.getElementById('friend-list').addEventListener('click', event => {
  const button = event.target.closest('[data-settle-member]');
  if (button && !button.disabled) return openSettlementModal(button.dataset.settleMember, button.dataset.settleCurrency);
  const net = event.target.closest('[data-open-group]');
  if (net) openGroup(net.dataset.openGroup);
});
document.getElementById('close-settlement-modal').addEventListener('click', closeSettlementModal);
document.getElementById('cancel-settlement-modal').addEventListener('click', closeSettlementModal);
document.getElementById('settlement-modal').addEventListener('click', event => { if (event.target.id === 'settlement-modal') closeSettlementModal(); });
document.getElementById('settlement-form').addEventListener('submit', saveSettlement);
document.getElementById('entry-kind').addEventListener('change', event => { setKind(event.target.value); showTypeChange(); });
document.getElementById('source-account').addEventListener('change', updateTransferDestinationOptions);
document.getElementById('fee-account').addEventListener('change', event => { event.target.dataset.touched = '1'; });
document.getElementById('destination-account').addEventListener('change', syncReceivedAmount);
document.getElementById('dollar-mark').addEventListener('change', () => { state.dollarMarkSet = true; });
for (const id of ['amount', 'received-amount']) document.getElementById(id).addEventListener('input', syncReceivedAmount);
document.getElementById('amount').addEventListener('input', updateSplitPreview);
document.getElementById('friends').addEventListener('input', updateSplitPreview);
document.getElementById('my-share').addEventListener('input', () => { state.myShareEdited = true; state.myShareAll = false; updateSplitPreview(); });
document.querySelectorAll('[data-split-mode]').forEach(button => button.addEventListener('click', () => {
  state.split.mode = button.dataset.splitMode; state.split.question = '';
  document.getElementById('split-table').dataset.signature = '';
  updateSplitPreview();
}));
document.getElementById('split-table').addEventListener('input', event => {
  const key = event.target.closest('.split-row')?.dataset.splitKey;
  if (key === undefined) return;
  const entry = state.split.values[key] || (state.split.values[key] = { value:'', joins:false });
  if (event.target.matches('[data-split-value]')) entry.value = event.target.value;
  if (event.target.matches('[data-split-joins]')) entry.joins = event.target.checked;
  state.split.question = '';
  updateSplitPreview();
});
document.getElementById('split-equally').addEventListener('click', () => { state.myShareEdited = false; state.myShareAll = false; updateSplitPreview(); });
document.getElementById('shared-payer').addEventListener('change', () => { syncPayerFields(); updateSplitPreview(); });
document.getElementById('payer-name').addEventListener('input', updateSplitPreview);
for (const id of ['shared-currency', 'account']) document.getElementById(id).addEventListener('change', updateSplitPreview);
document.getElementById('group-name').addEventListener('change', () => {
  const group = state.groups.find(item => item.name.toLowerCase() === document.getElementById('group-name').value.trim().toLowerCase());
  if (group?.members?.length && !document.getElementById('friends').value.trim()) document.getElementById('friends').value = group.members.map(member => member.display_name).join(', ');
  state.myShareEdited = false; state.myShareAll = false;
  updateSplitPreview();
});
document.getElementById('expense-form').addEventListener('submit', saveTransaction);
// Leaving a field can add or remove a hint above, which moves Save from under the finger before it lifts. That press still counts.
document.querySelector('#expense-form button[type="submit"]').addEventListener('pointerdown', event => {
  const button = event.currentTarget;
  let clicked = false;
  const seen = () => { clicked = true; };
  button.addEventListener('click', seen, { once:true });
  document.addEventListener('pointerup', up => setTimeout(() => {
    button.removeEventListener('click', seen);
    if (!clicked && !button.disabled && Math.hypot(up.clientX - event.clientX, up.clientY - event.clientY) < 8) button.click();
  }, 40), { once:true });
});
for (const id of ['adjustment-category', 'adjustment-direction']) document.getElementById(id).addEventListener('change', syncLoanFields);
for (const id of ['receipt-file', 'receipt-camera']) document.getElementById(id).addEventListener('change', event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    clearReceiptSelection();
    showToast('Choose a JPEG, PNG, or WebP image up to 10 MB.');
    return;
  }
  if (state.receiptPreviewUrl) URL.revokeObjectURL(state.receiptPreviewUrl);
  state.pendingReceipt = file;
  state.receiptPreviewUrl = URL.createObjectURL(file);
  document.getElementById('receipt-preview-image').src = state.receiptPreviewUrl;
  document.getElementById('receipt-file-name').textContent = file.name;
  document.getElementById('receipt-preview').classList.remove('hidden');
});
document.getElementById('undo-delete').addEventListener('click', undoDelete);
document.getElementById('delete-transaction').addEventListener('click', () => { const id = state.editingTransactionId; closeModal(); deleteTransaction(id); });
document.getElementById('delete-settlement').addEventListener('click', () => { const id = state.editingSettlementId; closeSettlementModal(); deleteTransaction(id); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') commitDelete(); });

/* ---------- Swipe a record: left deletes, right edits (finger or mouse) ---------- */
const SWIPE_DISTANCE = 90;
let swipe = null, swipedAt = 0;
document.addEventListener('pointerdown', event => {
  const row = event.target.closest?.('[data-swipe]');
  if (!row || event.button || event.isPrimary === false || event.target.closest('.account-drag-handle')) return; // the handle reorders
  swipe = { row, id:row.dataset.swipe, x:event.clientX, y:event.clientY, pointer:event.pointerId, dx:0, active:false };
});
document.addEventListener('pointermove', event => {
  if (!swipe || event.pointerId !== swipe.pointer) return;
  const dx = event.clientX - swipe.x, dy = event.clientY - swipe.y;
  if (!swipe.active) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; } // the page is scrolling
    if (Math.abs(dx) < 10) return;
    swipe.active = true;
    swipe.row.classList.add('swiping');
    window.getSelection()?.removeAllRanges();
  }
  event.preventDefault();
  const canEdit = 'swipeEdit' in swipe.row.dataset;
  swipe.dx = Math.max(-180, Math.min(canEdit ? 180 : 0, dx));
  swipe.row.style.transform = 'translateX(' + swipe.dx + 'px)';
  swipe.row.classList.toggle('swipe-ready', Math.abs(swipe.dx) >= SWIPE_DISTANCE);
});
function endSwipe(event) {
  if (!swipe || event.pointerId !== swipe.pointer) return;
  const { row, id, dx, active } = swipe;
  swipe = null;
  if (!active) return;
  swipedAt = Date.now();
  row.classList.remove('swiping', 'swipe-ready');
  row.style.transform = '';
  if (event.type === 'pointercancel') return;
  const account = 'swipeAccount' in row.dataset;
  if (account && dx <= -SWIPE_DISTANCE) askDeleteAccount(id);
  else if (account && dx >= SWIPE_DISTANCE) openAccountModal(accountFor(id));
  else if (dx <= -SWIPE_DISTANCE) deleteTransaction(id);
  else if (dx >= SWIPE_DISTANCE) openTransactionEdit(id);
}
document.addEventListener('pointerup', endSwipe);
document.addEventListener('pointercancel', endSwipe);
document.addEventListener('dragstart', event => { if (event.target.closest?.('[data-swipe]') && !event.target.closest('.account-drag-handle')) event.preventDefault(); });
// The click that ends a swipe must not also open the record.
document.addEventListener('click', event => { if (Date.now() - swipedAt < 350 && !event.target.closest?.('#undo-bar')) { event.stopPropagation(); event.preventDefault(); } }, true);
document.getElementById('remove-receipt').addEventListener('click', clearReceiptSelection);
document.getElementById('read-receipt').addEventListener('click', readReceiptWithAi);
for (const listId of ['recent-transactions', 'all-transactions']) document.getElementById(listId).addEventListener('click', event => {
  const button = event.target.closest('[data-receipt-path]');
  if (button) openPrivateReceipt(button.dataset.receiptPath);
  const edit = event.target.closest('[data-edit-transaction]');
  if (edit) openTransactionEdit(edit.dataset.editTransaction);
});
document.getElementById('all-transactions').addEventListener('click', event => { if (event.target.closest('[data-more-transactions]')) { transactionsShown += TRANSACTIONS_PAGE; renderTransactions(); } });
document.getElementById('transaction-search').addEventListener('input', refilterTransactions);
for (const id of ['filter-type', 'filter-currency', 'filter-account', 'filter-category', 'filter-start-date', 'filter-end-date']) document.getElementById(id).addEventListener('change', refilterTransactions);
document.getElementById('transaction-filters-toggle').addEventListener('click', event => {
  const panel = document.getElementById('transaction-filters');
  const expanded = panel.classList.toggle('hidden') === false;
  event.currentTarget.setAttribute('aria-expanded', String(expanded));
});
document.getElementById('clear-transaction-filters').addEventListener('click', () => {
  document.getElementById('transaction-search').value = '';
  document.getElementById('filter-type').value = 'all';
  document.getElementById('filter-currency').value = 'all';
  document.getElementById('filter-account').value = 'all';
  document.getElementById('filter-category').value = 'all';
  document.getElementById('filter-start-date').value = '';
  document.getElementById('filter-end-date').value = '';
  refilterTransactions();
});
document.getElementById('add-account-page').addEventListener('click', () => openAccountModal());
document.getElementById('budget-settings').addEventListener('click', openBudgetSettings);
document.getElementById('delete-budget').addEventListener('click', () => deleteBudget(state.editingBudgetId));
for (const id of ['close-budget-settings', 'cancel-budget-settings']) document.getElementById(id).addEventListener('click', closeBudgetSettings);
document.getElementById('budget-settings-form').addEventListener('submit', saveBudgetSettings);
document.getElementById('budget-settings-list').addEventListener('input', event => { if (event.target.matches('[data-plan-key]')) updateBudgetDraft(event.target); });
document.getElementById('budget-settings-month').addEventListener('change', event => { budgetSettings.month = Number(event.target.value); renderBudgetSettings(); });
document.getElementById('budget-settings-currency').addEventListener('change', event => { budgetSettings.currency = event.target.value; renderBudgetSettings(); });
document.querySelectorAll('[data-settings-unit]').forEach(button => button.addEventListener('click', () => { budgetSettings.unit = button.dataset.settingsUnit; renderBudgetSettings(); }));
document.getElementById('spend-currency').addEventListener('change', event => {
  savePreferences({ spendCurrency:event.target.value });
  renderLegend();
});
document.getElementById('menu-guide').addEventListener('click', () => openSetup(0));
/* ---------- AI capture: voice or typed phrase -> editable draft ---------- */
const AI_MAX_SECONDS = 30;
const AI_WAIT_SECONDS = 45;
const voiceCapture = { recorder:null, stream:null, timer:null, seconds:0, run:0 };
const localToday = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

// choose (audio or manual) -> voice (listening, transcribing) -> review, or manual.
function setEntryMode(mode) { document.getElementById('transaction-modal').dataset.entry = mode; }

function setAiState(stateName, message) {
  const titles = { idle:'Tell me the transaction', waiting:'One moment', listening:'Listening…', analyzing:'Transcribing…', done:'You said', error:'That did not work', ask:'One question' };
  document.getElementById('voice-title').textContent = titles[stateName] || titles.idle;
  if (stateName !== 'done' && stateName !== 'ask') document.getElementById('voice-transcript').classList.add('hidden');
  if (stateName !== 'ask') document.getElementById('voice-choices').classList.add('hidden');
  const box = document.querySelector('.voice-entry');
  box.dataset.state = stateName;
  document.getElementById('voice-status').textContent = message;
  const mic = document.getElementById('voice-button');
  const recording = stateName === 'listening';
  mic.innerHTML = icon(recording ? 'square' : 'mic');
  mic.title = recording ? 'Stop and analyze' : 'Record';
  mic.setAttribute('aria-label', recording ? 'Stop recording and analyze' : 'Record a transaction');
  mic.disabled = stateName === 'analyzing' || stateName === 'waiting';
}

function releaseMicrophone() {
  clearInterval(voiceCapture.timer);
  clearTimeout(voiceCapture.stopGuard);
  voiceCapture.finish = null;
  voiceCapture.stream?.getTracks().forEach(track => track.stop());
  voiceCapture.stream = null;
  voiceCapture.recorder = null;
}

// Called when the form opens or closes: drop any recording or pending answer.
function resetVoiceCapture() {
  wholeBalance = null;
  voiceCapture.run += 1;
  if (voiceCapture.recorder) { voiceCapture.recorder.onstop = null; if (voiceCapture.recorder.state !== 'inactive') voiceCapture.recorder.stop(); }
  releaseMicrophone();
  document.querySelectorAll('.ai-filled').forEach(node => node.classList.remove('ai-filled'));
  setAiState('idle', 'Tap the mic and say what you spent.');
}

function fillByAi(id, value, filled, name) {
  const field = document.getElementById(id);
  if (!field) return;
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles:true }));
  field.dispatchEvent(new Event('change', { bubbles:true }));
  (field.closest('label') || field).classList.add('ai-filled');
  if (name && !filled.includes(name)) filled.push(name);
}

/* ---------- Debt payments said out loud ---------- */
const spokenWords = text => searchable(String(text || '')).replace(/[^a-z0-9ñ]+/g, ' ').trim();
const oneLetterApart = (a, b) => {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
};
// The account the phrase names, or nothing when no account, or more than one, fits.
// The same bank said, heard or written in different ways ends up as one word.
const ACCOUNT_ALIASES = [[/\b(b c p|be ce pe|bi si pi|vcp|bcb|bcp)\b/g, 'bcp'], [/\bbanco de credito( del peru)?\b/g, 'bcp'], [/\b(bank of america|bofa|boa|b of a)\b/g, 'bofa'], [/\b(b b v a|bbva)\b/g, 'bbva'], [/\befectivo\b/g, 'cash'], [/\binter ?bank\b/g, 'ibk'],
  [/\b(debit card|tarjeta de debito)\b/g, ''], [/\b(credit card|tarjeta de credito|tarjeta|card)\b/g, 'tc'], [/\b(deposito a plazo( fijo)?|(term|time|fixed) deposit)\b/g, 'dp']];
const accountWords = text => ACCOUNT_ALIASES.reduce((value, [pattern, word]) => value.replace(pattern, word), spokenWords(text)).replace(/ +/g, ' ').trim();
const ACCOUNT_FILLER = new Set(['account', 'cuenta', 'bank', 'banco', 'the', 'del', 'de', 'la', 'el', 'and', 'in', 'en', 'my', 'mi', 'pen', 'usd', 'soles', 'sol', 'sols', 'solls', 'peruvian', 'dollar', 'dollars', 'dolares', 'us', 'a', 'to', 'of', 'y']);
function namedAccount(draft, accounts) {
  const said = accountWords(draft.transcript), hint = accountWords([draft.sourceAccountHint, draft.destinationAccountHint].join(' '));
  // "to my BCP account", "con la tarjeta Chase": the words around an account count more than the rest of the phrase.
  const near = accountWords([...said.matchAll(/ (?:my|mi|to|into|from|with|using|con|desde) ((?:[a-z0-9ñ]+ ?){1,5})/g)].map(match => match[1]).join(' '));
  const words = [[hint, 8], [near, 4], [said, 1]].map(([text, weight]) => [new Set(text.split(' ')), weight]);
  const score = account => {
    const name = accountWords(account.name), parts = [...new Set(name.split(' '))].filter(word => word.length > 1 && !ACCOUNT_FILLER.has(word));
    let points = 0;
    for (const word of parts) points += Math.max(0, ...words.map(([set, weight]) => set.has(word) ? weight : 0));
    if (points && parts.length > 1 && [hint, said].some(text => (' ' + text + ' ').includes(' ' + name + ' '))) points += 20;
    return points;
  };
  const ranked = accounts.map(account => ({ account, score:score(account) })).filter(row => row.score).sort((a, b) => b.score - a.score);
  // Only a word from elsewhere in the phrase ("groceries for the savings club") is not enough when it is ambiguous.
  const best = ranked.filter(row => row.score === ranked[0].score).map(row => row.account);
  if (best.length < 2) return best[0] || null;
  if (ranked[0].score < 4) return null;
  // Two accounts at that bank: the one said word for word, or else the one used most lately.
  const exact = best.filter(account => accountWords(account.name).split(' ').every(word => ACCOUNT_FILLER.has(word) || [...words[2][0]].includes(word)));
  return accountByUse(exact.length ? exact : best);
}
// The account the phrase names when Buddi has none like it, so it can say so instead of quietly using another.
function unknownAccount(draft) {
  if (namedAccount(draft, state.accounts)) return '';
  const hint = [draft.destinationAccountHint, draft.sourceAccountHint].find(text => spokenWords(text)), spoken = String(draft.transcript || '').match(/\b(?:my|mi)\s+((?:[\p{L}\d]+\s+){1,3}?)(?:account|card)\b/iu)?.[1] || String(draft.transcript || '').match(/\b(?:cuenta|tarjeta)\s+(?:de\s+|del\s+)?([\p{Lu}][\p{L}\d]+)/u)?.[1];
  const name = String(hint || spoken || '').trim();
  return spokenWords(name).split(' ').some(word => word && !ACCOUNT_FILLER.has(word)) ? name : '';
}
function accountByUse(accounts) {
  const last = new Map();
  for (const tx of state.transactions) if (accounts.some(account => account.id === tx.accountId)) last.set(tx.accountId, (last.get(tx.accountId) || 0) + Math.pow(0.5, Math.max(0, Date.now() - Date.parse(tx.date)) / 2592e6));
  return [...accounts].sort((a, b) => (last.get(b.id) || 0) - (last.get(a.id) || 0))[0];
}
// "Sam pagó", "Sam paid for me", "paid by Sam", "pagó Sam": the person next to the word for paying is who paid.
function payerNamedInSpeech(draft, people) {
  const said = ' ' + spokenWords(draft.transcript) + ' ';
  if (!said.trim() || /\b(i|yo) (paid|pague)\b|\bpague yo\b|\bi paid\b/.test(said)) return '';
  const paying = '(?:paid|pago|pagaron|pay|pagado)';
  for (const name of people) {
    const word = spokenWords(name);
    if (!word) continue;
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(' ' + escaped + ' ' + paying + ' ').test(said) || new RegExp(' ' + paying + ' (?:for me |por mi )?(?:by |por |de )?' + escaped + ' ').test(said) || new RegExp(' (?:paid|pagado) by ' + escaped + ' ').test(said)) return name;
  }
  return '';
}
// The group the person means, when Buddi already has it: by the name said, by the name anywhere in the phrase,
// or by the people named ("between Daniela, Mari, Charito") when exactly one group has them.
function groupMatchingSpeech(draft) {
  const groups = state.groups.filter(group => !isDirectGroup(group));
  if (!groups.length) return null;
  const padded = text => ' ' + spokenWords(text) + ' ', said = padded([draft.transcript, draft.description].join(' ')), asked = spokenWords(draft.groupName);
  if (asked) {
    const match = groups.find(group => spokenWords(group.name) === asked) || groups.find(group => { const name = spokenWords(group.name); return name && (name.includes(asked) || asked.includes(name)); });
    if (match) return match;
  }
  const inPhrase = groups.filter(group => { const name = spokenWords(group.name); return name.length > 2 && said.includes(' ' + name + ' '); }).sort((a, b) => b.name.length - a.name.length)[0];
  if (inPhrase) return inPhrase;
  const names = (draft.participants || []).filter(name => !isSelfName(name)).map(spokenWords).filter(Boolean);
  if (names.length < 2) return null;
  const holding = groups.filter(group => { const members = new Set((group.members || []).map(member => spokenWords(member.display_name))); return names.every(name => members.has(name)); });
  const exact = holding.filter(group => (group.members || []).length === names.length);
  return exact.length === 1 ? exact[0] : holding.length === 1 ? holding[0] : null;
}
// People whose name is in the text. A misheard letter still counts ("Jhon" for "John").
function peopleIn(text, people) {
  const words = spokenWords(text).split(' ');
  const hits = people.filter(person => spokenWords(person.name).split(' ').some((part, index) => (index === 0 || part.length > 3) && part.length > 1 && words.some(word => oneLetterApart(part, word))));
  const whole = hits.filter(person => (' ' + words.join(' ') + ' ').includes(' ' + spokenWords(person.name) + ' '));
  return whole.length ? whole : hits;
}
// How a name sounds, roughly, in Spanish or English: "Jon" and "John" are both "jon".
const nameSound = name => spokenWords(name).split(' ')[0].replace(/ph/g, 'f').replace(/ck|qu|k|q/g, 'k').replace(/c(?=[eiy])|z/g, 's').replace(/ch/g, 'x').replace(/c/g, 'k').replace(/g(?=[eiy])|^y/g, 'j').replace(/h/g, '')
  .replace(/v/g, 'b').replace(/ea/g, 'e').replace(/ee|ie|ey|y$/g, 'i').replace(/(.)\1+/g, '$1');
function soundsLike(heard, people) {
  const sound = nameSound(heard);
  if (sound.length < 3) return [];
  const rank = person => { const other = nameSound(person.name); return other === sound ? 2 : other.length > 2 && oneLetterApart(other, sound) ? 1 : 0; };
  return people.filter(rank).sort((a, b) => rank(b) - rank(a));
}
// "Jon" was John: the correction is kept, so it is asked once.
// A name heard, or typed, that is a saved correction, a nickname you gave someone (state.prefs.aliases, keyed by their name), or the start of exactly one person's name ("Jon" for Jonathan).
const nameAlias = heard => {
  const key = spokenWords(heard), saved = (state.prefs.nameAliases || {})[key];
  if (saved) return saved;
  if (!key) return '';
  const members = state.members.concat(state.directGroup?.members || []).filter(member => member.display_name && !member.is_owner);
  const nick = [...new Set(members.map(member => member.display_name).filter(name => ((state.prefs.aliases || {})[spokenWords(name)] || []).some(alias => spokenWords(alias) === key)))];
  if (nick.length === 1) return nick[0];
  if (key.length >= 3 && !key.includes(' ')) { const starts = [...new Set(members.map(member => member.display_name).filter(name => spokenWords(name).split(' ').some(part => part.length > key.length && part.startsWith(key))))]; if (starts.length === 1) return starts[0]; }
  return '';
};
function rememberAlias(heard, name) {
  const key = spokenWords(heard);
  if (key && key !== spokenWords(name)) savePreferences({ nameAliases:{ ...state.prefs.nameAliases, [key]:name } });
}
// Recognises "Ana paid me what she owes me". Names of the people in Buddi are compared here and never sent to the AI.
function debtPaymentIn(draft) {
  const said = spokenWords((draft.transcript || '') + ' ' + (draft.description || ''));
  const talksOfDebt = /\b(owe|owes|owed|debe|deben|debia|debian|debo|deuda|deudas|debt|settle|settled|paid me back|pay me back|pays me back|paid back|saldar|saldo su)\b/.test(said);
  const declared = draft.transactionType === 'debt_payment';
  if (!declared && !(talksOfDebt && ['income', 'personal_expense', 'unknown'].includes(draft.transactionType) && /\b(pay|pays|paid|pago|pague|payed|settled|cancelo|devolvio|devolvi|transfirio)\b/.test(said))) return null;
  const direction = ['received', 'paid'].includes(draft.debtDirection) ? draft.debtDirection
    : /\b(me|nos) (pago|devolvio|cancelo|transfirio)\b|\b(pay|pays|paid|payed) (me|us)\b/.test(said) ? 'received' : /\b(i|we) (paid|pay|payed)\b|\b(pague|devolvi)\b/.test(said) ? 'paid' : 'unknown';
  const fits = state.friends.filter(friend => direction === 'unknown' || (direction === 'received') === (friend.balance > 0));
  const everyone = state.members.filter(member => member.id && !member.is_owner).map(member => ({ memberId:member.id, name:member.display_name }));
  const heard = draft.counterparty || '', alias = heard && !everyone.some(person => spokenWords(person.name) === spokenWords(heard)) ? nameAlias(heard) : '';
  if (alias && everyone.some(person => person.name === alias)) draft = { ...draft, counterparty:alias };
  const byName = people => { const named = draft.counterparty ? peopleIn(draft.counterparty, people) : []; return named.length ? named : peopleIn(draft.transcript, people); };
  const debts = byName(fits), known = byName(everyone);
  return { direction, debts, person:known[0]?.name || draft.counterparty || '', known:known.length > 0, heard, alike:known.length ? [] : soundsLike(heard, fits), fits, full:draft.fullDebt === true || !(Number(draft.amount) > 0) };
}
// Where money in this currency usually lands (or leaves from) lately. With no recent habit, the account that holds the most.
function usualAccount(currency, incoming) {
  const accounts = state.accounts.filter(account => account.currency === currency);
  if (accounts.length < 2) return accounts.length ? { account:accounts[0], why:'your only ' + currency + ' account' } : null;
  const kinds = incoming ? ['settlement_received', 'income'] : ['settlement_paid', 'personal_expense'], uses = new Map(), now = Date.now();
  for (const tx of state.transactions) {
    const days = (now - Date.parse(tx.date)) / 864e5;
    if (days <= 90 && tx.status !== 'draft' && kinds.includes(tx.kind) && accounts.some(account => account.id === tx.accountId)) uses.set(tx.accountId, (uses.get(tx.accountId) || 0) + Math.pow(0.5, Math.max(0, days) / 30));
  }
  const habit = accounts.filter(account => uses.has(account.id)).sort((a, b) => uses.get(b.id) - uses.get(a.id))[0];
  if (habit) return { account:habit, why:(incoming ? 'where your recent ' + currency + ' payments went' : 'the ' + currency + ' account you use most lately') };
  return { account:[...accounts].sort((a, b) => accountBalance(b) - accountBalance(a))[0], why:'the ' + currency + ' account with the most money' };
}
function clearSettlementVoice() {
  document.getElementById('settlement-voice').classList.add('hidden');
  document.querySelectorAll('#settlement-form .ai-filled').forEach(node => node.classList.remove('ai-filled'));
}
// Opens the payment form filled in. Nothing is saved until the person confirms it.
function openSpokenPayment(friend, draft, full) {
  closeModal();
  openSettlementModal(friend.memberId, friend.currency);
  const notes = [], owed = money(Math.abs(friend.balance), friend.currency), mark = id => document.getElementById(id).closest('label')?.classList.add('ai-filled');
  if (full) notes.push('This is everything ' + (friend.balance > 0 ? friend.name + ' owes you' : 'you owe ' + friend.name) + ': ' + owed + '.');
  else {
    document.getElementById('settlement-amount').value = Number(draft.amount).toFixed(2);
    if (Number(draft.amount) - Math.abs(friend.balance) > 0.001) notes.push('You said ' + money(draft.amount, friend.currency) + ', but the debt is ' + owed + '. Correct the amount.');
    else notes.push('The debt is ' + owed + '.');
  }
  mark('settlement-amount');
  if (/^\d{4}-\d{2}-\d{2}$/.test(draft.date || '')) { document.getElementById('settlement-date').value = draft.date; mark('settlement-date'); }
  const account = namedAccount(draft, state.accounts.filter(item => item.currency === friend.currency));
  if (account) { document.getElementById('settlement-account').value = account.id; mark('settlement-account'); }
  else {
    const other = namedAccount(draft, state.accounts);
    const usual = usualAccount(friend.currency, friend.balance > 0), missing = other ? '' : unknownAccount(draft);
    if (usual) { document.getElementById('settlement-account').value = usual.account.id; mark('settlement-account'); }
    notes.push((other ? other.name + ' is in ' + other.currency + ' and this debt is in ' + friend.currency + '. ' : missing ? 'You said “' + missing + '”, but you have no account with that name in Buddi. ' : '') + (usual ? 'Buddi chose ' + usual.account.name + ', ' + usual.why + '. Change it if needed.' : 'Choose the account.'));
  }
  document.getElementById('settlement-voice-heard').textContent = draft.transcript ? '“' + draft.transcript + '”' : '';
  document.getElementById('settlement-voice-note').textContent = notes.join(' ') + ' It is saved when you press Record payment.';
  document.getElementById('settlement-voice').classList.remove('hidden');
}
// True when the phrase was a debt payment and this took care of it.
function handleSpokenDebt(draft) {
  const found = debtPaymentIn(draft);
  if (!found) return false;
  let choices = found.debts;
  if (isCurrencyCode(draft.currency) && choices.some(friend => friend.currency === draft.currency)) choices = choices.filter(friend => friend.currency === draft.currency);
  if (choices.length === 1) { openSpokenPayment(choices[0], draft, found.full); return true; }
  const box = document.getElementById('voice-choices'), transcript = document.getElementById('voice-transcript');
  let question;
  if (choices.length > 1) question = 'There is more than one balance that fits. Which one was paid? Record them one at a time.';
  else if (found.alike.length) {
    choices = found.alike;
    question = 'Buddi heard “' + found.heard + '”. Did you mean ' + [...new Set(choices.map(friend => friend.name))].join(' or ') + '?';
  } else {
    choices = found.known ? [] : found.fits;
    const nothing = found.direction === 'paid' ? 'You do not owe ' + found.person + ' anything in Buddi.' : found.direction === 'received' ? found.person + ' does not owe you anything in Buddi.' : 'There is no open balance with ' + found.person + ' in Buddi.';
    question = (found.known ? nothing : (found.person ? 'Buddi does not know “' + found.person + '”.' : 'Buddi did not catch the name.') + (choices.length ? ' Who was it?' : ' There are no open balances to pay.')) + (found.known || !choices.length ? ' You can record it another way.' : '');
  }
  setEntryMode('voice');
  setAiState('ask', question);
  document.getElementById('modal-title').textContent = found.direction === 'received' ? 'Record money received' : found.direction === 'paid' ? 'Record a repayment' : 'Record a payment';
  transcript.textContent = draft.transcript ? '“' + draft.transcript + '”' : '';
  transcript.classList.toggle('hidden', !draft.transcript);
  box.innerHTML = '';
  const add = (label, detail, action) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<b>' + esc(label) + '</b>' + (detail ? '<small>' + esc(detail) + '</small>' : '');
    button.addEventListener('click', action);
    box.append(button);
  };
  const addDebt = friend => add(friend.name + ' · ' + money(Math.abs(friend.balance), friend.currency), (friend.balance > 0 ? 'Owes you' : 'You owe') + ' · ' + friend.note, () => {
    if (!found.known && found.heard) rememberAlias(found.heard, friend.name);
    openSpokenPayment(friend, draft, found.full);
  });
  choices.forEach(addDebt);
  const rest = found.alike.length ? found.fits.filter(friend => !choices.includes(friend)) : [];
  if (rest.length) add('Someone else', '', () => { box.innerHTML = ''; setAiState('ask', 'Who was it?'); rest.forEach(addDebt); addOther(); });
  const kind = found.direction === 'paid' ? 'personal_expense' : 'income';
  const addOther = () => add(kind === 'income' ? 'Record it as income' : 'Record it as an expense', '', () => {
    const filled = applyAiDraft({ ...draft, transactionType:kind });
    setAiState('done', 'Filled by AI: ' + filled.join(', ') + '. Check the fields below, then save.');
    setEntryMode('review');
  });
  addOther();
  box.classList.remove('hidden');
  return true;
}
// Dates said out loud, in English or Spanish, worked out from this person's own today. A day without a year is the closest one.
const DATE_MONTHS = { january:1, jan:1, enero:1, ene:1, february:2, feb:2, febrero:2, march:3, marzo:3, april:4, apr:4, abril:4, abr:4, may:5, mayo:5, june:6, jun:6, junio:6, july:7, jul:7, julio:7, august:8, aug:8, agosto:8, september:9, sept:9, sep:9, septiembre:9, setiembre:9, october:10, oct:10, octubre:10, november:11, nov:11, noviembre:11, december:12, dec:12, diciembre:12, dic:12 };
const DATE_WEEKDAYS = { sunday:0, domingo:0, monday:1, lunes:1, tuesday:2, martes:2, wednesday:3, miercoles:3, thursday:4, jueves:4, friday:5, viernes:5, saturday:6, sabado:6 };
const DATE_COUNTS = { un:1, una:1, a:1, an:1, one:1, uno:1, two:2, dos:2, three:3, tres:3, four:4, cuatro:4, five:5, cinco:5, six:6, seis:6, seven:7, siete:7, eight:8, ocho:8, nine:9, nueve:9, ten:10, diez:10 };
const DATE_DAYS = Object.assign({ primero:1, primer:1, first:1, second:2, third:3, fourth:4, fifth:5, sixth:6, seventh:7, eighth:8, ninth:9, tenth:10 },
  Object.fromEntries('uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve treinta'.split(' ').map((word, index) => [word, index + 1])),
  Object.fromEntries('eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ').map((word, index) => [word, index + 11])),
  { 'twenty first':21, 'twenty second':22, 'twenty third':23, 'twenty fourth':24, 'twenty fifth':25, 'twenty sixth':26, 'twenty seventh':27, 'twenty eighth':28, 'twenty ninth':29, thirtieth:30, 'thirty first':31, 'treinta y uno':31 });
function spokenDate(transcript, today = localToday()) {
  // Amounts go first, so "in December $20" is not December 20.
  const plain = String(transcript || '').replace(/(?:us)?\$\s?\d[\d.,]*|\bs\/\.?\s?\d[\d.,]*|\b\d[\d,]*\.\d{1,2}\b|\b\d[\d.,]*\s?(?:dollars?|bucks|cents|d[oó]lares|soles|sol|lucas|usd|pen|%|percent|por ciento)/gi, ' xx ');
  const said = spokenWords(plain), found = [];
  const [year, month, day] = today.split('-').map(Number);
  const iso = (y, m, d) => { const date = new Date(Date.UTC(y, m - 1, d)); return date.getUTCMonth() === (m - 1 + 1200) % 12 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : ''; };
  const back = days => new Date(Date.UTC(year, month - 1, day - days)).toISOString().slice(0, 10);
  const away = date => Math.abs(Date.parse(date) - Date.parse(today));
  const oneOf = list => Object.keys(list).sort((a, b) => b.length - a.length).join('|');
  const number = (text, words) => words[text] || parseInt(text, 10) || 0;
  let rest = said;
  // Each phrase is taken out once read, so "the day before yesterday" is not also "yesterday".
  const take = (pattern, read) => { rest = rest.replace(new RegExp(pattern, 'g'), (...match) => { const date = read(match); if (!date) return match[0]; found.push({ date, at:said.indexOf(match[0].trim()) }); return ' | '; }); };
  const dayWord = '(\\d{1,2}(?: ?(?:st|nd|rd|th|ro|ero|er|o))?|' + oneOf(DATE_DAYS) + ')', monthWord = '(' + oneOf(DATE_MONTHS) + ')', weekday = '(' + oneOf(DATE_WEEKDAYS) + ')', count = '(\\d{1,2}|' + oneOf(DATE_COUNTS) + ')';
  const dated = (d, m, y) => y ? iso(y, m, d) : [year - 1, year, year + 1].map(y => iso(y, m, d)).filter(Boolean).sort((a, b) => away(a) - away(b))[0] || '';
  // 2026-12-16 is one date. 12/16 can only be one date; 3/4 can be two, so it is left for the person to check.
  let unclear = false;
  for (const match of plain.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(\d{1,2})[/](\d{1,2})(?:[/](\d{4}|\d{2}))?\b/g)) {
    let date = '';
    if (match[1]) date = iso(+match[1], +match[2], +match[3]);
    else {
      const a = +match[4], b = +match[5], y = match[6] ? +match[6] + (match[6].length === 2 ? 2000 : 0) : 0;
      if (a >= 1 && b >= 1 && (a === b || a > 12 || b > 12)) date = a > 12 ? dated(a, b, y) : dated(b, a, y);
      else if (match[6]) unclear = true;
    }
    if (date) { found.push({ date, at:match.index }); rest = rest.replace(spokenWords(match[0]), ' | '); }
  }
  take('\\b' + dayWord + ' (?:de |of |del )?(?:mes de )?' + monthWord + '(?: (?:de |del |of )?(20\\d{2}))?\\b', m => dated(number(m[1], DATE_DAYS), DATE_MONTHS[m[2]], +m[3]));
  take('\\b' + monthWord + ' (?:the )?' + dayWord + '(?: (?:de |del |of )?(20\\d{2}))?\\b', m => dated(number(m[2], DATE_DAYS), DATE_MONTHS[m[1]], +m[3]));
  take('\\b(?:the )?day before yesterday\\b|\\banteayer\\b|\\bantes de ayer\\b|\\bantier\\b|\\bantes de anoche\\b|\\banteanoche\\b', () => back(2));
  take('\\byesterday\\b|\\blast night\\b|\\bayer\\b|\\banoche\\b', () => back(1));
  take('\\bhace ' + count + ' (dia|semana|mes)(?:e?s)?\\b|\\b' + count + ' (day|week|month)s? ago\\b', m => {
    const many = number(m[1] || m[3], DATE_COUNTS), unit = m[2] || m[4];
    if (!many) return '';
    if (!/^m/.test(unit)) return back(many * (/^[sw]/.test(unit) ? 7 : 1));
    const first = new Date(Date.UTC(year, month - 1 - many, 1)), last = new Date(Date.UTC(year, month - many, 0)).getUTCDate();
    return iso(first.getUTCFullYear(), first.getUTCMonth() + 1, Math.min(day, last));
  });
  const now = new Date(Date.UTC(year, month - 1, day)).getUTCDay(), since = name => (now - DATE_WEEKDAYS[name] + 7) % 7 || 7;
  // "Saturday of last week" is the one in the calendar week before this one, which starts on Monday.
  const lastWeek = name => back((now + 6) % 7 + 7 - (DATE_WEEKDAYS[name] + 6) % 7);
  take('\\b(?:el |on )?' + weekday + ' (?:de la semana pasada|of last week|last week)\\b', m => lastWeek(m[1]));
  take('\\b(?:el |on )?(?:the )?(?:proximo |next )' + weekday + '\\b|\\b(?:el )?' + weekday + ' (?:que viene|proximo)\\b', m => back(since(m[1] || m[2]) - 7 || -7));
  take('\\bel ' + weekday + ' antepasado\\b|\\bthe ' + weekday + ' before last\\b', m => back(since(m[1] || m[2]) + 7));
  take('(?:\\b(?:el|este|del)(?: dia)?(?: ultimo| pasado)?|\\bultimo|\\bpasado|\\b(?:on|this|from)(?: the)?(?: last| past| previous)?|\\b(?:last|past|previous)|^(?:(?:ok|okay|so|hey|bueno|ya) )*) ?' + weekday + '(?! s\\b)(?: pasado)?\\b|(?<!\\b(?:black|cyber|good|holy|taco) )\\b' + weekday + '(?= (?:i|we|night|morning|afternoon|evening|pasado)\\b|$)', m => back(since(m[1] || m[2])));
  take('\\b(?:today|tonight|hoy|esta (?:manana|tarde|noche)|this (?:morning|afternoon|evening))\\b', () => today);
  take('\\btomorrow\\b|(?<!\\b(?:la|esta|de|en|una) )\\bmanana\\b', () => back(-1));
  // "El 16", "on the 16th": the last one that has already come.
  const lately = d => { for (let step = 0; step < 3; step++) { const date = iso(year, month - step, d); if (date && date <= today) return date; } return ''; };
  take('\\b(?:el(?: dia)?|del dia) ' + dayWord + '(?= *(?:\\||$)| (?:gaste|pague|compre|fui|fue|hice|me|le|les|nos|transferi|pase|recibi|cobre|en|a|al|por|con|y|del mes|de este mes)\\b)', m => lately(number(m[1], DATE_DAYS)));
  take('\\b(?:on|from) the (\\d{1,2} ?(?:st|nd|rd|th)|' + oneOf(DATE_DAYS) + ')\\b(?! (?:of|floor|time|street|st|ave|avenue)\\b)', m => lately(number(m[1], DATE_DAYS)));
  const dates = [...new Set(found.sort((a, b) => a.at - b.at).map(item => item.date))];
  if (!dates.length) unclear = unclear || new RegExp('\\b(?:last week|semana pasada|weekend|fin de semana|the other day|el otro dia|(?:el|last|on) ' + weekday + ')\\b').test(rest);
  return { date:dates[0] || '', several:dates.length > 1, unclear, dates };
}
const longDate = date => new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday:'long', month:'short', day:'numeric', ...(date.slice(0, 4) === localToday().slice(0, 4) ? {} : { year:'numeric' }) });
// What was said wins over the AI's date. When neither is clear, say so instead of leaving today in silence.
function dateFromSpeech(draft) {
  const spoken = spokenDate(draft.transcript), given = /^\d{4}-\d{2}-\d{2}$/.test(draft.date || '') ? draft.date : '';
  const date = spoken.several && spoken.dates.includes(given) ? given : spoken.date || given;
  const note = spoken.several ? 'You said more than one date. Buddi used ' + longDate(date) + '. ' : date && date !== localToday() ? 'Date: ' + longDate(date) + '. ' : !date && spoken.unclear ? 'Buddi did not catch the date and left today. Please check it. ' : '';
  return { ...draft, date, dateNote:note };
}

// "I moved all the money in BCP": the balance is worked out here, from the records in Buddi, and never sent to the AI.
const SPEECH_FILLER = /\b(um+|uh+|eh+|ehh|mm+|hmm+|este|pues|bueno|o sea|like|you know|i mean|well)\b/g;
function saysWholeBalance(transcript, transfer) {
  const said = spokenWords(transcript).replace(SPEECH_FILLER, ' ').replace(/\s+/g, ' ').trim();
  if (balanceShare(transcript)) return false;
  if (/\b(casi todo|casi toda|todo menos|toda menos|todo excepto|todo salvo|menos|excepto|mitad|parte|almost all|almost everything|nearly all|all but|everything but|except|half|part of)\b/.test(said)) return false;
  if (/\btod[oa]s? (?:(?:el|la|los|las|mi|mis) )?(?:saldo|dinero|plata|balance|monto|fondos|efectivo|soles|dolares)\b/.test(said)) return true;
  if (/\btodo lo que (?:(?:me|yo) )?(?:tengo|tenia|hay|habia|queda|quedaba|quedo)\b/.test(said)) return true;
  if (/\b(?:saldo|balance) (?:completo|total|entero)\b|\b(?:whole|entire|full|total) balance\b/.test(said)) return true;
  if (/\ball (?:of )?(?:(?:the|my) )?(?:money|balance|funds|cash|soles|dollars)\b|\b(?:everything|all) (?:that )?(?:i have|i had|is left|was left|there is|there was)\b/.test(said)) return true;
  if (/\b(?:el|the) (?:total|monto total|total amount)\b|\btodo lo que (?:hay|tengo|tiene)\b|\b(?:all|everything) (?:i|that i) (?:have|had|got)\b|\b(?:todo|toda|completo|completa|entero|entera|everything|entire|whole|complete)\b(?! menos)/.test(said) && transfer && !/\d/.test(said)) return true;
  return transfer && /\btodo(?= (?:de|desde|del|a|al|en|hoy|ayer)\b|$)|\beverything(?= (?:from|in|to|out|today|yesterday)\b|$)|\ball of it\b|\b(?:vacie|vaciar|vacio|emptied|empty)\b/.test(said);
}
// "Half of it", "a third", "25%": a part of what the account has, worked out here from the records in Buddi.
const NUMBER_WORDS = { ten:10, twenty:20, 'twenty five':25, thirty:30, forty:40, fifty:50, sixty:60, seventy:70, 'seventy five':75, eighty:80, ninety:90, 'one hundred':100, diez:10, veinte:20, 'veinticinco':25, treinta:30, cuarenta:40, cincuenta:50, sesenta:60, setenta:70, 'setenta y cinco':75, ochenta:80, noventa:90, cien:100 };
function balanceShare(transcript) {
  const raw = String(transcript || ''), said = spokenWords(raw).replace(SPEECH_FILLER, ' ').replace(/\s+/g, ' ').trim();
  const digits = /(\d+(?:[.,]\d+)?)\s*(?:%|percent|per cent|por ?ciento)/i.exec(raw);
  if (digits) { const value = Number(digits[1].replace(',', '.')); if (value > 0 && value < 100) return { fraction:value / 100, words:value + '%' }; }
  const spelled = new RegExp('\\b(' + Object.keys(NUMBER_WORDS).sort((a, b) => b.length - a.length).join('|') + ') (?:percent|per cent|por ciento)\\b').exec(said);
  if (spelled) return { fraction:NUMBER_WORDS[spelled[1]] / 100, words:NUMBER_WORDS[spelled[1]] + '%' };
  const parts = [[/\b(?:two thirds|dos tercios|dos terceras partes)\b/, 2 / 3, 'two thirds'], [/\b(?:three quarters|three fourths|tres cuartos|tres cuartas partes)\b/, 3 / 4, 'three quarters'], [/\b(?:half|la mitad|mitad|medio)\b/, 1 / 2, 'half'], [/\b(?:a third|one third|un tercio|la tercera parte|tercera parte)\b/, 1 / 3, 'a third'], [/\b(?:a quarter|one quarter|a fourth|un cuarto|la cuarta parte|cuarta parte)\b/, 1 / 4, 'a quarter'], [/\b(?:a fifth|one fifth|un quinto|la quinta parte)\b/, 1 / 5, 'a fifth']];
  for (const [pattern, fraction, words] of parts) if (pattern.test(said)) return { fraction, words };
  return null;
}
let wholeBalance = null; // { accountId, amount } while the amount is still the one Buddi put
function fillWholeBalance(draft, account, filled) {
  wholeBalance = null;
  const part = balanceShare(draft.transcript), whole = !part && saysWholeBalance(draft.transcript, draft.transactionType === 'transfer');
  // The AI sometimes takes "50%" for an amount of 50: with a part or all of a balance said, an amount is only believed when it is not that.
  const guessed = Number(draft.amount) > 0 && part && Math.abs(Number(draft.amount) - part.fraction * 100) < 0.005;
  if ((Number(draft.amount) > 0 && !guessed) || (!part && !whole)) return '';
  const fraction = part ? part.fraction : 1, what = part ? part.words + ' of what ' : 'everything ';
  if (!account) return 'You said ' + (part ? part.words + ' of it' : 'all of it') + '. Choose the account it left and write the amount. ';
  const amount = Math.round(accountBalance(account) * fraction * 100) / 100;
  if (!(amount > 0)) return account.name + ' has ' + money(accountBalance(account), account.currency) + ' in Buddi, so there is no balance to use. Write the amount yourself. ';
  fillByAi('amount', amount.toFixed(2), filled, 'amount');
  wholeBalance = { accountId:account.id, amount:amount.toFixed(2), fraction };
  return 'The amount is ' + what + account.name + ' has in Buddi now, ' + money(amount, account.currency) + '. ';
}
function applyAiDraft(draft) {
  let from = wholeBalance = null;
  // A name that sounds exactly like someone already in Buddi is that person, not a new one.
  const people = state.members.map(member => ({ name:member.display_name }));
  const same = name => !name || people.some(person => spokenWords(person.name) === spokenWords(name)) ? name : nameAlias(name) || (new Set(soundsLike(name, people).filter(person => nameSound(person.name) === nameSound(name)).map(person => person.name)).size === 1 ? soundsLike(name, people)[0].name : name);
  draft = { ...draft, participants:(draft.participants || []).map(same), payerName:same(draft.payerName) };
  const filled = [];
  document.querySelectorAll('.ai-filled').forEach(node => node.classList.remove('ai-filled'));
  // While a saved record is open, audio can only move it between the types it may change to.
  const open = state.transactions.find(tx => tx.id === state.editingTransactionId);
  if (open && draft.transactionType !== typeOf(open) && ![typeOf(open), draft.transactionType].every(kind => CHANGEABLE_TYPES.includes(kind))) draft.transactionType = typeOf(open);
  if (['personal_expense', 'income', 'transfer', 'balance_adjustment', 'shared_expense'].includes(draft.transactionType)) {
    setKind(draft.transactionType);
    fillByAi('entry-kind', draft.transactionType, filled, 'type');
  }
  if (draft.description) fillByAi('description', draft.description, filled, 'description');
  if (Number(draft.amount) > 0) fillByAi('amount', draft.amount, filled, 'amount');
  if (/^\d{4}-\d{2}-\d{2}$/.test(draft.date || '')) fillByAi('date', draft.date, filled, 'date');
  const category = [...document.getElementById('category').options].find(option => option.value === draft.category || option.text === draft.category);
  if (category) fillByAi('category', category.value, filled, 'category');
  if (draft.transactionType === 'income') {
    // "BCP salary" is the source Salary, said with the name of the place. An existing source named inside the words wins over a new one.
    const said = String(draft.incomeSource || '').trim(), key = text => spokenWords(text), names = categoryNames('income');
    const inside = text => names.filter(name => (' ' + key(text) + ' ').includes(' ' + key(name) + ' ')).sort((a, b) => b.length - a.length)[0];
    const known = said ? names.find(name => key(name) === key(said)) || inside(said) : '';
    const spokenSource = known || (said ? '' : inside(draft.transcript || ''));
    const source = spokenSource || said;
    // The source word is not repeated in the note: "BCP salary" becomes the note "BCP".
    if (known || spokenSource) {
      const rest = String(draft.description || '').split(/\s+/).filter(word => key(word) !== key(known || spokenSource)).join(' ').trim();
      if (rest && rest !== draft.description) fillByAi('description', rest, filled, 'description');
    }
    if (source) { refreshIncomeCategoryOptions(source); fillByAi('income-category', source, filled, 'income source'); }
  }

  if (draft.transactionType !== 'transfer') {
    const known = isCurrencyCode(draft.currency);
    const options = [...document.getElementById('account').options].map(option => accountFor(option.value)).filter(account => account && (!known || account.currency === draft.currency));
    const named = namedAccount(draft, options);
    const current = accountFor(document.getElementById('account').value);
    const usual = !named && known && draft.transactionType === 'income' ? usualAccount(draft.currency, true)?.account : null;
    const chosen = named || usual || (!known || current?.currency === draft.currency ? null : options[0]);
    if (chosen) fillByAi('account', chosen.id, filled, 'account');
    from = named;
  }
  if (draft.transactionType === 'transfer') {
    const only = (hint, accounts) => hint ? namedAccount({ sourceAccountHint:hint, transcript:draft.transcript }, accounts) : null, spoken = isCurrencyCode(draft.currency) ? state.accounts.filter(account => account.currency === draft.currency) : state.accounts;
    const source = only(draft.sourceAccountHint, spoken) || only(draft.sourceAccountHint, state.accounts);
    if (source) fillByAi('source-account', source.id, filled, 'from account');
    from = source;
    updateTransferDestinationOptions();
    const targets = [...document.getElementById('destination-account').options].map(option => accountFor(option.value)).filter(Boolean), sameMoney = targets.filter(account => account.currency === accountFor(document.getElementById('source-account').value)?.currency);
    const destination = only(draft.destinationAccountHint, sameMoney) || only(draft.destinationAccountHint, targets);
    if (destination) fillByAi('destination-account', destination.id, filled, 'to account');
  }
  filled.note = ['transfer', 'personal_expense'].includes(draft.transactionType) ? fillWholeBalance(draft, from, filled) : '';
  if (draft.transactionType === 'balance_adjustment' && ['increase', 'decrease'].includes(draft.adjustmentDirection)) fillByAi('adjustment-direction', draft.adjustmentDirection, filled, 'direction');
  if (draft.transactionType === 'shared_expense') {
    // "Me" is never a person to add, and a named payer who is not the speaker is always someone else.
    let people = (draft.participants || []).filter(name => !isSelfName(name));
    // The words win over a contradictory answer: "Sam pagó" means Sam paid, even if the AI said "you" or did not say.
    const payerName = (isSelfName(draft.payerName) ? '' : String(draft.payerName || '').trim()) || payerNamedInSpeech(draft, people);
    const someoneElsePaid = draft.payer === 'someone_else' || Boolean(payerName);
    if (someoneElsePaid && payerName && !people.some(name => spokenWords(name) === spokenWords(payerName))) people = people.concat(payerName);
    draft.participants = people;
    const group = groupMatchingSpeech(draft);
    if (group) draft.groupName = group.name;
    const mode = document.querySelector('[data-share-mode="' + (draft.groupName ? 'group' : 'person') + '"]');
    mode?.click();
    if (draft.groupName) {
      fillByAi('group-name', draft.groupName, filled, 'group');
      // A group the app knows brings its own people; the voice only adds the ones it named.
      const members = group ? group.members.map(member => member.display_name) : [];
      const everyone = [...new Map(members.concat(people).map(name => [name.toLowerCase(), name])).values()].filter(name => !isSelfName(name));
      if (everyone.length) fillByAi('friends', everyone.join(', '), filled, 'people');
    } else if (people.length) {
      fillByAi(mode ? 'share-person' : 'friends', people.join(', '), filled, 'people');
    }
    if (someoneElsePaid) {
      fillByAi('shared-payer', 'someone-else', filled, 'who paid');
      if (payerName) fillByAi('payer-name', payerName, filled, 'who paid');
    } else if (draft.payer === 'you') fillByAi('shared-payer', 'you', filled);
    draft.payer = someoneElsePaid ? 'someone_else' : draft.payer; draft.payerName = payerName;
    syncPayerFields();
    if (draft.payer === 'someone_else' && isCurrencyCode(draft.currency) && [...document.getElementById('shared-currency').options].some(option => option.value === draft.currency)) fillByAi('shared-currency', draft.currency, filled, 'currency');
    const spoken = spokenSplit(draft);
    if (spoken) {
      state.split = spoken;
      document.getElementById('split-table').dataset.signature = '';
      filled.push('how to split');
      state.myShareEdited = true;
    } else if (Number(draft.ownerShare) > 0) {
      resetSplit();
      fillByAi('my-share', draft.ownerShare, filled, 'your share');
      state.myShareEdited = true;
    } else { resetSplit(); state.myShareEdited = false; }
    updateSplitPreview();
  }
  return filled;
}

// The spoken division becomes the same table that is filled in by hand. Whatever is unclear is asked, not guessed.
function spokenSplit(draft) {
  if (!BuddiSplit.MODES.includes(draft.splitMode) || draft.splitMode === 'equal' || !Array.isArray(draft.splitEntries) || draft.splitEntries.length < 2) return null;
  const values = {};
  for (const entry of draft.splitEntries) {
    const key = entry.isYou ? '' : splitKey(entry.name || '');
    if (key === undefined || (!entry.isYou && !key)) continue;
    values[key] = { value:entry.value > 0 ? String(entry.value) : '', joins:Boolean(entry.joinsRest) };
  }
  const named = participantNames().map(splitKey);
  const missing = Object.keys(values).filter(key => key && !named.includes(key));
  let question = draft.splitQuestion || '';
  if (missing.length) question = (question ? question + ' ' : '') + 'Add ' + missing.join(', ') + ' to the people sharing, so they appear in the table.';
  return { mode:draft.splitMode, values, question };
}

async function requestAiDraft(payload) {
  const run = ++voiceCapture.run;
  setAiState('analyzing', 'AI is reading your audio and picking the fields.');
  try {
    let waiting;
    const result = await Promise.race([
      db.functions.invoke('parse-transaction', { body: { ...payload, today: localToday(), sources: categoryNames('income'), lessons: (state.prefs.aiLessons || []).slice(-20).map(({ said, field, ai, user }) => ({ said, field, ai, user })) } }),
      new Promise((_, reject) => { waiting = setTimeout(() => reject(new Error('The AI took more than ' + AI_WAIT_SECONDS + ' seconds to answer.')), AI_WAIT_SECONDS * 1000); }),
    ]).finally(() => clearTimeout(waiting));
    if (result.error) {
      let message = result.error.message || 'Could not prepare a draft.';
      try { message = (await result.error.context.json()).error || message; } catch {}
      throw new Error(message);
    }
    if (run !== voiceCapture.run) return;
    if (!result.data?.draft) throw new Error('No draft was returned.');
    const draft = dateFromSpeech(result.data.draft);
    if (handleSpokenDebt(draft)) return;
    const filled = applyAiDraft(draft);
    const missing = unknownAccount(draft), picked = accountFor(document.getElementById('account').value);
    const question = (missing ? 'You said “' + missing + '”, but you have no account with that name in Buddi. ' + (picked && draft.transactionType !== 'transfer' ? 'Buddi chose ' + picked.name + ' instead. ' : '') : '') + (draft.dateNote || '') + (filled.note || '') + (draft.clarifyingQuestion && !(draft.date && /\b(date|when|fecha|cu[aá]ndo)\b/i.test(draft.clarifyingQuestion)) && !(filled.note && /amount|how much|monto|cu[aá]nto/i.test(draft.clarifyingQuestion)) ? draft.clarifyingQuestion + ' ' : '');
    if (!filled.length) { setAiState('error', question + 'AI could not fill any field. Tap the mic to try again, or fill it by hand.'); return; }
    setAiState('done', 'Filled by AI: ' + filled.join(', ') + '. ' + question + 'Check the fields below, then save.');
    const transcript = document.getElementById('voice-transcript');
    transcript.textContent = draft.transcript ? '“' + draft.transcript + '”' : '';
    transcript.classList.toggle('hidden', !draft.transcript);
    setEntryMode('review');
  } catch (error) {
    if (run === voiceCapture.run) setAiState('error', (error.message || 'Could not prepare a draft.') + ' Tap the mic to try again, or fill it by hand.');
  }
}

// Stop listening and send what was heard. Safe to call twice, and it does not depend on the browser answering:
// on an iPhone the recorder can stay silent after the page was in the background, so a short guard finishes the work itself.
function stopVoiceRecording() {
  const recorder = voiceCapture.recorder;
  if (!recorder) return;
  clearInterval(voiceCapture.timer);
  setAiState('analyzing', 'Reading your audio…');
  voiceCapture.analyzingSince = Date.now();
  const finish = voiceCapture.finish;
  voiceCapture.stopGuard = setTimeout(() => finish?.(), 1200);
  try { if (recorder.state === 'recording') { recorder.requestData?.(); recorder.stop(); } else finish?.(); }
  catch { finish?.(); }
}

async function toggleVoiceRecording() {
  if (voiceCapture.recorder) { stopVoiceRecording(); return; }
  setEntryMode('voice');
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setAiState('error', 'This browser cannot record audio. Fill it by hand.'); return; }
  const run = ++voiceCapture.run;
  setAiState('waiting', 'Allow the microphone if the browser asks.');
  voiceCapture.waitingSince = Date.now();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio:true }); }
  catch { if (run === voiceCapture.run) setAiState('error', 'Buddi cannot use the microphone. Allow it in the browser’s address bar and try again.'); return; }
  if (run !== voiceCapture.run) { stream.getTracks().forEach(track => track.stop()); return; }
  const chunks = [];
  // Speech needs little: a low bit rate makes the audio several times smaller, so it uploads and is read faster.
  let recorder;
  try { recorder = new MediaRecorder(stream, { audioBitsPerSecond:32000 }); } catch { recorder = new MediaRecorder(stream); }
  Object.assign(voiceCapture, { recorder, stream, seconds:0, startedAt:Date.now() });
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  let finished = false;
  const finish = async () => {
    if (finished) return;
    finished = true;
    if (run !== voiceCapture.run) return;
    const seconds = Math.round((Date.now() - voiceCapture.startedAt) / 1000);
    releaseMicrophone();
    setAiState('analyzing', 'Reading your audio…');
    voiceCapture.analyzingSince = Date.now();
    const blob = new Blob(chunks, { type:recorder.mimeType || 'audio/mp4' });
    if (!blob.size) { setAiState('error', 'Nothing was recorded. Tap the mic to try again.'); return; }
    let audio;
    try { audio = await blobToBase64(blob); } catch { setAiState('error', 'Could not read the recording. Tap the mic to try again.'); return; }
    if (run !== voiceCapture.run) return;
    const type = (recorder.mimeType || 'audio/webm').split(';')[0];
    requestAiDraft({ audio, mimeType: type === 'audio/mp4' ? 'audio/m4a' : type, seconds });
  };
  voiceCapture.finish = finish;
  recorder.onstop = finish;
  // The microphone can be taken away (a call, another app, a locked phone): finish with what was heard.
  stream.getTracks().forEach(track => { track.onended = () => { if (voiceCapture.recorder === recorder) stopVoiceRecording(); }; });
  recorder.start(1000);
  const tick = () => setAiState('listening', voiceCapture.seconds + 's. Tap the square when you finish.');
  voiceCapture.seconds = 0;
  tick();
  voiceCapture.timer = setInterval(() => {
    voiceCapture.seconds = Math.round((Date.now() - voiceCapture.startedAt) / 1000);
    if (voiceCapture.seconds >= AI_MAX_SECONDS) stopVoiceRecording(); else tick();
  }, 500);
}

// Leaving the page (another app, a locked phone) must never leave Buddi half-recording. iOS pauses the recorder and the
// timers, so on the way out the audio heard so far is kept, and on the way back anything stuck is freed.
function voiceAway() { if (voiceCapture.recorder && document.querySelector('.voice-entry')?.dataset.state === 'listening') stopVoiceRecording(); }
function voiceBack() {
  const box = document.querySelector('.voice-entry'), now = Date.now();
  if (!box) return;
  const stateName = box.dataset.state;
  if (voiceCapture.recorder) {
    const dead = voiceCapture.recorder.state !== 'recording' || !voiceCapture.stream?.getTracks().some(track => track.readyState === 'live');
    if (dead || stateName === 'analyzing') voiceCapture.finish?.();
  } else if (stateName === 'waiting') {
    voiceCapture.run += 1;
    setAiState('idle', 'Tap the mic and say what you spent.');
  } else if (stateName === 'analyzing' && now - (voiceCapture.analyzingSince || now) > AI_WAIT_SECONDS * 1000) {
    voiceCapture.run += 1;
    setAiState('error', 'The connection was interrupted. Tap the mic to try again.');
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') voiceAway(); else voiceBack(); });
window.addEventListener('pagehide', voiceAway);
window.addEventListener('pageshow', voiceBack);

// Another account chosen after "all of it": the amount follows, unless the person already changed it.
for (const id of ['source-account', 'account']) document.getElementById(id).addEventListener('change', event => {
  const field = document.getElementById('amount'), kind = document.getElementById('entry-kind').value;
  if (!wholeBalance || field.value !== wholeBalance.amount || (kind === 'transfer') !== (id === 'source-account')) return;
  const account = accountFor(event.target.value);
  if (!account || account.id === wholeBalance.accountId) return;
  const fraction = wholeBalance.fraction || 1, amount = Math.max(0, Math.round(accountBalance(account) * fraction * 100) / 100);
  field.value = amount ? amount.toFixed(2) : '';
  field.dispatchEvent(new Event('input', { bubbles:true }));
  wholeBalance = amount ? { accountId:account.id, amount:amount.toFixed(2), fraction } : null;
  setAiState('done', amount ? 'The amount is now ' + (fraction < 1 ? 'that part of what ' : 'everything ') + account.name + ' has in Buddi, ' + money(amount, account.currency) + '. Check the fields below, then save.' : account.name + ' has no balance to use in Buddi. Write the amount yourself.');
});
document.getElementById('choose-voice').addEventListener('click', toggleVoiceRecording);
document.getElementById('entry-to-voice').addEventListener('click', toggleVoiceRecording);
for (const id of ['choose-manual', 'voice-to-manual']) document.getElementById(id).addEventListener('click', () => {
  resetVoiceCapture();
  setEntryMode('manual');
  document.getElementById('description').focus();
});
document.getElementById('voice-button').addEventListener('click', toggleVoiceRecording);
// A field the person edits is no longer "filled by AI".
for (const type of ['input', 'change']) document.getElementById('expense-form').addEventListener(type, event => { if (event.isTrusted) event.target.closest('.ai-filled')?.classList.remove('ai-filled'); });

(async function initialize() {
  showAuth();
  setAuthStep('email');
  if (window.buddiIsLocal) {
    document.getElementById('auth-eyebrow').textContent = 'LOCAL DEVELOPMENT';
    document.getElementById('auth-footnote').textContent = 'Local only. No email leaves your computer.';
    document.getElementById('data-location').textContent = 'Local development · Data saved in your local Supabase database';
  }
  if (!db) {
    document.getElementById('auth-submit').disabled = true;
    showAuthError('Buddi is not connected online yet. For now it only works on the owner’s computer.');
    return;
  }
  try {
    const result = await db.auth.getSession();
    if (result.error) throw result.error;
    if (result.data.session) await openWorkspace(result.data.session);
  } catch (error) {
    showAuthError((window.buddiIsLocal ? 'Supabase local is unavailable. Start it with “supabase start” and refresh. ' : 'Buddi could not connect. Check your internet and refresh. ') + (error.message || ''));
  }
})();
