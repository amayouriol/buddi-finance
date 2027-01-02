// Split a bill (a restaurant, the supermarket, any purchase) by what each person got: a photo of the receipt plus a sentence, reviewed by hand before saving.
// It is saved as one shared expense, so balances, budgets and connected friends work as with any other.
document.addEventListener('DOMContentLoaded', () => {
  const byId = id => document.getElementById(id), ME = 'me';
  const cents = value => Math.round(Number(value || 0) * 100);
  const same = (a, b) => searchable(String(a).trim()) === searchable(String(b).trim());
  const bill = { file:null, url:'', audio:null, items:[], people:[], recorder:null, stream:null, timer:null, seconds:0, run:0, printed:0, parts:null, drafts:[], canDraft:false, draft:null };
  // Many purchases have no tip, and some no separate tax.
  const extraName = (tax, tip) => tax && tip ? 'Tax and tip' : tip ? 'Tip' : 'Tax';
  const MAX_SECONDS = 300, MAX_WORDS = 6000, clock = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  const label = person => person === ME ? 'You' : person;

  /* ---------- Sums ---------- */
  // Every line in equal parts among who had it; tax and tip in proportion to what each one had. All in cents, so the parts add up exactly.
  // The odd cents of a line went to the same first people every time, so seven equal lines left the first ones paying up to 10 cents more.
  // Now they move along from line to line. Bills saved before that (note version 1) keep the old way, so what they show still adds up to what was saved.
  function partsOf(items) {
    let carry = 0;
    return items.map(item => {
      const parts = splitCents(item.price, item.who.length || 1).map(cents);
      if (items.legacy || parts.length < 2) return parts;
      const count = parts.length, rest = Math.min(...parts) === Math.max(...parts) ? 0 : parts.filter(part => part === Math.max(...parts)).length, base = Math.min(...parts);
      const turn = parts.map(() => base);
      for (let k = 0; k < rest; k += 1) turn[(carry + k) % count] += 1;
      carry += rest;
      return turn;
    });
  }
  function billShares(items, tax, tip) {
    const food = new Map(), eachPart = partsOf(items);
    items.forEach((item, at) => eachPart[at].forEach((part, index) => { const who = item.who[index]; if (who) food.set(who, (food.get(who) || 0) + part); }));
    const total = [...food.values()].reduce((sum, value) => sum + value, 0), extra = cents(tax) + cents(tip);
    if (!items.legacy && total) {
      // Each person's exact part (their share of every line plus their share of tax and tip), rounded together so equal shares come out equal.
      const exactFood = new Map();
      for (const item of items) for (const who of item.who) exactFood.set(who, (exactFood.get(who) || 0) + cents(item.price) / item.who.length);
      const sumFood = [...exactFood.values()].reduce((sum, value) => sum + value, 0), whole = sumFood + extra;
      const people = [...food.keys()].map(who => { const share = exactFood.get(who) || 0, exact = share + extra * share / sumFood; return { who, exact, cents:Math.floor(exact + 1e-9) }; });
      let left = Math.round(whole) - people.reduce((sum, row) => sum + row.cents, 0);
      for (const row of [...people].sort((a, b) => (b.exact - b.cents) - (a.exact - a.cents))) { if (left <= 0) break; row.cents += 1; left -= 1; }
      return people.map(row => { const base = Math.min(food.get(row.who), row.cents); return { who:row.who, food:base / 100, extra:(row.cents - base) / 100, total:row.cents / 100 }; });
    }
    const rows = [...food].map(([who, base]) => { const exact = total ? extra * base / total : 0; return { who, base, extra:Math.floor(exact), rest:exact - Math.floor(exact) }; });
    let left = extra - rows.reduce((sum, row) => sum + row.extra, 0);
    // The same remainder goes first to who has paid least so far, so equal shares stay equal.
    for (const row of [...rows].sort((a, b) => b.rest - a.rest || (a.base + a.extra) - (b.base + b.extra))) { if (left <= 0) break; row.extra += 1; left -= 1; }
    return rows.map(row => ({ who:row.who, food:row.base / 100, extra:row.extra / 100, total:(row.base + row.extra) / 100 }));
  }
  // What one person had. Equal units shared by the same number of people are one line.
  function linesOf(items, who) {
    const lines = new Map(), eachPart = partsOf(items);
    for (const [at, item] of items.entries()) {
      if (!item.who.includes(who)) continue;
      const key = searchable(item.name) + '|' + item.who.length, line = lines.get(key) || { name:item.name, cents:0, people:item.who.length, units:0 };
      line.units += 1; line.cents += eachPart[at][item.who.indexOf(who)];
      lines.set(key, line);
    }
    return [...lines.values()].map(line => ({ name:(line.units > 1 ? line.units + ' × ' : '') + line.name, part:line.cents / 100, people:line.people }));
  }
  const current = () => ({ tax:Math.max(0, Number(byId('bill-tax').value) || 0), tip:Math.max(0, Number(byId('bill-tip').value) || 0), currency:byId('bill-currency').value, payer:byId('bill-payer').value || ME });

  /* ---------- Open and close ---------- */
  function stopRecording(keep) {
    clearInterval(bill.timer);
    if (bill.recorder && !keep) bill.recorder.onstop = null;
    if (bill.recorder?.state === 'recording') bill.recorder.stop();
    if (!keep) { bill.stream?.getTracks().forEach(track => track.stop()); bill.recorder = bill.stream = null; }
  }
  function step(name) {
    for (const id of ['bill-start', 'bill-review', 'bill-done', 'bill-share']) byId(id).classList.toggle('hidden', id !== 'bill-' + name);
    byId('bill-title').textContent = name === 'done' ? 'Each person’s part' : name === 'share' ? 'Share this bill' : 'Split a bill';
    byId('bill-modal').querySelector('.modal-card').scrollTop = 0;
  }
  const fail = (id, text) => { byId(id).textContent = text; byId(id).classList.toggle('hidden', !text); };
  function clearPhoto() {
    if (bill.url) URL.revokeObjectURL(bill.url);
    Object.assign(bill, { file:null, url:'' });
    byId('bill-file').value = byId('bill-camera').value = ''; byId('bill-photo').classList.add('hidden'); byId('bill-photo-label').textContent = 'Add a photo of the bill';
  }
  function openBill(draft = null) {
    closeModal();
    stopRecording(); clearPhoto();
    Object.assign(bill, { audio:null, items:[], people:[], printed:0, run:bill.run + 1, parts:null, draft:draft?.id ? draft : null });
    byId('bill-words').value = bill.draft?.words || ''; byId('bill-place').value = bill.draft?.title || ''; byId('bill-record-status').textContent = ''; byId('bill-record').textContent = 'Say it';
    fail('bill-read-error', ''); setBusy(byId('bill-read'), false, 'Read the bill');
    setBusy(byId('bill-draft'), false, 'Save draft'); renderDrafts(); step('start'); show();
  }
  function show() { byId('bill-modal').classList.remove('hidden'); document.body.style.overflow = 'hidden'; }
  function closeBill() {
    if (byId('bill-modal').classList.contains('hidden')) return;
    // A bill being corrected takes a while to fill in: a stray tap outside does not lose it.
    if (!byId('bill-review').classList.contains('hidden') && bill.items.some(item => item.name || item.price) && !window.confirm('Close without saving this bill?')) return;
    hide();
  }
  function hide() { bill.run += 1; stopRecording(); clearPhoto(); byId('bill-modal').classList.add('hidden'); document.body.style.overflow = ''; }
  window.openBill = () => openBill();
  byId('choose-bill').addEventListener('click', () => openBill());
  byId('bill-close').addEventListener('click', closeBill);
  byId('bill-modal').addEventListener('click', event => { if (event.target.id === 'bill-modal') closeBill(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeBill(); });

  /* ---------- The photo and the explanation ---------- */
  // On a phone there are two ways in: the camera, or a photo it already has.
  for (const id of ['bill-file', 'bill-camera']) byId(id).addEventListener('change', event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { clearPhoto(); return fail('bill-read-error', 'Choose a JPEG, PNG, or WebP photo.'); }
    fail('bill-read-error', '');
    if (bill.url) URL.revokeObjectURL(bill.url);
    Object.assign(bill, { file, url:URL.createObjectURL(file) });
    byId('bill-photo').src = bill.url; byId('bill-photo').classList.remove('hidden'); byId('bill-photo-label').textContent = 'Change the photo';
  });
  byId('bill-record').addEventListener('click', async () => {
    const status = byId('bill-record-status'), button = byId('bill-record');
    if (bill.recorder?.state === 'recording') return stopRecording(true);
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { status.textContent = 'This browser cannot record. Write it instead.'; return; }
    const run = bill.run;
    try { bill.stream = await navigator.mediaDevices.getUserMedia({ audio:true }); } catch { status.textContent = 'Buddi cannot use the microphone. Allow it in the browser, or write it.'; return; }
    if (run !== bill.run) { bill.stream.getTracks().forEach(track => track.stop()); return; }
    const chunks = [], recorder = new MediaRecorder(bill.stream, { audioBitsPerSecond:32000 }); // enough for speech, and five minutes stay small
    Object.assign(bill, { recorder, seconds:0, audio:null });
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      clearInterval(bill.timer); bill.stream?.getTracks().forEach(track => track.stop()); bill.recorder = bill.stream = null;
      const type = (recorder.mimeType || 'audio/webm').split(';')[0], blob = new Blob(chunks, { type:recorder.mimeType });
      button.textContent = blob.size ? 'Record again' : 'Say it';
      status.textContent = blob.size ? '✓ ' + clock(bill.seconds) + ' recorded' + (bill.seconds >= MAX_SECONDS ? '. That is the longest recording. Write anything that is missing.' : '') : 'Nothing was recorded. Try again.';
      if (blob.size) bill.audio = { data:await blobToBase64(blob), type:type === 'audio/mp4' ? 'audio/m4a' : type };
    };
    recorder.start(); button.textContent = 'Stop'; status.textContent = 'Listening… 0:00 of ' + clock(MAX_SECONDS);
    bill.timer = setInterval(() => { bill.seconds += 1; status.textContent = 'Listening… ' + clock(bill.seconds) + ' of ' + clock(MAX_SECONDS); if (bill.seconds >= MAX_SECONDS) stopRecording(true); }, 1000);
  });
  // Another app in front (an iPhone pauses the recorder): keep what was heard, and never stay stuck on "Listening".
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (bill.recorder?.state === 'recording') stopRecording(true); return; }
    if (bill.recorder && bill.recorder.state !== 'recording') {
      const recorder = bill.recorder;
      setTimeout(() => { if (bill.recorder === recorder) { clearInterval(bill.timer); bill.stream?.getTracks().forEach(track => track.stop()); bill.recorder = bill.stream = null; byId('bill-record').textContent = 'Say it'; byId('bill-record-status').textContent = 'The recording was interrupted. Tap to record again.'; } }, 1500);
    }
  });
  // "Jhon" and "John" are the same person when only one in Buddi sounds like that.
  function knownName(heard) {
    const people = [...new Map(state.members.concat(state.directGroup?.members || []).filter(member => member.display_name && !member.is_owner).map(member => [member.display_name.trim().toLowerCase(), { name:member.display_name.trim() }])).values()], exact = people.find(person => same(person.name, heard));
    if (exact) return exact.name;
    const alias = nameAlias(heard);
    if (alias) return alias;
    const near = [...new Set(soundsLike(heard, people).filter(person => nameSound(person.name) === nameSound(heard)).map(person => person.name))];
    if (near.length === 1) return near[0];
    // One letter off ("Fon" for "Font") is still that person when nobody else is as close.
    const close = [...new Set(soundsLike(heard, people).map(person => person.name))];
    return !near.length && close.length === 1 ? close[0] : heard;
  }
  byId('bill-read').addEventListener('click', async () => {
    const words = byId('bill-words').value.trim(), run = bill.run;
    if (bill.recorder) return fail('bill-read-error', 'Stop the recording first.');
    if (!bill.file) return fail('bill-read-error', 'Add a photo of the bill, or fill it in by hand.');
    fail('bill-read-error', ''); setBusy(byId('bill-read'), true, 'Reading the bill…');
    try {
      const image = await blobToBase64(await compactReceiptImage(bill.file));
      const result = await Promise.race([
        db.functions.invoke('parse-transaction', { body:{ bill:{ image, imageType:'image/jpeg', text:words.slice(0, MAX_WORDS), audio:bill.audio?.data || '', audioType:bill.audio?.type || '' }, today:localToday() } }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('The AI is taking too long. Try again, or fill it in by hand.')), 125000)),
      ]);
      if (run !== bill.run) return;
      if (result.error) { let message = result.error.message; try { message = (await result.error.context.json()).error || message; } catch {} throw new Error(message || 'The bill could not be read.'); }
      if (!result.data?.bill?.items?.length) throw new Error('No items could be read. Try a closer photo, or fill it in by hand.');
      review(result.data.bill);
    } catch (error) { if (run === bill.run) fail('bill-read-error', error.message || 'The bill could not be read.'); }
    finally { if (run === bill.run) setBusy(byId('bill-read'), false, 'Read the bill'); }
  });
  byId('bill-by-hand').addEventListener('click', () => { stopRecording(); review(null); });

  /* ---------- Drafts: what was said at the table, until the photo arrives ---------- */
  // A draft is only text for its owner. It is not a transaction: no balance moves and nobody is told.
  async function loadDrafts() {
    const result = await db.from('bill_drafts').select('id, title, words, created_at').order('created_at', { ascending:false }).limit(50);
    Object.assign(bill, { drafts:result.data || [], canDraft:!result.error });
    renderDrafts();
  }
  function renderDrafts() {
    const day = draft => dateLabel(new Date(draft.created_at).toLocaleDateString('en-CA')), title = draft => draft.title || 'Bill from ' + day(draft);
    const row = draft => '<li><span class="bill-draft-copy"><b>' + esc(title(draft)) + '</b><small>' + (draft.title ? day(draft) + ' · ' : '') + esc(draft.words) + '</small></span><button type="button" class="secondary-button" data-draft-open="' + esc(draft.id) + '">Continue</button><button type="button" class="bill-remove" data-draft-delete="' + esc(draft.id) + '" aria-label="Delete the draft ' + esc(title(draft)) + '">×</button></li>';
    window.buddiDrafts = bill.drafts.map(draft => ({ title:title(draft), day:day(draft), date:new Date(draft.created_at).toLocaleDateString('en-CA'), open:() => openBill(draft) }));
    window.renderHome?.();
    window.buddiCalendar?.refresh();
    byId('home-drafts').classList.toggle('hidden', !bill.drafts.length);
    byId('home-drafts-list').innerHTML = bill.drafts.slice(0, 3).map(row).join('') + (bill.drafts.length > 3 ? '<li><button type="button" class="text-link" data-draft-more>See all ' + bill.drafts.length + '</button></li>' : '');
    const others = bill.drafts.filter(draft => draft.id !== bill.draft?.id);
    byId('bill-drafts').classList.toggle('hidden', !others.length || Boolean(bill.draft));
    byId('bill-drafts-list').innerHTML = others.map(row).join('');
    byId('bill-draft').classList.toggle('hidden', !bill.canDraft);
    byId('bill-draft-note').classList.toggle('hidden', !bill.canDraft);
  }
  for (const id of ['home-drafts-list', 'bill-drafts-list']) byId(id).addEventListener('click', async event => {
    if (event.target.closest('[data-draft-more]')) return openBill();
    const button = event.target.closest('[data-draft-open], [data-draft-delete]');
    if (!button) return;
    const draft = bill.drafts.find(item => item.id === (button.dataset.draftOpen || button.dataset.draftDelete));
    if (!draft) return;
    if (button.dataset.draftOpen) return openBill(draft);
    if (!window.confirm('Delete this draft?')) return;
    const result = await db.from('bill_drafts').delete().eq('id', draft.id);
    if (result.error) return showToast('Could not delete the draft. Try again.');
    await loadDrafts();
  });
  // The recording is turned into text, which is what the draft keeps. The audio itself is not stored.
  async function recordingToText() {
    const result = await db.functions.invoke('parse-transaction', { body:{ bill:{ audio:bill.audio.data, audioType:bill.audio.type }, today:localToday() } });
    if (result.error) { let message = result.error.message; try { message = (await result.error.context.json()).error || message; } catch {} throw new Error(message); }
    const said = String(result.data?.transcript || '').trim();
    if (!said) throw new Error('No words were understood.');
    byId('bill-words').value = [byId('bill-words').value.trim(), said].filter(Boolean).join('\n').slice(0, MAX_WORDS);
    bill.audio = null; byId('bill-record').textContent = 'Say more'; byId('bill-record-status').textContent = 'Your words are in the box.';
  }
  byId('bill-draft').addEventListener('click', async () => {
    const button = byId('bill-draft'), run = bill.run;
    if (bill.recorder) return fail('bill-read-error', 'Stop the recording first.');
    if (!bill.audio && !byId('bill-words').value.trim()) return fail('bill-read-error', 'Say or write who got what first.');
    fail('bill-read-error', ''); setBusy(button, true, 'Save draft');
    try {
      if (bill.audio) { try { await recordingToText(); } catch (error) { throw new Error((error.message || 'The recording could not be read.') + ' Your recording is still here: try again, or write it.'); } }
      if (run !== bill.run) return;
      const values = { title:byId('bill-place').value.trim(), words:byId('bill-words').value.trim() };
      const result = bill.draft ? await db.from('bill_drafts').update({ ...values, updated_at:new Date().toISOString() }).eq('id', bill.draft.id).select('id') : await db.from('bill_drafts').insert(values).select('id');
      if (result.error || !result.data?.length) throw new Error('Could not save the draft. Try again.');
      const lostPhoto = Boolean(bill.file);
      await loadDrafts(); hide();
      showToast('Draft saved. No balance changed.' + (lostPhoto ? ' Add the photo again when you continue.' : ''));
    } catch (error) { if (run === bill.run) fail('bill-read-error', error.message); }
    finally { if (run === bill.run) setBusy(button, false, 'Save draft'); }
  });
  const baseLoad = loadWorkspaceData;
  loadWorkspaceData = async function () { const result = await baseLoad.apply(this, arguments); await loadDrafts(); return result; };
  if (state.user) loadDrafts();

  /* ---------- Repeated items: six of the same are one card ---------- */
  // Every unit stays as its own line underneath, so the sums and what is saved do not change.
  function groupUnits(items) {
    const plain = name => name.replace(/ ×\d+$/, ''), key = item => searchable(plain(item.name).trim()), groups = new Map();
    for (const item of items) groups.set(key(item), (groups.get(key(item)) || []).concat(item));
    let next = 0;
    return [...groups.values()].flatMap(list => {
      if (list.length < 2 || !plain(list[0].name).trim()) return list;
      const units = list.flatMap(item => { const count = Math.min(40, Number(/ ×(\d+)$/.exec(item.name)?.[1]) || 1); return splitCents(item.price, count).map(price => ({ ...item, name:plain(item.name), price, who:[...item.who] })); });
      const prices = units.map(unit => cents(unit.price));
      // The same name at another price is another thing.
      if (Math.max(...prices) - Math.min(...prices) > 1) return list;
      next += 1;
      return units.map(unit => ({ ...unit, group:next }));
    });
  }
  const unitsOf = group => bill.items.filter(item => item.group === group);
  const portion = (units, person) => units.reduce((sum, unit) => sum + (unit.who.includes(person) ? 1 / unit.who.length : 0), 0);
  function portionText(value) {
    const whole = Math.floor(value + 0.001), rest = value - whole, known = [[1 / 2, '½'], [1 / 3, '⅓'], [2 / 3, '⅔'], [1 / 4, '¼'], [3 / 4, '¾'], [1 / 5, '⅕'], [1 / 6, '⅙'], [1 / 8, '⅛']].find(([size]) => Math.abs(rest - size) < 0.004);
    return rest < 0.004 ? String(whole) : known ? (whole || '') + known[1] : value.toFixed(1);
  }
  // Nothing, then a whole one, then one that is shared with whoever is tapped next, then nothing again.
  function tapUnit(units, person) {
    const waiting = units.find(unit => unit.waiting), mine = units.filter(unit => unit.who.includes(person)), order = who => [ME, ...bill.people].filter(other => who.includes(other));
    if (mine.length === 1 && mine[0].who.length === 1 && !mine[0].waiting && !waiting) { mine[0].waiting = true; return; }
    if (mine.length) { for (const unit of mine) { unit.who = unit.who.filter(other => other !== person); unit.waiting = false; } return; }
    const free = units.find(unit => !unit.who.length), shared = units.filter(unit => unit.who.length > 1), all = units.every(unit => unit.who.length > 1 && unit.who.join() === units[0].who.join());
    const into = waiting ? [waiting] : free ? [free] : all ? units : shared.length === 1 ? shared : [];
    if (!into.length) return showToast(shared.length ? 'Open “One by one” to choose which one they share.' : 'Every one is taken. Tap someone twice to share theirs.');
    for (const unit of into) { unit.who = order(unit.who.concat(person)); unit.waiting = false; }
  }
  // Receipts shout. “ME VA CON” reads better as “Me Va Con”. Initials such as KFC stay, and so does a name with its own capitals.
  const capitals = text => String(text).trim().split(/\s+/).map(word => {
    const letters = word.replace(/[^\p{L}]/gu, ''), shouted = letters === letters.toUpperCase();
    if (letters !== letters.toLowerCase() && !shouted) return word;
    if (shouted && letters.length > 1 && (!/[AEIOUYÁÉÍÓÚÜ]/.test(letters) || /\p{L}\.\p{L}/u.test(word))) return word;
    return word.toLowerCase().replace(/(^|[-(/&.])(\p{L})/gu, (all, before, letter) => before + letter.toUpperCase());
  }).join(' ');
  const quiet = name => /\p{Ll}/u.test(name.replace(/ ×\d+$/, '')) ? name : capitals(name);

  /* ---------- Review ---------- */
  function review(read) {
    const people = [], add = heard => { const name = knownName(String(heard).trim()); if (name && !people.some(other => same(other, name))) people.push(name); return people.find(other => same(other, name)); };
    const isMe = name => ['me', 'yo', 'i'].includes(name.toLowerCase()) || same(name, state.ownerName || 'me');
    const named = [...(read?.people || []), ...(read?.items || []).flatMap(item => item.people), ...(read?.payerName ? [read.payerName] : [])];
    for (const name of named) if (!isMe(name) && name.toLowerCase() !== 'everyone') add(name);
    const everyone = [ME, ...people];
    bill.people = people;
    bill.items = (read?.items || [{ name:'', price:0, people:[] }]).map(item => ({ name:quiet(item.name), price:item.price, who:item.people.some(name => name.toLowerCase() === 'everyone') ? [...everyone] : [...new Set(item.people.map(name => isMe(name) ? ME : add(name)))] }));
    bill.items = groupUnits(bill.items); bill.open = new Set();
    const sum = bill.items.reduce((total, item) => total + cents(item.price), 0) / 100;
    let tax = read?.tax || 0, tip = read?.tip || 0;
    const printed = read?.total || 0, close = value => Math.abs(value - printed) < 0.03;
    // In Peru, and often elsewhere, the tax printed below is already inside the prices.
    const inside = tax > 0 && printed > 0 && !close(sum + tax + tip) && !close(sum + tax) && (close(sum + tip) || close(sum));
    if (inside) tax = 0;
    bill.printed = printed && !close(sum + tax + tip) && !close(sum + tax) ? printed : 0;
    if (!tip && read?.tipPercent) tip = Math.round(sum * read.tipPercent) / 100;
    byId('bill-name').value = byId('bill-place').value.trim() || capitals(read?.merchant || ''); byId('bill-date').value = read?.date || spokenDate([byId('bill-words').value, read?.transcript].filter(Boolean).join('. ')).date || localToday();
    byId('bill-tax').value = tax ? tax.toFixed(2) : ''; byId('bill-tip').value = tip ? tip.toFixed(2) : '';
    byId('bill-tax-note').classList.toggle('hidden', !inside);
    byId('bill-category').innerHTML = [...document.getElementById('category').options].map(option => '<option>' + esc(option.value || option.text) + '</option>').join('');
    const options = [...byId('bill-category').options].map(option => option.value), category = [suggestCategory(read?.merchant || ''), read?.category, 'Other expense'].find(name => name && options.includes(name));
    if (category) byId('bill-category').value = category;
    const last = usualAccount('USD', false) && !usualAccount('PEN', false) ? 'USD' : accountFor(document.getElementById('account').value)?.currency || state.accounts[0]?.currency || 'USD';
    byId('bill-currency').value = read?.currency || last;
    renderPayer(read?.payer === 'someone_else' && read.payerName ? add(read.payerName) : ME); renderAccounts();
    byId('bill-heard').textContent = read?.transcript ? '“' + read.transcript + '”' : ''; byId('bill-heard').classList.toggle('hidden', !read?.transcript);
    byId('bill-question').textContent = read?.question || ''; byId('bill-question').classList.toggle('hidden', !read?.question);
    byId('bill-person').value = ''; fail('bill-error', '');
    renderPeople(); renderItems(); step('review');
  }
  function renderPayer(choice = byId('bill-payer').value) {
    byId('bill-payer').innerHTML = [ME, ...bill.people].map(person => '<option value="' + esc(person) + '">' + esc(label(person)) + '</option>').join('');
    byId('bill-payer').value = choice === ME || bill.people.includes(choice) ? choice : ME;
    byId('bill-account-field').classList.toggle('hidden', byId('bill-payer').value !== ME);
  }
  function renderAccounts() {
    const currency = byId('bill-currency').value, accounts = state.accounts.filter(account => account.currency === currency), before = byId('bill-account').value;
    byId('bill-account').innerHTML = accounts.map(account => '<option value="' + esc(account.id) + '">' + esc(account.name) + '</option>').join('') || '<option value="">No account in ' + esc(currency) + '</option>';
    const usual = usualAccount(currency, false)?.account.id;
    if (accounts.some(account => account.id === before)) byId('bill-account').value = before; else if (usual) byId('bill-account').value = usual;
  }
  const face = (person, on, attributes, part = 1, tag = '') => '<button type="button" class="group-face' + (on ? ' is-picked' : '') + (on && part < 0.999 ? ' is-part' : '') + '" ' + attributes + '><span class="friend-avatar" aria-hidden="true"' + (on && part < 0.999 ? ' style="--part:' + Math.round(part * 100) + '%"' : '') + '>' + tag + esc(label(person).charAt(0).toUpperCase()) + '</span><small>' + esc(label(person)) + '</small></button>';
  function renderPeople() {
    byId('bill-people').innerHTML = [ME, ...bill.people].map(person => person === ME ? '<span class="bill-chip">You</span>' : '<span class="bill-chip"><button type="button" class="bill-rename" data-bill-rename="' + esc(person) + '" title="Change the name">' + esc(person) + '</button><button type="button" data-bill-out="' + esc(person) + '" aria-label="Remove ' + esc(person) + '">×</button></span>').join('');
    const names = [...new Map(state.members.concat(state.directGroup?.members || []).map(member => [member.display_name.trim().toLowerCase(), member.display_name.trim()])).values()];
    byId('bill-known').innerHTML = names.filter(name => !bill.people.some(other => same(other, name))).sort((a, b) => a.localeCompare(b)).map(name => '<option value="' + esc(name) + '"></option>').join('');
  }
  function itemLine(item, index) {
    return '<li class="bill-item' + (item.who.length ? '' : ' is-open') + '" data-index="' + index + '"><div class="bill-line"><input data-bill-name aria-label="Item" placeholder="Item" maxlength="80" value="' + esc(item.name) + '" /><input data-bill-price aria-label="Price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="' + (item.price ? Number(item.price).toFixed(2) : '') + '" /><button type="button" class="bill-remove" data-bill-remove aria-label="Remove ' + esc(item.name || 'this item') + '">×</button></div><div class="group-faces" role="group" aria-label="Who got ' + esc(item.name || 'this') + '">' + [ME, ...bill.people].map(person => face(person, item.who.includes(person), 'data-bill-who="' + esc(person) + '" aria-pressed="' + item.who.includes(person) + '"', 1 / (item.who.length || 1))).join('') + (bill.people.length ? '<button type="button" class="text-link" data-bill-all>' + (item.who.length === bill.people.length + 1 ? 'Nobody' : 'Everyone') + '</button>' : '') + '</div></li>';
  }
  function groupCard(group) {
    const units = unitsOf(group), name = units[0].name, everyone = units.every(unit => unit.who.length === bill.people.length + 1), left = units.filter(unit => !unit.who.length).length, waiting = units.find(unit => unit.waiting), each = cents(units[0].price) / 100;
    const people = [ME, ...bill.people].map(person => {
      const part = portion(units, person), pending = Boolean(waiting?.who.includes(person)), text = pending ? '½' : portionText(part);
      return face(person, part > 0, 'data-bill-who="' + esc(person) + '" aria-pressed="' + (part > 0) + '" aria-label="' + esc(label(person)) + ': ' + (pending ? 'sharing, tap who with' : part ? text : 'none') + '"', pending ? 0.5 : part, part && text !== '1' ? '<i>' + text + '</i>' : '');
    }).join('');
    return '<li class="bill-item is-group' + (left || waiting ? ' is-open' : '') + '" data-group="' + group + '"><div class="bill-line"><span class="bill-count">' + units.length + ' ×</span><input data-bill-name aria-label="Item" maxlength="80" value="' + esc(name) + '" /><input data-bill-price aria-label="Price of all ' + units.length + '" type="number" min="0" step="0.01" inputmode="decimal" value="' + (units.reduce((sum, unit) => sum + cents(unit.price), 0) / 100).toFixed(2) + '" /></div><div class="bill-each"><small>' + money(each, byId('bill-currency').value) + ' each' + (waiting ? ' · Tap who shares with ' + esc(waiting.who[0] === ME ? 'you' : waiting.who[0]) : left ? ' · ' + left + ' left' : '') + '</small><button type="button" class="text-link" data-bill-open>One by one</button></div><div class="group-faces" role="group" aria-label="Who got ' + esc(name) + '">' + people + (bill.people.length ? '<button type="button" class="text-link" data-bill-all>' + (everyone ? 'Nobody' : 'Everyone') + '</button>' : '') + '</div></li>';
  }
  function renderItems() {
    const seen = new Set();
    // A group with one unit left, after removing the others, is an ordinary line.
    for (const item of bill.items) if (item.group && unitsOf(item.group).length < 2) { delete item.group; item.waiting = false; }
    byId('bill-items').innerHTML = bill.items.map((item, index) => {
      if (!item.group) return itemLine(item, index);
      const first = !seen.has(item.group); seen.add(item.group);
      if (!bill.open?.has(item.group)) return first ? groupCard(item.group) : '';
      return (first ? '<li class="bill-group-head" data-group="' + item.group + '"><b>' + unitsOf(item.group).length + ' × ' + esc(item.name) + '</b><button type="button" class="text-link" data-bill-open>Group them</button></li>' : '') + itemLine(item, index);
    }).join('');
    byId('bill-group-note').classList.toggle('hidden', !byId('bill-items').querySelector('.is-group'));
    renderTotals();
  }
  function renderTotals() {
    const { tax, tip, currency, payer } = current(), sum = bill.items.reduce((total, item) => total + cents(item.price), 0) / 100, total = (cents(sum) + cents(tax) + cents(tip)) / 100;
    const open = bill.items.filter(item => cents(item.price) && !item.who.length), waiting = bill.items.find(item => item.waiting), shares = billShares(bill.items.filter(item => item.who.length), tax, tip);
    byId('bill-total').textContent = money(total, currency);
    byId('bill-mismatch').textContent = bill.printed && Math.abs(bill.printed - (sum + tax)) >= 0.03 && Math.abs(bill.printed - total) >= 0.03 ? 'The bill says ' + money(bill.printed, currency) + ', and these lines add up to ' + money(total, currency) + '. Check the prices.' : '';
    byId('bill-mismatch').classList.toggle('hidden', !byId('bill-mismatch').textContent);
    byId('bill-shares').innerHTML = waiting ? '<li class="bill-pending">Tap who shares the ' + esc(waiting.name) + ' with ' + esc(waiting.who[0] === ME ? 'you' : waiting.who[0]) + '.</li>' : open.length ? '<li class="bill-pending">' + (open.length === 1 ? 'One item has' : open.length + ' items have') + ' nobody yet. Tap who got ' + (open.length === 1 ? 'it' : 'them') + (bill.people.length ? ', or give ' + (open.length === 1 ? 'it' : 'them all') + ' to: <span><button type="button" class="text-link" data-bill-rest="all">Everyone</button> <button type="button" class="text-link" data-bill-rest="me">Me</button></span>' : '.') + '</li>' : shares.map(share => '<li><span>' + esc(label(share.who)) + (share.who === payer ? ' <small>paid</small>' : '') + '</span><small>' + (share.extra ? money(share.food, currency) + ' + ' + money(share.extra, currency) + ' ' + extraName(tax, tip).toLowerCase() : '') + '</small><b>' + money(share.total, currency) + '</b></li>').join('');
  }
  byId('bill-items').addEventListener('input', event => {
    const units = unitsOf(Number(event.target.closest('.is-group')?.dataset.group));
    if (units.length) {
      if (event.target.matches('[data-bill-name]')) for (const unit of units) unit.name = event.target.value;
      if (event.target.matches('[data-bill-price]')) splitCents(Math.max(0, cents(event.target.value) / 100), units.length).forEach((price, index) => { units[index].price = price; });
      return renderTotals();
    }
    const item = bill.items[event.target.closest('[data-index]')?.dataset.index];
    if (!item) return;
    if (event.target.matches('[data-bill-name]')) item.name = event.target.value;
    if (event.target.matches('[data-bill-price]')) item.price = Math.max(0, cents(event.target.value) / 100);
    renderTotals();
  });
  byId('bill-items').addEventListener('click', event => {
    const index = event.target.closest('[data-index]')?.dataset.index, item = bill.items[index], who = event.target.closest('[data-bill-who]')?.dataset.billWho;
    const group = Number(event.target.closest('[data-group]')?.dataset.group), units = unitsOf(group);
    if (units.length) {
      if (event.target.closest('[data-bill-open]')) { for (const unit of units) unit.waiting = false; if (!bill.open.delete(group)) bill.open.add(group); }
      else if (who) tapUnit(units, who);
      else if (event.target.closest('[data-bill-all]')) { const all = units.every(unit => unit.who.length === bill.people.length + 1); for (const unit of units) { unit.who = all ? [] : [ME, ...bill.people]; unit.waiting = false; } }
      else return;
      renderItems();
      if (who) [...byId('bill-items').querySelectorAll('[data-group="' + group + '"] [data-bill-who]')].find(button => button.dataset.billWho === who)?.focus({ preventScroll:true });
      return;
    }
    if (!item) return;
    if (who) item.who = item.who.includes(who) ? item.who.filter(person => person !== who) : [ME, ...bill.people].filter(person => person === who || item.who.includes(person));
    else if (event.target.closest('[data-bill-all]')) item.who = item.who.length === bill.people.length + 1 ? [] : [ME, ...bill.people];
    else if (event.target.closest('[data-bill-remove]')) bill.items.splice(index, 1);
    else return;
    renderItems();
    if (who) [...byId('bill-items').querySelectorAll('[data-index="' + index + '"] [data-bill-who]')].find(button => button.dataset.billWho === who)?.focus({ preventScroll:true });
  });
  byId('bill-add-item').addEventListener('click', () => { bill.items.push({ name:'', price:0, who:[] }); renderItems(); byId('bill-items').lastElementChild.querySelector('input').focus(); });
  function addPerson() {
    const typed = byId('bill-person').value.replace(/,/g, ' ').replace(/\s+/g, ' ').trim(), known = state.members.find(member => same(member.display_name, typed))?.display_name.trim();
    if (!typed) return;
    const name = known || typed;
    if (!bill.people.some(other => same(other, name)) && !['me', 'you', 'everyone'].includes(name.toLowerCase())) bill.people.push(name);
    byId('bill-person').value = ''; renderPayer(); renderPeople(); renderItems(); byId('bill-person').focus({ preventScroll:true });
  }
  byId('bill-person-add').addEventListener('click', addPerson);
  byId('bill-person').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); addPerson(); } });
  byId('bill-people').addEventListener('click', event => {
    const person = event.target.closest('[data-bill-out]')?.dataset.billOut;
    if (!person) return;
    bill.people = bill.people.filter(other => other !== person);
    for (const item of bill.items) if (item.who.includes(person)) { item.who = item.who.filter(other => other !== person); item.waiting = false; }
    renderPayer(); renderPeople(); renderItems();
  });
  // Names said aloud are often written down wrong. Changing one keeps what that person got; giving it the name of someone already here joins the two.
  function renamePerson(before, typed) {
    const clean = typed.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if (clean && clean !== before) {
      const mine = ['me', 'you', 'yo'].includes(clean.toLowerCase()) || same(clean, state.ownerName || 'me');
      const name = mine ? ME : bill.people.find(other => other !== before && same(other, clean)) || state.members.find(member => same(member.display_name, clean))?.display_name.trim() || clean;
      if (name.toLowerCase() === 'everyone') return renderPeople();
      // The way it was heard now means this person: next time it is already right.
      if (name !== ME && state.members.some(member => member.display_name.trim() === name)) rememberAlias(before, name);
      const payer = byId('bill-payer').value;
      bill.people = [...new Set(bill.people.map(person => person === before ? name : person))].filter(person => person !== ME);
      for (const item of bill.items) item.who = [...new Set(item.who.map(person => person === before ? name : person))];
      renderPayer(payer === before ? name : payer); renderItems();
    }
    renderPeople();
  }
  byId('bill-people').addEventListener('click', event => {
    const button = event.target.closest('[data-bill-rename]');
    if (!button) return;
    const before = button.dataset.billRename, input = document.createElement('input');
    Object.assign(input, { value:before, maxLength:60, autocomplete:'off' });
    input.setAttribute('list', 'bill-known'); input.setAttribute('aria-label', 'Name of ' + before);
    let done = false;
    const finish = keep => { if (done) return; done = true; renamePerson(before, keep ? input.value : before); };
    input.addEventListener('keydown', key => { if (key.key === 'Enter') { key.preventDefault(); finish(true); } if (key.key === 'Escape') { key.stopPropagation(); finish(false); } });
    input.addEventListener('blur', () => finish(true));
    button.parentElement.replaceChildren(input); input.focus(); input.select();
  });
  // At the supermarket most lines are for everybody: name the exceptions and give the rest away at once.
  byId('bill-shares').addEventListener('click', event => {
    const rest = event.target.closest('[data-bill-rest]')?.dataset.billRest;
    if (!rest) return;
    for (const item of bill.items) if (!item.who.length) item.who = rest === 'all' ? [ME, ...bill.people] : [ME];
    renderItems();
  });
  for (const id of ['bill-tax', 'bill-tip']) byId(id).addEventListener('input', renderTotals);
  byId('bill-currency').addEventListener('change', () => { renderAccounts(); renderItems(); });
  byId('bill-payer').addEventListener('change', () => { renderPayer(); renderTotals(); });

  /* ---------- Save: one shared expense with each person's exact part ---------- */
  // The bill as it is on screen, once every line has somebody.
  function finished() {
    const { tax, tip, currency, payer } = current(), title = byId('bill-name').value.trim(), date = byId('bill-date').value;
    const items = bill.items.filter(item => cents(item.price)).map(item => ({ ...item, name:item.name.trim() || 'Item' }));
    fail('bill-error', '');
    if (!title || !date) return fail('bill-error', 'Write where it was and the date.');
    if (!items.length) return fail('bill-error', 'Add at least one item with its price.');
    const waiting = items.find(item => item.waiting), open = items.find(item => !item.who.length);
    if (waiting) return fail('bill-error', 'Tap who shares the “' + waiting.name + '”.');
    if (open) return fail('bill-error', 'Choose who got “' + open.name + '”.');
    return { items, tax, tip, currency, payer, title, date };
  }
  byId('bill-review').addEventListener('submit', async event => {
    event.preventDefault();
    const ready = finished();
    if (!ready) return;
    const { items, tax, tip, currency, payer, title, date } = ready, paidByOther = payer !== ME, account = accountFor(byId('bill-account').value);
    const shares = billShares(items, tax, tip), mine = shares.find(share => share.who === ME)?.total || 0, others = shares.filter(share => share.who !== ME), total = shares.reduce((sum, share) => sum + cents(share.total), 0) / 100;
    if (!mine) return fail('bill-error', paidByOther ? 'Nothing here is yours, so there is nothing to record.' : 'Nothing here is yours. If you paid for someone else, record it as a loan.');
    if (!others.length && !paidByOther) return fail('bill-error', 'Everything here is yours. Choose what the others got, or record it as an expense.');
    if (!paidByOther && !account) return fail('bill-error', 'Add an account in ' + currency + ' first.');
    const button = byId('bill-save');
    setBusy(button, true, 'Save');
    let transaction = null, path = '';
    try {
      const names = others.map(share => share.who), group = await findOrCreateGroup('', paidByOther ? names.concat(payer) : names), ids = new Map([[ME, ME]]);
      for (const name of names) ids.set(name, (await upsertMember(group.id, name)).id);
      const payerMember = paidByOther ? await upsertMember(group.id, payer) : null;
      const note = 'bill:' + JSON.stringify({ v:2, items:items.map(item => ({ n:item.name, p:item.price, w:item.who.map(who => ids.get(who)) })), tax, tip });
      const created = await db.from('transactions').insert({ type:'shared_expense', status:'draft', description:title, note, occurred_at:date + 'T12:00:00', amount:total, currency, category:byId('bill-category').value, account_id:paidByOther ? null : account.id, group_id:group.id, payer_member_id:payerMember?.id || null, capture_source:bill.file ? 'receipt' : 'manual' }).select().single();
      if (created.error) throw created.error;
      transaction = created.data;
      const splits = await db.from('transaction_splits').insert(shares.map(share => ({ transaction_id:transaction.id, group_id:group.id, is_owner:share.who === ME, group_member_id:share.who === ME ? null : ids.get(share.who), share_amount:share.total })));
      if (splits.error) throw splits.error;
      if (bill.file) { const before = state.pendingReceipt; state.pendingReceipt = bill.file; try { path = await attachReceipt(transaction.id) || ''; } finally { state.pendingReceipt = before; } }
      const posted = await db.from('transactions').update({ status:'posted', confirmed_at:new Date().toISOString() }).eq('id', transaction.id);
      if (posted.error) throw posted.error;
    } catch (error) {
      if (transaction) { try { await removeReceiptPath(path); } catch {} await db.from('transactions').delete().eq('id', transaction.id); }
      setBusy(button, false, 'Save');
      return fail('bill-error', error.message || 'Could not save this bill.');
    }
    setBusy(button, false, 'Save');
    if (bill.draft) { try { await db.from('bill_drafts').delete().eq('id', bill.draft.id); } catch {} bill.draft = null; }
    const id = transaction.id;
    try { await loadWorkspaceData(); renderAll(); } catch { hide(); showToast('Bill saved. Reload to see it.'); return; }
    const saved = savedBill(state.transactions.find(tx => tx.id === id));
    if (!saved) { hide(); showToast('Bill saved.'); return; }
    showParts(saved);
  });

  /* ---------- What a saved bill had, while its amounts are still the ones split here ---------- */
  function savedBill(tx) {
    if (!tx || !String(tx.note).startsWith('bill:')) return null;
    try {
      const data = JSON.parse(tx.note.slice(5)), nameOf = id => id === ME ? ME : memberFor(id)?.display_name || '';
      const items = data.items.map(item => ({ name:String(item.n), price:Number(item.p), who:item.w.map(nameOf) }));
      if (data.v !== 2) items.legacy = true;
      if (items.some(item => item.who.includes(''))) return null;
      const shares = billShares(items, data.tax, data.tip), expected = new Map([[ME, tx.mine], ...tx.splits.map(split => [nameOf(split.group_member_id), Number(split.share_amount)])]);
      const unchanged = shares.length === expected.size && shares.every(share => Math.abs((expected.get(share.who) ?? -1) - share.total) < 0.005);
      // Edited after splitting: the parts for each friend are no longer reliable, but the picture of the split as made can still be shared.
      return { tx, items, shares, payer:tx.payerMemberId ? tx.payerName : ME, tax:Number(data.tax) || 0, tip:Number(data.tip) || 0, extraName:extraName(data.tax, data.tip), edited:!unchanged };
    } catch { return null; }
  }
  function partText(saved, share) {
    const { tx, items } = saved, payer = saved.payer === ME ? state.ownerName || 'me' : saved.payer;
    return [tx.title + ', ' + dateLabel(tx.date), label(share.who) + ', your part is ' + money(share.total, tx.currency) + '. ' + payer + ' paid.', ...linesOf(items, share.who).map(line => '• ' + line.name + (line.people > 1 ? ' (shared by ' + line.people + ')' : '') + ': ' + money(line.part, tx.currency)), ...(share.extra ? ['• ' + saved.extraName + ': ' + money(share.extra, tx.currency)] : [])].join('\n');
  }
  function showParts(saved) {
    const { tx, items, shares, payer } = saved, others = shares.filter(share => share.who !== ME && share.who !== payer), mine = shares.find(share => share.who === ME);
    bill.parts = { saved, others };
    const lines = share => '<ul>' + linesOf(items, share.who).map(line => '<li><span>' + esc(line.name) + (line.people > 1 ? ' <small>shared by ' + line.people + '</small>' : '') + '</span><span>' + money(line.part, tx.currency) + '</span></li>').join('') + (share.extra ? '<li><span>' + saved.extraName + '</span><span>' + money(share.extra, tx.currency) + '</span></li>' : '') + '</ul>';
    byId('bill-done-note').textContent = tx.title + ', ' + dateLabel(tx.date) + '. ' + money(tx.amount, tx.currency) + ', paid by ' + (payer === ME ? 'you' : payer) + '.' + (others.length ? ' Friends connected to your Buddi get their part there. For the others, send the text.' : '');
    byId('bill-parts').innerHTML = others.map((share, index) => '<article class="bill-part"><header><b>' + esc(share.who) + '</b><b>' + money(share.total, tx.currency) + '</b></header>' + lines(share) + '<div><button type="button" class="secondary-button" data-bill-copy="' + index + '">Copy text</button><a class="secondary-button" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=' + encodeURIComponent(partText(saved, share)) + '">WhatsApp</a></div></article>').join('') + (mine ? '<article class="bill-part"><header><b>You</b><b>' + money(mine.total, tx.currency) + '</b></header>' + lines(mine) + '</article>' : '');
    step('done'); show();
  }
  byId('bill-parts').addEventListener('click', async event => {
    const button = event.target.closest('[data-bill-copy]');
    if (!button) return;
    try { await navigator.clipboard.writeText(partText(bill.parts.saved, bill.parts.others[button.dataset.billCopy])); button.textContent = 'Copied ✓'; } catch { showToast('This browser does not allow copying. Use WhatsApp.'); }
  });
  byId('bill-finish').addEventListener('click', hide);

  /* ---------- A picture of the split, for a chat ---------- */
  // Drawn on this device. It leaves only through what the person chooses in the share menu.
  // Tax and tip apart for each person. The two always add up to that person's extra, and each column to the receipt.
  function splitExtra(shares, tax) {
    const total = shares.reduce((sum, share) => sum + cents(share.food), 0);
    const rows = shares.map(share => { const exact = total ? cents(tax) * cents(share.food) / total : 0; return { tax:Math.floor(exact), rest:exact - Math.floor(exact), extra:cents(share.extra) }; });
    let left = cents(tax) - rows.reduce((sum, row) => sum + row.tax, 0);
    while (left > 0) {
      const open = rows.filter(row => row.tax < row.extra).sort((a, b) => b.rest - a.rest);
      if (!open.length) break;
      for (const row of open.slice(0, left)) { row.tax += 1; left -= 1; }
    }
    return rows.map(row => ({ tax:row.tax / 100, tip:(row.extra - row.tax) / 100 }));
  }
  // A table: who, what they had and how much, with tax and tip apart only when the receipt has them.
  async function drawBill({ title, date, currency, total, payer, shares, items, tax, tip }) {
    const mine = state.ownerName || 'Me', name = person => person === ME ? mine : person, scale = 2, pad = 24, gap = 14, line = 18;
    const text = (weight, size) => weight + ' ' + size + 'px "DM Sans", sans-serif', head = (weight, size) => weight + ' ' + size + 'px Manrope, sans-serif';
    const plain = text(400, 14), bold = text(700, 14), small = text(700, 12);
    try { await Promise.race([Promise.all([head(800, 26), bold, plain].map(font => document.fonts.load(font))), new Promise(next => setTimeout(next, 1500))]); } catch {}
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
    const measure = (value, font) => { pen.font = font; return pen.measureText(value).width; };
    const wrap = (value, font, room) => {
      pen.font = font;
      const rows = [''];
      for (const word of value.split(' ')) { const next = (rows[rows.length - 1] + ' ' + word).trim(); if (pen.measureText(next).width <= room || !rows[rows.length - 1]) rows[rows.length - 1] = next; else rows.push(word); }
      return rows.map(row => { while (pen.measureText(row).width > room && row.length > 2) row = row.slice(0, -2) + '…'; return row; });
    };
    const about = line => line.people === 1 ? line.name : /^\d+ × /.test(line.name) ? line.name + ' (shared by ' + line.people + ')' : (line.people < 5 ? portionText(1 / line.people) + ' ' + line.name : line.name + ' (shared by ' + line.people + ')');
    const apart = splitExtra(shares, tax), extras = Boolean(tax || tip), sum = pick => shares.reduce((all, share, index) => all + cents(pick(share, index)), 0) / 100;
    const columns = [['Amount', share => share.food], ...(tax ? [['Tax', (share, index) => apart[index].tax]] : []), ...(tip ? [['Tip', (share, index) => apart[index].tip]] : []), ...(extras ? [['Total', share => share.total]] : [])]
      .map(([title, pick], index, all) => { const last = index === all.length - 1, cells = shares.map((share, row) => money(pick(share, row), currency)), foot = money(last ? total : sum(pick), currency); return { title, cells, foot, last, width:Math.ceil(Math.max(measure(title, small), measure(foot, bold), ...cells.map(cell => measure(cell, last ? bold : plain)))) }; });
    const who = Math.min(130, Math.ceil(Math.max(measure('Total', bold), ...shares.map(share => measure(name(share.who), bold))))), detail = extras ? 200 : 240;
    const width = Math.max(480, pad * 2 + who + gap + detail + columns.reduce((all, column) => all + gap + column.width, 0));
    let right = width - pad;
    for (const column of [...columns].reverse()) { column.x = right; right -= column.width + gap; }
    const from = pad + who + gap, titles = wrap(title, head(800, 26), width - pad * 2);
    const people = shares.map(share => ({ name:wrap(name(share.who), bold, who), rows:linesOf(items, share.who).flatMap(had => wrap(about(had), plain, right - from)) })).map(person => ({ ...person, height:Math.max(person.name.length, person.rows.length) * line + 18 }));
    const top = pad + titles.length * 32 + 38, height = top + 28 + people.reduce((all, person) => all + person.height, 0) + 40;
    canvas.width = width * scale; canvas.height = height * scale; pen.scale(scale, scale);
    pen.fillStyle = '#FFFFFF'; pen.fillRect(0, 0, width, height); pen.textBaseline = 'alphabetic';
    const write = (value, x, y, font, color, align = 'left') => { pen.font = font; pen.fillStyle = color; pen.textAlign = align; pen.fillText(value, x, y); };
    titles.forEach((row, index) => write(row, pad, pad + 24 + index * 32, head(800, 26), '#161614'));
    write(new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' }) + ' · Paid by ' + wrap(name(payer), plain, 220)[0], pad, pad + titles.length * 32 + 14, plain, '#4B5563');
    pen.fillStyle = '#F3F4F6'; pen.fillRect(0, top, width, 28);
    write('Name', pad, top + 19, small, '#4B5563'); write('What they had', from, top + 19, small, '#4B5563');
    for (const column of columns) write(column.title, column.x, top + 19, small, '#4B5563', 'right');
    let y = top + 28;
    people.forEach((person, index) => {
      if (index) { pen.fillStyle = '#E5E7EB'; pen.fillRect(pad, y, width - pad * 2, 1); }
      person.name.forEach((row, at) => write(row, pad, y + 23 + at * line, bold, '#161614'));
      person.rows.forEach((row, at) => write(row, from, y + 23 + at * line, plain, '#4B5563'));
      for (const column of columns) write(column.cells[index], column.x, y + 23, column.last ? bold : plain, '#161614', 'right');
      y += person.height;
    });
    pen.fillStyle = '#D4F038'; pen.fillRect(0, y, width, 40);
    write('Total', pad, y + 25, bold, '#161614');
    for (const column of columns) write(column.foot, column.x, y + 25, bold, '#161614', 'right');
    // Made in one go: the browser can postpone toBlob while it is busy.
    return new Blob([Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), letter => letter.charCodeAt(0))], { type:'image/png' });
  }
  async function openShare(from, details) {
    const run = bill.run;
    try {
      const blob = await drawBill(details);
      if (run !== bill.run) return;
      const name = 'bill-' + (searchable(details.title).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'split') + '-' + details.date + '.png';
      if (bill.picture) URL.revokeObjectURL(bill.picture.url);
      bill.picture = { from, blob, url:URL.createObjectURL(blob), file:new File([blob], name, { type:'image/png' }) };
    } catch { showToast('The picture could not be made. Try again.'); return; }
    byId('bill-picture').src = bill.picture.url;
    byId('bill-picture').alt = details.title + ': ' + details.shares.map(share => label(share.who) + ' ' + money(share.total, details.currency)).join(', ');
    let direct = false;
    try { direct = Boolean(navigator.canShare?.({ files:[bill.picture.file] })); } catch {}
    byId('bill-share-send').classList.toggle('hidden', !direct);
    byId('bill-share-copy').classList.toggle('hidden', !window.ClipboardItem || !navigator.clipboard?.write);
    byId('bill-share-copy').textContent = 'Copy picture'; fail('bill-share-error', '');
    byId('bill-share-confirm').classList.toggle('hidden', from !== 'review');
    byId('bill-share-back').textContent = from === 'review' ? 'Back to edit' : from === 'edited' ? 'Close' : 'Back';
    step('share');
  }
  byId('bill-share-open').addEventListener('click', () => {
    const ready = finished();
    if (!ready) return;
    const shares = billShares(ready.items, ready.tax, ready.tip);
    openShare('review', { ...ready, shares, total:shares.reduce((sum, share) => sum + cents(share.total), 0) / 100 });
  });
  byId('bill-share-saved').addEventListener('click', () => {
    const { tx, items, shares, payer, tax, tip } = bill.parts.saved;
    openShare('done', { title:tx.title, date:tx.date, currency:tx.currency, total:tx.amount, payer, shares, items, tax, tip });
  });
  byId('bill-share-back').addEventListener('click', () => { if (bill.picture.from === 'edited') hide(); else step(bill.picture.from); });
  // Sharing first must never get in the way of saving: the bill is still here, and can be saved from the picture.
  byId('bill-share-confirm').addEventListener('click', () => { step('review'); byId('bill-review').requestSubmit(); });
  byId('bill-share-send').addEventListener('click', async () => {
    try { await navigator.share({ files:[bill.picture.file] }); }
    catch (error) { if (error.name !== 'AbortError') fail('bill-share-error', 'This device could not share it. Copy or download the picture instead.'); }
  });
  byId('bill-share-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png':bill.picture.blob })]); byId('bill-share-copy').textContent = 'Copied ✓'; }
    catch { fail('bill-share-error', 'This browser does not allow copying pictures. Download it instead.'); }
  });
  byId('bill-share-save').addEventListener('click', () => { const link = document.createElement('a'); link.href = bill.picture.url; link.download = bill.picture.file.name; link.click(); });

  /* ---------- From the saved expense, for whoever recorded it and for the friend ---------- */
  const baseEdit = openTransactionEdit;
  openTransactionEdit = function (id) {
    const result = baseEdit.apply(this, arguments), saved = savedBill(state.transactions.find(tx => tx.id === id)), box = byId('bill-saved');
    box.classList.toggle('hidden', !saved || !state.editingTransactionId);
    box.dataset.id = saved ? id : '';
    return result;
  };
  const baseOpen = openModal;
  openModal = function () { byId('bill-saved').classList.add('hidden'); return baseOpen.apply(this, arguments); };
  byId('bill-saved').addEventListener('click', () => {
    const saved = savedBill(state.transactions.find(tx => tx.id === byId('bill-saved').dataset.id));
    if (!saved) return;
    closeModal();
    if (!saved.edited) return showParts(saved);
    const { tx, items, shares, payer, tax, tip } = saved;
    bill.parts = { saved, others:[] }; show();
    openShare('edited', { title:tx.title, date:tx.date, currency:tx.currency, total:shares.reduce((sum, share) => sum + cents(share.total), 0) / 100, payer, shares, items, tax, tip });
    fail('bill-share-error', 'The amounts of this expense were changed after the bill was split. This picture shows the split as it was made.');
  });
  window.showBillLines = async (itemId, share, currency) => {
    const box = byId('shared-item-lines');
    box.innerHTML = ''; box.dataset.item = itemId;
    const result = await db.rpc('my_bill_lines', { p_item:itemId });
    if (result.error || !result.data?.length || box.dataset.item !== itemId) return;
    const sum = result.data.reduce((total, row) => total + Number(row.part), 0), extra = Math.round((share - sum) * 100) / 100;
    if (extra < -0.05) return; // the amounts were changed after splitting the bill
    box.innerHTML = result.data.map(row => '<li><span>' + esc(row.line) + (row.people > 1 ? ' <small>shared by ' + row.people + '</small>' : '') + '</span><span>' + money(Number(row.part), currency) + '</span></li>').join('') + (extra > 0.02 ? '<li><span>Tax or tip</span><span>' + money(extra, currency) + '</span></li>' : '');
  };
});
