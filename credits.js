'use strict';
// Credits (credits.py), a page of the Library: who performed in a show and who helped make it, filled in for the next
// show or a finished one, what they look like in each style, and putting them on what is released. And the reminder on
// the Live page (#credits-reminder) while they are missing. Uses app.js's api(), node(), part and csrf.
(() => {
  const panel = document.querySelector('#credits'), reminder = document.querySelector('#credits-reminder');
  if (!panel || !reminder) return;
  const HINTS = { performers: ['Role or instrument', 'Everyone who was on stage or on camera.'], music: ['Song', 'Each song, and who wrote it. A cover names its own writers.'],
    production: ['Job', 'Producer, director, cameras, live sound, lights, stage, the venue’s staff: everyone who worked on it.'], thanks: ['For what (optional)', 'The venue, sponsors, and anyone else you owe one.'] };
  const JOBS = ['Producer', 'Director', 'Camera', 'Live Sound Engineer', 'Broadcast Audio', 'Monitor Engineer', 'Lighting', 'Stage Manager', 'Stage Crew', 'Venue Manager'];
  // A job in sound that does not say which: the room's, which a person at the desk mixes, or this video's, which the automixer often does.
  // Nobody should have its work put to their name (the owner, 2026-12-27).
  const unclearSound = role => /^((the |all )?(sound|audio)( ?(mix|mixer|mixing|mixed by|engineer|engineering|tech|technician|person|man|guy|operator|op|desk|by))?|mix|mixer|mixing|mixed by|mix engineer)$/i.test((role || '').trim().replace(/[-\s]+/g, ' ').replace(/[:.]$/, ''));
  const AUTOMIX = { role: 'Broadcast Audio', name: 'MCVSAID automixer' };
  const TITLES = { performers: 'Performers', music: 'Music', production: 'Production', thanks: 'Special thanks' };
  const HANDLES = { instagram: '@name', tiktok: '@name', youtube: '@name', facebook: 'page name', x: '@name', threads: '@name', bluesky: 'name.bsky.social', web: 'example.com' };
  let state = null, chosen = null, draft = null, kept = '', busy = false, said = null, shape = 'wide', looks = null, strip = null, timer = null, asking = 0, drawnJob = '', textFor = '';
  let wanted = decodeURIComponent(location.hash.slice(1)) || null;
  const make = (tag, text, className) => { const e = node(tag, text ?? ''); if (className) e.className = className; return e; };
  const button = (text, act, className) => { const b = make('button', text, className); b.type = 'button'; b.onclick = act; return b; };
  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const seconds = text => { const p = String(text).trim(); return /^\d+(:\d{1,2}){0,2}$/.test(p) ? p.split(':').reduce((sum, x) => sum * 60 + Number(x), 0) : null; };
  const show = () => chosen === null ? state.next : state.recordings.find(r => r.recording === chosen);
  const nameOf = r => r.imported ? `Imported · ${r.title}` : `${r.title ? `${r.title} · ` : ''}${new Date(r.modified * 1000).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
  const changed = () => draft !== null && JSON.stringify(draft) !== kept;
  // The brand kit these are drawn in (brand.py): the one said, or the usual one; null for none.
  const kit = () => state.brands.kits.find(k => k.id === (draft.brand || state.brands.usual)) || null;
  // Those made for this kind of event first.
  const allowed = () => { const only = kit()?.styles.allowed, may = only?.length ? state.styles.filter(s => only.includes(s.key)) : state.styles, first = state.suggested.map(key => may.find(s => s.key === key)).filter(Boolean); return [...first, ...may.filter(s => !first.includes(s))]; };
  const styled = () => state.styles.find(s => s.key === style());
  const style = () => { const may = key => key && allowed().some(s => s.key === key); return [draft.style, kit()?.styles.usual, ...(draft.place === 'over' ? ['video'] : []), ...state.suggested].find(may) || allowed()[0].key; };
  const PLACES = [['over', 'Over the opening, the sound carrying on (usual)'], ['start', 'At the start, before the show'], ['show-start', 'At the start of the whole show, at the end of its social cuts'], ['end', 'At the end']];
  // Where they go on 'programme' or 'cuts', in words.
  const first = what => draft.place === 'start' || (draft.place === 'over' && what === 'cuts') || (draft.place === 'show-start' && what === 'programme');
  const people = () => state.sections.reduce((n, s) => n + draft[s.key].length, 0);
  const sent = () => ({ ...draft, style: style() });

  function open(recording) {
    chosen = recording; const { carried, ...mine } = show().credits;
    draft = JSON.parse(JSON.stringify(mine)); kept = JSON.stringify(draft); looks = strip = null; said = null;
    paint(); lookSoon(0);
  }
  async function choose(recording) {
    if (changed() && !await concert.sure('Leave these credits without saving your changes?', { ok: 'Leave them' })) { paint(); return; }
    open(recording);
  }
  function touched() { sayState(); lookSoon(); }

  // -- what they look like
  function lookSoon(wait = 700) { clearTimeout(timer); timer = setTimeout(look, wait); }
  async function look() {
    if (!draft || part !== '/credits') return;
    const mine = ++asking, body = { recording: chosen, credits: sent(), shape };
    const ask = more => api('/api/credits/preview', { method: 'POST', body: JSON.stringify({ ...body, ...more }) });
    try {
      const along = await ask({ style: style() }); if (mine !== asking) return;
      strip = along; paintLooks();
      const each = await ask({}); if (mine !== asking) return;
      looks = each; paintLooks();
    } catch (error) { if (mine === asking) { strip = { problem: error.message }; paintLooks(); } }
  }
  // The pictures come as data: addresses, which the dashboard's security policy keeps off the page; a blob: made here is allowed.
  function picture(src, alt) {
    const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), c => c.charCodeAt(0)), url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    const img = document.createElement('img'); img.onload = img.onerror = () => URL.revokeObjectURL(url); img.src = url; img.alt = alt; return img;
  }
  function paintLooks() {
    const box = panel.querySelector('#credits-looks'); if (!box) return;
    const held = document.activeElement?.closest?.('[data-style]')?.dataset.style;
    const list = make('div', '', 'credit-styles'), others = make('div', '', 'credit-styles'); let rest = 0; others.setAttribute('role', 'group'); others.setAttribute('aria-label', 'Other styles'); list.setAttribute('role', 'group'); list.setAttribute('aria-label', 'Style');
    for (const s of allowed()) {
      const here = s.key === style(), b = button('', () => { const moments = styled().moments, times = styled().footage, laid = styled().laid; draft.style = s.key; draft.colour = null; strip = null; if (moments !== styled().moments) rows(); if (times !== styled().footage) footage(); if (laid !== styled().laid) opening(); paintLooks(); touched(); lookSoon(0); }, 'credit-style');
      b.dataset.style = s.key; b.setAttribute('aria-pressed', String(here));
      const drawn = looks?.styles?.[s.key]; b.append(drawn?.pictures[0] ? picture(drawn.pictures[0], '') : make('span', '', 'credit-blank'));
      b.append(make('strong', `${s.name}`), make('small', `${s.about}${drawn ? ` ${clock(drawn.seconds)} long.` : ''}`), make('small', `Like ${s.like}.`));
      if (state.suggested.includes(s.key)) list.append(b); else { others.append(b); rest++; }
    }
    const along = make('div', '', `credit-strip ${shape}`);
    if (strip?.problem) along.append(make('p', strip.problem, 'recording-warning'));
    for (const [n, src] of (strip?.pictures || []).entries()) along.append(picture(src, `The credits, picture ${n + 1} of ${strip.pictures.length}`));
    const missing = strip?.cannot_draw || [], out = [...(list.childElementCount ? [make('h4', `For ${state.event}`), list] : []), ...(rest ? [...(list.childElementCount ? [make('h4', 'Other styles')] : []), others] : []), make('p', strip?.seconds ? `${state.styles.find(s => s.key === style()).name}, ${clock(strip.seconds)} long, from start to end:` : 'Drawing the credits…'), along];
    if (strip?.over && chosen !== null) {
      const o = strip.over;
      if (o.long_by) out.push(make('p', `These credits run ${clock(Math.ceil(o.long_by))} past the end of ${draft.over_until !== null ? 'the introduction' : 'the recording'}. Choose a shorter style, a later end or an earlier start.`, 'recording-warning'));
      else out.push(make('p', `Over the show from ${clock(o.from)} to ${clock(o.from + strip.seconds)}${styled().laid ? '.' : `, cutting to the credits at ${o.at.map(clock).join(', ')}.`}`));
    }
    if (strip?.shots?.length && !draft.shots.length) out.push(make('p', `Footage chosen for you: from ${strip.shots.map(clock).join(', ')}.`));
    if (missing.length) out.push(make('p', `This computer has no lettering for ${missing.map(w => `“${w}”`).join(', ')}: ask how else they would like to be written.`, 'recording-warning'));
    if (strip?.stood_in?.length) out.push(make('p', `The brand’s font has no letters for ${strip.stood_in.map(w => `“${w}”`).join(', ')}: set in another font, at the same size.`));
    box.replaceChildren(...out);
    if (held) box.querySelector(`[data-style="${held}"]`)?.focus();
  }

  // -- credits over the show's own opening: where its introduction is
  function opening() {
    const box = panel.querySelector('#credits-over'); if (!box) return;
    if (draft.place !== 'over') { box.replaceChildren(); return; }
    const laid = styled().laid, parts = make('p'), how = laid ? 'This style lays its names over the picture of the stage.' : 'This style cuts from the stage to the credits and back.';
    if (chosen === null) { box.replaceChildren(make('small', `Whoever introduces the show is heard throughout. ${how} Once the show is recorded, say here where its introduction is.`)); return; }
    const from = make('label', 'The introduction is from '), until = make('label', ' to ');
    from.append(time('The introduction begins', draft.over_from, v => { draft.over_from = v; }, '0:00')); until.append(time('The introduction ends', draft.over_until, v => { draft.over_until = v; }, 'any'));
    parts.append(from, until);
    if (!laid) {
      const at = make('label', ' cutting to the credits at ');
      at.append(field('The times to cut to the credits', draft.over_at.map(clock).join(', '), (text, input) => {
        const times = text.split(/[,;]/).map(t => t.trim()).filter(Boolean).map(seconds), wrong = times.includes(null) || times.length > 40;
        input.setAttribute('aria-invalid', String(wrong)); if (!wrong) draft.over_at = times;
      }, { placeholder: 'Chosen for you', most: 400, className: 'credit-shots' })); parts.append(at);
    }
    box.replaceChildren(parts, make('small', `Times in the recording, as minutes:seconds. Its sound is left as it is, and the show gets no longer. ${how}${laid ? '' : ' Give times where the picture matters least, and the credits are shared among them.'}`));
  }

  // -- the pieces of footage some styles cut between
  function footage() {
    const box = panel.querySelector('#credits-footage'); if (!box) return;
    if (!styled().footage) { box.replaceChildren(); return; }
    const from = document.createElement('select');
    for (const [value, text] of [['', chosen === null ? 'The show, once it is recorded' : 'This show'], ...[...new Set([...(draft.shots_from ? [draft.shots_from] : []), ...state.footage])].filter(name => name !== chosen).map(name => [name, name])]) { const o = make('option', text); o.value = value; from.append(o); }
    from.value = draft.shots_from || ''; from.onchange = () => { draft.shots_from = from.value || null; draft.shots = []; strip = null; footage(); touched(); lookSoon(0); };
    const fromLabel = make('label', 'Footage from '); fromLabel.append(from);
    const parts = make('p'); parts.append(fromLabel);
    if (chosen !== null || draft.shots_from) {
      const at = field('The times to cut to', draft.shots.map(clock).join(', '), (text, input) => {
        const times = text.split(/[,;]/).map(t => t.trim()).filter(Boolean).map(seconds), wrong = times.includes(null) || times.length > 40;
        input.setAttribute('aria-invalid', String(wrong)); if (!wrong) draft.shots = times;
      }, { placeholder: 'Chosen for you', most: 400, className: 'credit-shots' });
      const atLabel = make('label', ' cutting to '); atLabel.append(at); parts.append(atLabel);
    }
    box.replaceChildren(parts, make('small', `${chosen !== null || draft.shots_from ? 'Times as minutes:seconds with commas between, in the order they are shown: 0:42, 12:30, 31:05. ' : ''}Arrivals, backstage or the room filling, filmed beforehand, can come from a video of their own: put it in the recordings folder.`));
  }

  // -- the list
  function field(label, value, change, options = {}) {
    const input = document.createElement('input'); input.type = 'text'; input.value = value || ''; input.setAttribute('aria-label', label); input.placeholder = options.placeholder ?? label; input.maxLength = options.most || 80; input.autocomplete = 'off';
    if (options.list) input.setAttribute('list', options.list);
    if (options.className) input.className = options.className;
    input.oninput = () => { change(input.value, input); touched(); };
    return input;
  }
  function time(label, value, change, placeholder) {
    return field(label, value === null || value === undefined ? '' : clock(value), (text, input) => {
      const at = text.trim() ? seconds(text) : null, wrong = !!text.trim() && at === null;
      input.setAttribute('aria-invalid', String(wrong)); if (!wrong) change(at);
    }, { placeholder, most: 8, className: 'credit-moment' });
  }
  // Where someone is found online, folded away until wanted: their handle on each platform, or a website.
  function found(person, who) {
    const box = document.createElement('details'), top = document.createElement('summary'), grid = make('div', '', 'credit-links-grid');
    box.className = 'credit-links';
    const say = () => { const on = state.platforms.filter(p => person.links?.[p.key]?.trim()); top.textContent = on.length ? `Found on ${on.map(p => p.name).join(', ')}` : 'Add handles'; }; say();
    top.setAttribute('aria-label', `${who}: handles`);
    for (const p of state.platforms) {
      const l = make('label', `${p.name} `);
      l.append(field(`${who}: ${p.name}`, person.links?.[p.key], v => { const links = { ...person.links }; if (v.trim()) links[p.key] = v; else delete links[p.key]; if (Object.keys(links).length) person.links = links; else delete person.links; say(); }, { placeholder: HANDLES[p.key] || '', most: 200 }));
      grid.append(l);
    }
    box.append(top, grid); return box;
  }
  function section(key) {
    const box = make('fieldset', '', 'credit-section'), list = draft[key]; box.dataset.section = key;
    box.append(make('legend', TITLES[key]), make('small', HINTS[key][1]));
    list.forEach((person, n) => {
      const row = make('div', '', 'credit-row'), who = `${TITLES[key]} ${n + 1}`, sound = make('div', '', 'credit-which'); sound.setAttribute('role', 'status');
      const which = () => {
        const ask = key !== 'music' && unclearSound(person.role); if (ask === !!sound.childElementCount) return;
        const be = role => button(role, () => { person.role = role; row.firstChild.value = role; which(); touched(); row.firstChild.focus(); });
        sound.replaceChildren(...(ask ? [make('span', 'Which sound? This can read as the mix heard in the video, which the automixer may have made. '), be('Live Sound Engineer'), make('span', ' for the room, or '), be('Broadcast Audio'), make('span', ' if they mixed the video.')] : []));
      };
      row.append(field(`${who}: ${HINTS[key][0].toLowerCase()}`, person.role, v => { person.role = v; which(); }, { placeholder: HINTS[key][0], most: 60, ...(key === 'production' ? { list: 'credit-jobs' } : {}) }),
        field(`${who}: name`, person.name, v => {
          person.name = v;
          const before = state.known.find(k => k.name === v); if (before && !person.role && key !== 'music') { person.role = before.role; row.firstChild.value = before.role; which(); }
          if (before && !Object.keys(person.links || {}).length && Object.keys(before.links).length) { person.links = { ...before.links }; const now = found(person, who); row.querySelector('.credit-links').replaceWith(now); }
        }, { placeholder: key === 'music' ? 'Written by' : 'Name, as they want it written', list: 'credit-names' }));
      if (key === 'performers' && styled().moments && chosen !== null) row.append(time(`${who}: a moment of theirs in the recording`, person.moment, v => { if (v === null) delete person.moment; else person.moment = v; }, 'Seen at 12:30'));
      const up = button('↑', () => { [list[n - 1], list[n]] = [list[n], list[n - 1]]; rows(); touched(); }); up.disabled = n === 0; up.setAttribute('aria-label', `Move ${person.name || who} up`);
      const drop = button('Remove', () => { list.splice(n, 1); rows(); touched(); }); drop.setAttribute('aria-label', `Remove ${person.name || who}`);
      row.append(up, drop, found(person, who), sound); box.append(row); which();
    });
    if (key === 'production' && list.some(p => /sound|audio|mix/i.test(p.role || '')) && !list.some(p => p.name === AUTOMIX.name)) {
      const auto = button('Credit the automixer', () => { list.push({ ...AUTOMIX }); rows(); touched(); }), p = make('p'); p.append(auto, make('small', ' Adds “Broadcast Audio: MCVSAID automixer”, for a show whose sound it mixed.')); box.append(p);
    }
    box.append(button(key === 'music' ? 'Add a song' : key === 'thanks' ? 'Add a thank you' : 'Add a person', () => { list.push({ role: '', name: '' }); rows(); panel.querySelector(`[data-section="${key}"] .credit-row:last-of-type input`)?.focus(); }));
    return box;
  }
  function rows() { const box = panel.querySelector('#credits-rows'); if (box) box.replaceChildren(...state.sections.map(s => section(s.key))); }
  function sayState() {
    const line = panel.querySelector('#credits-state'); if (!line) return;
    const stands = show().state, count = people();
    const [text, kind] = said || (changed() ? ['Changes not saved yet.', 'recording-warning'] : draft.none ? ['Set as needing no credits: nobody is reminded of it.', 'activity']
      : stands === 'carried' ? [show().from_notes ? 'Begun from this show’s notes. Check every name and what they did, then save.' : 'Carried over from the last show. Check every name, then save.', 'recording-warning'] : count ? [`${count} credit${count === 1 ? '' : 's'}, saved.`, 'activity done'] : ['Nobody is in these credits yet.', 'recording-warning']);
    line.textContent = text; line.className = kind;
    const save = panel.querySelector('#credits-save'); if (save) save.disabled = busy || (!changed() && stands !== 'carried');
    releases();
  }
  async function save(more = {}) {
    Object.assign(draft, more);
    for (const s of state.sections) draft[s.key] = draft[s.key].filter(p => p.name.trim() || p.role.trim());
    busy = true; said = null; sayState();
    try {
      state = await api('/api/credits', { method: 'POST', body: JSON.stringify({ recording: chosen, credits: sent() }) });
      busy = false; open(chosen); remind(true); return true;
    } catch (error) { busy = false; said = [error.message, 'recording-warning']; rows(); sayState(); said = null; return false; }
  }

  // -- putting them on what is released
  async function put(what) {
    if ((changed() || show().state === 'carried') && !await save()) return;
    if (what === 'programme' && !await concert.sure(`Make a copy of ${show().made_from} with the credits at its ${first('programme') ? 'start' : 'end'}? The recording itself is not changed. For a long show it can take as long as the show, at low priority, and stops if a show starts.`, { ok: 'Make the copy' })) return;
    try { state.job = await api('/api/credits/make', { method: 'POST', body: JSON.stringify({ recording: chosen, what: [what] }) }); } catch (error) { concert.fail(error); }
    await refresh();
  }
  const watch = what => { const a = document.createElement('a'); a.href = `/api/credits/video?recording=${encodeURIComponent(chosen)}&what=${what}`; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Watch'; return a; };
  function releases() {
    const box = panel.querySelector('#credits-release'); if (!box) return;
    const j = state.job, making = j?.state === 'making', recording = chosen === null ? null : show();
    const key = JSON.stringify([j, state.live, show().text, show().texts, recording?.made, chosen, people() > 0, draft.none, draft.place]); if (key === drawnJob && box.childElementCount) return; drawnJob = key;
    const out = [make('h3', 'On what is released')];
    if (!recording) out.push(make('p', 'When the next recording stops, these become its credits. Its social cuts are then given them by themselves; a release copy of the whole show is made here.'));
    if (j) {
      if (making) {
        const bar = document.createElement('progress'); bar.max = 1; bar.value = j.share || 0; bar.setAttribute('aria-label', 'Progress');
        const line = make('p', `${j.name || j.recording}: ${j.stage} · ${Math.round((j.share || 0) * 100)}%`, 'activity running'); line.prepend(bar);
        out.push(line, button('Stop', async () => { try { await api('/api/credits/stop', { method: 'POST', body: '{}' }); } catch (error) { concert.fail(error); } refresh(); }));
      } else if (recording?.recording === j.recording) out.push(j.state === 'made' ? make('p', 'Done: the credits are on.', 'activity done') : make('p', `The credits ${j.state === 'stopped' ? 'were stopped' : 'could not be put on'}: ${j.problem}`, 'recording-warning'));
    }
    if (recording) {
      const made = recording.made, able = people() > 0 && !draft.none && !making && !state.live;
      if (state.live) out.push(make('p', 'A show is on: the credits are put on once it is over.', 'recording-warning'));
      if (recording.burnt) out.push(make('p', 'This video already ends with a card of credits, from the lines after “credits” in its notes. Take those lines out and make the video again first, or everybody is named twice.', 'recording-warning'));
      const line = (about, what, entry, first, again) => {
        const p = make('p', `${about} `), b = button(entry ? again : first, () => put(what)); b.disabled = !able;
        if (entry) { p.append(make('span', entry.credits === 'on' ? 'Made, with these credits. ' : 'Made with older credits. ', entry.credits === 'on' ? '' : 'recording-warning')); if (!window.concertDemo) p.append(watch(what), make('span', ' ')); }
        p.append(b); return p;
      };
      out.push(line(draft.place === 'over' ? 'The whole show, as a copy with the credits over its opening.' : `The whole show, as a copy with the credits at its ${first('programme') ? 'start' : 'end'}.`, 'programme', made.programme, 'Make the release copy', 'Make it again'));
      const cuts = made.cuts, behind = cuts.filter(c => c.credits !== 'on').length, p = make('p', cuts.length ? `Social cuts: ${cuts.length - behind} of ${cuts.length} ${first('cuts') ? 'open' : 'end'} with these credits. ` : `No social cut has been made of it yet: one made from now on ${first('cuts') ? 'opens' : 'ends'} with these credits.`);
      if (behind) { const b = button('Put them on the social cuts', () => put('cuts')); b.disabled = !able; p.append(b); }
      out.push(...(recording.imported ? [] : [p]), line('The credits alone, as a video to add in Final Cut, Premiere or Resolve.', 'clip', made.clip, 'Make the clip', 'Make it again'));
    }
    const texts = show().texts || {}, where = document.createElement('select'); for (const [value, text] of [['', 'names alone'], ...state.platforms.filter(p => texts[p.key]).map(p => [p.key, p.key === 'web' ? 'names and websites' : `for ${p.name}`])]) { const o = make('option', text); o.value = value; where.append(o); }
    where.setAttribute('aria-label', 'The text is for'); where.value = texts[textFor] ? textFor : ''; where.onchange = () => { textFor = where.value; shownText(); };
    const text = () => texts[where.value] || show().text;
    const copy = button('Copy as text', async () => { try { await navigator.clipboard.writeText(text()); copy.textContent = 'Copied'; } catch (error) { concert.tell(text()); } setTimeout(() => { copy.textContent = 'Copy as text'; }, 2000); });
    copy.disabled = !show().text || people() === 0;
    const words = make('p', 'For the post or description, as saved: '); words.append(...(Object.keys(texts).length ? [where, ' '] : []), copy); out.push(words);
    const read = make('pre', '', 'credit-text'), note = make('small'), shownText = () => { read.textContent = text(); note.textContent = where.value ? `${text().length.toLocaleString()} characters. Each platform decides whether an @name becomes a mention: check them after pasting.` : ''; };
    if (!copy.disabled) { shownText(); out.push(read, note); }
    box.replaceChildren(...out);
  }

  // -- the page
  function paint() {
    if (!state || !draft) return;
    drawnJob = '';
    const pick = document.createElement('select'); pick.setAttribute('aria-label', 'Show');
    const stands = { empty: 'no credits yet', carried: 'to check', ready: 'credited', none: 'none needed' };
    for (const [value, text] of [['', `The next show (${stands[state.next.state]})`], ...state.recordings.map(r => [r.recording, `${nameOf(r)} (${stands[r.state]})`])]) { const o = make('option', text); o.value = value; pick.append(o); }
    pick.value = chosen ?? ''; pick.onchange = () => choose(pick.value || null);
    const label = make('label', 'Show '); label.append(pick);
    const names = document.createElement('datalist'); names.id = 'credit-names'; for (const k of state.known) { const o = document.createElement('option'); o.value = k.name; names.append(o); }
    const jobs = document.createElement('datalist'); jobs.id = 'credit-jobs'; for (const job of JOBS) { const o = document.createElement('option'); o.value = job; jobs.append(o); }
    const title = make('label', 'Title '); title.append(field('Title', draft.title, v => { draft.title = v; }, { most: 100, placeholder: 'The show’s name' }));
    const closing = make('label', 'Last line '); closing.append(field('Last line', draft.closing, v => { draft.closing = v; }, { most: 200, placeholder: 'Recorded live at…' }));
    const list = make('div'); list.id = 'credits-rows';
    const line = make('p'); line.id = 'credits-state'; line.setAttribute('role', 'status');
    const keep = button('Save the credits', () => save({ none: false }), 'primary'); keep.id = 'credits-save';
    const actions = make('p'); actions.append(keep, ' ');
    if (!draft.none) actions.append(button('This show needs none', async () => { if (await concert.sure('No credits for this show? Nobody is reminded of it, and nothing released from it names anyone.', { ok: 'No credits' })) save({ none: true }); }));
    else actions.append(button('It does need credits', () => save({ none: false })));
    if (chosen !== null && !people() && state.next.state !== 'empty') actions.append(' ', button('Start from the next show’s', () => { const { carried, none, sound_from, shots, over_from, over_until, over_at, ...from } = JSON.parse(JSON.stringify(state.next.credits)); Object.assign(draft, from); paint(); touched(); }));
    const shapes = make('p', '', 'credit-shapes'); for (const [key, text] of [['wide', 'Wide 16:9'], ['tall', 'Tall 9:16']]) { const b = button(text, () => { shape = key; strip = looks = null; for (const each of shapes.children) each.setAttribute('aria-pressed', String(each === b)); paintLooks(); lookSoon(0); }); b.setAttribute('aria-pressed', String(shape === key)); shapes.append(b); }
    const looksBox = make('div'); looksBox.id = 'credits-looks';
    const tune = make('p'), shots = make('div'); let brand = ''; shots.id = 'credits-footage';
    const colour = document.createElement('input'); colour.type = 'color'; colour.value = draft.colour || state.styles.find(s => s.key === style()).colour; colour.oninput = () => { draft.colour = colour.value; touched(); };
    if (state.brands.kits.length) {
      const wear = document.createElement('select'), usual = state.brands.kits.find(k => k.id === state.brands.usual);
      for (const [value, text] of [...(chosen === null ? [['', `The usual (${usual ? usual.name : 'no brand'})`]] : []), ...state.brands.kits.map(k => [k.id, k.name]), ['plain', 'No brand']]) { const o = make('option', text); o.value = value; wear.append(o); }
      wear.value = draft.brand && (draft.brand === 'plain' || state.brands.kits.some(k => k.id === draft.brand)) ? draft.brand : chosen === null ? '' : state.brands.usual || 'plain';
      wear.onchange = () => { draft.brand = wear.value || null; draft.style = null; looks = strip = null; paint(); touched(); lookSoon(0); };
      const brandLabel = make('label', 'Brand '); brandLabel.append(wear); brand = make('p'); brand.append(brandLabel);
    }
    const where = document.createElement('select'); for (const [value, text] of PLACES) { const o = make('option', text); o.value = value; where.append(o); }
    const about = make('small'), tell = () => { about.textContent = ['end', 'over'].includes(draft.place) ? '' : ' The show, and its subtitles, begin that much later. A short style, such as Title cards, keeps people watching.'; }; tell();
    where.value = draft.place; where.onchange = () => { draft.place = where.value; tell(); opening(); strip = looks = null; touched(); lookSoon(0); };
    const placeLabel = make('label', 'Where they go '); placeLabel.append(where); const place = make('p'); place.append(placeLabel, about); const over = make('div'); over.id = 'credits-over';
    const handles = document.createElement('select'); for (const [value, text] of [['first', 'The first each person gives'], ...state.platforms.map(p => [p.key, `${p.name} only`]), ['none', 'None: names alone']]) { const o = make('option', text); o.value = value; handles.append(o); }
    handles.value = draft.handles || 'first'; handles.onchange = () => { draft.handles = handles.value; touched(); lookSoon(0); };
    const pace = document.createElement('select'); for (const [value, text] of [['', 'Chosen for you: quick up front, usual at the end or over the show'], ['quick', 'Quick'], ['full', 'Usual']]) { const o = make('option', text); o.value = value; pace.append(o); }
    pace.value = draft.pace || ''; pace.onchange = () => { draft.pace = pace.value || null; looks = strip = null; touched(); lookSoon(0); };
    const paceLabel = make('label', 'Length '); paceLabel.append(pace); const speed = make('p'); speed.append(paceLabel, make('small', ' Quick names everyone too, as large, but each for less time, and leaves out the last line and the words “Special thanks”.'));
    const handlesLabel = make('label', 'Handles on screen '); handlesLabel.append(handles); const reach = make('p'); reach.append(handlesLabel, make('small', ' Large, under each name. Ask first: a handle leads strangers to someone’s account.'));
    const colourLabel = make('label', 'Colour '); colourLabel.append(colour); if (kit()?.colours) tune.append(make('span', `Colours are ${kit().name}’s. `)); else tune.append(colourLabel, ' ');
    if (chosen !== null) { const from = make('label', 'Sound under them: the show’s own, from '); from.append(time('Sound from this time in the recording', draft.sound_from, v => { draft.sound_from = v; }, 'none: silent')); tune.append(from, make('small', ' A time in the recording, as minutes:seconds. Styles with the show playing behind the names play it from there too, or, when empty, from its end (from a third of the way in, when they go first).')); }
    const release = make('div'); release.id = 'credits-release';
    panel.replaceChildren(names, jobs, make('p', 'Everyone who performed and everyone who helped, named on what you release from a show. Ask each person how they want to be written, and leave out anyone who would rather not be named.'), label,
      line, title, closing, list, actions, make('h3', 'How they look'), ...(brand ? [brand] : []), place, over, speed, reach, shapes, looksBox, shots, tune, release);
    opening(); footage(); rows(); paintLooks(); sayState();
  }
  async function refresh(first) {
    if (part !== '/credits' || panel.hidden || document.hidden || !csrf || busy) return;
    let got; try { got = await api('/api/credits'); } catch (error) { if (!state) panel.replaceChildren(make('p', error.message, 'recording-warning')); return; }
    const before = state && show(); state = got;
    if (wanted || !draft || (chosen !== null && !show())) {
      const named = wanted; wanted = null;
      if (named && changed() && !await concert.sure('Leave these credits without saving your changes?', { ok: 'Leave them' })) return;
      open(state.recordings.some(r => r.recording === named) ? named : null);
    } else if (!changed() && before && JSON.stringify(before.credits) !== JSON.stringify(show().credits) && !editing(panel)) open(chosen);       // saved somewhere else
    else sayState();
  }
  document.addEventListener('credits-shown', () => { wanted = decodeURIComponent(location.hash.slice(1)) || null; refresh(true); });
  window.addEventListener('beforeunload', event => { if (changed()) event.preventDefault(); });
  setInterval(refresh, 3000);

  // -- the reminder, on the Live page: before a show and after it, never while one is on
  let reminded = 0, drawn = '';
  async function remind(now) {
    if ((part !== '/' && !now) || document.hidden || !csrf || window.concert.session?.role === 'tech') return;
    if (!now && Date.now() - reminded < 15000) return;
    reminded = Date.now();
    let r; try { r = await api('/api/credits/reminder'); } catch (error) { return; }
    const lines = [];
    const link = (hash, text) => { const a = document.createElement('a'); a.href = window.concert.at(`/credits${hash}`); a.className = 'button'; a.textContent = text; return a; };
    if (!r.on_air) {
      if (r.next === 'empty') { const p = make('p', 'Credits: who is performing tonight, and who is helping? Nobody is named yet. '); p.append(link('', 'Fill in the credits')); lines.push(p); }
      if (r.next === 'carried') { const p = make('p', 'Credits: the next show still has the last one’s names. '); p.append(link('', 'Check the credits')); lines.push(p); }
      if (r.shows.length) {
        const s = r.shows[0], p = make('p', `${s.state === 'carried' ? 'Credits to check' : 'No credits yet'} for ${nameOf(s)}${r.shows.length > 1 ? `, and ${r.shows.length - 1} more` : ''}: ${s.state === 'carried' ? 'they came from the show before it.' : 'nothing released from it names anyone.'} `);
        p.append(link(`#${encodeURIComponent(s.recording)}`, s.state === 'carried' ? 'Check them' : 'Fill them in')); lines.push(p);
      }
    }
    const key = lines.map(p => p.textContent + p.lastChild.href).join('|'); if (key === drawn) return; drawn = key;
    reminder.replaceChildren(...lines); reminder.dataset.any = lines.length ? 'yes' : ''; reminder.classList.toggle('empty', !lines.length);
  }
  document.addEventListener('concert-part', () => remind(false));
  setInterval(() => remind(false), 2000);
})();
