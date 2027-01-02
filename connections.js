// Shared expenses between two Buddi accounts. The database copies each person's part into their own ledger
// (see supabase/migrations/202612220005_connections.sql); here people connect, answer and correct.
document.addEventListener('DOMContentLoaded', () => {
  const byId = id => document.getElementById(id);
  const shared = { connections:[], items:[], groups:[], ready:false, loadedAt:0 };
  const samePerson = (a, b) => searchable(String(a || '').trim()) === searchable(String(b || '').trim());
  const shortDate = value => dateLabel(String(value).slice(0, 10));
  const itemFor = id => shared.items.find(item => item.transaction_id === id && item.recipient === state.user?.id && item.status === 'posted' && item.mode === 'share');
  // A payment of the person's own: a row of their bank that was recognised as what the other one recorded.
  const linkedFor = id => shared.items.find(item => item.transaction_id === id && item.recipient === state.user?.id && item.linked && item.status === 'posted');
  const connectionOf = item => shared.connections.find(connection => connection.id === item.connection_id);
  const nameOf = item => connectionOf(item)?.name || 'Someone';
  async function call(name, values) {
    const result = await db.rpc(name, values);
    if (result.error) throw result.error;
    return result.data;
  }

  async function loadShared() {
    const [connections, items] = await Promise.all([db.rpc('my_connections'), db.from('shared_items').select('*').not('status', 'in', '(cancelled,dismissed)').order('updated_at', { ascending:false }).limit(1000)]);
    // A database without this feature yet: the rest of Buddi works as before.
    if (connections.error || items.error) { Object.assign(shared, { connections:[], items:[], groups:[], ready:false }); return; }
    Object.assign(shared, { connections:connections.data || [], items:items.data || [], ready:true, loadedAt:Date.now() });
    const groups = await db.rpc('my_shared_groups'); // missing until its migration is applied: no group news then
    shared.groups = groups.data || [];
    await chooseCategories();
  }
  // Each person files the same dinner under their own category: what they used for that name or that kind of expense.
  async function chooseCategories() {
    const waiting = shared.items.filter(item => item.recipient === state.user?.id && item.status === 'posted' && item.transaction_id && !item.category_ready);
    if (!waiting.length) return;
    const all = state.transactions, ids = new Set(waiting.map(item => item.transaction_id));
    const mine = all.filter(tx => !ids.has(tx.id));
    for (const item of waiting) {
      const tx = all.find(other => other.id === item.transaction_id);
      if (!tx) continue;
      let category;
      state.transactions = mine; // the sender's category is not a habit of this person
      try { category = suggestCategory(tx.title) || categoryForType(transactionType(tx), ''); } finally { state.transactions = all; }
      try { await call('set_shared_category', { p_id:item.id, p_category:category || tx.category }); tx.category = category || tx.category; item.category_ready = true; }
      catch (error) { console.warn('Buddi could not choose a category:', error.message || error); }
    }
  }

  const baseLoad = loadWorkspaceData;
  loadWorkspaceData = async function () { const result = await baseLoad.apply(this, arguments); await loadShared(); return result; };
  const baseRender = renderAll;
  renderAll = function () { const result = baseRender.apply(this, arguments); renderInbox(); renderPersonLink(); return result; };
  const baseView = setView;
  setView = function (view) { const result = baseView.apply(this, arguments); if (view === 'person') setTimeout(renderPersonLink, 0); return result; };
  async function refresh(message) {
    await loadWorkspaceData();
    renderAll();
    if (message) showToast(message);
  }

  /* ---------- The same payment, already in the bank history ---------- */
  const totalOf = item => Math.round((Number(item.share) + (item.mode === 'paid' ? (item.others || []).reduce((sum, other) => sum + Number(other.share), 0) : 0)) * 100) / 100;
  const daysBetween = (later, earlier) => Math.round((Date.parse(String(later).slice(0, 10)) - Date.parse(String(earlier).slice(0, 10))) / 864e5);
  // Same money, same direction and close days. The name only puts the likely one first: the person always decides.
  function candidatesFor(item) {
    const kind = item.mode === 'settlement_received' ? 'income' : 'personal_expense', total = totalOf(item), taken = new Set(shared.items.map(other => other.transaction_id));
    const words = searchable(item.description).split(/[^a-z0-9]+/).filter(word => word.length > 2), alike = tx => words.some(word => searchable(tx.title).includes(word));
    return state.transactions.filter(tx => tx.kind === kind && tx.status !== 'draft' && tx.accountId && !taken.has(tx.id) && tx.currency === item.currency && Math.abs(tx.amount - total) < 0.005 && daysBetween(tx.date, item.occurred_at) >= -1 && daysBetween(tx.date, item.occurred_at) <= 5)
      .sort((a, b) => alike(b) - alike(a) || Math.abs(daysBetween(a.date, item.occurred_at)) - Math.abs(daysBetween(b.date, item.occurred_at))).slice(0, 8);
  }
  // Where a payment can go: a record that is already here, an account whose history does not cover that day, or no account at all.
  function placesFor(item) {
    const same = candidatesFor(item), day = String(item.occurred_at).slice(0, 10);
    const accounts = state.accounts.filter(account => account.currency === item.currency && !(account.history_through >= day));
    const usual = usualAccount(item.currency, item.mode === 'settlement_received')?.account.id;
    const debt = item.mode !== 'paid' || (item.others || []).some(other => other.name === nameOf(item));
    const picked = same.length ? '' : accounts.some(account => account.id === usual) ? 'account:' + usual : accounts[0] ? 'account:' + accounts[0].id : '';
    const option = (value, text) => '<option value="' + esc(value) + '"' + (value === picked ? ' selected' : '') + '>' + esc(text) + '</option>';
    const html = (picked ? '' : '<option value="" selected>Choose</option>')
      + (same.length ? '<optgroup label="It is already here">' + same.map(tx => option('same:' + tx.id, tx.title + ' · ' + shortDate(tx.date) + ' · ' + tx.account)).join('') + '</optgroup>' : '')
      + (accounts.length ? '<optgroup label="' + (item.mode === 'settlement_received' ? 'It is new, received in' : 'It is new, paid from') + '">' + accounts.map(account => option('account:' + account.id, account.name)).join('') + '</optgroup>' : '')
      + (debt ? '<optgroup label="It is in none of my accounts">' + option('none', 'Only change what we owe each other') + '</optgroup>' : '');
    return { same, html, covered:state.accounts.some(account => account.currency === item.currency && account.history_through >= day) };
  }

  /* ---------- What was pending before connecting, as one amount ---------- */
  const openingText = (opening, name, toMe) => opening.map(part => { const amount = Number(part.amount), sum = money(Math.abs(amount), part.currency); return toMe ? (amount > 0 ? 'you owe ' + name + ' ' + sum : name + ' owes you ' + sum) : (amount > 0 ? name + ' owes you ' + sum : 'you owe ' + name + ' ' + sum); }).join(' and ');
  async function offerOpening(boxId, name, expense) {
    const box = byId(boxId), asked = box.dataset.asked = name + '|' + (expense || '') + '|' + Date.now();
    box.classList.add('hidden'); box.innerHTML = '';
    if (!name) return;
    const result = await db.rpc('opening_preview', { p_person:name, p_expense:expense || null, p_today:localToday() });
    if (result.error || !result.data?.length || box.dataset.asked !== asked) return;
    box.innerHTML = '<label><input type="checkbox" checked /> <span>Also send what is pending from before: ' + esc(openingText(result.data, name, false)) + '.</span></label><small>It arrives as one starting balance, with a note that says it comes from you. ' + esc(name) + ' decides whether to add it.</small>';
    box.classList.remove('hidden');
  }
  const openingChosen = boxId => Boolean(byId(boxId).querySelector('input')?.checked);
  const inviteValues = (name, email, box) => ({ p_person:name, p_email:email, p_my_name:state.ownerName, p_opening:openingChosen(box), p_today:localToday() });

  /* ---------- Home: what is waiting for an answer ---------- */
  function renderInbox() {
    const box = byId('shared-inbox'), me = state.user?.id, cards = [];
    const card = (name, title, text, buttons, extra = '') => cards.push('<article class="shared-card"><span class="friend-avatar" aria-hidden="true">' + esc(String(name).trim().charAt(0).toUpperCase() || '?') + '</span><div class="shared-card-copy"><b>' + title + '</b>' + (text.startsWith('<') ? text : '<p>' + text + '</p>') + '</div><div class="shared-card-actions">' + extra + buttons + '</div></article>');
    const button = (action, id, label, main) => '<button type="button" class="' + (main ? 'primary-button' : 'secondary-button') + '" data-shared-action="' + action + '" data-id="' + esc(id) + '">' + label + '</button>';
    for (const connection of shared.connections) if (!connection.mine && connection.status === 'pending') {
      const who = esc(connection.name);
      // A name can be anything its owner typed, so the email stays one tap away to check who it is.
      card(connection.name, who + ' wants to share expenses with you', '<p>If you accept:</p><ul><li>When ' + who + ' adds an expense with you' + (connection.since ? ' dated ' + shortDate(connection.since) + ' or later' : '') + ', your part appears in your spending, your budget and what you owe.</li>' + (connection.first_title ? '<li>You also get “' + esc(connection.first_title) + '”, ' + shortDate(connection.first_date) + ', the expense they invited you from.</li>' : '') + '<li>You can change its category, or remove it if it is not yours.</li><li>' + who + ' never sees your accounts, your balances or your other expenses.</li></ul>' + (connection.opening?.length ? '<div class="opening-choice"><label><input type="checkbox" data-opening checked /> <span>Add the starting balance: ' + esc(openingText(connection.opening, connection.name, true)) + '.</span></label><small>These are shared expenses ' + who + ' recorded before inviting you, added up into one amount. It moves none of your accounts and is not part of your spending. If you do not recognise it, ask ' + who + ' for the details before you accept.</small></div>' : '') + '<details><summary>Is this the ' + who + ' you know?</summary>The invitation comes from ' + esc(connection.email) + '.</details>', button('decline', connection.id, 'Not now') + button('accept', connection.id, 'Accept', true));
    }
    for (const item of shared.items) {
      const who = esc(nameOf(item)), what = '“' + esc(item.description) + '”, ' + shortDate(item.occurred_at), amount = money(item.share, item.currency);
      if (item.recipient === me && item.status === 'waiting') {
        const places = placesFor(item), total = totalOf(item);
        const title = item.mode === 'paid' ? who + ' says you paid ' + money(total, item.currency) : item.mode === 'settlement_paid' ? who + ' says you paid them back ' + amount : who + ' says they paid you ' + amount;
        const text = (item.mode === 'paid' ? what + '. Your part is ' + amount + '. ' : shortDate(item.occurred_at) + '. ') + (places.same.length ? 'It may already be in your records. If it is, choose it so it does not count twice.' : places.covered ? 'It is not in the history you imported, so it will not move those accounts.' : item.mode === 'settlement_received' ? 'Where did it arrive?' : 'Which account did it come from?');
        card(nameOf(item), title, text, button('dismiss', item.id, 'Not right') + button('take', item.id, 'Save', true), '<select class="select-button" aria-label="Which payment is it?" data-shared-account="' + esc(item.id) + '">' + places.html + '</select>');
      } else if (item.recipient === me && item.status === 'changed') {
        const mine = state.transactions.find(tx => tx.id === item.transaction_id), again = item.linked && mine && Math.abs(mine.amount - totalOf(item)) >= 0.005;
        card(nameOf(item), who + ' changed ' + what, 'Now it says: ' + (item.mode === 'paid' ? 'you paid ' + money(totalOf(item), item.currency) + ' and your part is ' + amount : item.mode === 'share' ? 'they paid and your part is ' + amount : item.mode === 'info' ? 'you paid ' + amount + ' and had no part in it' : 'the repayment was ' + amount) + '. Your record has not changed.' + (again ? ' Your bank shows ' + money(mine.amount, mine.currency) + ', so if you follow the change you will choose the payment again.' : ''), button('mine', item.id, 'Keep mine') + button('follow', item.id, 'Follow the change', true));
      } else if (item.recipient === me && item.status === 'withdrawn') {
        card(nameOf(item), who + ' took out ' + what, 'You had confirmed it, so your record has not changed.' + (item.linked ? ' If you follow them, the payment stays in your account as a personal one.' : ''), button('mine', item.id, 'Keep mine') + button('follow', item.id, item.linked ? 'Make it personal' : 'Take it out', true));
      } else if (item.recipient === me && item.status === 'info') {
        card(nameOf(item), who + ' says you paid ' + amount + ' for them', what + '. You had no part in it. If you want to track it, record it as a loan.', button('dismiss', item.id, 'Got it'));
      } else if (item.sender === me && item.report && state.transactions.some(tx => tx.id === item.source_transaction_id)) {
        card(nameOf(item), item.report === 'not_mine' ? who + ' was not part of ' + what : who + ' says something is wrong in ' + what, (item.report === 'not_mine' ? 'They removed their part, ' + amount + ', from their Buddi. Your record has not changed.' : (item.report_note ? 'They wrote: “' + esc(item.report_note) + '”. ' : '') + 'Their part is ' + amount + '.'), button('keep', item.id, 'Leave it as it is') + button('fix', item.id, 'Fix it', true));
      }
    }
    box.innerHTML = cards.join('');
    box.classList.toggle('hidden', !cards.length);
    renderNews(cards.length);
  }

  /* ---------- Notifications: what other people did that concerns you ---------- */
  // What was already read is kept in this browser, one list per account.
  const newsKey = () => 'buddi-news:' + (state.user?.id || 'local');
  function readNews() { try { return JSON.parse(localStorage.getItem(newsKey())) || {}; } catch { return {}; } }
  function markNews(list) {
    const seen = readNews();
    for (const entry of list) seen[entry.id] = entry.version;
    try { localStorage.setItem(newsKey(), JSON.stringify(seen)); } catch {}
  }
  function newsList() {
    const seen = readNews(), list = [];
    const add = entry => list.push(Object.assign(entry, { unread:seen[entry.id] !== entry.version, changed:entry.id in seen && seen[entry.id] !== entry.version }));
    for (const connection of shared.connections) if (connection.mine && connection.status === 'accepted') add({ id:'c' + connection.id, version:'accepted', name:connection.name, title:connection.name + ' accepted your invitation', text:'New expenses you add together reach their Buddi.', date:'', person:connection.name });
    for (const connection of shared.connections) if (!connection.mine && connection.status === 'accepted' && connection.opening?.length) add({ id:'o' + connection.id, version:'added', name:connection.name, title:'Starting balance: ' + openingText(connection.opening, connection.name, true), text:'Shared expenses ' + connection.name + ' recorded before you connected. Ask them for the details.', date:'', person:connection.name });
    for (const group of shared.groups) {
      const connection = shared.connections.find(item => item.id === group.connection_id);
      if (connection) add({ id:'g' + group.member_id, version:group.group_name, name:connection.name, title:connection.name + ' added you to “' + group.group_name + '”', text:'Your part of its expenses will appear in your Buddi.', date:'', person:connection.name });
    }
    for (const item of shared.items) {
      const tx = item.recipient === state.user?.id && item.status === 'posted' && item.mode === 'share' && state.transactions.find(other => other.id === item.transaction_id);
      if (!tx) continue;
      const entry = { id:'i' + item.id, version:[Number(item.share).toFixed(2), item.currency, item.description, String(item.occurred_at).slice(0, 10)].join('|'), name:nameOf(item), text:'Your part is ' + money(item.share, item.currency) + ' · ' + tx.category + ' · ' + shortDate(tx.date), transaction:tx.id, date:item.updated_at };
      add(entry);
      entry.title = entry.name + (entry.changed ? ' changed “' : ' added “') + item.description + '”';
    }
    // Unread first; then the newest. What has no date goes after what does.
    return list.sort((a, b) => b.unread - a.unread || String(b.date).localeCompare(String(a.date)));
  }
  const newsRow = entry => '<li><button type="button" class="news-row' + (entry.unread ? ' is-unread' : '') + '" data-news="' + esc(entry.id) + '"><span class="friend-avatar" aria-hidden="true">' + esc(String(entry.name).trim().charAt(0).toUpperCase() || '?') + '</span><span class="news-copy"><b>' + esc(entry.title) + '</b><small>' + esc(entry.text) + '</small></span>' + (entry.unread ? '<i class="news-dot" role="img" aria-label="Unread"></i>' : '') + '</button></li>';
  function renderNews(waiting = byId('shared-inbox').children.length) {
    const list = newsList(), unread = list.filter(entry => entry.unread), count = unread.length + waiting;
    byId('news-open').classList.toggle('hidden', !shared.ready);
    byId('news-open').setAttribute('aria-label', 'Notifications' + (count ? ', ' + count + ' new' : ''));
    byId('news-count').textContent = count > 9 ? '9+' : count;
    byId('news-count').classList.toggle('hidden', !count);
    byId('home-news').classList.toggle('hidden', !unread.length);
    byId('home-news-list').innerHTML = unread.slice(0, 3).map(newsRow).join('');
    byId('home-news-all').textContent = unread.length > 3 ? 'See all ' + unread.length : 'See all';
    byId('news-list').innerHTML = list.slice(0, 50).map(newsRow).join('') || '<li class="news-empty">Nothing yet. When someone you share with adds an expense or adds you to a group, it shows here.</li>';
    byId('news-waiting').classList.toggle('hidden', !waiting);
    byId('news-waiting').textContent = waiting === 1 ? '1 thing is waiting for your answer on Home' : waiting + ' things are waiting for your answer on Home';
    byId('news-read').classList.toggle('hidden', !unread.length);
  }
  const closeNews = () => byId('news-modal').classList.add('hidden');
  const openNews = () => { renderNews(); byId('news-modal').classList.remove('hidden'); byId('news-close').focus(); };
  byId('news-open').addEventListener('click', openNews);
  byId('home-news-all').addEventListener('click', openNews);
  byId('news-close').addEventListener('click', closeNews);
  byId('news-waiting').addEventListener('click', () => { closeNews(); byId('shared-inbox').scrollIntoView({ block:'center' }); });
  byId('news-modal').addEventListener('click', event => { if (event.target.id === 'news-modal') closeNews(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeNews(); });
  for (const id of ['news-read', 'home-news-read']) byId(id).addEventListener('click', () => { markNews(newsList()); renderNews(); });
  for (const id of ['news-list', 'home-news-list']) byId(id).addEventListener('click', event => {
    const row = event.target.closest('[data-news]'), entry = row && newsList().find(other => other.id === row.dataset.news);
    if (!entry) return;
    markNews([entry]); renderNews(); closeNews();
    if (entry.transaction) openTransactionEdit(entry.transaction); else openPerson(entry.person.trim().toLowerCase());
  });
  byId('shared-inbox').addEventListener('click', async event => {
    const button = event.target.closest('[data-shared-action]');
    if (!button) return;
    const { sharedAction:action, id } = button.dataset, item = shared.items.find(other => other.id === id);
    if (action === 'fix') { openTransactionEdit(item.source_transaction_id); return; }
    const card = button.closest('.shared-card');
    card.querySelectorAll('button').forEach(other => { other.disabled = true; });
    try {
      if (action === 'accept' || action === 'decline') { await call('answer_connection', { p_id:id, p_accept:action === 'accept', ...(action === 'accept' ? { p_opening:Boolean(card.querySelector('[data-opening]')?.checked) } : {}) }); await refresh(action === 'accept' ? 'Connected. New shared expenses will appear here.' : 'Invitation declined.'); }
      if (action === 'take') {
        const [place, chosen] = card.querySelector('select').value.split(':');
        if (!place) throw new Error('Choose which payment it is.');
        if (place === 'same') {
          const tx = state.transactions.find(other => other.id === chosen), account = state.accounts.find(other => other.id === tx?.accountId);
          await call('link_shared_item', { p_id:id, p_transaction:chosen });
          await refresh(account ? 'It counts once. ' + account.name + ' stays at ' + money(accountBalance(account), account.currency) + '.' : 'It counts once now.');
        } else if (place === 'none') { await call('keep_shared_item', { p_id:id }); await refresh('Saved. Your accounts did not move.'); }
        else { await call('accept_shared_item', { p_id:id, p_account:chosen }); await refresh('Added to your records.'); }
      }
      if (action === 'mine' || action === 'follow') { await call('answer_shared_change', { p_id:id, p_follow:action === 'follow' }); await refresh(action === 'mine' ? 'Your record stays as it was.' : 'Done.'); }
      if (action === 'dismiss') { await call('dismiss_shared_item', { p_id:id }); await refresh(); }
      if (action === 'keep') { await call('resolve_shared_report', { p_id:id }); await refresh(); }
    } catch (error) {
      showToast(error.message || 'That did not work. Try again.');
      card.querySelectorAll('button').forEach(other => { other.disabled = false; });
    }
  });

  // Buddi sends no emails, so whoever invites passes the link on. A link to this computer would not open anywhere else.
  const copyInvite = () => window.buddiIsLocal ? '' : ' <button type="button" class="text-link" data-copy-invite>Copy link to send them</button>';
  const googleNote = () => window.buddiIsLocal ? '' : ' Use the email of their Google account.';
  document.addEventListener('click', async event => {
    if (!event.target.closest('[data-copy-invite]')) return;
    const link = new URL('../', window.location.href).href;
    try { await navigator.clipboard.writeText(link); showToast('Link copied. Send it to them.'); } catch { showToast('Copy this link: ' + link); }
  });

  /* ---------- A person's page: connect them to their own Buddi ---------- */
  function renderPersonLink() {
    const box = byId('person-link'), name = byId('person-name').textContent;
    box.classList.toggle('hidden', !shared.ready);
    if (!shared.ready) return;
    const connection = shared.connections.find(item => item.mine && samePerson(item.name, name)), theirs = shared.connections.find(item => !item.mine && item.status === 'accepted' && samePerson(item.name, name));
    const parts = [];
    if (connection?.status === 'accepted') parts.push('<span class="shared-on">Connected</span> Expenses you add with ' + esc(connection.name) + ' reach their Buddi. <button type="button" class="text-link" data-end-connection="' + esc(connection.id) + '">Disconnect</button>');
    else if (connection) parts.push('Invited: ' + esc(connection.email) + ' has not accepted yet.' + copyInvite() + ' <button type="button" class="text-link" data-end-connection="' + esc(connection.id) + '">Cancel</button>');
    else parts.push('<button type="button" class="secondary-button" id="person-connect">Connect with their Buddi</button>');
    if (theirs) parts.push('Expenses they add with you reach your Buddi. <button type="button" class="text-link" data-end-connection="' + esc(theirs.id) + '">Stop</button>');
    box.innerHTML = parts.map(part => '<div>' + part + '</div>').join('');
  }
  byId('person-link').addEventListener('click', async event => {
    if (event.target.closest('#person-connect')) {
      byId('connect-title').textContent = 'Connect with ' + byId('person-name').textContent;
      byId('connect-form').reset(); byId('connect-error').classList.add('hidden');
      byId('connect-modal').classList.remove('hidden'); byId('connect-email').focus();
      offerOpening('connect-opening', byId('person-name').textContent).catch(() => {});
      return;
    }
    const end = event.target.closest('[data-end-connection]');
    if (!end || !window.confirm('Stop sharing new expenses? What is already saved stays in both accounts.')) return;
    try { await call('end_connection', { p_id:end.dataset.endConnection }); await refresh('Done. New expenses are no longer shared.'); } catch (error) { showToast(error.message || 'That did not work. Try again.'); }
  });
  byId('connect-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = byId('connect-send'), errorBox = byId('connect-error'), name = byId('person-name').textContent;
    errorBox.classList.add('hidden'); setBusy(button, true, 'Invite');
    try {
      await call('request_connection', inviteValues(name, byId('connect-email').value, 'connect-opening'));
      closeShared(); await refresh('Invitation saved. ' + name + ' will see it when they sign in.');
    } catch (error) { errorBox.textContent = error.message || 'That did not work. Try again.'; errorBox.classList.remove('hidden'); }
    finally { setBusy(button, false, 'Invite'); }
  });

  /* ---------- An expense someone else added: change its category, take it out or say what is wrong ---------- */
  let open = null;
  function closeShared() { byId('connect-modal').classList.add('hidden'); byId('shared-item-modal').classList.add('hidden'); open = null; }
  document.querySelectorAll('[data-close-shared]').forEach(button => button.addEventListener('click', closeShared));
  for (const id of ['connect-modal', 'shared-item-modal']) byId(id).addEventListener('click', event => { if (event.target.id === id) closeShared(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeShared(); });
  const baseEdit = openTransactionEdit;
  openTransactionEdit = function (id) {
    const linked = linkedFor(id), item = linked || itemFor(id), tx = state.transactions.find(other => other.id === id);
    if (!item || !tx || !connectionOf(item)) return baseEdit.apply(this, arguments);
    open = { item, tx };
    markNews(newsList().filter(entry => entry.transaction === id)); renderNews();
    byId('shared-item-title').textContent = tx.title;
    byId('shared-item-context').textContent = linked ? 'This payment in ' + tx.account + ' is “' + item.description + '”, which ' + nameOf(item) + ' recorded. ' + (item.mode === 'paid' ? 'You paid ' + money(tx.amount, tx.currency) + ' and your part is ' + money(tx.mine, tx.currency) + '.' : 'It is a repayment of ' + money(tx.amount, tx.currency) + ', so it is not spending.') : nameOf(item) + ' added this. Your part is ' + money(tx.mine, tx.currency) + ', ' + shortDate(tx.date) + '. Paid by ' + tx.payerName + '.';
    byId('shared-item-ask').textContent = 'Tell ' + nameOf(item) + ' what it should say';
    byId('shared-item-note').value = ''; byId('shared-item-form').querySelector('details').open = false; byId('shared-item-error').classList.add('hidden');
    byId('shared-item-category').innerHTML = [...new Set(categoryNames('expense').concat(tx.category))].map(name => '<option' + (name === tx.category ? ' selected' : '') + '>' + esc(name) + '</option>').join('');
    byId('shared-item-remove').textContent = linked ? 'Not the same payment' : 'I wasn’t part of this';
    for (const part of ['shared-item-category-field', 'shared-item-save']) byId(part).classList.toggle('hidden', Boolean(linked) && item.mode !== 'paid');
    byId('shared-item-modal').classList.remove('hidden');
    window.showBillLines?.(item.id, Number(item.share), item.currency);
  };
  async function answer(work, message) {
    const errorBox = byId('shared-item-error');
    errorBox.classList.add('hidden');
    try { await work(); closeShared(); await refresh(message); }
    catch (error) { errorBox.textContent = error.message || 'That did not work. Try again.'; errorBox.classList.remove('hidden'); }
  }
  byId('shared-item-form').addEventListener('submit', event => { event.preventDefault(); if (open) answer(() => call('set_shared_category', { p_id:open.item.id, p_category:byId('shared-item-category').value }), 'Category saved.'); });
  byId('shared-item-report').addEventListener('click', () => { if (open) { const name = nameOf(open.item); answer(() => call('report_shared_item', { p_id:open.item.id, p_note:byId('shared-item-note').value }), name + ' will see your note.'); } });
  byId('shared-item-remove').addEventListener('click', () => { if (open?.item.linked) answer(() => call('unlink_shared_item', { p_id:open.item.id }), 'Separated. Your account did not move.'); else if (open) { const id = open.tx.id; closeShared(); deleteTransaction(id); } });
  const baseDelete = deleteTransaction;
  deleteTransaction = async function (id) {
    const item = itemFor(id), name = item && connectionOf(item) ? nameOf(item) : '';
    await baseDelete.apply(this, arguments);
    if (name) byId('undo-text').textContent += ' ' + name + ' will be told.';
  };

  /* ---------- New shared expense: who it is with ---------- */
  // The names stay in the form's own text field, so splitting and saving work as before. This shows them as faces.
  const picker = { recent:null, from:null };
  const pickerSource = () => byId(state.shareMode === 'person' ? 'share-person' : 'friends');
  const pickedNames = () => pickerSource().value.split(',').map(name => name.trim()).filter(Boolean);
  function setPicked(names) {
    pickerSource().value = names.join(', ');
    pickerSource().dispatchEvent(new Event('input'));
    renderPicker();
  }
  // Everyone in the ledger: the group's own people first, then whoever shared something most recently.
  function knownPeople() {
    if (picker.from !== state.transactions) {
      picker.from = state.transactions; picker.recent = new Map();
      for (const tx of state.transactions) if (tx.kind === 'shared') for (const name of (tx.friends || []).concat(tx.payerMemberId ? tx.payerName : [])) {
        const key = name.trim().toLowerCase();
        if (!(picker.recent.get(key) >= tx.date)) picker.recent.set(key, tx.date);
      }
    }
    const people = new Map();
    for (const member of state.members.concat(state.directGroup?.members || [])) { const name = member.display_name.trim(); if (!people.has(name.toLowerCase())) people.set(name.toLowerCase(), { name, id:member.id }); }
    const wanted = byId('group-name').value.trim().toLowerCase(), group = state.shareMode === 'group' && state.groups.find(item => item.name.toLowerCase() === wanted);
    const inside = new Set((group?.members || []).map(member => member.display_name.trim().toLowerCase())), date = person => picker.recent.get(person.name.toLowerCase()) || '';
    return [...people.values()].sort((a, b) => inside.has(b.name.toLowerCase()) - inside.has(a.name.toLowerCase()) || date(b).localeCompare(date(a)) || a.name.localeCompare(b.name));
  }
  function renderPicker() {
    const picked = pickedNames(), known = knownPeople(), text = byId('people-find').value.trim(), find = searchable(text);
    const isPicked = name => picked.some(other => samePerson(other, name));
    const chosen = picked.map(name => known.find(person => samePerson(person.name, name)) || { name });
    const others = known.filter(person => !isPicked(person.name) && (!find || searchable(person.name).includes(find))).slice(0, find ? 12 : 8);
    const amounts = shareAmountsByPerson(), payerName = byId('shared-payer').value === 'someone-else' ? byId('payer-name').value.trim() : '', currency = entryCurrency();
    const youPaid = !payerName, paidBy = person => person === null ? youPaid : !youPaid && samePerson(payerName, person.name);
    const pip = (person, label) => '<button type="button" class="payer-pip' + (paidBy(person) ? ' is-payer' : '') + '" data-payer="' + (person ? esc(person.name) : '') + '" aria-pressed="' + paidBy(person) + '" aria-label="' + esc(label) + ' paid"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 4.6v6.8M9.9 6.3C9.5 5.6 8.9 5.4 8 5.4c-1 0-1.8.5-1.8 1.3 0 1.9 3.7.9 3.7 2.8 0 .8-.8 1.3-1.9 1.3-.9 0-1.6-.3-2-1" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg></button>';
    const amountOf = key => amounts && amounts.get(key) > 0 ? '<em class="face-amount">' + esc(formatMoney(amounts.get(key), currency)) + '</em>' : '<em class="face-amount"></em>';
    const youFace = '<div class="face-cell"><span class="group-face is-you"><span class="friend-avatar" aria-hidden="true">Y</span><small>You</small></span>' + amountOf('') + pip(null, 'You') + '</div>';
    const cell = person => '<div class="face-cell">' + face(person, true) + amountOf(person.name.trim().toLowerCase()) + pip(person, person.name) + '</div>';
    const face = (person, on) => '<button type="button" class="group-face' + (on ? ' is-picked' : '') + '" aria-pressed="' + on + '" data-pick="' + esc(person.name) + '"><span class="friend-avatar" aria-hidden="true">' + esc(person.name.charAt(0).toUpperCase()) + (on ? '<i>✓</i>' : '') + '</span><small>' + esc(person.name) + '</small></button>';
    const isNew = text && !known.some(person => samePerson(person.name, text)) && !isPicked(text);
    byId('people-faces').innerHTML = (chosen.length ? youFace : '') + chosen.map(cell).join('') + others.map(person => face(person, false)).join('') + '<button type="button" class="group-face group-face-add" id="people-add" aria-label="' + (isNew ? 'Add ' + esc(text) : 'Add someone new') + '"><span class="friend-avatar" aria-hidden="true">+</span><small>' + (isNew ? 'Add “' + esc(text) + '”' : 'New') + '</small></button>';
    byId('paid-line').textContent = chosen.length ? 'Paid by ' + (youPaid ? 'you' : payerName) + '. Tap the coin on another face to change who paid.' : '';
    byId('people-picker-title').textContent = state.shareMode === 'person' ? 'With whom?' : 'People sharing';
    byId('people-picker').classList.toggle('ai-filled', Boolean(pickerSource().closest('.ai-filled')));
    const waiting = shared.connections.filter(connection => connection.mine && connection.status === 'pending' && isPicked(connection.name)).map(connection => connection.name);
    byId('people-invited').innerHTML = waiting.length ? esc( (waiting.length > 1 ? waiting.slice(0, -1).join(', ') + ' and ' + waiting.at(-1) + ' are' : waiting[0] + ' is') + ' invited. Their part reaches them when they sign in to Buddi and accept.') + copyInvite() : '';
    byId('people-invited').classList.toggle('hidden', !waiting.length);
  }
  // One row of faces shows who shares and who paid. The "Who paid?" fields stay as the form's own data, out of sight.
  function setPayer(name) {
    const choice = byId('shared-payer'), who = byId('payer-name');
    who.value = name; choice.value = name ? 'someone-else' : 'you';
    who.dispatchEvent(new Event('input', { bubbles:true })); choice.dispatchEvent(new Event('change', { bubbles:true }));
  }
  byId('shared-payer').closest('label').classList.add('payer-source'); byId('payer-name-field').classList.add('payer-source');
  function togglePerson(name) {
    const picked = pickedNames(), on = picked.some(other => samePerson(other, name));
    if (on && byId('shared-payer').value === 'someone-else' && samePerson(byId('payer-name').value, name)) setPayer('');
    byId('people-find').value = '';
    setPicked(on ? picked.filter(other => !samePerson(other, name)) : picked.concat(name));
    [...document.querySelectorAll('[data-pick]')].find(button => button.dataset.pick === name)?.focus({ preventScroll:true });
  }
  function describeNew() {
    const email = byId('people-new-email').value.trim();
    byId('people-new-add').textContent = email ? 'Invite and add' : 'Add';
    const typed = byId('people-new-name').value.trim(), known = email && shared.ready ? knownPeople().find(person => samePerson(person.name, typed))?.name || '' : '';
    if (known !== picker.offered) { picker.offered = known; offerOpening('people-new-opening', known, state.editingTransactionId).catch(() => {}); }
    byId('people-new-hint').textContent = !shared.ready ? 'They are added to your Buddi only.' : email ? 'They get an invitation in their Buddi. Buddi does not send emails yet, so let them know.' + googleNote() : 'Without an email they are only in your Buddi. With one, their part reaches theirs too.';
  }
  function openNew() {
    const text = byId('people-find').value.replace(/,/g, ' ').trim(), isEmail = text.includes('@');
    byId('people-new-name').value = isEmail ? '' : text; byId('people-new-email').value = isEmail ? text : '';
    byId('people-new-email-field').classList.toggle('hidden', !shared.ready);
    byId('people-new-error').classList.add('hidden');
    byId('people-new').classList.remove('hidden');
    describeNew();
    byId(isEmail || !text ? 'people-new-name' : shared.ready ? 'people-new-email' : 'people-new-name').focus();
  }
  function closeNew() { byId('people-new').classList.add('hidden'); picker.offered = null; }
  async function addNew() {
    const button = byId('people-new-add'), errorBox = byId('people-new-error'), fail = text => { errorBox.textContent = text; errorBox.classList.remove('hidden'); };
    if (button.disabled) return;
    errorBox.classList.add('hidden');
    const email = shared.ready ? byId('people-new-email').value.trim().toLowerCase() : '', already = email && shared.connections.find(connection => connection.mine && connection.email.toLowerCase() === email);
    const typed = already ? already.name : byId('people-new-name').value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if (!typed) return fail('Write their name.');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Write a valid email.');
    const name = knownPeople().find(person => samePerson(person.name, typed))?.name || typed;
    button.disabled = true;
    try {
      if (email && !already) {
        await upsertMember((await ensureDirectGroup()).id, name);
        // The invitation carries the expense it came from: this one, or the one about to be saved.
        await call('request_connection', { ...inviteValues(name, email, 'people-new-opening'), p_expense:state.editingTransactionId || null, p_writing:!state.editingTransactionId });
        const connections = await db.rpc('my_connections');
        if (!connections.error) shared.connections = connections.data || [];
        showToast('Invitation saved. ' + name + ' will see it when they sign in.');
      }
      byId('people-find').value = '';
      closeNew();
      setPicked(pickedNames().filter(other => !samePerson(other, name)).concat(name));
      byId('people-find').focus({ preventScroll:true });
    } catch (error) { fail(error.message || 'That did not work. Try again.'); }
    finally { button.disabled = false; }
  }
  byId('people-faces').addEventListener('click', event => {
    if (event.target.closest('#people-add')) return openNew();
    const coin = event.target.closest('[data-payer]');
    if (coin) return setPayer(coin.dataset.payer);
    const face = event.target.closest('[data-pick]');
    if (face) togglePerson(face.dataset.pick);
  });
  // A name typed in the box counts when saving; no need to find and tap the small "+ Add" first.
  byId('expense-form').addEventListener('submit', () => {
    const text = byId('people-find').value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text || text.includes('@') || byId('shared-fields').classList.contains('hidden')) return;
    const name = knownPeople().find(person => samePerson(person.name, text))?.name || text;
    if (!pickedNames().some(other => samePerson(other, name))) setPicked(pickedNames().concat(name));
    byId('people-find').value = ''; renderPicker();
  }, true);
  byId('people-find').addEventListener('input', () => { closeNew(); renderPicker(); });
  byId('people-find').addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault(); // Enter chooses a person; it does not save the expense
    const text = byId('people-find').value.trim();
    if (!text) return;
    const faces = [...document.querySelectorAll('[data-pick][aria-pressed="false"]')], exact = faces.find(face => samePerson(face.dataset.pick, text));
    if (exact || faces.length === 1) togglePerson((exact || faces[0]).dataset.pick); else if (!faces.length) openNew();
  });
  byId('people-new-name').addEventListener('input', describeNew);
  byId('people-new-email').addEventListener('input', () => { describeNew(); byId('people-new-error').classList.add('hidden'); });
  for (const id of ['people-new-name', 'people-new-email']) byId(id).addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); addNew(); } });
  byId('people-new-add').addEventListener('click', addNew);
  byId('people-new-cancel').addEventListener('click', closeNew);
  byId('friends').addEventListener('input', renderPicker);
  const basePreview = updateSplitPreview;
  updateSplitPreview = function () { const result = basePreview.apply(this, arguments); renderPicker(); return result; };
  const baseOpen = openModal;
  openModal = function () { byId('people-find').value = ''; closeNew(); const result = baseOpen.apply(this, arguments); renderPicker(); return result; };

  // The other person may answer or add something meanwhile, even with both windows side by side:
  // a small question every few seconds, and a full reload only when something changed.
  const fingerprint = (connections, items, groups) => JSON.stringify([groups.map(item => item.member_id + item.group_name).sort(), connections.map(item => [item.id, item.status]).sort(), items.map(item => [item.id, item.updated_at, item.status]).sort()]);
  let looking = false;
  async function lookForNews() {
    const busy = document.querySelector('.modal-backdrop:not(.hidden)') || pendingDelete;
    if (looking || busy || document.visibilityState !== 'visible' || !state.user || !shared.ready || Date.now() - shared.loadedAt < 4000) return;
    looking = true;
    try {
      const [connections, items, groups] = await Promise.all([db.rpc('my_connections'), db.from('shared_items').select('id,updated_at,status').not('status', 'in', '(cancelled,dismissed)').order('updated_at', { ascending:false }).limit(1000), db.rpc('my_shared_groups')]);
      if (!connections.error && !items.error && fingerprint(connections.data || [], items.data || [], groups.data || []) !== fingerprint(shared.connections, shared.items, shared.groups)) await refresh();
    } catch {} finally { looking = false; }
  }
  document.addEventListener('visibilitychange', lookForNews);
  window.addEventListener('focus', lookForNews);
  setInterval(lookForNews, 10000);
  if (state.user) loadShared().then(() => { renderInbox(); renderPersonLink(); });
});
