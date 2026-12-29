'use strict';
// The shows ahead (showbook.py): the Shows page, where each is planned days before, and the Live page's line about today's
// (#show-today), with the one press that loads it. Uses app.js's api(), node(), part, role, editing() and csrf.
(() => {
  const panel = document.querySelector('#shows'), today = document.querySelector('#show-today');
  if (!panel || !today) return;
  const LISTS = [['performers', 'Performers', 'Guitar: Ravi Moss'], ['music', 'Music', 'Paper Lanterns: Ada Vale'], ['production', 'Production', 'Sound: Pia Holt'], ['thanks', 'Special thanks', 'The Lantern Room']];
  let state = null, draft = null, opened = '', busy = false, said = null, asked = 0, drawn = '', drawnToday = '';
  const make = (tag, text, className) => { const e = node(tag, text ?? ''); if (className) e.className = className; return e; };
  const button = (text, act, className) => { const b = make('button', text, className); b.type = 'button'; b.onclick = act; b.disabled = busy; return b; };
  const link = (href, text) => { const a = document.createElement('a'); a.href = window.concert.at(href); a.textContent = text; return a; };
  const dayOf = date => new Date(`${date}T12:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const nearness = s => s.today ? 'Today' : s.days === 1 ? 'Tomorrow' : s.days > 1 ? `In ${s.days} days` : '';
  const times = s => [s.load_in && `load-in ${s.load_in}`, s.doors && `doors ${s.doors}`, `starts ${s.start}`, `ends ${s.end} (${s.length})`].filter(Boolean).join(' · ');
  const placeOf = id => state.locations.find(l => l.id === id), kindOf = id => state.modes.find(m => m.id === id)?.name || id;
  const changed = () => draft !== null && JSON.stringify(draft) !== opened;
  const sorry = error => ({ text: error.message, bad: true });
  function line(message) { const p = make('p', message.text, message.bad ? 'recording-warning' : 'show-said'); p.setAttribute('role', message.bad ? 'alert' : 'status'); return p; }

  async function send(body, tell) {
    if (busy) return false;
    busy = true; said = null; repaint();
    try { state = await api('/api/shows', { method: 'POST', body: JSON.stringify(body) }); said = tell ? tell(state) : null; return true; }
    catch (error) { said = sorry(error); return false; }
    finally { busy = false; repaint(); }
  }
  const load = show => send({ load: show.id }, r => ({ text: `“${show.name}” is loaded${r.set.length ? `: ${r.set.map(c => `${c.what.toLowerCase()} ${c.to}`).join(', ')}` : ': everything was set already'}. Next, turn the cameras to their places and press Get ready.` }));
  const putBack = () => send({ put_back: true }, r => ({ text: `What was there before is back.${r.left ? ` ${r.left}.` : ''}` }));
  function loading(show) {                 // the buttons that load a show or put back what it replaced
    if (state.live) return [];
    const primary = show.today || show.changed ? 'primary' : '', out = [];
    if (!show.loaded || show.changed) { const b = button(show.changed ? 'Load again' : 'Load show', () => load(show), primary); b.disabled = busy || !!show.refused; out.push(b); }
    if (show.loaded) out.push(button('Put back what was there', putBack));
    return out;
  }

  // -- one show
  function card(show) {
    const box = make('article', '', `show-card${show.today ? ' today' : ''}`); box.dataset.show = show.id;
    const head = make('h3', show.name); if (show.loaded) head.append(' ', make('span', show.changed ? 'Changed since it was loaded' : 'Loaded', 'show-chip'));
    box.append(head, make('p', [nearness(show), dayOf(show.date), times(show)].filter(Boolean).join(' · ')));
    const place = placeOf(show.location), band = place?.bands.find(b => b.id === show.band), names = LISTS.reduce((n, [key]) => n + show.credits[key].split('\n').filter(Boolean).length, 0);
    box.append(make('p', [kindOf(show.mode), state.locations.length > 1 && place?.name, band && `band profile ${band.name}`, show.credits.none ? 'no credits needed' : names ? `${names} in the credits` : ''].filter(Boolean).join(' · '), 'show-about'));
    if (show.notes) box.append(make('p', show.notes, 'show-notes'));
    if (show.missing.length) {
      const list = document.createElement('ul');
      for (const m of show.missing) { const li = make('li', m.words); if (m.href && (role === 'admin' || !m.href.startsWith('/system'))) li.append(' ', link(m.href, 'Go there')); list.append(li); }
      box.append(make('h4', 'Not prepared yet'), list);
    }
    if (show.refused && !state.live && !show.missing.some(m => m.words === show.refused)) box.append(make('p', show.refused, 'recording-warning'));
    if (show.changes.length && (!show.loaded || show.changed)) {
      const list = document.createElement('ul'); for (const c of show.changes) list.append(make('li', `${c.what}: ${c.from} → ${c.to}`));
      box.append(make('h4', 'Loading it sets'), list);
    }
    const row = make('p', '', 'show-buttons');
    if (!show.past) row.append(...loading(show));
    row.append(button('Change', () => edit(show)), button('Copy', () => edit(show, true)),
      button('Remove', async () => { if (await concert.sure(`Remove “${show.name}”?\nWhat it has loaded stays as it is. Recordings and their credits are not touched.`, { ok: 'Remove', danger: true })) send({ remove: show.id }); }, 'danger'));
    box.append(row); return box;
  }

  // -- filling one in
  function edit(show, copy) {
    const kept = show || { name: '', date: '', load_in: null, doors: null, start: '', end: '', location: state.locations.find(l => l.active)?.id, mode: state.mode, band: null, notes: '', credits: { title: '', none: false, performers: '', music: '', production: '', thanks: '' } };
    const { id, name, date, load_in, doors, start, end, location, mode, band, notes, credits } = kept;
    draft = JSON.parse(JSON.stringify({ ...(show && !copy ? { id } : {}), name, date: copy ? '' : date, load_in, doors, start, end, location, mode, band, notes, credits }));
    opened = JSON.stringify(draft); said = null; repaint();
    panel.querySelector(copy ? '#show-date' : '#show-name')?.focus();
  }
  function field(label, input, more) { const l = make('label', label); l.append(input); if (more) l.append(make('small', more)); return l; }
  function input(type, key, id) { const i = document.createElement('input'); i.type = type; i.value = draft[key] || ''; if (id) i.id = id; i.oninput = () => { draft[key] = i.value || (type === 'time' ? null : ''); }; return i; }
  function choice(options, value, pick, id) {
    const s = document.createElement('select'); s.id = id;
    for (const [key, text] of options) { const o = make('option', text); o.value = key; s.append(o); }
    s.value = value; s.onchange = () => pick(s.value); return s;
  }
  function form() {
    const f = document.createElement('form'); f.className = 'show-form'; f.id = 'show-form'; f.append(make('h3', draft.id ? 'Change the show' : 'Plan a show'));
    const name = input('text', 'name', 'show-name'); name.maxLength = 60; name.required = true;
    const date = input('date', 'date', 'show-date'); date.required = true;
    const start = input('time', 'start', 'show-start'), end = input('time', 'end', 'show-end'); start.required = end.required = true;
    const when = make('div', '', 'show-times');
    when.append(field('Date', date), field('Load-in (optional)', input('time', 'load_in', 'show-load-in')), field('Doors (optional)', input('time', 'doors', 'show-doors')), field('Starts', start), field('Ends', end));
    const what = make('div', '', 'show-times'), bands = make('span');
    const drawBands = () => {
      const has = placeOf(draft.location)?.bands || [], gone = draft.band && !has.some(b => b.id === draft.band);
      bands.replaceChildren(field('Band profile', choice([['', 'None: leave the cameras as they are'], ...has.map(b => [b.id, b.name]), ...(gone ? [[draft.band, 'Removed: choose another']] : [])], draft.band || '', v => { draft.band = v || null; }, 'show-band')));
    };
    what.append(field('Kind of event', choice(state.modes.map(m => [m.id, m.name]), draft.mode, v => { draft.mode = v; }, 'show-mode')));
    if (state.locations.length > 1) what.append(field('Location', choice(state.locations.map(l => [l.id, l.name]), draft.location, v => { draft.location = v; draft.band = null; drawBands(); }, 'show-location')));
    drawBands(); what.append(bands);
    const about = make('p', 'A band profile keeps what each camera shows and the Stage map’s buttons. Save one at the bottom of the '); about.append(link('/cameras', 'Cameras page'), '.');
    const credits = document.createElement('fieldset'), lists = make('div', '', 'show-credits'); credits.append(make('legend', 'Credits'));
    const title = document.createElement('input'); title.type = 'text'; title.id = 'show-credits-title'; title.maxLength = 100; title.value = draft.credits.title; title.placeholder = 'The show’s name'; title.oninput = () => { draft.credits.title = title.value; };
    for (const [key, heading, example] of LISTS) {
      const area = document.createElement('textarea'); area.id = `show-${key}`; area.rows = 5; area.value = draft.credits[key]; area.placeholder = example; area.oninput = () => { draft.credits[key] = area.value; };
      lists.append(field(heading, area));
    }
    const none = document.createElement('input'); none.type = 'checkbox'; none.id = 'show-no-credits'; none.checked = draft.credits.none; none.onchange = () => { draft.credits.none = none.checked; };
    const no = make('label', '', 'check'); no.append(none, ' This show needs no credits');
    const look = make('p', 'One person a line, as “Role: Name”; for music, “Song: who wrote it”. Handles, and how the credits look, are on the '); look.append(link('/credits', 'Credits page'), ' once the show is loaded.');
    credits.append(look, field('Title', title), lists, no);
    const notes = document.createElement('textarea'); notes.id = 'show-notes'; notes.rows = 3; notes.maxLength = 2000; notes.value = draft.notes; notes.placeholder = 'Contacts, parking, what to bring'; notes.oninput = () => { draft.notes = notes.value; };
    const save = make('button', draft.id ? 'Save changes' : 'Save show', 'primary'); save.disabled = busy;
    const row = make('p', '', 'show-buttons');
    row.append(save, button('Cancel', async () => { if (!changed() || await concert.sure('Leave this show without saving your changes?', { ok: 'Leave it' })) { draft = null; said = null; repaint(); } }));
    f.onsubmit = async event => { event.preventDefault(); const name = draft.name; if (await send({ save: draft }, () => ({ text: `“${name}” is saved.` }))) { draft = null; repaint(); } };
    f.append(field('Name', name), when, what, about, credits, field('Notes', notes), ...(said ? [line(said)] : []), row);
    return f;
  }

  // -- the page
  function paint() {
    if (!state) return;
    if (draft) { panel.replaceChildren(form()); return; }
    const ahead = state.shows.filter(s => !s.past), past = state.shows.filter(s => s.past), out = [
      make('p', 'Plan each show ahead: its times, the kind of event, the band profile and the credits. On the day, Load show sets them all in one press. It starts, records and streams nothing.')];
    if (said) out.push(line(said));
    if (state.live) out.push(make('p', 'A show is on air. Shows can be planned now, and loaded once it is over.', 'recording-warning'));
    // Loaded, and no longer listed with a button of its own: what it replaced can still be put back.
    if (state.loaded && !state.live && !ahead.some(s => s.loaded)) { const p = make('p', `“${state.loaded.name}” is still loaded. `); p.append(button('Put back what was there', putBack)); out.push(p); }
    const plan = make('p', '', 'show-buttons'); plan.append(button('Plan a show', () => edit(null), ahead.length ? '' : 'primary')); out.push(plan);
    if (!ahead.length) out.push(make('p', 'No show is planned.')); else out.push(...ahead.map(card));
    out.push(make('small', `This computer is kept awake from a planned show’s first time to its end, unless Keep awake is off. The phones’ camera app is not updated by itself from ${state.hold_hours} hours before.${state.updates_held ? ` Held now, for “${state.updates_held}”.` : ''}`));
    if (past.length) { const fold = document.createElement('details'); fold.className = 'page-fold'; fold.append(make('summary', `Past shows (${past.length})`), ...past.map(card)); fold.open = !!panel.querySelector('details')?.open; out.push(fold); }
    panel.replaceChildren(...out);
  }
  /** Today's show on the Live page: until it is over, and nothing while it is on air. */
  function paintToday() {
    const show = state?.shows.find(s => s.id === state.today), out = [];
    if (show && !state.live) {
      const p = make('p', ''); p.append(make('strong', `Today: ${show.name}`), ` · ${times(show)}${show.loaded ? show.changed ? ' · changed since it was loaded' : ' · loaded' : ''} `, ...loading(show), ' ', link('/shows', 'Shows')); out.push(p);
      if (show.refused) out.push(make('p', show.refused, 'recording-warning'));
      if (said) out.push(line(said));
    }
    today.replaceChildren(...out); today.classList.toggle('empty', !out.length);
  }
  function repaint() { if (part === '/shows') { paint(); drawn = JSON.stringify(state); } else if (part === '/') { paintToday(); drawnToday = JSON.stringify(state); } }

  async function refresh(now) {
    if (!['/shows', '/'].includes(part) || document.hidden || !csrf || busy || role === 'tech') return;
    if (!now && Date.now() - asked < (part === '/' ? 15000 : 5000)) return;
    asked = Date.now();
    let got; try { got = await api('/api/shows'); } catch (error) { if (!state && part === '/shows') panel.replaceChildren(line(sorry(error))); return; }
    if (busy) return;                       // an answer from before a press
    state = got;
    const key = JSON.stringify(state);
    if (part === '/shows') { if (!draft && key !== drawn) repaint(); } else if (key !== drawnToday) repaint();
  }
  document.addEventListener('shows-shown', () => { said = null; drawn = ''; if (state) repaint(); refresh(true); });
  document.addEventListener('concert-part', () => { if (part === '/') { said = null; drawnToday = ''; refresh(true); } });
  window.addEventListener('beforeunload', event => { if (changed()) event.preventDefault(); });
  setInterval(() => refresh(false), 1000);
})();
