/* The phone version: a side menu that follows the finger, and sections that fold so a page is not one long scroll. Loaded last. */
(function () {
  const phone = window.matchMedia('(max-width:820px)');
  const sidebar = document.getElementById('sidebar'), main = document.querySelector('.main-content');

  /* ---------- Side menu: slide right to open it, left to close it ---------- */
  const scrim = document.createElement('div');
  scrim.className = 'mb-scrim';
  document.body.append(scrim);
  const showMenu = open => { sidebar.classList.toggle('open', open); };
  scrim.addEventListener('click', () => showMenu(false));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') showMenu(false); });
  const EDGE = 48; // from here the slide always opens the menu, even on a row that slides itself
  const OWN_SLIDE = '[data-swipe],#person-chart,.dash-scroll-box,.dash-table-wrap,.insight-list,.gc-chart,.rate-plot,.acct-panel,input,select,textarea,.hm-plus';
  // Something wider than its box already scrolls sideways.
  const scrolls = node => { for (let el = node; el && el !== main; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 4 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true; return false; };
  const busy = () => document.body.classList.contains('fan-open') || document.querySelector('.modal-backdrop:not(.hidden),.fan-open');
  let slide = null;
  // A row under the left edge must not slide together with the menu.
  window.addEventListener('pointerdown', event => { if (phone.matches && event.pointerType === 'touch' && event.clientX <= EDGE && !sidebar.contains(event.target) && event.target.closest?.('[data-swipe]')) event.stopPropagation(); }, true);
  document.addEventListener('touchstart', event => {
    slide = null;
    if (!phone.matches || event.touches.length !== 1 || busy()) return;
    const { clientX:x, clientY:y } = event.touches[0], open = sidebar.classList.contains('open');
    if (!open && x > EDGE && (event.target.closest(OWN_SLIDE) || scrolls(event.target))) return;
    slide = { x, y, open, width:sidebar.offsetWidth, at:Date.now(), dx:0, active:false };
  }, { passive:true });
  document.addEventListener('touchmove', event => {
    if (!slide) return;
    if (event.touches.length !== 1) return finish(false);
    const dx = event.touches[0].clientX - slide.x, dy = event.touches[0].clientY - slide.y;
    if (!slide.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { slide = null; return; } // the page is scrolling
      if (Math.abs(dx) < 10) return;
      if (slide.open ? dx > 0 : dx < 0) { slide = null; return; }
      slide.active = true;
      document.body.classList.add('mb-sliding');
    }
    if (event.cancelable) event.preventDefault();
    slide.dx = dx;
    const shown = Math.max(0, Math.min(slide.width, (slide.open ? slide.width : 0) + dx));
    sidebar.style.transform = 'translateX(' + (shown - slide.width) + 'px)';
    scrim.style.opacity = shown / slide.width;
  }, { passive:false });
  function finish(done) {
    if (!slide) return;
    const { active, open, dx, at, width } = slide;
    slide = null;
    if (!active) return;
    document.body.classList.remove('mb-sliding');
    sidebar.style.transform = scrim.style.opacity = '';
    const far = Math.abs(dx) > width * 0.35 || (Math.abs(dx) > 40 && Math.abs(dx) / (Date.now() - at) > 0.4);
    showMenu(done && far ? !open : open);
  }
  document.addEventListener('touchend', () => finish(true));
  document.addEventListener('touchcancel', () => finish(false));

  /* ---------- Sections that fold ---------- */
  // name, the section, its heading, and whether it starts open
  const FOLDS = [
    ['home-spending', '#overview-view .spending-panel', '.hm-head', true],
    ['home-budgets', '#hm-budgets', '.hm-head', false],
    ['home-recent', '#overview-view section:has(>#recent-transactions)', '.hm-head', true],
    ['home-subs', '#subscriptions-panel', '.hm-head', false],
    ['dash-spending', '.dash-main', '.panel-heading', true],
    ['dash-categories', '.dash-side', '.panel-heading', true],
    ['dash-details', '.dash-inside', '.panel-heading', false],
    ['dash-flow', '.dash-pivot', '.panel-heading', false],
    ['dash-own', '.dash-own', '.dash-own-head', false],
    ['worth', '#account-worth', '.worth-head', false],
    ['budget-income', '.budget-section:has([data-add-budget=income])', '.budget-section-head', false],
    ['budget-spending', '.budget-section:has([data-add-budget=expense])', '.budget-section-head', true],
    ['person-chart', '.person-chart-panel', '.panel-heading', true],
    ['group-chart', '.group-top>.panel', '.panel-heading', true],
    ['shared-recent', '#shared-recent', 'h2', true]
  ];
  const KEY = 'buddi-folds';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (error) { /* starts with the defaults */ }
  const isOpen = (name, start) => saved[name] ?? start;
  const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9C7.5 11.5 9.5 13.6 12 15.5C14.6 13.5 16.8 11.3 19 8.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function dress() {
    for (const [name, where, heading, start] of FOLDS) for (const section of document.querySelectorAll(where)) {
      const head = section.querySelector(':scope>' + heading);
      if (!head) continue;
      let button = head.querySelector(':scope>.mb-fold');
      if (!button) {
        button = document.createElement('button');
        button.type = 'button'; button.className = 'mb-fold'; button.dataset.mbFold = name; button.innerHTML = CHEVRON;
        head.append(button);
        head.classList.add('mb-head');
      }
      const open = isOpen(name, start), title = (head.querySelector('h2') || head).textContent.trim();
      if (section.classList.contains('mb-shut') === open) section.classList.toggle('mb-shut', !open);
      if (button.getAttribute('aria-expanded') !== String(open)) { button.setAttribute('aria-expanded', open); button.setAttribute('aria-label', (open ? 'Fold ' : 'Open ') + (name === 'worth' ? 'the breakdown' : title)); }
    }
  }
  function setFold(name, open) {
    saved[name] = open;
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (error) { /* only this visit */ }
    dress();
    if (open) { if (name === 'person-chart') window.dispatchEvent(new Event('resize')); } // drawn again at its real width
  }
  document.addEventListener('click', event => {
    if (!phone.matches) return;
    const head = event.target.closest('.mb-head');
    if (head && (event.target.closest('.mb-fold') || !event.target.closest('button,select,input,a,label,summary'))) {
      const name = head.querySelector(':scope>.mb-fold').dataset.mbFold, fold = FOLDS.find(item => item[0] === name);
      setFold(name, !isOpen(name, fold[3]));
    }
  });
  // Going to a part of the Dashboard from the menu opens it.
  document.addEventListener('click', event => {
    const part = phone.matches && event.target.closest('[data-dash-go]');
    const name = part && { spending:'dash-spending', details:'dash-details', flow:'dash-flow', own:'dash-own' }[part.dataset.dashGo];
    if (name) setFold(name, true);
  }, true);
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; dress(); }); }).observe(main, { childList:true, subtree:true });
  dress();

  /* ---------- Small things only a phone needs ---------- */
  // The Dashboard filters stay behind one button, as in Transactions.
  const filters = document.createElement('button');
  filters.type = 'button'; filters.className = 'mb-filters'; filters.setAttribute('aria-label', 'Filters'); filters.setAttribute('aria-controls', 'dash-filters'); filters.setAttribute('aria-expanded', 'false');
  filters.innerHTML = document.getElementById('transaction-filters-toggle').innerHTML;
  document.querySelector('#statistics-view>.page-heading').append(filters);
  filters.addEventListener('click', () => filters.setAttribute('aria-expanded', document.getElementById('dash-filters').classList.toggle('mb-show')));
  // "New group" sits under the accounts, so the heading keeps one button.
  const group = document.createElement('button');
  group.type = 'button'; group.className = 'mb-new-group'; group.textContent = '+ New group';
  group.addEventListener('click', () => document.getElementById('create-account-group').click());
  document.getElementById('account-page-list').after(group);
  for (const [id, label] of [['dash-create', 'Create with AI'], ['add-account-page', 'Add account'], ['budget-settings', 'Budget settings'], ['add-shared-expense', 'Split an expense']]) document.getElementById(id)?.setAttribute('aria-label', label);
}());
