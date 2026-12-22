const db = window.buddiSupabase;
const state = { user: null, accounts: [], groups: [], members: [], transactions: [], attachments: [], budgets: [], editingBudgetId: null, editingAccountId: null, editingTransactionId: null, editingSettlementId: null, friends: [], pendingReceipt: null, receiptPreviewUrl: null, entryKind: 'personal_expense', spendCurrency: null, myShareEdited: false, settlementMemberId: null, settlementCurrency: null, authStep: 'email', onboardingCompleted: false, onboardingStep: 0, onboardingFinishing: false };
let installPrompt = null;
const categories = [
  { name: 'Groceries', color: '#D4F038', icon: '🛒' }, { name: 'Eating Out', color: '#121417', icon: '🍽' },
  { name: 'Transport', color: '#64748B', icon: '↗' }, { name: 'House', color: '#AEB6C1', icon: '⌂' },
  { name: 'Fun', color: '#3E4654', icon: '✳' }, { name: 'Life style', color: '#D5DAE0', icon: '•' },
  { name: 'Utilities', color: '#8A94A3', icon: '⌁' }, { name: 'Other expense', color: '#E6E9ED', icon: '•' }
];
let xlsxLoadPromise = null;
let historyPreviewContext = null;
let collapsedAccountGroups = new Set();
let activeAccountDrag = null;
let touchAccountDrag = null;
try { collapsedAccountGroups = new Set(JSON.parse(localStorage.getItem('buddi-collapsed-account-groups') || '[]')); } catch {}
const money = (amount, currency = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.round((Number(amount) || 0) * 100) / 100 || 0);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const dateLabel = value => new Date(String(value).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric' });
const monthKey = value => String(value).slice(0, 7);
const currentMonth = new Date().toISOString().slice(0, 7);
const accountFor = id => state.accounts.find(account => account.id === id);
const groupFor = id => state.groups.find(group => group.id === id);
const memberFor = id => state.members.find(member => member.id === id);
const splitCents = (amount, count) => { const cents = Math.max(0, Math.round(Number(amount) * 100)); const base = Math.floor(cents / count); const rem = cents % count; return Array.from({ length:count }, (_, i) => (base + (i < rem ? 1 : 0)) / 100); };
const participantNames = () => { const seen = new Set(); return document.getElementById('friends').value.split(',').map(v => v.trim()).filter(v => { const k = v.toLowerCase(); if (!v || seen.has(k)) return false; seen.add(k); return true; }); };

function setBusy(button, busy, label) { button.disabled = busy; if (label) button.innerHTML = busy ? 'Please wait…' : label; }
function showAuthError(message) { const box = document.getElementById('auth-error'); box.textContent = message; box.classList.remove('hidden'); }
function showAuth() { document.getElementById('app-shell').classList.add('hidden'); document.getElementById('auth-gate').classList.remove('hidden'); }
function setAuthStep(step) {
  state.authStep = step;
  const codeStep = step === 'code';
  document.getElementById('auth-title').textContent = codeStep ? 'Check your local inbox' : 'Sign in to your space';
  document.getElementById('auth-description').textContent = codeStep ? 'Enter the one-time code sent to ' + document.getElementById('auth-email').value.trim() + '.' : 'Enter your email. We’ll send a one-time code to the local inbox.';
  document.getElementById('auth-email-field').classList.toggle('hidden', codeStep);
  document.getElementById('auth-code-field').classList.toggle('hidden', !codeStep);
  document.getElementById('auth-code').required = codeStep;
  document.getElementById('mailpit-link').classList.toggle('hidden', !codeStep);
  document.getElementById('auth-submit').innerHTML = codeStep ? 'Verify code <span>→</span>' : 'Send sign-in code <span>→</span>';
  document.getElementById('auth-error').classList.add('hidden');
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
  } catch (error) { showAuthError(error.message || 'Could not sign in. Try again.'); }
  finally { setBusy(button, false, original); }
}

async function openWorkspace(session) {
  document.getElementById('auth-gate').classList.add('hidden');
  document.getElementById('app-shell').classList.add('hidden');
  state.user = session.user;
  try {
    const profile = await db.from('profiles').upsert({ id:session.user.id, locale:navigator.language?.slice(0, 2) || 'en', default_currency:'USD' }, { onConflict:'id', ignoreDuplicates:true });
    if (profile.error) throw profile.error;
    const profileResult = await db.from('profiles').select('onboarding_completed_at').eq('id', session.user.id).single();
    if (profileResult.error) throw profileResult.error;
    state.onboardingCompleted = Boolean(profileResult.data.onboarding_completed_at);
    await loadWorkspaceData();
    if (state.onboardingCompleted && !state.accounts.length) {
      await ensureStarterAccount();
      await loadWorkspaceData();
    }
    const name = (session.user.email || 'Buddi owner').split('@')[0].replace(/[._-]+/g, ' ').trim() || 'Buddi owner';
    const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'B';
    document.getElementById('owner-name').textContent = name.split(' ')[0];
    document.getElementById('profile-name').textContent = name;
    document.getElementById('profile-avatar').textContent = initials;
    document.getElementById('top-avatar').textContent = initials;
    document.querySelector('.workspace-avatar').textContent = initials.charAt(0) || 'B';
    document.querySelector('.workspace-name strong').textContent = name + "'s space";
    renderAll();
    document.getElementById('app-shell').classList.remove('hidden');
    if (!state.onboardingCompleted) openSetup(0);
  } catch (error) {
    showAuth();
    showAuthError('Could not load your local workspace: ' + (error.message || error));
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
    db.from('accounts').select('*').eq('is_active', true).order('created_at'),
    db.from('groups').select('*').order('created_at', { ascending:false }),
    db.from('group_members').select('*').order('created_at'),
    selectAll(() => db.from('transactions').select('*').or('status.eq.posted,and(status.eq.draft,capture_source.eq.import)').order('occurred_at', { ascending:false }).order('id')),
    selectAll(() => db.from('transaction_splits').select('*').order('id')),
    db.from('attachments').select('id, transaction_id, storage_path, mime_type'),
    db.from('budgets').select('*').order('category')
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [accounts, groups, members, transactions, splits, attachments, budgets] = results.map(result => result.data);
  state.accounts = accounts;
  state.attachments = attachments;
  state.budgets = budgets;
  state.members = members;
  state.groups = groups.map(group => Object.assign({}, group, { members:members.filter(member => member.group_id === group.id) }));
  const splitMap = new Map();
  for (const split of splits) { const rows = splitMap.get(split.transaction_id) || []; rows.push(split); splitMap.set(split.transaction_id, rows); }
  state.transactions = transactions.map(row => {
    const own = accountFor(row.account_id);
    const group = groupFor(row.group_id);
    const payer = memberFor(row.payer_member_id);
    const txSplits = splitMap.get(row.id) || [];
    const ownerSplit = txSplits.find(split => split.is_owner);
    return {
      id:row.id, title:row.description, category:row.category || '', account:own?.name || '', accountId:row.account_id, status:row.status,
      currency:row.currency, date:String(row.occurred_at).slice(0, 10), amount:Number(row.amount), usdAmount:row.usd_amount_snapshot === null || row.usd_amount_snapshot === undefined ? null : Number(row.usd_amount_snapshot),
      kind:row.type === 'shared_expense' ? 'shared' : row.type, mine:Number(ownerSplit?.share_amount ?? (row.status === 'draft' ? 0 : row.amount)),
      sourceAccountId:row.source_account_id, sourceAccount:accountFor(row.source_account_id)?.name || '',
      destinationAccountId:row.destination_account_id, destinationAccount:accountFor(row.destination_account_id)?.name || '',
      destinationAmount:Number(row.destination_amount ?? row.amount), destinationCurrency:row.destination_currency || row.currency, adjustmentDirection:row.adjustment_direction,
      friends:txSplits.filter(split => !split.is_owner).map(split => memberFor(split.group_member_id)?.display_name).filter(Boolean).concat(row.status === 'draft' && payer ? [payer.display_name] : []),
      groupName:group?.name || '', payerName:payer?.display_name || 'You', payerMemberId:row.payer_member_id,
      counterpartyMemberId:row.counterparty_member_id, counterpartyName:memberFor(row.counterparty_member_id)?.display_name || '',
      groupId:row.group_id, splits:txSplits.filter(split => !split.is_owner),
      receiptPath:attachments.find(attachment => attachment.transaction_id === row.id)?.storage_path || ''
    };
  });
  calculateFriendBalances();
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
      initial:friend.name.charAt(0).toUpperCase(), color:memberColor(friend.memberId), note:(group?.name || 'Shared expenses') + ' · ' + friend.currency,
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

function accountBalance(account) {
  let balance = Number(account.opening_balance || 0);
  for (const tx of state.transactions) {
    if (tx.status === 'draft') continue;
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

// Approximate USD value of an account, using each movement's stored USD snapshot (never a current exchange rate).
// complete is false when a non-USD movement or opening balance has no snapshot, so the total is only partial.
function accountUsdBalance(account) {
  let complete = true;
  const opening = Number(account.opening_balance || 0);
  let value = account.currency === 'USD' ? opening : 0;
  if (account.currency !== 'USD' && opening) complete = false;
  const usdOf = tx => {
    if (tx.currency === 'USD') return tx.amount;
    if (tx.usdAmount === null || tx.usdAmount === undefined) { complete = false; return 0; }
    return tx.usdAmount;
  };
  for (const tx of state.transactions) {
    if (tx.status === 'draft') continue;
    if (tx.kind === 'transfer') {
      if (tx.sourceAccountId === account.id) value -= usdOf(tx);
      if (tx.destinationAccountId === account.id) value += tx.destinationCurrency === 'USD' ? tx.destinationAmount : usdOf(tx);
      continue;
    }
    if (tx.accountId !== account.id) continue;
    if (tx.kind === 'settlement_received' || tx.kind === 'income' || tx.kind === 'expense_refund' || (tx.kind === 'balance_adjustment' && tx.adjustmentDirection === 'increase')) value += usdOf(tx);
    else value -= usdOf(tx);
  }
  return { value, complete };
}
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
  let usd = 0, complete = true;
  for (const account of accounts) {
    byCurrency.set(account.currency, (byCurrency.get(account.currency) || 0) + accountBalance(account));
    const approx = accountUsdBalance(account);
    usd += approx.value;
    if (!approx.complete) complete = false;
  }
  const currencies = [...byCurrency.keys()].sort((a, b) => accountCurrencyOrder(a) - accountCurrencyOrder(b));
  return { currencies, byCurrency, usd, complete, mixed:currencies.length > 1 };
}
function approxUsdLabel(summary) {
  return '≈ ' + money(summary.usd, 'USD') + (summary.complete ? '' : '*');
}

function accountLayout() {
  const key = 'buddi-account-layout:' + (state.user?.id || 'local');
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return { key, groups:Array.isArray(saved.groups) ? saved.groups.filter(group => typeof group === 'string' && group.trim()) : [], accountOrder:saved.accountOrder && typeof saved.accountOrder === 'object' ? saved.accountOrder : {} };
  } catch { return { key, groups:[], accountOrder:{} }; }
}
function saveAccountLayout(layout) {
  try { localStorage.setItem(layout.key, JSON.stringify({ groups:layout.groups, accountOrder:layout.accountOrder })); } catch {}
}
function accountGroupName(account) { return String(account.group_name || 'Other').trim() || 'Other'; }

function renderAccounts() {
  const layout = accountLayout();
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
      const summary = balanceSummary(members);
      const balances = members.map(member =>
        '<button type="button" class="account-currency-balance" data-edit-account="' + esc(member.id) + '" title="Edit ' + esc(member.name) + ' · ' + esc(member.currency) + '">' + money(accountBalance(member), member.currency) + '</button>'
      ).join('') + (summary.mixed ? '<span class="account-approx-total" title="Uses the USD value saved with each movement' + (summary.complete ? '' : '; some movements have no USD value') + '">' + approxUsdLabel(summary) + '</span>' : '');
      return '<div class="account-page-row" data-account-id="' + esc(account.id) + '" data-account-group="' + esc(groupName) + '" data-drop-account="' + esc(account.id) + '"><span class="account-drag-handle" draggable="true" data-drag-account="' + esc(account.id) + '" title="Drag to reorder or move groups" aria-label="Drag ' + esc(account.name) + '">⠿</span><span class="account-dot"></span><span class="account-page-name"><strong>' + esc(account.name) + '</strong><small>' + members.map(member => esc(member.currency)).join(' · ') + '</small></span><span class="account-page-balance">' + balances + '</span><button type="button" class="account-page-edit" data-edit-account="' + esc(account.id) + '">Edit</button></div>';
    }).join('');
    const groupSummary = balanceSummary(accounts);
    const groupTotals = accounts.length ? '<span class="account-group-totals">' + groupSummary.currencies.map(currency => '<span>' + money(groupSummary.byCurrency.get(currency), currency) + '</span>').join('') + (groupSummary.mixed ? '<span class="account-approx-total">' + approxUsdLabel(groupSummary) + '</span>' : '') + '</span>' : '';
    return '<section class="panel account-page-group" data-drop-group="' + esc(groupName) + '"><div class="account-page-group-toolbar"><button type="button" class="account-group-heading" data-toggle-account-group="' + esc(groupName) + '" aria-expanded="' + (!collapsed) + '"><span class="account-group-caret">' + (collapsed ? '›' : '⌄') + '</span><span>' + esc(groupName) + '</span><small>' + clusters.length + '</small></button>' + groupTotals + '<span class="account-group-drag-handle" draggable="true" data-drag-group="' + esc(groupName) + '" title="Drag to reorder groups" aria-label="Drag ' + esc(groupName) + ' group">⠿</span></div><div class="account-group-items"' + (collapsed ? ' hidden' : '') + '>' + rows + '</div></section>';
  }).join('');
  document.getElementById('account-group-options').innerHTML = groups.map(([groupName]) => '<option value="' + esc(groupName) + '"></option>').join('');
  document.getElementById('account').innerHTML = state.accounts.map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  document.getElementById('source-account').innerHTML = state.accounts.map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  updateTransferDestinationOptions();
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

async function createAccountGroup() {
  const name = window.prompt('Name this account group (for example, Prepaid wallets):');
  if (name === null) return;
  const clean = name.trim();
  if (!clean) { showToast('Enter a group name.'); return; }
  if (accountLayout().groups.some(group => group.toLowerCase() === clean.toLowerCase())) { showToast('That account group already exists.'); return; }
  try {
    await ensureAccountGroup(clean);
    renderAccounts();
    showToast(clean + ' group created. Drag accounts into it.');
  } catch (error) { showToast(error.message || 'Could not create this account group.'); }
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

async function reorderAccountGroup(groupName, targetGroupName, placement = 'before') {
  if (groupName.toLowerCase() === targetGroupName.toLowerCase()) return;
  const layout = accountLayout();
  const ordered = [...layout.groups];
  const movingIndex = ordered.findIndex(group => group.toLowerCase() === groupName.toLowerCase());
  if (movingIndex < 0 || !ordered.some(group => group.toLowerCase() === targetGroupName.toLowerCase())) return;
  const [moving] = ordered.splice(movingIndex, 1);
  const targetIndex = ordered.findIndex(group => group.toLowerCase() === targetGroupName.toLowerCase());
  ordered.splice(targetIndex + (placement === 'after' ? 1 : 0), 0, moving);
  layout.groups = ordered;
  saveAccountLayout(layout);
  renderAccounts();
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
  if (activeAccountDrag.type === 'account') {
    if (rowTarget) return { element:rowTarget, group:rowTarget.dataset.accountGroup, referenceId:rowTarget.dataset.dropAccount, placement:accountDropPlacement(rowTarget, clientY) };
    // Over a group's heading, the account goes to the top of that group; elsewhere in the group, to its end.
    const firstRow = target.closest('.account-page-group-toolbar') && groupTarget?.querySelector('.account-group-items:not([hidden]) [data-drop-account]');
    if (firstRow) return { element:firstRow, group:firstRow.dataset.accountGroup, referenceId:firstRow.dataset.dropAccount, placement:'before' };
    if (groupTarget) return { element:groupTarget, group:groupTarget.dataset.dropGroup, referenceId:null, placement:'after' };
    return null;
  }
  if (!groupTarget) return null;
  return { element:groupTarget, group:groupTarget.dataset.dropGroup, placement:accountDropPlacement(groupTarget, clientY) };
}

function clearAccountDropMarkers() {
  document.querySelectorAll('.account-drop-target').forEach(element => element.classList.remove('account-drop-target', 'account-drop-before', 'account-drop-after'));
}

function markAccountDropTarget(drop) {
  clearAccountDropMarkers();
  if (!drop) return;
  drop.element.classList.add('account-drop-target');
  if (drop.referenceId || activeAccountDrag?.type === 'group') drop.element.classList.add(drop.placement === 'after' ? 'account-drop-after' : 'account-drop-before');
}

function dropAccountDragAt(target, clientY, fallback = null) {
  const drop = accountDropTargetAt(target, clientY) || fallback;
  if (!drop) return;
  if (activeAccountDrag.type === 'account') moveAccount(activeAccountDrag.id, drop.group, drop.referenceId, drop.placement);
  else reorderAccountGroup(activeAccountDrag.name, drop.group, drop.placement);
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
  const top = Math.max(0, document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0);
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
  const options = state.accounts.filter(account => source && account.currency === source.currency && account.id !== source.id);
  destinationSelect.innerHTML = options.length
    ? options.map(account => '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>').join('')
    : '<option value="">Add another ' + esc(source?.currency || '') + ' account</option>';
  if (options.some(account => account.id === previous)) destinationSelect.value = previous;
  document.getElementById('transfer-help').textContent = options.length
    ? 'Only accounts in ' + source.currency + ' are available; cross-currency transfers need an exchange-rate rule first.'
    : 'Add another ' + (source?.currency || '') + ' account before recording a transfer.';
}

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
  state.openGroupId = groupId;
  renderGroupDetail();
  setView('group');
}
function renderGroupDetail() {
  const group = groupFor(state.openGroupId);
  if (!group) return;
  const people = state.friends.filter(friend => friend.groupId === group.id);
  const activity = state.transactions.filter(tx => tx.groupId === group.id).sort((a, b) => b.date.localeCompare(a.date));
  const nets = groupNets(group.id);
  document.getElementById('group-detail-name').textContent = group.name;
  document.getElementById('group-detail-members').textContent = group.members.length ? 'You, ' + group.members.map(member => member.display_name).join(', ') : 'Only you so far';
  document.getElementById('group-detail-add').dataset.useGroup = group.name;
  document.getElementById('group-detail-totals').innerHTML = (nets.length ? nets : [{ currency:'', balance:0 }]).map(net =>
    '<article class="shared-stat"><span>' + (Math.abs(net.balance) < 0.005 ? 'Group balance' : net.balance > 0 ? 'The group owes you' : 'You owe the group') + (net.currency ? ' · ' + esc(net.currency) : '') + '</span><strong class="' + (net.balance > 0 ? 'positive' : '') + '">' + (Math.abs(net.balance) < 0.005 ? 'Settled' : money(Math.abs(net.balance), net.currency)) + '</strong><small>Net of every person in the group</small></article>'
  ).join('') + '<article class="shared-stat"><span>Activity</span><strong>' + activity.length + '</strong><small>' + (activity.length ? 'Since ' + dateLabel(activity[activity.length - 1].date) : 'Nothing recorded yet') + '</small></article>';
  const personRows = group.members.map(member => ({ member, lines:people.filter(friend => friend.memberId === member.id) }))
    .sort((a, b) => (b.lines.length ? 1 : 0) - (a.lines.length ? 1 : 0) || a.member.display_name.localeCompare(b.member.display_name));
  document.getElementById('group-detail-people').innerHTML = personRows.map(({ member, lines }) => {
    const initial = esc(member.display_name.charAt(0).toUpperCase());
    if (!lines.length) return '<div class="friend-row group-person"><span class="friend-avatar muted">' + initial + '</span><span class="friend-name"><strong>' + esc(member.display_name) + '</strong><small>No open balance</small></span><span class="group-person-lines"><span class="group-person-line"><strong class="settled-label">Settled up</strong></span></span></div>';
    const summary = lines.every(line => line.balance > 0) ? 'Owes you' : lines.every(line => line.balance < 0) ? 'You owe' : 'Mixed balances';
    return '<div class="friend-row group-person"><span class="friend-avatar ' + memberColor(member.id) + '">' + initial + '</span><span class="friend-name"><strong>' + esc(member.display_name) + '</strong><small>' + summary + ' · ' + lines.map(line => esc(line.currency)).join(' · ') + '</small></span><span class="group-person-lines">' + lines.map(line => {
      const balance = Number(line.balance || 0);
      const hasAccount = state.accounts.some(account => account.currency === line.currency);
      return '<span class="group-person-line"><strong class="' + (balance > 0 ? 'positive' : 'negative') + '">' + (balance > 0 ? 'Owes you ' : 'You owe ') + money(Math.abs(balance), line.currency) + '</strong><button class="settle-button" type="button" data-settle-member="' + esc(line.memberId) + '" data-settle-currency="' + esc(line.currency) + '" aria-label="Record a ' + esc(line.currency) + ' payment ' + (balance > 0 ? 'from ' : 'to ') + esc(member.display_name) + '" ' + (hasAccount ? '' : 'disabled title="Add a ' + esc(line.currency) + ' account to record this payment"') + '>Record payment</button></span>';
    }).join('') + '</span></div>';
  }).join('')
    || '<div class="empty-state">Add people when you split an expense in this group.</div>';
  document.getElementById('group-detail-count').textContent = activity.length + ' ' + (activity.length === 1 ? 'record' : 'records') + ': expenses, payments and adjustments in this group.';
  document.getElementById('group-detail-activity').innerHTML = activity.length ? activity.map(rowMarkup).join('') : '<div class="empty-state">No activity in this group yet.</div>';
}

function renderGroups() {
  const list = document.getElementById('group-list');
  if (!state.groups.length) {
    list.innerHTML = '<div class="group-empty">No groups yet. Create one for a household, trip, or event, then add shared expenses to it. <button type="button" data-create-group>Create your first group</button></div>';
    return;
  }
  list.innerHTML = '<div class="group-list">' + state.groups.map(group =>
    '<article class="group-card" data-open-group="' + esc(group.id) + '" role="button" tabindex="0" title="Open ' + esc(group.name) + '"><span class="group-icon">⌂</span><span class="group-card-copy"><strong>' + esc(group.name) + '</strong><small>' + group.members.length + ' ' + (group.members.length === 1 ? 'person' : 'people') + groupNetLabel(group.id) + '</small></span><button type="button" class="group-expense-button" data-use-group="' + esc(group.name) + '">Add expense →</button></article>'
  ).join('') + '</div>';
}
function rowMarkup(tx) {
  const shared = tx.kind === 'shared';
  const settlement = tx.kind === 'settlement_received' || tx.kind === 'settlement_paid';
  const transfer = tx.kind === 'transfer';
  const adjustment = tx.kind === 'balance_adjustment' || tx.kind === 'shared_balance_adjustment';
  const category = categories.find(item => item.name === tx.category);
  const detail = tx.status === 'draft'
    ? 'Needs your share and split · ' + esc(tx.groupName || 'Imported shared balance') + ' · ' + dateLabel(tx.date)
    : tx.kind === 'shared_receivable'
    ? esc(tx.groupName || 'Imported shared balance') + ' · ' + esc(tx.account || 'Personal account') + ' · ' + dateLabel(tx.date)
    : tx.kind === 'shared_balance_adjustment'
    ? esc(tx.groupName || 'Imported shared balance') + ' · ' + dateLabel(tx.date)
    : settlement
    ? esc(tx.groupName || 'Shared') + ' · ' + esc(tx.account || 'Personal account') + ' · ' + dateLabel(tx.date)
    : transfer
    ? esc(tx.sourceAccount || 'Source') + ' → ' + esc(tx.destinationAccount || 'Destination') + ' · ' + dateLabel(tx.date)
    : shared
    ? 'Total ' + money(tx.amount, tx.currency) + ' · ' + esc(tx.groupName || 'Shared') + ' · ' + esc(tx.account ? 'from ' + tx.account : 'no personal account movement') + ' · paid by ' + esc(tx.payerName) + ' · ' + dateLabel(tx.date)
    : esc(tx.account || 'Personal') + ' · ' + dateLabel(tx.date);
  const incoming = tx.kind === 'settlement_received';
  const positive = incoming || tx.kind === 'income' || tx.kind === 'expense_refund' || (adjustment && tx.adjustmentDirection === 'increase');
  const label = tx.status === 'draft' ? 'Needs split' : settlement ? (incoming ? 'Repayment received' : 'Repayment sent') : transfer ? 'Transfer' : tx.kind === 'shared_receivable' ? 'Shared balance · owed to you' : adjustment ? 'Balance adjustment' : shared ? 'Your share' : tx.kind === 'income' ? 'Income' : tx.kind === 'expense_refund' ? 'Purchase refund' : 'Personal';
  const sign = transfer || tx.status === 'draft' ? '' : positive ? '+' : '−';
  const editable = ['personal_expense', 'income', 'balance_adjustment', 'transfer', 'shared', 'settlement_received', 'settlement_paid', 'shared_receivable', 'expense_refund'].includes(tx.kind);
  return '<div class="transaction-row"><div class="transaction-icon ' + (shared || settlement || transfer ? 'icon-split' : 'icon-food') + '">' + (category?.icon || (settlement || transfer ? '↔' : adjustment ? '±' : '•')) + '</div><div class="transaction-info"><strong>' + esc(tx.title) + (shared ? '<span class="shared-tag">SHARED</span>' : '') + (tx.status === 'draft' ? '<span class="shared-tag">NEEDS REVIEW</span>' : '') + '</strong><small>' + esc(settlement || transfer ? label : tx.category || label) + ' · ' + detail + '</small>' + (tx.receiptPath ? '<button type="button" class="receipt-open" data-receipt-path="' + esc(tx.receiptPath) + '">View receipt</button>' : '') + '</div><div class="transaction-meta"><strong>' + sign + money(shared && tx.status !== 'draft' ? tx.mine : tx.amount, tx.currency) + '</strong><small>' + label + '</small>' + (editable ? '<button type="button" class="transaction-edit" data-edit-transaction="' + esc(tx.id) + '">Edit</button>' : '') + '</div></div>';
}

function clearReceiptSelection() {
  if (state.receiptPreviewUrl) URL.revokeObjectURL(state.receiptPreviewUrl);
  state.receiptPreviewUrl = null;
  state.pendingReceipt = null;
  document.getElementById('receipt-file').value = '';
  document.getElementById('receipt-preview').classList.add('hidden');
  document.getElementById('receipt-preview-image').removeAttribute('src');
  document.getElementById('receipt-ai-status').textContent = '';
}

async function compactReceiptImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = Math.max(bitmap.width, bitmap.height);
    let scale = Math.min(1, 1800 / maxSide);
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
    if (draft.currency === 'USD' || draft.currency === 'PEN') {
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
  const extension = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' }[file.type];
  if (!extension) throw new Error('Choose a JPEG, PNG, or WebP receipt photo.');
  const path = state.user.id + '/' + transactionId + '/' + crypto.randomUUID() + '.' + extension;
  const bucket = db.storage.from('buddi-receipts');
  const uploaded = await bucket.upload(path, file, { contentType:file.type, cacheControl:'3600', upsert:false });
  if (uploaded.error) throw uploaded.error;
  const attached = await db.from('attachments').insert({ transaction_id:transactionId, storage_path:path, mime_type:file.type });
  if (attached.error) {
    await bucket.remove([path]);
    throw attached.error;
  }
  return path;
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
function filteredTransactions() {
  const search = document.getElementById('transaction-search').value.trim().toLowerCase();
  const type = document.getElementById('filter-type').value;
  const currency = document.getElementById('filter-currency').value;
  const start = document.getElementById('filter-start-date').value;
  const end = document.getElementById('filter-end-date').value;
  const status = document.getElementById('transaction-filter-status');
  if (start && end && start > end) {
    status.textContent = 'Start date must be on or before the end date.';
    status.classList.add('filter-error');
    return [];
  }
  status.classList.remove('filter-error');
  const matches = state.transactions.filter(tx => {
    const kindMatch = type === 'all' || (type === 'settlement' ? tx.kind.startsWith('settlement_') : tx.kind === type);
    const searchText = [tx.title, tx.category, tx.account, tx.sourceAccount, tx.destinationAccount, tx.groupName, tx.payerName].join(' ').toLowerCase();
    return kindMatch && (currency === 'all' || tx.currency === currency) && (!start || tx.date >= start) && (!end || tx.date <= end) && (!search || searchText.includes(search));
  });
  status.textContent = matches.length === state.transactions.length
    ? matches.length + ' transactions'
    : 'Showing ' + matches.length + ' of ' + state.transactions.length + ' transactions';
  return matches;
}

function renderTransactions() {
  const empty = '<div class="empty-state">No transactions yet. Add one to start your personal ledger.</div>';
  document.getElementById('recent-transactions').innerHTML = state.transactions.length ? state.transactions.slice(0, 7).map(rowMarkup).join('') : empty;
  const matches = filteredTransactions();
  const hasFilters = document.getElementById('transaction-search').value || document.getElementById('filter-type').value !== 'all' || document.getElementById('filter-currency').value !== 'all' || document.getElementById('filter-start-date').value || document.getElementById('filter-end-date').value;
  document.getElementById('all-transactions').innerHTML = matches.length ? matches.map(rowMarkup).join('') : hasFilters ? '<div class="empty-state">No transactions match these filters.</div>' : empty;
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text.trimStart())) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function exportTransactionsCsv() {
  const rows = filteredTransactions();
  if (!rows.length) { showToast('There are no matching transactions to export.'); return; }
  const labels = { personal_expense:'Personal expense', income:'Income', expense_refund:'Purchase refund', shared:'Shared expense', shared_receivable:'Shared balance', shared_balance_adjustment:'Shared balance adjustment', transfer:'Transfer', balance_adjustment:'Balance adjustment', settlement_received:'Repayment received', settlement_paid:'Repayment sent' };
  const header = ['Date', 'Type', 'Description', 'Category', 'Total amount', 'Currency', 'Account', 'From account', 'To account', 'Group', 'Paid by', 'Your share'];
  const lines = [header, ...rows.map(tx => [
    tx.date, labels[tx.kind] || tx.kind, tx.title, tx.category,
    Number(tx.amount).toFixed(2), tx.currency, tx.account, tx.sourceAccount, tx.destinationAccount,
    tx.groupName, tx.kind === 'shared' ? tx.payerName : '', tx.kind === 'shared' ? Number(tx.mine).toFixed(2) : ''
  ])].map(row => row.map(csvCell).join(','));
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type:'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'buddi-transactions-' + new Date().toISOString().slice(0, 10) + '.csv';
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

function normalizeImportHeader(value) { return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, ''); }

function parseImportDate(value, XLSX) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return String(value.getFullYear()).padStart(4, '0') + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0');
  if (typeof value === 'number') {
    const parts = XLSX.SSF.parse_date_code(value);
    if (parts) return String(parts.y).padStart(4, '0') + '-' + String(parts.m).padStart(2, '0') + '-' + String(parts.d).padStart(2, '0');
    return '';
  }
  const text = String(value ?? '').trim();
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) return iso[1] + '-' + String(iso[2]).padStart(2, '0') + '-' + String(iso[3]).padStart(2, '0');
  const us = text.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/);
  if (us) {
    const year = Number(us[3]) < 100 ? (Number(us[3]) < 70 ? 2000 + Number(us[3]) : 1900 + Number(us[3])) : Number(us[3]);
    return String(year).padStart(4, '0') + '-' + String(us[1]).padStart(2, '0') + '-' + String(us[2]).padStart(2, '0');
  }
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? '' : new Date(parsed).toISOString().slice(0, 10);
}

function parseImportNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let text = String(value ?? '').trim().replace(/[\s$£€]/g, '');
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
  const flow = String(flowValue ?? '').trim().toLowerCase().replace(/[^a-z]/g, '');
  const category = String(categoryValue ?? '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (flow.includes('transferout') || flow === 'outgoingtransfer') return 'transfer_out';
  if (flow.includes('transferin') || flow === 'incomingtransfer') return 'transfer_in';
  if (category === 'balanceupdate' || category === 'balanceadjustment') {
    if (flow.includes('income')) return 'balance_adjustment_increase';
    if (flow === 'exp' || flow.includes('expense')) return 'balance_adjustment_decrease';
    return 'unknown';
  }
  if (flow.includes('income')) return 'income';
  if (flow === 'exp' || flow.includes('expense')) return 'personal_expense';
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
  { key:'period', label:'Date', aliases:['period', 'date', 'transactiondate'] },
  { key:'incomeexpense', label:'Type', aliases:['incomeexpense', 'type', 'transactiontype', 'flow'] },
  { key:'amount', label:'Amount', aliases:['amount', 'value', 'total'] },
  { key:'currency', label:'Currency', aliases:['currency', 'curr'] },
  { key:'accounts', label:'Account', aliases:['accounts', 'account', 'accountname'] },
  { key:'category', label:'Category', aliases:['category'] },
  { key:'description', label:'Description', aliases:['description', 'memo', 'merchant'] },
  { key:'note', label:'Note / person', aliases:['note', 'notes', 'person', 'counterparty'] },
  { key:'usd', label:'Historical USD value', aliases:['usd', 'usdamount'] },
  { key:'splitwise', label:'Counterpart account / tag', aliases:['splitwise', 'tag', 'counterpart'] }
];

function historySheetInfo(workbook, XLSX, sheetName) {
  const grid = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header:1, raw:true, defval:'' });
  const rows = [];
  for (let rowIndex = 0; rowIndex < Math.min(grid.length, 25); rowIndex++) {
    if (grid[rowIndex].some(value => String(value ?? '').trim())) rows.push(rowIndex);
  }
  const detected = rows.find(rowIndex => {
    const headers = grid[rowIndex].map(normalizeImportHeader);
    return ['period', 'incomeexpense', 'amount', 'currency', 'accounts'].every(name => headers.includes(name) || (name === 'period' && headers.includes('date')));
  });
  return { sheetName, grid, rows, headerRow:detected ?? rows[0] ?? 0 };
}

function historyColumnMap(headers) {
  const normalized = headers.map(normalizeImportHeader);
  const index = {};
  for (const field of historyFields) {
    const found = normalized.findIndex(header => field.aliases.includes(header));
    if (found >= 0) index[field.key] = found;
  }
  if (index.period === undefined) index.period = index.date;
  if (normalized.includes('accounts1')) index.accounts1 = normalized.indexOf('accounts1');
  return index;
}

function findHistorySheet(workbook, XLSX) {
  for (const sheetName of workbook.SheetNames) {
    const info = historySheetInfo(workbook, XLSX, sheetName);
    if (info.rows.some(rowIndex => {
      const headers = info.grid[rowIndex].map(normalizeImportHeader);
      return ['period', 'incomeexpense', 'amount', 'currency', 'accounts'].every(name => headers.includes(name) || (name === 'period' && headers.includes('date')));
    })) return info;
  }
  return workbook.SheetNames.length ? historySheetInfo(workbook, XLSX, workbook.SheetNames[0]) : null;
}

function analyzeHistoryWorkbook(workbook, XLSX, located) {
  located ||= findHistorySheet(workbook, XLSX);
  if (!located) throw new Error('This file does not contain a worksheet to preview.');
  located.index = located.index || historyColumnMap(located.grid[located.headerRow] || []);
  const missing = ['period', 'incomeexpense', 'amount', 'currency', 'accounts'].filter(key => located.index[key] === undefined);
  if (missing.length) throw new Error('Map these required fields before previewing: ' + missing.map(key => historyFields.find(field => field.key === key)?.label || key).join(', ') + '.');
  const get = (cells, key) => located.index[key] === undefined ? '' : cells[located.index[key]];
  const sourceRows = [];
  for (let i = located.headerRow + 1; i < located.grid.length; i++) {
    const cells = located.grid[i];
    if (!cells || cells.every(value => String(value ?? '').trim() === '')) continue;
    const flow = get(cells, 'incomeexpense');
    const category = get(cells, 'category');
    const amountValue = parseImportNumber(get(cells, 'amount'));
    const date = parseImportDate(get(cells, 'period'), XLSX);
    const currency = String(get(cells, 'currency') ?? '').trim().toUpperCase();
    const account = String(get(cells, 'accounts') ?? '').trim();
    const kind = importType(flow, category);
    const usdAmount = parseImportNumber(get(cells, 'usd'));
    sourceRows.push({
      sourceRow:i + 1, date, kind, amount:amountValue === null ? 0 : Math.abs(amountValue), currency,
      account, category:String(category ?? '').trim(), description:String(get(cells, 'description') ?? '').trim(),
      note:String(get(cells, 'note') ?? '').trim(),
      usdAmount:usdAmount !== null && usdAmount > 0 ? usdAmount : null,
      counterpartCandidates:[String(get(cells, 'category') ?? '').trim(), String(get(cells, 'splitwise') ?? '').trim()].filter(Boolean),
      issue:!date ? 'date' : amountValue === null || amountValue === 0 ? 'amount' : !['USD', 'PEN'].includes(currency) ? 'currency' : !account ? 'account' : kind === 'unknown' ? 'type' : ''
    });
  }
  const sourceAccounts = [...new Map(sourceRows.filter(row => row.account).map(row => [row.account.toLowerCase() + ':' + row.currency, { name:row.account, currency:row.currency }])).values()];
  const sourceAccountNames = new Set(sourceAccounts.map(item => item.name.toLowerCase()));
  for (const row of sourceRows) {
    row.counterpart = row.counterpartCandidates.find(name => name.toLowerCase() !== row.account.toLowerCase() && sourceAccountNames.has(name.toLowerCase())) || '';
  }

  const records = [];
  const needsReview = [];
  let transferPairCount = 0;
  const pendingIn = new Set(sourceRows.filter(row => row.kind === 'transfer_in' && !row.issue));
  for (const row of sourceRows) {
    if (row.kind === 'transfer_in') { if (row.issue) needsReview.push(row); continue; }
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
      destination:'', category:adjustment ? 'Balance adjustment' : row.category,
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
    if (!supported) flags.push('Not supported in this import pass');
    const needsDecision = duplicateRows.has(record.sourceRow) || (record.assumption && !['shared_expense_assumed', 'shared_balance_adjustment'].includes(record.kind));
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
  { key:'description', label:'description', value:entry => historyMatchText(entry.description), show:entry => entry.description || '(none)' },
  { key:'category', label:'category', value:entry => historyMatchText(entry.category), show:entry => entry.category || '(none)', skip:(sheet, saved) => sheet.category === undefined },
  { key:'counterparty', label:'person', value:entry => historyMatchText(entry.counterparty), show:entry => entry.counterparty || '(none)', skip:(sheet, saved) => !sheet.counterparty && !saved.counterparty }
];
function historyDifferences(sheet, saved) {
  return historyCompareFields.filter(field => !field.skip?.(sheet, saved) && field.value(sheet) !== field.value(saved))
    .map(field => ({ key:field.key, label:field.label, from:field.show(saved), to:field.show(sheet) }));
}

// Reads every transaction saved by an earlier import (any file) so the preview can tell new rows from
// rows already in Buddi. Nothing about the new file is sent to the database here.
async function loadImportedLedger() {
  const results = await Promise.all([
    selectAll(() => db.from('transactions').select('*').eq('capture_source', 'import').order('id')),
    db.from('accounts').select('*'),
    db.from('group_members').select('*'),
    selectAll(() => db.from('transaction_splits').select('*').order('id'))
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [transactions, accounts, members, splits] = results.map(result => result.data || []);
  const accountName = id => accounts.find(account => account.id === id)?.name || '';
  const memberName = id => members.find(member => member.id === id)?.display_name || '';
  return transactions.map(tx => ({
    id:tx.id, importBatchId:tx.import_batch_id, groupId:tx.group_id, status:tx.status, payerMemberId:tx.payer_member_id, accountId:tx.account_id,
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
function matchHistoryWithLedger(preview, ledger) {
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
    return { item, sheet:{ ...shape, date:row.date, currency:row.currency, amount:Number(row.amount) } };
  });
  for (const entry of candidates) {
    const saved = (pool.get(historyPlaceKey(entry.sheet)) || []).find(option => !used.has(option.id) && !historyDifferences(entry.sheet, option).length);
    if (!saved) continue;
    used.add(saved.id);
    entry.item.match = { state:'existing', transactionId:saved.id, differences:[] };
    entry.item.flags = [];
    entry.item.status = 'existing';
  }
  for (const entry of candidates) {
    if (entry.item.match) continue;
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
    return matchHistoryWithLedger(preview, await loadImportedLedger());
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
  const columnOptions = '<option value="">— Not mapped —</option>' + Array.from({ length:width }, (_, column) => {
    const title = String(headers[column] ?? '').trim() || 'Column ' + (column + 1);
    return '<option value="' + column + '">' + esc(title) + (title === 'Column ' + (column + 1) ? '' : ' · column ' + (column + 1)) + '</option>';
  }).join('');
  const controls = historyFields.map(field => '<label>' + esc(field.label) + '<select data-history-field="' + field.key + '" data-required="' + (['period', 'incomeexpense', 'amount', 'currency', 'accounts'].includes(field.key) ? 'true' : 'false') + '">' + columnOptions + '</select></label>').join('');
  const container = document.getElementById('history-mapping');
  container.innerHTML = '<div class="history-mapping-top"><label>Worksheet<select id="history-sheet-select">' + sheetOptions + '</select></label><label>Header row<select id="history-header-row">' + rowOptions + '</select></label></div><div class="history-mapping-grid">' + controls + '</div><div class="history-mapping-actions"><small>Choose the source columns. Required fields are Date, Type, Amount, Currency, and Account.</small><button type="button" class="secondary-button" id="apply-history-mapping">Update preview</button></div>';
  for (const field of historyFields) {
    const select = container.querySelector('[data-history-field="' + field.key + '"]');
    if (autoMap[field.key] !== undefined) select.value = String(autoMap[field.key]);
  }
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
  const error = document.getElementById('history-mapping-error');
  if (error) error.remove();
  document.getElementById('history-summary').innerHTML = '';
  document.getElementById('history-warnings').innerHTML = '';
  document.getElementById('history-preview-rows').innerHTML = '';
  try {
    historyPreviewContext.mapping = { sheetName:info.sheetName, headerRow:info.headerRow, index:{ ...info.index } };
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
    for (const name of names.filter(Boolean)) {
      const key = name.toLowerCase() + ':' + row.currency;
      if (!isSharedBalanceAccount(name)) candidates.set(key, { name, currency:row.currency });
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
  warnings.push(esc(preview.sourceRowCount) + ' source rows read: ' + esc(preview.records.length) + ' mapped records, including ' + esc(preview.transferPairCount) + ' paired transfers.');
  if (preview.existingCount) warnings.push(preview.existingCount + ' records match transactions saved by an earlier import and will be skipped. Choose "Import as new" on a row only if it really happened twice.');
  if (changedPending) warnings.push(changedPending + ' records look edited in the file since they were imported. For each one choose: update the saved transaction, keep it as it is, or import the row as a new transaction.');
  if (preview.missingFromFileCount) warnings.push(preview.missingFromFileCount + ' transactions imported earlier in this file\'s date range are not in this file. Buddi does not delete them; review them in Transactions if they were removed on purpose.');
  if (preview.duplicateHeaderIgnored) warnings.push('The duplicate Accounts.1 column is ignored.');
  const newAccounts = historyAccountsToCreate(preview);
  if (newAccounts.length) warnings.push('New accounts that the importer will create: ' + newAccounts.map(item => esc(item.name + ' (' + item.currency + ')')).join(', ') + '.');
  if (preview.reviewCount > changedPending) warnings.push((preview.reviewCount - changedPending) + ' compatible records need a decision below. Other mappable rows are approved; invalid or unmatched source rows, if any, are listed separately.');
  if (preview.needsReview.length) warnings.push(preview.needsReview.length + ' source rows could not be mapped because of invalid values or transfer legs that could not be paired.');
  const excludedRecords = preview.reviewItems.filter(item => item.status === 'excluded').length;
  if (excludedRecords) warnings.push(excludedRecords + ' records are excluded from this import pass. Their source rows remain visible below and are not written to the ledger.');
  if (preview.needsReview.length) warnings.push('Rows to inspect: ' + preview.needsReview.slice(0, 12).map(row => 'row ' + row.sourceRow + ' (' + row.issue + ')').map(esc).join(', ') + (preview.needsReview.length > 12 ? ', …' : '') + '.');
  if (preview.snapshotCount) warnings.push(preview.snapshotCount + ' records have a historical USD value; the preview preserves the source values and does not recalculate exchange rates.');
  if (preview.paidByOtherCount) warnings.push(preview.paidByOtherCount + ' expenses on a shared-balance account will be saved as paid by ' + esc(importProfile.defaultPayer) + ' for you: each counts fully in your spending and category, moves no account of yours, and adds to what you owe them. Edit one later if it was split.');
  if (preview.possibleDuplicates.length) warnings.push('Possible duplicate income/refund rows: ' + preview.possibleDuplicates.map(item => 'rows ' + item.first + ' and ' + item.second + ' (' + esc(item.description) + ')').join(', ') + '. They differ by only a few cents; confirm before import.');
  if (importProfile.sharedBalanceAccounts.length) warnings.push('Named transfers to/from ' + esc(importProfile.sharedBalanceAccounts.join(', ')) + ' are treated as shared balances owed to you or repayments.');
  warnings.push('Opening balances still need review.');
  document.getElementById('history-warnings').innerHTML = warnings.map(message => '<p>' + message + '</p>').join('');
  document.getElementById('history-preview-rows').innerHTML = preview.reviewItems.map((item, index) => {
    const row = item.record;
    const typeLabel = row.kind === 'balance_adjustment' ? 'Balance adjustment · ' + row.adjustmentDirection : row.kind === 'shared_balance_adjustment' ? 'Shared balance adjustment · ' + row.adjustmentDirection : row.kind === 'shared_receivable' ? 'Shared balance · owed to you' : row.kind === 'shared_repayment' ? 'Shared repayment received' : row.kind === 'expense_refund' ? 'Purchase refund' : row.kind === 'shared_expense_assumed' ? 'Shared expense · paid by someone else' : row.kind.replace(/_/g, ' ');
    const accountLabel = row.kind === 'transfer' ? row.account + ' → ' + row.destination : row.kind === 'shared_receivable' ? row.account + ' → shared balance (' + row.counterparty + ' owes you)' : row.kind === 'shared_repayment' ? 'shared balance → ' + row.destination + ' (' + row.counterparty + ' paid you)' : row.kind === 'expense_refund' ? 'Shared balance → ' + row.destination + ' (purchase refund)' : row.kind === 'shared_expense_assumed' ? 'Shared-balance account · ' + row.counterparty + ' (review split)' : row.kind === 'shared_balance_adjustment' ? 'Shared balance' : row.account;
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
  }).join('') || '<tr><td colspan="8">No source rows could be mapped.</td></tr>';
}

async function previewHistoryFile(file) {
  document.getElementById('history-preview-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('history-preview-filename').textContent = file.name;
  document.getElementById('history-summary').innerHTML = '<p>Reading the selected file locally…</p>';
  document.getElementById('history-warnings').innerHTML = '';
  document.getElementById('history-preview-rows').innerHTML = '';
  try {
    if (file.size > 25 * 1024 * 1024) throw new Error('Choose a file smaller than 25 MB.');
    const XLSX = await loadSpreadsheetParser();
    const fileBuffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', fileBuffer);
    const sourceHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const workbook = XLSX.read(fileBuffer, { cellDates:true });
    historyPreviewContext = { workbook, XLSX, fileName:file.name, sourceHash, sourceFormat:/\.(csv|tsv)$/i.test(file.name) ? 'csv' : 'xlsx', mappingDirty:false };
    const located = findHistorySheet(workbook, XLSX);
    historyPreviewContext.mapping = { sheetName:located.sheetName, headerRow:located.headerRow, index:historyColumnMap(located.grid[located.headerRow] || []) };
    renderHistoryMappingControls(located.sheetName, located.headerRow);
    const context = historyPreviewContext;
    const preview = await checkHistoryAgainstLedger(analyzeHistoryWorkbook(workbook, XLSX, { ...located }));
    if (historyPreviewContext === context) renderHistoryPreview(preview, file.name);
  } catch (error) {
    document.getElementById('history-summary').innerHTML = '<div class="history-import-error">' + esc(error.message || 'Could not read this file.') + '</div>';
    document.getElementById('history-warnings').innerHTML = '<p>Nothing was uploaded or saved. Check that this is the original export or an Excel/CSV copy of it.</p>';
  }
}

function historyColumnMappingMetadata(context) {
  const info = context.mapping;
  const headers = info ? info.index : {};
  const headerRow = context.workbook.Sheets[info.sheetName] ? context.workbook.Sheets[info.sheetName] : null;
  const row = headerRow ? context.XLSX.utils.sheet_to_json(headerRow, { header:1, raw:true, defval:'' })[info.headerRow] || [] : [];
  return { header_row_number:info.headerRow + 1, ...Object.fromEntries(Object.entries(headers).filter(([, column]) => Number.isInteger(column)).map(([field, column]) => [field, String(row[column] ?? 'Column ' + (column + 1))])) };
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
      if (match.type === 'transfer') patch.destination_amount = Number(row.amount);
    }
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
    const insertedBatch = await db.from('import_batches').insert({
      source_sha256:context.sourceHash,
      source_format:context.sourceFormat,
      source_sheet:preview.sheetName,
      mapping_version:'v3',
      column_mapping:columnMapping,
      ...counts,
      status:'in_progress'
    }).select('*').single();
    if (insertedBatch.error) {
      if (insertedBatch.error.code !== '23505') throw insertedBatch.error;
      const existing = await db.from('import_batches').select('*').eq('source_sha256', context.sourceHash).maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data) throw insertedBatch.error;
      batch = existing.data;
      const existingMappingSignature = JSON.stringify(Object.entries(batch.column_mapping || {}).sort(([a], [b]) => a.localeCompare(b)));
      if (batch.source_sheet !== preview.sheetName || existingMappingSignature !== mappingSignature) {
        throw new Error('This file already has an unfinished import with different column settings. Reopen it with the original settings to resume safely.');
      }
      if (batch.status === 'completed' && batch.mapping_version === 'v3') {
        context.imported = true;
        showToast('This file was already imported with the current accounting rules. No duplicate transactions were added.');
        renderHistoryPreview(preview, context.fileName);
        return;
      }
      const resumed = await db.from('import_batches').update({ ...counts, mapping_version:'v3', column_mapping:columnMapping, status:'in_progress', finished_at:null, failed_row_count:0 }).eq('id', batch.id).select('*').single();
      if (resumed.error) throw resumed.error;
      batch = resumed.data;
    } else batch = insertedBatch.data;

    const listedAccounts = await db.from('accounts').select('*');
    if (listedAccounts.error) throw listedAccounts.error;
    const accounts = [...listedAccounts.data];
    const transactionIds = new Map();
    let importedSharedGroup = null;
    const sharedMember = async name => {
      if (!importedSharedGroup) importedSharedGroup = await findOrCreateGroup(importProfile.sharedGroupName, []);
      return upsertMember(importedSharedGroup.id, name);
    };
    for (const item of approved) {
      const row = item.record;
      const sourceRow = item.sourceRows[0];
      const existing = await db.from('transactions').select('id').eq('import_batch_id', batch.id).eq('import_source_row_number', sourceRow).maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data) {
        if (row.kind === 'shared_expense_assumed') await postPaidByOtherForOwner(existing.data.id);
        transactionIds.set(item, existing.data.id);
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
        const destination = await ensureImportedAccount(row.destination, row.currency, accounts);
        transaction = { ...transaction, type:'transfer', source_account_id:source.id, destination_account_id:destination.id, destination_amount:Number(row.amount), destination_currency:row.currency };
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
    }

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
    const savedRefs = await db.from('import_rows').upsert(sourceRefs, { onConflict:'import_batch_id,source_sheet,source_row_number' });
    if (savedRefs.error) throw savedRefs.error;
    const finished = await db.from('import_batches').update({
      ...counts,
      imported_row_count:counts.approved_row_count,
      failed_row_count:0,
      status:'completed',
      finished_at:new Date().toISOString()
    }).eq('id', batch.id);
    if (finished.error) throw finished.error;
    context.imported = true;
    await loadWorkspaceData();
    renderAll();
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

function formatCurrencyTotals(rows, fallbackCurrency = 'USD') {
  const totals = new Map();
  for (const row of rows) totals.set(row.currency, (totals.get(row.currency) || 0) + row.amount);
  return totals.size ? [...totals].map(([currency, amount]) => money(amount, currency)).join(' · ') : money(0, fallbackCurrency);
}

function setCurrencyTotal(elementId, value) {
  const element = document.getElementById(elementId);
  element.textContent = value;
  element.classList.toggle('multi-currency', value.includes(' · '));
}

function renderSummary() {
  const monthly = state.transactions.filter(tx => monthKey(tx.date) === currentMonth);
  const currency = state.accounts[0]?.currency || 'USD';
  const balances = state.accounts.map(account => ({ currency:account.currency, amount:accountBalance(account) }));
  const spendingTotals = new Map();
  for (const tx of monthly) spendingTotals.set(tx.currency, (spendingTotals.get(tx.currency) || 0) + personalSpend(tx));
  const spending = [...spendingTotals].map(([currency, amount]) => ({ currency, amount })).filter(row => row.amount !== 0);
  const repayments = monthly.filter(tx => tx.kind === 'settlement_received' || tx.kind === 'settlement_paid').map(tx => ({ currency:tx.currency, amount:tx.amount }));
  const owedRows = state.friends.filter(friend => friend.balance > 0).map(friend => ({ currency:friend.currency, amount:friend.balance }));
  const dueRows = state.friends.filter(friend => friend.balance < 0).map(friend => ({ currency:friend.currency, amount:Math.abs(friend.balance) }));
  setCurrencyTotal('total-balance', formatCurrencyTotals(balances, currency));
  const spentText = formatCurrencyTotals(spending, currency);
  setCurrencyTotal('spent-total', spentText);
  document.getElementById('spend-caption').textContent = spentText;
  document.getElementById('spend-period').textContent = new Date().toLocaleDateString('en-US', { month:'long', year:'numeric' });
  setCurrencyTotal('owed-total', formatCurrencyTotals(owedRows, currency));
  document.getElementById('owed-caption').textContent = owedRows.length + ' people owe you';
  setCurrencyTotal('shared-owed', formatCurrencyTotals(owedRows, currency));
  setCurrencyTotal('shared-due', formatCurrencyTotals(dueRows, currency));
  document.getElementById('shared-owed-count').textContent = state.friends.filter(friend => friend.balance > 0).length + ' people';
  document.getElementById('shared-due-count').textContent = state.friends.filter(friend => friend.balance < 0).length + ' people';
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
    document.getElementById('spend-donut').style.background = 'conic-gradient(#EDEFF2 0 100%)';
    return;
  }
  let stop = 0;
  const segments = active.map(category => { const start = stop; stop += totals.get(category.name) / total * 100; return category.color + ' ' + start + '% ' + stop + '%'; });
  document.getElementById('spend-donut').style.background = 'conic-gradient(' + segments.join(',') + ')';
  document.getElementById('category-legend').innerHTML = active.map(category =>
    '<div class="legend-row"><span class="legend-dot" style="background:' + category.color + '"></span>' + esc(category.name) + '<strong>' + Math.round(totals.get(category.name) / total * 100) + '%</strong></div>'
  ).join('');
}
function renderActivities() {
  const entries = state.transactions.filter(tx => tx.kind === 'shared').slice(0, 3);
  document.getElementById('shared-activity').innerHTML = entries.length ? entries.map((tx, index) =>
    '<div class="activity-item"><span class="activity-avatar ' + ['coral', 'lavender', 'yellow'][index] + '">' + esc(tx.payerName.charAt(0).toUpperCase()) + '</span><div class="activity-copy"><strong>' + esc(tx.payerName) + '</strong> recorded ' + esc(tx.title) + '<small>' + esc(tx.groupName) + ' · ' + dateLabel(tx.date) + '</small></div></div>'
  ).join('') : '<div class="empty-state">Shared expenses will show here after you record one.</div>';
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
  document.getElementById('shared-count').textContent = state.friends.filter(friend => friend.balance > 0).length;
}
function renderBudgets() {
  const month = currentMonth;
  if (!state.budgets.length) {
    document.getElementById('budget-grid').innerHTML = '<div class="empty-state">No budgets yet. Set a monthly limit for a category to track your spending.</div>';
    return;
  }
  document.getElementById('budget-grid').innerHTML = state.budgets.map(budget => {
    const spent = state.transactions.filter(tx => monthKey(tx.date) === month && tx.currency === budget.currency && tx.category === budget.category).reduce((total, tx) => total + personalSpend(tx), 0);
    const limit = Number(budget.monthly_limit);
    const percent = limit > 0 ? Math.round(spent / limit * 100) : 0;
    const width = Math.min(100, percent);
    const remaining = limit - spent;
    const category = categories.find(item => item.name === budget.category);
    return '<article class="budget-card ' + (remaining < 0 ? 'over-budget' : '') + '"><div class="budget-top"><span class="budget-category"><i style="background:' + (category?.color || '#D4F038') + '"></i><strong>' + esc(budget.category) + '</strong></span><span class="budget-actions"><button type="button" data-edit-budget="' + esc(budget.id) + '">Edit</button><button type="button" data-delete-budget="' + esc(budget.id) + '">Delete</button></span></div><div class="budget-amount">' + money(spent, budget.currency) + ' <small>of ' + money(limit, budget.currency) + '</small></div><div class="budget-bar" role="progressbar" aria-label="' + esc(budget.category) + ' budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(100, percent) + '"><span style="width:' + width + '%"></span></div><div class="budget-caption"><span>' + (remaining >= 0 ? money(remaining, budget.currency) + ' left' : money(Math.abs(remaining), budget.currency) + ' over') + '</span><small>' + percent + '% · ' + new Date(month + '-01T12:00:00').toLocaleDateString('en-US', { month:'long', year:'numeric' }) + '</small></div></article>';
  }).join('');
}
function renderAll() { renderAccounts(); renderTransactions(); renderLegend(); renderActivities(); renderFriends(); renderBudgets(); renderGroupOptions(); renderGroups(); renderGroupDetail(); renderSummary(); }

function refreshBudgetCategoryOptions(selected = '') {
  const currency = document.getElementById('budget-currency').value;
  const taken = new Set(state.budgets.filter(budget => budget.currency === currency && budget.id !== state.editingBudgetId).map(budget => budget.category));
  const available = categories.filter(category => !taken.has(category.name));
  const select = document.getElementById('budget-category');
  select.innerHTML = available.map(category => '<option value="' + esc(category.name) + '">' + esc(category.name) + '</option>').join('');
  if (available.some(category => category.name === selected)) select.value = selected;
}

function openBudgetModal(budget = null) {
  state.editingBudgetId = budget?.id || null;
  const form = document.getElementById('budget-form');
  form.reset();
  document.getElementById('budget-form-error').classList.add('hidden');
  document.getElementById('budget-modal-title').textContent = budget ? 'Edit budget' : 'Create a budget';
  document.getElementById('save-budget').innerHTML = budget ? 'Save changes <span>→</span>' : 'Save budget <span>→</span>';
  const currencies = [...new Set([...state.accounts.map(account => account.currency), ...state.budgets.map(item => item.currency)])];
  document.getElementById('budget-currency').innerHTML = currencies.map(currency => '<option value="' + esc(currency) + '">' + esc(currency) + '</option>').join('');
  const preferredCurrency = budget?.currency || (currencies.includes(state.spendCurrency) ? state.spendCurrency : currencies[0] || 'USD');
  if (currencies.includes(preferredCurrency)) document.getElementById('budget-currency').value = preferredCurrency;
  refreshBudgetCategoryOptions(budget?.category || '');
  if (budget) document.getElementById('budget-limit').value = Number(budget.monthly_limit).toFixed(2);
  document.getElementById('budget-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('budget-category').focus(), 80);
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
  const category = document.getElementById('budget-category').value;
  const currency = document.getElementById('budget-currency').value;
  const limit = Math.round(Number(document.getElementById('budget-limit').value) * 100) / 100;
  errorBox.classList.add('hidden');
  if (!category || !currency || !Number.isFinite(limit) || limit <= 0) {
    errorBox.textContent = 'Choose a category and currency, then enter a monthly limit above zero.';
    errorBox.classList.remove('hidden');
    return;
  }
  if (state.budgets.some(budget => budget.id !== state.editingBudgetId && budget.category === category && budget.currency === currency)) {
    errorBox.textContent = 'A budget already exists for this category and currency. Edit that budget instead.';
    errorBox.classList.remove('hidden');
    return;
  }
  const button = document.getElementById('save-budget');
  const label = state.editingBudgetId ? 'Save changes →' : 'Save budget →';
  setBusy(button, true);
  try {
    const result = state.editingBudgetId
      ? await db.from('budgets').update({ category, currency, monthly_limit:limit }).eq('id', state.editingBudgetId).select().single()
      : await db.from('budgets').insert({ category, currency, monthly_limit:limit }).select().single();
    if (result.error) throw result.error;
    const index = state.budgets.findIndex(budget => budget.id === result.data.id);
    if (index < 0) state.budgets.push(result.data); else state.budgets[index] = result.data;
    closeBudgetModal();
    renderBudgets();
    showToast('Monthly budget saved.');
  } catch (error) {
    errorBox.textContent = error.message || 'Could not save this budget.';
    errorBox.classList.remove('hidden');
  } finally { setBusy(button, false, label); }
}

async function deleteBudget(budgetId) {
  const budget = state.budgets.find(item => item.id === budgetId);
  if (!budget || !window.confirm('Delete the ' + budget.category + ' budget for ' + budget.currency + '?')) return;
  const result = await db.from('budgets').delete().eq('id', budgetId);
  if (result.error) { showToast(result.error.message || 'Could not delete this budget.'); return; }
  state.budgets = state.budgets.filter(item => item.id !== budgetId);
  renderBudgets();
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
  document.getElementById('settlement-modal-title').textContent = incoming ? 'Record money received' : 'Record a repayment';
  document.getElementById('settlement-context').textContent = incoming
    ? friend.name + ' is paying you back · ' + friend.note
    : 'You are paying ' + friend.name + ' · ' + friend.note;
  document.getElementById('settlement-amount').value = amount.toFixed(2);
  document.getElementById('settlement-amount').max = amount.toFixed(2);
  document.getElementById('settlement-date').value = new Date().toISOString().slice(0, 10);
  document.getElementById('settlement-account-label').textContent = incoming ? 'Deposit into' : 'Pay from';
  document.getElementById('settlement-account').innerHTML = matchingAccounts.map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  document.getElementById('settlement-account').disabled = !matchingAccounts.length;
  document.getElementById('settlement-help').textContent = matchingAccounts.length
    ? 'This payment reduces the outstanding balance. You can record a smaller amount for a partial payment.'
    : 'Add a ' + friend.currency + ' account before recording this payment.';
  document.getElementById('settlement-error').classList.add('hidden');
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
  document.getElementById('settlement-modal-title').textContent = tx.kind === 'shared_receivable' ? 'Edit shared balance' : incoming ? 'Edit money received' : 'Edit repayment';
  document.getElementById('settlement-context').textContent = member.display_name + ' · ' + (group?.name || 'Shared expenses') + ' · ' + tx.currency;
  document.getElementById('settlement-amount').value = Number(tx.amount).toFixed(2);
  document.getElementById('settlement-amount').max = maxAmount.toFixed(2);
  document.getElementById('settlement-date').value = tx.date;
  document.getElementById('settlement-account-label').textContent = incoming ? 'Deposit into' : 'Paid from';
  document.getElementById('settlement-account').innerHTML = state.accounts.filter(account => account.currency === tx.currency).map(account =>
    '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
  ).join('');
  document.getElementById('settlement-account').value = tx.accountId;
  document.getElementById('settlement-account').disabled = !state.accounts.some(account => account.currency === tx.currency);
  document.getElementById('settlement-help').textContent = tx.kind === 'shared_receivable' ? 'Change the date, amount, or personal account used for this shared balance.' : 'You can change the date, amount, or account. The payment cannot exceed the balance available before this repayment.';
  document.getElementById('settlement-error').classList.add('hidden');
  document.getElementById('save-settlement').disabled = document.getElementById('settlement-account').disabled;
  document.getElementById('save-settlement').innerHTML = 'Save changes →';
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
    showToast('Setup skipped. Reopen Help any time.');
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
    document.getElementById('setup-content').innerHTML = '<div class="setup-ready"><span class="setup-ready-icon">✓</span><div><strong>Your workspace is ready</strong><small>Your entries stay in your private Buddi ledger.</small></div></div>';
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

function openAccountModal(account = null) {
  state.editingAccountId = account?.id || null;
  document.getElementById('account-form').reset();
  document.getElementById('account-modal-title').textContent = account ? 'Edit account' : 'Add an account';
  document.querySelector('#account-form button[type="submit"]').innerHTML = account ? 'Save changes <span>→</span>' : 'Save account <span>→</span>';
  document.getElementById('new-account-balance').value = account ? Number(account.opening_balance).toFixed(2) : '0.00';
  document.getElementById('new-account-name').value = account?.name || '';
  document.getElementById('new-account-group').value = account?.group_name || 'Other';
  document.getElementById('new-account-currency').value = account?.currency || 'USD';
  const hasHistory = account && state.transactions.some(tx => tx.accountId === account.id || tx.sourceAccountId === account.id || tx.destinationAccountId === account.id);
  document.getElementById('new-account-currency').disabled = Boolean(hasHistory);
  document.getElementById('account-currency-help').textContent = hasHistory
    ? 'This account has transactions. Its currency is locked so the existing amounts stay accurate.'
    : 'Changing the currency affects how this account\'s balance is shown. It can\'t change after transactions are recorded.';
  document.getElementById('account-form-error').classList.add('hidden');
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
  const hasHistory = existing && state.transactions.some(tx => tx.accountId === existing.id || tx.sourceAccountId === existing.id || tx.destinationAccountId === existing.id);
  if (hasHistory && currency !== existing.currency) { errorBox.textContent = 'Currency is locked because this account has recorded transactions.'; errorBox.classList.remove('hidden'); return; }
  const button = document.querySelector('#account-form button[type="submit"]');
  const label = existing ? 'Save changes →' : 'Save account →';
  setBusy(button, true);
  try {
    const canonicalGroupName = ensureAccountGroup(groupName);
    const result = existing
      ? await db.from('accounts').update({ name, group_name:canonicalGroupName, currency, opening_balance:balance }).eq('id', existing.id).select('id').single()
      : await db.from('accounts').insert({ name, group_name:canonicalGroupName, currency, opening_balance:balance }).select('id').single();
    if (result.error) throw result.error;
    const savedAccountId = result.data.id;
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
  const labels = { overview:'Overview', transactions:'Transactions', accounts:'Accounts', shared:'Shared with you', budgets:'Budgets', group:groupFor(state.openGroupId)?.name || 'Group' };
  document.getElementById('breadcrumb-title').textContent = labels[view] || 'Overview';
  if (view === 'group') document.querySelector('.nav-item[data-view="shared"]')?.classList.add('active');
  document.getElementById('sidebar').classList.remove('open');
  window.scrollTo({ top:0, behavior:'smooth' });
}
function openModal(kind = 'personal_expense', groupName = '') {
  clearReceiptSelection();
  document.getElementById('transaction-modal').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  state.myShareEdited = false;
  setKind(kind);
  document.getElementById('date').value = new Date().toISOString().slice(0, 10);
  renderGroupOptions();
  if (groupName) {
    document.getElementById('group-name').value = groupName;
    const group = state.groups.find(item => item.name.toLowerCase() === groupName.toLowerCase());
    if (group?.members?.length) document.getElementById('friends').value = group.members.map(member => member.display_name).join(', ');
  }
  updateSplitPreview();
  setTimeout(() => document.getElementById('description').focus(), 80);
}

function openTransactionEdit(transactionId) {
  const tx = state.transactions.find(item => item.id === transactionId);
  if (!tx) return;
  if (['settlement_received', 'settlement_paid', 'shared_receivable'].includes(tx.kind)) { openSettlementEdit(transactionId); return; }
  if (!['personal_expense', 'income', 'balance_adjustment', 'transfer', 'shared', 'expense_refund'].includes(tx.kind)) return;
  state.editingTransactionId = tx.id;
  openModal(tx.kind === 'shared' ? 'shared' : tx.kind);
  document.getElementById('entry-kind').disabled = true;
  document.getElementById('modal-title').textContent = tx.kind === 'shared' ? 'Edit shared expense' : 'Edit transaction';
  document.getElementById('description').value = tx.title;
  document.getElementById('amount').value = Number(tx.amount).toFixed(2);
  document.getElementById('date').value = tx.date;
  document.querySelector('#expense-form button[type="submit"]').innerHTML = 'Save changes <span>→</span>';
  if (tx.kind === 'shared') {
    const group = groupFor(tx.groupId);
    document.getElementById('group-name').value = group?.name || tx.groupName;
    document.getElementById('group-name').readOnly = true;
    document.getElementById('friends').value = tx.friends.join(', ');
    document.getElementById('category').value = tx.category;
    document.getElementById('my-share').value = Number(tx.mine).toFixed(2);
    state.myShareEdited = true;
    document.getElementById('shared-payer').value = tx.payerMemberId ? 'someone-else' : 'you';
    document.getElementById('payer-name').value = tx.payerName === 'You' ? '' : tx.payerName;
    document.getElementById('account').innerHTML = state.accounts.filter(account => account.currency === tx.currency).map(account =>
      '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
    ).join('');
    if (tx.accountId) document.getElementById('account').value = tx.accountId;
    document.querySelector('.voice-entry').classList.add('hidden');
    document.querySelector('.ai-privacy-note').classList.add('hidden');
    document.querySelector('.receipt-picker').classList.add('hidden');
    syncPayerFields();
    updateSplitPreview();
  } else if (tx.kind === 'transfer') {
    document.getElementById('source-account').value = tx.sourceAccountId;
    updateTransferDestinationOptions();
    document.getElementById('destination-account').value = tx.destinationAccountId;
  } else {
    document.getElementById('account').innerHTML = state.accounts.filter(account => account.currency === tx.currency).map(account =>
      '<option value="' + esc(account.id) + '">' + esc(account.name) + ' · ' + esc(account.currency) + '</option>'
    ).join('');
    document.getElementById('account').value = tx.accountId;
    if (tx.kind === 'personal_expense') document.getElementById('category').value = tx.category;
    if (tx.kind === 'expense_refund') document.getElementById('category').value = tx.category;
    if (tx.kind === 'balance_adjustment') document.getElementById('adjustment-direction').value = tx.adjustmentDirection;
  }
}

function closeModal() {
  document.getElementById('transaction-modal').classList.add('hidden');
  document.body.style.overflow = '';
  document.getElementById('expense-form').reset();
  document.getElementById('entry-kind').disabled = false;
  document.getElementById('group-name').readOnly = false;
  document.querySelector('.voice-entry').classList.remove('hidden');
  document.querySelector('.ai-privacy-note').classList.remove('hidden');
  document.querySelector('.receipt-picker').classList.remove('hidden');
  state.editingTransactionId = null;
  clearReceiptSelection();
  document.getElementById('form-error').classList.add('hidden');
  state.myShareEdited = false;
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
  document.getElementById('transfer-fields').classList.toggle('hidden', !transfer);
  document.getElementById('adjustment-fields').classList.toggle('hidden', !adjustment);
  document.querySelector('.voice-entry').classList.remove('hidden');
  document.querySelector('.ai-privacy-note').classList.remove('hidden');
  const titles = { personal_expense:'Add an expense', income:'Record income', expense_refund:'Record a purchase refund', transfer:'Transfer between accounts', balance_adjustment:'Adjust an account balance', shared_expense:'Split an expense' };
  document.getElementById('modal-title').textContent = titles[kind] || 'Add a transaction';
  document.getElementById('category').required = expense || shared;
  document.getElementById('source-account').required = transfer;
  document.getElementById('destination-account').required = transfer;
  syncPayerFields();
  if (shared) updateSplitPreview();
}
function syncPayerFields() {
  const shared = state.entryKind === 'shared_expense';
  const other = shared && document.getElementById('shared-payer').value === 'someone-else';
  document.getElementById('payer-name-field').classList.toggle('hidden', !other);
  const needsAccount = !['shared_expense', 'transfer'].includes(state.entryKind) || (shared && !other);
  document.getElementById('account-field').classList.toggle('hidden', !needsAccount);
  document.getElementById('account').required = needsAccount;
  document.getElementById('account-field').firstChild.textContent = ['income', 'expense_refund'].includes(state.entryKind) ? 'Deposit into' : state.entryKind === 'balance_adjustment' ? 'Account' : 'Paid from';
}
function showToast(message) { const toast = document.getElementById('toast'); toast.textContent = message; toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 2600); }
function updateSplitPreview() {
  const total = Number(document.getElementById('amount').value || 0);
  const names = participantNames();
  const mineField = document.getElementById('my-share');
  if (!state.myShareEdited && total > 0) mineField.value = (Math.round(total * 100 / (names.length + 1)) / 100).toFixed(2);
  const mine = Number(mineField.value || 0);
  const group = document.getElementById('group-name').value.trim();
  const other = document.getElementById('shared-payer').value === 'someone-else';
  const payer = document.getElementById('payer-name').value.trim();
  const preview = document.getElementById('split-preview');
  const allMine = other && !names.length;
  if (allMine && total > 0 && !state.myShareEdited) mineField.value = total.toFixed(2);
  if (allMine && group && payer && total > 0 && Math.abs(Number(mineField.value || 0) - total) < 0.005) { preview.textContent = 'All of it is your expense: ' + money(total) + ' · paid by ' + payer + ' · you owe ' + money(total) + ' to ' + payer + '. Your personal account does not move.'; return; }
  if (!total || !group || !names.length || mine <= 0 || mine >= total) { preview.textContent = other ? 'Enter a total, group, and who paid. Leave "Split with" empty if all of it was yours.' : 'Enter a total, group, at least one person, and your share to preview the split.'; return; }
  if (other && !payer) { preview.textContent = 'Your personal expense: ' + money(mine) + '. Add who paid to see the balance.'; return; }
  if (other) { preview.textContent = 'Your personal expense: ' + money(mine) + ' · paid by ' + payer + ' · you owe ' + money(mine) + ' to ' + payer + '. Your personal account does not move.'; return; }
  const shares = splitCents(total - mine, names.length);
  const low = Math.min(...shares), high = Math.max(...shares);
  preview.textContent = 'Your personal expense: ' + money(mine) + ' · ' + money(total) + ' leaves your account · each other person owes ' + (low === high ? money(low) : money(low) + '–' + money(high)) + '.';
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
async function findOrCreateGroup(name, names = []) {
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
  try { await findOrCreateGroup(name, names); renderAll(); closeGroupModal(); showToast(name + ' group saved to Supabase.'); }
  catch (error) { errorBox.textContent = error.message || 'Could not save this group.'; errorBox.classList.remove('hidden'); }
  finally { setBusy(button, false, 'Create group →'); }
}

async function saveTransaction(event) {
  event.preventDefault();
  const errorBox = document.getElementById('form-error');
  errorBox.classList.add('hidden');
  const type = state.entryKind;
  const shared = type === 'shared_expense';
  const transfer = type === 'transfer';
  const amount = Math.round(Number(document.getElementById('amount').value) * 100) / 100;
  const mine = Math.round(Number(document.getElementById('my-share').value) * 100) / 100;
  const title = document.getElementById('description').value.trim();
  const category = document.getElementById('category').value;
  const date = document.getElementById('date').value;
  const account = accountFor(document.getElementById('account').value);
  const sourceAccount = accountFor(document.getElementById('source-account').value);
  const destinationAccount = accountFor(document.getElementById('destination-account').value);
  const names = participantNames();
  const groupName = document.getElementById('group-name').value.trim();
  const paidByOther = document.getElementById('shared-payer').value === 'someone-else';
  const payerName = document.getElementById('payer-name').value.trim();
  if (!title || !amount || amount <= 0 || !date || (!shared && !transfer && !account) || (shared && !paidByOther && !account)) { errorBox.textContent = 'Enter the description, amount, date, and a valid account.'; errorBox.classList.remove('hidden'); return; }
  if (transfer && (!sourceAccount || !destinationAccount || sourceAccount.id === destinationAccount.id || sourceAccount.currency !== destinationAccount.currency)) { errorBox.textContent = 'Choose two different accounts with the same currency. Cross-currency transfers need an exchange-rate rule first.'; errorBox.classList.remove('hidden'); return; }
  // Someone else paid and nobody else shares it: the whole bill is the owner's expense, owed to the payer.
  const allMine = shared && paidByOther && !names.length;
  if (shared && allMine && (!groupName || !payerName || Math.abs(mine - amount) >= 0.005)) { errorBox.textContent = 'Add a group and who paid. With nobody else in the split, your share must be the full amount.'; errorBox.classList.remove('hidden'); return; }
  if (shared && !allMine && (!groupName || !names.length || mine <= 0 || mine >= amount || amount - mine < names.length * 0.01 || (paidByOther && !payerName))) { errorBox.textContent = 'Add a group, at least one other person, who paid, and a personal share that leaves at least one cent for each participant.'; errorBox.classList.remove('hidden'); return; }
  const button = document.querySelector('#expense-form button[type="submit"]');
  const submitLabel = state.editingTransactionId ? 'Save changes →' : 'Save transaction →';
  setBusy(button, true);
  try {
    const editing = state.transactions.find(tx => tx.id === state.editingTransactionId);
    if (state.editingTransactionId && !editing) throw new Error('This transaction is no longer available. Refresh and try again.');
    if (editing?.kind === 'shared') {
      const existingGroup = groupFor(editing.groupId);
      if (!existingGroup || existingGroup.name.toLowerCase() !== groupName.toLowerCase()) throw new Error('The shared group changed. Refresh and try again.');
      const group = await findOrCreateGroup(groupName, paidByOther ? names.concat([payerName]) : names);
      const memberRows = [];
      for (const name of names) memberRows.push(await upsertMember(group.id, name));
      const payer = paidByOther ? await upsertMember(group.id, payerName) : null;
      const otherShares = splitCents(amount - mine, memberRows.length);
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
        source_account_id:sourceAccount.id, destination_account_id:destinationAccount.id,
        confirmed_at:new Date().toISOString()
      };
      else {
        updates = { description:title, occurred_at:date + 'T12:00:00', amount, currency:account.currency, account_id:account.id, confirmed_at:new Date().toISOString() };
        if (type === 'personal_expense') updates.category = category;
        if (type === 'expense_refund') updates.category = category || 'Purchase refund';
        if (type === 'income') updates.category = 'Income';
        if (type === 'balance_adjustment') {
          updates.category = 'Balance adjustment';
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
        currency:sourceAccount.currency, source_account_id:sourceAccount.id, destination_account_id:destinationAccount.id,
        capture_source:state.pendingReceipt ? 'receipt' : 'manual', confirmed_at:new Date().toISOString()
      }).select('id').single();
      if (result.error) throw result.error;
      try { await attachReceipt(result.data.id); }
      catch (error) { await db.from('transactions').delete().eq('id', result.data.id); throw error; }
    } else if (shared) {
      const group = await findOrCreateGroup(groupName, paidByOther ? names.concat([payerName]) : names);
      const memberRows = [];
      for (const name of names) memberRows.push(await upsertMember(group.id, name));
      const payer = paidByOther ? await upsertMember(group.id, payerName) : null;
      const created = await db.from('transactions').insert({
        type:'shared_expense', status:'draft', description:title, occurred_at:date + 'T12:00:00', amount,
        currency:account?.currency || 'USD', category, account_id:paidByOther ? null : account.id,
        group_id:group.id, payer_member_id:payer?.id || null, capture_source:state.pendingReceipt ? 'receipt' : 'manual'
      }).select().single();
      if (created.error) throw created.error;
      const transaction = created.data;
      const otherShares = splitCents(amount - mine, memberRows.length);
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
      if (type === 'income') row.category = 'Income';
      if (type === 'balance_adjustment') {
        row.category = 'Balance adjustment';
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
      catch (error) { showToast('Transaction saved. Reopen Help to finish setup.'); return; }
    }
    showToast(shared ? 'Shared expense saved to Supabase.' : transfer ? 'Transfer saved to Supabase.' : 'Transaction saved to Supabase.');
  } catch (error) { errorBox.textContent = error.message || 'Could not save this transaction.'; errorBox.classList.remove('hidden'); }
  finally { setBusy(button, false, submitLabel); }
}

document.getElementById('today-label').textContent = new Date().toLocaleDateString('en-US', { weekday:'long', month:'long', day:'numeric', year:'numeric' }).toUpperCase();
document.getElementById('auth-form').addEventListener('submit', beginAuthentication);
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  document.querySelectorAll('.install-button').forEach(button => button.classList.remove('hidden'));
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  document.querySelectorAll('.install-button').forEach(button => button.classList.add('hidden'));
  showToast('Buddi was added to your home screen.');
});
document.querySelectorAll('.install-button').forEach(button => button.addEventListener('click', async () => {
  if (!installPrompt) return;
  await installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  document.querySelectorAll('.install-button').forEach(item => item.classList.add('hidden'));
}));
document.getElementById('sign-out').addEventListener('click', async () => { await db.auth.signOut(); state.user = null; showAuth(); setAuthStep('email'); });
document.getElementById('auth-email').addEventListener('input', () => { if (state.authStep === 'code') setAuthStep('email'); });
document.querySelectorAll('.nav-item,[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
document.getElementById('mobile-menu').addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
document.getElementById('add-expense').addEventListener('click', () => openModal());
document.getElementById('add-expense-transactions').addEventListener('click', () => openModal());
document.getElementById('upload-history').addEventListener('click', () => document.getElementById('history-file').click());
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
document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeModal(); closeGroupModal(); closeAccountModal(); closeSettlementModal(); closeBudgetModal(); closeHistoryPreview(); if (!document.getElementById('setup-modal').classList.contains('hidden')) skipSetup(); } });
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
document.getElementById('create-account-group').addEventListener('click', createAccountGroup);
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
  const button = event.target.closest('[data-edit-account]');
  if (button) openAccountModal(accountFor(button.dataset.editAccount));
});
document.getElementById('account-page-list').addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch') return;
  const accountHandle = event.target.closest('[data-drag-account]');
  const groupHandle = event.target.closest('[data-drag-group]');
  if (!accountHandle && !groupHandle) return;
  event.preventDefault();
  touchAccountDrag = {
    drag:accountHandle ? { type:'account', id:accountHandle.dataset.dragAccount } : { type:'group', name:groupHandle.dataset.dragGroup },
    handle:accountHandle || groupHandle,
    startX:event.clientX,
    startY:event.clientY,
    lastX:event.clientX,
    lastY:event.clientY,
    started:false
  };
  try { (accountHandle || groupHandle).setPointerCapture(event.pointerId); } catch {}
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
    touchAccountDrag.handle.closest('.account-page-row,.account-page-group')?.classList.add('dragging');
  }
  trackTouchAccountDrop();
  updateAccountDragAutoScroll(event.clientY);
});
function endTouchAccountDrag() {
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
  const groupHandle = event.target.closest('[data-drag-group]');
  if (accountHandle) {
    activeAccountDrag = { type:'account', id:accountHandle.dataset.dragAccount };
    accountHandle.closest('.account-page-row')?.classList.add('dragging');
  } else if (groupHandle) {
    activeAccountDrag = { type:'group', name:groupHandle.dataset.dragGroup };
    groupHandle.closest('.account-page-group')?.classList.add('dragging');
  } else return;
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
document.getElementById('budget-currency').addEventListener('change', () => refreshBudgetCategoryOptions(document.getElementById('budget-category').value));
document.getElementById('budget-grid').addEventListener('click', event => {
  const edit = event.target.closest('[data-edit-budget]');
  const remove = event.target.closest('[data-delete-budget]');
  if (edit) openBudgetModal(state.budgets.find(budget => budget.id === edit.dataset.editBudget));
  if (remove) deleteBudget(remove.dataset.deleteBudget);
});
document.getElementById('close-history-preview').addEventListener('click', closeHistoryPreview);
document.getElementById('dismiss-history-preview').addEventListener('click', closeHistoryPreview);
document.getElementById('import-history').addEventListener('click', importHistoryPreview);
document.getElementById('history-preview-modal').addEventListener('click', event => { if (event.target.id === 'history-preview-modal') closeHistoryPreview(); });
document.getElementById('history-mapping').addEventListener('change', event => {
  if (historyPreviewContext) historyPreviewContext.mappingDirty = true;
  document.getElementById('import-history').disabled = true;
  if (event.target.id === 'history-sheet-select') {
    const info = selectedHistorySheetInfo(event.target.value, historySheetInfo(historyPreviewContext.workbook, historyPreviewContext.XLSX, event.target.value).headerRow);
    renderHistoryMappingControls(event.target.value, info.headerRow);
  } else if (event.target.id === 'history-header-row') {
    renderHistoryMappingControls(document.getElementById('history-sheet-select').value, event.target.value);
  }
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
document.getElementById('group-detail-activity').addEventListener('click', event => {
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
document.getElementById('entry-kind').addEventListener('change', event => setKind(event.target.value));
document.getElementById('source-account').addEventListener('change', updateTransferDestinationOptions);
document.getElementById('amount').addEventListener('input', updateSplitPreview);
document.getElementById('friends').addEventListener('input', updateSplitPreview);
document.getElementById('my-share').addEventListener('input', () => { state.myShareEdited = true; updateSplitPreview(); });
document.getElementById('shared-payer').addEventListener('change', () => { syncPayerFields(); updateSplitPreview(); });
document.getElementById('payer-name').addEventListener('input', updateSplitPreview);
document.getElementById('group-name').addEventListener('change', () => {
  const group = state.groups.find(item => item.name.toLowerCase() === document.getElementById('group-name').value.trim().toLowerCase());
  if (group?.members?.length && !document.getElementById('friends').value.trim()) document.getElementById('friends').value = group.members.map(member => member.display_name).join(', ');
  state.myShareEdited = false;
  updateSplitPreview();
});
document.getElementById('expense-form').addEventListener('submit', saveTransaction);
document.getElementById('receipt-file').addEventListener('change', event => {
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
document.getElementById('remove-receipt').addEventListener('click', clearReceiptSelection);
document.getElementById('read-receipt').addEventListener('click', readReceiptWithAi);
for (const listId of ['recent-transactions', 'all-transactions']) document.getElementById(listId).addEventListener('click', event => {
  const button = event.target.closest('[data-receipt-path]');
  if (button) openPrivateReceipt(button.dataset.receiptPath);
  const edit = event.target.closest('[data-edit-transaction]');
  if (edit) openTransactionEdit(edit.dataset.editTransaction);
});
document.getElementById('transaction-search').addEventListener('input', renderTransactions);
for (const id of ['filter-type', 'filter-currency', 'filter-start-date', 'filter-end-date']) document.getElementById(id).addEventListener('change', renderTransactions);
document.getElementById('transaction-filters-toggle').addEventListener('click', event => {
  const panel = document.getElementById('transaction-filters');
  const expanded = panel.classList.toggle('hidden') === false;
  event.currentTarget.setAttribute('aria-expanded', String(expanded));
});
document.getElementById('clear-transaction-filters').addEventListener('click', () => {
  document.getElementById('transaction-search').value = '';
  document.getElementById('filter-type').value = 'all';
  document.getElementById('filter-currency').value = 'all';
  document.getElementById('filter-start-date').value = '';
  document.getElementById('filter-end-date').value = '';
  renderTransactions();
});
document.getElementById('export-transactions').addEventListener('click', exportTransactionsCsv);
document.getElementById('invite-friend').addEventListener('click', () => showToast('Add people while creating a group or recording a shared expense.'));
document.getElementById('add-account-page').addEventListener('click', openAccountModal);
document.getElementById('add-budget').addEventListener('click', () => openBudgetModal());
document.getElementById('learn-more').addEventListener('click', () => showToast('One calm home for your money and your people.'));
document.getElementById('search-toggle').addEventListener('click', () => { setView('transactions'); document.getElementById('transaction-search').focus(); });
document.getElementById('spend-currency').addEventListener('change', event => {
  state.spendCurrency = event.target.value;
  renderLegend();
});
document.getElementById('help-button').addEventListener('click', () => openSetup(0));
async function suggestTransactionDraft() {
  const button = document.getElementById('ai-draft-button');
  const status = document.getElementById('voice-status');
  const text = document.getElementById('description').value.trim();
  if (text.length < 4) { status.textContent = 'Enter or dictate a transaction description first.'; document.getElementById('description').focus(); return; }
  setBusy(button, true, 'Suggest fields');
  status.textContent = 'Preparing a draft…';
  try {
    const result = await db.functions.invoke('parse-transaction', { body: { text } });
    if (result.error) {
      let message = result.error.message || 'Could not prepare a draft. Complete the fields manually.';
      try { message = (await result.error.context.json()).error || message; } catch {}
      throw new Error(message);
    }
    const draft = result.data?.draft;
    if (!draft) throw new Error('No draft was returned. Complete the fields manually.');
    if (['personal_expense', 'income', 'transfer', 'balance_adjustment', 'shared_expense'].includes(draft.transactionType)) setKind(draft.transactionType);
    if (draft.description) document.getElementById('description').value = draft.description;
    if (Number(draft.amount) > 0) document.getElementById('amount').value = draft.amount;
    if (/^\d{4}-\d{2}-\d{2}$/.test(draft.date || '')) document.getElementById('date').value = draft.date;
    if (draft.category && [...document.getElementById('category').options].some(option => option.value === draft.category || option.text === draft.category)) document.getElementById('category').value = draft.category;

    if (draft.currency === 'USD' || draft.currency === 'PEN') {
      const matchingAccount = state.accounts.find(account => account.currency === draft.currency);
      if (matchingAccount && draft.transactionType !== 'transfer') document.getElementById('account').value = matchingAccount.id;
    }
    if (draft.transactionType === 'transfer') {
      const source = state.accounts.find(account => account.name.toLowerCase() === (draft.sourceAccountHint || '').toLowerCase());
      if (source) document.getElementById('source-account').value = source.id;
      updateTransferDestinationOptions();
      const destination = state.accounts.find(account => account.name.toLowerCase() === (draft.destinationAccountHint || '').toLowerCase() && account.currency === accountFor(document.getElementById('source-account').value)?.currency);
      if (destination) document.getElementById('destination-account').value = destination.id;
    }
    if (draft.transactionType === 'balance_adjustment' && ['increase', 'decrease'].includes(draft.adjustmentDirection)) document.getElementById('adjustment-direction').value = draft.adjustmentDirection;
    if (draft.transactionType === 'shared_expense') {
      if (draft.groupName) document.getElementById('group-name').value = draft.groupName;
      if (draft.participants?.length) document.getElementById('friends').value = draft.participants.join(', ');
      if (draft.payer === 'someone_else') {
        document.getElementById('shared-payer').value = 'someone-else';
        if (draft.payerName) document.getElementById('payer-name').value = draft.payerName;
      } else if (draft.payer === 'you') document.getElementById('shared-payer').value = 'you';
      syncPayerFields();
      if (Number(draft.ownerShare) > 0) {
        document.getElementById('my-share').value = draft.ownerShare;
        state.myShareEdited = true;
      } else state.myShareEdited = false;
      updateSplitPreview();
    }
    status.textContent = (draft.clarifyingQuestion ? draft.clarifyingQuestion + ' ' : '') + 'Draft filled in. Review every field before saving.';
  } catch (error) {
    status.textContent = error.message || 'Could not prepare a draft. Complete the fields manually.';
  } finally { setBusy(button, false, 'Suggest fields'); }
}
document.getElementById('ai-draft-button').addEventListener('click', suggestTransactionDraft);
document.getElementById('voice-button').addEventListener('click', () => {
  const status = document.getElementById('voice-status');
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) { status.textContent = 'Voice input is not supported in this browser. Type your expense instead.'; return; }
  const recognition = new Recognition();
  recognition.lang = navigator.language?.toLowerCase().startsWith('es') ? 'es-ES' : 'en-US';
  recognition.interimResults = false;
  status.textContent = 'Listening…';
  recognition.onresult = event => {
    const phrase = event.results[0][0].transcript;
    status.textContent = 'Captured. Tap Suggest fields to prepare an editable draft.';
    document.getElementById('description').value = phrase;
    updateSplitPreview();
  };
  recognition.onerror = () => { status.textContent = 'Could not hear that clearly. Please type the details.'; };
  recognition.start();
});

(async function initialize() {
  showAuth();
  setAuthStep('email');
  try {
    const result = await db.auth.getSession();
    if (result.error) throw result.error;
    if (result.data.session) await openWorkspace(result.data.session);
  } catch (error) {
    showAuthError('Supabase local is unavailable. Start it with “supabase start” and refresh. ' + (error.message || ''));
  }
})();
