'use strict';
// A band's marketing pack (bandpack.py), a section of Social cuts: everything there is to post for its next show, made of one imported show. The page
// goes in the order the work does: the show's details, the moments the finder picked (each heard before it is approved), the clips, who in the band
// said they may be public, and the folder to post from. Nothing is posted from here.
// Uses app.js's api(), node(), editing(), part and csrf; nav.js's concert.sure() and fail().
(() => {
  const panel = document.querySelector('#packs'); if (!panel) return;
  const WANTED = [['band', 'Band'], ['date', 'Date of the upcoming show', 'date'], ['doors', 'Doors', 'time'], ['start', 'Show', 'time'], ['venue', 'Venue'], ['town', 'Town'], ['tickets', 'Tickets, in words'], ['tickets_link', 'Ticket link'], ['others', 'With (other bands, a comma between them)'], ['ages', 'Ages'], ['price', 'Price']];
  const BOOKING = [['email', 'Booking email'], ['phone', 'Booking phone'], ['web', 'Booking website']], PAGES = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['web', 'Website']];
  const LOOKS = { clean: 'Clean', beat: 'Beat, line by line', stacked: 'Stacked', bold: 'Bold', own: 'The brand kit’s own style', mixed: 'Mixed: another for each clip' };
  let state = null, show = '', name = '', form = null, busy = false, said = '', drawn = '', words = {}, playing = null, timer = null, opened = {}, cards = null, asking = 0, style = null, styler = null;
  const make = (tag, text, className) => { const e = node(tag, text ?? ''); if (className) e.className = className; return e; };
  const button = (text, act, className) => { const b = make('button', text, className); b.type = 'button'; b.disabled = busy; b.onclick = act; return b; };
  const clock = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
  const seconds = text => { const t = String(text).trim(); return /^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t) ? t.split(':').reduce((sum, p) => sum * 60 + Number(p), 0) : null; };
  const day = iso => new Date(`${iso}T12:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const pack = () => state?.pack, theShow = () => state?.shows.find(s => s.id === show), job = () => String(state?.job?.task).startsWith('pack') || state?.job?.state === 'making' ? state.job : null, making = () => state?.job?.state === 'making';
  const at = more => `${new URLSearchParams({ show, name, ...more })}`;

  async function refresh(force) {
    if (part !== '/packs' || document.hidden || !csrf || (busy && !force)) return;
    let got; try { got = await api(show && name ? `/api/packs?${at()}` : '/api/packs'); } catch (error) { if (name && !error.unreachable) { said = error.message; name = ''; return refresh(true); } if (!state) panel.replaceChildren(make('p', error.message, 'recording-warning')); return; }
    const was = state?.job; state = got;
    if (!theShow()) { show = got.shows[0]?.id || ''; name = ''; form = null; }
    // A pack planned from here is opened when the finder is done with it.
    if (was?.state === 'making' && was.task === 'pack-plan' && got.job?.state === 'made' && got.job.show === show && got.job.result?.name) { name = got.job.result.name; form = null; words = {}; await refresh(true); return; }
    if (!name && !form && theShow()?.packs.length) { name = theShow().packs[0].name; await refresh(true); return; }
    paint(force);
  }
  /** One request that changes something; the pack as it is then, or the job it began. */
  async function send(path, body, after) {
    if (busy) return; busy = true; said = ''; paint(true);
    try { const got = await api(path, { method: 'POST', body: JSON.stringify({ show, name, ...body }) }); if (got.items) state.pack = got; else state.job = got; after?.(got); } catch (error) { said = error.message; }
    busy = false; await refresh(true); if (said) panel.querySelector('.pack-said')?.scrollIntoView({ block: 'nearest' });
  }
  const change = (item, body) => { delete words[item]; return send('/api/packs/edit', { change: { item, ...body } }); };

  // -- the form: a new pack, or the details of this one
  function begin(from) {
    styler = null;
    const d = from?.details || {}, o = from?.options || {};
    form = { old: from?.name || '', name: from?.name || '', programmes: new Set(from?.programmes || theShow().sets), details: Object.fromEntries(WANTED.map(([k]) => [k, k === 'others' ? (d.others || []).join(', ') : d[k] || ''])), contact: { ...d.contact }, links: { ...d.links }, played: { ...from?.played },
      sections: new Set(o.sections || Object.keys(state.sections)), ...chosenOf(o), chosen: !!from, places: new Set(o.places || []) };
    said = ''; paint(true); panel.querySelector('input')?.focus(); formCards();
  }
  // Who is named: one choice for the whole pack, and another for any part of it.
  const CREDITS = [['usual', 'As suits each clip'], ['band', 'The band’s name only, no players'], ['full', 'In full on every clip']], WAYS = { video: 'In the video', words: 'In the words beside it', both: 'In both', none: 'Nowhere' };
  const chosenOf = o => ({ look: o?.look || 'beat', brand: o?.brand || '', credits: o?.credits || 'usual', named: { ...o?.named } });
  const styleOf = f => ({ look: f.look, brand: f.brand || null, credits: f.credits, named: Object.fromEntries(Object.entries(f.named).filter(([, w]) => w)) });
  function naming(of, changed) {
    const box = make('div'), row = make('div', '', 'pack-fields'), each = make('details'), parts = make('div', '', 'pack-fields'); row.append(chooser('Who is named', CREDITS, of, 'credits'));
    for (const [key, title] of Object.entries(state.sections)) { const n = state.naming[key]; parts.append(chooser(title, [['', 'As chosen for the pack'], ...n.may.map(w => [w, `${WAYS[w]}${w === n.usual ? ' (usual)' : ''}`])], of.named, key)); }
    each.append(make('summary', 'Choose for each part of the pack'), parts); each.open = !!opened.naming; each.ontoggle = () => { opened.naming = each.open; };
    for (const s of [...row.querySelectorAll('select'), ...parts.querySelectorAll('select')]) { const keep = s.onchange; s.onchange = () => { keep(); of.chosen = true; changed(); }; }
    box.append(row, each, make('p', 'As suits each clip: everybody is named once. Songs, posts and reels open with their credits; stories name whoever leads at the start and the others on the last card; the announcement leaves them to the words beside it, and YouTube has them in both.', 'pack-note')); return box;
  }
  const givenDetails = f => ({ ...Object.fromEntries(Object.entries(f.details).filter(([, v]) => String(v || '').trim())), others: f.details.others.split(',').map(s => s.trim()).filter(Boolean) });
  const formCards = () => drawCards(form, givenDetails(form), [...form.programmes][0] || theShow().sets[0]);
  function field(of, key, label, type = 'text') { const l = make('label', label), i = document.createElement('input'); i.type = type; i.value = of[key] || ''; i.maxLength = 500; i.oninput = () => { of[key] = i.value; }; l.append(i); return l; }
  function ticks(title, all, set) {
    const box = make('fieldset', '', 'credit-section'); box.append(make('legend', title));
    for (const [key, text] of all) { const l = make('label', '', 'check'), i = document.createElement('input'); i.type = 'checkbox'; i.checked = set.has(key); i.onchange = () => { i.checked ? set.add(key) : set.delete(key); }; l.append(i, ` ${text}`); box.append(l); }
    return box;
  }
  function chooser(title, all, of, key) { const l = make('label', title), s = document.createElement('select'); s.dataset.of = key; for (const [value, text] of all) { const o = make('option', text); o.value = value; o.selected = value === of[key]; s.append(o); } s.onchange = () => { of[key] = s.value; }; l.append(s); return l; }
  // -- how it looks: the brand kit and the look, and what the cards are like in them
  const kits = () => [['', `As the show’s credits${state.usual ? ', else the usual one' : ''}`], ...state.kits.map(k => [k.id, k.name]), ['plain', 'None']];
  /** What the band's newest pack has, of any show: the next one begins with it. */
  function remembered(band) {
    const was = state.shows.flatMap(s => s.packs).filter(p => p.band.trim().toLowerCase() === band.trim().toLowerCase()).sort((a, b) => b.planned - a.planned)[0]; if (!was) return null;
    return { ...chosenOf(was), look: state.looks.includes(was.look) ? was.look : 'beat', brand: was.brand === 'plain' || state.kits.some(k => k.id === was.brand) ? was.brand : '' };
  }
  // The page shows pictures from blob: addresses, not data: ones.
  function picture(data) { const bytes = Uint8Array.from(atob(data.split(',')[1]), c => c.charCodeAt(0)); return URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })); }
  function paintCards() {
    const box = panel.querySelector('.pack-cards'); if (!box) return; if (!cards) { box.replaceChildren(make('p', 'Drawing the cards…', 'pack-note')); return; }
    if (cards.problem) { box.replaceChildren(make('p', cards.problem, 'recording-warning')); return; }
    const row = make('div', '', 'pack-card-row'); for (const c of cards.pictures) { const f = make('figure', '', c.wide ? 'wide' : ''), i = document.createElement('img'); i.src = c.at ||= picture(c.image); i.alt = c.name; f.append(i, make('figcaption', c.name)); row.append(f); }
    box.replaceChildren(make('p', cards.kit ? `Drawn with the brand kit ${cards.kit}.` : 'Drawn without a brand kit.', 'pack-note'), row, ...cards.advice.map(a => make('p', a, 'recording-warning')));
  }
  async function drawCards(of, details, programme) {
    const mine = ++asking; for (const c of cards?.pictures || []) if (c.at) URL.revokeObjectURL(c.at); cards = null; paintCards(); let got;
    try { got = await api('/api/packs/preview', { method: 'POST', body: JSON.stringify({ show, programme, details, look: of.look, brand: of.brand || null }) }); } catch (error) { got = { problem: error.message }; }
    if (mine === asking) { cards = got; paintCards(); }
  }
  /** The kit whose fonts and colours the cards are in now: the one chosen, or the one that stands for "as the show's credits". */
  const wornKit = (of, from) => from.kits.find(k => k.id === of.brand) || (!of.brand && cards?.kit && from.kits.find(k => k.name === cards.kit)) || null;
  /** The style itself, changed here with the same controls as on the Brand kits page, and kept in the kit. */
  async function openStyler(of, details, draw) {
    let from; try { from = await api('/api/brands'); } catch (error) { concert.fail(error); return; }
    const kit = wornKit(of, from), { id, files, advice, ...settings } = kit || { id: null, ...from.blank, name: '' }, draft = cardStyle.copy(settings), box = make('fieldset', '', 'credit-section pack-styler'), line = make('p', '', 'pack-note'), actions = make('div', '', 'actions');
    draft.cards ||= cardStyle.copy(from.cards.starts.find(s => s.key === (['clean', 'stacked', 'bold'].includes(of.look) ? of.look : 'beat')).cards); line.setAttribute('role', 'status');
    const mine = styler = { element: box, editor: cardStyle.editor({ from, draft, id: kit?.id ?? null, files: slot => files?.[slot] ? { has: files[slot], buttons: [] } : null, details, changed: () => { line.textContent = 'Changes not saved yet.'; } }) };
    const keep = async (path, body) => {
      let got; try { got = await api(path, { method: 'POST', body: JSON.stringify(body) }); } catch (error) { line.className = 'recording-warning'; line.textContent = error.message; return; }
      if (styler === mine) styler = null; state.kits = got.kits.map(k => ({ id: k.id, name: k.name, own: !!k.cards })); of.brand = got.opened; of.look = 'own'; of.chosen = true; paint(true); draw();
    };
    const anew = async () => { const answer = await concert.ask({ title: 'Save as a new brand kit', text: 'The band it is for, or another name for this style:', fields: [{ name: 'name', label: 'Name' }], ok: 'Save' }); if (answer) kit ? keep('/api/brands/copy', { id: kit.id, name: answer.name, kit: draft }) : keep('/api/brands', { id: null, kit: { ...draft, name: answer.name } }); };
    if (kit) actions.append(button(`Save to ${kit.name}`, () => keep('/api/brands', { id: kit.id, kit: draft }), 'primary'));
    actions.append(button(kit ? 'Save as a new kit' : 'Save it', anew, kit ? '' : 'primary'), button('Close without saving', () => { styler = null; paint(true); }));
    box.append(make('legend', kit ? `The style of ${kit.name}` : 'A style of the band’s own'), make('p', kit ? 'It is kept in the brand kit: whatever wears that kit changes with it, its credits too where the fonts or colours do. To leave it as it is, save this as a new kit.' : 'It is kept as a brand kit, which the band’s next packs begin with too.', 'pack-note'), mine.editor.element, line, actions);
    paint(true); mine.editor.look(); box.scrollIntoView({ block: 'nearest' });
  }
  /** The two choices and the cards in them. draw(): asks for the cards again. details(): the show they are for. */
  function styling(of, draw, details) {
    const box = make('div'), row = make('div', '', 'pack-fields'), about = make('p', '', 'pack-note'), link = make('a', 'Brand kits'); link.href = concert.at('/brand');
    row.append(chooser('Brand kit: the band’s fonts, colours and logo', kits(), of, 'brand'), chooser('Look of the cards', state.looks.map(l => [l, LOOKS[l] || l]), of, 'look'));
    const [brand, look] = row.querySelectorAll('select');
    for (const s of [brand, look]) { const keep = s.onchange; s.onchange = () => {
      keep(); of.chosen = true;
      // A kit with a style of its own is chosen for it; one without has none to show.
      if (s === brand) { const own = state.kits.find(k => k.id === of.brand)?.own; if (own) of.look = 'own'; else if (of.look === 'own') of.look = 'beat'; look.value = of.look; }
      if (styler) { styler = null; box.querySelector('.pack-styler')?.remove(); }
      draw();
    }; }
    const change = button('Change the style', () => openStyler(of, details, draw)); change.disabled = busy; const row2 = make('div', '', 'actions'); row2.append(change);
    about.append('Fonts, colours, background and where each line goes: change them here, or on the ', link, ' page, where a kit’s logo is.'); box.append(row, about, make('div', '', 'pack-cards'), styler ? styler.element : row2); return box;
  }
  async function plan() {
    const f = form, clean = of => Object.fromEntries(Object.entries(of).filter(([, v]) => String(v || '').trim()));
    if (!f.name.trim()) { said = 'Give the pack a name.'; paint(true); return; }
    if (theShow().packs.some(p => p.name === f.name.trim()) && !await concert.sure(`Choose the moments of ${f.name.trim()} again?\nIts picks, and the words you changed, are begun again. Clips already made of the same moments are kept.`, { ok: 'Choose again' })) return;
    name = f.name.trim();
    const details = { ...givenDetails(f), contact: clean(f.contact), links: clean(f.links) };
    await send('/api/packs/plan', { programmes: [...f.programmes], details, played: clean(f.played), options: { sections: [...f.sections], ...styleOf(f), places: [...f.places] } }, () => { name = ''; });
    if (said) { name = f.old; paint(true); }
  }
  function drawForm() {
    const box = make('article', '', 'recording-item pack-form'), group = (title, ...fields) => { const g = make('fieldset', '', 'credit-section'), row = make('div', '', 'pack-fields'); g.append(make('legend', title)); row.append(...fields); g.append(row); return g; };
    box.append(make('h3', form.old ? `Change ${form.old}` : 'A new marketing pack'));
    const looks = make('fieldset', '', 'credit-section'); looks.append(make('legend', 'How it looks'), styling(form, formCards, () => givenDetails(form))); const who = make('fieldset', '', 'credit-section'); who.append(make('legend', 'Who is named'), naming(form, () => {}));
    box.append(group('This pack', field(form, 'name', 'Name of the pack')), ticks('Take clips from', theShow().sets.map(s => [s, s]), form.programmes),
      group('The upcoming show', ...WANTED.map(([key, label, type]) => field(form.details, key, label, type))), group('For whoever books the band', ...BOOKING.map(([key, label]) => field(form.contact, key, label))),
      group('The band’s own pages', ...PAGES.map(([key, label]) => field(form.links, key, label))), group('The show that was filmed, for the thank-you', field(form.played, 'date', 'Date', 'date'), field(form.played, 'venue', 'Venue'), field(form.played, 'town', 'Town')),
      ticks('What to make', Object.entries(state.sections), form.sections), ticks('Other places to make a folder for', Object.entries(state.places), form.places),
      looks, who);
    // The cards are drawn again with the details as they are typed; a band that had a pack before begins with the style of that one.
    for (const input of box.querySelectorAll('.pack-fields input')) input.addEventListener('change', () => {
      const was = !form.chosen && remembered(form.details.band); if (was) { Object.assign(form, was); for (const key of ['look', 'brand', 'credits']) box.querySelector(`[data-of="${key}"]`).value = was[key]; for (const key of Object.keys(state.sections)) box.querySelector(`[data-of="${key}"]`).value = was.named[key] || ''; }
      formCards();
    });
    const row = make('div', '', 'actions'); const go = button('Find the moments', plan, 'primary'); go.disabled = busy || making() || state.live;
    row.append(go, button('Cancel', () => { form = null; cards = null; styler = null; said = ''; refresh(true); })); box.append(row); return box;
  }

  // -- hearing a pick
  function play(item, n, stretch) {
    const seen = pack().watch[stretch.programme]; playing = { item, n }; const box = panel.querySelector(`[data-player="${item}"]`); if (!box || !seen) return;
    const video = document.createElement('video'); video.controls = true; video.playsInline = true; video.src = `/api/imported-shows/video?${new URLSearchParams({ show, name: stretch.programme, ...(seen.preview ? { preview: 1, v: seen.preview } : {}) })}#t=${stretch.from}`;
    video.addEventListener('loadedmetadata', () => { video.currentTime = stretch.from; video.play().catch(() => {}); }, { once: true });
    video.ontimeupdate = () => { if (video.currentTime >= stretch.to && !video.dataset.over) { video.dataset.over = '1'; video.pause(); } };
    video.onerror = () => { box.replaceChildren(make('p', 'It could not be played here. The programme plays only on the computer the manager runs on.', 'recording-warning')); };
    const old = panel.querySelector('.pack-player video'); if (old) old.closest('.pack-player').replaceChildren();
    box.replaceChildren(make('p', `${stretch.programme}, ${clock(stretch.from)} to ${clock(stretch.to)}`, 'pack-note'), video);
  }
  function drawStretch(item, s, n) {
    const row = make('li'), line = make('div', '', 'actions'), seen = pack().watch[s.programme], locked = making();
    const hear = button('Play', () => play(item.id, n, s)); hear.disabled = !(seen?.preview || seen?.video); hear.setAttribute('aria-label', `Play stretch ${n + 1} of ${item.name}`);
    line.append(hear, make('strong', `${clock(s.from)} to ${clock(s.to)}`), make('span', pack().programmes.length > 1 ? s.programme : ''));
    row.append(line); if (s.why) row.append(make('p', s.why[0].toUpperCase() + s.why.slice(1) + '.', 'pack-note'));
    const cut = s.clean && [s.clean.from === false && 'begins', s.clean.to === false && 'ends'].filter(Boolean); if (cut?.length) row.append(make('p', `Somebody may be singing where it ${cut.join(' and ')}: listen.`, 'recording-warning'));
    const own = make('details'); own.append(make('summary', 'Change its times')); const times = { programme: s.programme, from: clock(s.from), to: clock(s.to) }, fields = make('div', '', 'pack-fields');
    if (pack().programmes.length > 1) fields.append(chooser('Programme', pack().programmes.map(p => [p, p]), times, 'programme'));
    fields.append(field(times, 'from', 'From (minutes:seconds)'), field(times, 'to', 'To')); const use = button('Use these times', () => { const from = seconds(times.from), to = seconds(times.to); if (from === null || to === null) { said = 'Write the times as minutes:seconds, like 12:34.5.'; paint(true); return; } change(item.id, { do: 'put', stretch: n, programme: times.programme, from, to }); }); use.disabled = busy || locked;
    own.append(fields, use); const more = make('div', '', 'actions');
    if (item.kind !== 'song') { const b = button('Another moment', () => change(item.id, { do: 'swap', stretch: n })); b.disabled = busy || locked; more.append(b); }
    if (item.stretches.length > 1) { const b = button('Take it out', () => change(item.id, { do: 'drop', stretch: n })); b.disabled = busy || locked; more.append(b); }
    row.append(more, own); return row;
  }
  // -- the words
  async function readWords(item) { try { words[item.id] = (await api(`/api/packs/words?${at({ item: item.id })}`)).words; } catch (error) { words[item.id] = []; concert.fail(error); } paint(true); }
  function drawWords(item) {
    const box = make('details'), key = `words ${item.id}`; box.append(make('summary', 'What to write beside it')); box.open = !!opened[key];
    box.ontoggle = () => { opened[key] = box.open; if (box.open && !words[item.id]) readWords(item); };
    for (const w of words[item.id] || []) {
      const one = make('div', '', 'pack-words'), text = document.createElement('textarea'); text.value = w.text; text.rows = Math.min(12, Math.max(3, w.text.split('\n').length + 1)); text.setAttribute('aria-label', `Words for ${w.name}`);
      one.append(make('h5', w.name), make('p', w.read ? 'Read.' : 'A draft: nobody has read it yet.', w.read ? 'pack-note' : 'recording-warning'));
      let title = null; if (w.titled) { title = document.createElement('input'); title.value = w.title; title.setAttribute('aria-label', `Title for ${w.name}`); one.append(title); }
      one.append(text); for (const wrong of w.wrong) one.append(make('p', `${wrong[0].toUpperCase()}${wrong.slice(1)}.`, 'recording-warning')); if (w.add?.length) one.append(make('p', `Put on by hand: ${w.add.join(' · ')}`, 'pack-note'));
      one.append(button('Keep it, I have read it', async () => { await send('/api/packs/edit', { change: { do: 'words', item: item.id, place: w.place, text: text.value, ...(title ? { title: title.value } : {}), read: true } }); if (!said) readWords(item); })); box.append(one);
    }
    return box;
  }
  function drawItem(item) {
    const box = make('article', '', `recording-item pack-item${item.on ? '' : ' pack-off'}`), head = make('div', '', 'actions'), locked = making(); box.dataset.item = item.id;
    const on = make('label', '', 'check'), tick = document.createElement('input'); tick.type = 'checkbox'; tick.checked = item.on; tick.disabled = busy || locked; tick.onchange = () => change(item.id, { do: 'on', on: tick.checked }); tick.setAttribute('aria-label', `Make ${item.name}`); on.append(tick, ' ', make('strong', item.name)); head.append(on);
    head.append(make('span', `${item.long < 100 ? `${item.long.toFixed(0)} s` : clock(item.long)} · ${item.shapes.map(s => ({ tall: '9:16', portrait: '4:5', wide: '16:9' })[s]).join(', ')}`)); if (item.on) head.append(make('span', item.made ? 'Made' : item.approved ? 'Approved' : 'Not approved yet', `chip${item.made || item.approved ? '' : ' quiet'}`)); box.append(head);
    if (!item.on) return box;
    if (item.kind === 'song') { const t = { title: item.title || '' }, line = make('div', '', 'actions'); line.append(field(t, 'title', 'Title of the song')); const b = button('Keep the title', () => change(item.id, { do: 'title', title: t.title })); b.disabled = busy || locked; line.append(b); box.append(line); }
    if (!item.stretches.length) box.append(make('p', 'No footage: its card, on the brand’s background.', 'pack-note'));
    const list = make('ol', '', 'pack-stretches'); item.stretches.forEach((s, n) => list.append(drawStretch(item, s, n)));
    // Once approved, its moments are folded away: a pack is some twenty clips.
    if (item.approved && item.stretches.length) { const key = `moments ${item.id}`, d = make('details'); d.append(make('summary', item.stretches.length === 1 ? 'The moment in it' : `The ${item.stretches.length} moments in it`), list); d.open = !!opened[key]; d.ontoggle = () => { opened[key] = d.open; }; box.append(d); } else box.append(list); const player = make('div', '', 'pack-player'); player.dataset.player = item.id; box.append(player);
    if (item.problem) box.append(make('p', `${item.problem}.`, 'recording-warning'));
    const row = make('div', '', 'actions'); const ok = button(item.approved ? 'Take the approval back' : 'Approve', () => change(item.id, { do: 'approve', approved: !item.approved }), item.approved ? '' : 'primary'); ok.disabled = busy || locked || (!item.approved && !!item.problem); row.append(ok);
    if (item.section !== 'booking') { const l = make('label', 'Post on '), d = document.createElement('input'); d.type = 'date'; d.value = item.post_on || ''; d.disabled = busy || locked; d.onchange = () => change(item.id, { do: 'day', post_on: d.value || null }); l.append(d); row.append(l); }
    box.append(row, make('p', `Goes to ${item.places.map(p => p.name).join(', ') || 'no place you chose'}.`, 'pack-note'));
    if (item.was) box.append(make('p', 'It was changed since it was made: it will be made again.', 'recording-warning'));
    if (item.made) {
      const out = make('div', '', 'pack-made'); for (const f of item.made.files) { const v = document.createElement('video'); v.controls = true; v.preload = 'none'; v.playsInline = true; v.src = `/api/packs/file?${at({ file: f.file, v: Math.round(item.made.at) })}`; const cover = f.shape === '16:9' ? item.made.pictures.thumbnail : item.made.pictures.cover; if (cover) v.poster = `/api/packs/file?${at({ file: cover, v: Math.round(item.made.at) })}`; v.setAttribute('aria-label', `${item.name}, ${f.shape}`); const fig = make('figure'); fig.append(v, make('figcaption', `${f.shape} · ${f.seconds.toFixed(0)} s${f.credits ? '' : ' · no credits on it'}`)); out.append(fig); } box.append(out);
      const told = [...item.made.notes, ...item.made.files.flatMap(f => [...f.left.map(l => `${f.shape}, ${clock(l.at)}: ${l.who} is ${l.what}`), ...f.checks.map(c => `${f.shape}: ${c}`)])];
      if (told.length) { const d = make('details'); d.append(make('summary', `${told.length} thing${told.length === 1 ? '' : 's'} to look at`)); const ul = make('ul'); for (const t of told) ul.append(make('li', t)); d.append(ul); box.append(d); }
      if (item.section !== 'booking') box.append(drawWords(item));
    }
    return box;
  }

  function drawJob() {
    const j = job(); if (!j) return null; const box = make('div');
    if (j.state === 'making') {
      const bar = document.createElement('progress'); bar.max = 1; bar.value = j.share || 0; const line = make('p', ` ${j.recording}: ${j.stage}${j.detail ? ` (${j.detail})` : ''} · ${Math.round((j.share || 0) * 100)}%`, 'activity running'); line.prepend(bar);
      box.append(line, button('Stop', async () => { try { await api('/api/social-cuts/stop', { method: 'POST', body: '{}' }); } catch (error) { concert.fail(error); } refresh(true); })); if (j.task === 'pack') box.append(make('p', 'Clips that are finished stay when it is stopped, and it goes on from there.', 'pack-note'));
    } else if (j.state === 'failed') box.append(make('p', `${j.recording}: ${j.problem}`, 'recording-warning'));
    else if (j.state === 'stopped') box.append(make('p', `${j.recording}: ${j.problem}. What was finished is kept.`, 'recording-warning'));
    else if (j.task === 'pack') { box.append(make('p', `${j.recording}: ${j.result.made} clip${j.result.made === 1 ? '' : 's'} made in ${clock(j.result.took_seconds).split('.')[0]}${j.result.there ? `, ${j.result.there} there already` : ''}.`, 'activity done')); for (const f of j.result.failed) box.append(make('p', `${f.name} was not made: ${f.problem}`, 'recording-warning')); }
    return box.childElementCount ? box : null;
  }
  function drawPack() {
    const p = pack(), out = [], d = p.details, locked = making(), wait = locked || state.live;
    out.push(make('p', [d.band, d.date && day(d.date), d.venue, d.town].filter(Boolean).join(' · '))); for (const w of [...p.without, ...p.short]) out.push(make('p', w, 'pack-note'));
    if (Object.values(p.knows).some(k => !k.crowd)) out.push(make('p', 'Clapping and cheering could only be guessed from the loudness of this show, not heard.', 'pack-note'));
    const missing = Object.entries(p.watch).filter(([, w]) => !w.video && !w.preview).map(([n]) => n); if (missing.length) out.push(make('p', `The picks of ${missing.join(' and ')} cannot be played: make the programme, or its quick preview, in Imported shows first.`, 'recording-warning'));
    const steps = make('ol', '', 'pack-steps'), step = (done, text, ...more) => { const li = make('li', '', done ? 'done' : ''); li.append(make('p', text), ...more); steps.append(li); };
    const all = button('Approve all', async () => { if (await concert.sure('Approve every pick?\nThe finder guesses: it cannot hear whether a moment is good. Play each one first. A whole song without a title stays unapproved.', { ok: 'Approve all' })) send('/api/packs/edit', { change: { do: 'approve', all: true } }); }); all.disabled = busy || locked || !p.waiting;
    step(!p.waiting, p.waiting ? `${p.waiting} pick${p.waiting === 1 ? ' waits' : 's wait'} to be approved. Play each, and swap or change what is not good.` : 'Every pick is approved.', all);
    const go = button(p.unmade && p.items.some(i => i.made) ? 'Make the rest' : 'Make the clips', () => send('/api/packs/make', {}), 'primary'); go.disabled = busy || wait || !!p.waiting || !p.unmade; step(!p.unmade, p.unmade ? `${p.unmade} clip${p.unmade === 1 ? '' : 's'} to make. It can take an hour or more; you can stop and go on later.` : 'Every clip is made. Watch each one and listen to it: nobody has yet.', go);
    const by = { by: '' }, clear = button('They may be public', () => { if (by.by.trim()) send('/api/packs/clear', { by: by.by.trim() }); else { said = 'Write who in the band said so.'; paint(true); } }); clear.disabled = busy || locked || !!p.unmade;
    const row = make('div', '', 'actions'); row.append(field(by, 'by', 'Who in the band said so, for everybody in it'), clear); step(!!p.cleared, p.cleared ? `${p.cleared.by} said on ${new Date(p.cleared.at * 1000).toLocaleString()} that these clips may be public.` : p.was_cleared ? 'The clips were changed since somebody said they may be public: ask again.' : 'Somebody in the band says that these clips may be public.', ...(p.cleared ? [] : [row]));
    const kit = button(p.kit ? 'Make the folder again' : 'Make the folder to post from', () => send('/api/packs/kit', {})); kit.disabled = busy || wait || !p.cleared; const more = [kit];
    if (p.kit) { if (p.kit.zip) { const a = make('a', 'Download the zip', 'button'); a.href = `/api/packs/file?${at({ file: 'zip' })}`; more.push(a); } if (!p.kit.stands) more.push(make('p', 'Something was changed since: make it again.', 'recording-warning')); more.push(make('p', `${p.kit.posts} posts for ${Object.keys(p.kit.places).length} places, in ${p.kit.folder}. ${p.kit.unread ? `${p.kit.unread} captions are drafts nobody has read.` : 'Every caption has been read.'} Open PLAN.html in it: it says what goes up when.`)); for (const l of p.kit.left_out) more.push(make('p', `Left out: ${l.name}, for ${l.place}: ${l.why.join('; ')}.`, 'pack-note')); }
    step(!!p.kit?.stands, 'The folder to post from: a folder for each place, the words, a dated plan and a calendar file. The band posts it by hand, from its own accounts.', ...more);
    out.push(steps);
    const o = p.options; if (style?.of !== name) style = { ...chosenOf(o), of: name }; const same = () => JSON.stringify(styleOf(style)) === JSON.stringify(styleOf(chosenOf(o)));
    const looks = make('details', '', 'pack-style'), worn = state.kits.find(k => k.id === o.brand)?.name, drawNow = () => { keep.disabled = busy || locked || same(); drawCards(style, { ...d, logos: undefined }, p.programmes[0]); };
    looks.append(make('summary', `How it looks, and who is named: ${LOOKS[o.look].split(',')[0].split(':')[0].toLowerCase()}, ${o.brand === 'plain' ? 'no brand kit' : worn ? `the brand kit ${worn}` : 'the brand kit of the show’s credits'}${{ band: ', the band’s name only', full: ', credits in full' }[o.credits] || ''}`), styling(style, drawNow, () => ({ ...d, logos: undefined })));
    if (o.brand && o.brand !== 'plain' && !worn) out.push(make('p', 'The brand kit chosen for this pack is not here any more: choose another under How it looks.', 'recording-warning'));
    const keep = button('Use this look', () => { const chosen = styleOf(style); style = null; styler = null; words = {}; send('/api/packs/edit', { change: { do: 'style', ...chosen } }); }); keep.disabled = busy || locked || same();
    const named = naming(style, () => { keep.disabled = busy || locked || same(); });
    looks.append(named, keep, make('p', 'Clips it changes are made again. Your picks stay approved.', 'pack-note')); looks.open = !!opened.style; looks.ontoggle = () => { opened.style = looks.open; if (looks.open && !cards) drawNow(); }; out.push(looks);
    for (const [key, title] of Object.entries(state.sections)) { const items = p.items.filter(i => i.section === key); if (items.length) out.push(make('h3', title), ...items.map(drawItem)); }
    return out;
  }
  function paint(force) {
    if (!state || (!force && (editing(panel) || panel.querySelector('video:not([preload="none"])') || [...panel.querySelectorAll('video')].some(v => !v.paused)))) { if (state) { const now = panel.querySelector('.pack-job'), j = drawJob(); if (now && !editing(panel)) now.replaceChildren(...(j ? [j] : [])); } return; }
    const key = JSON.stringify([state, show, name, busy, said, words, !!form]); if (!force && key === drawn) return; drawn = key;
    const out = [make('h2', 'Everything to post for a show'), make('p', 'From one filmed show: an announcement, stories for the days before, posts, whole songs for YouTube and Patreon, a reel for bookings, and a recap. This computer makes them after the show, and nothing is posted from here.'), make('p', `The moments are a guess from how loud it is, who leads and where the hits are: play each one before you approve it. ${state.covers}`)];
    if (state.live) out.push(make('p', 'A show is on: clips are made when it is over.', 'recording-warning'));
    if (said) out.push(make('p', said, 'recording-warning pack-said')); const running = make('div', '', 'pack-job'), j = drawJob(); if (j) running.append(j); out.push(running);
    if (state.recordings) out.push(make('p', 'Recordings of the manager’s own that were opened in the editor cannot be used here yet: who is on their cameras is not known, so they cannot be framed for a phone.', 'pack-note'));
    if (!state.shows.length) { const p = make('p', 'No imported show has been cut yet. Begin in '), a = make('a', 'Imported shows'); a.href = concert.at('/imported-shows'); p.append(a, '.'); out.push(p); panel.replaceChildren(...out); return; }
    if (form) out.push(drawForm());
    else {
      const of = { show, name }, row = make('div', '', 'actions pack-choose'), shows = chooser('Show', state.shows.map(s => [s.id, s.name]), of, 'show'); shows.querySelector('select').onchange = e => { show = e.target.value; name = ''; cards = null; styler = null; words = {}; state.pack = null; refresh(true); }; row.append(shows);
      if (theShow().packs.length) { const packs = chooser('Pack', theShow().packs.map(p => [p.name, `${p.name} (${[p.band, p.date && day(p.date)].filter(Boolean).join(', ')})`]), of, 'name'); packs.querySelector('select').onchange = e => { name = e.target.value; words = {}; cards = null; styler = null; refresh(true); }; row.append(packs); }
      const fresh = button('New pack', () => { cards = null; begin(null); }, theShow().packs.length ? '' : 'primary'); fresh.disabled = busy || making(); row.append(fresh); if (pack()) { const b = button('Change its details', () => begin(pack())); b.disabled = busy || making(); row.append(b); } out.push(row);
      if (pack()) out.push(...drawPack());
    }
    const top = scrollY; panel.replaceChildren(...out); if (cards) paintCards(); if (Math.abs(scrollY - top) > 2) scrollTo(0, top); playing = null;
  }
  document.addEventListener('packs-shown', () => { refresh(true); clearInterval(timer); timer = setInterval(() => { if (part !== '/packs') { clearInterval(timer); timer = null; } else refresh(); }, 2500); });
  if (part === '/packs') document.dispatchEvent(new Event('packs-shown'));
})();
