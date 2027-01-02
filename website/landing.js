// Home page demos. Taylorple data only: nothing here talks to Supabase or reads real records.
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Amounts are whole cents in an ISO currency; symbol and decimals come from the browser.
  const money = (cents, cur = 'USD') => {
    const digits = cur === 'JPY' ? 0 : 2;
    const text = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(cents) / 100);
    return (cents < 0 ? '−' : '') + text;
  };
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // Run a callback while an element is on screen only.
  function whenVisible(el, onShow, onHide) {
    if (!('IntersectionObserver' in window)) { onShow(); return; }
    new IntersectionObserver(entries => entries.forEach(e => (e.isIntersecting ? onShow : onHide || (() => {}))()), { threshold: 0.25 }).observe(el);
  }

  // A signed-in visitor sees "Open app" instead of "Log in" (the key is Supabase's own storage key for this project).
  try {
    if (localStorage.getItem('sb-cqlotsqcraocvyhqkmuf-auth-token')) {
      const link = $('#login-link');
      link.textContent = 'Open app';
      link.href = 'app/';
    }
  } catch (e) { /* storage blocked: keep Log in */ }

  /* ---------- Hero: the phone captures a shared dinner, over and over ---------- */
  (() => {
    const phone = $('#capture-demo');
    if (!phone) return;
    const text = $('#cap-text'), owed = $('#cap-owed'), meter = $('#cap-meter');
    const sentence = 'Dinner 90 with Jamie and Alex';
    let token = 0;
    const set = step => { phone.dataset.step = step; };

    const finalState = () => { text.textContent = sentence; text.classList.remove('ghost'); set('2'); };
    if (reduced) { finalState(); return; }

    async function loop(my) {
      const alive = () => my === token;
      while (alive()) {
        set('0'); text.textContent = 'Say or type an expense'; text.classList.add('ghost'); owed.textContent = '$0.00'; meter.style.width = '0';
        await wait(1100); if (!alive()) return;
        set('1'); text.classList.remove('ghost'); text.textContent = '';
        for (const ch of sentence) { text.textContent += ch; await wait(55); if (!alive()) return; }
        await wait(500); if (!alive()) return;
        set('2'); await wait(1900); if (!alive()) return;
        set('2b'); await wait(600); if (!alive()) return;
        set('3'); await wait(1800); if (!alive()) return;
        set('4');
        // count up what friends owe you
        const start = performance.now();
        await new Promise(res => {
          const tick = now => {
            if (!alive()) return res();
            const k = Math.min(1, (now - start) / 900);
            owed.textContent = money(Math.round(6000 * k));
            meter.style.width = (100 * k) + '%';
            k < 1 ? requestAnimationFrame(tick) : res();
          };
          requestAnimationFrame(tick);
        });
        await wait(2600);
      }
    }
    whenVisible(phone, () => { token++; loop(token); }, () => { token++; });
  })();

  /* ---------- Shared expense, two accounts ---------- */
  (() => {
    const root = $('#duo');
    if (!root) return;
    const amountEl = $('#duo-amount'), pctEl = $('#duo-pct'), pctLabel = $('#duo-pct-label'), curEl = $('#duo-currency');
    const SAM_START = 124000, JAMIE_START = 86000; // cents, made-up balances
    let payer = 'sam';
    const els = id => document.getElementById(id);

    function compute() {
      let total = Math.round((parseFloat(amountEl.value) || 0) * 100);
      total = Math.max(0, Math.min(total, 999900));
      const pct = Number(pctEl.value);
      // Taylor's share rounded to the cent; Jamie takes the remainder so the two always add up exactly.
      const sam = Math.round(total * pct / 100);
      const jamie = total - sam;
      return { total, sam, jamie, pct };
    }

    function render(animate) {
      const { total, sam, jamie, pct } = compute();
      const cur = curEl.value, fmt = c => money(c, cur);
      pctLabel.textContent = pct + '%';
      const samPaid = payer === 'sam';
      // Taylor's phone
      els('a-balance').textContent = fmt(SAM_START - (samPaid ? total : 0));
      els('a-sub').textContent = samPaid ? 'You paid' : 'Jamie paid';
      els('a-amt').textContent = samPaid ? fmt(-total) : '—';
      els('a-mine').textContent = fmt(sam);
      els('a-bal-label').textContent = samPaid ? 'Jamie owes you' : 'You owe Jamie';
      els('a-bal').textContent = fmt(samPaid ? jamie : sam);
      // Jamie's phone
      els('b-balance').textContent = fmt(JAMIE_START - (samPaid ? 0 : total));
      els('b-sub').textContent = samPaid ? 'Paid by Taylor' : 'You paid';
      els('b-amt').textContent = samPaid ? '—' : fmt(-total);
      els('b-mine').textContent = fmt(jamie);
      els('b-bal-label').textContent = samPaid ? 'You owe Taylor' : 'Taylor owes you';
      els('b-bal').textContent = fmt(samPaid ? jamie : sam);
      els('b-toast').textContent = (samPaid ? 'Taylor' : 'Jamie') + ' shared “Dinner” with ' + (samPaid ? 'you' : 'Taylor');
      const owedAmount = samPaid ? jamie : sam;
      const coin = els('duo-coin');
      coin.textContent = fmt(owedAmount);
      if (animate && !reduced) {
        coin.classList.remove('fly', 'back'); void coin.offsetWidth;
        coin.classList.add(samPaid ? 'fly' : 'back');
        const toast = els('b-toast');
        toast.classList.remove('show'); void toast.offsetWidth; toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 2600);
        ['a-bal', 'b-bal', 'a-mine', 'b-mine'].forEach(id => { const n = els(id); n.classList.remove('pop'); void n.offsetWidth; n.classList.add('pop'); });
      }
    }

    curEl.addEventListener('change', () => render(true));
    amountEl.addEventListener('input', () => render(false));
    amountEl.addEventListener('change', () => render(true));
    pctEl.addEventListener('input', () => render(false));
    pctEl.addEventListener('change', () => render(true));
    $$('[data-payer]', root).forEach(btn => btn.addEventListener('click', () => {
      payer = btn.dataset.payer;
      $$('[data-payer]', root).forEach(b => b.classList.toggle('on', b === btn));
      render(true);
    }));
    $('#duo-replay').addEventListener('click', () => render(true));
    render(false);
    let played = false;
    whenVisible(root, () => { if (!played) { played = true; setTimeout(() => render(true), 400); } });
  })();

  /* ---------- Product tour ---------- */
  (() => {
    const tabs = $$('.tour-tabs button'), panes = $$('.tour-pane');
    if (!tabs.length) return;
    const tabsBox = $('.tour-tabs');
    const names = tabs.map(t => t.dataset.tab);
    let current = 0, timer = null, interacted = false, visible = false;

    function fillBars(pane) {
      $$('[data-w]', pane).forEach(el => { el.style.width = '0'; });
      requestAnimationFrame(() => requestAnimationFrame(() => $$('[data-w]', pane).forEach(el => { el.style.width = el.dataset.w + '%'; })));
    }
    function show(i) {
      current = i;
      tabs.forEach((t, k) => { t.classList.toggle('on', k === i); t.setAttribute('aria-selected', k === i); });
      panes.forEach(p => p.classList.toggle('on', p.dataset.pane === names[i]));
      const pane = panes.find(p => p.dataset.pane === names[i]);
      fillBars(pane);
      if (names[i] === 'insights') drawChart();
      schedule();
    }
    function schedule() {
      clearTimeout(timer);
      if (interacted || reduced || !visible) return;
      timer = setTimeout(() => show((current + 1) % tabs.length), 7000);
    }
    tabs.forEach((t, i) => t.addEventListener('click', () => {
      interacted = true; tabsBox.classList.add('paused'); show(i);
    }));
    // Touching a demo stops the auto-advance too.
    $('.tour-stage').addEventListener('pointerdown', () => { interacted = true; tabsBox.classList.add('paused'); clearTimeout(timer); });
    whenVisible($('.tour'), () => { visible = true; show(current); }, () => { visible = false; clearTimeout(timer); });

    /* Accounts: grouped, drag to reorder (mouse and touch) */
    const groups = [
      { name: 'Everyday', items: [
        { n: 'Checking', s: 'Bank', c: 'USD', a: 320050, i: 'C' },
        { n: 'Credit card', s: 'Card', c: 'USD', a: -39840, i: 'K' },
        { n: 'Wallet', s: 'Cash', c: 'EUR', a: 18000, i: 'W' } ] },
      { name: 'Abroad and savings', items: [
        { n: 'Emergency fund', s: 'Savings', c: 'USD', a: 980000, i: 'E' },
        { n: 'Peru account', s: 'Bank', c: 'PEN', a: 410000, i: 'P' },
        { n: 'Mexico account', s: 'Bank', c: 'MXN', a: 1250000, i: 'M' } ] }
    ];
    const list = $('#acc-list');
    function headRow(name) {
      const li = document.createElement('li');
      li.className = 'acc-head'; li.innerHTML = '<span></span><span></span>'; li.firstChild.textContent = name;
      return li;
    }
    groups.forEach(g => {
      list.appendChild(headRow(g.name));
      g.items.forEach(it => {
        const li = document.createElement('li');
        li.className = 'acc-row'; li.dataset.amount = it.a; li.dataset.cur = it.c;
        li.innerHTML = '<span class="ic"></span><span><b></b><small></small></span><span class="amt"></span><span class="grip" aria-hidden="true">⠿</span>';
        li.querySelector('.ic').textContent = it.i;
        li.querySelector('b').textContent = it.n;
        li.querySelector('small').textContent = it.s;
        li.querySelector('.amt').textContent = money(it.a, it.c);
        list.appendChild(li);
      });
    });
    function totals() {
      let head = null, sums = {};
      const flush = () => { if (head) head.lastChild.textContent = Object.entries(sums).map(([c, v]) => money(v, c)).join(' · ') || '—'; };
      $$('#acc-list > li').forEach(li => {
        if (li.classList.contains('acc-head')) { flush(); head = li; sums = {}; }
        else sums[li.dataset.cur] = (sums[li.dataset.cur] || 0) + Number(li.dataset.amount);
      });
      flush();
    }
    totals();

    let drag = null;
    list.addEventListener('pointerdown', e => {
      const grip = e.target.closest('.grip');
      if (!grip) return;
      const row = grip.closest('.acc-row');
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      drag = { row, grip, id: e.pointerId, grab: e.clientY - row.getBoundingClientRect().top };
      row.classList.add('drag');
    });
    list.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const { row } = drag;
      // Put the row where the pointer is: before the first sibling whose middle is below the pointer.
      const others = [...list.children].filter(c => c !== row);
      const target = others.find(c => { const r = c.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
      const prev = row.nextElementSibling;
      if (target) { if (target !== prev) list.insertBefore(row, target); }
      else if (list.lastElementChild !== row) list.appendChild(row);
      // never above the first group title
      if (list.firstElementChild !== list.querySelector('.acc-head')) list.insertBefore(row, list.querySelector('.acc-head').nextSibling);
      row.style.transform = 'none';
      const natural = row.getBoundingClientRect().top;
      row.style.transform = 'translateY(' + (e.clientY - drag.grab - natural) + 'px)';
    });
    const endDrag = e => {
      if (!drag || e.pointerId !== drag.id) return;
      const { row } = drag; drag = null;
      row.classList.remove('drag'); row.style.transform = '';
      row.classList.add('drop'); setTimeout(() => row.classList.remove('drop'), 400);
      totals();
    };
    list.addEventListener('pointerup', endDrag);
    list.addEventListener('pointercancel', endDrag);

    /* Insights: bars per category, two months */
    const months = [
      { label: 'Spent in December', total: '$2,310', data: [['Food', 820], ['Home', 640], ['Move', 310], ['Fun', 290], ['Other', 250]],
        note: ['Food is your biggest category: 35% of the month.', 'Home is steady, mostly rent and bills.', 'Transport is lower than usual.', 'Fun is up a little, mostly shared outings.', 'A mix of small things.'] },
      { label: 'Spent in November', total: '$2,540', data: [['Food', 700], ['Home', 640], ['Move', 480], ['Fun', 420], ['Other', 300]],
        note: ['Food was a bit lower than December.', 'Home was the same: rent and bills.', 'More taxis that month.', 'A concert and two trips out.', 'A mix of small things.'] }
    ];
    let month = 0;
    const chart = $('#chart');
    function drawChart() {
      const m = months[month], max = Math.max(...m.data.map(d => d[1]));
      $('#ins-label').textContent = m.label; $('#ins-total').textContent = m.total;
      $('#ins-note').textContent = 'Tap a bar to see the category.';
      chart.innerHTML = '';
      m.data.forEach(([name, v], k) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'col' + (k === 0 ? ' top' : '');
        b.innerHTML = '<i></i><span></span>'; b.lastChild.textContent = name;
        b.setAttribute('aria-label', name + ' $' + v);
        b.addEventListener('click', () => {
          $$('.col', chart).forEach(c => c.classList.toggle('on', c === b));
          $('#ins-note').innerHTML = '<b>' + name + ' · $' + v.toLocaleString('en-US') + '.</b> ' + m.note[k];
        });
        chart.appendChild(b);
        requestAnimationFrame(() => requestAnimationFrame(() => { b.firstChild.style.height = Math.round(v / max * 100) + '%'; }));
      });
    }
    $$('[data-month]').forEach(btn => btn.addEventListener('click', () => {
      month = Number(btn.dataset.month);
      $$('[data-month]').forEach(b => b.classList.toggle('on', b === btn));
      drawChart();
    }));
  })();

  /* ---------- Gallery ---------- */
  (() => {
    const box = $('#gal'); if (!box) return;
    const shots = [
      { k: 'home', t: 'Home', d: 'Budget progress, what you have and owe, recent movements and spending, at a glance.', m: 'home' },
      { k: 'accounts', t: 'Accounts', d: 'Every bank, card and cash account grouped your way, each in its own currency, with what you owe friends included.', m: 'accounts' },
      { k: 'shared', t: 'Shared with you', d: 'Who owes whom, per person and per group, from trips to household bills.', m: 'shared' },
      { k: 'budgets', t: 'Budgets', d: 'Monthly limits per category, with the year added up for you.', m: 'budgets' },
      { k: 'statistics', t: 'Dashboard', d: 'Spending, income and savings over time, filtered by tapping what interests you.', m: null },
      { k: 'transactions', t: 'Transactions', d: 'Every movement in one searchable list, exportable to CSV.', m: null },
      { k: 'chat', t: 'Buddy Chat', d: 'Ask questions about your own money in plain language.', m: null }
    ];
    const tabs = $('.gal-tabs', box), dImg = $('#gal-desktop'), mImg = $('#gal-mobile'), cap = $('#gal-caption'), phone = $('.gal-phone', box);
    let current = 0, timer = null, stopped = false, visible = false;
    function show(i, fade = true) {
      current = i; const s = shots[i];
      $$('button', tabs).forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', k === i); });
      const apply = () => {
        dImg.src = 'assets/screens/desktop-' + s.k + '.png'; dImg.alt = s.t + ' screen of Buddi';
        if (s.m) { mImg.src = 'assets/screens/mobile-' + s.m + '.png'; mImg.alt = s.t + ' on a phone'; }
        phone.classList.toggle('none', !s.m);
        cap.innerHTML = '<b>' + s.t + '.</b> ' + s.d;
        dImg.classList.remove('swap'); mImg.classList.remove('swap');
      };
      if (fade && !reduced) { dImg.classList.add('swap'); mImg.classList.add('swap'); setTimeout(apply, 220); } else apply();
      schedule();
    }
    function schedule() { clearTimeout(timer); if (stopped || reduced || !visible) return; timer = setTimeout(() => show((current + 1) % shots.length), 6000); }
    shots.forEach((s, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = s.t; b.setAttribute('role', 'tab');
      b.addEventListener('click', () => { stopped = true; show(i); });
      tabs.appendChild(b);
    });
    show(1, false);
    whenVisible(box, () => { visible = true; schedule(); }, () => { visible = false; clearTimeout(timer); });
  })();

  /* ---------- Capture chat: the draft types in ---------- */
  (() => {
    const me = $('#chat-me'), bot = $('#chat-bot');
    if (!me || reduced) return;
    const full = me.textContent;
    let ran = false;
    whenVisible($('#chat'), async () => {
      if (ran) return; ran = true;
      me.textContent = ''; bot.style.opacity = '0'; bot.style.transform = 'translateY(10px)'; bot.style.transition = 'opacity .5s,transform .5s';
      for (const ch of full) { me.textContent += ch; await wait(40); }
      await wait(500);
      bot.style.opacity = '1'; bot.style.transform = 'none';
    });
  })();

  /* ---------- Gentle reveal on scroll ---------- */
  if (!reduced && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 });
    $$('.section-head, .feature, .trust, .about-grid, .rule, .cta-inner').forEach(el => { el.classList.add('reveal'); io.observe(el); });
  }
})();
