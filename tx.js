// Transactions as a calendar: pick a month, press a day and read everything that happened on it.
// It only draws. The sums, the currencies and what counts as spending come from features.js and app.js.
(() => {
  const byId = id => document.getElementById(id), tools = window.buddiTools, board = tools.board;
  const { txDay } = tools;
  const view = byId('transactions-view'), root = byId('daily-board');
  const phone = matchMedia('(max-width:820px)');
  const MONTHS = Array.from({ length:12 }, (_, index) => new Date(2026, index, 1).toLocaleDateString('en-US', { month:'long' }));
  let folded = false; // on a phone, a pressed day leaves only its week on show

  /* ---------- Drawn by hand ---------- */
  const svg = (box, body, extra = '') => '<svg viewBox="' + box + '" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ' + extra + '>' + body + '</svg>';
  const stretch = (path, style) => '<svg class="' + style + '" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="' + path + '"/></svg>';
  const BOX = stretch('M3 5C30 2 68 5 97 3C98.5 28 97 66 98 95C70 98 32 95 2 97C1 70 2.5 34 3 5Z', 'tx-edge');
  const WIDE = stretch('M.6 5C30 2 68 5 99.6 3C99.9 28 99.2 66 99.5 95C70 98 32 95 .3 97C.1 70 .5 34 .6 5Z', 'tx-edge');
  const PICKED = stretch('M4 6C30 2 68 5 95 4C98 28 96 66 97 94C70 98 32 94 3 97C1.5 70 3 34 4 6Z', 'tx-picked');
  const RING = svg('0 0 40 34', '<path d="M27 4C14 0 3 8 4 18C5 29 20 33 30 28C39 23 38 9 28 5C24 3 19 3 15 5"/>', 'class="tx-ring" stroke-width="1.5"');
  const DOT = '<svg class="tx-dot" viewBox="0 0 26 26" aria-hidden="true"><path d="M13.5 1.3C20 1 25 6.5 24.7 13C24.7 20 19.5 25 12.8 24.7C6 24.8 1 19.5 1.3 12.8C1.2 6.2 6.5 1.2 13.5 1.3Z"/></svg>';
  const CHEVRON = svg('0 0 24 24', '<path d="M5 9C7.5 11.5 9.5 13.6 12 15.5C14.6 13.5 16.8 11.3 19 8.8"/>', 'class="tx-chevron" stroke-width="1.5"');
  const HANDLE = svg('0 0 48 10', '<path d="M4 5.5C14 3.5 30 6.5 44 4.5"/>', 'width="48" height="10" stroke-width="2.4"');
  const PAPER = '<svg class="tx-paper" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="M1 1C30 .4 70 1.5 99 .8C99.6 30 98.8 62 99.2 90L91 99C60 99.6 30 98.6 1.2 99.2C.5 66 1.5 33 1 1Z"/><path class="tx-corner" vector-effect="non-scaling-stroke" d="M99.2 90C96 89.6 93.5 90 91.3 90.3C91 93 91.3 96 91 99"/></svg>' +
    svg('0 0 360 28', Array.from({ length:9 }, (_, index) => { const x = 28 + index * 38; return '<path d="M' + x + ' 22C' + (x - 7) + ' 16 ' + (x - 5) + ' 3 ' + (x + 2) + ' 3C' + (x + 9) + ' 4 ' + (x + 8) + ' 16 ' + (x + 3) + ' 21"/>'; }).join(''), 'class="tx-rings" stroke-width="2.2"');
  const WEEK_LINES = '<svg class="tx-lines" viewBox="0 0 700 100" preserveAspectRatio="none" aria-hidden="true">' + ['M0 1.8C140 .6 245 3 350 1.6S560 2.6 700 1.2', 'M0 98.8C140 97.6 245 99.4 350 98.4S560 99.2 700 98.2'].concat([1, 2, 3, 4, 5, 6].map(x => 'M' + x * 100 + ' 0C' + (x * 100 - 2) + ' 30 ' + (x * 100 + 2.4) + ' 60 ' + x * 100 + ' 100')).map((path, index) => '<path' + (index === 1 ? ' class="tx-floor"' : '') + ' vector-effect="non-scaling-stroke" d="' + path + '"/>').join('') + '</svg>';

  byId('daily-prev').innerHTML = svg('0 0 24 24', '<path d="M15 4.5C12.5 7 10 9.3 7.6 12C10 14.6 12.6 17 15.2 19.6"/>', 'stroke-width="1.5"');
  byId('daily-next').innerHTML = svg('0 0 24 24', '<path d="M9 4.5C11.5 7 14 9.3 16.4 12C14 14.6 11.4 17 8.8 19.6"/>', 'stroke-width="1.5"');
  byId('transaction-filters-toggle').innerHTML = svg('0 0 24 24', '<path d="M3.5 6.2C9 5.8 15 6.4 20.5 6M3.4 12.2C9 11.8 15 12.3 20.6 12M3.6 18.1C9 17.8 15 18.3 20.4 18"/><path fill="var(--hm-paper)" d="M8 3.9C10.6 3.8 10.6 8.3 8 8.2C5.5 8.2 5.5 4 8 3.9ZM16 9.9C18.6 9.8 18.6 14.3 16 14.2C13.5 14.2 13.5 10 16 9.9ZM10 15.9C12.6 15.8 12.6 20.3 10 20.2C7.5 20.2 7.5 16 10 15.9Z"/>', 'stroke-width="1.5"');
  view.querySelector('.tx-search-icon').innerHTML = svg('0 0 24 24', '<path d="M10.5 3.4C15 3.2 17.8 6.6 17.6 10.4C17.5 14.6 14.4 17.4 10.4 17.3C6.2 17.3 3.3 14.3 3.4 10.3C3.4 6.3 6.4 3.5 10.5 3.4M15.7 15.8C17.4 17.5 19 19 20.8 20.7"/>', 'stroke-width="1.5"');
  view.querySelectorAll('#transaction-filters .tx-box').forEach(box => { box.insertAdjacentHTML('afterbegin', WIDE); if (box.querySelector('select')) box.insertAdjacentHTML('beforeend', CHEVRON); });
  byId('tx-months').innerHTML = MONTHS.map((name, index) => '<button type="button" class="tx-month" data-tx-month="' + String(index + 1).padStart(2, '0') + '" aria-label="' + name + '">' + BOX + DOT + '<span class="tx-long">' + name.slice(0, 3) + '</span><span class="tx-letter">' + name[0] + '</span></button>').join('');

  /* ---------- What happened on each day ---------- */
  const spentLabel = value => (value > 0 ? '−' : value < 0 ? '+' : '') + money(Math.abs(value), board.currency);
  const plain = value => new Intl.NumberFormat('en-US', { minimumFractionDigits:2, maximumFractionDigits:2 }).format(Math.abs(value));
  const brief = value => { const amount = Math.abs(value); return amount < 1 ? '<1' : amount < 10000 ? Math.round(amount).toLocaleString('en-US') : new Intl.NumberFormat('en-US', { notation:'compact', maximumFractionDigits:1 }).format(amount); };
  const figure = (sign, value, tone, lead = '') => '<span class="' + tone + '"><span class="tx-long">' + lead + sign + plain(value) + '</span><span class="tx-letter">' + sign + brief(value) + '</span></span>';
  const draftsOn = day => (window.buddiDrafts || []).filter(draft => draft.date === day);
  const inCurrency = (item, amount) => board.convert.value(item, amount) || 0;
  let days = new Map();
  function readMonth() {
    days = new Map();
    const at = day => { if (!days.has(day)) days.set(day, { rows:[], expected:[], drafts:[] }); return days.get(day); };
    for (const tx of state.transactions) if (tools.inBoard(tx) && txDay(tx).startsWith(board.month)) at(txDay(tx)).rows.push(tx);
    for (const item of tools.projectionsFor(board.month)) if (tools.inBoard(item)) at(item.date).expected.push(item);
    for (const draft of window.buddiDrafts || []) if ((draft.date || '').startsWith(board.month)) at(draft.date).drafts.push(draft);
  }
  const repaidOn = rows => rows.reduce((sum, tx) => sum + (tx.kind === 'settlement_received' && tx.status !== 'draft' ? inCurrency(tx, Number(tx.amount) || 0) : 0), 0);

  function cellMarkup(day, today) {
    const item = days.get(day) || { rows:[], expected:[], drafts:[] }, totals = tools.dayTotals(item.rows), repaid = repaidOn(item.rows);
    const due = item.expected.reduce((sum, row) => sum + inCurrency(row, row.amount), 0);
    const icons = [...new Set(item.rows.map(transactionIcon).concat(item.drafts.length ? ['pencil'] : []))], later = icons.length ? [] : [...new Set(item.expected.map(row => transactionIcon({ kind:'personal_expense', title:row.title, category:row.category })))];
    const spent = Math.abs(totals.expense) > 0.004, number = Number(day.slice(8)), count = item.rows.length + item.drafts.length;
    const words = [new Date(day + 'T12:00:00').toLocaleDateString('en-US', { weekday:'long', month:'long', day:'numeric' }), count + (count === 1 ? ' movement' : ' movements'), spent ? (totals.expense > 0 ? 'spent ' : 'refunded ') + money(Math.abs(totals.expense), board.currency) : '', totals.income ? 'received ' + money(totals.income, board.currency) : '', due ? 'expected ' + money(due, board.currency) : ''].filter(Boolean).join(', ');
    return '<button type="button" class="tx-cell' + (day > today ? ' is-later' : '') + '" data-tx-day="' + day + '" aria-label="' + esc(words) + '">' + PICKED + '<span class="tx-number">' + (day === today ? RING : '') + number + '</span>' +
      '<span class="tx-icons' + (later.length ? ' is-expected' : '') + '">' + icons.concat(later).slice(0, 3).map(name => icon(name)).join('') + '</span>' +
      (totals.income ? figure('+', totals.income, 'tx-in') : '') + (spent ? figure(totals.expense > 0 ? '−' : '+', totals.expense, totals.expense > 0 ? 'tx-out' : 'tx-in') : '') + (repaid ? figure('+', repaid, 'tx-in tx-extra') : '') + (due ? figure('', due, 'tx-due', 'due ') : '') + '</button>';
  }

  function sheetMarkup() {
    const day = board.selectedDay, item = days.get(day) || { rows:[], expected:[], drafts:[] }, totals = tools.dayTotals(item.rows), date = new Date(day + 'T12:00:00');
    const onlyIn = totals.income > 0 && Math.abs(totals.expense) < 0.005, back = totals.expense < 0;
    const rows = item.rows.map(tx => { const row = rowMarkup(tx, true); return tx.status === 'draft' ? row.replace(/<\/div><\/div>$/, '<button type="button" class="hm-pill" data-edit-transaction="' + esc(tx.id) + '">Finish</button></div></div>') : row; }).join('');
    const drafts = item.drafts.map((draft, index) => '<div class="transaction-row is-draft"><span class="transaction-icon">' + icon('pencil') + '</span><div class="transaction-info"><strong>' + esc(draft.title) + '</strong><small>Draft · Not counted yet</small></div><div class="transaction-meta"><button type="button" class="hm-pill" data-tx-draft="' + index + '">Finish</button></div></div>').join('');
    return '<header><h3><span class="tx-weekday">' + date.toLocaleDateString('en-US', { weekday:'long' }) + '</span><span class="tx-weekday-short">' + date.toLocaleDateString('en-US', { weekday:'short' }) + ', </span>' + date.toLocaleDateString('en-US', { month:'long', day:'numeric' }) + '</h3><div><small>' + (onlyIn ? 'In' : back ? 'Refunded' : 'Total spent') + '</small><b class="' + (onlyIn || back ? 'tx-in' : totals.expense > 0 ? 'tx-out' : '') + '">' + (onlyIn ? '+' + money(totals.income, board.currency) : spentLabel(totals.expense)) + '</b></div></header>' +
      (rows || drafts || item.expected.length ? '<div class="transaction-list">' + rows + drafts + item.expected.map(tools.projectedRowMarkup).join('') + '</div><button type="button" class="tx-more hidden" tabindex="-1" aria-hidden="true"></button>' : '<p class="tx-nothing">No transactions this day.</p>');
  }
  function drawSheet() { const sheet = byId('tx-sheet'); if (!sheet) return; sheet.innerHTML = sheetMarkup(); drawIcons(sheet); const list = sheet.querySelector('.transaction-list'); if (list) { list.addEventListener('scroll', countHidden, { passive:true }); countHidden(); } }
  // What does not fit in the sheet slides inside it, and a line at the foot says how much is left.
  function countHidden() {
    const list = root.querySelector('#tx-sheet .transaction-list'), more = root.querySelector('.tx-more');
    if (!list || !more || phone.matches) return;
    more.classList.add('hidden');
    const long = list.scrollHeight - list.clientHeight > 8;
    more.classList.toggle('hidden', !long); list.tabIndex = long ? 0 : -1;
    const foot = list.getBoundingClientRect().bottom, left = [...list.children].filter(row => row.getBoundingClientRect().bottom > foot + 12).length;
    more.textContent = left ? left + ' more ↓' : 'Back to the top ↑'; more.dataset.up = left ? '' : 'yes';
  }
  addEventListener('resize', countHidden);

  // Showing a day changes classes only, so the weeks can slide closed on a phone.
  function showDay() {
    const box = root.querySelector('.tx-board');
    if (!box) return;
    const tight = phone.matches, close = tight && folded;
    box.classList.toggle('is-folded', close);
    root.querySelectorAll('.tx-week').forEach(week => week.classList.toggle('is-closed', close && !week.querySelector('[data-tx-day="' + board.selectedDay + '"]')));
    root.querySelectorAll('.tx-cell').forEach(cell => { const on = cell.dataset.txDay === board.selectedDay && (!tight || folded); cell.classList.toggle('is-picked', on); cell.setAttribute('aria-pressed', String(on)); cell.tabIndex = cell.closest('.is-closed') ? -1 : 0; });
    drawSheet();
  }

  function monthMarkup() {
    const [year, month] = board.month.split('-').map(Number), today = tools.localIso();
    const before = (new Date(year, month - 1, 1).getDay() + 6) % 7, total = new Date(year, month, 0).getDate(); // Monday first
    const cells = Array.from({ length:before }, () => '<span></span>').concat(Array.from({ length:total }, (_, index) => cellMarkup(board.month + '-' + String(index + 1).padStart(2, '0'), today)));
    const weeks = Array.from({ length:Math.ceil(cells.length / 7) }, (_, index) => '<div class="tx-week"><div>' + WEEK_LINES + cells.slice(index * 7, index * 7 + 7).join('') + '</div></div>').join('');
    const expected = [...days.values()].flatMap(item => item.expected), sums = new Map();
    for (const item of expected) sums.set(item.currency, (sums.get(item.currency) || 0) + item.amount);
    const notes = [expected.length ? expected.length + ' expected, about ' + [...sums].map(([code, amount]) => money(amount, code)).join(' + ') + '. Not counted until you tap Add.' : '', board.convert.note()].filter(Boolean).join(' ');
    return '<div class="tx-board"><div><div class="tx-weekdays" aria-hidden="true">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(name => '<span>' + name[0] + '<i>' + name.slice(1) + '</i></span>').join('') + '</div>' + weeks + '</div>' +
      '<section class="tx-day" aria-live="polite" aria-label="The day"><button type="button" class="tx-handle" aria-label="Show the whole month">' + HANDLE + '</button>' + PAPER + '<div id="tx-sheet"></div></section>' +
      '<div class="tx-legend"><span class="tx-out">− Expense</span><span class="tx-in">+ Money in</span>' + (expected.length ? '<span>Gray: expected, not paid yet</span>' : '') + (notes ? '<small>' + esc(notes) + '</small>' : '') + '</div>' + '</div>';
  }

  /* ---------- The whole year ---------- */
  // "A little" and "a lot" depend on the person and the currency, so the steps come from their own days.
  const round = value => { const step = 10 ** Math.floor(Math.log10(Math.max(1, value))); return Math.max(1, Math.round(value / step) * step); };
  function yearMarkup(rows, year) {
    const today = tools.localIso(), byDay = new Map();
    for (const tx of rows) { const day = txDay(tx); if (!byDay.has(day)) byDay.set(day, []); byDay.get(day).push(tx); }
    const spent = new Map([...byDay].map(([day, list]) => [day, tools.dayTotals(list).expense])), sorted = [...spent.values()].filter(value => value > 0.004).sort((a, b) => a - b);
    const low = round(sorted[Math.floor(sorted.length * .4)] || 40), high = Math.max(low * 2, round(sorted[Math.floor(sorted.length * .8)] || 100));
    const level = value => !(value > 0.004) ? 0 : value < low ? 1 : value <= high ? 2 : 3, size = [3.5, 7.5, 9, 10.5];
    const months = MONTHS.map((name, index) => {
      const key = year + '-' + String(index + 1).padStart(2, '0'), before = (new Date(Number(year), index, 1).getDay() + 6) % 7, total = new Date(Number(year), index + 1, 0).getDate();
      let dots = '', sum = 0;
      for (let number = 1; number <= total; number++) {
        const day = key + '-' + String(number).padStart(2, '0'), place = before + number - 1, x = 14 + place % 7 * 26, y = 14 + Math.floor(place / 7) * 24, value = spent.get(day) || 0, later = day > today && !value, step = level(value);
        sum += value;
        dots += '<ellipse class="' + (later ? 'is-later' : 'heat-' + step) + '" transform="rotate(' + number * 37 % 180 + ' ' + x + ' ' + y + ')" cx="' + x + '" cy="' + y + '" rx="' + (size[step] * 1.06).toFixed(1) + '" ry="' + (size[step] * .93).toFixed(1) + '"/>';
        if (day === today) dots += '<path class="tx-now" d="M' + (x + 6) + ' ' + (y - 12) + 'C' + (x - 8) + ' ' + (y - 15) + ' ' + (x - 15) + ' ' + (y - 3) + ' ' + (x - 12) + ' ' + (y + 5) + 'C' + (x - 7) + ' ' + (y + 15) + ' ' + (x + 9) + ' ' + (y + 14) + ' ' + (x + 13) + ' ' + (y + 4) + 'C' + (x + 15) + ' ' + (y - 5) + ' ' + (x + 10) + ' ' + (y - 11) + ' ' + (x + 2) + ' ' + (y - 13) + '"/>';
      }
      return '<button type="button" class="tx-mini" data-tx-month="' + key.slice(5) + '" aria-label="Open ' + name + ', spent ' + esc(money(sum, board.currency)) + '"><span><span class="tx-long">' + name + '</span><span class="tx-letter">' + name.slice(0, 3) + '</span><b><span class="tx-long">' + money(Math.round(sum), board.currency).replace(/\.00$/, '') + '</span><span class="tx-letter">' + (sum ? brief(sum) : '0') + '</span></b></span><svg viewBox="0 0 184 150" aria-hidden="true">' + dots + '</svg></button>';
    }).join('');
    const short = value => money(value, board.currency).replace(/\.00$/, '');
    return '<div class="tx-all-year">' + months + '</div><div class="tx-legend">' + ['No spending', 'Under ' + short(low), short(low) + ' to ' + short(high), 'Over ' + short(high)].map((text, step) => '<span><svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><circle class="heat-' + step + '" cx="11" cy="11" r="' + size[step] + '"/></svg>' + text + '</span>').join('') + (board.convert.note() ? '<small>' + esc(board.convert.note()) + '</small>' : '') + '</div>';
  }

  /* ---------- Draw ---------- */
  const yearMenu = byId('tx-year-menu'), yearButton = byId('tx-year');
  const openYears = open => { yearMenu.classList.toggle('hidden', !open); if (board.unit === 'year') yearButton.setAttribute('aria-expanded', String(open)); else yearButton.removeAttribute('aria-expanded'); };
  let shownMonth = '';
  function draw() {
    const isYear = board.unit === 'year', year = board.month.slice(0, 4), today = tools.localIso(), period = isYear ? year : board.month;
    const rows = state.transactions.filter(tx => tools.inBoard(tx) && txDay(tx).startsWith(period)), totals = tools.dayTotals(rows), left = totals.income - totals.expense;
    byId('daily-month-label').innerHTML = isYear ? 'All of ' + year : esc(MONTHS[Number(board.month.slice(5)) - 1]);
    byId('daily-today').classList.toggle('hidden', period === today.slice(0, period.length));
    const total = (label, sign, value, tone) => '<span>' + label + ' <b class="' + tone + '"><span class="tx-long">' + sign + money(Math.abs(value), board.currency) + '</span><span class="tx-letter">' + sign + (Math.abs(value) < 0.005 ? '0' : brief(value)) + '</span></b></span>';
    byId('daily-totals').innerHTML = total('In', totals.income ? '+' : '', totals.income, 'tx-in') + total('Out', totals.expense > 0 ? '−' : totals.expense < 0 ? '+' : '', totals.expense, 'tx-out') + total(left < 0 ? 'Short' : 'Left', '', left, '') + '<span class="tx-letter">' + esc(board.currency) + '</span>';
    yearButton.innerHTML = BOX + '<span>' + year + '</span>' + (isYear ? CHEVRON : '');
    yearButton.setAttribute('aria-label', isYear ? year + '. Choose another year' : 'See all of ' + year);
    yearButton.classList.toggle('is-on', isYear);
    openYears(false);
    const years = [...new Set(state.transactions.map(tx => txDay(tx).slice(0, 4)).concat(today.slice(0, 4), year))].filter(Boolean).sort().reverse();
    yearMenu.innerHTML = BOX + '<div>' + years.map(value => '<button type="button" data-tx-year="' + value + '"' + (value === year ? ' aria-current="true"' : '') + '>' + value + '</button>').join('') + '</div>';
    byId('tx-months').querySelectorAll('button').forEach(button => { const on = !isYear && button.dataset.txMonth === board.month.slice(5); button.classList.toggle('is-on', on); button.setAttribute('aria-pressed', String(on)); });
    if (isYear) { root.innerHTML = yearMarkup(rows, year); shownMonth = ''; return; }
    readMonth();
    if (shownMonth !== board.month) { folded = false; shownMonth = board.month; }
    // A month opens on today, or on its first day with something in it.
    if (!board.selectedDay.startsWith(board.month)) board.selectedDay = today.startsWith(board.month) ? today : [...days.keys()].sort()[0] || board.month + '-01';
    root.innerHTML = monthMarkup();
    showDay();
  }
  window.buddiCalendar = { draw, refresh:() => { if (state.user) tools.renderDailyBoard(); } };

  /* ---------- Press and slide ---------- */
  const openPeriod = (month, unit) => { board.month = month; savePreferences({ boardUnit:unit }); tools.renderDailyBoard(); };
  const fold = value => { folded = value; showDay(); if (value) window.scrollTo({ top:0, behavior:'smooth' }); };
  view.addEventListener('click', event => {
    const month = event.target.closest('[data-tx-month]'), year = event.target.closest('[data-tx-year]'), day = event.target.closest('[data-tx-day]'), draft = event.target.closest('[data-tx-draft]');
    if ((month || year || event.target.closest('#tx-year')) && view.classList.contains('is-searching')) byId('clear-transaction-filters').click();
    if (month) { board.selectedDay = ''; openPeriod(board.month.slice(0, 4) + '-' + month.dataset.txMonth, 'month'); }
    else if (year) openPeriod(year.dataset.txYear + board.month.slice(4), 'year');
    else if (event.target.closest('#tx-year')) { if (board.unit === 'year') openYears(yearMenu.classList.contains('hidden')); else openPeriod(board.month, 'year'); }
    else if (day) { const same = board.selectedDay === day.dataset.txDay; board.selectedDay = day.dataset.txDay; if (phone.matches) fold(!(same && folded)); else showDay(); }
    else if (draft) draftsOn(board.selectedDay)[Number(draft.dataset.txDraft)]?.open();
    else if (event.target.closest('.tx-handle')) fold(false);
    else if (event.target.closest('.tx-more')) { const list = root.querySelector('#tx-sheet .transaction-list'); list.scrollTo({ top:event.target.dataset.up ? 0 : list.scrollTop + list.clientHeight - 40, behavior:'smooth' }); }
    if (!event.target.closest('.tx-year')) openYears(false);
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !yearMenu.classList.contains('hidden')) { openYears(false); yearButton.focus(); } });
  phone.addEventListener('change', showDay);

  const filters = byId('transaction-filters'), toggle = byId('transaction-filters-toggle');
  const showFilters = open => { filters.classList.toggle('hidden', !open); toggle.setAttribute('aria-expanded', String(open)); };
  // A slide that starts on "area" and goes far enough down or up.
  const slide = (area, down, up) => { let from = null; area.addEventListener('pointerdown', event => { from = event.clientY; }); addEventListener('pointerup', event => { if (from === null) return; const far = event.clientY - from; from = null; if (far > 24) down(); else if (far < -24) up(); }); addEventListener('pointercancel', () => { from = null; }); };
  slide(byId('tx-bar'), () => showFilters(true), () => showFilters(false));
  root.addEventListener('pointerdown', event => { const handle = event.target.closest('.tx-handle'); if (!handle) return; const from = event.clientY; addEventListener('pointerup', up => { if (up.clientY - from > 24) fold(false); }, { once:true }); });

  /* ---------- Search and filters: the matches take the place of the calendar ---------- */
  const category = byId('filter-category');
  const baseTransactions = renderTransactions;
  renderTransactions = function () {
    const before = category.value, names = [...new Set(state.transactions.map(tx => tx.category || 'Uncategorized'))].sort((a, b) => a.localeCompare(b));
    category.innerHTML = '<option value="all">All categories</option>' + names.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('');
    category.value = names.includes(before) ? before : 'all';
    const result = baseTransactions.apply(this, arguments);
    view.classList.toggle('is-searching', txFiltersActive());
    return result;
  };

  /* ---------- The bell and the Add button follow the page ---------- */
  const shared = [byId('news-open'), byId('hm-add').parentElement];
  // Headings that are drawn again and again (an account) are left out, or they would erase the bell.
  const bars = { overview:byId('hm-bar'), transactions:byId('tx-bar') };
  document.querySelectorAll('.page>.page-heading').forEach(heading => heading.classList.add('hm-bar'));
  for (const name of ['statistics', 'accounts', 'budgets', 'shared', 'trips', 'settings', 'chat']) bars[name] = document.querySelector('#' + name + '-view>.page-heading');
  const baseSetView = setView;
  setView = function (name) {
    const result = baseSetView.apply(this, arguments);
    if (bars[name]) bars[name].append(...shared);
    if (name !== 'transactions') { folded = false; openYears(false); }
    return result;
  };
  drawIcons(view);
  if (state.user) { renderTransactions(); tools.renderDailyBoard(); }
})();
