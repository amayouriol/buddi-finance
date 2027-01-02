// Buddi dashboard: every part filters the others, like a spreadsheet dashboard.
// Read-only over the ledger already loaded by app.js. It never changes a record, an account or a balance.
// Filters last until the page is closed. The period, the currency and "Your charts" are kept in the preferences.
(() => {
  const { TOGETHER, localIso, monthShift, monthsBetween, shortMonth, monthTitle, fullDate, converter, balanceRate, exchangeRecords, exchangesToCheck, likelyRate, subscriptionName, knownSubscriptions, plain, hasWord, askedPeriod, categoryWords, spokenThings, fillerWords, intentWords, readWithAi } = window.buddiTools;
  const byId = id => document.getElementById(id);
  const view = byId('statistics-view'), tip = byId('dash-tip');
  const dash = { measure:'spend', cats:new Set(), details:new Map(), month:'', text:'', open:new Set(), allCats:false, allDetails:false, ago:false, at:null };
  let chart = null; // the main chart as it was drawn, to scale it again while it scrolls
  const builder = { open:false, draft:null, note:'', busy:false, editing:null };
  const MAX_CHARTS = 8;
  const sum = (rows, value) => rows.reduce((total, row) => total + value(row), 0);
  const signed = (value, currency) => (value < -0.004 ? '−' : '') + money(Math.abs(value), currency);
  const short = value => (value < 0 ? '−' : '') + new Intl.NumberFormat('en-US', { notation:'compact', maximumSignificantDigits:3 }).format(Math.abs(value));
  const percent = value => value > 0 && value < 0.01 ? 'under 1%' : Math.round(value * 100) + '%';
  const times = (count, word = 'record') => count.toLocaleString('en-US') + ' ' + word + (count === 1 ? '' : 's');
  const tipOf = (...lines) => ' data-tip="' + esc(lines.filter(Boolean).join('|')) + '"';
  const optionList = (options, chosen) => options.map(([value, label]) => '<option value="' + esc(value) + '"' + (value === chosen ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
  const empty = text => '<div class="empty-state">' + text + '</div>';

  /* ---------- Periods and currency ---------- */
  function firstMonth() {
    let first = localIso().slice(0, 7);
    for (const tx of state.transactions) if (tx.status !== 'draft' && monthKey(tx.date) < first) first = monthKey(tx.date);
    return first;
  }
  function periodOptions(extra) {
    const now = Number(localIso().slice(0, 4)), years = [];
    for (let year = now; year >= Number(firstMonth().slice(0, 4)); year--) years.push(['y' + year, String(year)]);
    const list = [['1', 'This month'], ['last', 'Last month'], ['3', 'Last 3 months'], ['6', 'Last 6 months'], ['12', 'Last 12 months'], ['all', 'All time'], ...years];
    if (extra?.startsWith('r:')) { const [, from, to] = extra.split(':'); list.unshift([extra, (from > '1900' ? fullDate(from) : 'Start') + ' – ' + fullDate(to)]); }
    return list;
  }
  // from and to are days. Months are the ones to draw, also those with nothing in them.
  function rangeOf(period) {
    const now = localIso().slice(0, 7), first = firstMonth();
    let from = monthShift(now, -11), to = now;
    if (period?.startsWith('r:')) {
      const [, start, end] = period.split(':'), low = start.slice(0, 7) < first ? first : start.slice(0, 7);
      return { from:start, to:end, months:low <= end.slice(0, 7) ? monthsBetween(low, end.slice(0, 7)) : [end.slice(0, 7)] };
    }
    if (period === 'last') from = to = monthShift(now, -1);
    else if (period === 'all') from = first;
    else if (/^y\d{4}$/.test(period)) { from = period.slice(1) + '-01'; to = period.slice(1) === now.slice(0, 4) ? now : period.slice(1) + '-12'; }
    else if (Number(period) > 0) from = monthShift(now, 1 - Number(period));
    return { from:from + '-01', to:to + '-31', months:monthsBetween(from, to) };
  }
  // The same number of months just before. A period that is still running is compared up to the same day.
  function rangeBefore(range) {
    const today = localIso(), count = range.months.length, running = today >= range.from && today <= range.to, last = range.months[count - 1];
    const back = dash.ago ? 12 : count;
    return { from:monthShift(range.months[0], -back) + '-01', to:monthShift(last, -back) + '-' + (running ? today.slice(8, 10) : '31'), until:running ? today : range.to };
  }
  const beforeName = () => dash.ago ? 'a year before' : 'the period before';
  function currencyOptions() {
    const list = [...new Set(state.transactions.map(tx => tx.currency).concat(state.accounts.map(account => account.currency)))].filter(Boolean).sort(mainFirst);
    if (!list.length) list.push(state.mainCurrency);
    return (list.includes('USD') && list.includes('PEN') ? [[TOGETHER, 'Together, in ' + state.mainCurrency]] : []).concat(list.map(currency => [currency, 'Only ' + currency]));
  }
  function currencyNow() {
    const options = currencyOptions().map(([value]) => value), choice = options.includes(state.prefs.trendCurrency) ? state.prefs.trendCurrency : options[0];
    return { choice, together:choice === TOGETHER, current:choice === TOGETHER ? state.mainCurrency : choice };
  }
  const periodNow = () => periodOptions().some(([value]) => value === state.prefs.trendMonths) ? state.prefs.trendMonths : '12';

  /* ---------- What a record is about: category, and inside it the kind of thing or the note ---------- */
  const categoryOf = tx => tx.category || 'Uncategorized';
  const noteKey = tx => subscriptionName(tx.title) || plain(tx.title) || 'no note';
  let noteNames = new Map();
  function nameNotes() {
    const counts = new Map();
    for (const tx of state.transactions) {
      const key = noteKey(tx), names = counts.get(key) || new Map(), name = String(tx.title || '').trim() || 'No note';
      names.set(name, (names.get(name) || 0) + 1); counts.set(key, names);
    }
    noteNames = new Map([...counts].map(([key, names]) => [key, [...names].sort((a, b) => b[1] - a[1])[0][0]]));
  }
  // "Uber" and "Lyft" are both Taxi. When the kind says no more than the category, the note itself is used.
  function detailOf(tx) {
    const type = transactionType(tx), kind = EXPENSE_TYPES[type];
    // A guessed kind is named only when it belongs to the category the person chose. Otherwise their own note says more.
    const belongs = kind && (plain(kind.category) === plain(tx.category) || (CATEGORY_DETAILS[iconText(tx.category)] || []).includes(type) || fixedNameType(iconText(tx.title)) === type);
    if (belongs && type !== 'other' && type !== categoryType(tx.category) && plain(kind.label) !== plain(tx.category)) return kind.label;
    return noteNames.get(noteKey(tx)) || tx.title || 'No note';
  }
  // One row for each record that is spending ('e') or income ('i'), already in the currency of the page.
  function factsFor({ together, current }, convert = converter(current)) {
    const list = [];
    for (const tx of state.transactions) {
      if (tx.status === 'draft' || (!together && tx.currency !== current)) continue;
      const income = personalIncome(tx), spend = personalSpend(tx);
      if (!income && !spend) continue;
      const value = convert.value(tx, income || spend);
      if (value === null) continue;
      const cat = categoryOf(tx), detail = detailOf(tx);
      list.push({ tx, type:income ? 'i' : 'e', day:String(tx.date).slice(0, 10), month:monthKey(tx.date), cat, detail, key:cat + '|' + detail, value });
    }
    return list;
  }
  // Every movement of money for the cash flow, with its sign. Income and spending are the same as in the rest of the page: your part.
  // What friends and loans move has its own place, because it is neither income nor spending. Moving money between accounts, exchanges and corrections stay out.
  const FINANCIAL = /\b(interest|interes|intereses|bank|banco|bancos|dividends?|dividendos?|investments?|inversion|inversiones|rendimientos?|yield)\b/;
  const FINANCIAL_COST = /^(fees?|itf|comision(es)?|commissions?|interest|interes(es)?)\b/;
  // Fixed is what comes back every month for about the same: rent, bills and subscriptions, and a salary or a scholarship. The person can move any line, and that wins.
  const FIXED_NOTE = /\b(rent|renta|alquiler|housing|mortgage|hipoteca|insurance|seguro)\b/, FIXED_BILL = /\b(electricity|electric|luz|enel|pge|water|agua|sedapal|ebmud|gas|internet|wifi|phone|celular|telefono)\b/;
  const FIXED_PAY = /\b(salary|salario|sueldo|wages?|payroll|scholarship|beca|stipend|pension)\b/, EXTRA_PAY = /\b(bonus|bono|gratificacion|cts|commission|comision)\b/;
  const groupKey = (sec, cat, detail) => [sec, plain(cat), plain(detail)].join('|');
  function fixedOrNot(sec, tx, cat, detail) {
    const own = state.prefs.flowGroups || {}, title = iconText(tx.title), name = iconText(cat);
    // A choice for the whole category does not cover a bonus or a commission, but a choice for that exact line still wins.
    const chosen = own[groupKey(sec, cat, detail)] || (sec === 'in' && EXTRA_PAY.test(title) ? '' : own[groupKey(sec, cat, '')]);
    if (chosen) return chosen;
    if (sec === 'in') return (FIXED_PAY.test(name) || FIXED_PAY.test(title)) && !EXTRA_PAY.test(title) ? 'fixed' : 'variable';
    return FIXED_NOTE.test(title) || knownSubscriptions.test(title) || (['utilities', 'house', 'mobile'].includes(name) && FIXED_BILL.test(title)) ? 'fixed' : 'variable';
  }
  function flowRows({ together, current }, convert = converter(current)) {
    const list = [];
    for (const tx of state.transactions) {
      if (tx.status === 'draft' || (!together && tx.currency !== current)) continue;
      const day = String(tx.date).slice(0, 10), cat = categoryOf(tx);
      const add = (sec, line, detail, amount, group = '') => {
        const value = convert.value(tx, amount);
        if (value) list.push({ tx, sec, group, own:cat, cat:line, detail, key:line + '|' + detail, day, month:monthKey(tx.date), value, raw:amount });
      };
      const spend = personalSpend(tx);
      if (tx.kind === 'income') {
        const detail = detailOf(tx);
        if (FINANCIAL.test(iconText(tx.category)) || (iconText(tx.category) === 'other income' && FINANCIAL.test(iconText(tx.title)))) add('fin', detail, detail, tx.amount, 'earned'); else add('in', cat, detail, tx.amount, fixedOrNot('in', tx, cat, detail));
      } else if (spend) {
        const detail = detailOf(tx), cost = FINANCIAL.test(iconText(tx.category)) || (iconText(tx.category) === 'other expense' && FINANCIAL_COST.test(iconText(tx.title)));
        if (cost) add('fin', detail, detail, -spend, 'paid'); else add('out', cat, detail, -spend, fixedOrNot('out', tx, cat, detail));
      }
      if (tx.kind === 'shared') {
        if (tx.payerMemberId) add('friends', 'Friends paid for you', tx.payerName, tx.mine);
        else for (const split of tx.splits) add('friends', 'You paid for friends', memberFor(split.group_member_id)?.display_name || 'No name', -Number(split.share_amount));
      } else if (tx.kind === 'shared_receivable') add('friends', 'You paid for friends', tx.counterpartyName || 'No name', -tx.amount);
      else if (tx.kind === 'settlement_received') add('friends', 'Friends paid you back', tx.counterpartyName || 'No name', tx.amount);
      else if (tx.kind === 'settlement_paid') add('friends', 'You paid friends back', tx.counterpartyName || 'No name', -tx.amount);
      else if (tx.kind === 'balance_adjustment' && tx.category === 'Loan') add('fin', tx.title || 'Loan', tx.title || 'Loan', tx.adjustmentDirection === 'increase' ? tx.amount : -tx.amount, 'loans');
    }
    return list;
  }
  const within = (rows, range) => rows.filter(row => row.day >= range.from && row.day <= range.to);
  function groupBy(rows, keyOf, nameOf = keyOf) {
    const map = new Map();
    for (const row of rows) {
      const key = keyOf(row), item = map.get(key) || { key, name:nameOf(row), total:0, count:0, rows:[] };
      item.total += row.value; item.count++; item.rows.push(row); map.set(key, item);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }

  /* ---------- Drawing ---------- */
  const widthOf = (node, fallback) => Math.max(260, Math.round(node?.clientWidth || fallback));
  function niceStep(span, parts) {
    const raw = span / parts, power = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 2.5, 5, 10].map(size => size * power).find(size => size >= raw * 0.999);
  }
  // rows: { key, label, title, bars:[{ value, cls, name }], now, off }. attr names what a press filters.
  function columns(rows, { W, H, current, attr = '', average = null, plainNumber = false, name = 'Chart', fit = null, ticks = null }) {
    const tell = value => plainNumber ? value.toLocaleString('en-US') : signed(value, current);
    const many = rows[0].bars.length, slotAt = left => (W - left - 4) / rows.length;
    const labels = many === 1 && slotAt(4) >= 34, left = labels || ticks ? 4 : 42, slot = slotAt(left), top = 20, bottom = 24;
    const all = (fit || rows).flatMap(row => row.bars.map(bar => bar.value)), high = Math.max(0, ...all), low = Math.min(0, ...all);
    const lowRoom = low < 0 && labels ? 14 : 0, plotH = H - top - bottom - lowRoom, scale = plotH / Math.max(0.01, high - low), y = value => top + (high - value) * scale;
    let grid = '';
    if (!labels && high - low > 0) { const step = niceStep(high - low, 4); for (let value = Math.ceil(low / step) * step; value <= high + step * 0.001; value += step) { grid += '<line x1="' + left + '" x2="' + W + '" y1="' + y(value) + '" y2="' + y(value) + '" class="trend-grid"/>'; if (ticks) ticks.push([y(value), short(value)]); else grid += '<text x="' + (left - 6) + '" y="' + (y(value) + 4) + '" class="dash-tick">' + short(value) + '</text>'; } }
    const wide = Math.min(many > 1 ? 18 : 40, slot * (many > 1 ? 0.36 : 0.66)), every = Math.ceil(30 / slot);
    const body = rows.map((row, index) => {
      const cx = left + slot * index + slot / 2, start = cx - (wide * many + 2 * (many - 1)) / 2;
      const drawn = row.bars.map((bar, at) => {
        if (!bar.value) return '';
        const height = Math.max(1.5, Math.abs(bar.value) * scale), above = bar.value > 0;
        return '<rect x="' + (start + at * (wide + 2)).toFixed(1) + '" y="' + (above ? y(0) - height : y(0)).toFixed(1) + '" width="' + wide.toFixed(1) + '" height="' + height.toFixed(1) + '" rx="' + Math.min(4, wide / 3, height / 2).toFixed(1) + '" class="' + bar.cls + '"/>' +
          (labels ? '<text x="' + cx.toFixed(1) + '" y="' + (above ? y(0) - height - 6 : y(0) + height + 13).toFixed(1) + '" class="saved-value">' + short(bar.value) + '</text>' : '');
      }).join('');
      const words = row.bars.map(bar => (many > 1 ? bar.name + ': ' : '') + tell(bar.value)).concat(row.change || []);
      return '<g class="dash-col' + (row.off ? ' is-off' : '') + (row.out ? ' is-out' : '') + (row.now ? ' is-now' : '') + '"' + (attr ? ' tabindex="0" role="button" aria-pressed="' + Boolean(row.on) + '" data-focus="' + attr + row.key + '" data-' + attr + '="' + esc(row.key) + '" aria-label="' + esc(row.title + ', ' + words.join(', ')) + '"' : '') + tipOf(row.title, ...words) + '>' +
        '<rect x="' + (cx - slot / 2).toFixed(1) + '" y="0" width="' + slot.toFixed(1) + '" height="' + H + '" class="trend-hit"/>' + drawn +
        (index % every === 0 ? '<text x="' + cx.toFixed(1) + '" y="' + (H - 7) + '" class="trend-label">' + esc(row.label) + '</text>' : '') + '</g>';
    }).join('');
    const mean = average !== null && average > 0 ? '<line x1="' + left + '" x2="' + W + '" y1="' + y(average).toFixed(1) + '" y2="' + y(average).toFixed(1) + '" class="dash-average"/>' : '';
    return '<svg class="dash-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="' + (attr ? 'group' : 'img') + '" aria-label="' + esc(name) + '">' + grid + mean + body + '<line x1="' + left + '" x2="' + W + '" y1="' + y(0) + '" y2="' + y(0) + '" class="trend-axis"/></svg>';
  }
  // points: { at (a number), value, label, tip:[lines], sold }. Used for rates, prices and trends.
  function linePlot(points, { W, H, tick, name, zero = false, even = false }) {
    if (even) points = points.map((point, index) => Object.assign({}, point, { at:index })); // one step for each point, so a crowd of dates does not squeeze them to one side
    const left = 50, right = 12, top = 12, bottom = 26, values = points.map(point => point.value);
    let low = zero ? Math.min(0, ...values) : Math.min(...values), high = Math.max(...values);
    if (high - low < Math.max(0.01, Math.abs(high) * 0.02)) { const pad = Math.max(0.02, Math.abs(high) * 0.05); low -= zero ? 0 : pad; high += pad; }
    const step = niceStep(high - low, 4);
    low = Math.floor(low / step) * step; high = Math.ceil(high / step) * step;
    const first = points[0].at, span = points[points.length - 1].at - first || 1;
    const x = at => points.length === 1 ? (left + W - right) / 2 : left + 8 + (at - first) / span * (W - left - right - 16), y = value => top + (high - value) / (high - low) * (H - top - bottom);
    let grid = '';
    for (let value = low; value <= high + step / 2; value += step) grid += '<line x1="' + left + '" x2="' + (W - right) + '" y1="' + y(value).toFixed(1) + '" y2="' + y(value).toFixed(1) + '" class="trend-grid"/><text x="' + (left - 6) + '" y="' + (y(value) + 4).toFixed(1) + '" class="dash-tick">' + tick(value) + '</text>';
    let last = -Infinity;
    points.forEach((point, index) => {
      const at = x(point.at), end = index === points.length - 1 && points.length > 1;
      if (at - last < 64 || (!end && index && W - right - at < 64)) return;
      last = at;
      grid += '<text x="' + at.toFixed(1) + '" y="' + (H - 6) + '" class="trend-label"' + (end ? ' style="text-anchor:end"' : index ? '' : ' style="text-anchor:' + (points.length > 1 ? 'start' : 'middle') + '"') + '>' + esc(point.label) + '</text>';
    });
    const small = points.length > 60;
    return '<svg class="dash-svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="' + esc(name) + '">' + grid +
      (points.length > 1 ? '<polyline class="rate-line" points="' + points.map(point => x(point.at).toFixed(1) + ',' + y(point.value).toFixed(1)).join(' ') + '"/>' : '') +
      points.map(point => '<g class="dash-point" tabindex="0" role="img" aria-label="' + esc(point.tip.join(', ')) + '"' + tipOf(...point.tip) + '><circle class="dash-hit" cx="' + x(point.at).toFixed(1) + '" cy="' + y(point.value).toFixed(1) + '" r="13"/><circle class="rate-dot' + (point.sold ? ' rate-sold' : '') + '" cx="' + x(point.at).toFixed(1) + '" cy="' + y(point.value).toFixed(1) + '" r="' + (small ? 2.5 : 4.5) + '"/></g>').join('') + '</svg>';
  }
  // Ranked rows. With attr they are buttons that filter the page.
  function ranking(items, { current, attr = '', chosen = null, limit = 8, all = false, whole = null, tell = value => money(value, current), more = '', side = () => '' }) {
    const list = items.filter(item => item.total > 0.004), shown = all ? list : list.slice(0, limit), max = Math.max(0.01, ...list.map(item => item.total));
    const tag = attr ? 'button' : 'div';
    return '<div class="dash-rank">' + shown.map(item => {
      const on = Boolean(chosen?.has(item.key)), share = whole ? item.total / whole : 0;
      return '<' + tag + (attr ? ' type="button" aria-pressed="' + on + '" data-focus="' + esc(attr + item.key) + '" data-' + attr + '="' + esc(item.key) + '" data-name="' + esc(item.name) + '"' : '') + ' class="dash-bar' + (chosen?.size && !on ? ' is-off' : '') + (on ? ' is-on' : '') + '">' +
        '<span class="dash-bar-name">' + (item.icon ? icon(item.icon) : '') + '<b>' + esc(item.name) + '</b>' + (side(item) ? '<small>' + esc(side(item)) + '</small>' : '') + '</span><span class="dash-bar-value">' + tell(item.total) + (whole ? '<small>' + percent(share).replace('under ', '&lt;') + '</small>' : '') + '</span><span class="dash-track"><i style="width:' + Math.max(1, item.total / max * 100).toFixed(1) + '%"></i></span></' + tag + '>';
    }).join('') + '</div>' + (more && list.length > limit ? '<button type="button" class="text-link dash-more" data-more="' + more + '">' + (all ? 'Show less' : 'Show all ' + list.length) + '</button>' : '');
  }
  const stats = items => '<div class="trend-stats dash-stats">' + items.map(([label, value]) => '<div><small>' + esc(label) + '</small><b>' + esc(value) + '</b></div>').join('') + '</div>';

  /* ---------- The board: totals, months, categories, details and cash flow ---------- */
  const filtered = () => Boolean(dash.cats.size || dash.details.size || dash.text);
  const textHit = row => !dash.text || plain([row.tx.title, row.cat, row.detail].join(' ')).includes(plain(dash.text));
  const passes = (row, skip = '') => (skip === 'cats' || skip === 'details' || !dash.details.size || dash.details.has(row.key)) && (skip === 'cats' || !dash.cats.size || dash.cats.has(row.cat)) && (skip === 'month' || !dash.month || row.month === dash.month) && textHit(row);
  const whenName = key => key.length === 4 ? key : monthTitle(key);
  function renderFilters() {
    const { choice } = currencyNow();
    byId('dash-period').innerHTML = optionList(periodOptions(), periodNow());
    byId('dash-currency').innerHTML = optionList(currencyOptions(), choice);
    const chips = [...dash.cats].map(name => ['cat', name, name]).concat([...dash.details].map(([key, name]) => ['detail', key, name]), dash.month ? [['month', dash.month, monthTitle(dash.month)]] : [], dash.text ? [['text', '', '“' + dash.text + '”']] : []);
    byId('dash-chips').innerHTML = chips.length ? '<span>Showing only</span>' + chips.map(([kind, key, name]) => '<button type="button" data-unset="' + kind + '" data-key="' + esc(key) + '" aria-label="Remove the filter ' + esc(name) + '">' + esc(name) + ' <span aria-hidden="true">×</span></button>').join('') + '<button type="button" class="text-link" data-unset="all">Clear all</button>' : '';
    if (document.activeElement !== byId('dash-text')) byId('dash-text').value = dash.text;
  }
  function delta(now, before, goodUp) {
    if (!(before > 0.004)) return '';
    const change = (now - before) / before;
    if (Math.abs(change) < 0.005) return '<em>Same as ' + beforeName() + '</em>';
    return '<em class="' + ((change > 0) === goodUp ? 'is-good' : 'is-bad') + '">' + (change > 0 ? '▲ ' : '▼ ') + percent(Math.abs(change)) + ' vs ' + beforeName() + '</em>';
  }
  function tiles(all, range, current) {
    const type = dash.measure === 'income' ? 'i' : 'e', scope = dash.month ? { from:dash.month + '-01', to:dash.month + '-31', months:[dash.month] } : range, before = rangeBefore(scope);
    const matching = all.filter(row => passes(row, 'month')), now = within(matching, scope), upTo = now.filter(row => row.day <= before.until), old = within(matching, before);
    const total = (rows, kind) => sum(rows.filter(row => row.type === kind), row => row.value);
    const tile = (label, value, foot = '', tone = '') => '<article class="dash-tile"><small>' + label + '</small><strong' + (tone ? ' class="' + tone + '"' : '') + '>' + value + '</strong>' + (foot || '<em>&nbsp;</em>') + '</article>';
    const withData = new Set(now.filter(row => row.type === type).map(row => row.month)).size || 1;
    const comparable = periodNow() !== 'all' || Boolean(dash.month);
    const change = (kind, up) => comparable ? delta(total(upTo, kind), total(old, kind), up) : '';
    if (filtered() || type === 'i') {
      const rows = now.filter(row => row.type === type), whole = total(within(all, scope), type), mine = total(now, type);
      return tile(type === 'i' ? 'Received' : 'Spent', signed(mine, current), change(type, type === 'i')) + tile('Average a month', signed(mine / withData, current), '<em>' + times(withData, 'month') + ' with records</em>') +
        tile(type === 'i' ? 'Of all your income' : 'Of all your spending', whole > 0 && mine > 0 ? percent(mine / whole) : '–', '<em>' + money(whole, current) + ' in total</em>') + tile('Records', rows.length.toLocaleString('en-US'), rows.length ? '<em>' + signed(mine / rows.length, current) + ' each, on average</em>' : '');
    }
    const spent = total(now, 'e'), income = total(now, 'i'), saved = income - spent;
    return tile('Spent', signed(spent, current), change('e', false)) + tile('Average a month', signed(spent / withData, current), '<em>' + times(withData, 'month') + ' with records</em>') +
      tile('Income', signed(income, current), change('i', true)) + tile('Saved', signed(saved, current), income > 0 ? '<em>' + (saved < 0 ? 'More went out than came in' : percent(saved / income) + ' of your income') + '</em>' : '', saved < -0.004 ? 'is-bad' : saved > 0.004 ? 'is-good' : '');
  }
  function monthRows(rows, range, measure, history = null) {
    const yearly = !history && range.months.length > 24, size = yearly ? 4 : 7, today = localIso();
    const keys = yearly ? [...new Set(range.months.map(month => month.slice(0, 4)))] : history || range.months, map = new Map(keys.map(key => [key, { i:0, e:0 }]));
    for (const row of rows) { const item = map.get(row.month.slice(0, size)); if (item) item[row.type] += row.value; }
    return { yearly, rows:keys.map((key, index) => {
      const { i, e } = map.get(key), saved = Math.round((i - e) * 100) / 100;
      const bars = measure === 'both' ? [{ value:i, cls:'trend-income', name:'Income' }, { value:e, cls:'trend-spend', name:'Spending' }] : measure === 'saved' ? [{ value:saved, cls:saved < 0 ? 'trend-over' : 'trend-saved' }] : measure === 'income' ? [{ value:i, cls:'trend-income' }] : [{ value:e, cls:'trend-spend' }];
      let change = null;
      if (history && dash.ago && measure !== 'both') {
        const past = monthShift(key, -12), then = map.get(past) || { i:0, e:0 }, old = measure === 'saved' ? Math.round((then.i - then.e) * 100) / 100 : measure === 'income' ? then.i : then.e, value = bars[0].value;
        bars[0].name = monthTitle(key); bars.unshift({ value:old, cls:'trend-ago', name:monthTitle(past) });
        if (old > 0.004) change = [(value >= old ? 'Up ' : 'Down ') + percent(Math.abs(value - old) / old)];
      }
      return { key, label:yearly ? key : key.endsWith('-01') && index ? key.slice(0, 4) : shortMonth(key), title:yearly ? key : monthTitle(key), bars, change, out:Boolean(history) && !range.months.includes(key), now:today.startsWith(key), on:dash.month === key, off:Boolean(dash.month) && dash.month !== key };
    }) };
  }
  // The few things worth opening: what weighs most inside a category, what grew most, and what repeats most.
  function worthALook(rows, old, current, comparable) {
    const out = [], used = new Set(), total = sum(rows, row => Math.max(0, row.value));
    if (total <= 0) return out;
    const details = groupBy(rows, row => row.key, row => row.detail).map(item => Object.assign(item, { cat:item.rows[0].cat })), before = new Map(groupBy(old, row => row.key).map(item => [item.key, item.total]));
    const cats = groupBy(rows, row => row.cat).filter(cat => cat.total >= total * 0.04);
    const heavy = cats.map(cat => ({ cat, item:details.find(item => item.cat === cat.name) })).filter(({ cat, item }) => item && item.count >= 2 && plain(item.name) !== plain(cat.name) && item.total / cat.total >= 0.35 && item.total <= cat.total * 0.97).sort((a, b) => b.item.total - a.item.total);
    for (const { cat, item } of heavy.slice(0, 2)) { used.add(item.key); out.push({ item, title:item.name + ' is ' + percent(item.total / cat.total) + ' of your ' + cat.name, text:money(item.total, current) + ' in ' + times(item.count) + ', about ' + money(item.total / item.count, current) + ' each.' }); }
    const grew = comparable ? details.filter(item => !used.has(item.key) && before.get(item.key) > 0 && item.total - before.get(item.key) >= total * 0.02 && item.total >= before.get(item.key) * 1.2).sort((a, b) => (b.total - before.get(b.key)) - (a.total - before.get(a.key)))[0] : null;
    if (grew) { used.add(grew.key); out.push({ item:grew, title:grew.name + ' went up ' + percent(grew.total / before.get(grew.key) - 1), text:money(grew.total, current) + ', against ' + money(before.get(grew.key), current) + ' ' + (dash.ago ? 'a year before.' : 'in the period before.'), tone:grew.rows[0].type === 'i' ? 'is-good' : 'is-bad' }); }
    const often = details.filter(item => !used.has(item.key) && item.count >= 5 && item.total > 0).sort((a, b) => b.count - a.count)[0];
    if (often) out.push({ item:often, title:'You paid for ' + often.name + ' ' + often.count + ' times', text:money(often.total, current) + ' in total, about ' + money(often.total / often.count, current) + ' each.' });
    return out.slice(0, 3);
  }
  const SECTIONS = [['in', 'Income'], ['out', 'Expenses'], ['fin', 'Financial'], ['friends', 'Friends and Family']];
  const GROUPS = { in:[['fixed', 'Fixed'], ['variable', 'Variable']], out:[['fixed', 'Fixed'], ['variable', 'Variable']], fin:[['earned', 'Financial income'], ['paid', 'Financial expenses'], ['loans', 'Loans']], friends:[['', '']] };
  // What is folded is remembered. At first every block shows its subtotals only, so the table is short.
  const foldedNow = () => new Set(Array.isArray(state.prefs.flowFolded) ? state.prefs.flowFolded : ['in:fixed', 'in:variable', 'out:fixed', 'out:variable', 'fin:earned', 'fin:paid', 'fin:loans', 'friends']);
  const saveFolded = folded => savePreferences({ flowFolded:[...folded] });
  // The cash flow: what came in, what went out, what friends and loans moved, and how it adds up from the first month shown.
  function flowData(rows, range) {
    const yearly = range.months.length > 24, size = yearly ? 4 : 7, keys = yearly ? [...new Set(range.months.map(month => month.slice(0, 4)))] : range.months;
    const line = item => { const cells = new Map(), parts = new Map(); for (const row of item.rows) { const key = row.month.slice(0, size); cells.set(key, (cells.get(key) || 0) + row.value); if (!parts.has(key)) parts.set(key, []); parts.get(key).push(row); } return Object.assign(item, { cells, parts }); };
    const biggest = list => list.sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
    // A category with lines in two places shows its note next to it, and moves note by note.
    const places = new Map();
    for (const row of rows) if (['in', 'out', 'fin'].includes(row.sec)) { const key = (row.value > 0 && row.tx.kind === 'income' ? 'i' : 'e') + row.own; if (!places.has(key)) places.set(key, new Set()); places.get(key).add(row.sec + row.group); }
    const split = row => places.get((row.tx.kind === 'income' ? 'i' : 'e') + row.own)?.size > 1;
    const sections = SECTIONS.map(([id, name]) => {
      const mine = rows.filter(row => row.sec === id);
      const groups = GROUPS[id].map(([group, title]) => {
        const inside = mine.filter(row => row.group === group), lines = biggest(groupBy(inside, row => row.cat).map(line));
        for (const item of lines) {
          Object.assign(item, { id:id + ':' + group + ':' + item.key, group, split:id === 'in' || id === 'out' ? split(item.rows[0]) : true });
          item.more = (id !== 'fin' || group === 'loans') && new Set(item.rows.map(row => row.key)).size > (id === 'friends' ? 0 : 1);
          if (item.split && !item.more && (id === 'in' || id === 'out') && plain(item.rows[0].detail) !== plain(item.key)) item.name = item.key + ' · ' + item.rows[0].detail;
          if (item.more && dash.open.has(item.id)) item.details = biggest(groupBy(item.rows, row => row.key, row => row.detail).map(line)).map(one => Object.assign(one, { group, split:item.split }));
        }
        return Object.assign(line({ key:id + group, name:title, rows:inside, total:sum(inside, row => row.value) }), { id:group, lines });
      }).filter(group => group.lines.length);
      return Object.assign(line({ key:id, name, rows:mine, total:sum(mine, row => row.value) }), { id, groups });
    }).filter(section => section.groups.length);
    const net = line({ key:'net', name:'Net cash flow', rows, total:sum(rows, row => row.value) }), running = { name:'Accumulated', cells:new Map(), total:net.total };
    let so = 0;
    for (const key of keys) { so += net.cells.get(key) || 0; running.cells.set(key, so); }
    return { yearly, keys, sections, net, running };
  }
  const whole = value => { const round = Math.round(value); return (round < 0 ? '−' : '') + Math.abs(round).toLocaleString('en-US'); };
  const cellStore = new Map();
  function cashFlow(rows, range, current) {
    cellStore.clear();
    const { yearly, keys, sections, net, running } = flowData(rows, range);
    if (!sections.length) return empty('No money moved in this period.');
    const folded = foldedNow(), none = '<td class="is-none">–</td>', green = '108,203,147', red = '255,107,44', tintOf = (section, group) => section.id === 'in' || group === 'earned' ? green : section.id === 'out' || group === 'paid' ? red : '';
    const cells = (item, section, kind, max) => keys.map(key => {
      const value = item.cells.get(key) || 0;
      if (Math.abs(value) < 0.005) return none;
      const tint = tintOf(section, item.group), good = tint === red ? value < 0 : value > 0, title = item.name + ', ' + whenName(key);
      // Pointing at an amount, or pressing it, tells what it is made of: the biggest ones, in order of date.
      const all = item.parts.get(key), days = [...all].sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 6).sort((a, b) => a.day.localeCompare(b.day));
      const cellId = cellStore.size; cellStore.set(cellId, { title, total:value, current, rows:all });
      const lines = days.map(row => fullDate(row.day) + ' · ' + (section.id === 'friends' ? row.detail : String(row.tx.title || row.detail).replaceAll('|', ' ')) + ' · ' + signed(row.value, current)).concat(all.length > days.length ? ['and ' + (all.length - days.length) + ' more'] : []);
      return '<td' + (tint && good ? ' style="background:rgba(' + tint + ',' + (0.07 + 0.38 * Math.min(1, Math.abs(value) / max)).toFixed(2) + ')"' : '') + '><button type="button" data-cell="' + kind + '" data-cellid="' + cellId + '" data-sec="' + section.id + '" data-group="' + item.group + '" data-focus="' + esc('cell' + section.id + item.group + item.key + key) + '"' + tipOf(title, signed(value, current), ...lines) + ' aria-label="' + esc(title + ', ' + signed(value, current)) + '">' + whole(value) + '</button></td>';
    }).join('') + '<td class="is-total">' + whole(item.total) + '</td>';
    const flat = (item, toned) => keys.map(key => { const value = item.cells.get(key) || 0; return '<td' + (toned ? ' class="' + (value < -0.5 ? 'is-bad' : value > 0.5 ? 'is-good' : '') + '"' : '') + '>' + whole(value) + '</td>'; }).join('') + '<td class="is-total' + (toned ? item.total < -0.5 ? ' is-bad' : item.total > 0.5 ? ' is-good' : '' : '') + '">' + whole(item.total) + '</td>';
    const expand = (id, name, open) => '<button type="button" class="dash-expand" data-expand="' + esc(id) + '" data-focus="' + esc('open' + id) + '" aria-expanded="' + open + '"><span aria-hidden="true">' + (open ? '−' : '+') + '</span>' + esc(name) + '</button>';
    const sum_ = (item, cls) => '<tr class="' + cls + '"><th scope="row">' + item.name + '</th>' + flat(item, true) + '</tr>';
    const part = section => {
      const shut = folded.has(section.id), movable = section.id === 'in' || section.id === 'out';
      const move = (item, whole) => movable ? '<button type="button" class="dash-move" data-move="' + (item.group === 'fixed' ? 'variable' : 'fixed') + '" data-sec="' + section.id + '" data-cat-name="' + esc(item.rows[0].cat) + '" data-details="' + esc(JSON.stringify(whole && !item.split ? [''] : [...new Set(item.rows.map(row => row.detail))])) + '" data-focus="' + esc('move' + section.id + item.key) + '" title="Move to ' + (item.group === 'fixed' ? 'variable' : 'fixed') + '" aria-label="' + esc('Move ' + item.name + ' to ' + (item.group === 'fixed' ? 'variable' : 'fixed')) + '">⇄</button>' : '';
      const body = group => {
        const max = Math.max(0.01, ...group.lines.flatMap(item => [...item.cells.values()].map(Math.abs)));
        return (group.name ? '<tr class="is-group"><th scope="row">' + expand('sec:' + section.id + ':' + group.id, group.name, !folded.has(section.id + ':' + group.id)) + '</th>' + flat(group) + '</tr>' : '') + (group.name && folded.has(section.id + ':' + group.id) ? [] : group.lines).map(item => {
          const rest = (item.details || []).slice(12);
          return '<tr class="is-line"><th scope="row"><div>' + (item.more ? expand(item.id, item.name, dash.open.has(item.id)) : '<span>' + esc(item.name) + '</span>') + move(item, true) + '</div></th>' + cells(item, section, 'cat', max) + '</tr>' +
            (item.details || []).slice(0, 12).map(one => '<tr class="is-detail"><th scope="row"><div><span>' + esc(one.name) + '</span>' + move(one, false) + '</div></th>' + cells(one, section, 'detail', max) + '</tr>').join('') +
            (rest.length ? '<tr class="is-detail"><th scope="row">' + rest.length + ' more</th>' + keys.map(key => { const value = sum(rest, one => one.cells.get(key) || 0); return Math.abs(value) < 0.005 ? none : '<td>' + whole(value) + '</td>'; }).join('') + '<td class="is-total">' + whole(sum(rest, one => one.total)) + '</td></tr>' : '');
        }).join('');
      };
      return '<tr class="is-section"><th scope="row">' + expand('sec:' + section.id, section.name, !shut) + '</th>' + flat(section) + '</tr>' + (shut ? '' : section.groups.map(body).join(''));
    };
    return '<div class="dash-table-wrap" tabindex="0" role="region" aria-label="Cash flow by ' + (yearly ? 'year' : 'month') + '"><table class="dash-table"><thead><tr><th scope="col">' + current + '</th>' + keys.map(key => '<th scope="col">' + (yearly ? key : shortMonth(key) + (key.endsWith('-01') || key === keys[0] ? ' ' + key.slice(2, 4) : '')) + '</th>').join('') + '<th scope="col">Total</th></tr></thead><tbody>' +
      sections.map(part).join('') + '</tbody><tfoot>' + sum_(net, 'is-net') + sum_(running, 'is-running') + '</tfoot></table></div>';
  }

  /* ---------- The main chart: it scrolls over every month, and fits its height to the ones in sight ---------- */
  function placeChart() {
    const box = view.querySelector('.dash-scroll');
    if (!box || !chart) return;
    const inner = chart.slot * chart.rows.length + 8;
    box.innerHTML = '<div style="width:' + inner + 'px;height:1px"></div>'; // something to scroll before the first drawing
    box.scrollLeft = (dash.at ?? chart.end) * chart.slot + 8 - box.clientWidth;
    fitChart(box);
    let wait = null;
    const mine = chart;
    box.addEventListener('scroll', () => {
      if (chart !== mine || !box.isConnected || !box.clientWidth) return;
      dash.at = Math.min(chart.rows.length, (box.scrollLeft + box.clientWidth - 8) / chart.slot);
      sideButtons(box, inner); clearTimeout(wait); wait = setTimeout(() => { if (chart === mine && box.isConnected && box.clientWidth) keepFocus(() => fitChart(box)); }, 120);
    }, { passive:true });
  }
  function sideButtons(box, inner) {
    const [back, next] = view.querySelectorAll('[data-slide]');
    if (back) { back.disabled = box.scrollLeft < 2; next.disabled = box.scrollLeft + box.clientWidth > inner - 2; }
  }
  function fitChart(box) {
    const { rows, slot, options } = chart, from = Math.max(0, Math.floor((box.scrollLeft - 4) / slot + 0.4)), to = Math.min(rows.length, Math.ceil((box.scrollLeft + box.clientWidth - 4) / slot - 0.4)), ticks = [];
    box.innerHTML = columns(rows, { ...options, W:slot * rows.length + 8, fit:rows.slice(from, Math.max(to, from + 1)), ticks });
    const axis = view.querySelector('.dash-axis');
    if (axis) axis.innerHTML = '<svg width="38" height="' + options.H + '" aria-hidden="true">' + ticks.map(([y, text]) => '<text x="36" y="' + (y + 4).toFixed(1) + '" class="dash-tick">' + text + '</text>').join('') + '</svg>';
    sideButtons(box, slot * rows.length + 8);
  }
  function board() {
    const root = byId('dash-board'), money_ = currencyNow(), { current, together } = money_, range = rangeOf(periodNow()), convert = converter(current), all = factsFor(money_, convert), flows = within(flowRows(money_, convert), range);
    if (dash.month && !range.months.includes(dash.month)) dash.month = '';
    const W = Math.max(280, Math.round(root.clientWidth || view.clientWidth || 900)), phone = window.innerWidth <= 700, two = window.innerWidth > 1180, half = Math.floor(two ? (W - 14) * 0.58 : W) - (phone ? 32 : 40);
    const inRange = within(all, range), type = dash.measure === 'income' ? 'i' : 'e', whole = dash.measure === 'saved' || dash.measure === 'both';
    const scoped = inRange.filter(row => row.type === type);
    const inside = dash.cats.size ? [...dash.cats].join(', ') : 'every category';
    // Up to 24 months are drawn inside the whole history, so an earlier year is a scroll away.
    const now = localIso().slice(0, 7), first = [firstMonth(), range.months[0]].sort()[0], history = range.months.length > 24 ? null : monthsBetween(first, now);
    const months = monthRows((history ? all : inRange).filter(row => whole || (row.type === type && passes(row, 'month'))), range, dash.measure, history);
    const done = months.rows.filter(row => !row.now && !row.out && row.bars.some(bar => bar.value)), average = !whole && done.length > 1 ? sum(done, row => row.bars[row.bars.length - 1].value) / done.length : null;
    const catRows = scoped.filter(row => passes(row, 'cats')), cats = groupBy(catRows, row => row.cat).map(item => Object.assign(item, { icon:categoryIcon(item.name) }));
    const detailRows = scoped.filter(row => passes(row, 'details')), details = groupBy(detailRows, row => row.key, row => row.detail);
    const before = rangeBefore(dash.month ? { from:dash.month + '-01', to:dash.month + '-31', months:[dash.month] } : range), comparable = periodNow() !== 'all' || Boolean(dash.month);
    const look = worthALook(detailRows.filter(row => row.day <= before.until), within(all, before).filter(row => row.type === type && passes({ ...row, month:dash.month || row.month }, 'details')), current, comparable);
    const names = { spend:'Spending', income:'Income', both:'Compare', saved:'Saved' }, unit = months.yearly ? 'year' : 'month';
    const about = whole ? 'Uses all your income and spending' : average === null ? 'Press a ' + unit + ' to open it' : 'The line is the average, ' + money(average, current) + ' a ' + unit;
    const missing = together && convert.note(), rate = together && balanceRate();
    const twin = dash.ago && dash.measure !== 'both' || dash.measure === 'both', H = phone ? 220 : 270, room = half - (twin ? 38 : 0);
    const slot = history ? Math.max(twin ? 40 : 42, (room - 8) / Math.min(history.length, Math.max(6, range.months.length))) : 0;
    chart = history ? { rows:months.rows, slot, end:history.indexOf(range.months[range.months.length - 1]) + 1, options:{ H, current, attr:'month', average, name:names[dash.measure] + ' by month' } } : null;
    const scrolls = history && slot * history.length > room;
    root.innerHTML = (missing ? '<p class="stat-note"><b>' + esc(missing) + '</b></p>' : '') +
      '<div class="dash-tiles">' + tiles(all, range, current) + '</div>' +
      '<div class="dash-two"><section class="panel dash-main"><div class="panel-heading"><div><h2>' + (dash.measure === 'both' ? 'Income and spending' : names[dash.measure]) + '</h2><p>' + about + '.</p></div><div class="db-tabs" role="group" aria-label="What to show">' + Object.entries(names).map(([key, label]) => '<button type="button" data-measure="' + key + '" data-focus="measure' + key + '" class="' + (dash.measure === key ? 'active' : '') + '" aria-pressed="' + (dash.measure === key) + '">' + label + '</button>').join('') + '</div></div>' +
        (dash.measure === 'both' ? '<div class="trend-legend"><span><i class="dot-income"></i>Income</span><span><i class="dot-spend"></i>Your spending</span></div>' : dash.measure === 'saved' ? '<div class="trend-legend"><span><i class="dot-saved"></i>Saved</span><span><i class="dot-over"></i>Spent more than came in</span></div>' : '') +
        (history ? '<div class="dash-slide">' + (scrolls ? '<button type="button" class="db-arrow" data-slide="-12" data-focus="slide-" aria-label="A year earlier">‹</button><button type="button" class="db-arrow" data-slide="12" data-focus="slide+" aria-label="A year later">›</button><small>Scroll to see other years</small>' : '') + (dash.measure === 'both' ? '' : '<button type="button" class="dash-ago" data-ago data-focus="ago" aria-pressed="' + dash.ago + '">Compare with a year before</button>') + '</div>' +
          (dash.ago && dash.measure !== 'both' ? '<div class="trend-legend"><span><i class="trend-ago"></i>The same month a year before</span><span><i class="' + (dash.measure === 'income' ? 'trend-income' : dash.measure === 'saved' ? 'trend-saved' : 'trend-spend') + '"></i>Each month</span></div>' : '') +
          '<div class="dash-scroll-box">' + (twin ? '<div class="dash-axis"></div>' : '') + '<div class="dash-scroll" tabindex="0" role="region" aria-label="' + names[dash.measure] + ' by month, every month"></div></div>'
          : columns(months.rows, { W:half, H, current, attr:'year', average, name:names[dash.measure] + ' by year' })) + '</section>' +
      '<section class="panel dash-side"><div class="panel-heading"><div><h2>Categories</h2></div></div>' + (cats.length ? ranking(cats, { current, attr:'cat', chosen:dash.cats, limit:7, all:dash.allCats, whole:sum(cats, item => Math.max(0, item.total)), more:'cats' }) : empty('No ' + word + ' in this period.')) + '</section></div>' +
      '<section class="panel dash-inside"><div class="panel-heading"><div><h2>Details</h2>' + (dash.cats.size ? '<p>Only ' + esc(inside) + '</p>' : '') + '</div></div>' +
        (look.length ? '<div class="dash-look">' + look.map(({ item, title, text, tone }) => '<button type="button" data-detail="' + esc(item.key) + '" data-name="' + esc(item.name) + '" data-focus="' + esc('look' + item.key) + '" aria-pressed="' + dash.details.has(item.key) + '"><b' + (tone ? ' class="' + tone + '"' : '') + '>' + esc(title) + '</b><small>' + esc(text) + '</small></button>').join('') + '</div>' : '') +
        (details.length ? '<div class="dash-columns">' + ranking(details, { current, attr:'detail', chosen:dash.details, limit:10, all:dash.allDetails, whole:sum(details, item => Math.max(0, item.total)), more:'details', side:item => (dash.cats.size === 1 ? '' : item.rows[0].cat + ' · ') + times(item.count) }) + '</div>' : empty('Nothing to show with these filters.')) + '</section>' +
      '<section class="panel dash-pivot"><div class="panel-heading"><div><h2>Cash flow</h2></div><div class="dash-folds"><button type="button" class="secondary-button" data-fold="all" data-focus="foldall">Fold all</button><button type="button" class="secondary-button" data-fold="none" data-focus="foldnone">Open all</button><button type="button" class="secondary-button" data-copy>Copy for Excel</button></div></div>' + cashFlow(flows, range, current) + '<details class="pg-how"><summary>How is this counted?</summary><p>Point at an amount to see what it is made of. Only the period and the currency change this table. Accumulated starts at zero in the first ' + unit + ' shown. Expenses are your part only. Press ⇄ to move a line between fixed and variable. What you pay for others and what they pay back is under Friends and Family. Moving money between your accounts, buying dollars and balance corrections are left out.</p></details></section>' +
      (rate && state.prefs.multi !== 'convert' ? '<p class="stat-note">Soles and dollars are added at ' + rate.rate.toFixed(3) + ' soles per dollar.</p>' : '');
    placeChart();
  }

  /* ---------- Your charts ---------- */
  const TEMPLATES = { dollars:{ title:'Dollars and exchange rate', text:'How many dollars you bought, and the rate you paid for them.', icon:'trending-up' }, prices:{ title:'Track prices', text:'How much the same thing costs you each time.', icon:'tag' } };
  const chartList = () => Array.isArray(state.prefs.charts) ? state.prefs.charts : [{ id:'dollars', template:'dollars', period:'12' }, { id:'prices', template:'prices', period:'all' }];
  const saveCharts = list => savePreferences({ charts:list });
  const MEASURES = [['spend', 'Spending'], ['income', 'Income'], ['saved', 'Saved'], ['count', 'How many times'], ['price', 'Average price']];
  const SPLITS = [['month', 'Month'], ['year', 'Year'], ['weekday', 'Day of the week'], ['category', 'Category'], ['detail', 'Kind or note']];
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const titleFor = spec => {
    const subject = spec.label || (spec.words?.length ? spec.words[0] : '') || (spec.cats || []).join(', '), what = { spend:subject ? 'spending' : 'Spending', income:subject ? 'income' : 'Income', saved:'Saved', count:subject ? 'times' : 'Records', price:subject ? 'average price' : 'Average price' }[spec.measure];
    const text = (subject && spec.measure !== 'saved' ? subject + ' ' : '') + what + ' by ' + SPLITS.find(([key]) => key === spec.by)[1].toLowerCase();
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  function specHit(spec, row) {
    const tx = row.tx, title = plain(tx.title), amount = row.type === 'i' ? tx.amount : Math.abs(personalSpend(tx)), people = (spec.people || []).map(plain);
    return (!spec.cats?.length || spec.cats.includes(row.cat)) && (!spec.words?.length || spec.words.some(word => hasWord(title, plain(word)))) &&
      !(spec.notCats || []).includes(row.cat) && !(spec.notWords || []).some(word => hasWord(title, plain(word))) && (!spec.min || amount >= spec.min) && (!spec.max || amount <= spec.max) &&
      (!people.length || (tx.friends || []).concat(tx.payerName, tx.counterpartyName).some(name => people.includes(plain(name))));
  }
  function customChart(spec, W) {
    const page = spec.currency ? { together:false, current:spec.currency } : currencyNow(), { current } = page, convert = converter(current), range = rangeOf(spec.period || '12');
    const { measure, by } = spec, income = measure === 'income', saved = measure === 'saved', counted = measure === 'count', price = measure === 'price';
    const rows = within(factsFor(page, convert), range).filter(row => saved || (row.type === (income ? 'i' : 'e') && specHit(spec, row)))
      .map(row => Object.assign({}, row, { value:saved ? (row.type === 'i' ? row.value : -row.value) : counted ? 1 : price ? (row.tx.kind === 'expense_refund' ? null : convert.value(row.tx, row.tx.amount)) : row.value })).filter(row => row.value !== null && (!(counted) || row.tx.kind !== 'expense_refund'));
    if (!rows.length) return empty('No records match this chart in this period.');
    const tell = value => counted ? value.toLocaleString('en-US', { maximumFractionDigits:1 }) : signed(value, current), worth = item => price ? item.total / item.count : item.total;
    const note = convert.note() ? '<p class="stat-note"><b>' + esc(convert.note()) + '</b></p>' : '', total = sum(rows, row => row.value);
    if (by === 'category' || by === 'detail') {
      const items = groupBy(rows, row => by === 'category' ? row.cat : row.key, row => by === 'category' ? row.cat : row.detail).map(item => ({ key:item.key, name:item.name, total:worth(item), count:item.count })).sort((a, b) => b.total - a.total);
      return note + ranking(items, { current, limit:8, whole:price || saved ? null : total, tell, side:item => counted ? '' : times(item.count) });
    }
    const yearly = by === 'year', crowded = by === 'month' && range.months.length > 24; // too many months for bars: a line
    const keys = by === 'weekday' ? WEEKDAYS : yearly ? [...new Set(range.months.map(month => month.slice(0, 4)))] : range.months;
    const map = new Map(groupBy(rows, row => by === 'weekday' ? WEEKDAYS[(new Date(row.day + 'T12:00:00').getDay() + 6) % 7] : row.month.slice(0, yearly ? 4 : 7)).map(item => [item.key, item]));
    const points = keys.map((key, index) => ({ key, item:map.get(key), value:map.has(key) ? Math.round(worth(map.get(key)) * 100) / 100 : 0, title:by === 'weekday' || yearly ? key : monthTitle(key), label:by === 'weekday' || yearly ? key : key.endsWith('-01') && index ? key.slice(0, 4) : shortMonth(key) }));
    const have = points.filter(point => point.item), best = [...have].sort((a, b) => b.value - a.value)[0], cls = saved ? '' : income ? 'trend-income' : 'trend-spend', lined = (spec.look === 'line' || crowded) && by !== 'weekday';
    const drawn = lined ? linePlot((price ? have : points).map(point => ({ at:keys.indexOf(point.key), value:point.value, label:point.label, tip:[point.title, tell(point.value)] })), { W, H:220, tick:short, name:spec.title, zero:!price })
      : columns(points.map(point => ({ key:point.key, label:point.label, title:point.title, bars:[{ value:point.value, cls:cls || (point.value < 0 ? 'trend-over' : 'trend-saved') }] })), { W, H:220, current, plainNumber:counted, name:spec.title });
    return note + drawn + stats([price ? ['Average', tell(total / rows.length)] : ['Total', tell(total)], price ? ['Records', rows.length.toLocaleString('en-US')] : ['Average', tell(total / have.length)], ['Highest', best.title + ' · ' + tell(best.value)]]);
  }
  const timeOf = day => Date.parse(day + 'T12:00:00');
  const dayLabel = day => new Date(day + 'T12:00:00').toLocaleDateString('en-US', { month:'short', year:'2-digit' }).replace(' ', ' ’');
  function dollarsChart(spec, W) {
    const range = rangeOf(spec.period || '12');
    const rates = exchangeRecords().filter(item => likelyRate(item.rate) && item.date >= range.from && item.date <= range.to).sort((a, b) => a.date.localeCompare(b.date)), bought = rates.filter(item => item.type === 'buy');
    const usd = sum(bought, item => item.usd), months = monthRows(bought.map(item => ({ month:item.date.slice(0, 7), type:'i', value:item.usd })), range, 'income'), waiting = exchangesToCheck();
    return '<h4>Dollars you bought</h4>' + (bought.length ? columns(months.rows.map(row => Object.assign(row, { off:false })), { W, H:180, current:'USD', name:'Dollars you bought' }) : empty('No dollar purchases in this period.')) +
      '<h4>Soles you paid for each dollar</h4><p class="stat-note">One dot for each exchange, in order.</p>' + (rates.length ? linePlot(rates.map(item => ({ at:timeOf(item.date), value:item.rate, label:dayLabel(item.date), sold:item.type === 'sell', tip:[item.rate.toFixed(3) + ' soles per dollar', fullDate(item.date), (item.type === 'buy' ? 'Bought ' : 'Sold ') + money(item.usd, 'USD') + ' for ' + money(item.pen, 'PEN')] })), { W, H:180, tick:value => value.toFixed(2), name:'Your exchange rate', even:true }) + (rates.some(item => item.type === 'sell') ? '<div class="trend-legend dash-key"><span><i class="rate-key"></i>Bought</span><span><i class="rate-key rate-key-sold"></i>Sold</span></div>' : '') : empty('No dollar purchases in this period.')) +
      stats([['Dollars bought', money(usd, 'USD')], ['Purchases', String(bought.length)], ['Average rate', usd ? (sum(bought, item => item.pen) / usd).toFixed(3) : '–']]) +
      '<button type="button" class="secondary-button" data-view="exchange">' + (waiting ? 'See every exchange · ' + waiting + ' to confirm' : 'See every exchange') + '</button>';
  }
  // Only things bought at least three times have a price to follow. It is the whole price, not only your share.
  function pricedItems(page) {
    const map = new Map();
    for (const tx of state.transactions) {
      if (tx.status === 'draft' || !['personal_expense', 'shared'].includes(tx.kind) || (!page.together && tx.currency !== page.current)) continue;
      const key = noteKey(tx), list = map.get(key) || []; list.push(tx); map.set(key, list);
    }
    return [...map].filter(([key, list]) => list.length >= 3 && key !== 'no note').sort((a, b) => b[1].length - a[1].length);
  }
  function pricesChart(spec, W) {
    const page = currencyNow(), { current } = page, convert = converter(current), items = pricedItems(page), range = rangeOf(spec.period || 'all');
    if (!items.length) return empty('Buddi needs the same note at least three times to follow a price.');
    const [key, list] = items.find(([name]) => name === spec.item) || items[0];
    const points = list.map(tx => ({ tx, day:String(tx.date).slice(0, 10), value:convert.value(tx, tx.amount) })).filter(point => point.value !== null && point.day >= range.from && point.day <= range.to).sort((a, b) => a.day.localeCompare(b.day));
    const field = 'price-' + esc(spec.id), name = noteNames.get(key) || key;
    const picker = '<div class="dash-search dash-pick"><label for="' + field + '">What to follow</label><div><input id="' + field + '" type="search" role="combobox" aria-expanded="false" aria-controls="' + field + '-list" aria-autocomplete="list" autocomplete="off" placeholder="Write a name, such as ' + esc(name) + '" data-price-item data-name="' + esc(name) + '" value="' + esc(name) + '" /><div id="' + field + '-list" class="name-options hidden" role="listbox" aria-label="Things you buy often"></div></div></div>';
    if (!points.length) return picker + empty('Not bought in this period.');
    const average = sum(points, point => point.value) / points.length, last = points[points.length - 1], gap = last.value / average - 1, low = [...points].sort((a, b) => a.value - b.value)[0];
    return picker + linePlot(points.map(point => ({ at:timeOf(point.day), value:point.value, label:dayLabel(point.day), tip:[money(point.value, current), fullDate(point.day), point.tx.title, point.tx.currency === current ? '' : money(point.tx.amount, point.tx.currency)] })), { W, H:220, tick:short, name:'Price of ' + (noteNames.get(key) || key) }) +
      '<p class="stat-note">The last time was ' + (Math.abs(gap) < 0.005 ? 'the same as your average' : percent(Math.abs(gap)) + (gap > 0 ? ' above' : ' below') + ' your average') + '. Shared purchases count at their full price.</p>' +
      stats([['Last price', money(last.value, current)], ['Average', money(average, current)], ['Lowest', money(low.value, current) + ' · ' + fullDate(low.day)]]);
  }
  const drawChart = (spec, W) => spec.template === 'dollars' ? dollarsChart(spec, W) : spec.template === 'prices' ? pricesChart(spec, W) : customChart(spec, W);
  function renderCards() {
    const root = byId('dash-cards'), list = chartList(), wide = widthOf(root, 900), W = (window.innerWidth <= 900 ? wide : (wide - 14) / 2) - (window.innerWidth <= 560 ? 32 : 40);
    root.innerHTML = list.length ? list.map(spec => {
      const title = spec.title || TEMPLATES[spec.template]?.title || 'Chart';
      let body;
      try { body = drawChart(spec, Math.floor(W)); } catch (error) { console.error(error); body = empty('This chart could not be drawn. Remove it and create it again.'); }
      return '<article class="panel dash-card" data-chart="' + esc(spec.id) + '"><button type="button" class="dash-x" data-chart-remove aria-label="Remove the chart ' + esc(title) + '"><span>Remove this chart</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.3 6.1C10 9.8 13.9 14 17.8 17.9M17.7 6.2C14 10 10.1 13.8 6.2 17.8"/></svg></button><div class="panel-heading"><h3>' + esc(title) + '</h3><div class="spending-controls"><select class="select-button" data-chart-period aria-label="Period of ' + esc(title) + '">' + optionList(periodOptions(spec.period), spec.period || '12') + '</select></div></div>' + body + (spec.template ? '' : '<div class="dash-card-foot"><button type="button" class="text-link" data-chart-edit>Edit</button></div>') + '</article>';
    }).join('') : empty('No charts here yet. Create one with AI or add a template.');
  }

  /* ---------- Create your own: words become a chart, and the person can correct every part ---------- */
  // Rules read the request first. Google AI then refines what it is about and when. It gets the words typed here and the category names, never a record or an amount.
  function readRequest(text) {
    const q = plain(text), known = [...new Set(state.transactions.map(categoryOf))], has = pattern => pattern.test(q);
    const measure = has(/\b(price|prices|precio|precios|cost of|cuesta|cuestan)\b/) ? 'price' : has(/\b(saved|save|savings|saving|ahorr\w*)\b/) ? 'saved' : has(/\b(income|earn\w*|salary|ingreso|ingresos|sueldo|gane)\b/) ? 'income' : has(/\b(how many|how often|times|count|cuantas veces|frecuencia)\b/) ? 'count' : 'spend';
    const by = has(/\b(weekday|weekdays|day of the week|days of the week|dia de la semana|dias de la semana)\b/) ? 'weekday' : has(/\b(by|per|each|every|por|cada) (category|categories|categoria|categorias)\b|\bcategories\b|\bcategorias\b/) ? 'category' : has(/\b(where|donde|place|places|store|stores|shop|shops|note|notes|breakdown|lugar|lugares|tienda|tiendas|nota|notas|desglose|detalle|subcategory|subcategories)\b/) ? 'detail' : has(/\b(by|per|each|every|por|cada) (year|ano)\b|\byearly\b|\banual\b/) ? 'year' : 'month';
    const look = has(/\b(line|trend|evolution|over time|linea|tendencia|evolucion)\b/) ? 'line' : 'bars';
    let cats = known.filter(name => hasWord(q, plain(name))), words = [], label = '', notWords = [];
    const thing = cats.length ? null : Object.values(spokenThings).find(item => item.words.some(word => hasWord(q, word)));
    if (thing) { words = thing.titles.slice(); notWords = thing.not.slice(); label = thing.words[0]; }
    else if (!cats.length) cats = known.filter(name => (categoryWords[name] || []).some(word => hasWord(q, word)));
    if (!cats.length && !words.length) {
      const titles = new Set(state.transactions.flatMap(tx => plain(tx.title).split(' '))), chartWords = /^(graph|chart|dashboard|plot|show|track|create|make|grafico|grafica|muestra|muestrame|crea|haz|price|prices|precio|precios|line|bars?|weekday|week|over|time|place|places|by|per|note|notes|income|ingresos?|times|year|month|spending)$/;
      words = q.split(' ').filter(word => word.length > 2 && !fillerWords.has(word) && !intentWords.test(word) && !chartWords.test(word) && !/^\d+$/.test(word) && titles.has(word)).slice(0, 3);
    }
    const asked = askedPeriod(q, false), since = q.match(/\b(?:since|from|desde)(?: el)? (20\d{2})\b(?! (?:to|until|hasta|a)\b)/);
    const currency = has(/\b(soles|pen)\b/) ? 'PEN' : has(/\b(dollars?|usd|dolares|dolar)\b/) ? 'USD' : '';
    return { measure, by, look, cats, words, label, notWords, currency, period:since ? 'r:' + since[1] + '-01-01:' + localIso() : !asked.explicit && by === 'year' ? 'all' : asked.explicit ? 'r:' + (asked.from < '1900' ? '1900-01-01' : asked.from) + ':' + clampDay(asked.to) : '12' };
  }
  // "2026-02-31" is how a whole month ends elsewhere in Buddi. Shown as a date it has to exist.
  function clampDay(day) { const [year, month, date] = day.split('-').map(Number), last = new Date(year, month, 0).getDate(); return day.slice(0, 8) + String(Math.min(date, last)).padStart(2, '0'); }
  function withPlan(spec, plan) {
    const out = { ...spec };
    if (plan.categories.length || plan.words.length) { out.words = plan.words.slice(0, 12); out.cats = plan.words.length ? [] : plan.categories; out.label = plan.words.length ? plan.label : ''; }
    out.notWords = [...new Set((plan.words.length ? [] : spec.notWords).concat(plan.excludeWords))]; out.notCats = plan.excludeCategories; out.people = plan.people; out.min = plan.min; out.max = plan.max;
    if (plan.currency) out.currency = plan.currency;
    if (plan.from || plan.to) out.period = 'r:' + (plan.from || '1900-01-01') + ':' + (plan.to || localIso());
    if (spec.measure === 'spend' && ['income', 'saved', 'count'].includes(plan.intent)) out.measure = plan.intent;
    if (spec.by === 'month' && plan.groupBy === 'year') out.by = 'year';
    if (spec.by === 'month' && plan.intent === 'top_place') out.by = 'detail';
    return out;
  }
  async function createFromWords(text) {
    const question = text.trim(), owner = state.user?.id;
    if (!question || builder.busy) return;
    if (/\b(exchange rate|tipo de cambio|tipos de cambio)\b/.test(plain(question))) { addTemplate('dollars'); return; }
    builder.busy = true; builder.note = 'Reading what you want…'; builder.draft = null; renderBuilder();
    let spec = readRequest(question), note = 'Check it below and change anything you want.';
    try {
      const plan = await readWithAi(question, '');
      spec = withPlan(spec, plan);
    } catch (error) { console.warn('The dashboard could not ask the AI:', error.message || error); note = 'Google AI did not answer, so Buddi read this with its own rules. Check it below.'; }
    if (state.user?.id !== owner) { builder.busy = false; return; }
    builder.busy = false; builder.note = note;
    builder.draft = Object.assign(spec, { id:'c' + Date.now().toString(36), title:titleFor(spec) }); builder.named = false;
    renderBuilder();
  }
  function addTemplate(name) {
    const list = chartList();
    if (!list.some(spec => spec.template === name)) {
      if (list.length >= MAX_CHARTS) { showToast('You can keep ' + MAX_CHARTS + ' charts. Remove one first.'); return; }
      saveCharts([{ id:name, template:name, period:name === 'prices' ? 'all' : '12' }, ...list]);
    }
    closeBuilder(); renderCards();
    showCard(name);
  }
  function showCard(id) { [...document.querySelectorAll('[data-chart]')].find(card => card.dataset.chart === id)?.scrollIntoView({ behavior:'smooth', block:'center' }); }
  function openBuilder() { builder.open = true; renderBuilder(); byId('dash-builder').scrollIntoView({ behavior:'smooth', block:'nearest' }); byId('dash-words')?.focus({ preventScroll:true }); }
  function closeBuilder() { Object.assign(builder, { open:false, draft:null, note:'', editing:null }); renderBuilder(); }
  function renderBuilder() {
    const root = byId('dash-builder'), draft = builder.draft, typed = byId('dash-words')?.value || '';
    root.classList.toggle('hidden', !builder.open);
    byId('dash-create').setAttribute('aria-expanded', builder.open);
    if (!builder.open) { root.innerHTML = ''; return; }
    const known = [...new Set(state.transactions.filter(tx => personalSpend(tx) || personalIncome(tx)).map(categoryOf))].sort((a, b) => a.localeCompare(b));
    const field = (label, body) => '<label class="dash-field">' + label + body + '</label>', select = (name, options, value) => '<select class="select-button" data-draft="' + name + '" data-focus="draft' + name + '">' + optionList(options, value) + '</select>';
    const extras = draft ? [draft.notCats?.length || draft.notWords?.length ? 'without ' + [...(draft.notCats || []), ...(draft.notWords || [])].join(', ') : '', draft.people?.length ? 'with ' + draft.people.join(', ') : '', draft.min ? 'from ' + draft.min : '', draft.max ? 'up to ' + draft.max : '', draft.currency ? 'only ' + draft.currency : ''].filter(Boolean) : [];
    root.innerHTML = '<div class="panel-heading"><div><h2 id="dash-builder-title">' + (builder.editing ? 'Edit your chart' : 'Create your own chart') + '</h2><p>Say what you want to see, in English or Spanish.</p></div><button type="button" class="close-button" data-builder-close aria-label="Close">×</button></div>' +
      (builder.editing ? '' : '<form class="chat-form" id="dash-form"><input id="dash-words" maxlength="300" autocomplete="off" placeholder="My taxis by month this year" aria-label="What do you want to see?" /><button type="submit" class="primary-button"' + (builder.busy ? ' disabled' : '') + '>Create</button></form>' +
      '<div class="dash-ideas">' + ['Coffee by day of the week', 'Where I spend on groceries', 'Savings by year'].map(text => '<button type="button" data-idea="' + text + '">' + text + '</button>').join('') + '</div>' +
      (draft || builder.busy ? '' : '<div class="dash-templates"><b>Or start from a template</b><div>' + Object.entries(TEMPLATES).map(([key, item]) => '<button type="button" data-template="' + key + '">' + icon(item.icon) + '<span><b>' + item.title + '</b><small>' + item.text + '</small></span></button>').join('') + '</div></div>')) +
      (builder.note ? '<p class="dash-note" role="status">' + esc(builder.note) + '</p>' : '') +
      (draft ? '<div class="dash-fields">' + field('Name', '<input data-draft="title" data-focus="drafttitle" maxlength="60" value="' + esc(draft.title) + '" />') + field('Show', select('measure', MEASURES, draft.measure)) + field('Split by', select('by', SPLITS, draft.by)) +
        (draft.measure === 'saved' ? '' : field('Category', select('cats', [['', 'All categories'], ...(draft.cats.length > 1 ? [[draft.cats.join('|'), draft.cats.join(', ')]] : []), ...known.map(name => [name, name])], draft.cats.join('|'))) + field('Notes with any of these words', '<input data-draft="words" data-focus="draftwords" maxlength="200" placeholder="taxi, uber" value="' + esc(draft.words.join(', ')) + '" />')) +
        field('Period', select('period', periodOptions(draft.period), draft.period)) + (['month', 'year'].includes(draft.by) ? field('Draw as', select('look', [['bars', 'Bars'], ['line', 'Line']], draft.look)) : '') + '</div>' +
        (extras.length ? '<p class="stat-note">Also: ' + esc(extras.join(' · ')) + '. <button type="button" class="text-link" data-draft-clear>Remove</button></p>' : '') +
        '<div class="dash-preview" id="dash-preview"></div><div class="dash-actions"><button type="button" class="primary-button" data-draft-save>' + (builder.editing ? 'Save changes' : 'Add to my dashboard') + '</button><button type="button" class="secondary-button" data-builder-close>Cancel</button></div>' : '') +
      (builder.editing ? '' : '<small class="chat-privacy">Google AI reads only what you write here and your category names, never your records or amounts. Buddi does the sums.</small>');
    if (byId('dash-words')) byId('dash-words').value = typed;
    renderPreview();
  }
  function renderPreview() { const node = byId('dash-preview'); if (node && builder.draft) node.innerHTML = customChart(builder.draft, widthOf(node, 700)); }
  function saveDraft() {
    const draft = builder.draft, list = chartList(), clean = Object.fromEntries(Object.entries(draft).filter(([, value]) => Array.isArray(value) ? value.length : value));
    clean.title = draft.title.trim() || titleFor(draft);
    if (!builder.editing && list.length >= MAX_CHARTS) { showToast('You can keep ' + MAX_CHARTS + ' charts. Remove one first.'); return; }
    saveCharts(builder.editing ? list.map(spec => spec.id === clean.id ? clean : spec) : [clean, ...list]);
    showToast(builder.editing ? 'Chart updated.' : 'Chart added to your dashboard.');
    closeBuilder(); renderCards(); showCard(clean.id);
  }

  /* ---------- Keeping it all in step ---------- */
  const visible = () => !view.classList.contains('hidden');
  // A press redraws the board, so the keyboard stays on the same thing.
  function keepFocus(draw) {
    const key = document.activeElement?.dataset?.focus;
    tip.classList.add('hidden');
    draw();
    if (key) [...view.querySelectorAll('[data-focus]')].find(node => node.dataset.focus === key)?.focus({ preventScroll:true });
  }
  function redraw() { keepFocus(() => { renderFilters(); board(); }); }
  function renderDashboard() {
    if (!state.user || !visible()) return;
    nameNotes();
    keepFocus(() => { renderFilters(); board(); renderCards(); if (builder.draft) renderPreview(); });
  }
  const needsParts = () => { if (dash.measure === 'saved' || dash.measure === 'both') dash.measure = 'spend'; };
  function clearFilters() { dash.cats.clear(); dash.details.clear(); dash.month = ''; dash.text = ''; byId('dash-text').value = ''; }
  function toggleDetail(key, name) { needsParts(); if (!dash.details.delete(key)) dash.details.set(key, name); }

  byId('dash-filters').innerHTML = '<label>Period<select class="select-button" id="dash-period"></select></label><label>Currency<select class="select-button" id="dash-currency"></select></label><div class="dash-search"><label for="dash-text">Find</label><div><input id="dash-text" type="search" role="combobox" aria-expanded="false" aria-controls="dash-options" aria-autocomplete="list" autocomplete="off" placeholder="A note, such as taxi" /><div id="dash-options" class="name-options hidden" role="listbox" aria-label="Suggestions"></div></div></div><div class="dash-chips" id="dash-chips" aria-live="polite"></div>';
  byId('dash-period').addEventListener('change', event => { dash.month = ''; dash.at = null; savePreferences({ trendMonths:event.target.value }); redraw(); });
  byId('dash-currency').addEventListener('change', event => { savePreferences({ trendCurrency:event.target.value }); renderDashboard(); });
  // While typing, Find offers what is already in the records: categories, kinds of thing and notes, the most used first.
  let typing = null, options = [], marked = -1;
  function suggestions(text) {
    const q = plain(text);
    if (!q) return [];
    const type = dash.measure === 'income' ? 'i' : 'e', range = rangeOf(periodNow()), found = new Map();
    const add = (kind, key, name, row) => {
      const words = plain(name), at = words.startsWith(q) ? 2 : (' ' + words).includes(' ' + q) ? 1 : words.includes(q) ? 0 : -1;
      if (at < 0) return;
      const id = kind + '|' + key, item = found.get(id) || { kind, key, name, at, count:0, here:0, icon:kind === 'Category' ? categoryIcon(name) : transactionIcon(row.tx) };
      item.count++; if (row.day >= range.from && row.day <= range.to) item.here++;
      found.set(id, item);
    };
    for (const row of factsFor(currencyNow())) {
      if (row.type !== type) continue;
      const note = noteNames.get(noteKey(row.tx)) || row.tx.title || '';
      add('Category', row.cat, row.cat, row);
      if (plain(row.detail) !== plain(note) && plain(row.detail) !== plain(row.cat)) add('Kind', row.key, row.detail, row);
      if (note && plain(note) !== plain(row.cat)) add('Note', plain(note), note, row);
    }
    const first = { Category:0, Kind:1, Note:2 };
    return [...found.values()].sort((a, b) => (b.here > 0) - (a.here > 0) || b.at - a.at || first[a.kind] - first[b.kind] || b.here - a.here || b.count - a.count).slice(0, 8);
  }
  function showOptions(list) {
    const box = byId('dash-options'), input = byId('dash-text');
    options = list; marked = -1;
    box.classList.toggle('hidden', !list.length); input.setAttribute('aria-expanded', Boolean(list.length)); input.removeAttribute('aria-activedescendant');
    box.innerHTML = list.map((item, index) => '<div role="option" id="dash-option-' + index + '" data-option="' + index + '" aria-selected="false"><span class="category-icon">' + icon(item.icon) + '</span><b>' + esc(item.name) + '</b><small>' + (item.kind === 'Kind' ? esc(item.key.slice(0, item.key.lastIndexOf('|'))) : item.kind) + ' · ' + (item.here ? times(item.here) : 'not in this period') + '</small></div>').join('');
  }
  function markOption(index) {
    marked = index;
    byId('dash-options').querySelectorAll('[data-option]').forEach((node, at) => { node.setAttribute('aria-selected', at === index); node.classList.toggle('active', at === index); if (at === index) node.scrollIntoView({ block:'nearest' }); });
    byId('dash-text').setAttribute('aria-activedescendant', 'dash-option-' + index);
  }
  function chooseOption(item) {
    clearTimeout(typing); needsParts(); showOptions([]);
    dash.text = item.kind === 'Note' ? item.name : '';
    byId('dash-text').value = dash.text;
    if (item.kind === 'Category') dash.cats.add(item.key); else if (item.kind === 'Kind') { dash.cats.clear(); dash.details.set(item.key, item.name); }
    if (item.kind === 'Note') { dash.cats.clear(); dash.details.clear(); }
    if (!item.here) { dash.month = ''; dash.at = null; savePreferences({ trendMonths:'all' }); } // it only exists in other years
    redraw();
  }
  const findText = value => { dash.text = value.trim(); if (dash.text) needsParts(); redraw(); };
  byId('dash-text').addEventListener('input', event => { clearTimeout(typing); typing = setTimeout(() => { showOptions(suggestions(event.target.value)); findText(event.target.value); }, 160); });
  byId('dash-text').addEventListener('focus', event => { if (event.target.value.trim()) showOptions(suggestions(event.target.value)); });
  byId('dash-text').addEventListener('blur', () => showOptions([]));
  byId('dash-text').addEventListener('keydown', event => {
    if (event.key === 'Escape' && options.length) { event.preventDefault(); showOptions([]); return; }
    if (event.key === 'Enter') { event.preventDefault(); if (options[marked]) chooseOption(options[marked]); else { clearTimeout(typing); showOptions([]); findText(event.target.value); } return; }
    if (!options.length || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault(); markOption((marked + (event.key === 'ArrowDown' ? 1 : -1) + options.length + (marked < 0 && event.key === 'ArrowUp' ? 1 : 0)) % options.length);
  });
  byId('dash-options').addEventListener('mousedown', event => event.preventDefault()); // the field keeps the focus until the choice is made
  byId('dash-options').addEventListener('click', event => { const node = event.target.closest('[data-option]'); if (node) chooseOption(options[Number(node.dataset.option)]); });
  byId('dash-chips').addEventListener('click', event => {
    const button = event.target.closest('[data-unset]');
    if (!button) return;
    const { unset, key } = button.dataset;
    if (unset === 'cat') dash.cats.delete(key); else if (unset === 'detail') dash.details.delete(key); else if (unset === 'month') dash.month = ''; else if (unset === 'text') { dash.text = ''; byId('dash-text').value = ''; } else clearFilters();
    redraw();
  });
  function pressBoard(target) {
    const button = target.closest('[data-month],[data-year],[data-cat],[data-detail],[data-measure],[data-expand],[data-cell],[data-more],[data-copy],[data-slide],[data-ago],[data-move],[data-fold]');
    if (!button) return false;
    const data = button.dataset;
    if (data.copy !== undefined) { copyTable(); return true; }
    if (data.slide) { const box = view.querySelector('.dash-scroll'); box.scrollBy({ left:Number(data.slide) * chart.slot, behavior:'smooth' }); return true; }
    if (data.fold) { if (data.fold === 'all') dash.open.clear(); saveFolded(data.fold === 'all' ? SECTIONS.map(([id]) => id).concat(SECTIONS.flatMap(([id]) => GROUPS[id].filter(([group]) => group).map(([group]) => id + ':' + group))) : []); keepFocusAndScroll(); return true; }
    if (data.move) {
      const folded = foldedNow(); if (folded.delete(data.sec + ':' + data.move)) saveFolded(folded); // the line stays in sight
      const groups = { ...(state.prefs.flowGroups || {}) }, details = JSON.parse(data.details);
      if (details[0] === '' && details.length === 1) for (const key of Object.keys(groups)) if (key.startsWith(groupKey(data.sec, data.catName, ''))) delete groups[key];
      for (const detail of details) groups[groupKey(data.sec, data.catName, detail)] = data.move;
      savePreferences({ flowGroups:groups }); keepFocusAndScroll(); showToast('Moved to ' + data.move + '. Your records stay the same.'); return true;
    }
    if (data.ago !== undefined) { dash.ago = !dash.ago; keepFocusAndScroll(); return true; }
    if (data.expand?.startsWith('sec:')) { const id = data.expand.slice(4), folded = foldedNow(); if (!folded.delete(id)) folded.add(id); saveFolded(folded); keepFocusAndScroll(); return true; }
    if (data.expand) { if (!dash.open.delete(data.expand)) dash.open.add(data.expand); keepFocusAndScroll(); return true; }
    if (data.more === 'cats') { dash.allCats = !dash.allCats; keepFocus(board); return true; }
    if (data.more === 'details') { dash.allDetails = !dash.allDetails; keepFocus(board); return true; }
    if (data.cell) { openCell(Number(data.cellid)); return true; }
    if (data.month) {
      dash.month = dash.month === data.month ? '' : data.month;
      if (dash.month && !rangeOf(periodNow()).months.includes(dash.month)) savePreferences({ trendMonths:'y' + dash.month.slice(0, 4) }); // a month from another year opens that year
    }
    else if (data.year) { dash.month = ''; dash.at = null; savePreferences({ trendMonths:'y' + data.year }); }
    else if (data.cat) { needsParts(); if (!dash.cats.delete(data.cat)) dash.cats.add(data.cat); for (const key of dash.details.keys()) if (dash.cats.size && !dash.cats.has(key.slice(0, key.lastIndexOf('|')))) dash.details.delete(key); }
    else if (data.detail) toggleDetail(data.detail, data.name);
    else if (data.measure) { if (dash.measure === data.measure) return true; const kind = data.measure; if (kind === 'saved' || kind === 'both' || (kind === 'income') !== (dash.measure === 'income')) { const month = dash.month; clearFilters(); dash.month = month; } dash.measure = kind; }
    redraw();
    return true;
  }
  // Pressing an amount opens Transactions with just the operations behind it, and a way back to the cash flow.
  let pin = null;
  const pinBar = document.createElement('div');
  pinBar.className = 'cash-pin hidden'; pinBar.id = 'cash-pin';
  pinBar.innerHTML = '<span id="cash-pin-text"></span><button type="button" class="secondary-button" id="cash-pin-back">← Back to cash flow</button><button type="button" class="text-link" id="cash-pin-clear">Show all transactions</button>';
  byId('transaction-results').prepend(pinBar);
  function unpin(clearDates = true) {
    if (!pin) return;
    pin = null; pinBar.classList.add('hidden');
    if (clearDates) { byId('filter-start-date').value = ''; byId('filter-end-date').value = ''; }
    refilterTransactions();
  }
  const baseFiltered = filteredTransactions;
  filteredTransactions = function () {
    if (!pin) return baseFiltered.apply(this, arguments);
    const rows = state.transactions.filter(tx => pin.ids.has(tx.id));
    byId('transaction-filter-status').classList.remove('filter-error');
    byId('transaction-filter-status').textContent = 'Showing ' + rows.length + ' of ' + state.transactions.length + ' transactions';
    return rows;
  };
  function openCell(id) {
    const entry = cellStore.get(id); if (!entry || !entry.rows.length) return;
    tip.classList.add('hidden');
    const days = entry.rows.map(row => row.day).sort();
    pin = { ids:new Set(entry.rows.map(row => row.tx.id)) };
    byId('cash-pin-text').textContent = entry.title + ': ' + pin.ids.size + (pin.ids.size === 1 ? ' operation' : ' operations') + ', ' + signed(entry.total, entry.current) + ' in total.';
    pinBar.classList.remove('hidden');
    byId('transaction-search').value = ''; for (const control of ['filter-type', 'filter-currency', 'filter-account', 'filter-category']) byId(control).value = 'all';
    byId('filter-start-date').value = days[0]; byId('filter-end-date').value = days[days.length - 1];
    setView('transactions'); refilterTransactions(); window.scrollTo(0, 0);
  }
  byId('cash-pin-back').addEventListener('click', () => { unpin(); setView('statistics'); });
  byId('cash-pin-clear').addEventListener('click', () => unpin());
  for (const control of ['transaction-search', 'filter-type', 'filter-currency', 'filter-account', 'filter-category', 'filter-start-date', 'filter-end-date']) for (const type of ['input', 'change']) byId(control).addEventListener(type, () => { if (pin) { pin = null; pinBar.classList.add('hidden'); } });
  byId('clear-transaction-filters')?.addEventListener('click', () => { if (pin) { pin = null; pinBar.classList.add('hidden'); } });
  const basePinView = setView;
  setView = function (view) { if (view !== 'transactions' && pin) unpin(); return basePinView.apply(this, arguments); };
  function keepFocusAndScroll() { const left = view.querySelector('.dash-table-wrap')?.scrollLeft || 0; keepFocus(board); const wrap = view.querySelector('.dash-table-wrap'); if (wrap) wrap.scrollLeft = left; }
  byId('dash-board').addEventListener('click', event => pressBoard(event.target));
  byId('dash-board').addEventListener('keydown', event => { if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('g[role="button"]') && pressBoard(event.target)) event.preventDefault(); });
  // Tabs between cells and a new line for each row: Excel and Google Sheets paste it as a table.
  async function copyTable() {
    const range = rangeOf(periodNow()), page = currencyNow(), { keys, sections, net, running } = flowData(within(flowRows(page), range), range);
    const safe = text => (/^[=+\-@]/.test(text) ? "'" : '') + String(text).replace(/[\t\r\n]+/g, ' '), line = (part, group, name, detail, item) => [safe(part), safe(group), safe(name), safe(detail), ...keys.map(key => (item.cells.get(key) || 0).toFixed(2)), item.total.toFixed(2)].join('\t');
    const block = section => [line(section.name, '', '', '', section), ...section.groups.flatMap(group => [...(group.name ? [line(section.name, group.name, '', '', group)] : []), ...group.lines.flatMap(item => [line(section.name, group.name, item.name, '', item), ...(item.details || []).map(one => line(section.name, group.name, item.name, one.name, one))])])];
    const text = [['Cash flow in ' + page.current, 'Group', 'Line', 'Detail', ...keys, 'Total'].join('\t'), ...sections.flatMap(block), line(net.name, '', '', '', net), line(running.name, '', '', '', running)].join('\n');
    try { await navigator.clipboard.writeText(text); showToast('Copied. Paste it in Excel or Google Sheets.'); } catch { showToast('Your browser did not let Buddi copy the table.'); }
  }

  byId('dash-create').addEventListener('click', () => builder.open ? closeBuilder() : openBuilder());
  byId('dash-add').addEventListener('click', openBuilder);
  byId('dash-builder').addEventListener('submit', event => { event.preventDefault(); createFromWords(byId('dash-words').value); });
  byId('dash-builder').addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.builderClose !== undefined) { closeBuilder(); byId('dash-create').focus(); }
    else if (button.dataset.idea) { byId('dash-words').value = button.dataset.idea; createFromWords(button.dataset.idea); }
    else if (button.dataset.template) addTemplate(button.dataset.template);
    else if (button.dataset.draftSave !== undefined) saveDraft();
    else if (button.dataset.draftClear !== undefined) { Object.assign(builder.draft, { notCats:[], notWords:[], people:[], min:0, max:0, currency:'' }); renderBuilder(); }
  });
  byId('dash-builder').addEventListener('input', event => {
    const name = event.target.dataset.draft, value = event.target.value, draft = builder.draft;
    if (!name || !draft) return;
    if (name === 'title') { draft.title = value; builder.named = true; return; }
    if (name === 'words') { draft.words = value.split(',').map(word => word.trim()).filter(Boolean).slice(0, 12); draft.label = ''; }
    else if (name === 'cats') { draft.cats = value ? value.split('|') : []; }
    else draft[name] = value;
    if (!builder.named && !builder.editing) { draft.title = titleFor(draft); const box = byId('dash-builder').querySelector('[data-draft="title"]'); if (box) box.value = draft.title; }
    if (name === 'measure' || name === 'by') keepFocus(renderBuilder); else renderPreview();
  });
  byId('dash-cards').addEventListener('click', event => {
    const card = event.target.closest('[data-chart]'), button = event.target.closest('button');
    if (!card || !button) return;
    // A finger has no hover: the first tap says what the X does, the second one removes.
    if (button.dataset.chartRemove !== undefined && matchMedia('(hover:none)').matches && !button.classList.contains('is-ready')) { button.classList.add('is-ready'); button.addEventListener('blur', () => button.classList.remove('is-ready'), { once:true }); button.focus(); return; }
    if (button.dataset.chartRemove !== undefined) { const title = card.querySelector('h3').textContent; saveCharts(chartList().filter(spec => spec.id !== card.dataset.chart)); renderCards(); showToast(title + ' was removed. Your records stay the same.'); byId('dash-add').focus(); }
    else if (button.dataset.chartEdit !== undefined) { const spec = chartList().find(item => item.id === card.dataset.chart); Object.assign(builder, { open:true, editing:spec.id, note:'', draft:{ look:'bars', label:'', ...spec, cats:[...(spec.cats || [])], words:[...(spec.words || [])] } }); renderBuilder(); byId('dash-builder').scrollIntoView({ behavior:'smooth', block:'start' }); }
    else if (button.dataset.view) setView(button.dataset.view);
  });
  byId('dash-cards').addEventListener('change', event => {
    const id = event.target.closest('[data-chart]')?.dataset.chart, change = event.target.dataset.chartPeriod !== undefined ? { period:event.target.value } : null;
    if (!id || !change) return;
    const which = '[data-chart-period]';
    saveCharts(chartList().map(spec => spec.id === id ? { ...spec, ...change } : spec));
    renderCards();
    [...document.querySelectorAll('[data-chart]')].find(card => card.dataset.chart === id)?.querySelector(which)?.focus({ preventScroll:true });
  });

  // "What to follow" is written, not picked from a long list: the names that match appear under it.
  const priceList = input => input.nextElementSibling;
  function showPrices(input, text) {
    const q = plain(text), rank = name => { const words = plain(name); return !q ? 1 : words.startsWith(q) ? 3 : (' ' + words).includes(' ' + q) ? 2 : words.includes(q) ? 1 : 0; };
    const found = pricedItems(currencyNow()).map(([key, rows]) => ({ key, rows, name:noteNames.get(key) || key })).filter(item => rank(item.name)).sort((a, b) => rank(b.name) - rank(a.name) || b.rows.length - a.rows.length).slice(0, 8);
    const box = priceList(input);
    box.innerHTML = found.length ? found.map((item, index) => '<div role="option" id="' + box.id + index + '" data-price-key="' + esc(item.key) + '" aria-selected="false"><span class="category-icon">' + icon(transactionIcon(item.rows[0])) + '</span><b>' + esc(item.name) + '</b><small>' + times(item.rows.length) + '</small></div>').join('') : '<p class="stat-note">Nothing bought three times or more has that name.</p>';
    box.classList.remove('hidden'); input.setAttribute('aria-expanded', 'true'); input.removeAttribute('aria-activedescendant');
  }
  function hidePrices(input) { priceList(input).classList.add('hidden'); input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); input.value = input.dataset.name; }
  function choosePrice(node) {
    const id = node.closest('[data-chart]').dataset.chart;
    saveCharts(chartList().map(spec => spec.id === id ? { ...spec, item:node.dataset.priceKey } : spec));
    renderCards();
  }
  const cards = byId('dash-cards'), priceInput = event => event.target.dataset.priceItem !== undefined ? event.target : null;
  cards.addEventListener('focusin', event => { const input = priceInput(event); if (input) { input.select(); showPrices(input, ''); } });
  cards.addEventListener('input', event => { const input = priceInput(event); if (input) showPrices(input, input.value); });
  cards.addEventListener('focusout', event => { const input = priceInput(event); if (input && input.isConnected) hidePrices(input); });
  cards.addEventListener('mousedown', event => { if (event.target.closest('.name-options')) event.preventDefault(); });
  cards.addEventListener('click', event => { const node = event.target.closest('[data-price-key]'); if (node) choosePrice(node); });
  cards.addEventListener('keydown', event => {
    const input = priceInput(event); if (!input) return;
    const nodes = [...priceList(input).querySelectorAll('[data-price-key]')], at = nodes.findIndex(node => node.classList.contains('active'));
    if (event.key === 'Escape') { event.preventDefault(); hidePrices(input); }
    else if (event.key === 'Enter') { event.preventDefault(); const node = nodes[Math.max(0, at)]; if (node && input.getAttribute('aria-expanded') === 'true') choosePrice(node); }
    else if (nodes.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const next = (at + (event.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + nodes.length) % nodes.length;
      nodes.forEach((node, index) => { node.classList.toggle('active', index === next); node.setAttribute('aria-selected', String(index === next)); });
      nodes[next].scrollIntoView({ block:'nearest' }); input.setAttribute('aria-activedescendant', nodes[next].id);
    }
  });

  // The menu lists the parts of this page: press one to go there, and it marks the one on screen.
  const PARTS = { insights:'#insights-panel', spending:'.dash-main', details:'.dash-inside', flow:'.dash-pivot', own:'.dash-own' };
  const nav = byId('nav-dash'), partOf = id => view.querySelector(PARTS[id]), under = () => { const bar = byId('dash-filters'); return getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight + 16 : 72; };
  let going = 0;
  const markPart = id => nav.querySelectorAll('[data-dash-go]').forEach(button => { const on = button.dataset.dashGo === id; button.classList.toggle('is-here', on); if (on) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current'); });
  nav.addEventListener('click', event => {
    const id = event.target.closest('[data-dash-go]')?.dataset.dashGo; if (!id) return;
    byId('sidebar').classList.remove('open'); markPart(id); going = Date.now() + 900;
    window.scrollTo({ top:id === 'insights' ? 0 : partOf(id).getBoundingClientRect().top + scrollY - under(), behavior:matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  });
  addEventListener('scroll', () => {
    if (view.classList.contains('hidden') || Date.now() < going) return;
    const line = under() + innerHeight * .25, seen = Object.keys(PARTS).filter(id => { const node = partOf(id); return node && !node.classList.contains('hidden') && node.getBoundingClientRect().top <= line; });
    markPart(scrollY + innerHeight > document.documentElement.scrollHeight - 8 ? 'own' : seen.pop() || 'insights');
  }, { passive:true });

  // One label for every chart: it follows the mouse, a tap or the keyboard.
  function showTip(node) {
    const lines = node.dataset.tip.split('|'), box = (node.querySelector('.rate-dot') || node).getBoundingClientRect();
    tip.innerHTML = lines.map((line, index) => index ? '<span>' + esc(line) + '</span>' : '<b>' + esc(line) + '</b>').join('');
    tip.classList.remove('hidden');
    tip.style.left = Math.min(Math.max(8, box.left + box.width / 2 - tip.offsetWidth / 2), document.documentElement.clientWidth - tip.offsetWidth - 8) + 'px';
    const above = box.top - tip.offsetHeight - 8;
    tip.style.top = (above >= 8 ? above : Math.min(box.bottom + 8, window.innerHeight - tip.offsetHeight - 8)) + 'px';
  }
  view.addEventListener('pointerover', event => { const node = event.target.closest('[data-tip]'); if (node) showTip(node); else tip.classList.add('hidden'); });
  view.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') tip.classList.add('hidden'); });
  view.addEventListener('focusin', event => { const node = event.target.closest('[data-tip]'); if (node && event.target.matches(':focus-visible')) showTip(node); });
  view.addEventListener('focusout', () => tip.classList.add('hidden'));
  window.addEventListener('scroll', () => tip.classList.add('hidden'), { passive:true });
  let lastWidth = window.innerWidth, resizing = null;
  window.addEventListener('resize', () => { if (window.innerWidth === lastWidth) return; lastWidth = window.innerWidth; clearTimeout(resizing); resizing = setTimeout(renderDashboard, 120); });

  // An insight opens here: its category already chosen, month by month, in at least a year.
  window.buddiTools.openInsight = ({ cat, measure, currency }) => {
    clearFilters(); dash.at = null; dash.measure = measure || 'spend';
    if (cat) dash.cats.add(cat);
    const change = {};
    if (rangeOf(periodNow()).months.length < 12 || !rangeOf(periodNow()).months.includes(localIso().slice(0, 7))) change.trendMonths = '12';
    if (rangeOf(periodNow()).months.length > 24) change.trendMonths = '12';
    if (currencyNow().current !== currency) change.trendCurrency = currency;
    if (Object.keys(change).length) savePreferences(change);
    setView('statistics');
    view.querySelector('.dash-main')?.scrollIntoView({ behavior:'smooth', block:'center' });
  };

  const baseSummary = renderSummary;
  renderSummary = function () { baseSummary.apply(this, arguments); renderDashboard(); };
  const baseView = setView;
  setView = function (name) { const result = baseView.apply(this, arguments); if (name === 'statistics') renderDashboard(); else tip.classList.add('hidden'); return result; };
  byId('sign-out').addEventListener('click', () => { clearFilters(); dash.open.clear(); dash.measure = 'spend'; dash.ago = false; dash.at = null; closeBuilder(); });
  view.querySelectorAll('[data-icon]').forEach(node => { if (!node.innerHTML) node.innerHTML = icon(node.dataset.icon); });
  renderDashboard();
})();
