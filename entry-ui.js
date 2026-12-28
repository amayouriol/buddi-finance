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

  /* ---------- Transaction type, and apart from it the operation ---------- */
  // Income, expense and a shared expense are what a transaction IS. A refund, a transfer between accounts and a balance adjustment are operations on money.
  const SHORT = { personal_expense:'Expense', income:'Income', expense_refund:'Reimbursement', transfer:'Transfer', balance_adjustment:'Adjustment', shared_expense:'Split' };
  const TYPES = ['personal_expense', 'income', 'shared_expense'], OPERATIONS = ['expense_refund', 'transfer', 'balance_adjustment'];
  const typeLabel = kindSelect.closest('label');
  const make = (id, title, label) => {
    const box = document.createElement('div');
    box.className = 'kind-block'; box.id = id + '-block';
    box.innerHTML = '<span class="kind-title">' + esc(title) + '</span><div class="kind-seg" id="' + id + '" role="group" aria-label="' + esc(label) + '"></div>';
    return box;
  };
  const typeBlock = make('kind-seg', 'Transaction type', 'Transaction type'), opBlock = make('op-seg', 'Operation type', 'Operation type');
  typeLabel?.parentNode.insertBefore(typeBlock, typeLabel); typeLabel?.parentNode.insertBefore(opBlock, typeLabel);
  const seg = typeBlock.querySelector('.kind-seg'), opSeg = opBlock.querySelector('.kind-seg');
  function renderSeg() {
    const options = [...kindSelect.options].filter(option => !option.hidden);
    const draw = (box, wrapper, kinds) => {
      const list = options.filter(option => kinds.includes(option.value));
      wrapper.classList.toggle('hidden', !list.length);
      const html = list.map(option => '<button type="button" data-kind="' + esc(option.value) + '" aria-pressed="' + (option.value === kindSelect.value) + '"' + (option.disabled ? ' disabled' : '') + '>' + esc(SHORT[option.value] || option.textContent.trim()) + '</button>').join('');
      if (box.dataset.html !== html) { box.dataset.html = html; box.innerHTML = html; }
    };
    draw(seg, typeBlock, TYPES); draw(opSeg, opBlock, OPERATIONS);
  }
  const pickKind = event => {
    const button = event.target.closest('[data-kind]');
    if (!button || button.disabled || kindSelect.value === button.dataset.kind) return;
    kindSelect.value = button.dataset.kind;
    kindSelect.dispatchEvent(new Event('change', { bubbles:true }));
    renderSeg();
  };
  seg.addEventListener('click', pickKind); opSeg.addEventListener('click', pickKind);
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

/* ---------- Group: choose it by icon and name, or make one right there ---------- */
(function () {
  const byId = id => document.getElementById(id);
  const modal = byId('transaction-modal'), field = byId('group-name-field'), input = byId('group-name');
  if (!modal || !field || !input) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  // The text field stays as the form's own data (voice, editing and saving all use it); the person picks from faces instead of typing.
  field.classList.add('picker-source');
  const box = document.createElement('div');
  box.className = 'group-picker hidden'; box.id = 'group-picker'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Group');
  box.innerHTML = '<span class="group-picker-title" id="group-picker-title">Which group?</span><div class="group-chips" id="group-chips"></div><div class="group-new hidden" id="group-new"><input id="group-new-name" maxlength="80" placeholder="Name of the new group" autocomplete="off" aria-label="Name of the new group" /><button type="button" class="primary-button" id="group-new-ok">Create</button><button type="button" class="cancel-button" id="group-new-cancel">Cancel</button></div><p class="form-error hidden" id="group-new-error" role="alert"></p>';
  field.insertAdjacentElement('afterend', box);
  const chips = box.querySelector('#group-chips'), creator = box.querySelector('#group-new'), nameInput = box.querySelector('#group-new-name'), problem = box.querySelector('#group-new-error');
  const groups = () => state.groups.filter(group => !isDirectGroup(group)).slice().sort((a, b) => a.name.localeCompare(b.name));
  function render() {
    const show = !field.classList.contains('hidden') && !modal.classList.contains('trip-split-form');
    box.classList.toggle('hidden', !show);
    if (!show) return;
    const wanted = input.value.trim().toLowerCase(), list = groups(), known = list.some(group => group.name.toLowerCase() === wanted);
    const chip = (group, on) => '<button type="button" class="group-chip' + (on ? ' is-picked' : '') + '" data-group="' + esc(group.id) + '" aria-pressed="' + on + '"><span class="group-chip-icon" aria-hidden="true">' + icon(groupIconOf(group)) + (on ? '<i>✓</i>' : '') + '</span><small>' + esc(group.name) + '</small></button>';
    const html = (wanted && !known ? '<button type="button" class="group-chip is-picked" data-group="" aria-pressed="true"><span class="group-chip-icon" aria-hidden="true">' + icon('users') + '<i>✓</i></span><small>' + esc(input.value.trim()) + '</small></button>' : '')
      + list.map(group => chip(group, group.name.toLowerCase() === wanted)).join('')
      + '<button type="button" class="group-chip group-chip-add" data-new-group aria-label="Create a new group"><span class="group-chip-icon" aria-hidden="true">+</span><small>New group</small></button>';
    if (chips.dataset.html !== html) { chips.dataset.html = html; chips.innerHTML = html; }
  }
  function choose(group) {
    const friends = byId('friends');
    input.value = group ? group.name : '';
    // A group brings its own people. They can still be taken off one by one.
    friends.value = group ? (group.members || []).map(member => member.display_name).join(', ') : '';
    byId('payer-name').value = ''; byId('shared-payer').value = 'you';
    friends.dispatchEvent(new Event('input', { bubbles:true }));
    input.dispatchEvent(new Event('input', { bubbles:true }));
    if (typeof syncPayerFields === 'function') syncPayerFields();
    if (typeof updateSplitPreview === 'function') updateSplitPreview();
    render();
  }
  chips.addEventListener('click', event => {
    if (event.target.closest('[data-new-group]')) { creator.classList.remove('hidden'); problem.classList.add('hidden'); nameInput.value = ''; nameInput.focus(); return; }
    const button = event.target.closest('[data-group]');
    if (!button) return;
    const group = state.groups.find(item => item.id === button.dataset.group);
    if (button.getAttribute('aria-pressed') === 'true') choose(null); else if (group) choose(group);
  });
  async function create() {
    const name = nameInput.value.replace(/\s+/g, ' ').trim(), ok = box.querySelector('#group-new-ok');
    if (!name) { problem.textContent = 'Write a name for the group.'; problem.classList.remove('hidden'); return; }
    ok.disabled = true;
    try { const group = await findOrCreateGroup(name, []); creator.classList.add('hidden'); choose(group); }
    catch (error) { problem.textContent = error.message || 'The group could not be created. Try again.'; problem.classList.remove('hidden'); }
    finally { ok.disabled = false; }
  }
  box.querySelector('#group-new-ok').addEventListener('click', create);
  box.querySelector('#group-new-cancel').addEventListener('click', () => creator.classList.add('hidden'));
  nameInput.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); create(); } });
  input.addEventListener('input', render); input.addEventListener('change', render);
  new MutationObserver(render).observe(field, { attributes:true, attributeFilter:['class'] });
  new MutationObserver(render).observe(modal, { attributes:true, attributeFilter:['class'] });
  setInterval(() => { if (!modal.classList.contains('hidden')) render(); }, 500);
  render();
})();

/* ---------- Category: type to find it, or add the one that is missing ---------- */
(function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const fold = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  function combo(selectId, noun) {
    const select = document.getElementById(selectId), label = select?.closest('label');
    if (!select || !label) return;
    label.classList.add('cat-combo-on');
    const box = document.createElement('div');
    box.className = 'cat-combo';
    box.innerHTML = '<button type="button" class="cat-current" aria-haspopup="listbox" aria-expanded="false"></button><div class="cat-panel hidden"><input type="search" placeholder="Type to find or add" autocomplete="off" maxlength="60" aria-label="Find or add a ' + noun + '"><div class="cat-list" role="listbox"></div></div>';
    label.appendChild(box);
    const current = box.querySelector('.cat-current'), panel = box.querySelector('.cat-panel'), input = box.querySelector('input'), list = box.querySelector('.cat-list');
    // A click inside the panel is not a click on the label, so it never reaches the hidden select.
    box.addEventListener('click', event => event.preventDefault());
    const names = () => [...select.options].filter(option => option.value).map(option => option.value);
    function renderCurrent() {
      const html = select.value ? '<span>' + esc(select.value) + '</span>' : '<span class="cat-none">' + esc(select.options[0]?.textContent || 'Choose') + '</span>';
      if (current.dataset.html !== html) { current.dataset.html = html; current.innerHTML = html; }
    }
    function renderList() {
      const typed = input.value.trim(), find = fold(typed), all = names(), shown = all.filter(name => !find || fold(name).includes(find));
      const canAdd = typed && typeof window.buddiNewCategory?.[selectId] === 'function' && state.categoriesEditable !== false && !all.some(name => fold(name) === find);
      list.innerHTML = shown.map(name => '<button type="button" role="option" class="cat-row" data-cat="' + esc(name) + '" aria-selected="' + (name === select.value) + '">' + esc(name) + '</button>').join('')
        + (!shown.length && !canAdd ? '<div class="cat-empty">Nothing matches.</div>' : '')
        + (canAdd ? '<button type="button" class="cat-row cat-add" data-cat-add="' + esc(typed) + '">＋ Add “' + esc(typed) + '”</button>' : '');
    }
    function open(on) {
      panel.classList.toggle('hidden', !on); current.setAttribute('aria-expanded', String(on));
      if (on) { input.value = ''; renderList(); setTimeout(() => input.focus(), 30); }
    }
    current.addEventListener('click', () => open(panel.classList.contains('hidden')));
    input.addEventListener('input', renderList);
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.stopPropagation(); open(false); current.focus(); }
      if (event.key === 'Enter') { event.preventDefault(); (list.querySelector('.cat-row:not(.cat-add)') && fold(input.value) !== '' && list.querySelectorAll('.cat-row:not(.cat-add)').length === 1 ? list.querySelector('.cat-row:not(.cat-add)') : list.querySelector('.cat-add') || list.querySelector('.cat-row'))?.click(); }
    });
    list.addEventListener('click', async event => {
      const add = event.target.closest('[data-cat-add]'), row = event.target.closest('[data-cat]');
      if (add) { add.disabled = true; try { await window.buddiNewCategory[selectId](add.dataset.catAdd); } finally { open(false); renderCurrent(); } return; }
      if (!row) return;
      select.value = row.dataset.cat; select.dispatchEvent(new Event('change', { bubbles:true }));
      open(false); renderCurrent(); current.focus();
    });
    document.addEventListener('click', event => { if (!panel.classList.contains('hidden') && !box.contains(event.target)) open(false); });
    select.addEventListener('change', renderCurrent);
    new MutationObserver(renderCurrent).observe(select, { childList:true, subtree:true });
    setInterval(() => { if (!document.getElementById('transaction-modal').classList.contains('hidden')) renderCurrent(); }, 500); // values set from code fire no event
    renderCurrent();
  }
  combo('category', 'category');
  combo('income-category', 'income source');
})();

/* ---------- Currencies: the ones the accounts really use, with USD always first ---------- */
(function () {
  const names = (() => { try { return new Intl.DisplayNames(['en'], { type:'currency' }); } catch { return null; } })();
  const nameOf = code => { try { const text = names && names.of(code); return text && text !== code ? text : ''; } catch { return ''; } };
  function codes(extra = []) {
    const weight = new Map([['USD', 1e9]]);
    for (const account of state.accounts.concat(state.archivedAccounts || [])) { const code = String(account.currency || '').toUpperCase(); if (code) weight.set(code, (weight.get(code) || 0) + 1000); }
    for (const tx of state.transactions) { const code = String(tx.currency || '').toUpperCase(); if (code) weight.set(code, (weight.get(code) || 0) + 1); }
    for (const code of extra) if (/^[A-Z]{3}$/.test(code) && !weight.has(code)) weight.set(code, 0);
    return [...weight.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(entry => entry[0]);
  }
  function fill(id, long, first) {
    const select = document.getElementById(id);
    if (!select) return;
    const keep = select.value, list = codes([keep]);
    const html = (first ? '<option value="all">' + first + '</option>' : '') + list.map(code => '<option value="' + code + '">' + (long && nameOf(code) ? code + ' · ' + nameOf(code) : code) + '</option>').join('');
    if (select.dataset.html !== html) { select.dataset.html = html; select.innerHTML = html; if ([...select.options].some(option => option.value === keep)) select.value = keep; }
  }
  function sync() { fill('filter-currency', false, 'All currencies'); fill('shared-currency', true); fill('bill-currency', true); }
  const baseRenderAll = renderAll;
  renderAll = function () { const result = baseRenderAll.apply(this, arguments); sync(); return result; };
  sync();
})();

/* ---------- Add transaction: full the first time, icons only afterwards; and a Home glow that follows the budget ---------- */
(function () {
  const compact = () => document.body.classList.toggle('qa-compact', Boolean(state.prefs && state.prefs.quickAddUsed));
  document.addEventListener('click', event => {
    if (!event.target.closest('[data-quick-add], [data-trip-register]') || (state.prefs && state.prefs.quickAddUsed)) return;
    if (typeof savePreferences === 'function') savePreferences({ quickAddUsed:true });
    compact();
  }, true);
  function mood() {
    const home = document.getElementById('overview-view');
    if (!home) return;
    const bars = [...document.querySelectorAll('#daily-budget .hb-track span')];
    const tone = bars.some(bar => bar.classList.contains('is-over')) ? 'over' : bars.some(bar => bar.classList.contains('is-near')) ? 'near' : 'ok';
    if (home.dataset.mood !== tone) home.dataset.mood = tone;
  }
  const baseRenderAll = renderAll;
  renderAll = function () { const result = baseRenderAll.apply(this, arguments); compact(); mood(); return result; };
  setInterval(() => { compact(); mood(); }, 2000);
  compact();
})();
