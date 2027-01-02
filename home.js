// Home: what to do, how the month is going, and the two things that are always at hand: Add and Ask Buddy.
// Read-only views over what the other scripts already calculated. Nothing here changes a record.
(() => {
  const byId = id => document.getElementById(id);
  const MAX_TODO = 3;
  let allTodo = false, todoActions = [];
  const tools = () => window.buddiTools;
  const go = view => setView(view);
  const daysTo = day => Math.round((Date.parse(day + 'T12:00:00') - Date.parse(localToday() + 'T12:00:00')) / 864e5);
  const inDays = days => days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days';

  byId('hm-baseline').innerHTML = HOME_ART.baseline;
  document.querySelectorAll('.hm-line').forEach(node => { node.innerHTML = HOME_ART.rule; });

  /* ---------- Greeting ---------- */
  let sky = '';
  function renderSky() {
    const hour = new Date().getHours(), part = hour < 5 || hour >= 21 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
    byId('greeting').textContent = 'Good ' + part;
    if (part !== sky) { sky = part; byId('hm-sky').innerHTML = HOME_ART.sky[part]; }
  }

  /* ---------- Trip, or what comes next ---------- */
  function renderNext() {
    const box = byId('hm-next'), trip = window.buddiHomeTrip;
    if (trip) {
      const add = (mode, name, label) => '<button type="button" data-trip-register="' + esc(trip.id) + '" data-trip-mode="' + mode + '"><span data-icon="' + name + '"></span>' + label + '</button>';
      box.innerHTML = '<div class="hm-trip">' + HOME_ART.trip + '<button type="button" class="hm-trip-open" data-home-go="trips" data-trip-open="' + esc(trip.id) + '" aria-label="Open ' + esc(trip.name) + '"></button><div class="hm-trip-copy"><span class="hm-label">' + esc(trip.label) + '</span><strong>' + esc(trip.name) + '</strong><b>' + esc(trip.headline) + '</b><small>' + esc(trip.dates) + '<br>' + esc(trip.line) + '</small></div><div class="hm-trip-actions">' + add('voice', 'mic', 'Voice') + add('manual', 'pencil', 'Manual') + add('split', 'users', 'Split a bill') + '</div></div>';
    } else {
      const month = localToday().slice(0, 7), next = tools()?.projectionsFor ? [...tools().projectionsFor(month), ...tools().projectionsFor(tools().monthShift(month, 1))].filter(item => daysTo(item.date) <= 31)[0] : null;
      box.innerHTML = '<div class="hm-coming"><span class="hm-label">Coming up</span>' + (next
        ? '<div class="hm-coming-main">' + icon(transactionIcon({ kind:'personal_expense', title:next.title, category:next.category })) + '<div><strong>' + esc(next.title) + ' ' + inDays(daysTo(next.date)) + '</strong><p>About ' + money(next.amount, next.currency) + ' · ' + dateLabel(next.date) + '</p></div></div>'
        : '<div class="hm-coming-main"><div><strong>Nothing scheduled</strong><p>Your next trip or regular payment will show here.</p></div></div>') +
        '<button type="button" class="hm-pill" data-home-go="trips">' + icon('plane') + 'Plan a trip</button></div>';
    }
    drawIcons(box);
  }

  /* ---------- To do ---------- */
  function todoItems() {
    const list = [], today = localToday(), day = Number(today.slice(8)), lastDay = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
    for (const alert of cardPaymentAlerts()) list.push({ icon:'wallet', title:'Pay ' + alert.name, note:alert.days < 0 ? 'It was due ' + dateLabel(alert.due) : 'Due ' + inDays(alert.days), amount:alert.amounts, label:'Pay', urgent:alert.days <= 0, run:() => openAccountDetail(alert.id) });
    const drafts = (window.buddiDrafts || []).map(draft => ({ title:draft.title, open:draft.open })).concat(state.transactions.filter(tx => tx.status === 'draft').map(tx => ({ title:tx.title, open:() => openTransactionEdit(tx.id) })));
    if (drafts.length) list.push({ icon:'pencil', title:drafts.length === 1 ? 'Finish 1 draft' : 'Finish ' + drafts.length + ' drafts', note:drafts.slice(0, 2).map(draft => draft.title).join(' and ') + (drafts.length > 2 ? ' and ' + (drafts.length - 2) + ' more' : '') + ' · not counted yet', label:'Finish', run:drafts[0].open });
    // Around the end of the month, while someone still has an open balance.
    const open = [...new Set(state.friends.filter(friend => Math.abs(friend.balance) > 0.004).map(friend => friend.name))];
    if (open.length && (day > lastDay - 5 || day <= 5)) {
      const closing = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - (day <= 5 ? 2 : 1), 1).toLocaleDateString('en-US', { month:'long' });
      list.push({ icon:'users', title:'Close ' + closing + ' with friends', note:open.slice(0, 2).join(' and ') + (open.length > 2 ? ' and ' + (open.length - 2) + ' more' : '') + (open.length === 1 ? ' has an open balance' : ' have open balances'), label:'Settle', run:() => go('shared') });
    }
    if (!byId('year-notice').classList.contains('hidden') && byId('year-notice-title').textContent) list.push({ icon:'chart-pie', title:byId('year-notice-title').textContent, note:byId('year-notice-text').textContent, label:'Plan', run:() => byId('year-notice-go').click(), close:() => { byId('year-notice-close').click(); renderTodo(); } });
    return list;
  }
  function renderTodo() {
    const list = todoItems(), shown = allTodo ? list : list.slice(0, MAX_TODO), due = list.filter(item => item.urgent).length;
    todoActions = shown;
    byId('hm-todo').innerHTML = '<div class="hm-head"><h2 id="hm-todo-title">To do</h2>' + (due ? '<span class="hm-due">' + due + ' due today</span>' : '') + '</div>' + (list.length
      ? '<ul class="hm-todo">' + shown.map((item, index) => '<li>' + icon(item.icon) + '<div><b>' + esc(item.title) + '</b><small>' + esc(item.note) + '</small></div>' + (item.amount ? '<strong>' + esc(item.amount) + '</strong>' : '') + '<button type="button" class="hm-pill' + (item.urgent ? ' is-main' : '') + '" data-todo="' + index + '">' + item.label + '</button>' + (item.close ? '<button type="button" class="hm-close" data-todo-close="' + index + '" aria-label="Close this reminder">×</button>' : '') + '</li>').join('') + '</ul>' + (list.length > MAX_TODO ? '<button type="button" class="hm-see" data-todo-all>' + (allTodo ? 'Show less' : 'See all ' + list.length) + '</button>' : '')
      : '<div class="hm-empty">' + HOME_ART.note + '<div><strong>Nothing to do today</strong><p>Everything is up to date.</p></div></div>');
  }

  /* ---------- What can be spent today, and budgets ---------- */
  function renderToday() {
    const box = byId('hm-today'), currencies = tools()?.budgetCurrencies?.() || [];
    if (!currencies.length) { box.innerHTML = '<h2>You can spend today</h2><div class="hm-amount is-empty">—</div><p>Set a monthly budget to find out.</p>'; return; }
    const shown = tools().shownDailyCurrency(), info = tools().dailyBudgetFor(currencies.includes(shown) ? shown : currencies[0]), over = info.leftToday < -0.004, month = info.monthLeft < -0.004;
    box.innerHTML = '<h2>' + (over ? 'Over for today by' : 'You can spend today') + '</h2><div class="hm-amount">' + money(Math.abs(info.leftToday), info.currency) + '</div><p>' + (month ? 'Over this month’s budget by ' + money(-info.monthLeft, info.currency) : over ? money(info.monthLeft, info.currency) + ' left this month' : 'And still stay within your budget') + '</p>';
  }
  function renderHomeBudgets() {
    const box = byId('hm-budgets'), currencies = tools()?.budgetCurrencies?.() || [], currency = currencies.includes(tools()?.shownDailyCurrency()) ? tools().shownDailyCurrency() : currencies[0];
    const head = '<div class="hm-head"><h2 id="hm-budgets-title">Budgets</h2><button type="button" class="hm-see" data-home-go="budgets">See all</button></div>';
    if (!currency) { box.innerHTML = head + '<div class="hm-none"><p>Give each category a monthly amount and see here how much is left.</p><button type="button" class="hm-pill" data-home-go="budgets">Create a budget</button></div>'; return; }
    const month = localToday().slice(0, 7), convert = intoCurrency(currency), spent = new Map();
    for (const tx of state.transactions) if (tx.category && monthKey(tx.date) === month) { const amount = convert(personalSpend(tx), tx.currency); if (amount) spent.set(tx.category, (spent.get(tx.category) || 0) + amount); }
    const rows = budgetPlans('expense', currency).map(plan => ({ name:plan.category, limit:budgetForMonth(plan, Number(month.slice(5))), spent:spent.get(plan.category) || 0 })).filter(row => row.limit > 0 || row.spent > 0)
      .sort((a, b) => (b.spent > b.limit) - (a.spent > a.limit) || b.spent - a.spent || b.limit - a.limit).slice(0, 5);
    box.innerHTML = head + (rows.length ? '<ul class="hm-budget-list">' + rows.map(row => {
      const left = row.limit - row.spent, over = left < -0.004, share = row.limit > 0 ? Math.min(100, Math.max(0, row.spent / row.limit * 100)) : 100;
      return '<li class="' + (over ? 'is-over' : '') + '">' + icon(categoryIcon(row.name)) + '<div><b>' + esc(row.name) + '</b><span>' + money(Math.abs(left), currency) + (over ? ' over' : ' left') + '</span><div class="hm-track" role="progressbar" aria-label="' + esc(row.name) + ' budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(share) + '"><i style="width:' + share.toFixed(1) + '%"></i></div></div></li>';
    }).join('') + '</ul>' : '<div class="hm-none"><p>No budget for this month yet.</p></div>');
  }

  let queued = false;
  function renderHome() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (!state.user) return; renderSky(); renderNext(); renderTodo(); renderToday(); renderHomeBudgets(); });
  }
  window.renderHome = renderHome;
  const baseRenderAll = renderAll;
  renderAll = function () { const result = baseRenderAll.apply(this, arguments); renderHome(); return result; };

  byId('overview-view').addEventListener('click', event => {
    const todo = event.target.closest('[data-todo]'), close = event.target.closest('[data-todo-close]'), view = event.target.closest('[data-home-go]');
    if (todo) todoActions[Number(todo.dataset.todo)]?.run();
    else if (close) todoActions[Number(close.dataset.todoClose)]?.close();
    else if (event.target.closest('[data-todo-all]')) { allTodo = !allTodo; renderTodo(); }
    else if (view) go(view.dataset.homeGo);
  });

  /* ---------- Add transaction, on a computer ---------- */
  const menu = byId('hm-add-menu'), addButton = byId('hm-add');
  const showMenu = open => { menu.classList.toggle('hidden', !open); addButton.setAttribute('aria-expanded', String(open)); };
  addButton.addEventListener('click', () => { showMenu(menu.classList.contains('hidden')); });
  document.addEventListener('click', event => { if (!event.target.closest('.hm-add') || event.target.closest('#hm-add-menu button')) showMenu(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu.classList.contains('hidden')) { showMenu(false); addButton.focus(); } });

  /* ---------- On a phone: the bar with the + that opens like a fan ---------- */
  const tab = (view, name, label) => '<button type="button" class="hm-tab" data-tab="' + view + '"><span data-icon="' + name + '"></span><small>' + label + '</small></button>';
  const MORE = [['statistics', 'layout-dashboard', 'Dashboard'], ['accounts', 'wallet', 'Accounts'], ['budgets', 'chart-pie', 'Budgets'], ['trips', 'plane', 'Trips'], ['settings', 'settings', 'Settings']];
  const MORE_ICON = '<svg class="bi" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4.3C5.9 4 8 4.3 9.8 4.1 10.1 6 9.8 8 10 9.9 8.1 10.1 6 9.8 4.1 10 3.9 8.1 4.2 6.1 4 4.3ZM14.1 4.1C16 4.3 18 4 19.9 4.2 20.1 6 19.8 8 20 9.8 18.1 10.1 16 9.9 14.2 10 13.9 8.1 14.2 6 14.1 4.1ZM4.1 14.1C6 13.9 8 14.2 9.9 14 10.1 16 9.9 18 10 19.9 8 20.1 6 19.8 4.2 20 4 18 4.2 16 4.1 14.1ZM14 14.2C16 14 18.1 14.2 19.8 14 20.1 16 19.9 18.1 20 19.8 18 20.1 16 19.9 14.1 20 13.9 18.1 14.1 16.1 14 14.2Z"/></svg>';
  const choice = (mode, name, label, x, y) => '<button type="button" class="hm-fan-option" data-fan="' + mode + '" style="--x:' + x + 'px;--y:' + y + 'px" tabindex="-1"><span data-icon="' + name + '"></span><small>' + label + '</small></button>';
  byId('app-shell').insertAdjacentHTML('beforeend', HOME_ART.buddy +
    '<div class="hm-scrim" id="hm-scrim"></div><div class="hm-fan" id="hm-fan">' + choice('voice', 'mic', 'Voice', -112, -70) + choice('manual', 'pencil', 'Manual', 0, -138) + choice('bill', 'users', 'Split a bill', 112, -70) + '</div>' +
    '<nav class="hm-tabs" id="hm-tabs" aria-label="Shortcuts">' + tab('overview', 'house', 'Home') + tab('transactions', 'calendar-days', 'Transactions') + '<button type="button" class="hm-plus" id="hm-plus" aria-label="Add transaction" aria-haspopup="true" aria-expanded="false"><span data-icon="plus"></span></button>' + tab('shared', 'users', 'Shared') + '<button type="button" class="hm-tab" id="hm-more" aria-haspopup="true" aria-expanded="false" aria-controls="hm-more-sheet">' + MORE_ICON + '<small>More</small></button></nav>' +
    '<section class="hm-more-sheet" id="hm-more-sheet" aria-label="More">' + MORE.map(([view, name, label]) => '<button type="button" data-more="' + view + '"><span data-icon="' + name + '"></span>' + label + '</button>').join('') + '</section>');
  const shell = byId('app-shell'), plus = byId('hm-plus'), options = [...document.querySelectorAll('.hm-fan-option')];
  drawIcons(byId('hm-tabs')); drawIcons(byId('hm-fan')); drawIcons(byId('hm-more-sheet'));
  let fan = 'closed', pressed = false, slid = false, since = 0, hot = null;
  const light = option => { if (hot === option) return; hot?.classList.remove('is-hot'); hot = option; hot?.classList.add('is-hot'); };
  /* More: the pages that have no button of their own in the bar */
  const more = byId('hm-more'), sheet = byId('hm-more-sheet'), navFor = view => document.querySelector('.sidebar .nav-item[data-view="' + view + '"]');
  const openMore = (open, focus) => {
    if (open) sheet.querySelectorAll('button').forEach(button => { const nav = navFor(button.dataset.more); button.hidden = !!nav?.classList.contains('hidden'); button.classList.toggle('is-on', shell.dataset.view === button.dataset.more); });
    shell.classList.toggle('more-open', open); more.setAttribute('aria-expanded', String(open));
    if (focus) (open ? sheet.querySelector('button') : more).focus();
  };
  more.addEventListener('click', event => openMore(!shell.classList.contains('more-open'), event.detail === 0));
  sheet.addEventListener('click', event => { const button = event.target.closest('[data-more]'); if (!button) return; openMore(false); const nav = navFor(button.dataset.more); if (nav) nav.click(); else go(button.dataset.more); });
  const openFan = open => { if (open) openMore(false); shell.classList.toggle('fan-open', open); plus.setAttribute('aria-expanded', String(open)); options.forEach(option => { option.tabIndex = open ? 0 : -1; }); fan = open ? 'open' : 'closed'; if (!open) light(null); };
  // The options start on top of the +, so a plain tap must not pick one: the finger has to leave it first.
  const under = (x, y) => { const home = plus.getBoundingClientRect(); if (Math.hypot(x - home.left - home.width / 2, y - home.top - home.height / 2) < 44) return null; let best = null, near = 70; for (const option of options) { const box = option.getBoundingClientRect(), far = Math.hypot(x - box.left - box.width / 2, y - box.top - box.height / 2); if (far < near) { near = far; best = option; } } return best; };
  const choose = option => { openFan(false); menu.querySelector('[data-quick-add="' + option.dataset.fan + '"]').click(); };
  plus.addEventListener('pointerdown', event => { event.preventDefault(); plus.setPointerCapture(event.pointerId); pressed = true; slid = false; since = Date.now(); if (fan === 'closed') openFan(true); else fan = 'closing'; });
  plus.addEventListener('pointermove', event => { if (!pressed) return; const option = under(event.clientX, event.clientY); if (option) slid = true; light(option); });
  plus.addEventListener('pointerup', event => {
    if (!pressed) return;
    pressed = false;
    const option = under(event.clientX, event.clientY);
    if (fan === 'closing') openFan(false); else if (option) choose(option); else if (slid || Date.now() - since > 600) openFan(false);
  });
  plus.addEventListener('pointercancel', () => { pressed = false; openFan(false); });
  plus.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openFan(fan === 'closed'); if (fan === 'open') options[0].focus(); } });
  options.forEach(option => option.addEventListener('click', () => choose(option)));
  byId('hm-scrim').addEventListener('click', () => { openFan(false); openMore(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && fan === 'open') { openFan(false); plus.focus(); } else if (event.key === 'Escape' && shell.classList.contains('more-open')) openMore(false, true); });
  byId('hm-tabs').addEventListener('click', event => { const button = event.target.closest('[data-tab]'); if (button) go(button.dataset.tab); });
  byId('ask-buddy').querySelector('button').addEventListener('click', () => go('chat'));

  const baseSetView = setView;
  setView = function (view) {
    const result = baseSetView.apply(this, arguments);
    shell.dataset.view = view;
    openMore(false);
    const inMore = view === 'account-detail' || MORE.some(item => item[0] === view);
    document.querySelectorAll('.hm-tab').forEach(button => { const on = button === more ? inMore : button.dataset.tab === view || button.dataset.tab === 'shared' && ['person', 'group'].includes(view); button.classList.toggle('is-on', on); if (on) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current'); });
    return result;
  };
  document.querySelector('.hm-tab').classList.add('is-on');
  shell.dataset.view = 'overview';
  setInterval(renderSky, 60000);
  renderSky();
  renderHome();
})();
