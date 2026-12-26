/* Entry UI: the roomy "Add transaction" form.
   Display only. It never renames or changes an account or a transaction:
   - big segmented control for the transaction type (mirrors #entry-kind)
   - "Paid from" as a small combobox (mirrors #account, which stays in the page and keeps working)
   - a currency toggle next to the amount that moves to the same-name account in the other currency */
(function () {
  const modal = document.getElementById('transaction-modal');
  const kindSelect = document.getElementById('entry-kind');
  const accountSelect = document.getElementById('account');
  const accountField = document.getElementById('account-field');
  const amountLabel = document.getElementById('amount')?.closest('label');
  if (!modal || !kindSelect || !accountSelect || !accountField) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  modal.classList.add('tx-roomy');

  /* ---------- Transaction type: large segmented control ---------- */
  const SHORT = { personal_expense:'Expense', income:'Income', expense_refund:'Refund', transfer:'Transfer', balance_adjustment:'Adjust', shared_expense:'Shared' };
  const typeLabel = kindSelect.closest('label');
  const seg = document.createElement('div');
  seg.className = 'kind-seg'; seg.id = 'kind-seg'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Transaction type');
  typeLabel?.parentNode.insertBefore(seg, typeLabel);
  function renderSeg() {
    const html = [...kindSelect.options].filter(option => !option.hidden).map(option => '<button type="button" data-kind="' + esc(option.value) + '" aria-pressed="' + (option.value === kindSelect.value) + '"' + (option.disabled ? ' disabled' : '') + '>' + esc(SHORT[option.value] || option.textContent.trim()) + '</button>').join('');
    if (seg.dataset.html !== html) { seg.dataset.html = html; seg.innerHTML = html; }
  }
  seg.addEventListener('click', event => {
    const button = event.target.closest('[data-kind]');
    if (!button || button.disabled || kindSelect.value === button.dataset.kind) return;
    kindSelect.value = button.dataset.kind;
    kindSelect.dispatchEvent(new Event('change', { bubbles:true }));
    renderSeg();
  });
  kindSelect.addEventListener('change', renderSeg);

  /* ---------- Accounts: show the name, not the currency code ---------- */
  const accountById = id => state.accounts.find(account => account.id === id);
  const codes = () => new Set(['USD', 'PEN', 'EUR'].concat(state.accounts.map(account => String(account.currency || '').toUpperCase())).filter(Boolean));
  // "BCP PEN" -> "BCP". Only a trailing code that is a currency is removed, and only for display.
  function baseName(account) {
    const name = String(account?.name || '').trim();
    const match = name.match(/^(.*?)[\s·\-–]+([A-Za-z]{3})$/);
    return match && match[1].trim() && codes().has(match[2].toUpperCase()) ? match[1].trim() : name;
  }
  const recentOrder = () => {
    const seen = [];
    for (const tx of state.transactions.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))) if (tx.accountId && !seen.includes(tx.accountId)) seen.push(tx.accountId);
    return seen;
  };
  const combo = document.createElement('div');
  combo.className = 'acct-combo'; combo.id = 'acct-combo';
  combo.innerHTML = '<button type="button" class="acct-current" id="acct-current" aria-haspopup="listbox" aria-expanded="false"></button><div class="acct-panel hidden" id="acct-panel"><input type="search" id="acct-filter" placeholder="Type to find an account" autocomplete="off" aria-label="Find an account"><div class="acct-list" id="acct-list" role="listbox"></div></div>';
  accountField.appendChild(combo);
  const currentBtn = combo.querySelector('#acct-current'), panel = combo.querySelector('#acct-panel'), filter = combo.querySelector('#acct-filter'), list = combo.querySelector('#acct-list');
  const wordIn = (text, code) => new RegExp('(^|[^A-Za-z])' + code + '([^A-Za-z]|$)', 'i').test(text);
  // The groups Buddi already keeps for accounts (accounts.group_name), in the order set on the Accounts page.
  function groupsOf(accounts) {
    const order = (typeof accountLayout === 'function' ? accountLayout().groups : []).map(name => name.toLowerCase());
    const by = new Map();
    for (const account of accounts) { const name = typeof accountGroupName === 'function' ? accountGroupName(account) : (String(account.group_name || '').trim() || 'Others'); const key = name.toLowerCase(); if (!by.has(key)) by.set(key, { name, items:[] }); by.get(key).items.push(account); }
    const rank = key => { const index = order.indexOf(key); return index < 0 ? 999 : index; };
    return [...by.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[1].name.localeCompare(b[1].name)).map(entry => entry[1]);
  }
  // One chip per name inside a group. Accounts that differ only by currency ("Visa" in PEN and in USD) are ONE chip; the currency is chosen apart.
  // Two accounts with the same name and the same currency are never merged: each keeps its own chip and its full stored name.
  function entriesOf(accounts) {
    return groupsOf(accounts).map(group => {
      const buckets = new Map(), entries = [];
      for (const account of group.items) { const key = baseName(account).toLowerCase(); if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(account); }
      for (const items of buckets.values()) {
        if (new Set(items.map(item => item.currency)).size === items.length) entries.push({ accounts:items, label:baseName(items[0]), split:false });
        else for (const item of items) entries.push({ accounts:[item], label:String(item.name || '').trim(), split:true });
      }
      return { name:group.name, entries };
    });
  }
  const flatEntries = () => entriesOf(options()).flatMap(group => group.entries);
  const entryOfAccount = account => flatEntries().find(entry => entry.accounts.some(item => item.id === account?.id));
  const used = account => { const at = recentOrder().indexOf(account.id); return at < 0 ? 9999 : at; };
  const entryUse = entry => Math.min(...entry.accounts.map(used));
  // No currency tag unless it is needed: a name with one currency shows only the name.
  const tagOf = (entry, account) => (entry.accounts.length > 1 || entry.split) && account?.currency && !wordIn(entry.label, account.currency) ? '<span class="acct-cur">' + esc(account.currency) + '</span>' : '';
  function renderCurrent() {
    const account = accountById(accountSelect.value), entry = entryOfAccount(account);
    const html = account && entry ? '<span class="acct-name">' + esc(entry.label) + '</span>' + tagOf(entry, account) : '<span class="acct-name acct-none">Choose an account</span>';
    if (currentBtn.dataset.html !== html) { currentBtn.dataset.html = html; currentBtn.innerHTML = html; }
  }
  // The account a name stands for: the one already chosen, else the one used last for that name, else the currency already chosen.
  function targetOf(entry) {
    const chosen = accountById(accountSelect.value);
    if (entry.accounts.length === 1) return entry.accounts[0];
    if (entry.accounts.some(item => item.id === chosen?.id)) return chosen;
    const last = entry.accounts.filter(item => used(item) < 9999).sort((x, y) => used(x) - used(y))[0];
    return last || entry.accounts.find(item => item.currency === chosen?.currency) || entry.accounts[0];
  }
  function options() { return [...accountSelect.options].map(option => accountById(option.value)).filter(Boolean); }
  function renderList() {
    const query = filter.value.trim().toLowerCase();
    const chipBtn = entry => '<button type="button" role="option" class="acct-row" data-acct="' + esc(entry.accounts.map(item => item.id).join(',')) + '" aria-selected="' + entry.accounts.some(item => item.id === accountSelect.value) + '"><span class="acct-name">' + esc(entry.label) + '</span>' + (entry.split ? tagOf(entry, entry.accounts[0]) : '') + '</button>';
    const byUse = (x, y) => entryUse(x) - entryUse(y) || x.label.localeCompare(y.label);
    const groups = entriesOf(options()).map(group => ({ name:group.name, entries:group.entries.filter(entry => !query || (entry.label + ' ' + group.name + ' ' + entry.accounts.map(item => item.name + ' ' + item.currency).join(' ')).toLowerCase().includes(query)) })).filter(group => group.entries.length);
    if (!groups.length) { list.innerHTML = '<small class="acct-group">No account matches.</small>'; return; }
    if (query) { list.innerHTML = '<div class="acct-grid">' + groups.flatMap(group => group.entries).sort(byUse).map(chipBtn).join('') + '</div>'; return; }
    const total = groups.reduce((sum, group) => sum + group.entries.length, 0), top = groups.flatMap(group => group.entries).filter(entry => entryUse(entry) < 3).sort(byUse);
    let html = total > 6 && top.length ? '<small class="acct-group">Recent</small><div class="acct-grid">' + top.map(chipBtn).join('') + '</div>' : '';
    for (const group of groups) html += '<small class="acct-group">' + esc(group.name) + '</small><div class="acct-grid">' + group.entries.slice().sort(byUse).map(chipBtn).join('') + '</div>';
    list.innerHTML = html;
  }
  function openPanel(open) {
    panel.classList.toggle('hidden', !open); currentBtn.setAttribute('aria-expanded', String(open));
    if (open) { filter.value = ''; renderList(); setTimeout(() => filter.focus(), 30); }
  }
  currentBtn.addEventListener('click', () => openPanel(panel.classList.contains('hidden')));
  filter.addEventListener('input', renderList);
  filter.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.stopPropagation(); openPanel(false); currentBtn.focus(); }
    if (event.key === 'Enter') { event.preventDefault(); list.querySelector('.acct-row')?.click(); }
  });
  function pick(id) {
    if (!id || accountSelect.value === id) return;
    accountSelect.value = id;
    accountSelect.dispatchEvent(new Event('change', { bubbles:true }));
  }
  list.addEventListener('click', event => { const row = event.target.closest('[data-acct]'); if (!row) return; const ids = row.dataset.acct.split(','), entry = flatEntries().find(item => item.accounts.map(x => x.id).join(',') === row.dataset.acct); pick(entry ? targetOf(entry).id : ids[0]); openPanel(false); renderCurrent(); renderCurrency(); currentBtn.focus(); });
  document.addEventListener('click', event => { if (!panel.classList.contains('hidden') && !combo.contains(event.target)) openPanel(false); });

  /* ---------- Currency next to the amount ---------- */
  const toggle = document.createElement('span');
  toggle.className = 'tx-currency-toggle'; toggle.id = 'tx-currency-toggle';
  amountLabel?.appendChild(toggle);
  const note = document.createElement('small');
  note.className = 'field-hint tx-currency-note hidden'; note.id = 'tx-currency-note';
  amountLabel?.appendChild(note);
  function renderCurrency() {
    const account = accountById(accountSelect.value);
    const editing = Boolean(state.editingTransactionId), off = !account || editing || accountField.classList.contains('hidden') || modal.classList.contains('trip-locked');
    toggle.classList.toggle('hidden', off);
    if (off) { note.classList.add('hidden'); return; }
    const mine = [...new Set(options().map(item => item.currency).concat(account.currency))].filter(Boolean).slice(0, 4);
    const html = mine.length < 2 ? '' : mine.map(code => '<button type="button" data-tx-cur="' + esc(code) + '" aria-pressed="' + (code === account.currency) + '">' + esc(code) + '</button>').join('');
    if (toggle.dataset.html !== html) { toggle.dataset.html = html; toggle.innerHTML = html; }
  }
  toggle.addEventListener('click', event => {
    const button = event.target.closest('[data-tx-cur]');
    if (!button) return;
    const account = accountById(accountSelect.value), code = button.dataset.txCur;
    if (!account || account.currency === code) return;
    const base = baseName(account).toLowerCase();
    const group = typeof accountGroupName === 'function' ? accountGroupName(account) : '', same = options().filter(item => item.currency === code && baseName(item).toLowerCase() === base), sibling = same.find(item => typeof accountGroupName === 'function' && accountGroupName(item) === group) || same[0];
    if (sibling) { note.classList.add('hidden'); pick(sibling.id); }
    else { note.textContent = 'No ' + code + ' account for ' + baseName(account); note.classList.remove('hidden'); }
    renderCurrent(); renderCurrency();
  });

  /* ---------- Keep the pieces in step with the app ---------- */
  function sync() { renderSeg(); renderCurrent(); renderCurrency(); }
  accountSelect.addEventListener('change', () => { note.classList.add('hidden'); sync(); });
  new MutationObserver(sync).observe(accountSelect, { childList:true, subtree:true });
  new MutationObserver(sync).observe(kindSelect, { childList:true, subtree:true, attributes:true, attributeFilter:['hidden', 'disabled'] });
  new MutationObserver(sync).observe(modal, { attributes:true, attributeFilter:['class', 'data-entry'] });
  new MutationObserver(sync).observe(accountField, { attributes:true, attributeFilter:['class'] });
  // Values set from code (voice fill, defaults) fire no event: look again while the form is open.
  setInterval(() => { if (!modal.classList.contains('hidden')) sync(); }, 500);
  sync();
})();

/* ---------- New account: any currency, not only USD and PEN ---------- */
(function () {
  const select = document.getElementById('new-account-currency');
  if (!select || typeof openAccountModal !== 'function') return;
  const COMMON = ['USD', 'PEN', 'EUR', 'MXN', 'ARS', 'CLP', 'COP', 'BRL', 'GBP', 'JPY', 'CAD', 'CHF', 'AUD', 'CNY', 'UYU', 'BOB'];
  const names = (() => { try { return new Intl.DisplayNames(['en'], { type:'currency' }); } catch { return null; } })();
  const nameOf = code => { try { const text = names && names.of(code); return text && text !== code ? text : ''; } catch { return ''; } };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  // The two original options stay as they are; any other code is added as an option so the select keeps working.
  function ensure(code) {
    if (!/^[A-Z]{3}$/.test(code || '') || [...select.options].some(option => option.value === code)) return;
    const option = document.createElement('option');
    option.value = code; option.textContent = nameOf(code) ? code + ' · ' + nameOf(code) : code;
    select.appendChild(option);
  }
  const box = document.createElement('div');
  box.className = 'currency-add';
  box.innerHTML = '<button type="button" class="text-link" id="currency-add-open">＋ currency</button><span class="currency-add-form hidden" id="currency-add-form"><input id="currency-add-input" list="currency-add-list" maxlength="3" placeholder="e.g. EUR" autocomplete="off" autocapitalize="characters" aria-label="Currency code, three letters"><datalist id="currency-add-list">' + COMMON.map(code => '<option value="' + code + '">' + esc(nameOf(code)) + '</option>').join('') + '</datalist><button type="button" class="secondary-button" id="currency-add-ok">Add</button></span><small class="field-hint currency-add-error hidden" id="currency-add-error" role="alert"></small>';
  select.closest('label').insertAdjacentElement('afterend', box);
  const open = box.querySelector('#currency-add-open'), form = box.querySelector('#currency-add-form'), input = box.querySelector('#currency-add-input'), error = box.querySelector('#currency-add-error');
  function reset() { form.classList.add('hidden'); error.classList.add('hidden'); input.value = ''; }
  function add() {
    const code = input.value.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) { error.textContent = 'Use a three-letter code such as EUR or MXN.'; error.classList.remove('hidden'); input.focus(); return; }
    try { new Intl.NumberFormat('en-US', { style:'currency', currency:code }); } catch { error.textContent = code + ' is not a currency code.'; error.classList.remove('hidden'); return; }
    ensure(code); select.value = code; select.dispatchEvent(new Event('change', { bubbles:true })); reset();
  }
  open.addEventListener('click', () => { form.classList.remove('hidden'); setTimeout(() => input.focus(), 30); });
  box.querySelector('#currency-add-ok').addEventListener('click', add);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); add(); } });
  input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z]/g, ''); error.classList.add('hidden'); });
  // Accounts already in other currencies must be selectable when they are edited.
  const baseOpen = openAccountModal;
  openAccountModal = function (account) {
    reset();
    for (const item of state.accounts.concat(state.archivedAccounts || [])) ensure(item.currency);
    ensure(account?.currency);
    return baseOpen.apply(this, arguments);
  };
  box.classList.toggle('hidden', false);
  // Locked currency (account has history): the add control goes away too.
  new MutationObserver(() => box.classList.toggle('hidden', select.disabled)).observe(select, { attributes:true, attributeFilter:['disabled'] });
})();

/* ---------- Small friction fixes ---------- */
(function () {
  const byId = id => document.getElementById(id);
  // A starting value of 0 / 0.00 is selected on focus, so typing 120 gives 120, not 0.00120.
  document.addEventListener('focusin', event => {
    const input = event.target;
    if (input && input.matches && input.matches('input[type=number]') && /^0(\.0+)?$/.test(input.value)) setTimeout(() => { try { input.select(); } catch {} }, 0);
  });
  // An error that appears below the sticky Save bar is brought into view; it clears when the form changes.
  const error = byId('form-error'), form = byId('expense-form');
  if (error && form) {
    new MutationObserver(() => { if (!error.classList.contains('hidden')) error.scrollIntoView({ block:'center', behavior:'smooth' }); }).observe(error, { attributes:true, attributeFilter:['class'] });
    const clear = () => { if (!error.classList.contains('hidden')) error.classList.add('hidden'); };
    form.addEventListener('input', clear); form.addEventListener('change', clear);
    byId('people-picker')?.addEventListener('click', clear);
  }
  // Sign-in by code: send a new one, or go back to change the email.
  byId('auth-resend')?.addEventListener('click', async () => {
    const email = byId('auth-email').value.trim().toLowerCase(), button = byId('auth-resend');
    if (!email || typeof db === 'undefined') return;
    button.disabled = true;
    try { const result = await db.auth.signInWithOtp({ email, options:{ shouldCreateUser:true } }); if (result.error) throw result.error; byId('auth-error').classList.add('hidden'); if (typeof showToast === 'function') showToast('A new code is on its way.'); byId('auth-code').value = ''; byId('auth-code').focus(); }
    catch (problem) { if (typeof showAuthError === 'function') showAuthError(problem.message || 'Could not send a new code. Try again.'); }
    finally { button.disabled = false; }
  });
  byId('auth-change')?.addEventListener('click', () => { if (typeof setAuthStep === 'function') setAuthStep('email'); byId('auth-code').value = ''; byId('auth-email').focus(); });
})();
