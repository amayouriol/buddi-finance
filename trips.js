// Buddi trips: group expenses by trip, compare trips, count down to the next one.
// Everything here is a view over the ledger app.js already loaded. A trip is only a label on an expense
// (trip_id, trip_kind). Nothing changes how balances, shares or budgets are calculated:
// shared expenses count only your own share, like everywhere else in Buddi.
// Needs supabase/migrations/202612240001_trips.sql. Without it the feature stays hidden and nothing breaks.
(() => {
  const KINDS = [
    { key:'flight', label:'Flight', color:'#161614' },
    { key:'hotel', label:'Hotel', color:'#33550F' },
    { key:'food', label:'Food', color:'#7FA11B' },
    { key:'transport', label:'Transport', color:'#D4F038' },
    { key:'souvenir', label:'Souvenir', color:'#77746C' },
    { key:'activities', label:'Activities', color:'#A8A59C' }
  ];
  const NO_KIND = { key:'', label:'No type', color:'#D2CFC6' };
  // Built-in types plus any text the user typed: those are stored lower-cased and trimmed (max 40 characters).
  const CUSTOM_COLORS = ['#E9F4A6', '#161614', '#33550F', '#7FA11B', '#D4F038', '#77746C', '#A8A59C', '#E9F4A6', '#161614', '#33550F'];
  const hashText = text => { let h = 0; for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  const kindOf = key => KINDS.find(kind => kind.key === key) || (key ? { key, label:key.charAt(0).toUpperCase() + key.slice(1), color:CUSTOM_COLORS[hashText(key) % CUSTOM_COLORS.length] } : NO_KIND);
  const normalizeKind = text => {
    const clean = String(text || '').trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 40).trim();
    const builtIn = KINDS.find(kind => kind.key === clean || kind.label.toLowerCase() === clean);
    return builtIn ? builtIn.key : clean;
  };
  const customKinds = () => [...new Set(state.transactions.map(tx => tx.tripKind).filter(key => key && !KINDS.some(kind => kind.key === key)))].sort();
  const TRAVEL = 'Travel';
  const T = { list:[], ready:false, loaded:false, loading:false, editing:null, curr:'', kindTouched:false, pickPeople:new Map(), extraPeople:[], groupReady:undefined, split:false, fromForm:false, touched:false, confirmDelete:false, selected:null, kindFilter:'', dayFilter:'', showAll:false, openReview:false, openUntagged:false, openGroups:new Set(), locked:null, opening:false };
  const byId = id => document.getElementById(id);
  const isoToday = () => new Date().toLocaleDateString('en-CA');
  const dayNumber = iso => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
  const daysBetween = (from, to) => dayNumber(to) - dayNumber(from);
  const tripDays = trip => trip.start_date && trip.end_date ? daysBetween(trip.start_date, trip.end_date) + 1 : null;
  const shortDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric' });
  const longDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' });
  const whole = (amount, currency) => new Intl.NumberFormat('en-US', { style:'currency', currency, maximumFractionDigits:0 }).format(Math.round(amount || 0));
  const countsAsSpend = tx => tx.status !== 'draft' && ['personal_expense', 'shared', 'expense_refund'].includes(tx.kind);

  function datesText(trip) {
    if (!trip.start_date && !trip.end_date) return 'dates to be set';
    if (trip.start_date && trip.end_date) {
      const sameYear = trip.start_date.slice(0, 4) === trip.end_date.slice(0, 4);
      return sameYear ? shortDate(trip.start_date) + ' – ' + shortDate(trip.end_date) + ', ' + trip.end_date.slice(0, 4) : longDate(trip.start_date) + ' – ' + longDate(trip.end_date);
    }
    return trip.start_date ? 'from ' + longDate(trip.start_date) : 'until ' + longDate(trip.end_date);
  }
  const tripContaining = date => T.list.find(trip => trip.start_date && trip.end_date && date >= trip.start_date && date <= trip.end_date) || null;

  /* ---------- Load ---------- */
  async function loadTrips() {
    T.loading = true;
    try {
      const trips = await db.from('trips').select('*').order('start_date', { ascending:false, nullsFirst:true });
      // No trips table or no trip columns yet: the migration has not been applied to this database.
      if (trips.error) { T.ready = false; T.list = []; attach(new Map()); return; }
      const rows = await selectAll(() => db.from('transactions').select('id, trip_id, trip_kind, trip_guess').or('trip_id.not.is.null,trip_kind.not.is.null').order('id'));
      if (rows.error) { T.ready = false; T.list = []; attach(new Map()); return; }
      T.list = trips.data;
      T.groupReady = trips.data.length ? 'group_id' in trips.data[0] : undefined;
      T.ready = true;
      attach(new Map(rows.data.map(row => [row.id, row])));
    } catch { T.ready = false; T.list = []; attach(new Map()); }
    finally { T.loading = false; T.loaded = true; }
  }
  function attach(map) {
    for (const tx of state.transactions) { const row = map.get(tx.id); tx.tripId = row?.trip_id || null; tx.tripKind = row?.trip_kind || ''; tx.tripGuess = Boolean(row?.trip_guess); }
  }

  /* ---------- Numbers ---------- */
  // Everything is shown in the main currency so trips in different currencies can be compared.
  function summarize() {
    const main = state.mainCurrency, convert = intoCurrency(main);
    let skipped = 0;
    const stats = new Map(T.list.map(trip => [trip.id, { trip, total:0, kinds:new Map(), count:0 }]));
    for (const tx of state.transactions) {
      if (!tx.tripId || !countsAsSpend(tx)) continue;
      const stat = stats.get(tx.tripId);
      if (!stat) continue;
      const share = personalSpend(tx), value = convert(share, tx.currency);
      if (value === null) { skipped++; continue; }
      stat.total += value; stat.count++;
      stat.kinds.set(tx.tripKind || '', (stat.kinds.get(tx.tripKind || '') || 0) + value);
    }
    for (const stat of stats.values()) {
      const days = tripDays(stat.trip), budget = stat.trip.budget === null ? null : convert(Number(stat.trip.budget), stat.trip.currency);
      stat.days = days; stat.perDay = days ? stat.total / days : null; stat.budget = budget;
    }
    return { main, stats:[...stats.values()], skipped };
  }

  /* ---------- Trips page ---------- */
  function renderTripsView() {
    const view = byId('trips-view');
    if (!view) return;
    const nav = document.querySelector('.nav-item[data-view="trips"]');
    nav?.classList.toggle('hidden', !T.ready);
    if (!T.ready) { byId('trips-body').innerHTML = '<div class="trips-empty"><b>Trips need one database update.</b><span>Apply the local migration <code>202612240001_trips.sql</code> and reload.</span></div>'; return; }
    const { main, stats, skipped } = summarize();
    const sorted = stats.slice().sort((a, b) => b.total - a.total);
    byId('trips-note').textContent = skipped ? skipped + (skipped === 1 ? ' expense is' : ' expenses are') + ' not counted: write an exchange rate in Settings.' : '';
    if (T.selected && !T.list.some(trip => trip.id === T.selected)) T.selected = null;
    if (T.selected) { byId('trips-body').innerHTML = tripDetailMarkup(main, stats.find(stat => stat.trip.id === T.selected)); return; }
    if (!sorted.length) {
      byId('trips-body').innerHTML = guessBanner() + '<div class="trips-empty"><b>No trips yet</b><span>Create one, then tag your Travel expenses with it.</span><button type="button" class="primary-button" data-trip-new>＋ New trip</button></div>' + reviewPanels() + untaggedPanels();
      return;
    }
    const max = Math.max(...sorted.map(stat => stat.total), 1);
    const bars = sorted.map(stat => {
      const parts = [...stat.kinds].sort((a, b) => (a[0] === '') - (b[0] === '') || b[1] - a[1]).map(([key, value]) => '<i style="width:' + (value / max * 100) + '%;background:' + kindOf(key).color + '" title="' + esc(kindOf(key).label + ' · ' + whole(value, main)) + '"></i>').join('');
      return '<button type="button" class="trip-bar-row" data-trip-open="' + esc(stat.trip.id) + '"><span class="trip-bar-name">' + esc(stat.trip.name) + guessBadge(stat.trip) + '</span><span class="trip-bar"><span class="trip-bar-track">' + parts + '</span></span><b>' + whole(stat.total, main) + '</b></button>';
    }).join('');
    const legend = KINDS.concat(customKinds().map(kindOf), [NO_KIND]).map(kind => '<span><i style="background:' + kind.color + '"></i>' + esc(kind.label) + '</span>').join('');
    const rows = sorted.map(stat => {
      const budget = stat.budget === null ? '' : '<small class="' + (stat.total > stat.budget ? 'over' : '') + '">' + Math.round(stat.total / (stat.budget || 1) * 100) + '% of ' + whole(stat.budget, main) + '</small>';
      return '<tr data-trip-open="' + esc(stat.trip.id) + '" tabindex="0"><td><b>' + esc(stat.trip.name) + '</b>' + guessBadge(stat.trip) + budget + '</td><td>' + esc(datesText(stat.trip)) + '</td><td>' + (stat.days ?? '–') + '</td><td><b>' + whole(stat.total, main) + '</b></td><td>' + (stat.perDay === null ? '–' : whole(stat.perDay, main)) + '</td></tr>';
    }).join('');
    byId('trips-body').innerHTML = guessBanner() +
      '<div class="trips-grid"><section class="panel"><div class="panel-heading"><div><h2>Total by trip and by type</h2><p>Only your share of shared expenses. In ' + esc(main) + '.</p></div></div><div class="trip-bars">' + bars + '</div><div class="trip-legend">' + legend + '</div></section>' +
      '<section class="panel"><div class="panel-heading"><div><h2>Compare trips</h2><p>Press a trip to see where the money went.</p></div></div><div class="trip-table-wrap"><table class="trip-table"><thead><tr><th>Trip</th><th>Dates</th><th>Days</th><th>Total</th><th>Per day</th></tr></thead><tbody>' + rows + '</tbody></table></div></section></div>' + reviewPanels() + untaggedPanels();
  }

  const guessBadge = trip => trip.is_guess ? '<span class="trip-guess">guess</span>' : '';
  const guessedList = () => state.transactions.filter(tx => tx.tripGuess && tx.tripId && countsAsSpend(tx));
  function guessBanner() {
    const count = guessedList().length;
    return count ? '<p class="trip-guess-banner">Buddi guessed the trip and type of ' + count + ' expenses from your past Travel history. Nothing is final until you confirm. <button type="button" class="trip-link" data-trip-toggle="review">' + (T.openReview ? 'Hide' : 'Review') + '</button></p>' : '';
  }
  function reviewMarkup() {
    const groups = new Map();
    for (const tx of guessedList()) { if (!groups.has(tx.tripId)) groups.set(tx.tripId, []); groups.get(tx.tripId).push(tx); }
    return T.list.filter(trip => groups.has(trip.id)).map(trip => {
      const list = groups.get(trip.id).sort((a, b) => a.date.localeCompare(b.date));
      return '<details class="panel trip-review" data-trip="' + esc(trip.id) + '"' + (T.openGroups.has(trip.id) ? ' open' : '') + '><summary><span>' + esc(trip.name) + ' · ' + list.length + ' expenses · guessed</span><button type="button" class="primary-button" data-guess-confirm="' + esc(trip.id) + '">Looks right</button></summary>' +
        '<div class="trip-untagged-list">' + list.map(tx => '<div class="trip-untagged-row" data-tx="' + esc(tx.id) + '"><span class="trip-untagged-date">' + esc(shortDate(tx.date) + ' ' + tx.date.slice(0, 4)) + '</span><span class="trip-untagged-title">' + esc(tx.title) + '</span><b>' + esc(money(personalSpend(tx), tx.currency)) + '</b>' +
          '<select aria-label="Trip" data-review="trip">' + tripOptions(tx.tripId) + '</select><select aria-label="Type" data-review="kind">' + kindOptions(tx.tripKind) + '</select></div>').join('') + '</div></details>';
    }).join('');
  }
  async function reviewChange(row) {
    const tx = state.transactions.find(item => item.id === row.dataset.tx);
    if (!tx) return;
    const trip = row.querySelector('[data-review="trip"]').value, kind = row.querySelector('[data-review="kind"]').value;
    const result = await db.from('transactions').update({ trip_id:trip || null, trip_kind:kind || null, trip_guess:false }).eq('id', tx.id);
    if (result.error) { showToast('Could not save: ' + result.error.message); return; }
    tx.tripId = trip || null; tx.tripKind = kind || ''; tx.tripGuess = false;
    renderTrips();
  }
  async function confirmGuess(tripId) {
    const ids = guessedList().filter(tx => tx.tripId === tripId).map(tx => tx.id);
    if (ids.length) {
      const result = await db.from('transactions').update({ trip_guess:false }).in('id', ids);
      if (result.error) { showToast('Could not save: ' + result.error.message); return; }
    }
    const trip = await db.from('trips').update({ is_guess:false }).eq('id', tripId);
    if (trip.error) { showToast('Could not save: ' + trip.error.message); return; }
    await loadTrips();
    renderTrips();
  }

  /* ---------- Trip detail (charts) ---------- */
  const NONE = '__none';
  const reviewPanels = () => T.openReview ? reviewMarkup() : '';
  function untaggedPanels() {
    const count = untaggedList().length;
    if (!count) return '';
    return '<p class="trip-compact"><span>' + count + (count === 1 ? ' Travel expense has' : ' Travel expenses have') + ' no trip yet.</span><button type="button" class="trip-link" data-trip-toggle="untagged">' + (T.openUntagged ? 'Hide' : 'Sort them') + '</button></p>' + (T.openUntagged ? untaggedMarkup() : '');
  }
  function tripItems(tripId) {
    const convert = intoCurrency(state.mainCurrency), items = [];
    for (const tx of state.transactions) {
      if (tx.tripId !== tripId || !countsAsSpend(tx)) continue;
      const value = convert(personalSpend(tx), tx.currency);
      if (value === null) continue;
      items.push({ tx, value, kind:tx.tripKind || '', day:tx.date });
    }
    return items;
  }
  const isoDay = number => new Date(number * 86400000).toISOString().slice(0, 10);
  const tripGroup = trip => trip.group_id ? state.groups.find(group => group.id === trip.group_id) || null : null;
  function friendsMarkup(trip) {
    const group = tripGroup(trip);
    if (!group) return T.groupReady === false ? '' : '<p class="trip-friends"><button type="button" class="trip-link" data-trip-edit="' + esc(trip.id) + '">Travelling with friends? Link a group</button></p>';
    const faces = (group.members || []).map(member => '<span class="trip-friend"><i style="background:' + esc(typeof memberColor === 'function' ? memberColor(member.id) : '#D2CFC6') + '">' + esc(member.display_name.charAt(0).toUpperCase()) + '</i>' + esc(member.display_name) + '</span>').join('');
    return '<p class="trip-friends">Travelling with <b>' + esc(group.name) + '</b> ' + faces + ' <button type="button" class="trip-link" data-trip-edit="' + esc(trip.id) + '">Change</button></p>';
  }
  // Same sign rules as calculateFriendBalances: a positive number is what that person owes you on this trip.
  function splitMarkup(trip) {
    const nets = new Map();
    let any = false;
    for (const tx of state.transactions) {
      if (tx.tripId !== trip.id || tx.kind !== 'shared' || tx.status === 'draft') continue;
      any = true;
      const add = (memberId, amount) => { const key = memberId + ':' + tx.currency, current = nets.get(key) || { memberId, currency:tx.currency, balance:0 }; current.balance += amount; nets.set(key, current); };
      if (tx.payerMemberId) add(tx.payerMemberId, -tx.mine);
      else for (const split of tx.splits || []) add(split.group_member_id, Number(split.share_amount));
    }
    if (!any) return '';
    const rows = [...nets.values()].filter(item => Math.abs(item.balance) >= 0.005 && memberFor(item.memberId)).sort((a, b) => a.currency.localeCompare(b.currency) || memberFor(a.memberId).display_name.localeCompare(memberFor(b.memberId).display_name))
      .map(item => { const name = memberFor(item.memberId).display_name; return '<li><span>' + (item.balance > 0 ? esc(name) + ' owes you' : 'You owe ' + esc(name)) + '</span><b>' + esc(money(Math.abs(item.balance), item.currency)) + '</b></li>'; }).join('');
    return '<section class="panel trip-split"><div class="panel-heading"><div><h2>Split on this trip</h2><p>From the expenses you shared on this trip.</p></div><button type="button" class="cancel-button" data-trip-go="shared">Open Shared with you</button></div>' + (rows ? '<ul class="trip-ex-list">' + rows + '</ul>' : '<p class="trip-none">Nothing is owed on this trip.</p>') + '</section>';
  }
  function tripDetailMarkup(main, stat) {
    const trip = stat.trip, all = tripItems(trip.id), kindF = T.kindFilter, dayF = T.dayFilter;
    const kindMatch = item => !kindF || item.kind === (kindF === NONE ? '' : kindF);
    const dayMatch = item => !dayF || item.day === dayF;
    const forTypes = all.filter(dayMatch), forDays = all.filter(kindMatch), shown = all.filter(item => kindMatch(item) && dayMatch(item));
    const guess = guessBadge(trip);
    const budgetBar = stat.budget === null ? '' : '<div class="trip-budget" role="img" aria-label="' + Math.round(stat.total / (stat.budget || 1) * 100) + '% of budget"><span class="' + (stat.total > stat.budget ? 'over' : '') + '" style="width:' + Math.min(100, stat.total / (stat.budget || 1) * 100) + '%"></span></div><small>' + esc(whole(stat.total, main)) + ' of ' + esc(whole(stat.budget, main)) + ' budget</small>';
    const head = '<section class="panel trip-detail-head"><div><button type="button" class="group-back" data-trip-back aria-label="Back to trips">← Trips</button><h2>' + esc(trip.name) + guess + '</h2><p>' + esc(datesText(trip)) + (stat.days ? ' · ' + stat.days + ' days' : '') + '</p>' + friendsMarkup(trip) + '</div>' +
      '<div class="trip-detail-numbers"><div><small>Total</small><b>' + whole(stat.total, main) + '</b></div><div><small>Per day</small><b>' + (stat.perDay === null ? '–' : whole(stat.perDay, main)) + '</b></div><div><small>Expenses</small><b>' + stat.count + '</b></div></div>' + budgetBar +
      '<div class="trip-detail-actions"><button type="button" class="cancel-button" data-trip-edit="' + esc(trip.id) + '">Edit trip</button><button type="button" class="primary-button" data-trip-register="' + esc(trip.id) + '" data-trip-mode="voice" aria-label="Voice"><span data-icon="mic"></span><span class="qa-label"> Voice</span></button><button type="button" class="secondary-button" data-trip-register="' + esc(trip.id) + '" data-trip-mode="manual" aria-label="Manual"><span data-icon="pencil"></span><span class="qa-label"> Manual</span></button><button type="button" class="secondary-button" data-trip-register="' + esc(trip.id) + '" data-trip-mode="split" aria-label="Split a bill"><span data-icon="users"></span><span class="qa-label"> Split</span></button></div></section>';
    if (!all.length) return head + '<div class="trips-empty"><b>No expenses in this trip yet</b><span>Register one and it will show up here.</span></div>';
    // By type: one row per type, the bar is its share of the biggest one. Respects the day filter.
    const byKind = new Map();
    for (const item of forTypes) byKind.set(item.kind, (byKind.get(item.kind) || 0) + item.value);
    const kindRows = [...byKind].sort((a, b) => b[1] - a[1]);
    const kindMax = Math.max(...kindRows.map(row => row[1]), 1);
    const kindTotal = kindRows.reduce((sum, row) => sum + row[1], 0) || 1;
    const typeChart = kindRows.length ? kindRows.map(([key, value]) => {
      const kind = kindOf(key), id = key === '' ? NONE : key, on = kindF === id;
      return '<button type="button" class="trip-type-row' + (on ? ' on' : '') + '" data-kind-filter="' + esc(id) + '" aria-pressed="' + on + '"><span class="trip-type-name"><i style="background:' + kind.color + '"></i>' + esc(kind.label) + '</span><span class="trip-type-bar"><span style="width:' + (value / kindMax * 100) + '%;background:' + kind.color + '"></span></span><b>' + whole(value, main) + '</b><small>' + Math.round(value / kindTotal * 100) + '%</small></button>';
    }).join('') : '<p class="trip-none">Nothing on this day.</p>';
    // By day: stacked columns, one per day with spend (every day of the trip when it has dates). Respects the type filter.
    const spendDays = new Set(all.map(item => item.day));
    if (trip.start_date && trip.end_date && daysBetween(trip.start_date, trip.end_date) < 62) for (let n = dayNumber(trip.start_date); n <= dayNumber(trip.end_date); n++) spendDays.add(isoDay(n));
    const days = [...spendDays].sort();
    const perDay = new Map(days.map(day => [day, new Map()]));
    for (const item of forDays) { const m = perDay.get(item.day); m.set(item.kind, (m.get(item.kind) || 0) + item.value); }
    const dayTotals = days.map(day => [...perDay.get(day).values()].reduce((sum, value) => sum + value, 0));
    const dayMax = Math.max(...dayTotals, 1);
    let lastMonth = '';
    const dayChart = days.map((day, index) => {
      const total = dayTotals[index], on = dayF === day, month = day.slice(0, 7);
      const label = month !== lastMonth ? shortDate(day) : String(+day.slice(8)); lastMonth = month;
      const segments = [...perDay.get(day)].sort((a, b) => b[1] - a[1]).map(([key, value]) => '<i style="flex:' + value + ';background:' + kindOf(key).color + '"></i>').join('');
      return '<button type="button" class="trip-day' + (on ? ' on' : '') + '" data-day-filter="' + day + '" aria-pressed="' + on + '" aria-label="' + esc(shortDate(day) + ': ' + whole(total, main)) + '" title="' + esc(longDate(day) + ' · ' + whole(total, main)) + '"><span class="trip-day-plot"><span class="trip-day-col" style="height:' + (total ? Math.max(4, total / dayMax * 100) : 0) + '%">' + segments + '</span></span><span class="trip-day-label">' + esc(label) + '</span></button>';
    }).join('');
    // Expenses: only what matches the filters, otherwise the biggest few.
    const active = Boolean(kindF || dayF), limit = T.showAll ? Infinity : active ? 8 : 5;
    const ordered = shown.slice().sort((a, b) => b.value - a.value);
    const rows = ordered.slice(0, limit).map(item => '<li><span class="trip-ex-date">' + esc(shortDate(item.day)) + '</span><span class="trip-ex-title">' + esc(item.tx.title) + '</span><span class="trip-ex-kind"><i style="background:' + kindOf(item.kind).color + '"></i>' + esc(kindOf(item.kind).label) + '</span><b>' + esc(money(item.value, main)) + '</b></li>').join('');
    const chips = active ? '<div class="trip-chips">' + (kindF ? '<span class="trip-chip">' + esc(kindOf(kindF === NONE ? '' : kindF).label) + ' <button type="button" aria-label="Clear type filter" data-clear-filter="kind">×</button></span>' : '') + (dayF ? '<span class="trip-chip">' + esc(longDate(dayF)) + ' <button type="button" aria-label="Clear day filter" data-clear-filter="day">×</button></span>' : '') + '<span class="trip-chip-total">' + shown.length + ' expenses · ' + esc(whole(shown.reduce((sum, item) => sum + item.value, 0), main)) + '</span><button type="button" class="trip-link" data-clear-filter="all">Clear all</button></div>' : '';
    const more = ordered.length > limit ? '<button type="button" class="trip-link" data-trip-showall>Show all ' + ordered.length + '</button>' : T.showAll && ordered.length > (active ? 8 : 5) ? '<button type="button" class="trip-link" data-trip-showall>Show fewer</button>' : '';
    return head + splitMarkup(trip) + '<div class="trips-grid"><section class="panel"><div class="panel-heading"><div><h2>By type</h2><p>Press a type to zoom in.</p></div></div><div class="trip-types">' + typeChart + '</div></section>' +
      '<section class="panel"><div class="panel-heading"><div><h2>By day</h2><p>Press a day to zoom in.</p></div></div><div class="trip-days" role="group" aria-label="Spending by day">' + dayChart + '</div></section></div>' +
      '<section class="panel"><div class="panel-heading"><div><h2>' + (active ? 'Matching expenses' : 'Biggest expenses') + '</h2></div></div>' + chips + (rows ? '<ul class="trip-ex-list">' + rows + '</ul>' : '<p class="trip-none">Nothing matches these filters.</p>') + more + '</section>';
  }

  function untaggedList() {
    return state.transactions.filter(tx => countsAsSpend(tx) && tx.category === TRAVEL && !tx.tripId).sort((a, b) => b.date.localeCompare(a.date));
  }
  function tripOptions(selected) {
    return '<option value="">No trip</option>' + T.list.map(trip => '<option value="' + esc(trip.id) + '"' + (trip.id === selected ? ' selected' : '') + '>' + esc(trip.name) + '</option>').join('');
  }
  function kindOptions(selected, withNew = false) {
    const all = KINDS.map(kind => kind.key).concat(customKinds().filter(key => !KINDS.some(kind => kind.key === key)));
    if (selected && !all.includes(selected)) all.push(selected);
    return '<option value="">No type</option>' + all.map(key => '<option value="' + esc(key) + '"' + (key === selected ? ' selected' : '') + '>' + esc(kindOf(key).label) + '</option>').join('') + (withNew ? '<option value="__newkind">＋ New type…</option>' : '');
  }
  function untaggedMarkup() {
    const list = untaggedList();
    if (!list.length) return '';
    const shown = list.slice(0, 40);
    return '<section class="panel trip-untagged"><div class="panel-heading"><div><h2>Travel expenses without a trip</h2><p>' + list.length + (list.length === 1 ? ' expense is' : ' expenses are') + ' not in any trip yet. Pick the trip and type for each one; nothing changes until you do.</p></div></div>' +
      '<div class="trip-untagged-list">' + shown.map(tx => '<div class="trip-untagged-row" data-tx="' + esc(tx.id) + '"><span class="trip-untagged-date">' + esc(shortDate(tx.date) + ' ' + tx.date.slice(0, 4)) + '</span><span class="trip-untagged-title">' + esc(tx.title) + '</span><b>' + esc(money(personalSpend(tx), tx.currency)) + '</b>' +
        '<select aria-label="Trip" data-untagged="trip">' + tripOptions('') + '<option value="__new">＋ New trip…</option></select><select aria-label="Type" data-untagged="kind">' + kindOptions('') + '</select></div>').join('') + '</div>' +
      (list.length > shown.length ? '<p class="trip-more">Showing the latest ' + shown.length + '. Tag these and the rest appear.</p>' : '') + '</section>';
  }
  async function tagUntagged(row) {
    const tx = state.transactions.find(item => item.id === row.dataset.tx);
    if (!tx) return;
    const tripSelect = row.querySelector('[data-untagged="trip"]');
    if (tripSelect.value === '__new') { tripSelect.value = ''; openTripModal(null); return; }
    const trip = tripSelect.value, kind = row.querySelector('[data-untagged="kind"]').value;
    if (!trip && !kind) return;
    const result = await db.from('transactions').update({ trip_id:trip || null, trip_kind:kind || null, trip_guess:false }).eq('id', tx.id);
    if (result.error) { showToast('Could not save: ' + result.error.message); return; }
    tx.tripId = trip || null; tx.tripKind = kind || ''; tx.tripGuess = false;
    renderTrips();
  }

  /* ---------- Home ---------- */
  function homeTrip() {
    const today = isoToday();
    const dated = T.list.filter(trip => trip.start_date);
    const active = dated.find(trip => trip.start_date <= today && (trip.end_date || trip.start_date) >= today);
    if (active) return { trip:active, phase:'active' };
    const next = dated.filter(trip => trip.start_date > today).sort((a, b) => a.start_date.localeCompare(b.start_date))[0];
    return next ? { trip:next, phase:'upcoming' } : null;
  }
  function renderHome() {
    // The next trip is the first block of Home, right under the greeting.
    const heading = document.querySelector('#overview-view .page-heading');
    let card = byId('trip-home');
    if (!card) {
      if (!heading) return;
      heading.insertAdjacentHTML('afterend', '<section class="trip-home hidden" id="trip-home" aria-label="Next trip"></section>');
      card = byId('trip-home');
    } else if (heading && card.previousElementSibling !== heading) heading.after(card);
    const found = T.ready ? homeTrip() : null;
    card.classList.toggle('hidden', !found);
    if (!found) return;
    const { trip, phase } = found, today = isoToday(), { main, stats } = summarize(), stat = stats.find(item => item.trip.id === trip.id);
    let headline;
    if (phase === 'active') headline = trip.end_date ? 'Day ' + (daysBetween(trip.start_date, today) + 1) + ' of ' + tripDays(trip) : 'Happening now';
    else { const left = daysBetween(today, trip.start_date); headline = left === 1 ? 'tomorrow' : 'in ' + left + ' days'; }
    const spent = stat ? stat.total : 0;
    const line = trip.budget !== null && stat?.budget !== null ? 'Spent ' + whole(spent, main) + ' of ' + whole(stat.budget, main) + ' budget' : spent ? 'Spent ' + whole(spent, main) + ' so far' : 'Nothing spent yet';
    card.innerHTML = '<div><span class="trip-home-label">' + (phase === 'active' ? 'Trip in progress' : 'Next trip') + '</span><strong>' + esc(trip.name) + ' · ' + esc(headline) + '</strong><small>' + esc(datesText(trip)) + ' · ' + esc(line) + '</small></div>' +
      '<div class="trip-home-actions"><button type="button" class="primary-button trip-home-register" data-trip-register="' + esc(trip.id) + '" data-trip-mode="voice" aria-label="Voice"><span data-icon="mic"></span><span class="qa-label"> Voice</span></button><button type="button" class="trip-home-register trip-home-manual" data-trip-register="' + esc(trip.id) + '" data-trip-mode="manual" aria-label="Manual"><span data-icon="pencil"></span><span class="qa-label"> Manual</span></button><button type="button" class="trip-home-register trip-home-manual" data-trip-register="' + esc(trip.id) + '" data-trip-mode="split" aria-label="Split a bill"><span data-icon="users"></span><span class="qa-label"> Split</span></button></div>';
    drawIcons(card);
  }

  /* ---------- Expense form ---------- */
  function ensureFormFields() {
    if (byId('trip-fields')) return;
    const anchor = byId('category-field')?.closest('.form-row');
    if (!anchor) return;
    anchor.insertAdjacentHTML('afterend',
      '<div class="form-row hidden" id="trip-fields"><label class="field-label">Trip<select id="trip-select"></select></label><label class="field-label">Type<select id="trip-kind">' + kindOptions('', true) + '</select></label>' +
      '<div class="trip-kind-chips" id="trip-kind-chips"></div><div class="trip-newkind hidden" id="trip-newkind"><input type="text" id="trip-newkind-input" maxlength="40" placeholder="Visa, Insurance" aria-label="New type name" autocomplete="off"><button type="button" class="cancel-button" id="trip-newkind-add">Add</button><button type="button" class="cancel-button" id="trip-newkind-cancel">Cancel</button></div></div>');
    byId('trip-kind').addEventListener('change', event => { if (event.target.value === '__newkind') openNewKind(); else closeNewKind(); renderKindChips(); });
    byId('trip-newkind-add').addEventListener('click', addNewKind);
    byId('trip-newkind-cancel').addEventListener('click', cancelNewKind);
    byId('trip-newkind-input').addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); addNewKind(); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelNewKind(); }
    });
    byId('trip-select').addEventListener('change', event => {
      if (event.isTrusted) T.touched = true;
      if (event.target.value === '__new') { event.target.value = ''; openTripModal(null, true); return; }
      syncTripFields();
    });
    for (const id of ['category', 'date']) byId(id).addEventListener('change', () => syncTripFields());
    byId('expense-form').addEventListener('reset', () => { T.touched = false; clearLock(); closeNewKind(); setTimeout(() => syncTripFields(), 0); });
  }
  function setKindSelect(selected) {
    const select = byId('trip-kind');
    if (!select) return;
    select.innerHTML = kindOptions(selected || '', true);
    select.value = selected || '';
    renderKindChips();
  }
  function openNewKind() {
    byId('trip-newkind').classList.remove('hidden');
    byId('trip-newkind-input').value = '';
    byId('trip-newkind-input').focus();
  }
  function closeNewKind() { byId('trip-newkind')?.classList.add('hidden'); }
  function cancelNewKind() { closeNewKind(); byId('trip-kind').value = ''; renderKindChips(); }
  // Quick register shows the type as tappable chips; the select underneath stays the one source of truth.
  function renderKindChips() {
    const box = byId('trip-kind-chips'), select = byId('trip-kind');
    if (!box || !select) return;
    const value = select.value === '__newkind' ? '' : select.value;
    box.innerHTML = [...select.options].map(option => option.value).filter(key => key && key !== '__newkind').map(key => '<button type="button" class="trip-chip-kind" data-kind-chip="' + esc(key) + '" aria-pressed="' + (key === value) + '">' + esc(kindOf(key).label) + '</button>').join('') + '<button type="button" class="trip-chip-kind" data-kind-chip="__newkind">＋ New</button>';
  }
  function addNewKind() {
    const kind = normalizeKind(byId('trip-newkind-input').value);
    if (!kind) { cancelNewKind(); return; }
    const select = byId('trip-kind');
    if (![...select.options].some(option => option.value === kind)) select.add(new Option(kindOf(kind).label, kind), select.querySelector('option[value="__newkind"]'));
    select.value = kind;
    closeNewKind();
    renderKindChips();
  }
  function fillTripSelect(selected) {
    const select = byId('trip-select');
    select.innerHTML = tripOptions(selected) + '<option value="__new">＋ New trip…</option>';
    select.value = selected || '';
  }
  // Shown for Travel, or when the date falls inside a trip. Prefilled with that trip until you choose.
  function syncTripFields() {
    ensureFormFields();
    const row = byId('trip-fields');
    if (!row) return;
    if (T.locked && T.ready) { fillTripSelect(T.locked); row.classList.remove('hidden'); return; }
    const kinds = ['personal_expense', 'shared_expense', 'expense_refund'];
    const category = byId('category').value, date = byId('date').value, inTrip = date ? tripContaining(date) : null;
    const chosen = byId('trip-select').value && byId('trip-select').value !== '__new' ? byId('trip-select').value : '';
    // Until you pick a trip yourself, the form follows the date: inside a trip's dates it is that trip, outside it is none.
    let wanted = chosen;
    if (!T.touched && !state.editingTransactionId) wanted = inTrip ? inTrip.id : '';
    const visible = T.ready && kinds.includes(state.entryKind) && (category === TRAVEL || Boolean(inTrip) || Boolean(wanted));
    if (visible) fillTripSelect(wanted);
    row.classList.toggle('hidden', !visible);
  }
  // What the form saves. {} when the database has no trip columns, so older databases keep working.
  function tripFields() {
    if (!T.ready) return {};
    if (T.locked) return { trip_id:T.locked, trip_kind:(byId('trip-kind').value === '__newkind' ? '' : normalizeKind(byId('trip-kind').value)) || null, trip_guess:false };
    const row = byId('trip-fields');
    if (!row || row.classList.contains('hidden')) return { trip_id:null, trip_kind:null, trip_guess:false };
    const trip = byId('trip-select').value;
    return { trip_id:trip && trip !== '__new' ? trip : null, trip_kind:(byId('trip-kind').value === '__newkind' ? '' : normalizeKind(byId('trip-kind').value)) || null, trip_guess:false };
  }
  async function applyTripFields(id) {
    const fields = tripFields();
    if (!Object.keys(fields).length) return;
    const result = await db.from('transactions').update(fields).eq('id', id);
    if (result.error) throw result.error;
  }
  function tripEditFill(tx) {
    clearLock();
    ensureFormFields();
    T.touched = true;
    if (T.ready) { fillTripSelect(tx.tripId || ''); setKindSelect(tx.tripKind || ''); closeNewKind(); }
    syncTripFields();
    if (T.ready) { fillTripSelect(tx.tripId || ''); setKindSelect(tx.tripKind || ''); closeNewKind(); }
  }
  // Quick register: the same Voice / Manual choice as the Add button, with Travel and the trip fixed.
  function clearLock() {
    T.locked = null;
    byId('transaction-modal')?.classList.remove('trip-locked');
    byId('trip-lock-chip')?.classList.add('hidden');
    byId('trip-split-choice')?.classList.add('hidden');
    byId('transaction-modal')?.classList.remove('trip-split-form', 'trip-lock-expanded');
    T.split = false; T.kindTouched = false;
  }
  function applyLock() {
    if (!T.locked) return;
    const trip = T.list.find(item => item.id === T.locked);
    if (!trip) { clearLock(); return; }
    if (state.editingTransactionId) { clearLock(); return; }
    byId('transaction-modal').classList.add('trip-locked');
    byId('expense-form').querySelector('button[type="submit"]').innerHTML = 'Save expense <span>→</span>';
    renderKindChips(); updateQuickLine();
    const chip = byId('trip-lock-chip');
    chip.textContent = TRAVEL + ' · ' + trip.name;
    chip.classList.remove('hidden');
    const group = tripGroup(trip), splitting = Boolean(T.split);
    const choice = byId('trip-split-choice');
    choice.innerHTML = '<button type="button" data-trip-split="0" aria-pressed="' + !splitting + '">Just me</button><button type="button" data-trip-split="1" aria-pressed="' + splitting + '">Split with ' + (group ? esc(group.name) : 'people') + '</button>' +
      (group || T.groupReady === false ? '' : '<button type="button" class="trip-link" data-trip-edit="' + esc(trip.id) + '">Link a group</button>');
    choice.classList.toggle('hidden', !choice.innerHTML);
    const wanted = splitting ? 'shared_expense' : 'personal_expense';
    if (state.entryKind !== wanted && typeof setKind === 'function') setKind(wanted);
    byId('transaction-modal').classList.toggle('trip-split-form', Boolean(splitting && group));
    if (splitting && group) fillSplitGroup(group);
    sortAccountOptions(T.curr || trip.currency); renderCurrencyToggle();
    const select = byId('category');
    if (![...select.options].some(option => option.value === TRAVEL)) select.add(new Option(TRAVEL, TRAVEL));
    select.value = TRAVEL;
    T.touched = true;
    syncTripFields();
  }
  // Same fields the 'Use group' shortcut fills: group mode, the group's name and its people. The shared form handles the rest.
  function fillSplitGroup(group) {
    const modeButton = document.querySelector('[data-share-mode="group"]');
    if (state.shareMode !== 'group' && modeButton) modeButton.click();
    const name = byId('group-name'), friends = byId('friends');
    if (name.value !== group.name) name.value = group.name;
    if (!friends.value.trim()) { friends.value = (group.members || []).map(member => member.display_name).join(', '); friends.dispatchEvent(new Event('input', { bubbles:true })); }
    if (typeof updateSplitPreview === 'function') updateSplitPreview();
  }
  function updateQuickLine() {
    const text = byId('trip-quick-text');
    if (!text) return;
    const date = byId('date').value;
    text.textContent = 'Date: ' + (!date || date === isoToday() ? 'today' : shortDate(date));
  }
  // The account used for the latest expense in the trip's currency, else the first account.
  // The most recently used account whose own currency is the one asked for.
  function accountIdFor(currency) {
    const fits = id => state.accounts.some(account => account.id === id && account.currency === currency);
    let best = null;
    for (const tx of state.transactions) if (tx.accountId && fits(tx.accountId) && countsAsSpend(tx) && (!best || tx.date > best.date)) best = tx;
    return best?.accountId || state.accounts.find(account => account.currency === currency)?.id || '';
  }
  function defaultAccountId(trip) { return accountIdFor(trip.currency) || state.accounts[0]?.id || ''; }
  function setAccount(id) {
    const select = byId('account');
    if (!id || ![...select.options].some(option => option.value === id) || select.value === id) return;
    select.value = id;
    select.dispatchEvent(new Event('change', { bubbles:true }));
  }
  // Accounts in the trip's (or spoken) currency come first in the list.
  function sortAccountOptions(currency) {
    const select = byId('account');
    if (!select || !currency) return;
    const options = [...select.options], rank = option => state.accounts.find(account => account.id === option.value)?.currency === currency ? 0 : 1;
    const sorted = options.map((option, index) => ({ option, index })).sort((a, b) => rank(a.option) - rank(b.option) || a.index - b.index).map(item => item.option);
    if (sorted.every((option, index) => option === options[index])) return;
    const value = select.value;
    for (const option of sorted) select.appendChild(option);
    select.value = value;
  }
  // USD | PEN next to the amount; pressing one switches to the most recent account in that currency.
  function renderCurrencyToggle() {
    const box = byId('trip-currency-toggle');
    if (!box) return;
    const current = state.accounts.find(account => account.id === byId('account').value)?.currency || '';
    const currencies = [...new Set(state.accounts.map(account => account.currency))];
    box.innerHTML = currencies.map(code => '<button type="button" data-trip-currency="' + esc(code) + '" aria-pressed="' + (code === current) + '">' + esc(code) + '</button>').join('');
  }
  /* ---------- Voice inside the trip form ---------- */
  const SPOKEN_SHARE = /por m[ií] y por|para m[ií] y|entre .+ y (?:yo|m[ií])|\bme and\b|\bboth of us\b|\bpor (?:los|las) dos\b|\bpor (?:ambos|nosotros)\b|\bpago por (?:los|las) dos\b|\bcon [A-ZÁÉÍÓÚÑ][a-záéíóúñ]+|\bwith [A-Z][a-z]+|compartid|dividi|repart|\bsplit\b|\bshared\b/;
  function spokenCurrency(text) {
    const said = String(text || '').toLowerCase();
    if (/\bs\/|\bsoles?\b|\bpen\b/.test(said)) return 'PEN';
    // Words and symbols for other currencies. "$" alone stays USD; named pesos/dollars are checked first.
    const named = [[/\bpesos? mexicanos?\b|\bmexican pesos?\b|\bmxn\b/, 'MXN'], [/\bpesos? argentinos?\b|\bargentine pesos?\b|\bars\b/, 'ARS'], [/\bpesos? chilenos?\b|\bchilean pesos?\b|\bclp\b/, 'CLP'], [/\bpesos? colombianos?\b|\bcolombian pesos?\b|\bcop\b/, 'COP'],
      [/\bd[oó]lares? canadienses?\b|\bcanadian dollars?\b|\bcad\b/, 'CAD'], [/\bd[oó]lares? australianos?\b|\baustralian dollars?\b|\baud\b/, 'AUD'], [/€|\beuros?\b|\beur\b/, 'EUR'], [/£|\blibras?\b|\bpounds?\b|\bgbp\b/, 'GBP'],
      [/¥|\byenes?\b|\byen\b|\bjpy\b/, 'JPY'], [/\bfrancos? suizos?\b|\bswiss francs?\b|\bchf\b/, 'CHF'], [/\breales?\b|\breais\b|\bbrl\b/, 'BRL'], [/\byuanes?\b|\byuan\b|\bcny\b/, 'CNY']];
    for (const [pattern, code] of named) if (pattern.test(said)) return code;
    const written = said.toUpperCase().match(/\b[A-Z]{3}\b/g) || [];
    const listed = written.find(code => ['USD', 'PEN', 'EUR', 'MXN', 'ARS', 'CLP', 'COP', 'BRL', 'GBP', 'JPY', 'CAD', 'CHF', 'AUD', 'CNY', 'UYU', 'BOB'].includes(code));
    if (listed && listed !== 'USD') return listed;
    if (/\$|\bd[oó]lar(?:es)?\b|\bdollars?\b|\busd\b|\bbucks?\b/.test(said)) return 'USD';
    return '';
  }
  // Same keyword rules as the guessed-trips seed.
  function inferKind(text) {
    const said = String(text || '').toLowerCase();
    if (!said.trim()) return '';
    if (/vuelo|flight|pasaje a[eé]reo|\bavi[oó]n\b/.test(said)) return 'flight';
    if (/tour|zip|lancha|saona|xplor|excursi[oó]n|entrada|sombrilla/.test(said)) return 'activities';
    if (/parking|parqueo|taxi|transp|uber|\bbus\b|flixbus|gasolina|peaje|alquiler (?:de )?carro|waymo/.test(said)) return 'transport';
    if (/hotel|airbnb|hospedaje|alojamiento/.test(said)) return 'hotel';
    if (/souven|regalo|compras|ropa|sephora|ulta|polo|zapatill|tienda/.test(said)) return 'souvenir';
    if (/comid|food|almuerzo|cena\b|restaurante|desayuno|brunch|helado|bebida|trago|tacos/.test(said)) return 'food';
    return '';
  }
  const baseApplyAiDraft = applyAiDraft;
  applyAiDraft = function (draft) {
    if (!T.locked) return baseApplyAiDraft.apply(this, arguments);
    const trip = T.list.find(item => item.id === T.locked), group = trip ? tripGroup(trip) : null, said = draft.transcript || '';
    const people = (draft.participants || []).filter(name => name && !/^(you|yo|me|mi|mí)$/i.test(String(name).trim()));
    // Paying for someone else too is a split, even when no group or split is mentioned.
    const shared = draft.transactionType === 'shared_expense' || people.length > 0 || SPOKEN_SHARE.test(said);
    T.split = shared;
    const spoken = /^[A-Z]{3}$/.test(draft.currency || '') ? draft.currency : spokenCurrency(said);
    const next = Object.assign({}, draft, { transactionType:shared ? 'shared_expense' : 'personal_expense' });
    if (spoken) next.currency = spoken;
    if (shared) {
      if (group) { next.groupName = group.name; next.participants = people.length ? people : (group.members || []).map(member => member.display_name); }
      else next.participants = people;
      if (next.payer !== 'someone_else') next.payer = 'you';
    } else { next.groupName = ''; next.participants = []; }
    const filled = baseApplyAiDraft.call(this, next);
    // Currency: the spoken one, else the trip's. Pick the most recently used account in it if the form ended up elsewhere.
    const wanted = spoken || trip?.currency || '';
    const account = state.accounts.find(item => item.id === byId('account').value);
    if (wanted && (!account || account.currency !== wanted) && (spoken || !byId('account').closest('label')?.classList.contains('ai-filled'))) setAccount(accountIdFor(wanted));
    if (wanted) T.curr = wanted;
    // Type chip from what was said, unless the person already tapped one.
    if (!T.kindTouched) {
      const known = KINDS.some(kind => kind.key === normalizeKind(draft.tripKind || draft.trip_kind)) ? normalizeKind(draft.tripKind || draft.trip_kind) : '';
      const kind = known || inferKind(draft.description) || inferKind(said);
      if (kind) setKindSelect(kind);
    }
    applyLock();
    // The amount is the thing to check: focus it with its text selected, ready to retype.
    setTimeout(() => { const amount = byId('amount'); if (T.locked && amount) { amount.focus(); amount.select?.(); } }, 200);
    return filled;
  };
  // One short line instead of the long list of filled fields while the trip form is open.
  const baseSetAiState = setAiState;
  setAiState = function (stateName, message) { return baseSetAiState.call(this, stateName, T.locked && stateName === 'done' ? 'Filled by AI. Check and save.' : message); };
  function registerForTrip(tripId, mode) {
    if (mode === "split" && !tripGroup(T.list.find(item => item.id === tripId) || {})) {
      const trip = T.list.find(item => item.id === tripId);
      if (trip) { openTripModal(trip); showToast("Link a group to split"); setTimeout(() => byId("trip-group")?.focus(), 120); }
      return;
    }
    T.split = false;
    T.locked = tripId; T.opening = true;
    try { openModal(mode === "manual" || mode === "split" ? "personal_expense" : undefined); if (mode === "voice") toggleVoiceRecording(); } finally { T.opening = false; }
    byId('transaction-modal').classList.remove('trip-lock-expanded');
    if (mode === 'split') T.split = true;
    const tripNow = T.list.find(item => item.id === tripId) || {};
    T.curr = tripNow.currency || ''; T.kindTouched = false;
    sortAccountOptions(T.curr);
    setAccount(defaultAccountId(tripNow));
    applyLock();
  }

  /* ---------- Trip dialog ---------- */
  function openTripModal(trip, fromForm = false) {
    T.editing = trip ? trip.id : null; T.fromForm = fromForm; T.confirmDelete = false;
    byId('trip-modal-title').textContent = trip ? 'Edit trip' : 'New trip';
    byId('trip-name').value = trip?.name || '';
    byId('trip-start').value = trip?.start_date || '';
    byId('trip-end').value = trip?.end_date || '';
    byId('trip-budget').value = trip?.budget === null || trip?.budget === undefined ? '' : Number(trip.budget).toFixed(2);
    const currencies = [...new Set([state.mainCurrency, ...state.accounts.map(account => account.currency), trip?.currency].filter(Boolean))];
    byId('trip-currency').innerHTML = currencies.map(code => '<option value="' + esc(code) + '">' + esc(code) + '</option>').join('');
    byId('trip-currency').value = trip?.currency || state.mainCurrency;
    fillGroupSelect(trip?.group_id || '');
    byId('trip-group-field').classList.toggle('hidden', T.groupReady === false);
    T.pickPeople = new Map(); T.extraPeople = [];
    byId('trip-group-name').value = '';
    byId('trip-person-add').classList.add('hidden');
    renderTripPeople(); syncGroupUi();
    byId('trip-delete').classList.toggle('hidden', !trip);
    byId('trip-delete').textContent = 'Delete trip';
    byId('trip-error').classList.add('hidden');
    byId('trip-modal').classList.remove('hidden');
    setTimeout(() => byId('trip-name').focus(), 60);
  }
  // People you share the most with come first: how many expenses they appear in, then the most recent one.
  function peopleCandidates() {
    const stats = new Map();
    const touch = (name, date, count) => {
      const clean = String(name || '').trim(), key = clean.toLowerCase();
      if (!clean || key === 'you') return;
      const item = stats.get(key) || { name:clean, count:0, last:'' };
      item.count += count; if (date && date > item.last) item.last = date;
      stats.set(key, item);
    };
    for (const tx of state.transactions) {
      if (tx.payerMemberId) touch(memberFor(tx.payerMemberId)?.display_name, tx.date, 1);
      if (tx.counterpartyMemberId) touch(memberFor(tx.counterpartyMemberId)?.display_name, tx.date, 1);
      for (const split of tx.splits || []) touch(memberFor(split.group_member_id)?.display_name, tx.date, 1);
    }
    for (const member of state.members) touch(member.display_name, '', 0);
    return [...stats.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last) || a.name.localeCompare(b.name));
  }
  // Nicknames: state.prefs.aliases = { 'jonathan': ['jon', 'jony'] }, keyed by the person's name. Members themselves are never touched.
  const aliasKey = name => String(name || '').trim().toLowerCase();
  function aliasesOf(name) { return ((state.prefs.aliases || {})[aliasKey(name)] || []).slice(); }
  function saveAliases(name, list) {
    const all = Object.assign({}, state.prefs.aliases || {});
    if (list.length) all[aliasKey(name)] = list; else delete all[aliasKey(name)];
    savePreferences({ aliases:all });
  }
  function renderAliases() {
    const nameNode = byId('person-name'), sub = byId('person-subtitle');
    if (!nameNode || !sub) return;
    let box = byId('person-aliases');
    if (!box) { sub.insertAdjacentHTML('afterend', '<div class="person-aliases" id="person-aliases"></div>'); box = byId('person-aliases'); }
    const name = nameNode.textContent.trim();
    if (!name || name === 'Person') { box.innerHTML = ''; return; }
    box.dataset.person = name;
    box.innerHTML = '<span class="person-aliases-label">Also called</span>' + aliasesOf(name).map((alias, index) => '<span class="person-alias">' + esc(alias) + '<button type="button" data-alias-remove="' + index + '" aria-label="Remove ' + esc(alias) + '">×</button></span>').join('') +
      '<input type="text" id="person-alias-input" maxlength="30" placeholder="Add a nickname" aria-label="Add a nickname for ' + esc(name) + '"><button type="button" class="cancel-button" id="person-alias-add">Add</button>';
  }
  function addAlias() {
    const box = byId('person-aliases'), input = byId('person-alias-input');
    if (!box || !input) return;
    const value = input.value.trim(), name = box.dataset.person;
    if (!value || aliasKey(value) === aliasKey(name)) { input.value = ''; return; }
    const list = aliasesOf(name);
    if (!list.some(alias => aliasKey(alias) === aliasKey(value))) list.push(value);
    saveAliases(name, list); renderAliases(); byId('person-alias-input')?.focus();
  }
  function renderTripPeople() {
    const box = byId('trip-people');
    if (!box) return;
    const top = peopleCandidates().slice(0, 10).map(item => item.name);
    const names = top.concat(T.extraPeople.filter(name => !top.some(other => other.toLowerCase() === name.toLowerCase())));
    box.innerHTML = names.map(name => {
      const on = T.pickPeople.has(name.toLowerCase());
      return '<button type="button" class="trip-person' + (on ? ' on' : '') + '" data-trip-person="' + esc(name) + '" aria-pressed="' + on + '">' + (on ? '✓ ' : '') + esc(name) + (aliasesOf(name).length ? '<small>' + esc(aliasesOf(name).join(', ')) + '</small>' : '') + '</button>';
    }).join('') + '<button type="button" class="trip-person trip-person-plus" data-trip-person-add>＋ Add person</button>';
  }
  function addTripPerson() {
    const input = byId('trip-person-input'), name = input.value.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!name) return;
    const known = peopleCandidates().find(item => item.name.toLowerCase() === name.toLowerCase());
    const final = known ? known.name : name;
    if (!known && !T.extraPeople.some(other => other.toLowerCase() === name.toLowerCase())) T.extraPeople.push(final);
    T.pickPeople.set(final.toLowerCase(), final);
    input.value = '';
    renderTripPeople();
    input.focus();
  }
  // New group: choose people. Existing group: show who is in it. Just me: nothing.
  function syncGroupUi() {
    const value = byId('trip-group').value, group = state.groups.find(item => item.id === value);
    byId('trip-group-new').classList.toggle('hidden', value !== '__new');
    const members = byId('trip-group-members');
    members.classList.toggle('hidden', !group);
    members.innerHTML = group ? (group.members || []).map(member => '<span class="trip-person">' + esc(member.display_name) + '</span>').join('') || '<small>No people in this group yet.</small>' : '';
  }
  function fillGroupSelect(selected) {
    const groups = state.groups.filter(group => !group.is_direct);
    byId('trip-group').innerHTML = '<option value="">Just me</option>' + groups.map(group => '<option value="' + esc(group.id) + '"' + (group.id === selected ? ' selected' : '') + '>' + esc(group.name) + '</option>').join('') + '<option value="__new">＋ New group…</option>';
    byId('trip-group').value = selected && groups.some(group => group.id === selected) ? selected : '';
  }
  const closeTripModal = () => byId('trip-modal').classList.add('hidden');
  async function saveTrip(event) {
    event.preventDefault();
    const error = byId('trip-error'), button = byId('trip-save');
    const name = byId('trip-name').value.trim(), start = byId('trip-start').value || null, end = byId('trip-end').value || null, budgetText = byId('trip-budget').value;
    const budget = budgetText === '' ? null : Math.round(Number(budgetText) * 100) / 100;
    const fail = message => { error.textContent = message; error.classList.remove('hidden'); };
    if (!name) return fail('Give the trip a name.');
    if (start && end && end < start) return fail('The trip cannot end before it starts.');
    if (budget !== null && !(budget >= 0)) return fail('Enter a budget of zero or more, or leave it empty.');
    button.disabled = true;
    try {
      const fields = { name, start_date:start, end_date:end, budget, currency:byId('trip-currency').value, is_guess:false };
      let createdGroup = false;
      if (T.groupReady !== false) {
        const choice = byId('trip-group').value;
        if (choice === '__new') {
          const people = [...T.pickPeople.values()];
          const group = await findOrCreateGroup(byId('trip-group-name').value.trim() || name, people);
          fields.group_id = group.id; createdGroup = true;
        } else fields.group_id = choice || null;
      }
      const save = payload => T.editing
        ? db.from('trips').update(payload).eq('id', T.editing).select('id').single()
        : db.from('trips').insert(payload).select('id').single();
      let saved = await save(fields);
      // A database without the group column keeps working: save the trip without it.
      if (saved.error && 'group_id' in fields && /group_id/.test(saved.error.message || '')) { delete fields.group_id; T.groupReady = false; saved = await save(fields); }
      if (saved.error) throw saved.error;
      await loadTrips();
      closeTripModal();
      if (createdGroup) renderAll();
      renderTrips();
      applyLock();
      if (T.fromForm) { fillTripSelect(saved.data.id); byId('trip-select').value = saved.data.id; T.touched = true; syncTripFields(); }
      showToast(T.editing ? 'Trip updated.' : 'Trip created.');
    } catch (problem) { fail(problem.message || 'Could not save this trip.'); }
    finally { button.disabled = false; }
  }
  async function deleteTrip() {
    if (!T.editing) return;
    const button = byId('trip-delete');
    // Two presses: the expenses keep everything except the trip label.
    if (!T.confirmDelete) { T.confirmDelete = true; button.textContent = 'Press again to delete (expenses stay)'; return; }
    const result = await db.from('trips').delete().eq('id', T.editing);
    if (result.error) { byId('trip-error').textContent = result.error.message; byId('trip-error').classList.remove('hidden'); return; }
    await loadTrips();
    await loadWorkspaceData();
    closeTripModal();
    renderAll();
    showToast('Trip deleted. Its expenses are still in your records.');
  }

  /* ---------- Wiring ---------- */
  function renderTrips() { renderTripsView(); renderHome(); }
  const baseLoad = loadWorkspaceData;
  loadWorkspaceData = async function () { const result = await baseLoad.apply(this, arguments); await loadTrips(); return result; };
  const baseRender = renderAll;
  renderAll = function () {
    const result = baseRender.apply(this, arguments);
    renderTrips();
    // The first render can happen before the trips arrive: load them once, then draw again.
    if (!T.loaded && !T.loading && state.user) loadTrips().then(() => { renderTrips(); });
    return result;
  };

  document.addEventListener('click', event => {
    const personBtn = event.target.closest('[data-trip-person]'), personPlus = event.target.closest('[data-trip-person-add]'), kindChip = event.target.closest('[data-kind-chip]'), quickChange = event.target.closest('#trip-quick-change');
    if (personBtn) { const name = personBtn.dataset.tripPerson, key = name.toLowerCase(); if (T.pickPeople.has(key)) T.pickPeople.delete(key); else T.pickPeople.set(key, name); renderTripPeople(); return; }
    if (personPlus) { byId('trip-person-add').classList.remove('hidden'); byId('trip-person-input').focus(); return; }
    if (kindChip) {
      const select = byId('trip-kind'), value = kindChip.dataset.kindChip;
      T.kindTouched = true;
      if (value === '__newkind') { select.value = '__newkind'; openNewKind(); } else { closeNewKind(); select.value = select.value === value ? '' : value; }
      renderKindChips();
      return;
    }
    const aliasRemove = event.target.closest('[data-alias-remove]');
    if (aliasRemove) { const box = byId('person-aliases'), list = aliasesOf(box.dataset.person); list.splice(Number(aliasRemove.dataset.aliasRemove), 1); saveAliases(box.dataset.person, list); renderAliases(); return; }
    if (event.target.closest('#person-alias-add')) { addAlias(); return; }
    const currencyBtn = event.target.closest('[data-trip-currency]');
    if (currencyBtn) { T.curr = currencyBtn.dataset.tripCurrency; setAccount(accountIdFor(T.curr)); sortAccountOptions(T.curr); renderCurrencyToggle(); updateQuickLine(); return; }
    if (quickChange) { byId('transaction-modal').classList.toggle('trip-lock-expanded'); return; }
    const splitBtn = event.target.closest('[data-trip-split]');
    if (splitBtn) { T.split = splitBtn.dataset.tripSplit === '1'; applyLock(); return; }
    const open = event.target.closest('[data-trip-open]'), back = event.target.closest('[data-trip-back]'), toggle = event.target.closest('[data-trip-toggle]'), kindBtn = event.target.closest('[data-kind-filter]'), dayBtn = event.target.closest('[data-day-filter]'), clear = event.target.closest('[data-clear-filter]'), showAll = event.target.closest('[data-trip-showall]');
    if (open) { T.selected = open.dataset.tripOpen; T.kindFilter = ''; T.dayFilter = ''; T.showAll = false; renderTrips(); return; }
    if (back) { T.selected = null; T.kindFilter = ''; T.dayFilter = ''; T.showAll = false; renderTrips(); return; }
    if (toggle) { if (toggle.dataset.tripToggle === 'review') T.openReview = !T.openReview; else T.openUntagged = !T.openUntagged; renderTrips(); return; }
    if (kindBtn) { T.kindFilter = T.kindFilter === kindBtn.dataset.kindFilter ? '' : kindBtn.dataset.kindFilter; T.showAll = false; renderTrips(); return; }
    if (dayBtn) { T.dayFilter = T.dayFilter === dayBtn.dataset.dayFilter ? '' : dayBtn.dataset.dayFilter; T.showAll = false; renderTrips(); return; }
    if (clear) { if (clear.dataset.clearFilter !== 'day') T.kindFilter = ''; if (clear.dataset.clearFilter !== 'kind') T.dayFilter = ''; T.showAll = false; renderTrips(); return; }
    if (showAll) { T.showAll = !T.showAll; renderTrips(); return; }
    const go = event.target.closest('[data-trip-go]');
    if (go) { setView(go.dataset.tripGo); return; }
    const confirm = event.target.closest('[data-guess-confirm]');
    if (confirm) { event.preventDefault(); confirmGuess(confirm.dataset.guessConfirm); return; }
    const edit = event.target.closest('[data-trip-edit]'), register = event.target.closest('[data-trip-register]');
    if (event.target.closest('[data-trip-new]')) { openTripModal(null); return; }
    if (register) { registerForTrip(register.dataset.tripRegister, register.dataset.tripMode || ''); return; }
    if (edit) { const trip = T.list.find(item => item.id === edit.dataset.tripEdit); if (trip) openTripModal(trip); }
  });
  document.addEventListener('keydown', event => {
    const row = event.target.closest?.('tr[data-trip-open]');
    if (row && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); row.click(); }
    if (event.key === 'Escape' && !byId('trip-modal').classList.contains('hidden')) closeTripModal();
  });
  document.addEventListener('toggle', event => { const details = event.target; if (details.matches?.('details.trip-review[data-trip]')) { if (details.open) T.openGroups.add(details.dataset.trip); else T.openGroups.delete(details.dataset.trip); } }, true);
  document.addEventListener('change', event => { const row = event.target.closest?.('.trip-untagged-row'); if (row && event.target.matches('[data-untagged]')) tagUntagged(row); if (row && event.target.matches('[data-review]')) reviewChange(row); });
  byId('trip-group').addEventListener('change', event => {
    const isNew = event.target.value === '__new';
    syncGroupUi();
    if (isNew && !byId('trip-group-name').value) byId('trip-group-name').value = byId('trip-name').value.trim();
  });
  byId('trip-person-add-ok').addEventListener('click', addTripPerson);
  byId('trip-person-input').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); addTripPerson(); } });
  byId('trip-form').addEventListener('submit', saveTrip);
  byId('trip-cancel').addEventListener('click', closeTripModal);
  byId('trip-close').addEventListener('click', closeTripModal);
  byId('trip-delete').addEventListener('click', deleteTrip);
  ensureFormFields();
  byId('expense-form').insertAdjacentHTML('afterbegin', '<p class="trip-lock-chip hidden" id="trip-lock-chip"></p><div class="trip-split-choice hidden" id="trip-split-choice"></div><p class="trip-quick-line" id="trip-quick-line"><span id="trip-quick-text"></span> · <button type="button" class="trip-link" id="trip-quick-change">change</button></p>');
  // Hooks for the compact quick-register layout (CSS only changes anything while a trip is locked).
  byId('amount').closest('.form-row')?.classList.add('trip-amount-row');
  byId('amount').closest('label')?.classList.add('trip-amount-field');
  byId('amount').closest('label')?.insertAdjacentHTML('beforeend', '<span class="trip-currency-toggle" id="trip-currency-toggle"></span>');
  byId('account').closest('.form-row')?.classList.add('trip-account-row');
  byId('date').closest('label')?.classList.add('trip-date-field');
  byId('description').closest('label')?.classList.add('trip-name-field');
  for (const id of ['date', 'account']) byId(id).addEventListener('change', updateQuickLine);
  byId('account').addEventListener('change', renderCurrencyToggle);
  // Any way of opening the form other than the trip button drops the lock.
  const baseOpenModal = openModal;
  openModal = function () { if (!T.opening) clearLock(); return baseOpenModal.apply(this, arguments); };
  // Voice fills the category by itself and can change the type: put the lock back before saving and when the entry mode changes.
  byId('expense-form').addEventListener('submit', () => applyLock(), true);
  new MutationObserver(() => { applyLock(); if (T.locked && byId('transaction-modal').dataset.entry === 'manual') setTimeout(() => byId('amount')?.focus(), 120); }).observe(byId('transaction-modal'), { attributes:true, attributeFilter:['data-entry'] });
  // The Trips item in the sidebar always lands on the overview, never on a trip left open earlier.
  document.querySelector('.nav-item[data-view="trips"]')?.addEventListener('click', () => { T.selected = null; T.kindFilter = ''; T.dayFilter = ''; T.showAll = false; renderTrips(); });
  if (byId('person-name')) new MutationObserver(renderAliases).observe(byId('person-name'), { childList:true, characterData:true, subtree:true });
  document.addEventListener('keydown', event => { if (event.key === 'Enter' && event.target.id === 'person-alias-input') { event.preventDefault(); addAlias(); } });
  renderAliases();
  drawIcons(document.querySelector('.nav-item[data-view="trips"]') || document);

  window.buddiTrips = { load:loadTrips, render:renderTrips };
  window.syncTripFields = syncTripFields;
  window.tripFields = tripFields;
  window.applyTripFields = applyTripFields;
  window.tripEditFill = tripEditFill;
  if (state.user) loadTrips().then(renderTrips);
})();
