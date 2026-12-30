// Buddi features layer: daily budget and the daily board.
// Read-only views over the ledger already loaded by app.js. Nothing here writes data
// or changes how balances, shares, or budgets are calculated.
(() => {
  const localIso = (date = new Date()) => date.toLocaleDateString('en-CA');
  const txDay = tx => String(tx.date || '').slice(0, 10);
  const daysInMonth = (year, month) => new Date(year, month, 0).getDate();
  const monthTitle = key => new Date(key + '-01T12:00:00').toLocaleDateString('en-US', { month:'long', year:'numeric' });
  const board = { month: localIso().slice(0, 7), mode: 'list', selectedDay: localIso(), currency: null };
  let dailyCurrency = null;

  /* ---------- Greeting ---------- */
  function renderGreeting() {
    const hour = new Date().getHours();
    const el = document.getElementById('greeting');
    if (el) el.textContent = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  }

  /* ---------- Daily budget ---------- */
  function dailyBudgetFor(currency) {
    const today = localIso();
    const month = today.slice(0, 7);
    const [year, monthNumber, day] = today.split('-').map(Number);
    const budgets = budgetPlans('expense', currency).filter(isEverydayBudget), convert = intoCurrency(currency);
    const limit = budgets.reduce((sum, budget) => sum + budgetForMonth(budget, monthNumber), 0);
    const budgeted = new Set(budgets.map(budget => budget.category));
    let spentBefore = 0, spentToday = 0;
    for (const tx of state.transactions) {
      if (!budgeted.has(tx.category)) continue;
      const date = txDay(tx);
      if (date.slice(0, 7) !== month) continue;
      const amount = convert(personalSpend(tx), tx.currency);
      if (amount === null) continue;
      if (date < today) spentBefore += amount; else if (date === today) spentToday += amount;
    }
    const daysLeft = daysInMonth(year, monthNumber) - day + 1;
    const allowance = Math.max(0, limit - spentBefore) / daysLeft;
    const monthLeft = limit - spentBefore - spentToday;
    const tomorrow = daysLeft > 1 ? Math.max(0, monthLeft) / (daysLeft - 1) : null;
    return { currency, limit, categories:[...budgeted], spentBefore, spentToday, spentMonth: spentBefore + spentToday, daysLeft, allowance, leftToday: allowance - spentToday, monthLeft, tomorrow };
  }

  // With one total there is one daily amount, in the main currency.
  function budgetCurrencies() { return viewRate() && spendingBudgets().some(isEverydayBudget) ? [state.mainCurrency] : [...new Set(spendingBudgets().filter(isEverydayBudget).map(budget => budget.currency))].sort(); }

  // Home: how far along the month and the year are, against the budgets. The detail lives in Budgets.
  function homeBudgetMarkup() {
    const currencies = budgetCurrencies();
    if (!currencies.length) return dailyBudgetMarkup(true);
    if (!currencies.includes(dailyCurrency)) dailyCurrency = startingCurrency(state.prefs.dailyCurrency, currencies);
    const currency = dailyCurrency, info = dailyBudgetFor(currency), year = new Date().getFullYear(), convert = intoCurrency(currency);
    const plans = budgetPlans('expense', currency).filter(isEverydayBudget), budgeted = new Set(plans.map(plan => plan.category));
    let yearLimit = 0, yearSpent = 0;
    for (let month = 1; month <= 12; month++) yearLimit += plans.reduce((sum, plan) => sum + budgetForMonth(plan, month), 0);
    for (const tx of state.transactions) { if (!budgeted.has(tx.category) || txDay(tx).slice(0, 4) !== String(year)) continue; const amount = convert(personalSpend(tx), tx.currency); if (amount !== null) yearSpent += amount; }
    const amount = value => money(value, currency);
    const bar = (title, spent, limit, note) => { const share = limit > 0 ? spent / limit * 100 : (spent > 0 ? 100 : 0), tone = share > 100 ? ' is-over' : share >= 80 ? ' is-near' : '';
      return '<div class="hb"><div class="hb-top"><b>' + title + '</b><span>' + amount(spent) + ' of ' + amount(limit) + ' · ' + Math.round(share) + '%</span></div><div class="hb-track" role="progressbar" aria-label="' + title + ' budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(100, Math.round(share)) + '"><span class="' + tone.trim() + '" style="width:' + Math.min(100, Math.max(share > 0 ? 1.5 : 0, share)) + '%"></span></div><small>' + note + '</small></div>'; };
    const monthLeft = info.limit - info.spentMonth, yearLeft = yearLimit - yearSpent;
    const switcher = currencies.length > 1 ? '<div class="daily-switch" role="group" aria-label="Budget currency">' + currencies.map(code => '<button type="button" data-daily-currency="' + esc(code) + '" class="' + (code === currency ? 'active' : '') + '" aria-pressed="' + (code === currency) + '">' + esc(code) + '</button>').join('') + '</div>' : '';
    return '<section class="panel home-budget"><div class="panel-heading"><div><h2>Budget</h2></div><div class="home-budget-side">' + switcher + '<button type="button" class="subtle-button subtle-arrow" data-view="budgets" aria-label="See budgets" title="See budgets"><span aria-hidden="true">→</span></button></div></div>' +
      bar(new Date().toLocaleDateString('en-US', { month:'long' }), info.spentMonth, info.limit, monthLeft >= 0 ? amount(monthLeft) + ' left' + (info.leftToday > 0.004 ? ' · about ' + amount(info.leftToday) + ' still free today' : '') : 'Over by ' + amount(-monthLeft)) +
      bar(String(year), yearSpent, yearLimit, yearLeft >= 0 ? amount(yearLeft) + ' left in the year' : 'Over by ' + amount(-yearLeft)) + '</section>';
  }

  function dailyBudgetMarkup(compact) {
    const currencies = budgetCurrencies();
    if (!currencies.length) {
      return '<section class="daily-card daily-empty"><div><span class="daily-label">How much can I spend today?</span><strong>Set a monthly budget to find out</strong><p>Buddi takes what is left of it and divides it by the days left in the month.</p></div><button type="button" class="daily-cta" data-daily-action="create-budget">Create a budget →</button></section>';
    }
    if (!currencies.includes(dailyCurrency)) dailyCurrency = startingCurrency(state.prefs.dailyCurrency, currencies);
    const info = dailyBudgetFor(dailyCurrency);
    const over = info.leftToday < -0.004;
    const used = info.allowance > 0 ? Math.min(100, Math.max(0, info.spentToday / info.allowance * 100)) : (info.spentToday > 0 ? 100 : 0);
    const switcher = currencies.length > 1 ? '<div class="daily-switch" role="group" aria-label="Daily budget currency">' + currencies.map(currency => '<button type="button" data-daily-currency="' + esc(currency) + '" class="' + (currency === dailyCurrency ? 'active' : '') + '" aria-pressed="' + (currency === dailyCurrency) + '">' + esc(currency) + '</button>').join('') + '</div>' : '';
    // The card shows its own sum: budget, minus what was spent before today, shared among the days left.
    const amount = value => money(value, info.currency);
    const month = new Date().toLocaleDateString('en-US', { month:'long' });
    const days = info.daysLeft === 1 ? 'today, the last day' : info.daysLeft + ' days, counting today';
    const before = info.limit - info.spentBefore;
    const explain = before > 0.004 ? amount(before) + ' left in your budget ÷ ' + (info.daysLeft === 1 ? '1 day' : info.daysLeft + ' days') + ' = ' + amount(info.allowance) + ' a day.' : 'Your ' + month + ' budget is already used up.';
    const tomorrow = info.tomorrow === null ? '' : 'Tomorrow: ' + amount(info.tomorrow);
    const row = (label, value, last) => '<div' + (last ? ' class="is-result"' : '') + '><span>' + label + '</span><b>' + value + '</b></div>';
    return '<section class="daily-card ' + (over ? 'is-over ' : '') + (compact ? 'compact' : '') + '">' +
      '<div class="daily-main"><div class="daily-top"><span class="daily-label">' + (over ? 'Today you went over by' : 'You can still spend today') + '</span>' + switcher + '</div>' +
      '<strong class="daily-amount">' + amount(Math.abs(info.leftToday)) + '</strong>' +
      '<p class="daily-explain">' + explain + '</p>' +
      '<div class="daily-meter" role="progressbar" aria-label="Today\'s amount used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(used) + '"><span style="width:' + used + '%"></span></div>' +
      '<div class="daily-caption"><span>Spent today: ' + amount(info.spentToday) + '</span><span>' + tomorrow + '</span></div></div>' +
      '<div class="daily-side">' + row('Your ' + month + ' budget', amount(info.limit)) + row('Spent before today', '−' + amount(info.spentBefore)) + row(before < -0.004 ? 'Over your budget by' : 'Left for ' + days, amount(Math.abs(before)), true) +
      '<p>Only counts ' + esc(info.categories.join(', ')) + ', the categories with a monthly budget.</p></div>' +
      '</section>';
  }

  function renderDailyBudget() {
    for (const id of ['daily-budget', 'daily-budget-budgets']) {
      const el = document.getElementById(id);
      if (el) el.innerHTML = id === 'daily-budget' ? homeBudgetMarkup() : dailyBudgetMarkup(true);
    }
    // The "Spent this month" bar now shows how much of the monthly budget is used.
    const bar = document.getElementById('spend-progress-bar');
    const track = bar?.parentElement;
    const label = document.getElementById('spend-progress-label');
    if (!bar) return;
    const currencies = budgetCurrencies();
    if (!currencies.length) { track.classList.add('hidden'); if (label) label.textContent = 'Your share · each currency apart'; return; }
    const info = dailyBudgetFor(dailyCurrency || currencies[0]);
    const percent = info.limit > 0 ? Math.round(info.spentMonth / info.limit * 100) : 0;
    track.classList.remove('hidden');
    bar.style.width = Math.min(100, percent) + '%';
    track.classList.toggle('over', percent > 100);
    if (label) label.textContent = percent + '% of ' + info.currency + ' budgets used';
  }

  /* ---------- Daily board ---------- */
  function boardCurrencies() {
    const list = [...new Set([...state.accounts.map(account => account.currency), ...state.transactions.map(tx => tx.currency)])].filter(Boolean).sort();
    return list.length ? list : ['USD'];
  }

  const inBoard = tx => board.together || tx.currency === board.currency;
  function dayTotals(rows) {
    let income = 0, expense = 0;
    for (const tx of rows) {
      if (tx.status === 'draft') continue;
      if (tx.kind === 'income') income += board.convert.value(tx, Number(tx.amount) || 0) || 0;
      expense += board.convert.value(tx, personalSpend(tx)) || 0;
    }
    return { income, expense };
  }

  function amountPair(totals, currency, small) {
    const parts = [];
    if (totals.income) parts.push('<span class="db-in">+' + money(totals.income, currency) + '</span>');
    if (totals.expense) parts.push('<span class="db-out">' + (totals.expense < 0 ? '+' : '−') + money(Math.abs(totals.expense), currency) + '</span>');
    return parts.join(small ? '' : ' ');
  }

  // The total of a day is one number: what came in minus what was spent.
  function dayNet(value, currency) {
    const net = Math.round(value * 100) / 100;
    return '<small>Net</small><span class="' + (net > 0 ? 'db-up' : net < 0 ? 'db-down' : '') + '">' + (net > 0 ? '+' : net < 0 ? '−' : '') + money(Math.abs(net), currency) + '</span>';
  }

  // The categories that took the most money on a day, biggest first.
  function topSpending(rows, income = false) {
    const map = new Map();
    for (const tx of rows) { const value = tx.status === 'draft' ? 0 : board.convert.value(tx, income ? (tx.kind === 'income' ? Number(tx.amount) || 0 : 0) : personalSpend(tx)) || 0; if (value) map.set(tx.category || 'Uncategorized', (map.get(tx.category || 'Uncategorized') || 0) + value); }
    return [...map].filter(([, value]) => value > 0.004).sort((a, b) => b[1] - a[1]).slice(0, income ? 2 : 3);
  }
  function cellNet(value, currency) {
    const net = Math.round(value * 100) / 100;
    return '<span class="db-net ' + (net > 0 ? 'db-up' : net < 0 ? 'db-down' : '') + '">' + cellAmount(net > 0 ? '+' : net < 0 ? '−' : '', Math.abs(net), currency) + '</span>';
  }
  function cellWords(totals, tops, currency) {
    if (!totals.income && !totals.expense) return '';
    const net = totals.income - totals.expense;
    return ', net ' + (net < 0 ? 'minus ' : '') + money(Math.abs(net), currency) + (tops.length ? '. Most spent on ' + tops.map(([name, value]) => name + ' ' + money(value, currency)).join(', ') : '');
  }

  // Phones get a rounded figure without the currency sign, because the full amount does not fit in a calendar cell.
  function cellAmount(sign, value, currency) {
    const short = value < 1000 ? String(Math.round(value) || '<1') : new Intl.NumberFormat('en-US', { notation:'compact', maximumFractionDigits:1 }).format(value);
    return '<span class="db-full">' + sign + money(value, currency).replace(/\.00$/, '') + '</span><span class="db-short">' + sign + esc(short) + '</span>';
  }

  // One line that reads as a sum: what came in, minus what was spent, is what was kept.
  function totalsMarkup(totals, others, currency) {
    const net = totals.income - totals.expense;
    const share = totals.income > 0 ? Math.max(0, Math.round(totals.expense / totals.income * 100)) : null;
    const part = (label, value, tone) => '<div class="' + tone + '"><span>' + label + '</span><strong>' + value + '</strong></div>';
    const note = [net < 0 ? 'You spent ' + money(Math.abs(net), currency) + ' more than you earned.' : '', share !== null ? (net < 0 ? '' : 'You spent ' + share + '% of what came in.') : totals.expense > 0 ? 'No income recorded in this period.' : '', 'Shared bills count only your share.', board.convert.note(), others ? others + (others === 1 ? ' transfer, repayment or adjustment is not counted.' : ' transfers, repayments or adjustments are not counted.') : ''].filter(Boolean).join(' ');
    return '<section class="panel money-line" aria-label="Summary of the period"><div class="money-sum">' +
      part('Income', money(totals.income, currency), 'is-in') + '<i aria-hidden="true">−</i>' + part('Expenses', money(totals.expense, currency), 'is-out') + '<i aria-hidden="true">=</i>' +
      part('Savings', (net < 0 ? '−' : '') + money(Math.abs(net), currency), net < 0 ? 'is-short' : 'is-kept') + '</div>' +
      (share !== null ? '<div class="money-bar" aria-hidden="true"><span class="' + (share > 100 ? 'over' : '') + '" style="width:' + Math.min(100, share) + '%"></span></div>' : '') + '<small>' + note + '</small></section>';
  }

  // Kept apart, the board shows one currency. Say what that leaves out, so nothing looks lost.
  function hiddenNotice(root) {
    if (board.together) return;
    const period = board.unit === 'year' ? board.month.slice(0, 4) : board.month, hidden = new Map();
    for (const tx of state.transactions) if (!inBoard(tx) && txDay(tx).startsWith(period)) hidden.set(tx.currency, (hidden.get(tx.currency) || 0) + 1);
    if (!hidden.size) return;
    const list = [...hidden].sort((a, b) => mainFirst(a[0], b[0])), count = list.reduce((sum, row) => sum + row[1], 0);
    root.insertAdjacentHTML('afterbegin', '<div class="board-hidden" role="note"><span>You are seeing only ' + esc(board.currency) + '. ' + list.map(row => row[1] + ' in ' + esc(row[0])).join(', ') + (count === 1 ? ' is' : ' are') + ' not shown.</span><span>' +
      list.map(row => '<button type="button" class="text-link" data-board-show="' + esc(row[0]) + '">Show ' + esc(row[0]) + '</button>').join('') +
      (balanceRate()?.rate ? '<button type="button" class="text-link" data-board-together>Show all together</button>' : '') + '</span></div>');
  }

  // The year: one box or one row per month. Picking a month opens it.
  function renderYearBoard(root) {
    const year = board.month.slice(0, 4), currency = board.currency, thisMonth = localIso().slice(0, 7);
    const months = Array.from({ length:12 }, (_, index) => ({ key:year + '-' + String(index + 1).padStart(2, '0'), rows:[] }));
    const yearRows = state.transactions.filter(tx => inBoard(tx) && txDay(tx).slice(0, 4) === year);
    for (const tx of yearRows) months[Number(txDay(tx).slice(5, 7)) - 1]?.rows.push(tx);
    document.getElementById('daily-totals').innerHTML = totalsMarkup(dayTotals(yearRows), yearRows.filter(tx => tx.kind !== 'income' && personalSpend(tx) === 0).length, currency);
    const signed = value => (value < 0 ? '−' : '') + money(Math.abs(value), currency);
    const open = (item, style, body) => '<button type="button" class="' + style + (item.key === thisMonth ? ' is-now' : '') + (item.rows.length ? '' : ' is-empty') + '" data-board-month="' + item.key + '" title="Open ' + monthTitle(item.key) + '">' + body + '</button>';
    if (board.mode === 'calendar') {
      root.innerHTML = '<div class="year-grid">' + months.map(item => {
        const t = dayTotals(item.rows);
        return open(item, 'panel year-box', '<b>' + monthTitle(item.key).split(' ')[0] + '</b>' + (item.rows.length ? '<span>In<em>' + money(t.income, currency) + '</em></span><span>Spent<em>' + money(t.expense, currency) + '</em></span><span class="year-kept">' + (t.income < t.expense ? 'Short' : 'Kept') + '<em>' + signed(t.income - t.expense) + '</em></span>' : '<small>Nothing recorded</small>'));
      }).join('') + '</div>';
      return;
    }
    const used = months.filter(item => item.rows.length).reverse();
    root.innerHTML = '<div class="panel year-list">' + (used.length ? '<div class="year-row year-head" aria-hidden="true"><span>Month</span><span>Income</span><span>Expenses</span><span>Savings</span></div>' + used.map(item => {
      const t = dayTotals(item.rows);
      return open(item, 'year-row', '<b>' + monthTitle(item.key).split(' ')[0] + '</b><span>' + money(t.income, currency) + '</span><span>' + money(t.expense, currency) + '</span><strong>' + signed(t.income - t.expense) + '</strong>');
    }).join('') : '<div class="empty-state">No ' + (board.together ? '' : esc(currency) + ' ') + 'transactions in ' + year + '. Use the arrows to move between years.</div>') + '</div>';
  }

  function renderDailyBoard() {
    const root = document.getElementById('daily-board');
    if (!root) return;
    const currencies = boardCurrencies();
    // With one total on, the currency only says how everything is shown. Kept apart, it says which records are shown.
    const chosen = currencies.includes(state.prefs.boardCurrency) ? state.prefs.boardCurrency : startingCurrency(null, currencies);
    board.together = converting() && currencies.length > 1;
    board.currency = chosen;
    board.convert = converter(board.currency);
    const select = document.getElementById('daily-currency');
    select.innerHTML = currencies.map(value => '<option value="' + esc(value) + '">' + esc(value) + '</option>').join('');
    select.value = chosen;
    board.unit = state.prefs.boardUnit === 'year' ? 'year' : 'month';
    board.mode = state.prefs.boardMode === 'calendar' ? 'calendar' : 'list';
    document.getElementById('daily-month-label').textContent = board.unit === 'year' ? board.month.slice(0, 4) : monthTitle(board.month);
    document.querySelectorAll('[data-board-unit]').forEach(button => { const active = button.dataset.boardUnit === board.unit; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
    document.querySelectorAll('[data-daily-mode]').forEach(button => { const active = button.dataset.dailyMode === board.mode; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });

    if (board.unit === 'year') { renderYearBoard(root); hiddenNotice(root); return; }
    const currency = board.currency;
    const monthRows = state.transactions.filter(tx => inBoard(tx) && txDay(tx).slice(0, 7) === board.month);
    const byDay = new Map(), expected = new Map(), projected = projectionsFor(board.month).filter(inBoard);
    for (const tx of monthRows) { const day = txDay(tx); if (!byDay.has(day)) byDay.set(day, []); byDay.get(day).push(tx); }
    for (const item of projected) { if (!expected.has(item.date)) expected.set(item.date, []); expected.get(item.date).push(item); }
    const totals = dayTotals(monthRows);
    const others = monthRows.filter(tx => tx.kind !== 'income' && personalSpend(tx) === 0).length;
    const expectedSum = new Map();
    for (const item of projected) expectedSum.set(item.currency, (expectedSum.get(item.currency) || 0) + item.amount);
    document.getElementById('daily-totals').innerHTML = totalsMarkup(totals, others, currency) + (projected.length ? '<p class="proj-note" role="note"><b>' + projected.length + ' expected</b> from what repeats: about ' + [...expectedSum].map(([code, amount]) => money(amount, code)).join(' + ') + '. They are not saved and not counted until you tap Add.</p>' : '');

    const today = localIso();
    const days = [...new Set([...byDay.keys(), ...expected.keys()])].sort().reverse();
    const dayBlock = day => {
      const rows = byDay.get(day) || [], coming = expected.get(day) || [];
      const date = new Date(day + 'T12:00:00');
      const t = dayTotals(rows);
      return '<section class="db-day"><header class="db-day-head"><span class="db-date"><b>' + date.getDate() + '</b><span>' + date.toLocaleDateString('en-US', { weekday:'long' }) + (day === today ? ' · Today' : '') + '<small>' + date.toLocaleDateString('en-US', { month:'short', year:'numeric' }) + '</small></span></span><span class="db-day-totals">' + (t.income || t.expense ? dayNet(t.income - t.expense, currency) : '<span class="db-zero">' + (coming.length ? 'Expected, not saved' : 'No income or spending') + '</span>') + '</span></header>' +
        (rows.length || coming.length ? '<div class="transaction-list">' + rows.map(tx => rowMarkup(tx, true)).join('') + coming.map(projectedRowMarkup).join('') + '</div>' : '<div class="empty-state">Nothing recorded on this day.</div>') + '</section>';
    };

    let body;
    if (board.mode === 'calendar') {
      const [year, month] = board.month.split('-').map(Number);
      const first = new Date(year, month - 1, 1);
      const offset = (first.getDay() + 6) % 7; // Monday first
      const total = daysInMonth(year, month);
      if (board.selectedDay.slice(0, 7) !== board.month) board.selectedDay = board.month === today.slice(0, 7) ? today : board.month + '-01';
      const cells = [];
      for (let i = 0; i < offset; i++) cells.push('<div class="db-cell db-pad" aria-hidden="true"></div>');
      for (let d = 1; d <= total; d++) {
        const key = board.month + '-' + String(d).padStart(2, '0');
        const t = dayTotals(byDay.get(key) || []);
        const count = (byDay.get(key) || []).length;
        const tops = topSpending(byDay.get(key) || []), earned = topSpending(byDay.get(key) || [], true);
        const biggest = Math.max(0, ...tops.map(item => item[1]), ...earned.map(item => item[1])), bar = (name, value, tone) => '<span class="db-top ' + tone + '">' + icon(categoryIcon(name)) + '<i><b style="width:' + Math.max(8, value / biggest * 100).toFixed(0) + '%"></b></i></span>';
        cells.push('<button type="button" class="db-cell' + (key === today ? ' is-today' : '') + (t.income || t.expense ? '' : ' is-quiet') + (key === board.selectedDay ? ' is-selected' : '') + (count ? ' has-items' : '') + '" data-daily-day="' + key + '" aria-label="' + esc(new Date(key + 'T12:00:00').toDateString()) + ', ' + count + ' transactions' + esc(cellWords(t, tops, currency)) + '"><span class="db-num">' + d + '</span>' + (t.income || t.expense ? cellNet(t.income - t.expense, currency) : count ? '<span class="db-dot">•</span>' : expected.has(key) ? '<span class="db-dot db-expected" title="Expected payment">◦</span>' : '') +
          (tops.length || earned.length ? '<span class="db-tops">' + earned.map(([name, value]) => bar(name, value, 'is-earned')).join('') + tops.map(([name, value]) => bar(name, value, 'is-spent')).join('') + '</span>' : '') + '</button>');
      }
      body = '<div class="panel db-calendar-panel"><div class="db-weekdays">' + ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(w => '<span>' + w + '</span>').join('') + '</div><div class="db-grid">' + cells.join('') + '</div></div><div class="panel db-list">' + dayBlock(board.selectedDay) + '</div>';
    } else {
      body = '<div class="panel db-list">' + (days.length ? days.map(dayBlock).join('') : '<div class="empty-state">No ' + (board.together ? '' : esc(currency) + ' ') + 'transactions in ' + monthTitle(board.month) + '. Use the arrows to move between months.</div>') + '</div>';
    }
    root.innerHTML = body;
    hiddenNotice(root);
  }

  function shiftMonth(delta) {
    const [year, month] = board.month.split('-').map(Number);
    const next = new Date(year, month - 1 + (board.unit === 'year' ? delta * 12 : delta), 1);
    board.month = next.getFullYear() + '-' + String(next.getMonth() + 1).padStart(2, '0');
    renderDailyBoard();
  }


  /* ---------- Entry guard: right currency, right account ---------- */
  const symbolFor = currency => { if (currency === 'PEN') return 'S/'; if (currency === 'USD') return 'US$'; try { return (0).toLocaleString('en-US', { style:'currency', currency }).replace(/[\d.,\s]/g, ''); } catch { return currency; } };
  function entryAccount() {
    const kind = document.getElementById('entry-kind').value;
    if (sharedPaidByOther()) return null; // no account moves, so its currency does not apply
    if (kind === 'transfer') return accountFor(document.getElementById('source-account').value);
    const field = document.getElementById('account-field');
    if (field && field.classList.contains('hidden')) return null;
    return accountFor(document.getElementById('account').value);
  }
  function percentile(values, p) { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]; }
  function updateEntryGuard() {
    const amountInput = document.getElementById('amount');
    const label = amountInput?.closest('label');
    if (!label) return;
    let chip = document.getElementById('amount-currency-chip');
    if (!chip) { chip = document.createElement('span'); chip.id = 'amount-currency-chip'; chip.className = 'currency-chip'; label.insertBefore(chip, amountInput); }
    let note = document.getElementById('entry-guard-note');
    if (!note) { note = document.createElement('div'); note.id = 'entry-guard-note'; note.className = 'entry-guard hidden'; note.setAttribute('role', 'status'); amountInput.closest('.form-row').after(note); }
    const account = entryAccount();
    const currency = account?.currency || (sharedPaidByOther() ? entryCurrency() : '');
    chip.textContent = currency ? 'in ' + currency + ' (' + symbolFor(currency) + ')' : '';
    chip.classList.toggle('hidden', !currency);
    const warnings = [];
    if (account) {
      const twins = state.accounts.filter(item => item.id !== account.id && item.name.trim().toLowerCase() === account.name.trim().toLowerCase());
      if (twins.length) warnings.push('You have “' + esc(account.name) + '” in ' + esc([account.currency, ...twins.map(item => item.currency)].join(' and ')) + '. This one records in <b>' + esc(account.currency) + '</b>.');
      const amount = Number(amountInput.value);
      const kind = document.getElementById('entry-kind').value;
      if (amount > 0) {
        const history = state.transactions.filter(tx => tx.status !== 'draft' && tx.id !== state.editingTransactionId && (tx.kind === kind || (kind === 'personal_expense' && tx.kind === 'shared')) && (tx.accountId === account.id || tx.sourceAccountId === account.id)).map(tx => Number(tx.amount)).filter(value => value > 0);
        if (history.length >= 3) {
          const usual = percentile(history, 0.9);
          if (amount > usual * 2.5) warnings.push('This is much higher than usual for ' + esc(account.name) + ': most entries here are under ' + money(usual, account.currency) + '. Check that the amount is in ' + esc(account.currency) + '.');
        }
      }
    }
    note.innerHTML = warnings.map(text => '<p>' + icon('triangle-alert') + ' ' + text + '</p>').join('');
    note.classList.toggle('hidden', !warnings.length);
  }
  for (const id of ['amount', 'account', 'source-account', 'entry-kind', 'shared-payer', 'shared-currency']) {
    const el = document.getElementById(id);
    el?.addEventListener('input', updateEntryGuard);
    el?.addEventListener('change', updateEntryGuard);
  }
  const baseOpenModal = openModal;
  openModal = function (kind, groupName) {
    const result = baseOpenModal.apply(this, arguments);
    const saved = { group:document.getElementById('group-name').value, friends:document.getElementById('friends').value };
    state.shareMode = null;
    setShareMode(groupName ? 'group' : 'person');
    if (groupName) { document.getElementById('group-name').value = saved.group || groupName; document.getElementById('friends').value = saved.friends; updateSplitPreview(); }
    setTimeout(updateEntryGuard, 0);
    return result;
  };
  const baseSetKind = setKind;
  setKind = function () { const result = baseSetKind.apply(this, arguments); updateEntryGuard(); return result; };
  const baseOpenEdit = openTransactionEdit;
  openTransactionEdit = function (transactionId) {
    const result = baseOpenEdit.apply(this, arguments);
    const tx = state.transactions.find(item => item.id === transactionId);
    if (tx?.kind === 'shared') {
      const group = groupFor(tx.groupId);
      const saved = { group:document.getElementById('group-name').value, friends:document.getElementById('friends').value, payer:document.getElementById('payer-name').value };
      state.shareMode = null;
      if (group?.is_direct) { setShareMode('person'); const people = saved.friends ? saved.friends.split(',').map(name => name.trim()).filter(Boolean) : []; if (saved.payer && !people.some(name => name.toLowerCase() === saved.payer.toLowerCase())) people.unshift(saved.payer); document.getElementById('share-person').value = people.join(', '); syncPersonFields(); if (saved.payer) document.getElementById('payer-name').value = saved.payer; }
      else { setShareMode('group'); document.getElementById('group-name').value = saved.group; document.getElementById('friends').value = saved.friends; document.getElementById('payer-name').value = saved.payer; syncPayerFields(); updateSplitPreview(); }
    }
    setTimeout(updateEntryGuard, 0);
    return result;
  };



  /* ---------- Share with one person or with a group ---------- */
  state.shareMode = 'person';
  const payerSelect = document.getElementById('shared-payer');
  function renderPeopleOptions() {
    const names = [...new Map(state.members.concat(state.directGroup?.members || []).map(member => [member.display_name.trim().toLowerCase(), member.display_name.trim()])).values()].sort((a, b) => a.localeCompare(b));
    document.getElementById('people-options').innerHTML = names.map(name => '<option value="' + esc(name) + '"></option>').join('');
  }
  function syncPersonFields() {
    if (state.shareMode !== 'person') return;
    const people = document.getElementById('share-person').value.split(',').map(name => name.trim()).filter(Boolean);
    document.getElementById('group-name').value = ''; // blank group = shared directly with these people
    document.getElementById('friends').value = people.join(', ');
    const several = people.length > 1;
    const payerInput = document.getElementById('payer-name');
    if (!several || !people.some(name => name.toLowerCase() === payerInput.value.trim().toLowerCase())) payerInput.value = several ? '' : people[0] || '';
    const other = payerSelect.querySelector('option[value="someone-else"]');
    if (other) other.textContent = several ? 'One of them' : 'They paid';
    document.getElementById('payer-name-field').classList.toggle('hidden', !several || payerSelect.value !== 'someone-else');
    document.getElementById('friends').dispatchEvent(new Event('input'));
  }
  function setShareMode(mode) {
    const changed = state.shareMode !== mode;
    state.shareMode = mode;
    const person = mode === 'person';
    document.querySelectorAll('[data-share-mode]').forEach(button => { const active = button.dataset.shareMode === mode; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
    document.getElementById('share-person-field').classList.toggle('hidden', !person);
    document.getElementById('group-name-field').classList.toggle('hidden', person);
    document.getElementById('friends-field').classList.toggle('hidden', person);
    const other = payerSelect.querySelector('option[value="someone-else"]');
    if (other) other.textContent = person ? 'They paid' : 'Someone else';
    if (changed && person) { document.getElementById('share-person').value = ''; }
    if (changed && !person) { document.getElementById('group-name').value = ''; document.getElementById('friends').value = ''; document.getElementById('payer-name').value = ''; }
    renderPeopleOptions();
    syncPayerFields();
    syncPersonFields();
    updateSplitPreview();
  }
  document.querySelectorAll('[data-share-mode]').forEach(button => button.addEventListener('click', () => setShareMode(button.dataset.shareMode)));
  document.getElementById('share-person').addEventListener('input', syncPersonFields);
  document.getElementById('share-person').addEventListener('change', syncPersonFields);
  const baseSyncPayer = syncPayerFields;
  syncPayerFields = function () { const result = baseSyncPayer.apply(this, arguments); if (state.shareMode === 'person') { const several = document.getElementById('share-person').value.split(',').filter(name => name.trim()).length > 1; document.getElementById('payer-name-field').classList.toggle('hidden', !several || payerSelect.value !== 'someone-else'); } return result; };
  document.getElementById('expense-form').addEventListener('submit', syncPersonFields, true);


  /* ---------- Shared: one total on top, people with a balance below ---------- */
  const people = { showAll:false, query:'' };
  const signedMoney = (amount, currency) => money(Math.abs(amount), currency);
  function peopleIndex() {
    const map = new Map();
    const allMembers = state.members.concat(state.directGroup?.members || []);
    const add = (name, memberId) => {
      const key = name.trim().toLowerCase();
      if (!map.has(key)) map.set(key, { key, name:name.trim(), memberIds:new Set(), entries:[], totals:new Map() });
      if (memberId) map.get(key).memberIds.add(memberId);
      return map.get(key);
    };
    for (const member of allMembers) add(member.display_name, member.id);
    for (const friend of state.friends) {
      const person = add(friend.name, friend.memberId);
      person.entries.push(friend);
      const amount = Number(friend.balance || 0);
      const key = friend.currency + (amount > 0 ? ':owed' : ':due');
      person.totals.set(key, (person.totals.get(key) || 0) + amount);
    }
    for (const person of map.values()) {
      for (const [currency, amount] of person.totals) if (Math.abs(amount) < 0.005) person.totals.delete(currency);
      person.pending = person.totals.size > 0;
      person.weight = Math.max(0, ...[...person.totals.values()].map(Math.abs));
      const firstId = [...person.memberIds][0];
      person.color = memberColor(firstId);
    }
    return [...map.values()];
  }
  // What is left with a person once every group and the individual expenses are added up, by currency.
  // Never converted: a debt is paid in the currency it was made in.
  function personNet(person) {
    const net = new Map();
    for (const entry of person.entries) net.set(entry.currency, (net.get(entry.currency) || 0) + Number(entry.balance || 0));
    return { rows:[...net].sort((a, b) => mainFirst(a[0], b[0])).filter(([, amount]) => Math.abs(amount) >= 0.005) };
  }
  function renderSharedTotal() {
    const el = document.getElementById('shared-total');
    if (!el) return;
    const owed = new Map(), due = new Map();
    for (const friend of state.friends) {
      const amount = Number(friend.balance || 0);
      const side = amount > 0 ? owed : due;
      side.set(friend.currency, (side.get(friend.currency) || 0) + Math.abs(amount));
    }
    const order = map => [...map].filter(([, a]) => a >= 0.005).sort((a, b) => a[0] === 'PEN' ? -1 : b[0] === 'PEN' ? 1 : a[0].localeCompare(b[0]));
    const block = (title, map, cls) => {
      const rows = order(map);
      return '<div class="shared-total-block ' + cls + '"><span class="daily-label">' + title + '</span>' + (rows.length ? rows.map(([c, a]) => '<strong>' + money(a, c) + '</strong>').join('') : '<strong class="zero">Nothing</strong>') + '</div>';
    };
    el.innerHTML = '<section class="shared-total-card">' + block('You are owed', owed, 'is-owed') + block('You owe', due, 'is-due') + '</section>';
  }
  renderFriends = function () {
    renderSharedTotal();
    const list = document.getElementById('friend-list');
    const all = peopleIndex();
    const pending = all.filter(person => person.pending);
    const query = people.query.trim().toLowerCase();
    let shown = query ? all.filter(person => person.name.toLowerCase().includes(query)) : people.showAll ? all : pending;
    shown = shown.sort((a, b) => (b.pending - a.pending) || (b.weight - a.weight) || a.name.localeCompare(b.name));
    const showAllButton = document.getElementById('people-show-all');
    const settledCount = all.length - pending.length;
    showAllButton.textContent = people.showAll ? 'Only with a balance' : 'Show everyone' + (settledCount ? ' (' + all.length + ')' : '');
    showAllButton.setAttribute('aria-pressed', people.showAll);
    showAllButton.classList.toggle('hidden', !settledCount && !people.showAll);
    document.getElementById('people-caption').textContent = query ? 'Search results across everyone.' : people.showAll ? 'Everyone you have shared with, including settled people.' : pending.length + (pending.length === 1 ? ' person has' : ' people have') + ' a balance with you.';
    list.innerHTML = shown.length ? shown.map(person => {
      const net = personNet(person);
      const lines = net.rows.map(([currency, amount]) => '<span class="' + (amount > 0 ? 'owes-you' : 'you-owe') + '">' + (amount > 0 ? 'owes you ' : 'you owe ') + '<b>' + money(Math.abs(amount), currency) + '</b></span>').join('');
      const head = '<span class="friend-avatar ' + person.color + '">' + esc(person.name.charAt(0).toUpperCase()) + '</span><span class="friend-name"><strong>' + esc(person.name) + '</strong></span><span class="person-totals">' + (lines || '<span class="settled">' + (person.pending ? 'even overall' : 'settled up') + '</span>') + '</span>';
      return '<button type="button" class="person-row person-link' + (person.pending ? '' : ' is-settled') + '" data-open-person="' + esc(person.key) + '">' + head + '<span class="person-chevron" aria-hidden="true">›</span></button>';
    }).join('') : '<div class="empty-state">' + (query ? 'Nobody matches “' + esc(people.query) + '”.' : all.length ? 'Everyone is settled up. Use “Show everyone” to see them.' : 'People appear here when you share an expense with someone or with a group.') + '</div>';
    renderPerson();
    document.getElementById('shared-count').textContent = new Set(pending.filter(person => [...person.totals.values()].some(amount => amount > 0)).map(person => person.name)).size;
  };
  document.getElementById('people-search').addEventListener('input', event => { people.query = event.target.value; renderFriends(); });
  document.getElementById('people-show-all').addEventListener('click', () => { people.showAll = !people.showAll; renderFriends(); });


  /* ---------- Charts: spending by period and monthly trend ---------- */
  // Read-only. Each currency is shown on its own, never converted. Archived accounts are not listed,
  // but their past movements still count by date and category.
  const TOGETHER = 'both';
  const extraColors = ['#3E4654', '#8A94A3', '#B9D41F', '#5B6472', '#C9CFD6', '#2A2F36', '#9AA3AE', '#E6E9ED'];
  const monthShift = (key, delta) => { const [y, m] = key.split('-').map(Number); const d = new Date(y, m - 1 + delta, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const shortMonth = key => new Date(key + '-01T12:00:00').toLocaleDateString('en-US', { month:'short' });
  function spendRange() {
    const value = state.prefs.spendRange || 'this_month';
    const now = localIso().slice(0, 7);
    if (value === 'last_month') { const m = monthShift(now, -1); return { from:m, to:m, label:'Where it went in ' + monthTitle(m) + '.' }; }
    if (value === 'last_3') return { from:monthShift(now, -2), to:now, label:'Where it went in the last 3 months.' };
    if (value === 'this_year') return { from:now.slice(0, 4) + '-01', to:now, label:'Where it went this year.' };
    if (value === 'last_12') return { from:monthShift(now, -11), to:now, label:'Where it went in the last 12 months.' };
    return { from:now, to:now, label:'Where it went this month.' };
  }
  function categoryColor(name, index) { return categories.find(item => item.name === name)?.color || extraColors[index % extraColors.length]; }
  const donutView = { rows:[], total:0, currency:'USD', active:null };
  renderLegend = function () {
    const currencySelect = document.getElementById('spend-currency');
    const available = [...new Set([...state.accounts.map(account => account.currency), ...state.transactions.filter(tx => personalSpend(tx) !== 0).map(tx => tx.currency)])].filter(Boolean).sort();
    if (!available.length) available.push('USD');
    const currency = available.includes(state.prefs.spendCurrency) ? state.prefs.spendCurrency : startingCurrency(null, available);
    const together = converting() && available.length > 1;
    state.spendCurrency = currency;
    currencySelect.innerHTML = available.map(value => '<option value="' + esc(value) + '">' + esc(value) + '</option>').join('');
    currencySelect.value = currency;
    const range = spendRange(), convert = converter(currency);
    document.getElementById('spend-range').value = state.prefs.spendRange || 'this_month';
    document.getElementById('spend-range-caption').textContent = range.label;
    const totals = new Map();
    for (const tx of state.transactions) {
      if (!together && tx.currency !== currency) continue;
      const month = monthKey(tx.date);
      if (month < range.from || month > range.to) continue;
      const amount = convert.value(tx, personalSpend(tx));
      if (!amount) continue;
      const name = tx.category || 'Uncategorized';
      totals.set(name, (totals.get(name) || 0) + amount);
    }
    let rows = [...totals].filter(([, amount]) => amount > 0.004).sort((a, b) => b[1] - a[1]);
    if (rows.length > 7) rows = rows.slice(0, 6).concat([['Other', rows.slice(6).reduce((sum, [, amount]) => sum + amount, 0)]]);
    const total = rows.reduce((sum, [, amount]) => sum + amount, 0);
    let stop = 0;
    donutView.rows = rows.map(([name, amount], index) => {
      const share = amount / total, from = stop;
      stop += share;
      return { name, amount, share, from, color:name === 'Other' ? '#D5DAE0' : categoryColor(name, index), icon:name === 'Other' ? 'tag' : categoryIcon(name) };
    });
    Object.assign(donutView, { total, currency, active:null });
    document.getElementById('spend-note').textContent = convert.note();
    // Arcs are drawn as strokes, with a small gap so neighbours never touch.
    const radius = 82, around = 2 * Math.PI * radius, gap = rows.length > 1 ? 3 : 0;
    document.getElementById('spend-arcs').innerHTML = donutView.rows.length ? donutView.rows.map((row, index) => {
      const length = Math.max(1, row.share * around - gap);
      return '<circle class="donut-arc" data-spend-part="' + index + '" cx="100" cy="100" r="' + radius + '" stroke="' + row.color + '" stroke-dasharray="' + length + ' ' + (around - length) + '" transform="rotate(' + (row.from * 360 - 90) + ' 100 100)"/>';
    }).join('') : '<circle cx="100" cy="100" r="' + radius + '" fill="none" stroke="#EDEFF2" stroke-width="30"/>';
    document.getElementById('category-legend').innerHTML = donutView.rows.length ? donutView.rows.map((row, index) => '<button type="button" class="legend-row" data-spend-part="' + index + '" aria-label="' + esc(row.name + ', ' + money(row.amount, currency) + ', ' + Math.round(row.share * 100) + '%') + '"><span class="legend-dot" style="background:' + row.color + '"></span>' + icon(row.icon) + '<span class="legend-name">' + esc(row.name) + '</span><strong>' + Math.round(row.share * 100) + '%</strong></button>').join('') : '<div class="empty-state">No ' + esc(together ? '' : currency + ' ') + 'spending in this period.</div>';
    showSpendPart(null);
  };
  function showSpendPart(index) {
    const row = donutView.rows[index] || null;
    donutView.active = row ? Number(index) : null;
    document.getElementById('spend-donut').classList.toggle('has-active', Boolean(row));
    document.querySelectorAll('[data-spend-part]').forEach(node => node.classList.toggle('is-active', Boolean(row) && Number(node.dataset.spendPart) === donutView.active));
    document.getElementById('chart-icon').innerHTML = row ? icon(row.icon) : '';
    document.getElementById('chart-total').textContent = money(row ? row.amount : donutView.total, donutView.currency);
    document.getElementById('chart-label').textContent = row ? row.name + ' · ' + Math.round(row.share * 100) + '%' : 'total spent';
  }
  const spendWrap = document.querySelector('.spending-chart-wrap');
  const spendPart = event => event.target.closest('[data-spend-part]')?.dataset.spendPart ?? null;
  // Mouse: follows the pointer. Touch and keyboard: a tap or focus keeps it until another one, or a tap outside.
  spendWrap.addEventListener('pointerover', event => { if (event.pointerType === 'mouse') showSpendPart(spendPart(event)); });
  spendWrap.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') showSpendPart(null); });
  spendWrap.addEventListener('focusin', event => { if (event.target.matches(':focus-visible')) showSpendPart(spendPart(event)); });
  document.addEventListener('click', event => {
    const part = spendWrap.contains(event.target) ? spendPart(event) : null;
    if (part !== null || donutView.active !== null) showSpendPart(part);
  });

  /* ---------- One rate for every page. The Dashboard itself is in dashboard.js ---------- */
  // Read-only. Months come from the records. "Together" adds soles and dollars at the one rate in Settings.
  const dayGap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  // One rate for everything, from any year: the one in Settings, or the latest exchange when none is typed.
  function conversionFactor(target, tx, rate) {
    if (tx.currency === target) return 1;
    return rate ? (target === 'USD' ? 1 / rate : rate) : null;
  }
  // Adds up records in one currency. Records that cannot be converted yet are counted, never guessed.
  function converter(target) {
    const rate = balanceRate()?.rate, missing = new Set();
    return {
      value(tx, amount) {
        if (!amount) return 0;
        const factor = conversionFactor(target, tx, rate);
        if (factor === null) { missing.add(tx.id); return null; }
        return amount * factor;
      },
      how() { return rate ? 'at ' + rate.toFixed(3) + ' soles per dollar' : 'once you write an exchange rate in Settings'; },
      note() { return missing.size ? missing.size.toLocaleString('en-US') + (missing.size === 1 ? ' record' : ' records') + ' not added: write an exchange rate in Settings.' : ''; },
    };
  }
  // The one rate every page uses: the one set in Settings, or the latest exchange.
  function balanceRate() {
    const own = Number(state.prefs.rate);
    if (own > 0) return { rate:own, own:true };
    const last = lastExchange();
    return last ? { rate:last.rate, date:last.date } : null;
  }
  function inCurrency(byCurrency, rate, target) {
    let sum = 0;
    for (const [currency, amount] of byCurrency) sum += currency === target ? amount : target === 'USD' ? amount / rate : amount * rate;
    return sum;
  }
  const inMain = (byCurrency, rate) => inCurrency(byCurrency, rate, state.mainCurrency);
  const converting = () => state.prefs.multi === 'convert';
  viewRate = () => converting() ? balanceRate()?.rate || null : null;
  function monthsBetween(from, to) { const list = []; for (let month = from; month <= to; month = monthShift(month, 1)) list.push(month); return list; }

  /* ---------- Dollars bought and sold ---------- */
  // A new purchase is one transfer with two amounts. Older ones were imported as two transfers, one per currency.
  // Confirming a pair only writes a link in the note of both records: amounts, accounts and balances never change.
  const LINK = /^fx-(buy|sell):(.+)$/;
  let exchangeShown = 5, exchangeBusy = false;
  const rejectedKey = () => 'buddi-fx-rejected:' + (state.user?.id || 'local');
  function rejectedPairs() { try { return new Set(JSON.parse(localStorage.getItem(rejectedKey()) || '[]')); } catch { return new Set(); } }
  const pairKey = (pen, usd) => pen.id + '|' + usd.id;
  function linkOf(tx, byId) {
    const match = LINK.exec(tx.note || ''), other = match && byId.get(match[2]);
    return other && other.note === 'fx-' + match[1] + ':' + tx.id ? { other, type:match[1] } : null;
  }
  // A transfer between soles and dollars counts as an exchange when it is marked or its name says so.
  // Money moved through cash, a card or a balance with friends uses a made-up rate, so it is left out. The rest is asked, never guessed.
  const EXCHANGE_WORDS = /compra|venta|cambio|d[oó]lar|bought|sold|purchase|exchange/i, NOT_A_BANK = /splitwise|cash|efectivo|credit|card|tarjeta|\btc\b/i, PAYMENT_WORDS = /payment|pago/i;
  const likelyRate = rate => rate >= 2.5 && rate <= 5;
  function exchangeRecords(status = 'done') {
    const byId = new Map(state.transactions.map(tx => [tx.id, tx])), refused = new Set(state.prefs.notExchanges || []), list = [];
    for (const tx of state.transactions) {
      if (tx.kind !== 'transfer' || tx.status === 'draft') continue;
      if (tx.currency !== tx.destinationCurrency) {
        const buy = tx.currency === 'PEN', pen = buy ? tx.amount : tx.destinationAmount, usd = buy ? tx.destinationAmount : tx.amount;
        const marked = Boolean(dollarMark(tx)), named = EXCHANGE_WORDS.test(tx.title || '');
        const is = marked || (named && !refused.has(tx.id)) ? 'done' : refused.has(tx.id) || PAYMENT_WORDS.test(tx.title || '') || NOT_A_BANK.test(tx.sourceAccount + ' ' + tx.destinationAccount) ? 'other' : 'ask';
        if (is === status) list.push({ id:tx.id, date:tx.date, pen, usd, rate:pen / usd, type:buy ? 'buy' : 'sell', linked:false, from:tx.sourceAccount, to:tx.destinationAccount });
      } else if (tx.currency === 'PEN' && status === 'done') {
        const link = linkOf(tx, byId);
        if (link && link.other.currency === 'USD') list.push({ id:tx.id, date:tx.date, pen:tx.amount, usd:link.other.amount, rate:tx.amount / link.other.amount, type:link.type, linked:true });
      }
    }
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }
  const lastExchange = () => [...exchangeRecords(), ...exchangeRecords('ask')].filter(item => likelyRate(item.rate)).sort((a, b) => b.date.localeCompare(a.date))[0];
  function exchangeSuggestions() {
    const byId = new Map(state.transactions.map(tx => [tx.id, tx])), rejected = rejectedPairs();
    const free = state.transactions.filter(tx => tx.kind === 'transfer' && tx.status !== 'draft' && tx.currency === tx.destinationCurrency && (!tx.note || (LINK.test(tx.note) && !linkOf(tx, byId))));
    const dollars = free.filter(tx => tx.currency === 'USD' && tx.amount >= 20), options = [];
    for (const pen of free) {
      if (pen.currency !== 'PEN') continue;
      for (const usd of dollars) {
        const rate = pen.amount / usd.amount;
        if (rate < 3.1 || rate > 4.2) continue;
        const gap = Math.round(dayGap(pen.date, usd.date));
        if (gap <= 3 && (EXCHANGE_WORDS.test(pen.title || '') || EXCHANGE_WORDS.test(usd.title || '')) && !rejected.has(pairKey(pen, usd))) options.push({ pen, usd, rate, gap });
      }
    }
    const used = new Set(), pairs = [];
    for (const option of options.sort((a, b) => a.gap - b.gap || b.usd.amount - a.usd.amount)) {
      if (used.has(option.pen.id) || used.has(option.usd.id)) continue;
      used.add(option.pen.id); used.add(option.usd.id);
      pairs.push(option);
    }
    return pairs.sort((a, b) => b.pen.date.localeCompare(a.pen.date));
  }
  const fullDate = date => new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' });
  function renderExchange() {
    const root = document.getElementById('exchange-list');
    if (!root) return;
    const done = exchangeRecords(), ask = exchangeRecords('ask'), pairs = exchangeSuggestions(), bought = done.filter(item => item.type === 'buy' && likelyRate(item.rate));
    const usd = bought.reduce((sum, item) => sum + item.usd, 0), pen = bought.reduce((sum, item) => sum + item.pen, 0);
    const lowest = [...bought].sort((a, b) => a.rate - b.rate)[0];
    const leg = tx => '<li><b>' + money(tx.amount, tx.currency) + '</b><span>' + esc(tx.sourceAccount || 'Account') + ' → ' + esc(tx.destinationAccount || 'Account') + '<small>' + fullDate(tx.date) + ' · ' + esc(tx.title) + '</small></span></li>';
    const stats = bought.length ? '<div class="trend-stats fx-stats"><div><small>Dollars bought</small><b>' + money(usd, 'USD') + '</b></div><div><small>Your average rate</small><b>' + (pen / usd).toFixed(3) + '</b></div><div><small>Lowest rate you paid</small><b>' + lowest.rate.toFixed(3) + ' · ' + fullDate(lowest.date) + '</b></div></div>' : '';
    const waiting = ask.length + pairs.length;
    root.innerHTML = stats +
      (ask.length ? '<h3 class="fx-title">Did you buy or sell dollars here? <span>' + ask.length + ' to confirm</span></h3><p class="fx-help">Your answer only adds a mark. Amounts and balances stay the same.</p>' +
        ask.slice(0, exchangeShown).map(item => '<article class="fx-ask"><div><b>' + (item.type === 'buy' ? money(item.pen, 'PEN') + ' → ' + money(item.usd, 'USD') : money(item.usd, 'USD') + ' → ' + money(item.pen, 'PEN')) + '</b><small>' + fullDate(item.date) + ' · ' + esc(item.from || 'Account') + ' → ' + esc(item.to || 'Account') + ' · ' + item.rate.toFixed(3) + '</small></div><div class="fx-ask-actions"><button type="button" class="primary-button" data-fx="mark" data-fx-id="' + esc(item.id) + '">' + (item.type === 'buy' ? 'I bought dollars' : 'I sold dollars') + '</button><button type="button" class="secondary-button" data-fx="refuse" data-fx-id="' + esc(item.id) + '">No</button></div></article>').join('') +
        (ask.length > exchangeShown ? '<button type="button" class="secondary-button fx-more" data-fx="more">Show more (' + (ask.length - exchangeShown) + ')</button>' : '') : '') +
      (pairs.length ? '<h3 class="fx-title">Are these the same purchase? <span>' + pairs.length + ' to check</span></h3><p class="fx-help">Similar dates, a likely rate and a name that talks about dollars. Confirming only links the two records. Amounts and balances stay the same.</p>' +
        pairs.slice(0, exchangeShown).map(pair => '<article class="fx-pair" data-fx-pen="' + esc(pair.pen.id) + '" data-fx-usd="' + esc(pair.usd.id) + '"><ul>' + leg(pair.pen) + leg(pair.usd) + '</ul><div class="fx-rate"><strong>' + pair.rate.toFixed(3) + '</strong><small>soles per dollar</small></div><div class="fx-actions"><button type="button" class="primary-button" data-fx="buy">I bought dollars</button><button type="button" class="secondary-button" data-fx="sell">I sold dollars</button><button type="button" class="text-link" data-fx="no">Not a pair</button></div></article>').join('') +
        (pairs.length > exchangeShown ? '<button type="button" class="secondary-button fx-more" data-fx="more">Show more (' + (pairs.length - exchangeShown) + ')</button>' : '') : '') +
      (done.length ? '<h3 class="fx-title">Your exchanges</h3>' + done.map(item => '<div class="fx-row"><span>' + fullDate(item.date) + '<small>' + (!likelyRate(item.rate) ? 'Check the amounts. Not in the chart' : item.type === 'buy' ? 'Bought dollars' : 'Sold dollars') + '</small></span><span>' + (item.type === 'buy' ? money(item.pen, 'PEN') + ' → ' + money(item.usd, 'USD') : money(item.usd, 'USD') + ' → ' + money(item.pen, 'PEN')) + '</span><b>' + item.rate.toFixed(3) + '</b>' + (item.linked ? '<button type="button" class="text-link" data-fx="undo" data-fx-id="' + esc(item.id) + '">Unlink</button>' : '<button type="button" class="text-link" data-edit-exchange="' + esc(item.id) + '">Edit</button>') + '</div>').join('') : '') +
      (!done.length && !waiting ? '<div class="empty-state">No dollar purchases yet. Add a transfer from a soles account to a dollar account and Buddi keeps the rate.</div>' : '');
    renderRateChart(done.filter(item => likelyRate(item.rate)));
  }
  // One point for each exchange, at the rate really paid. The list below holds the same numbers.
  function renderRateChart(records) {
    const root = document.getElementById('rate-chart'), select = document.getElementById('rate-period'), today = localIso();
    if (document.getElementById('exchange-view').classList.contains('hidden')) return;
    const years = [...new Set(records.map(item => item.date.slice(0, 4)))], chosen = years.includes(state.prefs.ratePeriod) || state.prefs.ratePeriod === '12' ? state.prefs.ratePeriod : 'all';
    select.innerHTML = '<option value="all">All time</option><option value="12">Last 12 months</option>' + years.map(year => '<option value="' + year + '">' + year + '</option>').join('');
    select.value = chosen;
    const from = chosen === '12' ? (Number(today.slice(0, 4)) - 1) + today.slice(4) : '';
    const shown = records.filter(item => chosen === 'all' || (chosen === '12' ? item.date > from : item.date.startsWith(chosen))).sort((a, b) => a.date.localeCompare(b.date));
    document.getElementById('rate-caption').textContent = shown.length ? shown.length + (shown.length === 1 ? ' exchange' : ' exchanges') + ', soles per dollar, one dot for each.' : 'Soles per dollar.';
    if (!shown.length) { root.innerHTML = '<div class="empty-state">No exchanges in this period.</div>'; return; }
    const W = Math.max(280, Math.round(root.clientWidth || 800)), H = W < 560 ? 240 : 300, left = 44, right = 14, top = 14, bottom = 30;
    const time = date => Date.parse(date + 'T12:00:00'), rates = shown.map(item => item.rate);
    let low = Math.min(...rates), high = Math.max(...rates);
    const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1].find(size => (Math.max(high - low, 0.04)) / size <= 5) || 1;
    low = Math.floor(low / step - 0.25) * step; high = Math.ceil(high / step + 0.25) * step;
    // One step for each exchange, in order, so purchases made close together are not squeezed to one side.
    const slot = index => shown.length === 1 ? (left + W - right) / 2 : left + 8 + index / (shown.length - 1) * (W - left - right - 16), spot = new Map(shown.map((item, index) => [item, index]));
    const x = item => slot(spot.get(item)), y = rate => top + (high - rate) / (high - low) * (H - top - bottom);
    let grid = '';
    for (let value = low; value <= high + step / 2; value += step) grid += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + y(value).toFixed(1) + '" y2="' + y(value).toFixed(1) + '" class="rate-grid"/><text x="' + (left - 8) + '" y="' + (y(value) + 4).toFixed(1) + '" text-anchor="end">' + value.toFixed(2) + '</text>';
    const span = (time(shown[shown.length - 1].date) - time(shown[0].date)) / 864e5, ticks = Math.min(W < 560 ? 3 : 6, shown.length), used = new Set();
    for (let index = 0; index < ticks; index++) {
      const at = ticks === 1 ? 0 : Math.round((shown.length - 1) * index / (ticks - 1)), label = new Date(shown[at].date + 'T12:00:00').toLocaleDateString('en-US', span > 60 ? { month:'short', year:'numeric' } : { month:'short', day:'numeric' });
      if (used.has(label)) continue;
      used.add(label);
      grid += '<text x="' + slot(at).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (index === 0 && ticks > 1 ? 'start' : index === ticks - 1 && ticks > 1 ? 'end' : 'middle') + '">' + label + '</text>';
    }
    const words = item => (item.type === 'buy' ? 'Bought ' : 'Sold ') + money(item.usd, 'USD') + ' for ' + money(item.pen, 'PEN');
    const line = shown.length > 1 ? '<polyline class="rate-line" points="' + shown.map(item => x(item).toFixed(1) + ',' + y(item.rate).toFixed(1)).join(' ') + '"/>' : '';
    const dots = shown.map((item, index) => '<circle class="rate-dot' + (item.type === 'sell' ? ' rate-sold' : '') + '" cx="' + x(item).toFixed(1) + '" cy="' + y(item.rate).toFixed(1) + '" r="4.5" data-rate-dot="' + index + '"/>').join('');
    root.innerHTML = (shown.some(item => item.type === 'sell') ? '<div class="trend-legend"><span><i class="rate-key"></i>Bought</span><span><i class="rate-key rate-key-sold"></i>Sold</span></div>' : '') +
      '<div class="rate-plot"><svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" tabindex="0" aria-label="Your exchange rate over time, from ' + fullDate(shown[0].date) + ' to ' + fullDate(shown[shown.length - 1].date) + '. Use the arrow keys to read each one.">' + grid + line + dots + '</svg><div class="rate-tip hidden" role="status"></div></div>';
    const plot = root.querySelector('.rate-plot'), svg = plot.querySelector('svg'), tip = plot.querySelector('.rate-tip');
    let active = -1;
    const show = index => {
      active = index;
      const item = shown[index], cx = x(item);
      svg.querySelectorAll('.rate-dot').forEach((dot, at) => dot.classList.toggle('is-on', at === index));
      tip.innerHTML = '<b>' + item.rate.toFixed(3) + '</b><span>' + fullDate(item.date) + '</span><span>' + esc(words(item)) + '</span>';
      tip.classList.remove('hidden');
      tip.style.left = Math.min(Math.max(0, cx - tip.offsetWidth / 2), W - tip.offsetWidth) + 'px';
      const above = y(item.rate) - tip.offsetHeight - 12;
      tip.style.top = (above >= 0 ? above : y(item.rate) + 14) + 'px';
    };
    const hide = () => { active = -1; tip.classList.add('hidden'); svg.querySelectorAll('.is-on').forEach(dot => dot.classList.remove('is-on')); };
    const near = event => {
      const box = svg.getBoundingClientRect(), px = event.clientX - box.left, py = event.clientY - box.top;
      let best = 0, distance = Infinity;
      shown.forEach((item, index) => { const away = Math.abs(x(item) - px) + Math.abs(y(item.rate) - py) / 4; if (away < distance) { distance = away; best = index; } });
      show(best);
    };
    svg.addEventListener('pointermove', near); svg.addEventListener('pointerdown', near);
    svg.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') hide(); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      show(active < 0 ? shown.length - 1 : Math.min(shown.length - 1, Math.max(0, active + (event.key === 'ArrowRight' ? 1 : -1))));
    });
  }
  document.getElementById('rate-period').addEventListener('change', event => { savePreferences({ ratePeriod:event.target.value }); renderExchange(); });
  let rateWidth = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== rateWidth) { rateWidth = window.innerWidth; renderExchange(); } });
  async function writeNotes(first, firstNote, second, secondNote) {
    const before = first.note || null;
    const one = await db.from('transactions').update({ note:firstNote }).eq('id', first.id).select('id').single();
    if (one.error) throw one.error;
    const two = await db.from('transactions').update({ note:secondNote }).eq('id', second.id).select('id').single();
    if (two.error) { await db.from('transactions').update({ note:before }).eq('id', first.id); throw two.error; }
    first.note = firstNote || ''; second.note = secondNote || '';
  }
  document.getElementById('exchange-list').addEventListener('click', async event => {
    const edit = event.target.closest('[data-edit-exchange]');
    if (edit) { openTransactionEdit(edit.dataset.editExchange); return; }
    const button = event.target.closest('[data-fx]');
    if (!button || exchangeBusy) return;
    const action = button.dataset.fx, find = id => state.transactions.find(tx => tx.id === id);
    if (action === 'more') { exchangeShown += 10; renderExchange(); return; }
    if (action === 'refuse') { savePreferences({ notExchanges:[...new Set([...(state.prefs.notExchanges || []), button.dataset.fxId])] }); renderExchange(); return; }
    const card = button.closest('.fx-pair'), pen = find(card ? card.dataset.fxPen : button.dataset.fxId);
    if (!pen) return;
    if (action === 'no') {
      const rejected = rejectedPairs().add(card.dataset.fxPen + '|' + card.dataset.fxUsd);
      try { localStorage.setItem(rejectedKey(), JSON.stringify([...rejected])); } catch {}
      renderExchange();
      return;
    }
    exchangeBusy = true; button.disabled = true;
    try {
      if (action === 'mark') {
        const mark = pen.currency === 'PEN' ? DOLLAR_MARKS.buy : DOLLAR_MARKS.sell, saved = await db.from('transactions').update({ category:mark }).eq('id', pen.id).select('id').single();
        if (saved.error) throw saved.error;
        pen.category = mark;
        showToast('Marked as a ' + mark.toLowerCase() + '.');
      }
      else if (action === 'undo') { const other = find(LINK.exec(pen.note)[2]); await writeNotes(pen, null, other, null); showToast('The two records are separate again.'); }
      else { const usd = find(card.dataset.fxUsd); await writeNotes(pen, 'fx-' + action + ':' + usd.id, usd, 'fx-' + action + ':' + pen.id); showToast('Linked at ' + (pen.amount / usd.amount).toFixed(3) + ' soles per dollar.'); }
    } catch (error) { showToast('Could not save it: ' + (error.message || error)); }
    exchangeBusy = false;
    renderAll();
  });
  document.getElementById('spend-range').addEventListener('change', event => { savePreferences({ spendRange:event.target.value }); renderLegend(); });


  /* ---------- Insights: simple rules, no AI ---------- */
  // Read-only. In one currency, with the others converted when Settings asks for one total. The running month is compared with the same days of last month,
  // so a half-finished month is never measured against a full one.
  function insightData(currency) {
    const convert = intoCurrency(currency);
    const today = localIso();
    const month = today.slice(0, 7);
    const day = Number(today.slice(8, 10));
    const previous = monthShift(month, -1);
    const [py, pm] = previous.split('-').map(Number);
    const wholeMonth = day === daysInMonth(Number(month.slice(0, 4)), Number(month.slice(5, 7)));
    const cut = previous + '-' + String(wholeMonth ? daysInMonth(py, pm) : Math.min(day, daysInMonth(py, pm))).padStart(2, '0');
    const now = new Map(), before = new Map(), full = new Map();
    let spendNow = 0, spendBefore = 0, incomeNow = 0;
    const add = (map, key, value) => map.set(key, (map.get(key) || 0) + value);
    for (const tx of state.transactions) {
      if (tx.status === 'draft') continue;
      const date = txDay(tx);
      const amount = convert(personalSpend(tx), tx.currency);
      if (amount === null) continue;
      const name = tx.category || 'Uncategorized';
      if (date.slice(0, 7) === month && date <= today) {
        if (tx.kind === 'income') incomeNow += convert(Number(tx.amount) || 0, tx.currency);
        add(now, name, amount); spendNow += amount;
      }
      if (date.slice(0, 7) === month) add(full, name, amount);
      if (date.slice(0, 7) === previous && date <= cut) { add(before, name, amount); spendBefore += amount; }
    }
    return { month, previous, day, wholeMonth, now, before, full, spendNow, spendBefore, incomeNow };
  }
  function buildInsights(currency) {
    const d = insightData(currency);
    const out = [];
    const amount = value => money(value, currency);
    const last = monthTitle(d.previous).split(' ')[0];
    const span = d.wholeMonth ? 'all of ' + last : 'the same days of ' + last;
    const daysLeft = daysInMonth(Number(d.month.slice(0, 4)), Number(d.month.slice(5, 7))) - d.day;
    for (const budget of budgetPlans('expense', currency)) {
      const limit = budgetForMonth(budget, Number(d.month.slice(5, 7))) || 0;
      if (limit <= 0) continue;
      const spent = d.full.get(budget.category) || 0;
      const used = spent / limit;
      const expected = d.day / (d.day + daysLeft);
      if (spent > limit + 0.004) out.push({ tone:'alert', rank:100 + used, title:budget.category + ' is over budget', text:amount(spent) + ' of ' + amount(limit) + ', ' + amount(spent - limit) + ' over.', cat:budget.category });
      else if (!isEverydayBudget(budget)) continue; // a planned one-off payment is expected to use its budget
      else if (used >= 0.8) out.push({ tone:'warn', rank:80 + used, title:budget.category + ' budget is almost used', text:Math.floor(used * 100) + '% used, ' + amount(limit - spent) + ' left for ' + daysLeft + (daysLeft === 1 ? ' more day.' : ' more days.'), cat:budget.category });
      else if (d.day >= 7 && used >= 0.5 && used > expected * 1.25) out.push({ tone:'warn', rank:70 + used, title:budget.category + ' is running fast', text:Math.floor(used * 100) + '% used with ' + Math.round(expected * 100) + '% of the month gone.', cat:budget.category });
    }
    if (d.spendBefore > 0 && d.spendNow >= 0) {
      const diff = d.spendNow - d.spendBefore;
      const percent = Math.round(Math.abs(diff) / d.spendBefore * 100);
      if (percent >= 10) out.push({ tone:diff > 0 ? 'bad' : 'good', rank:60, title:'You spent ' + percent + '% ' + (diff > 0 ? 'more' : 'less') + ' than ' + span, text:amount(d.spendNow) + ' so far, against ' + amount(d.spendBefore) + '.' });
      else out.push({ tone:'info', rank:20, title:'Spending is about the same as ' + span, text:amount(d.spendNow) + ' against ' + amount(d.spendBefore) + '.' });
    }
    // Jumps: at least 30% up and a tenth of last month's spending, so small changes stay quiet.
    const floor = Math.max(d.spendBefore * 0.1, 0.01);
    const jumps = [...d.now].map(([name, value]) => ({ name, value, before:d.before.get(name) || 0 }))
      .filter(row => d.spendBefore > 0 && row.value - row.before >= floor && (row.before <= 0 || row.value >= row.before * 1.3))
      .sort((a, b) => (b.value - b.before) - (a.value - a.before)).slice(0, 2);
    for (const row of jumps) out.push({ tone:'bad', rank:50, title:row.name + (row.before > 0 ? ' went up ' + Math.round((row.value / row.before - 1) * 100) + '%' : ' is new this month'), text:amount(row.value) + (row.before > 0 ? ', against ' + amount(row.before) + ' in ' + span + '.' : ', nothing in ' + span + '.'), cat:row.name });
    const drop = [...d.before].map(([name, value]) => ({ name, before:value, value:d.now.get(name) || 0 }))
      .filter(row => row.before - row.value >= floor && row.value <= row.before * 0.7)
      .sort((a, b) => (b.before - b.value) - (a.before - a.value))[0];
    if (drop) out.push({ tone:'good', rank:30, title:drop.name + ' is down', text:amount(drop.value) + ', against ' + amount(drop.before) + ' in ' + span + '.', cat:drop.name });
    if (d.incomeNow > 0 && d.spendNow > d.incomeNow) out.push({ tone:'alert', rank:90, title:'Spending is above income this month', text:amount(d.spendNow) + ' spent, ' + amount(d.incomeNow) + ' received.', measure:'both' });
    return out.sort((a, b) => b.rank - a.rank).slice(0, 5);
  }
  function renderInsights() {
    const list = document.getElementById('insight-list');
    if (!list) return;
    const select = document.getElementById('insight-currency');
    const currencies = [...new Set(state.transactions.map(tx => tx.currency).concat(state.budgets.map(item => item.currency), state.accounts.map(item => item.currency)))].filter(Boolean).sort();
    if (!currencies.length) currencies.push('USD');
    const current = startingCurrency(state.prefs.insightCurrency, currencies);
    select.innerHTML = currencies.map(currency => '<option value="' + esc(currency) + '">' + esc(currency) + '</option>').join('');
    select.value = current;
    const items = buildInsights(current);
    const icons = { alert:'triangle-alert', warn:'trending-up', bad:'trending-up', good:'trending-down', info:'info' };
    const labels = { alert:'Alert', warn:'Watch', bad:'Worse', good:'Good', info:'Note' };
    document.getElementById('insights-caption').textContent = 'This month in ' + current + ', compared with last month.';
    const markup = rows => rows.length ? rows.map(item => '<li><button type="button" class="insight ' + item.tone + '" data-insight data-cat="' + esc(item.cat || '') + '" data-measure="' + (item.measure || '') + '"><span class="insight-icon" role="img" aria-label="' + labels[item.tone] + '">' + icon(icons[item.tone]) + '</span><span class="insight-copy"><b>' + esc(item.title) + '</b><small>' + esc(item.text) + '</small></span><span aria-hidden="true" class="insight-go">→</span></button></li>').join('') : '<li class="empty-state">Nothing to flag in ' + esc(current) + ' yet. Insights appear once there is spending to compare or a budget to watch.</li>';
    list.innerHTML = markup(items);
    document.getElementById('home-insights-caption').textContent = document.getElementById('insights-caption').textContent;
    document.getElementById('home-insight-list').innerHTML = markup(items.slice(0, 3)); // one row; the Dashboard has them all
  }
  document.getElementById('insight-currency').addEventListener('change', event => { savePreferences({ insightCurrency:event.target.value }); renderInsights(); });
  for (const id of ['insight-list', 'home-insight-list']) document.getElementById(id).addEventListener('click', event => {
    const button = event.target.closest('[data-insight]');
    if (button) window.buddiTools.openInsight({ cat:button.dataset.cat, measure:button.dataset.measure, currency:document.getElementById('insight-currency').value });
  });

  /* ---------- Subscriptions: payments that repeat every month ---------- */
  // Found in the ledger, never written to it. A payment counts when it comes about once a month for a similar amount.
  const knownSubscriptions = /\b(spotify|netflix|entel|claro|movistar|bitel|google fi|mint mobile|t-?mobile|verizon|claude|chatgpt|openai|gemini|linkedin|icloud|apple music|apple tv|google one|google storage|youtube premium|disney|hbo|prime video|amazon prime|crunchyroll|notion|canva|adobe|dropbox|duolingo|audible|patreon|gym|gimnasio|smart ?fit|internet|wifi)\b/;
  const monthWords = /\b(january|february|march|april|may|june|july|august|september|october|november|december|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b/g;
  const subscriptionName = title => searchable(String(title || '')).replace(monthWords, ' ').replace(/[\d/#.,;:()-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const subDays = (from, to) => Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000);
  const middle = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  function findSubscriptions(transactions, today = localIso()) {
    const groups = new Map();
    for (const tx of transactions) {
      if (tx.status === 'draft' || !['personal_expense', 'shared'].includes(tx.kind) || txDay(tx) > today) continue;
      const amount = personalSpend(tx), name = subscriptionName(tx.title);
      if (!(amount > 0) || name.length < 2) continue;
      const key = name + '|' + tx.currency;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ tx, amount, day:txDay(tx) });
    }
    const found = [];
    for (const [key, all] of groups) {
      const known = knownSubscriptions.test(key);
      all.sort((a, b) => a.day.localeCompare(b.day));
      // The current run: from the last payment back, until more than two months pass without one.
      let start = all.length - 1;
      while (start > 0 && subDays(all[start - 1].day, all[start].day) <= 75) start--;
      const run = all.slice(start), months = new Set(run.map(row => monthKey(row.day))).size;
      if (months < (known ? 2 : 3) || run.length > months * (known ? 1.5 : 1.25)) continue;
      const steps = run.slice(1).map((row, index) => ({ gap:subDays(run[index].day, row.day), ratio:row.amount / run[index].amount }));
      const similar = steps.filter(step => step.ratio > 0.8 && step.ratio < 1.25).length / steps.length;
      const monthly = steps.filter(step => step.gap >= 24 && step.gap <= 38).length / steps.length;
      const last = run[run.length - 1], quiet = subDays(last.day, today);
      // A favourite restaurant can look monthly; food only counts when the name is a known service.
      if (!known && (similar < 0.7 || monthly < 0.6 || ['Groceries', 'Eating Out'].includes(last.tx.category))) continue;
      found.push({ key, title:last.tx.title, tx:last.tx, currency:last.tx.currency, amount:last.amount, since:run[0].day, last:last.day, months, known,
        source:last.tx.account ? last.tx.account : last.tx.kind === 'shared' && last.tx.payerName ? 'paid by ' + last.tx.payerName : '', usual:middle(run.map(row => row.amount)),
        status:quiet <= 45 ? 'active' : quiet <= 100 ? 'check' : 'ended' });
    }
    const order = { active:0, check:1, ended:2 };
    return found.sort((a, b) => order[a.status] - order[b.status] || (a.status === 'ended' ? b.last.localeCompare(a.last) : a.title.localeCompare(b.title)));
  }
  let endedOpen = false;
  function renderSubscriptions() {
    const panel = document.getElementById('subscriptions-panel');
    if (!panel) return;
    const hidden = new Set(state.prefs.notSubscriptions || []);
    const all = findSubscriptions(state.transactions), rows = all.filter(item => !hidden.has(item.key));
    // Old ones stay for a year and a half; before that they are history, not news.
    const recent = rows.filter(item => subDays(item.last, localIso()) <= 550), out = all.length - rows.length;
    panel.classList.toggle('hidden', !recent.length && !out);
    if (!recent.length && !out) return;
    const shortDay = day => new Date(day + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', ...(day.slice(0, 4) === localIso().slice(0, 4) ? {} : { year:'numeric' }) });
    const since = day => new Date(day + 'T12:00:00').toLocaleDateString('en-US', { month:'short', year:'numeric' });
    const line = item => '<li class="sub-row is-' + item.status + '">' + iconTile(item.tx, 'transaction-icon') +
      '<div class="sub-copy"><button type="button" class="row-title" data-sub-open="' + esc(item.key) + '">' + esc(item.title) + '</button><small>' + (item.status === 'ended' ? since(item.since) + ' to ' + since(item.last) : 'Since ' + since(item.since)) + (item.source ? ' · ' + esc(item.source) : '') + '</small>' +
      '<small class="sub-status">' + (item.status === 'active' ? 'Active · last paid ' + shortDay(item.last) : item.status === 'check' ? 'No payment since ' + shortDay(item.last) + '. Still active?' : 'Last paid ' + shortDay(item.last)) + '</small></div>' +
      '<div class="sub-amount"><strong>' + money(item.amount, item.currency) + '</strong><button type="button" class="text-link" data-sub-hide="' + esc(item.key) + '" aria-label="Hide ' + esc(item.title) + ' from this list">Hide</button></div></li>';
    const live = recent.filter(item => item.status !== 'ended'), ended = recent.filter(item => item.status === 'ended');
    const active = live.filter(item => item.status === 'active'), totals = new Map(), convert = viewRate() ? intoCurrency(state.mainCurrency) : null;
    for (const item of active) { const currency = convert ? state.mainCurrency : item.currency; totals.set(currency, (totals.get(currency) || 0) + (convert ? convert(item.amount, item.currency) : item.amount)); }
    const caption = active.length ? active.length + ' active · about ' + [...totals].sort((a, b) => mainFirst(a[0], b[0])).map(([currency, amount]) => money(amount, currency)).join(' + ') + ' a month' : 'None paid in the last 45 days.';
    document.getElementById('subscriptions-caption').textContent = caption; document.getElementById('subscriptions-modal-caption').textContent = caption;
    // Home shows the three that cost the most. Everything else opens in the window.
    const worth = item => convert ? convert(item.amount, item.currency) || 0 : item.amount, top = [...active].sort((a, b) => worth(b) - worth(a)).slice(0, 5);
    document.getElementById('subscriptions-top').innerHTML = top.length ? top.map(item => '<li>' + iconTile(item.tx, 'transaction-icon') + '<span>' + esc(item.title) + '</span><b>' + money(item.amount, item.currency) + '</b></li>').join('') : '<li class="sub-none">Nothing paid lately.</li>';
    document.getElementById('subscriptions-top').insertAdjacentHTML('beforeend', active.length > top.length ? '<li class="sub-rest">+ ' + (active.length - top.length) + ' more · tap → to see them</li>' : '');
    document.getElementById('subscriptions-more').classList.toggle('hidden', !live.length && !ended.length);
    document.getElementById('subscriptions-list').innerHTML = (live.length ? '<ul class="sub-list">' + live.map(line).join('') + '</ul>' : '') +
      (ended.length && endedOpen ? '<h3 class="sub-ended">No longer paid</h3><ul class="sub-list">' + ended.map(line).join('') + '</ul>' : '') +
      '<div class="sub-foot">' + (ended.length ? '<button type="button" class="text-link" data-sub-ended aria-expanded="' + endedOpen + '">' + (endedOpen ? 'Hide the ones you no longer pay' : 'See ' + ended.length + ' you no longer pay') + '</button>' : '') +
      (out ? '<button type="button" class="text-link" data-sub-restore>Show ' + out + ' you hid</button>' : '') + '</div>';
  }
  const subsModal = document.getElementById('subscriptions-modal');
  document.getElementById('subscriptions-more').addEventListener('click', () => subsModal.classList.remove('hidden'));
  document.getElementById('subscriptions-close').addEventListener('click', () => subsModal.classList.add('hidden'));
  subsModal.addEventListener('click', event => { if (event.target === subsModal) subsModal.classList.add('hidden'); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !subsModal.classList.contains('hidden')) subsModal.classList.add('hidden'); });
  document.getElementById('subscriptions-list').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { subOpen, subHide, subEnded, subRestore } = button.dataset;
    if (subHide !== undefined) savePreferences({ notSubscriptions:[...new Set([...(state.prefs.notSubscriptions || []), subHide])] });
    else if (subRestore !== undefined) savePreferences({ notSubscriptions:[] });
    else if (subEnded !== undefined) endedOpen = !endedOpen;
    else if (subOpen !== undefined) {
      subsModal.classList.add('hidden');
      document.getElementById('clear-transaction-filters').click();
      document.getElementById('transaction-search').value = button.textContent;
      document.getElementById('filter-currency').value = subOpen.split('|').pop();
      setView('transactions');
      refilterTransactions();
      return;
    } else return;
    renderSubscriptions();
  });

  /* ---------- Expected payments: what repeats, shown ahead of time, never saved until the person accepts ---------- */
  // Rent every 1st, a streaming plan every 14th: the next ones appear as faded "expected" rows in later months. They are not in any balance or total.
  const projectionsOn = () => state.prefs.projectRecurring !== false;
  const lastDayOf = (month, day) => { const [year, number] = month.split('-').map(Number); return month + '-' + String(Math.min(day, new Date(year, number, 0).getDate())).padStart(2, '0'); };
  function projectionsFor(period) {
    if (!projectionsOn() || !period) return [];
    const today = localIso(), limit = monthShift(today.slice(0, 7), 12), skipped = new Set(state.prefs.skippedProjections || []), hiddenSubs = new Set(state.prefs.notSubscriptions || []);
    const months = period.length === 4 ? Array.from({ length:12 }, (_, index) => period + '-' + String(index + 1).padStart(2, '0')) : [period];
    const found = findSubscriptions(state.transactions).filter(item => item.status === 'active' && item.tx.kind === 'personal_expense' && item.tx.accountId && !hiddenSubs.has(item.key));
    const rows = [];
    for (const item of found) {
      const day = Number(item.last.slice(8, 10));
      for (const month of months) {
        if (month > limit) continue;
        const date = lastDayOf(month, day), id = 'proj|' + item.key + '|' + date;
        if (date <= today || date <= item.last || skipped.has(id)) continue;
        // Paid early, or already entered for that month: nothing to expect.
        if (state.transactions.some(tx => tx.status !== 'draft' && tx.currency === item.currency && txDay(tx).slice(0, 7) === month && subscriptionName(tx.title) + '|' + tx.currency === item.key)) continue;
        rows.push({ id, kind:'projected', title:item.title, amount:item.amount, currency:item.currency, accountId:item.tx.accountId, account:item.tx.account, category:item.tx.category, date, status:'projected' });
      }
    }
    return rows.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
  }
  function projectedRowMarkup(item) {
    return '<div class="transaction-row is-projected" data-projected="' + esc(item.id) + '"><span class="transaction-icon" aria-hidden="true">' + icon(transactionIcon({ kind:'personal_expense', title:item.title, category:item.category })) + '</span><div class="transaction-info"><strong>' + esc(item.title) + '<span class="shared-tag proj-tag">EXPECTED</span></strong><small>' + esc(item.category || 'Expense') + (item.account ? ' · ' + esc(item.account) : '') + '</small></div><div class="transaction-meta"><strong>−' + money(item.amount, item.currency) + '</strong><span class="proj-actions"><button type="button" class="proj-accept" data-proj-accept="' + esc(item.id) + '">Add</button><button type="button" class="proj-skip" data-proj-skip="' + esc(item.id) + '" aria-label="Skip ' + esc(item.title) + ' this time">Skip</button></span></div></div>';
  }
  let projectionBusy = false;
  document.addEventListener('click', async event => {
    const accept = event.target.closest('[data-proj-accept]'), skip = event.target.closest('[data-proj-skip]');
    if (!accept && !skip) return;
    const id = (accept || skip).dataset.projAccept || (accept || skip).dataset.projSkip;
    if (skip) { savePreferences({ skippedProjections:[...new Set([...(state.prefs.skippedProjections || []), id])].slice(-400) }); renderDailyBoard(); return; }
    const item = projectionsFor(id.split('|').pop().slice(0, 7)).find(row => row.id === id);
    if (!item || projectionBusy) return;
    projectionBusy = true; accept.disabled = true;
    try {
      const saved = await db.from('transactions').insert({ type:'personal_expense', status:'posted', description:item.title, occurred_at:item.date + 'T12:00:00', amount:item.amount, currency:item.currency, account_id:item.accountId, category:item.category || 'Other expense', capture_source:'manual', confirmed_at:new Date().toISOString() }).select('id').single();
      if (saved.error) throw saved.error;
      await loadWorkspaceData(); renderAll();
      showToast(item.title + ' added to ' + item.account + '.');
    } catch (error) { showToast(error.message || 'Could not add this one. Try again.'); accept.disabled = false; }
    finally { projectionBusy = false; }
  });

  /* ---------- Buddy Chat: answers about your own ledger ---------- */
  // Read-only and fully local: questions are matched with rules and answered from the same
  // calculations the screens use. Nothing is sent anywhere and nothing is saved.
  const plain = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¿?¡!.,;:"“”]/g, ' ').replace(/\s+/g, ' ').trim();
  const reEscape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hasWord = (text, word) => new RegExp('(^| )' + reEscape(word) + '( |$)').test(text);
  const monthNames = { january:1, february:2, march:3, april:4, june:6, july:7, august:8, september:9, october:10, november:11, december:12, enero:1, febrero:2, marzo:3, abril:4, mayo:5, junio:6, julio:7, agosto:8, septiembre:9, setiembre:9, octubre:10, noviembre:11, diciembre:12 };
  const categoryWords = {
    'Groceries':['groceries','grocery','supermercado','mercado','viveres'],
    'Eating Out':['eating out','restaurants','restaurant','restaurantes','restaurante','comida','food'],
    'Food':['food','comida'],
    'Transport':['transport','transportation','transporte','taxi','taxis'],
    'House':['house','rent','casa','alquiler','renta'],
    'Fun':['fun','diversion','entretenimiento'],
    'Life style':['life style','lifestyle'],
    'Utilities':['utilities','servicios'],
    'Electronics':['electronics','electronica','electronicos','tech']
  };
  // One word can cover several names. A ride is rarely saved as "taxi", so these also look at descriptions.
  const spokenThings = {
    taxi:{ words:['taxi', 'taxis', 'cab', 'cabs', 'ride', 'rides', 'rideshare'], titles:['taxi', 'uber', 'lyft', 'cabify', 'didi', 'indrive', 'in drive', 'yango', 'waymo'], not:['eats'] },
    coffee:{ words:['coffee', 'coffees', 'cafe', 'cafes', 'cafecito'], titles:['coffee', 'cafe', 'starbucks', 'blue bottle', 'peets', 'philz'], not:[] },
    delivery:{ words:['delivery', 'deliveries'], titles:['delivery', 'uber eats', 'doordash', 'rappi', 'grubhub', 'pedidosya'], not:[] },
  };
  const countWords = { one:1, two:2, three:3, four:4, five:5, six:6, twelve:12, un:1, una:1, dos:2, tres:3, cuatro:4, cinco:5, seis:6, doce:12 };
  const fillerWords = new Set(('a about across ago all am an and any are around as at average back be been before being bill bills bought buy by can check compare compared comparison comparing could day days did do does done during each ever every expense expenses fees find for from get give go goes going gone got had has have having help her his history how i in into is it its last latest list make many me money month monthly months more most movement movements much my name need of on one only or other our out over paid past pay paying payment payments people per person place places please purchase purchases recent record records share shared sharing shop show so some spend spending spent store stores tell than that the their them then there these they this those time times to together total totals transaction transactions trip up us used usually versus visit visited vs was we week weekly weeks went were what whats when where which while who whom whose will with would year yearly years you your ' +
    'biggest largest top least less highest lowest cost costs costed average trend evolution breakdown category categories today yesterday now currently just also same between until since ' +
    'al algo alguna alguien ano anos antes aqui ayer cada casi categoria categorias como compara comparacion comparado comparame comparar comparativa comparativo compra compras compre comparti compartido compartidos comparto con costo cual cuales cuando cuanta cuantas cuanto cuantos cuenta da dame de del desde dia dias dime dinero donde durante e el ella ellos en entre era es esa ese eso esta estas este esto estos fue fueron fui ganar gastado gastamos gastando gastar gaste gasto gastos ha haber habia hace hacer haz hazme hasta he hecho historial hoy ir la las le les lista lo los lugar lugares mas mayor mayores me menos mensual mensuales mes meses mi mis monto movimiento movimientos mucho muestra muestrame muy necesito no nos o otra para paga pagado pagamos pagar pago pagos pague parte pasada pasadas pasado pasados persona personas plata platas por porque promedio puedes que queda quien quienes quiero recibo registro registros resumen saber salida salidas se semana semanas ser si sobre solo son su sus tengo tenido tiempo tienda tiendas tiene todo todos total ultima ultimas ultimo ultimos un una unas uno unos ustedes va vamos ve veces ver vez y ya yo ' +
    'soles sol pen usd dollars dollar dolares dolar s').split(' '));
  // Every month or year named in the question, oldest first: "june vs july", "2025 y 2026".
  function namedPeriods(q) {
    const now = localIso().slice(0, 7), names = Object.keys(monthNames).concat('may').filter(name => name === 'may' ? /\b(in|of|vs|versus|and|to|between|with|against) may\b|\bmay (vs|versus|and|to|with|20\d\d)\b/.test(q) : hasWord(q, name));
    const years = [...new Set(q.match(/\b20\d{2}\b/g) || [])];
    if (names.length > 1) return [...new Set(names.map(name => {
      const number = String(name === 'may' ? 5 : monthNames[name]).padStart(2, '0'), own = q.match(new RegExp('\\b' + name + ' (?:of |de |del )?(20\\d\\d)\\b'));
      const year = own ? own[1] : years.length === 1 ? years[0] : Number(number) > Number(now.slice(5)) ? Number(now.slice(0, 4)) - 1 : now.slice(0, 4);
      return year + '-' + number;
    }))].sort();
    return years.length > 1 && !names.length ? years.sort() : [];
  }
  function askedPeriod(q, es) {
    q = q.replace(/\b(last|past|previous|ultimos|ultimas) (one|two|three|four|five|six|twelve|dos|tres|cuatro|cinco|seis|doce)\b/g, (all, word, count) => word + ' ' + countWords[count]);
    const today = localIso(), month = today.slice(0, 7), year = Number(today.slice(0, 4));
    const range = (from, to, en, sp) => ({ from, to, label:es ? sp : en, explicit:true });
    const wholeMonth = key => range(key + '-01', key + '-31', 'in ' + monthTitle(key), 'en ' + new Date(key + '-01T12:00:00').toLocaleDateString('es-PE', { month:'long', year:'numeric' }));
    const shiftDay = days => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() + days); return localIso(d); };
    if (/\b(today|hoy)\b/.test(q)) return range(today, today, 'today', 'hoy');
    if (/\b(yesterday|ayer)\b/.test(q)) return range(shiftDay(-1), shiftDay(-1), 'yesterday', 'ayer');
    const weekday = (new Date(today + 'T12:00:00').getDay() + 6) % 7;
    if (/\b(this week|esta semana)\b/.test(q)) return range(shiftDay(-weekday), today, 'this week', 'esta semana');
    if (/\b(last week|semana pasada|ultima semana)\b/.test(q)) return range(shiftDay(-weekday - 7), shiftDay(-weekday - 1), 'last week', 'la semana pasada');
    const lastN = q.match(/\b(?:last|past|previous|ultimos|ultimas) (\d{1,3}) (months|meses|weeks|semanas|days|dias)\b/);
    if (lastN && Number(lastN[1]) > 0) {
      const count = Number(lastN[1]), unit = /^m/.test(lastN[2]) ? 'm' : /^(w|s)/.test(lastN[2]) ? 'w' : 'd';
      const label = ['in the last ' + count + { m:' months', w:' weeks', d:' days' }[unit], (unit === 'w' ? 'en las últimas ' : 'en los últimos ') + count + { m:' meses', w:' semanas', d:' días' }[unit]];
      return Object.assign(range(unit === 'm' ? monthShift(month, 1 - count) + '-01' : shiftDay(1 - count * (unit === 'w' ? 7 : 1)), today, ...label), { months:unit === 'm' ? count : 0 });
    }
    if (/\b(last month|past month|previous month|mes pasado|mes anterior|ultimo mes)\b/.test(q)) return wholeMonth(monthShift(month, -1));
    if (/\b(this month|este mes)\b/.test(q)) return wholeMonth(month);
    if (/\b(this year|este ano)\b/.test(q)) return range(year + '-01-01', today, 'this year', 'este año');
    if (/\b(last year|ano pasado|ultimo ano)\b/.test(q)) return range((year - 1) + '-01-01', (year - 1) + '-12-31', 'in ' + (year - 1), 'en ' + (year - 1));
    if (/\b(all time|ever|en total|historico|desde siempre)\b/.test(q)) return range('0000-01-01', today, 'across your whole history', 'en todo tu historial');
    const yearMatch = q.match(/\b(20\d{2})\b/);
    let number = Object.keys(monthNames).find(name => hasWord(q, name));
    number = number ? monthNames[number] : /\b(in|of) may\b/.test(q) ? 5 : 0;
    if (number) {
      const useYear = yearMatch ? Number(yearMatch[1]) : number > Number(month.slice(5)) ? year - 1 : year;
      return wholeMonth(useYear + '-' + String(number).padStart(2, '0'));
    }
    if (yearMatch) return range(yearMatch[1] + '-01-01', yearMatch[1] + '-12-31', 'in ' + yearMatch[1], 'en ' + yearMatch[1]);
    return Object.assign(wholeMonth(month), { explicit:false, label:es ? 'este mes' : 'this month' });
  }
  function askedPeople(q) {
    const members = state.members.concat(state.directGroup?.members || []);
    const names = [...new Map(members.map(member => [plain(member.display_name), member.display_name.trim()])).entries()].filter(([key]) => key);
    const said = key => {
      if (!hasWord(q, key)) return false;
      // Some short names are also common words: only read them as a person right after a word that introduces one.
      if (['are', 'me', 'my', 'you'].includes(key) || fillerWords.has(key)) return new RegExp('\\b(does|did|debe|debo a|con|with|to|a|from|de) ' + key + '\\b').test(q);
      return true;
    };
    const full = names.filter(([key]) => said(key));
    // "Ana" finds "Ana Lucía" when nobody is called just "Ana".
    const first = names.filter(([key]) => key.includes(' ') && !full.some(([other]) => other === key || other === key.split(' ')[0]) && said(key.split(' ')[0]));
    return full.concat(first).map(([, name]) => name);
  }
  // One letter wrong or two swapped still counts as the same word ("cotsco").
  function nearWord(a, b) {
    if (a === b) return true;
    if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    const x = a.slice(i), y = b.slice(i);
    return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
  }
  function askedIntent(q) {
    if (/^(hi|hello|hey|hola|buenas|help|ayuda)\b/.test(q) || /what can you|que puedes|que sabes/.test(q)) return 'help';
    if (/can i spend|safe to spend|puedo gastar/.test(q)) return 'today';
    if (/\b(why|por que|should i|deberia|how can i|how do i|como puedo|como hago)\b/.test(q)) return 'unknown';
    if (/\b(paid me|pays me|pay me|paying me|me pago|me pagaron|me ha pagado|me devolvio|le pague a|le devolvi)\b|\b(i|did i) (paid|pay) .*\bback\b/.test(q) && !/tiene|has to|have to|need/.test(q)) return 'settlements';
    const most = /\b(most|more|top|mas|mayor)\b/.test(q);
    if (/\bwho\b.*\b(paid|pays|pay|covered)\b|\bquien(es)?\b.*\b(pago|pagaron|paga|pagan|puso|invito|pagado)\b|\b(paid by|pagad[oa] por)\b/.test(q) && !/tiene|has to|have to/.test(q)) return most ? 'top payer' : 'who paid';
    if (!/\b(owe|owes|owed|debe|deben|debo|deuda|deudas)\b/.test(q) && most && /\b(who|whom|person|people|friend|friends|quien|quienes|persona|personas|amigo|amiga|amigos)\b/.test(q)) return 'top person';
    if (/\b(owe|owes|owed|debe|deben|debo|deuda|deudas|prestado)\b|tiene que pagar|tienen que pagar/.test(q)) return 'debts';
    if (/\b(budget|budgets|presupuesto|presupuestos)\b/.test(q)) return 'budgets';
    if (/\b(saved|save|savings|ahorre|ahorro|ahorrado|ahorros)\b/.test(q)) return 'saved';
    if (/\b(how many times|how often|cuantas veces|cada cuanto)\b/.test(q)) return 'count';
    if (/\b(when|cuando)\b/.test(q)) return 'when';
    if (/\b(compare|compared|comparing|comparison|versus|vs|trend|evolution|compara\w*|evolucion|average|promedio|insights)\b|mas que el mes|more than last|month by month|(per|each|every|by) month|mes a mes|(por|cada|al) mes\b|mensual|monthly/.test(q)) return 'compare';
    if (/\b(balance|balances|saldo|saldos)\b|do i have|cuanto tengo|cuanta plata/.test(q)) return 'balances';
    if (/\b(which|what|cual|que|donde|where)\b.*\b(store|stores|shop|place|places|merchant|tienda|tiendas|lugar|lugares|sitio)\b/.test(q)) return 'top place';
    if (/\b(recent|latest|recientes)\b|\blast (transactions?|movements?|expenses?|purchases?|\d+ (transactions|movements|expenses|purchases))\b|\bultim[oa]s? (\d+ )?(movimientos?|gastos?|compras?)\b/.test(q)) return 'recent';
    if (/\b(income|earn|earned|salary|received|ingreso|ingresos|gane|sueldo|recibi)\b/.test(q)) return 'income';
    if (/\b(biggest|largest|highest|top expenses|mas grande|mas grandes|mas caro|mas cara|most expensive|mayores|mayor gasto)\b/.test(q)) return 'biggest';
    if (/\b(spend|spent|spending|expense|expenses|paid|pay|cost|gaste|gasto|gastos|gastado|gastamos|pague|costo)\b|where did|money go|en que|donde se/.test(q)) return 'spend';
    return '';
  }
  let chatBefore = null;
  // plan: the filters Google AI read from a question the rules could not follow. The sums are always done here.
  function buddyAnswer(question, plan = null) {
    let q = plain(question);
    const spanish = /[¿¡ñ]/i.test(question) || /\b(cuanto|cuanta|cuantos|cuantas|que|gaste|gasto|gastos|gastado|debe|deben|debo|mes|meses|hoy|ayer|presupuesto|saldo|tengo|puedo|quien|ingresos|hola|donde|cual|cuando|ultimos|ultimo|ultima|movimientos|soles|dolares|gane|comparativo|compara|hazme|dime|con|y|el|la|los|las|en|del|mi|mis|por)\b/.test(q);
    const follows = Boolean(chatBefore) && /^(and|y|what about|how about|que tal|then|ahora|now)\b/.test(q);
    const es = spanish || (follows && chatBefore.es && !/^(and|what|how|then|now)\b/.test(q));
    const say = (en, sp) => es ? sp : en;
    let intent = askedIntent(q);
    if (plan) intent = plan.intent.replace('_', ' ');
    // "And last month?" keeps the subject of the question before it.
    const before = !plan && follows && (!intent || intent === chatBefore.intent) ? chatBefore : null;
    if (before) intent = before.intent;
    const asked = /\b(soles|sol|pen)\b|s\//.test(q) ? 'PEN' : /\b(usd|dollars|dollar|dolares|dolar)\b|\$/.test(question + ' ' + q) ? 'USD' : null;
    const wanted = plan ? plan.currency || null : asked || before?.wanted || null;
    const posted = state.transactions.filter(tx => tx.status !== 'draft' && (!wanted || tx.currency === wanted));
    let period = askedPeriod(q, es), several = namedPeriods(q);
    if (before && !period.explicit) { period = askedPeriod(before.q, es); if (!several.length) several = namedPeriods(before.q); }
    let people = askedPeople(q);
    const text = q;
    if (before && !people.length) people = before.people;
    if (plan) {
      const today = localIso(), day = iso => new Date(iso + 'T12:00:00').toLocaleDateString(es ? 'es-PE' : 'en-US', { day:'numeric', month:'short', year:'numeric' });
      if (plan.from || plan.to) {
        const from = plan.from || '0000-01-01', to = plan.to || today;
        period = { from, to, explicit:true, label:plan.from ? say('from ', 'del ') + day(from) + say(' to ', ' al ') + day(to) : say('until ', 'hasta el ') + day(to) };
      } else period = askedPeriod('', es);
      several = plan.groupBy === 'year' && plan.from ? Array.from({ length:Math.min(20, Math.max(1, Number((plan.to || today).slice(0, 4)) - Number(plan.from.slice(0, 4)) + 1)) }, (_, i) => String(Number(plan.from.slice(0, 4)) + i)) : [];
      people = askedPeople(plan.people.map(name => 'with ' + plain(name)).join(' '));
      if (plan.groupBy !== 'none' && intent === 'spend') intent = 'compare';
    }

    // What the question is about: a category, a kind of place, or words to look for in the descriptions.
    const known = [...new Set(state.transactions.map(tx => tx.category).filter(Boolean))];
    let cats = known.filter(name => hasWord(q, plain(name))), thing = null;
    if (!cats.length) thing = Object.values(spokenThings).find(item => item.words.some(word => hasWord(q, word)) && state.transactions.some(tx => thingIn(item, tx))) || null;
    if (!cats.length && !thing) cats = known.filter(name => (categoryWords[name] || []).some(word => hasWord(q, word)));
    const accountsAsked = state.accounts.filter(account => plain(account.name).length > 2 && hasWord(q.replace(/\b(bofa|boa)\b/g, 'bank of america'), plain(account.name)));
    const groupsAsked = state.groups.filter(group => plain(group.name) && hasWord(q, plain(group.name)));
    const used = new Set(people.concat(cats, accountsAsked.map(item => item.name), groupsAsked.map(item => item.name)).flatMap(name => plain(name).split(' ')).concat(cats.flatMap(name => categoryWords[name] || []), thing ? thing.words : [], Object.keys(monthNames), Object.keys(countWords), ['bofa', 'boa', 'may']));
    const left = q.split(' ').map(word => word.replace(/^'|'s?$/g, '')).filter(word => word.length > 1 && !fillerWords.has(word) && !used.has(word) && !/^\d+$/.test(word) && !intentWords.test(word));
    const titleWords = new Set(state.transactions.flatMap(tx => plain(tx.title).split(' ')));
    const found = [], unknown = [];
    for (const word of left) {
      const same = titleWords.has(word) || state.transactions.some(tx => word.length > 3 && plain(tx.title).includes(word)) ? word : [...titleWords].find(other => nearWord(word, other));
      if (same) found.push(same); else unknown.push(word);
    }
    let terms = found;
    if (plan) {
      cats = known.filter(name => plan.categories.includes(name)); terms = []; unknown.length = 0;
      thing = plan.words.length ? { words:[plan.label || plan.words[0]], titles:plan.words.map(plain).filter(Boolean), not:plan.excludeWords.map(plain).filter(Boolean) } : null;
      if (thing) cats = []; // the words are the narrower reading
      if (plan.people.length && !people.length) unknown.push(...plan.people);
    }
    const limits = plan ? tx => { const amount = tx.kind === 'shared' ? tx.mine : tx.amount; return !plan.excludeCategories.includes(tx.category) && !plan.excludeWords.some(word => hasWord(plain(tx.title), plain(word))) && (!plan.min || amount >= plan.min) && (!plan.max || amount <= plan.max); } : () => true;
    if (before && !cats.length && !thing && !terms.length && !unknown.length) ({ cats, thing, terms } = before);
    // "Cotsco" is still Costco: two letters swapped, or one wrong in a long word.
    const typo = (a, b) => Math.min(a.length, b.length) > 5 && nearWord(a, b);
    const variants = new Map(terms.map(term => [term, [...titleWords].filter(other => other !== term && typo(term, other))]));
    const titleHas = (tx, term) => { const title = plain(tx.title); return title.includes(term) || (variants.get(term) || []).some(other => hasWord(title, other)); };
    const about = tx => limits(tx) && (!cats.length || cats.includes(tx.category)) && (!thing || thingIn(thing, tx)) && terms.every(term => titleHas(tx, term))
      && (!accountsAsked.length || accountsAsked.some(account => account.id === tx.accountId)) && (!groupsAsked.length || groupsAsked.some(group => group.id === tx.groupId))
      && (!people.length || [...(tx.friends || []), tx.payerName, tx.counterpartyName].some(other => people.some(name => plain(name) === plain(other))));
    const subject = [cats.join(', '), thing ? thing.words[0] : '', terms.length ? '“' + terms.join(' ') + '”' : ''].filter(Boolean).join(' ');
    const extra = (people.length ? say(' with ', ' con ') + people.join(', ') : '') + (groupsAsked.length ? say(' in ', ' en ') + groupsAsked.map(group => group.name).join(', ') : '') + (accountsAsked.length ? say(' from ', ' desde ') + [...new Set(accountsAsked.map(account => account.name))].join(', ') : '');
    const limitText = !plan ? '' : (plan.excludeCategories.concat(plan.excludeWords).length ? say(' without ', ' sin ') + plan.excludeCategories.concat(plan.excludeWords).join(', ') : '') + (plan.min ? say(' in records of ', ' en registros de ') + plan.min + say(' or more', ' o más') : '') + (plan.max ? (plan.min ? say(' and up to ', ' y hasta ') : say(' in records up to ', ' en registros de hasta ')) + plan.max : '');
    const onWhat = (subject ? say(' on ', ' en ') + subject : '') + extra + limitText;
    const focused = Boolean(subject || extra || limitText);

    const reply = (message, rows = [], view = null) => {
      chatBefore = { q:before && !askedPeriod(text, es).explicit && !namedPeriods(text).length ? before.q : text, intent, es, wanted, people, cats, thing, terms };
      return { text:message, rows, view };
    };
    const sums = (rows, value) => { const map = new Map(); for (const row of rows) { const amount = value(row); if (amount) map.set(row.currency, (map.get(row.currency) || 0) + amount); } return [...map].sort((a, b) => mainFirst(a[0], b[0])); };
    const totalsText = list => list.map(([currency, amount]) => money(amount, currency)).join(say(' and ', ' y '));
    // Records add up the way the rest of the app shows them: apart, or in the main currency when Settings says so.
    const convert = converting() && !wanted ? converter(state.mainCurrency) : null;
    const txSums = (rows, value) => sums(convert ? rows.map(tx => ({ currency:state.mainCurrency, amount:convert.value(tx, value(tx)) })) : rows, convert ? row => row.amount : value);
    // Debts and balances in two currencies become one total at the same rate; the rows below keep each original amount.
    const oneTotal = list => { const base = convert && list.length > 1 ? balanceRate() : null; return base ? [[state.mainCurrency, inMain(new Map(list), base.rate)]] : list; };
    const totalled = (...lists) => lists.some(list => oneTotal(list) !== list) ? say(' Converted ', ' Convertido ') + (es ? 'con la tasa de Settings' : convert.how()) + '.' : '';
    const converted = rows => convert && rows.some(tx => tx.currency !== state.mainCurrency) ? say(' Converted ', ' Convertido ') + (es ? 'con la tasa de Settings' : convert.how()) + '.' : '';
    const dayText = tx => txDay(tx).slice(0, 4) === localIso().slice(0, 4) && !es ? dateLabel(tx.date) : new Date(txDay(tx) + 'T12:00:00').toLocaleDateString(es ? 'es-PE' : 'en-US', Object.assign({ month:'short', day:'numeric' }, txDay(tx).slice(0, 4) === localIso().slice(0, 4) ? {} : { year:'numeric' }));
    const within = (rows, range = period) => rows.filter(tx => txDay(tx) >= range.from && txDay(tx) <= range.to);
    const newest = rows => [...rows].sort((a, b) => txDay(b).localeCompare(txDay(a)));
    const everything = { from:'0000-01-01', to:'9999-12-31', label:say('across your whole history', 'en todo tu historial'), explicit:false };
    const isExpense = tx => tx.kind === 'shared' || tx.kind === 'personal_expense';
    const share = tx => tx.kind === 'shared' ? tx.mine : tx.amount;
    const others = tx => [...new Map((tx.friends || []).concat(tx.payerName === 'You' ? [] : tx.payerName).map(name => [plain(name), name])).values()];
    const accounts = state.accounts.filter(account => !wanted || account.currency === wanted);
    const notClear = () => {
      chatBefore = null;
      if (plan?.question) return { text:plan.question, rows:[] };
      return { unsure:true, text:say('I’m not sure what you are asking, so I’d rather not guess. I can tell you who paid something, who you share the most with, how much you spent on something, compare months, and show income, budgets, balances and debts. For example: “Compare my taxis over the last 3 months”.', 'No estoy seguro de lo que me preguntas y prefiero no adivinar. Puedo decirte quién pagó algo, con quién compartes más gastos, cuánto gastaste en algo, comparar meses, y mostrarte ingresos, presupuestos, saldos y deudas. Por ejemplo: “Compara mis taxis de los últimos 3 meses”.'), rows:[] };
    };

    if (intent === 'help') return reply(say('Ask me things like “Who paid the last Costco bill?”, “Who do I share the most expenses with?”, “Compare my taxis over the last 3 months” or “How much did I spend on food last month?”', 'Pregúntame cosas como “¿Quién pagó lo último de Costco?”, “¿Con quién comparto más gastos?”, “Compara mis taxis de los últimos 3 meses” o “¿Cuánto gasté en comida el mes pasado?”'));
    if (intent === 'unknown') return notClear();
    // A name that is in no record: say so instead of answering about something else.
    if (unknown.length && !['today', 'budgets', 'balances', 'debts'].includes(intent)) {
      if (!intent && !focused) return notClear();
      if (!focused || intent === 'who paid' || intent === 'when') { const word = unknown.join(' '); chatBefore = null; return { text:say('I found no record with “' + word + '” in its name. Try the name you used when you saved it.', 'No encontré ningún registro con “' + word + '” en el nombre. Prueba con el nombre que usaste al guardarlo.'), rows:[], view:'transactions', unsure:!plan && left.length > 1 }; }
    }
    if (!intent && people.length && /\b(with|con|and|y)\b/.test(q) && !subject) intent = 'debts';
    if (!intent && focused) intent = 'spend';
    if (!intent) return notClear();

    if (intent === 'today') {
      const list = viewRate() && wanted && budgetCurrencies().length ? [wanted] : budgetCurrencies().filter(currency => !wanted || currency === wanted);
      if (!list.length) return reply(say('You have no ' + (wanted ? wanted + ' ' : '') + 'budgets yet, so I cannot work out a daily amount.', 'Todavía no tienes presupuestos' + (wanted ? ' en ' + wanted : '') + ', así que no puedo calcular un monto diario.'), [], 'budgets');
      return reply(say('What you can spend today, from your budgets:', 'Puedes gastar hoy, según tus presupuestos:'), list.map(currency => { const info = dailyBudgetFor(currency); return [currency, info.leftToday >= 0 ? money(info.leftToday, currency) : money(-info.leftToday, currency) + say(' over', ' de más')]; }), 'budgets');
    }

    if (intent === 'who paid') {
      const range = period.explicit ? period : everything;
      let rows = newest(within(posted, range).filter(tx => isExpense(tx) && about(tx)));
      if (!subject) rows = rows.filter(tx => tx.kind === 'shared');
      if (!rows.length) return reply(say('I found no expense' + onWhat + ' ' + range.label + '.', 'No encontré gastos' + onWhat + ' ' + range.label + '.'), [], 'transactions');
      const last = rows[0], you = last.payerName === 'You' || last.kind !== 'shared', withWhom = others(last).filter(name => plain(name) !== plain(last.payerName));
      const head = say((you ? 'You paid it. ' : last.payerName + ' paid it. ') + 'The latest one is “' + last.title + '”, ' + dayText(last) + ', for ' + money(last.amount, last.currency), (you ? 'Lo pagaste tú. ' : 'Lo pagó ' + last.payerName + '. ') + 'El último es “' + last.title + '”, ' + dayText(last) + ', por ' + money(last.amount, last.currency))
        + (last.kind === 'shared' ? say('. Your share was ', '. Tu parte fue ') + money(last.mine, last.currency) + (withWhom.length ? say(', shared with ', ', compartido con ') + withWhom.join(', ') : '') + '.' : say('. It is not a shared expense.', '. No es un gasto compartido.'));
      return reply(head, rows.slice(1, 4).map(tx => [dayText(tx) + ' · ' + tx.title, (tx.payerName === 'You' || tx.kind !== 'shared' ? say('You', 'Tú') : tx.payerName) + ' · ' + money(tx.amount, tx.currency)]), 'transactions');
    }

    if (intent === 'top person' || intent === 'top payer') {
      const range = period.explicit ? period : everything, payer = intent === 'top payer', map = new Map();
      const rows = within(posted, range).filter(tx => tx.kind === 'shared' && about(tx));
      for (const tx of rows) for (const name of payer ? [tx.payerName === 'You' ? say('You', 'Tú') : tx.payerName] : others(tx)) { const key = plain(name), item = map.get(key) || { name, list:[] }; item.list.push(tx); map.set(key, item); }
      const ranking = [...map.values()].sort((a, b) => b.list.length - a.list.length);
      if (!ranking.length) return reply(say('I found no shared expenses' + onWhat + ' ' + range.label + '.', 'No encontré gastos compartidos' + onWhat + ' ' + range.label + '.'), [], 'shared');
      const top = ranking.filter(item => item.list.length === ranking[0].list.length), names = top.map(item => item.name).join(say(' and ', ' y ')), count = ranking[0].list.length, youTop = payer && top.length === 1 && plain(names) === plain(say('You', 'Tú'));
      const head = payer
        ? say((youTop ? 'You have' : names + (top.length > 1 ? ' have' : ' has')) + ' paid the most times: ' + count + (top.length > 1 ? ' each' : ''), (youTop ? 'Tú has' : names + (top.length > 1 ? ' han' : ' ha')) + ' pagado más veces: ' + count + (top.length > 1 ? ' cada uno' : ''))
        : say('You share the most expenses with ' + names + ': ' + count + (top.length > 1 ? ' each' : ''), (top.length > 1 ? 'Con quienes más gastos compartes son ' : 'Con quien más gastos compartes es ') + names + ': ' + count + (top.length > 1 ? ' con cada uno' : ''));
      const value = payer ? tx => tx.amount : share;
      return reply(head + onWhat + ' ' + range.label + '. ' + (payer ? say('Amounts are the full bills.', 'Los montos son las cuentas completas.') : say('Amounts are your share.', 'Los montos son tu parte.')) + converted(rows), ranking.slice(0, 6).map(item => [item.name + ' · ' + item.list.length + (item.list.length === 1 ? say(' time', ' vez') : say(' times', ' veces')), totalsText(txSums(item.list, value))]), 'shared');
    }

    if (intent === 'settlements') {
      const both = /paid back|pay .*back/.test(q) && !/\bme\b/.test(q), kind = /\b(le pague|le devolvi)\b/.test(q) || both ? 'settlement_paid' : 'settlement_received';
      const range = period.explicit ? period : everything;
      const rows = newest(within(posted, range).filter(tx => tx.kind === kind && (!people.length || people.some(name => plain(name) === plain(tx.counterpartyName)))));
      const paid = kind === 'settlement_paid', who = people.join(', ');
      if (!rows.length) return reply(paid ? say('I see no payment from you' + (who ? ' to ' + who : '') + ' ' + range.label + '.', 'No veo pagos tuyos' + (who ? ' a ' + who : '') + ' ' + range.label + '.') : say('I see no payment to you' + (who ? ' from ' + who : '') + ' ' + range.label + '.', 'No veo pagos' + (who ? ' de ' + who : '') + ' hacia ti ' + range.label + '.'), [], 'shared');
      const last = rows[0];
      return reply(paid ? say('The latest: you paid ' + last.counterpartyName + ' ' + money(last.amount, last.currency) + ' on ' + dayText(last) + '.', 'El último: le pagaste ' + money(last.amount, last.currency) + ' a ' + last.counterpartyName + ' el ' + dayText(last) + '.') : say('The latest: ' + last.counterpartyName + ' paid you ' + money(last.amount, last.currency) + ' on ' + dayText(last) + '.', 'El último: ' + last.counterpartyName + ' te pagó ' + money(last.amount, last.currency) + ' el ' + dayText(last) + '.'), rows.slice(1, 6).map(tx => [dayText(tx) + ' · ' + tx.counterpartyName, money(tx.amount, tx.currency)]), 'shared');
    }

    if (intent === 'debts') {
      const friends = state.friends.filter(friend => (!wanted || friend.currency === wanted) && (!people.length || people.some(name => plain(name) === plain(friend.name))));
      // About someone by name, the answer is what is left with them today: every group and the individual expenses together.
      if (people.length) {
        const list = [...new Map(friends.map(friend => [plain(friend.name), friend.name])).entries()].map(([key, name]) => { const entries = friends.filter(friend => plain(friend.name) === key && Math.abs(Number(friend.balance || 0)) >= 0.005); return { name, entries, net:personNet({ entries }) }; }).filter(item => item.entries.length);
        const missing = people.filter(name => !list.some(item => plain(item.name) === plain(name)));
        const text = list.map(item => item.net.rows.length ? item.net.rows.map(([currency, amount]) => amount < 0 ? say('You owe ' + item.name + ' ', 'Le debes a ' + item.name + ' ') + item.money(-amount, currency) : item.name + say(' owes you ', ' te debe ') + item.money(amount, currency)).map((part, index) => index ? part.replace(/^You owe/, 'you owe').replace(/^Le debes/, 'le debes') : part).join(say(', and ', ', y ')) + say(' right now.', ' a hoy.') : say('You and ' + item.name + ' are even overall right now.', 'A hoy estás a mano con ' + item.name + '.'))
          .concat(missing.map(name => say('You and ' + name + ' are settled up.', 'No tienes nada pendiente con ' + name + '.'))).join(' ');
        const parts = list.flatMap(item => item.entries.length > 1 ? item.entries.map(entry => { const group = groupFor(entry.groupId), amount = Number(entry.balance); return [(list.length > 1 ? item.name + ' · ' : '') + (group && !group.is_direct ? group.name : 'Individual'), (amount > 0 ? say('owes you ', 'te debe ') : say('you owe ', 'le debes ')) + money(Math.abs(amount), entry.currency)]; }) : []);
        return reply(text, parts.slice(0, 10), 'shared');
      }
      const totals = new Map();
      for (const friend of friends) { const amount = Number(friend.balance || 0); const key = plain(friend.name) + '|' + friend.currency + '|' + (amount > 0 ? 'in' : 'out'); const row = totals.get(key) || { name:friend.name, currency:friend.currency, amount:0 }; row.amount += amount; totals.set(key, row); }
      let rows = [...totals.values()].filter(row => Math.abs(row.amount) >= 0.005);
      const onlyMine = /\b(i owe|do i owe|debo|tengo que pagar)\b/.test(q), onlyTheirs = /\b(owes me|owe me|owed to me|me debe|me deben|tienen que pagar)\b/.test(q);
      if (onlyMine) rows = rows.filter(row => row.amount < 0); else if (onlyTheirs) rows = rows.filter(row => row.amount > 0);
      if (!rows.length) return reply(onlyMine ? say('You do not owe anyone right now.', 'Ahora mismo no le debes a nadie.') : say('Nobody owes you anything right now.', 'Ahora mismo nadie te debe.'), [], 'shared');
      rows.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
      const owed = sums(rows.filter(row => row.amount > 0), row => row.amount), due = sums(rows.filter(row => row.amount < 0), row => -row.amount);
      const head = [owed.length ? say('You are owed ', 'Te deben ') + totalsText(oneTotal(owed)) : '', due.length ? say('You owe ', 'Debes ') + totalsText(oneTotal(due)) : ''].filter(Boolean).join('. ') + '.' + totalled(owed, due);
      return reply(head, rows.slice(0, 8).map(row => [row.name, (row.amount > 0 ? say('owes you ', 'te debe ') : say('you owe ', 'le debes ')) + money(Math.abs(row.amount), row.currency)]), 'shared');
    }

    if (intent === 'budgets') {
      const month = localIso().slice(0, 7);
      const planned = budget => budgetForMonth(budget, Number(month.slice(5, 7)));
      const shown = viewRate() ? [wanted || state.mainCurrency] : [...new Set(state.budgets.map(budget => budget.currency))].filter(currency => !wanted || currency === wanted);
      const budgets = shown.flatMap(currency => ['expense', 'income'].flatMap(kind => budgetPlans(kind, currency))).filter(budget => planned(budget) > 0);
      const spentIn = new Map(shown.map(currency => [currency, intoCurrency(currency)]));
      if (!budgets.length) return reply(say('You have no budgets yet.', 'Todavía no tienes presupuestos.'), [], 'budgets');
      return reply(say('Your budgets this month:', 'Tus presupuestos de este mes:'), budgets.map(budget => {
        const spent = state.transactions.filter(tx => monthKey(tx.date) === month && tx.category === budget.category).reduce((sum, tx) => sum + (spentIn.get(budget.currency)(budgetActual(tx, budgetKind(budget)), tx.currency) || 0), 0);
        if (budgetKind(budget) === 'income') return [budget.category + say(' (income)', ' (ingreso)'), money(spent, budget.currency) + say(' received of ', ' recibido de ') + money(planned(budget), budget.currency)];
        const left = planned(budget) - spent;
        return [budget.category, money(spent, budget.currency) + say(' of ', ' de ') + money(planned(budget), budget.currency) + ' · ' + money(Math.abs(left), budget.currency) + (left >= 0 ? say(' left', ' disponible') : say(' over', ' de más'))];
      }), 'budgets');
    }

    if (intent === 'saved') {
      const rows = within(posted), income = txSums(rows.filter(tx => tx.kind === 'income'), tx => Number(tx.amount)), spent = txSums(rows, personalSpend);
      const currencies = [...new Set(income.concat(spent).map(([currency]) => currency))];
      if (!currencies.length) return reply(say('I see no income or spending ' + period.label + '.', 'No veo ingresos ni gastos ' + period.label + '.'));
      const get = (list, currency) => list.find(([key]) => key === currency)?.[1] || 0;
      return reply(say('Money in minus what you spent ' + period.label + ' (your share only).', 'Lo que entró menos lo que gastaste ' + period.label + ' (solo tu parte).') + converted(rows), currencies.map(currency => { const net = get(income, currency) - get(spent, currency); return [currency + ' · ' + money(get(income, currency), currency) + ' − ' + money(get(spent, currency), currency), (net < 0 ? '−' : '') + money(Math.abs(net), currency)]; }), 'transactions');
    }

    if (intent === 'compare') {
      const month = localIso().slice(0, 7), wantsIncome = /\b(income|earn|earned|salary|ingreso|ingresos|gane|sueldo)\b/.test(before ? before.q + ' ' + q : q);
      const average = /\b(average|promedio)\b/.test(before ? before.q + ' ' + q : q);
      const value = wantsIncome ? tx => tx.kind === 'income' ? Number(tx.amount) : 0 : personalSpend;
      let keys = several;
      if (!keys.length) {
        const oneMonth = period.from.slice(0, 7) === period.to.slice(0, 7);
        const first = posted.reduce((least, tx) => monthKey(tx.date) < least ? monthKey(tx.date) : least, month);
        const from = !period.explicit ? monthShift(month, focused || average || /month|mes|mensual/.test(q) ? -2 : -1) : oneMonth ? monthShift(period.from.slice(0, 7), -1) : period.from.slice(0, 7);
        const to = period.explicit && period.to.slice(0, 7) < month ? period.to.slice(0, 7) : month;
        keys = monthsBetween(from < first ? first : from, to);
      }
      const groups = keys.map(key => ({ key, rows:posted.filter(tx => txDay(tx).startsWith(key) && value(tx) !== 0 && about(tx)) }));
      const all = groups.flatMap(group => group.rows), noun = wantsIncome ? say('Your income', 'Tus ingresos') : say('Your spending', 'Tu gasto');
      const name = key => (key.length === 4 ? key : es ? new Date(key + '-01T12:00:00').toLocaleDateString('es-PE', { month:'long', year:'numeric' }) : monthTitle(key)) + (key === month || key === month.slice(0, 4) ? say(' (so far)', ' (hasta hoy)') : '');
      if (!all.length) return reply(noun + onWhat + say(': nothing saved in those months.', ': no hay nada guardado en esos meses.'), [], 'transactions');
      const perKey = groups.map(group => ({ key:group.key, totals:txSums(group.rows, value), count:group.rows.length })), total = txSums(all, value);
      const facts = total.map(([currency, amount]) => {
        const values = perKey.map(item => ({ key:item.key, amount:item.totals.find(([key]) => key === currency)?.[1] || 0 }));
        const top = values.reduce((best, item) => item.amount > best.amount ? item : best), done = values.filter(item => item.key !== month && item.key !== month.slice(0, 4));
        if (average && done.length) return money(done.reduce((sum, item) => sum + item.amount, 0) / done.length, currency) + say(' on average per ' + (done[0].key.length === 4 ? 'year' : 'complete month'), ' en promedio por ' + (done[0].key.length === 4 ? 'año' : 'mes completo'));
        if (values.length === 2) { const gap = values[1].amount - values[0].amount; if (Math.abs(gap) < 0.005) return money(amount / 2, currency) + say(' in each one', ' en cada uno'); return money(Math.abs(gap), currency) + (gap >= 0 ? say(' more in ', ' más en ') : say(' less in ', ' menos en ')) + name(values[1].key) + say(' than in ', ' que en ') + name(values[0].key); }
        return money(amount, currency) + say(' in total, highest in ', ' en total, el mayor fue ') + name(top.key);
      });
      const names = thing ? [...new Set(all.map(tx => tx.title.trim()))].slice(0, 5).join(', ') : '';
      const shown = perKey.length > 13 ? perKey.slice(-13) : perKey;
      return reply(noun + onWhat + (wantsIncome ? '' : say(' (your share only)', ' (solo tu parte)')) + ': ' + facts.join('; ') + '.' + (names ? say(' I counted: ', ' Conté: ') + names + '.' : '') + converted(all), shown.map(item => [name(item.key) + (focused ? ' · ' + item.count + (item.count === 1 ? say(' record', ' registro') : say(' records', ' registros')) : ''), item.totals.length ? totalsText(item.totals) : money(0, wanted || state.mainCurrency)]), 'statistics');
    }

    if (intent === 'balances') {
      const namedAccounts = accountsAsked.filter(account => accounts.includes(account));
      const list = namedAccounts.length ? namedAccounts : accounts;
      if (!list.length) return reply(say('I found no active account for that.', 'No encontré una cuenta activa para eso.'), [], 'accounts');
      const totals = sums(list, account => accountBalance(account));
      const rows = list.map(account => [account.name + ' · ' + account.currency, money(accountBalance(account), account.currency)]);
      return reply((namedAccounts.length ? say('Current balance: ', 'Saldo actual: ') : say('Across your active accounts: ', 'En tus cuentas activas: ')) + (totals.length ? totalsText(oneTotal(totals)) : money(0, wanted || 'USD')) + '.' + totalled(totals), rows.slice(0, 12), 'accounts');
    }

    if (intent === 'recent') {
      const amount = Math.min(10, Number((q.match(/\b(?:last|latest|ultim[oa]s) (\d+)\b/) || [])[1]) || 6);
      const rows = newest((period.explicit ? within(posted) : posted).filter(about)).slice(0, amount);
      return rows.length ? reply(say('Your latest movements', 'Tus últimos movimientos') + onWhat + ':', rows.map(tx => [dayText(tx) + ' · ' + tx.title, money(share(tx), tx.currency)]), 'transactions') : reply(say('There are no movements' + onWhat + ' yet.', 'Todavía no hay movimientos' + onWhat + '.'));
    }

    if (intent === 'income') {
      const rows = within(posted).filter(tx => tx.kind === 'income' && about(tx)), totals = txSums(rows, tx => Number(tx.amount));
      return totals.length ? reply(say('You received ' + totalsText(totals) + ' ' + period.label + '.', 'Recibiste ' + totalsText(totals) + ' ' + period.label + '.') + converted(rows), [], 'transactions') : reply(say('I see no income ' + period.label + '.', 'No veo ingresos ' + period.label + '.'));
    }

    if (intent === 'when' || intent === 'count') {
      if (!focused) return notClear();
      const range = period.explicit ? period : everything, rows = newest(within(posted, range).filter(tx => isExpense(tx) && about(tx)));
      if (!rows.length) return reply(say('I see nothing' + onWhat + ' ' + range.label + '.', 'No veo nada' + onWhat + ' ' + range.label + '.'), [], 'transactions');
      const list = rows.slice(0, 5).map(tx => [dayText(tx) + ' · ' + tx.title, money(share(tx), tx.currency)]);
      if (intent === 'when') return reply(say('The last time was ' + dayText(rows[0]) + ': “' + rows[0].title + '”.', 'La última vez fue el ' + dayText(rows[0]) + ': “' + rows[0].title + '”.'), list, 'transactions');
      return reply(say(rows.length + (rows.length === 1 ? ' time' : ' times') + onWhat + ' ' + range.label + ', ' + totalsText(txSums(rows, share)) + ' in total (your share only).', rows.length + (rows.length === 1 ? ' vez' : ' veces') + onWhat + ' ' + range.label + ', ' + totalsText(txSums(rows, share)) + ' en total (solo tu parte).') + converted(rows), list, 'transactions');
    }

    if (intent === 'spend' || intent === 'biggest' || intent === 'top place') {
      let range = period, rows = within(posted).filter(tx => personalSpend(tx) !== 0 && about(tx)), note = '';
      if (!rows.length && focused && !period.explicit) {
        rows = posted.filter(tx => personalSpend(tx) !== 0 && about(tx)); range = everything;
        if (rows.length) note = say(' There is nothing this month.', ' Este mes no hay nada.');
      }
      if (!rows.length) return reply(say('I see no spending' + onWhat + ' ' + period.label + '.', 'No veo gastos' + onWhat + ' ' + period.label + '.'), [], 'transactions');
      const names = thing ? say(' I counted: ', ' Conté: ') + [...new Set(rows.map(tx => tx.title.trim()))].slice(0, 5).join(', ') + '.' : '';
      const totals = txSums(rows, personalSpend);
      const head = say('You spent ' + totalsText(totals) + onWhat + ' ' + range.label + ' (your share only).', 'Gastaste ' + totalsText(totals) + onWhat + ' ' + range.label + ' (solo tu parte).') + note + names + converted(rows);
      const split = key => totals.flatMap(([currency]) => { const map = new Map(); for (const tx of convert ? rows : rows.filter(row => row.currency === currency)) { const label = key(tx); map.set(label, (map.get(label) || 0) + (convert ? convert.value(tx, personalSpend(tx)) || 0 : personalSpend(tx))); } return [...map].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, amount]) => [name, money(amount, currency)]); });
      const detail = intent === 'top place' ? split(tx => tx.title.trim()) : intent === 'biggest' || focused
        ? [...rows].sort((a, b) => mainFirst(a.currency, b.currency) || personalSpend(b) - personalSpend(a)).slice(0, 5).map(tx => [dayText(tx) + ' · ' + tx.title, money(personalSpend(tx), tx.currency)])
        : split(tx => tx.category || 'Uncategorized');
      return reply(head, detail, 'transactions');
    }
    return notClear();
  }
  const thingIn = (item, tx) => { const title = plain(tx.title); return item.titles.some(word => hasWord(title, word)) && !item.not.some(word => hasWord(title, word)); };
  const intentWords = /^(owe|owes|owed|debe|deben|debo|deuda|deudas|prestado|budget|budgets|presupuesto|presupuestos|save|saved|savings|ahorr\w*|often|trend|evolucion|insights|balance|balances|saldo|saldos|merchant|sitio|recientes?|income|earn|earned|salary|received|ingresos?|gane|sueldo|recibi|expensive|caro|cara|grandes?|covered|puso|invito|pagaron|pagan|friends?|amig[oa]s?|devolvio|devolvi|pays|month|versus|usual|normally|normalmente|suelo|junt[oa]s?|frecuencia|really|bien|favor|porfa|gracias|thanks|buddy|buddi)$/;

  let chatOwner = null;
  function addBubble(who, answer) {
    const log = document.getElementById('chat-log');
    const bubble = document.createElement('div');
    bubble.className = 'chat-msg ' + who;
    const text = document.createElement('p');
    text.textContent = answer.text;
    bubble.append(text);
    if (answer.rows?.length) {
      const list = document.createElement('dl');
      for (const [label, value] of answer.rows) {
        const term = document.createElement('dt'), detail = document.createElement('dd');
        term.textContent = label; detail.textContent = value;
        list.append(term, detail);
      }
      bubble.append(list);
    }
    if (answer.view) {
      const link = document.createElement('button');
      link.type = 'button'; link.className = 'chat-link'; link.dataset.chatView = answer.view;
      link.textContent = 'Open ' + ({ budgets:'Budgets', shared:'Shared', accounts:'Accounts', overview:'Home', transactions:'Transactions', statistics:'Dashboard' }[answer.view]) + ' →';
      bubble.append(link);
    }
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
    return bubble;
  }
  function openChat() {
    if (chatOwner === state.user?.id) return;
    chatOwner = state.user?.id;
    chatBefore = null; questionBefore = '';
    showChat();
    inChatOrder(loadChat);
  }
  // The conversation is kept in the account, as it was answered: nothing is asked again when it is shown, and it follows the person to any device.
  // This browser holds a copy, so it opens at once and works without a connection. Signing out deletes that copy, because it holds amounts and names.
  const CHAT_KEPT = 80;
  let chatWork = Promise.resolve();
  const inChatOrder = task => { chatWork = chatWork.then(task).catch(error => console.warn('The conversation was not synced:', error.message || error)); return chatWork; };
  const forAccount = ({ who, text, rows, view, at }) => ({ body:{ who, text, rows, view, at } });
  async function loadChat() {
    const owner = state.user?.id, key = chatKey();
    if (!owner) return;
    const result = await db.from('chat_messages').select('body').order('id', { ascending:false }).limit(CHAT_KEPT);
    if (result.error) throw result.error;
    if (state.user?.id !== owner) return;
    const here = savedChat(), unsent = here.filter(item => !item.kept);
    if (unsent.length) { const sent = await db.from('chat_messages').insert(unsent.map(forAccount)); if (sent.error) throw sent.error; }
    // Something asked while this was loading is still waiting its turn, so it is kept at the end.
    const later = savedChat().slice(here.length), list = result.data.map(row => forAccount(row.body).body).reverse().concat(unsent.map(item => forAccount(item).body)).slice(-CHAT_KEPT);
    if (state.user?.id !== owner) return;
    try { localStorage.setItem(key, JSON.stringify(list.map(item => ({ ...item, kept:true })).concat(later))); } catch {}
    if (!later.length && JSON.stringify(list) !== JSON.stringify(here.map(item => forAccount(item).body))) showChat();
  }
  async function sendToAccount(item, owner) {
    if (state.user?.id !== owner) return;
    const result = await db.from('chat_messages').insert(forAccount(item));
    // Without the mark, it is sent the next time the chat opens.
    if (result.error) throw result.error;
    if (state.user?.id !== owner) return;
    const list = savedChat(), mine = list.findLast(other => !other.kept && other.who === item.who && other.text === item.text);
    if (mine) { mine.kept = true; localStorage.setItem(chatKey(), JSON.stringify(list)); }
  }
  const chatKey = () => 'buddi-chat:' + (state.user?.id || 'local');
  function savedChat() {
    try { const list = JSON.parse(localStorage.getItem(chatKey()) || '[]'); return Array.isArray(list) ? list.filter(item => item && typeof item.text === 'string' && ['me', 'buddy'].includes(item.who)) : []; } catch { return []; }
  }
  function keepInChat(who, { text, rows, view }) {
    const item = { who, text, rows, view, at:localIso().slice(0, 10) }, owner = state.user?.id;
    try { localStorage.setItem(chatKey(), JSON.stringify([...savedChat(), item].slice(-CHAT_KEPT))); } catch {}
    inChatOrder(() => sendToAccount(item, owner));
    document.getElementById('chat-clear').classList.remove('hidden');
  }
  function chatNote(text) {
    const note = document.createElement('div');
    note.className = 'chat-note'; note.textContent = text;
    document.getElementById('chat-log').append(note);
  }
  function showChat() {
    const saved = savedChat();
    document.getElementById('chat-log').textContent = '';
    document.getElementById('chat-clear').classList.toggle('hidden', !saved.length);
    let day = '';
    for (const item of saved) {
      if (item.at !== day) { day = item.at; chatNote(day === localIso().slice(0, 10) ? 'Today' : fullDate(day)); }
      addBubble(item.who, item);
    }
    if (saved.length) chatNote('These answers show your records as they were then.');
    else addBubble('buddy', { text:'Hi, I’m Buddy. Ask me about your money, in English or Spanish. I only read your records.' });
  }
  // Rules answer the usual questions on their own. Conditions they would skip, or a question they cannot follow, go to Google AI.
  const hardQuestion = q => /\b(except|excluding|without|besides|excepto|sin contar|sin incluir|menos en|aparte de|over|under|above|below|at least|mayor(es)? (a|de|que)|menor(es)? (a|de|que)|mas de \d|menos de \d|more than \d|less than \d|weekends?|fin(es)? de semana)\b/.test(q);
  async function readWithAi(question, before) {
    const categories = [...new Set(state.transactions.map(tx => tx.category).filter(Boolean))];
    let waiting;
    const result = await Promise.race([
      db.functions.invoke('parse-transaction', { body:{ ask:{ question, before, categories }, today:localIso() } }),
      new Promise((_, reject) => { waiting = setTimeout(() => reject(new Error('The AI took too long.')), 25000); }),
    ]).finally(() => clearTimeout(waiting));
    if (result.error) throw result.error;
    if (!result.data?.plan) throw new Error('No reading was returned.');
    return result.data.plan;
  }
  let questionBefore = '';
  // "Who paid Costco? And how much do I owe Sam?" are two questions: each one gets its own answer.
  function questionsIn(text) {
    const start = '(?:who|how much|how many|what|which|when|where|compare|quien|quién|cuanto|cuánto|cuanta|cuánta|cuantos|cuántos|que|qué|cual|cuál|cuando|cuándo|compara)';
    return text.split(/\?+/).flatMap(part => part.split(new RegExp('[,.;]?\\s+(?:and|also|y|también|tambien)\\s+(?=¿?\\s*' + start + '\\b)', 'i')))
      .map(part => part.replace(/^[\s¿,.;]*(?:(?:and|also|y|también|tambien)\s+)?/i, '').trim()).filter(part => /\s/.test(part)).slice(0, 4);
  }
  async function askBuddy(question) {
    const text = question.trim();
    if (!text) return;
    addBubble('me', { text }); keepInChat('me', { text });
    const several = questionsIn(text);
    for (const part of several.length > 1 ? several : [text]) await answerBuddy(part);
  }
  async function answerBuddy(text) {
    let answer;
    const owner = state.user?.id, before = questionBefore, hard = hardQuestion(plain(text));
    questionBefore = text;
    try { answer = buddyAnswer(text); }
    catch (error) { console.error(error); answer = { text:'I could not work that out. Try asking in another way.' }; }
    if (answer.unsure || hard) {
      const waiting = addBubble('buddy', { text:'Thinking…' });
      try { answer = buddyAnswer(text, await readWithAi(text, before)); }
      catch (error) {
        console.warn('Buddy could not ask the AI:', error.message || error);
        if (hard) answer = { text:'I could not read that question well: Google AI did not answer. Try again, or ask it without conditions such as “except” or “more than”.' };
      }
      waiting.remove();
    }
    if (state.user?.id === owner) { addBubble('buddy', answer); keepInChat('buddy', answer); }
  }
  document.getElementById('chat-form').addEventListener('submit', event => {
    event.preventDefault();
    const input = document.getElementById('chat-input');
    askBuddy(input.value);
    input.value = '';
    input.focus();
  });
  document.getElementById('chat-suggestions').addEventListener('click', event => {
    const chip = event.target.closest('button');
    if (chip) askBuddy(chip.textContent);
  });
  document.getElementById('chat-clear').addEventListener('click', async () => {
    if (!window.confirm('Clear this conversation on all your devices? Your records stay the same.')) return;
    let failed = null;
    await inChatOrder(async () => { failed = (await db.from('chat_messages').delete().gt('id', 0)).error; });
    if (failed) { showToast('Could not clear the conversation. Try again.'); return; }
    localStorage.removeItem(chatKey());
    chatBefore = null; questionBefore = '';
    showChat();
  });
  document.getElementById('sign-out').addEventListener('click', () => { localStorage.removeItem(chatKey()); chatOwner = null; document.getElementById('chat-log').textContent = ''; });
  document.getElementById('chat-log').addEventListener('click', event => {
    const link = event.target.closest('[data-chat-view]');
    if (link) setView(link.dataset.chatView);
  });

  /* ---------- One person: recent activity, icons and balance over time (read-only) ---------- */
  const personPage = { key:null, currency:'', view:null, preset:'365', range:null, bar:null, days:7, extra:0, filter:'' };
  // How one record moves what this person owes you. Same rules as calculateFriendBalances in app.js.
  function personEffect(tx, ids) {
    if (tx.status === 'draft') return null;
    if (tx.kind === 'shared') {
      if (tx.payerMemberId) return ids.has(tx.payerMemberId) ? -Number(tx.mine) : null;
      const splits = tx.splits.filter(split => ids.has(split.group_member_id));
      return splits.length ? splits.reduce((sum, split) => sum + Number(split.share_amount), 0) : null;
    }
    if (!ids.has(tx.counterpartyMemberId)) return null;
    if (tx.kind === 'shared_receivable' || tx.kind === 'settlement_paid') return tx.amount;
    if (tx.kind === 'settlement_received') return -tx.amount;
    if (tx.kind === 'shared_balance_adjustment') return tx.adjustmentDirection === 'decrease' ? -tx.amount : tx.amount;
    return null;
  }
  function personHistory(person) {
    return state.transactions.map(tx => ({ tx, effect:personEffect(tx, person.memberIds) })).filter(row => row.effect !== null)
      .sort((a, b) => b.tx.date.localeCompare(a.tx.date));
  }
  function movementMarkup({ tx, effect }, name) {
    const who = esc(name);
    const group = groupFor(tx.groupId);
    const where = group && !group.is_direct ? ' · ' + esc(group.name) : '';
    const amount = money(Math.abs(effect), tx.currency);
    const day = new Date(tx.date + 'T12:00:00');
    const date = '<time class="movement-date" datetime="' + esc(tx.date) + '"><small>' + day.toLocaleDateString('en-US', { month:'short' }) + '</small><b>' + day.getDate() + '</b></time>';
    const actions = '<span class="movement-actions">' + (tx.receiptPath ? '<button type="button" class="receipt-open" data-receipt-path="' + esc(tx.receiptPath) + '">Receipt</button>' : '') + '</span>';
    const editable = tx.kind !== 'shared_balance_adjustment', swipe = ' data-swipe="' + esc(tx.id) + '"' + (editable ? ' data-swipe-edit' : '');
    const editButton = body => editable ? '<button type="button" class="row-title" data-edit-transaction="' + esc(tx.id) + '" title="Edit ' + esc(tx.title) + '">' + body + '</button>' : body;
    if (!['shared', 'shared_receivable'].includes(tx.kind)) {
      const text = tx.kind === 'settlement_received' ? who + ' paid you ' : tx.kind === 'settlement_paid' ? 'You paid ' + who + ' ' : tx.note ? esc(tx.title) + ': ' + (effect < 0 ? 'you owe ' : who + ' owes you ') : 'Balance adjustment ' + (effect < 0 ? '−' : '+');
      return '<div class="movement-slim"' + swipe + '><time datetime="' + esc(tx.date) + '">' + day.toLocaleDateString('en-US', { month:'short', day:'numeric' }) + '</time><span title="' + esc(tx.title) + '">' + (isPayment(tx) ? iconTile(tx, 'flow-icon') : '') + editButton(text + '<b>' + amount + '</b>') + where + (tx.kind === 'shared_balance_adjustment' && tx.note ? '<span class="row-note">' + esc(tx.note) + '</span>' : '') + '</span>' + actions + '</div>';
    }
    const theyPaid = tx.kind === 'shared' && tx.payerMemberId;
    const detail = tx.kind === 'shared_receivable' ? 'You lent ' + money(tx.amount, tx.currency) : (theyPaid ? who + ' paid ' : 'You paid ') + money(tx.amount, tx.currency);
    return '<div class="movement-row"' + swipe + '>' + date + iconTile(tx, 'movement-icon') + '<span class="movement-copy"><strong>' + editButton(esc(tx.title)) + '</strong><small>' + detail + where + (tx.category ? ' · ' + esc(tx.category) : '') + '</small></span><span class="movement-amount ' + (theyPaid ? 'is-due' : 'is-owed') + '"><small>' + (theyPaid ? 'you owe' : 'owes you') + '</small><strong>' + amount + '</strong></span>' + actions + '</div>';
  }
  const isPayment = tx => tx.kind === 'settlement_received' || tx.kind === 'settlement_paid';
  function renderPersonActivity(person, history) {
    const select = document.getElementById('person-filter');
    const names = [...new Set(history.map(row => row.tx.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const options = [['', 'Everything'], ['#payments', 'Payments'], ...(history.some(row => !row.tx.category && !isPayment(row.tx)) ? [['#none', 'No category']] : []), ...names.map(name => [name, name])];
    if (!options.some(([value]) => value === personPage.filter)) personPage.filter = '';
    select.innerHTML = options.map(([value, label]) => '<option value="' + esc(value) + '">' + esc(label) + '</option>').join('');
    select.value = personPage.filter;
    const matches = history.filter(({ tx }) => !personPage.filter || (personPage.filter === '#payments' ? isPayment(tx) : personPage.filter === '#none' ? !tx.category && !isPayment(tx) : tx.category === personPage.filter));
    const range = personPage.range;
    const pool = range ? matches.filter(row => row.tx.currency === personPage.currency && dayNumber(row.tx.date) >= range.from && dayNumber(row.tx.date) < range.to) : matches;
    const since = dayNumber(localIso()) - 7;
    const week = pool.filter(row => dayNumber(row.tx.date) > since).length;
    const count = Math.min(pool.length, (range ? 20 : week || 5) + personPage.extra);
    const shown = pool.slice(0, count);
    const caption = document.getElementById('person-activity-caption');
    caption.textContent = range ? rangeTitle(range) + ' · ' + personPage.currency + ' · ' + pool.length + (pool.length === 1 ? ' record' : ' records')
      : !pool.length ? 'Nothing recorded yet.' : personPage.extra ? 'Latest ' + count + ' of ' + pool.length + '.' : week ? 'Last 7 days.' : 'Nothing in the last 7 days. These are the latest records.';
    document.getElementById('person-range-clear').classList.toggle('hidden', !range);
    let last = '';
    document.getElementById('person-activity').innerHTML = shown.map(row => {
      const title = row.tx.date.slice(0, 4), head = title === last || (!last && title === localIso().slice(0, 4)) ? '' : '<h3 class="movement-day">' + esc(title) + '</h3>';
      last = title;
      return head + movementMarkup(row, person.name);
    }).join('') || '<div class="empty-state">' + (history.length ? 'No records here. Try another period or category.' : 'Split an expense with ' + esc(person.name) + ' and it will appear here.') + '</div>';
    const more = document.getElementById('person-more');
    more.classList.toggle('hidden', count >= pool.length);
    more.textContent = 'Show more (' + (pool.length - count) + ')';
  }

  /* Chart: the balance at the end of each day, week, month or quarter, depending on the zoom. */
  const dayNumber = date => Math.round(Date.parse(date + 'T00:00:00Z') / 864e5);
  const dayDate = day => new Date(day * 864e5);
  const utcText = (day, options) => dayDate(day).toLocaleDateString('en-US', Object.assign({ timeZone:'UTC' }, options));
  const rangeTitle = range => { const options = { month:'short', day:'numeric', year:'numeric' }; const from = utcText(range.from, options), to = utcText(range.to - 1, options); return from === to ? from : from + ' – ' + to; };
  const chart = { domain:null, buckets:[], width:760, left:0, frame:0 };
  function bucketUnit(days) { return days <= 31 ? 'day' : days <= 190 ? 'week' : days <= 1500 ? 'month' : 'quarter'; }
  function bucketStart(day, unit) {
    if (unit === 'day') return day;
    if (unit === 'week') return day - (dayDate(day).getUTCDay() + 6) % 7;
    const date = dayDate(day), month = date.getUTCMonth();
    return Date.UTC(date.getUTCFullYear(), unit === 'quarter' ? month - month % 3 : month, 1) / 864e5;
  }
  function bucketNext(start, unit) {
    if (unit === 'day') return start + 1;
    if (unit === 'week') return start + 7;
    const date = dayDate(start);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + (unit === 'quarter' ? 3 : 1), 1) / 864e5;
  }
  function clampView(from, to) {
    const { first, last } = chart.domain, full = last - first;
    const span = Math.min(full, Math.max(Math.min(14, full), to - from));
    const start = Math.min(last - span, Math.max(first, (from + to - span) / 2));
    return { from:start, to:start + span };
  }
  function presetView(preset) {
    const { first, last } = chart.domain;
    if (preset === 'all') return { from:first, to:last };
    const end = dayDate(last);
    return { from:Math.max(first, Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (preset === '90' ? 3 : 12), 1) / 864e5), to:last };
  }
  function renderPersonChart(person, history) {
    const root = document.getElementById('person-chart');
    const select = document.getElementById('person-currency');
    const currencies = [...new Set(history.map(row => row.tx.currency))].sort();
    select.classList.toggle('hidden', currencies.length < 2);
    document.getElementById('person-zoom').classList.toggle('hidden', !currencies.length);
    if (!currencies.length) { chart.domain = null; root.innerHTML = '<div class="empty-state">The chart starts with your first shared expense.</div>'; document.getElementById('person-stats').innerHTML = ''; return; }
    if (!currencies.includes(personPage.currency)) personPage.currency = history[0].tx.currency;
    const currency = personPage.currency;
    select.innerHTML = currencies.map(item => '<option value="' + esc(item) + '">' + esc(item) + '</option>').join('');
    select.value = currency;
    const rows = history.filter(row => row.tx.currency === currency).reverse();
    let running = 0, settledOn = '';
    const points = rows.map((row, i) => {
      running += row.effect;
      if (Math.abs(running) < 0.005) running = 0;
      if (!running && rows[i + 1]?.tx.date !== row.tx.date) settledOn = row.tx.date;
      return { day:dayNumber(row.tx.date), balance:running };
    });
    const latest = Math.max(points[points.length - 1].day, dayNumber(localIso()));
    chart.domain = { first:bucketStart(points[0].day, 'month'), last:bucketNext(bucketStart(latest, 'month'), 'month') };
    const view = personPage.view = personPage.view ? clampView(personPage.view.from, personPage.view.to) : presetView(personPage.preset);
    const unit = bucketUnit(view.to - view.from);
    chart.buckets = [];
    let index = 0, balance = 0;
    for (let start = bucketStart(Math.floor(view.from), unit); start < view.to && start <= latest; start = bucketNext(start, unit)) {
      const next = bucketNext(start, unit);
      let records = 0;
      while (index < points.length && points[index].day < next) { balance = points[index].balance; if (points[index].day >= start) records++; index++; }
      chart.buckets.push({ start, next, balance, records });
    }
    const W = chart.width = Math.max(280, root.clientWidth || 760), H = Math.max(236, root.clientHeight);
    const values = chart.buckets.map(item => item.balance), high = Math.max(0, ...values), low = Math.min(0, ...values);
    const top = high ? 24 : 12, bottom = H - (low ? 42 : 24), scale = (bottom - top) / (high - low || 1);
    const x = day => (day - view.from) / (view.to - view.from) * W, y = value => top + (high - value) * scale, zero = y(0);
    const slot = x(chart.buckets[0].next) - x(chart.buckets[0].start);
    const labels = { day:start => String(dayDate(start).getUTCDate()), week:start => utcText(start, { month:'short', day:'numeric' }), month:start => dayDate(start).getUTCMonth() ? utcText(start, { month:'short' }) : String(dayDate(start).getUTCFullYear()), quarter:start => String(dayDate(start).getUTCFullYear()) }[unit];
    const step = unit === 'month' ? [1, 2, 3, 6, 12].find(size => size * slot >= 34) || 12 : unit === 'quarter' ? 4 * Math.max(1, Math.ceil(34 / (slot * 4))) : Math.ceil((unit === 'week' ? 46 : 22) / slot);
    const position = start => unit === 'month' ? dayDate(start).getUTCMonth() : unit === 'quarter' ? dayDate(start).getUTCFullYear() * 4 + Math.floor(dayDate(start).getUTCMonth() / 3) : unit === 'week' ? Math.round((start + 3) / 7) : start;
    const peak = values.reduce((best, value, i) => Math.abs(value) > Math.abs(values[best]) ? i : best, 0);
    const short = value => money(Math.abs(value), currency).replace(/\.00$/, '');
    const fits = slot >= Math.max(...values.map(value => short(value).length)) * 6.6;
    const bars = chart.buckets.map((item, i) => {
      const left = x(item.start), width = x(item.next) - left, middle = left + width / 2, gap = Math.min(6, width * 0.18);
      const height = item.balance ? Math.max(3, Math.abs(item.balance) * scale) : 0;
      const words = item.balance ? (item.balance > 0 ? person.name + ' owed you ' : 'You owed ' + person.name + ' ') + money(Math.abs(item.balance), currency) : 'Settled up';
      const title = rangeTitle({ from:item.start, to:item.next }) + ': ' + words + (item.records ? ' · ' + item.records + (item.records === 1 ? ' record' : ' records') : '');
      const faded = personPage.bar && personPage.bar.from !== item.start ? ' is-faded' : '';
      const showValue = item.balance && (fits || i === peak);
      const labelX = Math.min(W - 4 - short(item.balance).length * 3.2, Math.max(4 + short(item.balance).length * 3.2, middle));
      return '<g class="balance-bar' + faded + '" data-bucket="' + i + '"><title>' + esc(title) + '</title><rect x="' + left + '" y="0" width="' + width + '" height="' + H + '" class="trend-hit"/>' +
        (height ? '<rect x="' + (left + gap) + '" y="' + (item.balance > 0 ? zero - height : zero) + '" width="' + Math.max(1, width - gap * 2) + '" height="' + height + '" rx="' + Math.min(4, width / 5) + '" class="' + (item.balance > 0 ? 'bar-owed' : 'bar-due') + '"/>' : item.records ? '<circle cx="' + middle + '" cy="' + zero + '" r="' + Math.min(4, Math.max(2, width / 4)) + '" class="person-settled-dot"/>' : '') +
        (showValue ? '<text x="' + labelX + '" y="' + (item.balance > 0 ? zero - height - 7 : zero + height + 14) + '" class="person-value" text-anchor="middle">' + short(item.balance) + '</text>' : '') +
        (position(item.start) % step === 0 && middle > 12 && middle < W - 12 ? '<text x="' + middle + '" y="' + (H - 6) + '" class="trend-label">' + labels(item.start) + '</text>' : '') + '</g>';
    }).join('');
    root.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Balance with ' + esc(person.name) + ' in ' + esc(currency) + ', ' + esc(rangeTitle({ from:Math.floor(view.from), to:Math.ceil(view.to) })) + '">' + bars + '<line x1="0" x2="' + W + '" y1="' + zero + '" y2="' + zero + '" class="trend-axis" pointer-events="none"/></svg>';
    document.getElementById('person-legend').innerHTML = '<span><i class="key-owed"></i>' + esc(person.name) + ' owed you</span><span><i class="key-due"></i>You owed ' + esc(person.name) + '</span><span><i class="key-settled"></i>Settled up</span>';
    document.getElementById('person-chart-caption').textContent = 'Balance at the end of each ' + unit + (person.memberIds.size > 1 ? ', all groups together' : '') + '.';
    document.querySelectorAll('[data-person-preset]').forEach(button => { const active = button.dataset.personPreset === personPage.preset; button.classList.toggle('active', active); button.setAttribute('aria-pressed', active); });
    const counts = new Map();
    for (const row of rows) if (row.tx.kind === 'shared' && row.tx.category) counts.set(row.tx.category, (counts.get(row.tx.category) || 0) + 1);
    const most = [...counts].sort((a, b) => b[1] - a[1])[0];
    const longDate = date => utcText(dayNumber(date), { month:'short', day:'numeric', year:'numeric' });
    document.getElementById('person-stats').innerHTML = '<div><small>Sharing since</small><b>' + longDate(rows[0].tx.date) + '</b></div><div><small>Last settled up</small><b>' + (settledOn ? longDate(settledOn) : 'Not yet') + '</b></div><div><small>Most shared</small><b>' + (most ? esc(most[0]) + ' · ' + most[1] + (most[1] === 1 ? ' expense' : ' expenses') : 'No category yet') + '</b></div>';
  }
  function schedulePerson() { cancelAnimationFrame(chart.frame); chart.frame = requestAnimationFrame(renderPerson); }
  // Moving the chart also moves the activity list to the visible dates.
  function moveView(from, to) {
    const view = clampView(from, to), old = personPage.view;
    if (Math.abs(view.from - old.from) < 0.01 && Math.abs(view.to - old.to) < 0.01) return false;
    Object.assign(personPage, { view, preset:'', bar:null, extra:0, range:{ from:Math.floor(view.from), to:Math.ceil(view.to) } });
    schedulePerson();
    return true;
  }
  function zoomView(factor, at = 0.5) {
    if (!chart.domain) return false;
    const { from, to } = personPage.view, span = to - from, full = chart.domain.last - chart.domain.first;
    const next = Math.min(full, Math.max(Math.min(14, full), span * factor)), anchor = from + span * at;
    return moveView(anchor - next * at, anchor + next * (1 - at));
  }
  function clearRange() { Object.assign(personPage, { range:null, bar:null, extra:0 }); }
  function renderPerson() {
    if (!personPage.key) return;
    const person = peopleIndex().find(item => item.key === personPage.key);
    if (!person) { if (!document.getElementById('person-view').classList.contains('hidden')) setView('shared'); personPage.key = null; return; }
    const history = personHistory(person);
    document.getElementById('person-name').textContent = person.name;
    const avatar = document.getElementById('person-avatar');
    avatar.className = 'friend-avatar person-avatar-large ' + person.color;
    avatar.textContent = person.name.charAt(0).toUpperCase();
    document.getElementById('person-subtitle').textContent = history.length + (history.length === 1 ? ' record' : ' records') + ' with you';
    const net = personNet(person);
    const total = person.entries.length > 1 ? '<div class="person-balance person-balance-total"><span>In total</span>' + (net.rows.length ? net.rows.map(([currency, amount]) => '<strong class="' + (amount > 0 ? 'is-owed' : 'is-due') + '">' + (amount > 0 ? 'Owes you ' : 'You owe ') + money(Math.abs(amount), currency) + '</strong>').join('') : '<strong>Even overall</strong>') + '</div>' : '';
    document.getElementById('person-balances').innerHTML = person.entries.length ? total + person.entries.map(entry => {
      const balance = Number(entry.balance || 0), group = groupFor(entry.groupId);
      const hasAccount = state.accounts.some(account => account.currency === entry.currency);
      return '<div class="person-balance"><span class="person-balance-where"><b>' + esc(group && !group.is_direct ? group.name : 'Individual') + '</b>' + (group && !group.is_direct ? 'Group · ' : '') + (balance > 0 ? 'owes you' : 'you owe') + '</span><strong class="' + (balance > 0 ? 'is-owed' : 'is-due') + '">' + money(Math.abs(balance), entry.currency) + '</strong><button class="settle-button" type="button" data-settle-member="' + esc(entry.memberId) + '" data-settle-currency="' + esc(entry.currency) + '" ' + (hasAccount ? '' : 'disabled title="Add a ' + esc(entry.currency) + ' account to record this payment"') + '>Record payment</button></div>';
    }).join('') : '<div class="person-balance"><span>Balance</span><strong>Settled up</strong></div>';
    renderPersonChart(person, history);
    renderPersonActivity(person, history);
  }
  window.openPerson = openPerson; // connections.js opens a person from a notification
  function openPerson(key) {
    Object.assign(personPage, { key, currency:'', view:null, preset:'365', filter:'' });
    clearRange();
    setView('person');
    renderPerson();
  }

  /* ---------- Add people, to a group or on their own ---------- */
  // Only the list of people changes. Saved expenses keep the split they had.
  const adding = { groupId:null, chosen:new Set() };
  const memberModal = document.getElementById('member-modal'), memberInput = document.getElementById('member-name');
  function openMemberModal(groupId = null) {
    const group = groupId ? groupFor(groupId) : null;
    Object.assign(adding, { groupId:group?.id || null, chosen:new Set() });
    document.getElementById('member-modal-title').textContent = group ? 'Add people to ' + group.name : 'Add a person';
    document.getElementById('member-modal-note').textContent = group ? 'They join new expenses. Past expenses stay as they are.' : 'Then you can split expenses with them, with or without a group.';
    const inside = new Set((group?.members || []).map(member => member.display_name.trim().toLowerCase()));
    const known = group ? peopleIndex().filter(person => !inside.has(person.key)).sort((a, b) => a.name.localeCompare(b.name)) : [];
    document.getElementById('member-known').classList.toggle('hidden', !known.length);
    document.getElementById('member-chips').innerHTML = known.map(person => '<button type="button" aria-pressed="false" data-choose-person="' + esc(person.name) + '">' + esc(person.name) + '</button>').join('');
    document.getElementById('member-form-error').classList.add('hidden');
    document.getElementById('member-form').reset();
    memberModal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    setTimeout(() => memberInput.focus(), 80);
  }
  function closeMemberModal() {
    if (memberModal.classList.contains('hidden')) return;
    memberModal.classList.add('hidden');
    document.body.style.overflow = '';
  }
  document.getElementById('invite-friend').addEventListener('click', () => openMemberModal());
  document.getElementById('close-member-modal').addEventListener('click', closeMemberModal);
  document.getElementById('cancel-member-modal').addEventListener('click', closeMemberModal);
  memberModal.addEventListener('click', event => { if (event.target === memberModal) closeMemberModal(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeMemberModal(); });
  document.getElementById('member-chips').addEventListener('click', event => {
    const chip = event.target.closest('[data-choose-person]');
    if (!chip) return;
    const name = chip.dataset.choosePerson, on = !adding.chosen.has(name);
    if (on) adding.chosen.add(name); else adding.chosen.delete(name);
    chip.setAttribute('aria-pressed', on);
  });
  document.getElementById('member-form').addEventListener('submit', async event => {
    event.preventDefault();
    const box = document.getElementById('member-form-error'), button = document.getElementById('member-submit');
    const fail = text => { box.textContent = text; box.classList.remove('hidden'); };
    box.classList.add('hidden');
    const typed = memberInput.value.split(',').map(name => name.trim()).filter(Boolean), names = [...new Map([...typed, ...adding.chosen].map(name => [name.toLowerCase(), name])).values()];
    if (!names.length) return fail('Write a name' + (document.getElementById('member-known').classList.contains('hidden') ? '.' : ' or choose someone below it.'));
    const group = adding.groupId ? groupFor(adding.groupId) : null;
    const here = group ? group.members.map(member => member.display_name.trim().toLowerCase()) : peopleIndex().map(person => person.key);
    const repeated = names.find(name => here.includes(name.toLowerCase()));
    if (repeated) return fail(repeated + (group ? ' is already in this group.' : ' is already in your people. Use another name, such as a last name.'));
    setBusy(button, true);
    try {
      const target = group || await ensureDirectGroup();
      for (const name of names) await upsertMember(target.id, name);
      closeMemberModal();
      showToast(names.join(', ') + (names.length === 1 ? ' was' : ' were') + ' added.');
      if (!group && names.length === 1) openPerson(names[0].toLowerCase());
      else if (!group) people.showAll = true;
    } catch (error) { fail('Could not add them: ' + (error.message || 'try again.')); }
    finally { setBusy(button, false); renderAll(); }
  });
  document.getElementById('group-view').addEventListener('click', async event => {
    if (event.target.closest('#group-add-person')) return openMemberModal(state.openGroupId);
    const face = event.target.closest('[data-face-person]');
    if (face) return openPerson(face.dataset.facePerson);
    const remove = event.target.closest('[data-remove-member]');
    if (!remove) return;
    const id = remove.dataset.removeMember, member = memberFor(id);
    remove.disabled = true;
    await commitDelete();
    const result = await db.from('group_members').delete().eq('id', id);
    if (result.error) { remove.disabled = false; showToast('Could not remove them: ' + result.error.message); return; }
    state.members = state.members.filter(item => item.id !== id);
    for (const group of state.groups) group.members = group.members.filter(item => item.id !== id);
    renderAll();
    showToast((member?.display_name || 'They') + ' left the group.');
  });
  document.getElementById('friend-list').addEventListener('click', event => {
    const row = event.target.closest('[data-open-person]');
    if (row) openPerson(row.dataset.openPerson);
  });
  document.getElementById('person-view').addEventListener('click', event => {
    const settle = event.target.closest('[data-settle-member]');
    if (settle && !settle.disabled) return openSettlementModal(settle.dataset.settleMember, settle.dataset.settleCurrency);
    const receipt = event.target.closest('[data-receipt-path]');
    if (receipt) return openPrivateReceipt(receipt.dataset.receiptPath);
    const edit = event.target.closest('[data-edit-transaction]');
    if (edit) openTransactionEdit(edit.dataset.editTransaction);
  });
  document.getElementById('person-more').addEventListener('click', () => { personPage.extra += 20; renderPerson(); });
  document.getElementById('person-range-clear').addEventListener('click', () => { clearRange(); renderPerson(); });
  document.getElementById('person-filter').addEventListener('change', event => { personPage.filter = event.target.value; personPage.extra = 0; renderPerson(); });
  document.getElementById('person-currency').addEventListener('change', event => { Object.assign(personPage, { currency:event.target.value, view:null, preset:'365' }); clearRange(); renderPerson(); });
  document.getElementById('person-zoom').addEventListener('click', event => {
    const preset = event.target.closest('[data-person-preset]'), zoom = event.target.closest('[data-person-zoom]');
    if (preset) { personPage.preset = preset.dataset.personPreset; personPage.view = presetView(personPage.preset); clearRange(); renderPerson(); }
    if (zoom) zoomView(zoom.dataset.personZoom === 'in' ? 0.5 : 2);
  });
  const personChart = document.getElementById('person-chart');
  const chartShare = clientX => { const box = personChart.getBoundingClientRect(); return Math.min(1, Math.max(0, (clientX - box.left) / box.width)); };
  // The wheel zooms only when the gesture starts on the chart, so scrolling down the page is not captured.
  let pageScrolledAt = 0;
  window.addEventListener('scroll', () => { pageScrolledAt = Date.now(); }, { passive:true });
  personChart.addEventListener('wheel', event => {
    if (!chart.domain || Date.now() - pageScrolledAt < 250) return;
    const span = personPage.view.to - personPage.view.from;
    const moved = Math.abs(event.deltaX) > Math.abs(event.deltaY)
      ? moveView(personPage.view.from + event.deltaX / chart.width * span, personPage.view.to + event.deltaX / chart.width * span)
      : zoomView(Math.exp(Math.max(-120, Math.min(120, event.deltaY)) * 0.003), chartShare(event.clientX));
    if (moved || event.ctrlKey) event.preventDefault();
  }, { passive:false });
  const pointers = new Map();
  let drag = null;
  const startDrag = () => { const points = [...pointers.values()]; drag = { view:personPage.view, moved:drag?.moved || false, x:points[0].x, gap:points.length > 1 ? Math.max(20, Math.abs(points[0].x - points[1].x)) : 0, middle:points.length > 1 ? chartShare((points[0].x + points[1].x) / 2) : 0 }; };
  personChart.addEventListener('pointerdown', event => {
    if (!chart.domain || (event.pointerType === 'mouse' && event.button)) return;
    if (!pointers.size) drag = null;
    pointers.set(event.pointerId, { x:event.clientX, bucket:event.target.closest('[data-bucket]')?.dataset.bucket });
    startDrag();
  });
  personChart.addEventListener('pointermove', event => {
    const point = pointers.get(event.pointerId);
    if (!point || !drag) return;
    point.x = event.clientX;
    const points = [...pointers.values()], span = drag.view.to - drag.view.from;
    if (points.length > 1) {
      drag.moved = true;
      const next = span * drag.gap / Math.max(20, Math.abs(points[0].x - points[1].x)), anchor = drag.view.from + span * drag.middle;
      moveView(anchor - next * drag.middle, anchor + next * (1 - drag.middle));
      return;
    }
    const distance = event.clientX - drag.x;
    if (!drag.moved && Math.abs(distance) < 6) return;
    if (!drag.moved) { drag.moved = true; personChart.setPointerCapture(event.pointerId); }
    const { first, last } = chart.domain, from = Math.min(last - span, Math.max(first, drag.view.from - distance / chart.width * span));
    moveView(from, from + span);
  });
  const endPointer = event => {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    pointers.delete(event.pointerId);
    if (pointers.size) return startDrag();
    const bucket = chart.buckets[point.bucket];
    if (event.type === 'pointerup' && !drag.moved && bucket) {
      const same = personPage.bar?.from === bucket.start;
      clearRange();
      if (!same) personPage.range = personPage.bar = { from:bucket.start, to:bucket.next };
      renderPerson();
    }
    drag = null;
  };
  window.addEventListener('pointerup', endPointer);
  window.addEventListener('pointercancel', endPointer);
  personChart.addEventListener('keydown', event => {
    if (!chart.domain) return;
    const { from, to } = personPage.view, move = (to - from) / 4;
    if (event.key === '+' || event.key === '=') zoomView(0.5);
    else if (event.key === '-') zoomView(2);
    else if (event.key === 'ArrowLeft') moveView(Math.max(chart.domain.first, from - move), Math.max(chart.domain.first, from - move) + to - from);
    else if (event.key === 'ArrowRight') moveView(Math.min(chart.domain.last, to + move) - to + from, Math.min(chart.domain.last, to + move));
    else return;
    event.preventDefault();
  });
  window.addEventListener('resize', () => { if (personPage.key && !document.getElementById('person-view').classList.contains('hidden')) schedulePerson(); });
  document.getElementById('person-add').addEventListener('click', () => {
    openModal('shared');
    setShareMode('person');
    document.getElementById('share-person').value = document.getElementById('person-name').textContent;
    syncPersonFields();
    updateSplitPreview();
  });

  /* ---------- One category list: the form also offers the categories that came with your history ---------- */
  function syncCategoryOptions() {
    const select = document.getElementById('category'), current = select.value;
    const known = new Set([...select.options].map(option => option.value));
    const used = [...new Set(state.transactions.filter(tx => ['personal_expense', 'shared', 'expense_refund'].includes(tx.kind)).map(tx => tx.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    for (const name of used) if (!known.has(name)) select.add(new Option(name, name));
    select.value = current;
  }

  /* ---------- Main currency and one total ---------- */
  // Only the way totals are shown. Nothing here changes a record, an account or a balance.
  function renderConvertedTotals() {
    if (!converting()) return;
    const base = balanceRate(), main = state.mainCurrency, convert = converter(main);
    const add = (map, currency, amount) => map.set(currency, (map.get(currency) || 0) + amount);
    const owed = new Map(), spent = new Map();
    const collects = state.friends.some(friend => friend.balance > 0);
    for (const friend of state.friends) if (collects ? friend.balance > 0 : friend.balance < 0) add(owed, friend.currency, Math.abs(friend.balance));
    const split = map => formatCurrencyTotals([...map].map(([currency, amount]) => ({ currency, amount })), main);
    const foreign = map => [...map.keys()].some(currency => currency !== main);
    if (!base && new Set(state.accounts.map(account => account.currency)).size > 1) document.getElementById('balance-note').textContent = 'Add an exchange rate in Settings to see one total';
    if (base && foreign(owed)) {
      setCurrencyTotal('owed-total', money(inMain(owed, base.rate), main));
      document.getElementById('owed-caption').textContent += ' · ' + split(owed);
    }
    let total = 0;
    for (const tx of state.transactions) {
      const amount = monthKey(tx.date) === localIso().slice(0, 7) ? personalSpend(tx) : 0;
      if (!amount) continue;
      add(spent, tx.currency, amount);
      total += convert.value(tx, amount) || 0;
    }
    if (foreign(spent)) {
      setCurrencyTotal('spent-total', money(total, main));
      document.getElementById('spend-caption').textContent = split(spent);
      document.getElementById('spend-caption').title = convert.note();
    }
  }
  // All December, until next year's budget is made or the notice is closed.
  function renderYearNotice() {
    const next = thisYear() + 1, due = localIso().slice(5, 7) === '12';
    document.getElementById('year-notice').classList.toggle('hidden', !due || !state.budgets.length || planStart(next) === next || Number(state.prefs.yearNoticeClosed) >= next);
    document.getElementById('year-notice-title').textContent = 'Prepare your ' + next + ' budget';
    document.getElementById('year-notice-text').textContent = 'Start from your ' + (next - 1) + ' amounts and change what you need.';
    document.getElementById('year-notice-go').textContent = 'Plan ' + next;
  }
  document.getElementById('year-notice-go').addEventListener('click', () => showBudgetYear(thisYear() + 1));
  document.getElementById('year-notice-close').addEventListener('click', () => { savePreferences({ yearNoticeClosed:thisYear() + 1 }); renderYearNotice(); });
  // One line at the bottom of the window says that totals are converted and at which rate, so no amount needs a mark of its own.
  function renderRateBar() {
    const bar = document.getElementById('rate-bar'), base = balanceRate(), main = state.mainCurrency;
    const mixed = new Set(state.accounts.map(account => account.currency).concat(state.transactions.map(tx => tx.currency), state.friends.map(friend => friend.currency)).filter(Boolean)).size > 1;
    const view = document.querySelector('.view-panel:not(.hidden)')?.id.replace('-view', '');
    const apart = view === 'budgets' && !converting(), shown = view === 'budgets' ? state.budgetCurrency : main;
    bar.querySelector('button').classList.toggle('hidden', apart);
    // Each currency on its own: the line says what is left out.
    if (apart) {
      const others = [...document.getElementById('budget-view-currency').options].map(option => option.value).filter(currency => currency !== state.budgetCurrency);
      bar.classList.toggle('hidden', !mixed || !others.length);
      document.getElementById('rate-bar-text').textContent = 'Totals in ' + state.budgetCurrency + ' only · What you record in ' + others.join(' or ') + ' is not added here';
      return;
    }
    bar.classList.toggle('hidden', !converting() || !mixed || !['overview', 'transactions', 'accounts', 'budgets', 'statistics'].includes(view));
    document.getElementById('rate-bar-text').textContent = base ? 'Totals in ' + shown + ' · US$\u00a01 = PEN\u00a0' + base.rate.toFixed(3) : 'Write an exchange rate to see one total in ' + shown;
  }
  document.getElementById('budget-view-currency').addEventListener('change', renderRateBar);
  approxUsdLabel = function (summary) {
    const base = balanceRate(), target = converting() ? state.mainCurrency : 'USD';
    return base ? (converting() ? 'Total ' : '≈ ') + money(inCurrency(summary.byCurrency, base.rate, target), target) : '';
  };
  approxTitle = function () {
    const base = balanceRate();
    return base ? 'At ' + base.rate.toFixed(3) + ' soles per dollar, from Settings' : '';
  };

  /* ---------- Settings ---------- */
  function renderSettings() {
    if (!state.user) return;
    const byId = id => document.getElementById(id), last = lastExchange(), own = Number(state.prefs.rate) > 0;
    byId('settings-email').textContent = state.user.email || '';
    if (document.activeElement !== byId('settings-name')) byId('settings-name').value = state.ownerName || '';
    byId('settings-main-currency').value = state.mainCurrency;
    byId('settings-projections').checked = state.prefs.projectRecurring !== false;
    document.querySelectorAll('[name="settings-multi"]').forEach(input => { input.checked = input.value === (converting() ? 'convert' : 'separate'); });
    byId('settings-convert-label').textContent = 'Show one total in ' + state.mainCurrency;
    if (document.activeElement !== byId('settings-rate')) byId('settings-rate').value = own ? state.prefs.rate : '';
    byId('settings-rate').placeholder = last ? last.rate.toFixed(3) : '0.000';
    byId('settings-rate-help').textContent = (own ? 'You typed this rate.' + (last ? ' Clear it to go back to your last exchange, ' + last.rate.toFixed(3) + '.' : '') : last ? 'This is the rate of your last exchange, on ' + fullDate(last.date) + '. Type another number to change it.' : 'Type a rate to see one total. You have no exchanges recorded yet.') ;
    byId('settings-convert-help').textContent = 'Your ' + (state.mainCurrency === 'USD' ? 'soles are' : 'dollars are') + ' converted and added in Home, Transactions, Accounts and the Dashboard, from any year. Each record keeps its original amount.';
    const photos = state.attachments.length;
    byId('settings-receipts-note').textContent = photos ? photos.toLocaleString('en-US') + (photos === 1 ? ' photo' : ' photos') + ' saved. Deleting them frees space and keeps all your records.' : 'No photos saved.';
    byId('settings-delete-receipts').disabled = !photos;
    renderCategorySettings();
    byId('settings-data-count').textContent = state.transactions.length.toLocaleString('en-US') + ' transactions, ' + (state.accounts.length + state.archivedAccounts.length) + ' accounts, ' + state.groups.length + ' groups.';
  }
  /* ---------- Categories: the person's own list for spending and for income ---------- */
  const categoryUse = (kind, name) => state.transactions.filter(tx => tx.category === name && (kind === 'income' ? tx.kind === 'income' : tx.kind !== 'income')).length + state.budgets.filter(budget => budgetKind(budget) === kind && budget.category === name).length;
  let removingCategory = null;
  function renderCategorySettings() {
    const panel = document.getElementById('settings-categories-panel'), box = document.getElementById('settings-categories');
    newCategoryLinks.forEach(update => update());
    panel.classList.toggle('hidden', !state.categoriesEditable);
    if (!state.categoriesEditable || box.contains(document.activeElement)) return;
    const section = (kind, title) => {
      const names = (kind === 'income' ? INCOME_CATEGORIES : categories.map(item => item.name));
      const rows = names.map(name => {
        const fixed = PROTECTED_CATEGORIES.has(name), uses = categoryUse(kind, name);
        const removing = removingCategory && removingCategory.kind === kind && removingCategory.name === name;
        const others = names.filter(other => other !== name);
        return '<div class="category-row"><input type="text" maxlength="60" value="' + esc(name) + '" data-category-rename="' + esc(name) + '" data-kind="' + kind + '" aria-label="Rename ' + esc(name) + '"' + (fixed ? ' disabled' : '') + ' />' +
          (fixed ? '<small>The app uses this one when nothing else fits, so it stays.</small>' : removing
            ? '<select data-category-move aria-label="Move its records to">' + others.map(other => '<option>' + esc(other) + '</option>').join('') + '</select><button class="secondary-button" type="button" data-category-confirm="' + esc(name) + '" data-kind="' + kind + '">Move and remove</button><button class="secondary-button" type="button" data-category-cancel>Cancel</button><small>' + uses + (uses === 1 ? ' record uses' : ' records use') + ' it. They move to the one you choose.</small>'
            : '<button class="secondary-button" type="button" data-category-remove="' + esc(name) + '" data-kind="' + kind + '">Remove</button>' + (uses ? '<small>' + uses + (uses === 1 ? ' record' : ' records') + '</small>' : '')) + '</div>';
      }).join('');
      return '<h3>' + title + '</h3>' + rows + '<form class="category-add" data-category-add="' + kind + '"><input type="text" maxlength="60" placeholder="New ' + (kind === 'income' ? 'income source' : 'spending category') + '" aria-label="New category name" /><button class="secondary-button" type="submit">Add</button></form>';
    };
    box.innerHTML = '<div class="category-settings">' + section('expense', 'Spending') + section('income', 'Income') + '</div>';
  }
  async function afterCategoryChange(message) {
    await loadWorkspaceData();
    renderAll();
    showToast(message);
  }
  document.getElementById('settings-categories').addEventListener('change', async event => {
    const input = event.target.closest('[data-category-rename]');
    if (!input) return;
    const old = input.dataset.categoryRename, name = input.value.trim(), kind = input.dataset.kind;
    if (!name || name === old) { input.value = old; return; }
    const result = await db.rpc('rename_category', { p_kind:kind, p_old:old, p_new:name });
    if (result.error) { input.value = old; showToast('Could not rename: ' + result.error.message); return; }
    await afterCategoryChange('Renamed to ' + name + '.');
  });
  document.getElementById('settings-categories').addEventListener('submit', async event => {
    const form = event.target.closest('[data-category-add]');
    if (!form) return;
    event.preventDefault();
    const kind = form.dataset.categoryAdd, input = form.querySelector('input'), name = input.value.trim();
    if (!name) return;
    if (categoryNames(kind).some(known => known.toLowerCase() === name.toLowerCase())) { showToast('You already have ' + name + '.'); return; }
    const position = state.userCategories.filter(row => row.kind === kind).length;
    const result = await db.from('user_categories').insert({ kind, name, position }).select().single();
    if (result.error) { showToast('Could not add it: ' + result.error.message); return; }
    applyUserCategories(state.userCategories.concat(result.data));
    renderAll();
    showToast(name + ' added.');
  });
  document.getElementById('settings-categories').addEventListener('click', async event => {
    const remove = event.target.closest('[data-category-remove]'), confirm = event.target.closest('[data-category-confirm]');
    if (event.target.closest('[data-category-cancel]')) { removingCategory = null; renderCategorySettings(); return; }
    if (remove) {
      const kind = remove.dataset.kind, name = remove.dataset.categoryRemove;
      if (!categoryUse(kind, name)) {
        const result = await db.rpc('delete_category', { p_kind:kind, p_name:name, p_move_to:null });
        if (!result.error) { await afterCategoryChange(name + ' removed.'); return; }
        // A saved rule can still point at it; then it needs somewhere to move to, like the others.
        if (!/Choose another/.test(result.error.message)) { showToast('Could not remove it: ' + result.error.message); return; }
      }
      removingCategory = { kind, name }; renderCategorySettings();
      return;
    }
    if (confirm) {
      const kind = confirm.dataset.kind, name = confirm.dataset.categoryConfirm, target = confirm.parentElement.querySelector('[data-category-move]').value;
      const result = await db.rpc('delete_category', { p_kind:kind, p_name:name, p_move_to:target });
      if (result.error) { showToast('Could not remove it: ' + result.error.message); return; }
      removingCategory = null;
      await afterCategoryChange(name + ' removed. Its records are now in ' + target + '.');
    }
  });
  /* ---------- A new category from the form where it is chosen ---------- */
  const newCategoryLinks = [];
  function attachNewCategory(selectId, kindOf, choose) {
    const select = document.getElementById(selectId), label = select.closest('label');
    const link = document.createElement('button'), row = document.createElement('div');
    link.type = 'button'; link.className = 'text-link category-new-link'; link.textContent = '+ New category';
    row.className = 'category-new hidden';
    row.innerHTML = '<input type="text" maxlength="60" placeholder="Name of the new category" aria-label="New category name" autocomplete="off" /><button class="secondary-button" type="button">Add</button>';
    label.append(link, row);
    const input = row.querySelector('input'), add = row.querySelector('button');
    link.addEventListener('click', () => { row.classList.toggle('hidden'); if (!row.classList.contains('hidden')) input.focus(); });
    const save = async () => {
      const name = input.value.trim(), kind = kindOf();
      if (!name) return;
      let chosen = categoryNames(kind).find(known => known.toLowerCase() === name.toLowerCase());
      if (!chosen) {
        const result = await db.from('user_categories').insert({ kind, name, position:state.userCategories.filter(item => item.kind === kind).length }).select().single();
        if (result.error) { showToast('Could not add it: ' + result.error.message); return; }
        applyUserCategories(state.userCategories.concat(result.data));
        chosen = name;
        renderSettings();
      }
      input.value = ''; row.classList.add('hidden');
      choose(chosen);
    };
    add.addEventListener('click', save);
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); save(); } });
    (window.buddiNewCategory ||= {})[selectId] = async name => { input.value = name; await save(); };
    newCategoryLinks.push(() => { link.classList.toggle('hidden', !state.categoriesEditable); if (!state.categoriesEditable) row.classList.add('hidden'); });
  }
  attachNewCategory('category', () => 'expense', name => { syncCategoryOptions(); document.getElementById('category').value = name; });
  attachNewCategory('income-category', () => 'income', name => refreshIncomeCategoryOptions(name));
  const chooseIn = id => name => { const select = document.getElementById(id); if (![...select.options].some(option => option.value === name)) select.add(new Option(name, name)); select.value = name; };
  attachNewCategory('bill-category', () => 'expense', chooseIn('bill-category'));
  attachNewCategory('shared-item-category', () => 'expense', chooseIn('shared-item-category'));
  attachNewCategory('budget-category', () => document.getElementById('budget-kind').value, name => { refreshBudgetCategoryOptions(name); syncBudgetForm(); });
  document.getElementById('settings-name-form').addEventListener('submit', async event => {
    event.preventDefault();
    const name = document.getElementById('settings-name').value.trim();
    if (!name) return;
    const result = await db.from('profiles').update({ display_name:name }).eq('id', state.user.id);
    if (result.error) { showToast('Could not save your name: ' + result.error.message); return; }
    showOwnerName(state.user, name);
    showToast('Name saved.');
  });
  // Every view goes back to following the main currency after it changes.
  const followMain = { spendCurrency:null, trendCurrency:null, insightCurrency:null, boardCurrency:null, dailyCurrency:null };
  document.getElementById('settings-main-currency').addEventListener('change', async event => {
    const currency = event.target.value, result = await db.from('profiles').update({ default_currency:currency }).eq('id', state.user.id);
    if (result.error) { event.target.value = state.mainCurrency; showToast('Could not change the currency: ' + result.error.message); return; }
    state.mainCurrency = currency; state.budgetCurrency = null; dailyCurrency = null;
    savePreferences(followMain);
    renderAll();
    showToast('Main currency is now ' + currency + '. Your records did not change.');
  });
  document.getElementById('settings-projections').addEventListener('change', event => { savePreferences({ projectRecurring:event.target.checked }); renderDailyBoard(); });
  document.querySelectorAll('[name="settings-multi"]').forEach(input => input.addEventListener('change', () => { savePreferences({ multi:input.value, spendCurrency:null, trendCurrency:null, boardCurrency:null }); renderAll(); }));
  document.getElementById('settings-rate').addEventListener('change', event => {
    const rate = Number(event.target.value);
    if (event.target.value && !event.target.checkValidity()) { showToast('Write a rate such as 3.750.'); return; }
    savePreferences({ rate:rate > 0 ? rate : null });
    renderAll();
  });
  document.getElementById('settings-delete-receipts').addEventListener('click', async event => {
    const count = state.attachments.length, button = event.currentTarget;
    if (!count || !window.confirm('Delete ' + (count === 1 ? 'your receipt photo' : 'all ' + count.toLocaleString('en-US') + ' receipt photos') + '? This cannot be undone. Your transactions, amounts and balances stay the same.')) return;
    setBusy(button, true);
    let message;
    try { const deleted = await deleteReceiptPhotos(); message = deleted + (deleted === 1 ? ' photo' : ' photos') + ' deleted. Your records are still here.'; }
    catch (error) { message = 'Could not delete all the photos: ' + (error.message || 'try again.'); }
    setBusy(button, false, 'Delete photos');
    try { await loadWorkspaceData(); } catch {}
    renderAll();
    showToast(message);
  });
  document.getElementById('settings-export').addEventListener('click', () => exportTransactionsCsv(state.transactions));
  document.getElementById('settings-import').addEventListener('click', () => openHistoryImport());

  /* ---------- Hooks into app.js ---------- */
  const baseRenderSummary = renderSummary;
  renderSummary = function () { baseRenderSummary.apply(this, arguments); renderGreeting(); if (!budgetCurrencies().includes(state.prefs.dailyCurrency)) dailyCurrency = null; else dailyCurrency = state.prefs.dailyCurrency; renderConvertedTotals(); renderRateBar(); renderYearNotice(); renderDailyBudget(); renderDailyBoard(); renderSettings(); renderExchange(); renderInsights(); renderSubscriptions(); syncCategoryOptions(); };
  const baseSetView = setView;
  setView = function (view) {
    baseSetView(view);
    renderRateBar();
    if (view === 'chat') { openChat(); }
    if (view === 'exchange') { document.querySelector('.nav-item[data-view="statistics"]')?.classList.add('active'); renderExchange(); }
    if (view === 'person') { document.querySelector('.nav-item[data-view="shared"]')?.classList.add('active'); }
    if (view === 'transactions') renderDailyBoard();
  };

  document.addEventListener('click', event => {
    const currencyButton = event.target.closest('[data-daily-currency]');
    if (currencyButton) { dailyCurrency = currencyButton.dataset.dailyCurrency; savePreferences({ dailyCurrency }); renderDailyBudget(); return; }
    if (event.target.closest('[data-daily-action="create-budget"]')) { setView('budgets'); openBudgetModal(); }
  });
  // The three cards at the top of Home open the page they summarise.
  document.querySelectorAll('[data-card-view]').forEach(card => {
    const open = () => {
      if (card.dataset.cardView === 'transactions') { savePreferences({ boardUnit:'month' }); document.getElementById('daily-today').click(); }
      setView(card.dataset.cardView);
    };
    card.addEventListener('click', open);
    card.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
  });
  document.getElementById('daily-prev').addEventListener('click', () => shiftMonth(-1));
  document.getElementById('daily-next').addEventListener('click', () => shiftMonth(1));
  document.getElementById('daily-today').addEventListener('click', () => { board.month = localIso().slice(0, 7); board.selectedDay = localIso(); renderDailyBoard(); });
  document.getElementById('daily-currency').addEventListener('change', event => { savePreferences({ boardCurrency:event.target.value }); renderDailyBoard(); });
  document.querySelectorAll('[data-daily-mode]').forEach(button => button.addEventListener('click', () => { savePreferences({ boardMode:button.dataset.dailyMode }); renderDailyBoard(); }));
  document.querySelectorAll('[data-board-unit]').forEach(button => button.addEventListener('click', () => { savePreferences({ boardUnit:button.dataset.boardUnit }); renderDailyBoard(); }));
  document.getElementById('daily-board').addEventListener('click', event => {
    const show = event.target.closest('[data-board-show]');
    if (show) { savePreferences({ boardCurrency:show.dataset.boardShow }); renderDailyBoard(); return; }
    if (event.target.closest('[data-board-together]')) { savePreferences({ multi:'convert', spendCurrency:null, trendCurrency:null, boardCurrency:null }); renderAll(); return; }
    const month = event.target.closest('[data-board-month]');
    if (month) { board.month = month.dataset.boardMonth; savePreferences({ boardUnit:'month' }); renderDailyBoard(); }
  });
  document.getElementById('daily-board').addEventListener('click', event => {
    const day = event.target.closest('[data-daily-day]');
    if (day) { board.selectedDay = day.dataset.dailyDay; renderDailyBoard(); return; }
    const receipt = event.target.closest('[data-receipt-path]');
    if (receipt) openPrivateReceipt(receipt.dataset.receiptPath);
    const edit = event.target.closest('[data-edit-transaction]');
    if (edit) openTransactionEdit(edit.dataset.editTransaction);
  });

  // What dashboard.js needs from here, so both pages always add up and convert in the same way.
  window.buddiTools = { TOGETHER, localIso, monthShift, monthsBetween, shortMonth, monthTitle, fullDate, converter, balanceRate, exchangeRecords, exchangesToCheck:() => exchangeRecords('ask').length + exchangeSuggestions().length, likelyRate, subscriptionName, knownSubscriptions, plain, hasWord, askedPeriod, categoryWords, spokenThings, fillerWords, intentWords, readWithAi };

  renderGreeting();
  if (state.user && state.accounts.length) { syncCategoryOptions(); renderDailyBudget(); renderDailyBoard(); renderFriends(); renderLegend(); renderExchange(); renderInsights(); renderSubscriptions(); }
})();

/* ---------- Learning from what the person changes after the AI filled a form ---------- */
// The AI fills fields. When the person changes one before saving, Buddi keeps "when I said X, the AI wrote Y, I wanted Z".
// The next phrase that sounds the same is filled with Z at once, and the lessons also go to the AI so it can generalise.
(function () {
  const LEARN_FIELDS = { description:'description', category:'category', 'income-category':'income-category', account:'account' };
  const MAX_LESSONS = 40;
  // Amounts and dates change from phrase to phrase; the words around them are what repeats.
  const words = text => new Set(spokenWords(text).split(' ').filter(word => word.length > 1 && !/\d/.test(word)));
  const likeness = (a, b) => { const left = words(a), right = words(b); if (left.size < 3 || right.size < 3) return 0; let both = 0; for (const word of left) if (right.has(word)) both += 1; return both >= 3 ? both / Math.min(left.size, right.size) : 0; };
  const shown = (id, value) => { const field = document.getElementById(id); if (!field) return ''; if (field.tagName === 'SELECT') return [...field.options].find(option => option.value === value)?.text.trim() || ''; return String(value || '').trim(); };
  const valueOf = id => String(document.getElementById(id)?.value || '').trim();
  let fill = null; // { said, type, values } of the draft the person is looking at

  const baseApply = applyAiDraft;
  applyAiDraft = function (draft) {
    const filled = baseApply.apply(this, arguments);
    const said = String(draft?.transcript || '').trim();
    if (said.length < 4) { fill = null; return filled; }
    // What was learned is applied only where the AI wrote what it wrote last time.
    const lessons = [...(state.prefs.aiLessons || [])].reverse(), done = new Set();
    for (const lesson of lessons) {
      if (done.has(lesson.field) || !LEARN_FIELDS[lesson.field] || likeness(said, lesson.said) < 0.6) continue;
      const field = document.getElementById(lesson.field);
      if (!field || shown(lesson.field, field.value).toLowerCase() !== String(lesson.ai).toLowerCase()) continue;
      if (lesson.field === 'income-category' && typeof refreshIncomeCategoryOptions === 'function') refreshIncomeCategoryOptions(lesson.user);
      const wanted = field.tagName === 'SELECT' ? [...field.options].find(option => option.text.trim().toLowerCase() === String(lesson.user).toLowerCase() || option.value.toLowerCase() === String(lesson.user).toLowerCase())?.value : lesson.user;
      if (wanted === undefined || wanted === '') continue;
      done.add(lesson.field); fillByAi(lesson.field, wanted, filled, 'learned from you: ' + lesson.field.replace('-category', ' source'));
    }
    const values = {};
    for (const id of Object.keys(LEARN_FIELDS)) values[id] = shown(id, valueOf(id));
    fill = { said, values };
    return filled;
  };

  // Only a field the AI filled and the person then changed becomes a lesson. A new phrase for the same field replaces the older one.
  document.getElementById('expense-form')?.addEventListener('submit', () => {
    if (!fill) return;
    const kept = (state.prefs.aiLessons || []).slice();
    let changed = false;
    for (const id of Object.keys(LEARN_FIELDS)) {
      const before = fill.values[id], now = shown(id, valueOf(id));
      if (!before || !now || before === now || document.getElementById(id)?.closest('.hidden')) continue;
      const at = kept.findIndex(lesson => lesson.field === id && likeness(lesson.said, fill.said) >= 0.9);
      const lesson = { said:fill.said.slice(0, 200), field:id, ai:before.slice(0, 80), user:now.slice(0, 80), at:Date.now() };
      if (at >= 0) kept.splice(at, 1);
      kept.push(lesson); changed = true;
    }
    fill = null;
    if (changed) savePreferences({ aiLessons:kept.slice(-MAX_LESSONS) });
  }, true);
  document.getElementById('expense-form')?.addEventListener('reset', () => { fill = null; });
})();
