'use strict';
// The review of an imported show's cut (showimport/review.py): what it is unsure of, asked one after another (reviewask.js), and
// a timeline where any shot can be given another camera and any cut moved. What is changed is a draft here until it is put into
// the cut; only those stretches change, and the notes say it for every later cut. Uses app.js's api(), node(); nav.js's
// concert.sure(); timeline.js.
(() => {
  const COLOURS = ['#5fb4ee', '#f2a65a', '#7bc67e', '#c792ea', '#f07178', '#ffd866', '#80cbc4', '#b0bec5'];
  const PLAYS = ['vocals', 'electric guitar', 'bass guitar', 'drums', 'hand percussion', 'keyboard', 'harmonica', 'saxophone', 'trumpet'];
  const HEARD = { voice: 'a voice', guitar: 'a guitar', wind: 'a harmonica or a horn', keys: 'keys' };
  const SNAP = 1.5;
  let on = null;                            // the review open
  const which = (given = {}) => new URLSearchParams({ show: on.show, name: on.name, ...given });       // the cut, for an address
  const button = (text, act, name) => { const b = node('button', text); b.type = 'button'; b.onclick = act; if (name) b.className = name; return b; };
  const small = text => node('small', text);
  const clock = s => on.line.clock(s);
  const near = (list, t) => list.reduce((best, x) => Math.abs(x - t) < Math.abs(best - t) ? x : best, list[0]);
  const cameraOf = name => on.data.cameras.includes(name);
  // The camera in "Ann on Side Camera", or null.
  const seenOn = name => cameraOf(name) ? null : on.data.cameras.find(c => name.endsWith(` on ${c}`)) || null;
  const colour = name => COLOURS[Math.max(0, on.data.cameras.indexOf(name)) % COLOURS.length];

  // -- the draft: groups of edits, each undone as one --------------------------------------------------------------------
  const kept = () => `review:${on.show}:${on.name}`;
  function remember() { try { on.draft.length ? localStorage.setItem(kept(), JSON.stringify({ of: on.sign, draft: on.draft })) : localStorage.removeItem(kept()); } catch (error) { /* no room, or not allowed: the draft is only here */ } }
  function change(label, edits, question, choice) { on.draft.push({ label, edits, question, choice }); on.undone = []; changed(); }
  // An answer takes the place of the one there was.
  function answer(q, label, edits, choice) { on.draft = on.draft.filter(g => g.question !== q.id); change(label, edits, q.id, choice); }
  function undo() { if (on.draft.length) { on.undone.push(on.draft.pop()); changed(); } }
  function redo() { if (on.undone.length) { on.draft.push(on.undone.pop()); changed(); } }
  function changed() { on.shots = drafted(); remember(); draw(); }
  // The shots as they will be. A stretch given to somebody is one block here: where it is cut within is decided as it is put in.
  function drafted() {
    let shots = on.data.shots.map(s => ({ ...s }));
    for (const { edits } of on.draft) for (const e of edits) {
      if (e.do === 'show') {
        const mine = { from: e.from, to: e.to, cameras: e.show.map(n => cameraOf(n) ? n : seenOn(n)).filter(Boolean), who: e.show.filter(n => !cameraOf(n) && n !== 'whole').join(', ') || null, why: e.show[0] === 'whole' ? 'the whole stage' : e.show.join(', '), draft: true, inner: e.leads };
        if (e.show[0] === 'whole') mine.cameras = [on.data.asked.home];
        shots = [...shots.filter(s => s.from < e.from - 0.001).map(s => ({ ...s, to: Math.min(s.to, e.from) })), mine, ...shots.filter(s => s.to > e.to + 0.001).map(s => ({ ...s, from: Math.max(s.from, e.to) }))];
        // A shot that went on after it, when it lay within one.
        shots.sort((a, b) => a.from - b.from);
      } else if (e.do === 'cut') { const n = shots.findIndex(s => Math.abs(s.to - e.at) < 0.05); if (n >= 0 && shots[n + 1]) { shots[n].to = e.to; shots[n + 1].from = e.to; shots[n].moved = shots[n + 1].moved = true; } }
    }
    return shots;
  }
  // An end near a cut is that cut's, as it is when it is put in (review.py, snapped).
  function snapped(a, b) {
    const cuts = [0, ...on.shots.map(s => s.to)], [x, y] = [a, b].map(t => { const c = near(cuts, t); return Math.abs(c - t) < SNAP ? c : Math.round(t * 30) / 30; });
    return y - x >= 1 ? [x, y] : [a, b];
  }
  const people = () => { const known = new Map((on.data.asked.people || []).map(p => [p.name, p])); for (const g of on.draft) for (const e of g.edits) if (e.do === 'person') known.set(e.name, { name: e.name, across: e.across, plays: e.plays }); return [...known.values()]; };
  // Whether split screens slide and quiet moments dissolve: as the cut has it, or as it is asked for here.
  const ways = () => on.draft.flatMap(g => g.edits).findLast(e => e.do === 'transitions')?.ways ?? on.data.transitions ?? [];
  const shotAt = t => on.shots.find(s => s.from <= t && t < s.to) || on.shots.at(-1);
  function give(show, label) {
    const shot = shotAt(on.at); if (shot.to - shot.from < 1) return;
    change(`${clock(shot.from)}: ${label}`, [{ do: 'show', from: shot.from, to: shot.to, show, leads: false }]);
  }

  // -- opening it --------------------------------------------------------------------------------------------------------
  async function open(show, name) {
    if (on) return;
    const root = node('div', ''); root.className = 'nle review'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', `Reviewing ${name}`); root.tabIndex = -1;
    on = { show, name, root, draft: [], undone: [], shots: [], at: 0, said: '', several: null, job: null, from: document.activeElement };
    on.line = concert.timeline({ seek: t => seek(t), pick: (row, item) => { if (row.key === 'ask') questions(item.key); }, move: (row, at, to) => change(`cut at ${clock(at)} moved to ${clock(to)}`, [{ do: 'cut', at, to }]) });
    on.keys = keys; document.addEventListener('keydown', keys); document.body.append(root); document.body.classList.add('nle-open');
    root.append(node('p', 'Opening…')); root.focus();
    await load();
    if (on?.data && open_().length) questions();
  }
  // The questions one after another, over the whole window; id: beginning with that one.
  function questions(id) {
    if (on.working || on.asking) return;
    on.video?.pause(); const mine = on;
    on.asking = concert.askReview({
      data: on.data, clock, people, plays: PLAYS, answer, fitted: snapped, groups: () => on.draft, naming, close,
      media: (kind, more) => kind === 'clip' ? `/api/imported-shows/clip?${which(more)}` : `/api/imported-shows/still?${which(more)}`,
      take: ids => { if (ids.length) { on.draft = on.draft.filter(g => !ids.includes(g.question)); changed(); } },
      learnt: examples => api('/api/imported-shows/learnt', { method: 'POST', body: JSON.stringify({ show: mine.show, name: mine.name, examples }) }),
      who: (answers, asked) => api('/api/imported-shows/who', { method: 'POST', body: JSON.stringify({ show: mine.show, name: mine.name, answers, asked }) }),
      seen: (a, b) => api(`/api/imported-shows/seen?${which({ start: a.toFixed(2), end: b.toFixed(2) })}`),
      enough: said => { const key = `review-who:${mine.show}:${mine.name}`; try { if (said) localStorage.setItem(key, '1'); return localStorage.getItem(key) === '1'; } catch (error) { return false; } },
      person: p => change(`${p.name}: ${p.plays}`, [{ do: 'person', ...p }]),
      leave: () => leave(), put: make => { leave(); put({ edits: on.draft.flatMap(g => g.edits), make }); },
    });
    on.root.classList.add('asking'); on.root.append(on.asking.root); on.asking.begin(id); on.root.focus();
  }
  function leave() { on.asking?.stop(); on.asking = null; on.root.classList.remove('asking'); draw(); }
  async function load() {
    const mine = on;
    try {
      let data = await api(`/api/imported-shows/review?${which()}`);
      if (on !== mine) return;
      if (!data.asked) { await api('/api/imported-shows', { method: 'POST', body: JSON.stringify({ do: 'review', show: on.show, name: on.name }) }); await worked(); if (on !== mine) return; data = await api(`/api/imported-shows/review?${which()}`); }
      if (on !== mine) return;
      if (!data.asked) throw new Error('What to ask could not be worked out: try again.');
      on.data = data; on.sign = JSON.stringify([data.shots.length, data.shots.map(s => s.to)]).slice(0, 4000);
      try { const was = JSON.parse(localStorage.getItem(kept()) || 'null'); if (was?.of === on.sign) on.draft = was.draft; } catch (error) { /* none kept */ }
      on.shots = drafted(); build(); draw();
    } catch (error) { if (on === mine) { const p = node('p', error.message); p.className = 'recording-warning'; on.root.replaceChildren(p, button('Close', close)); } }
  }
  // Until the work asked for is done; its progress is in the head line. What it came to, or an error.
  async function worked() {
    for (;;) {
      await new Promise(done => setTimeout(done, 700));
      if (!on) throw new Error('closed');
      let job; try { job = (await api('/api/imported-shows')).job; } catch (error) { continue; }
      if (job?.state === 'making') { on.job = job; tell(`${job.stage}${job.detail ? ` (${job.detail})` : ''} · ${Math.round((job.share || 0) * 100)}%`); continue; }
      on.job = null; tell('');
      if (job?.state !== 'made') throw new Error(job?.problem || 'It was not done.');
      return job.result;
    }
  }
  function tell(text) { on.said = text; if (on.saidLine) on.saidLine.textContent = text; else on.root.replaceChildren(node('p', text || 'Opening…'), button('Close', close)); }
  async function put(body) {
    on.working = true; on.video?.pause(); draw(); tell('Starting…');
    const mine = on;
    try {
      await api('/api/imported-shows', { method: 'POST', body: JSON.stringify({ do: 'revise', show: on.show, name: on.name, ...body }) });
      const done = await worked(), at = on.at;
      on.draft = []; on.undone = []; remember(); on.working = false; const named = body.edits?.every(e => e.do === 'person'); await load(); if (on !== mine) return;
      seek(at);
      tell(done.trouble?.length ? `Done, but: ${done.trouble.join('; ')}.` : body.make ? 'Done: the video is made again.' : 'Done. The video shows it once it is made again.');
      if (named && open_().length) questions();                  // with names there is more to ask
    } catch (error) { if (on === mine) { on.working = false; draw(); tell(error.message); } }
  }
  async function close() {
    if (!on) return;
    if (on.draft.length && !on.working && !await concert.sure('Close the review? What you changed was not put into the cut. It is kept in this browser.', { ok: 'Close' })) return;
    on.asking?.stop(); document.removeEventListener('keydown', on.keys); clearTimeout(on.stills);
    on.root.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); on.root.remove(); document.body.classList.remove('nle-open'); on.from?.focus?.(); on = null;
  }

  // -- the page ----------------------------------------------------------------------------------------------------------
  function build() {
    on.root.classList.remove('asking'); on.lookKey = null; on.tiles = null; on.several = null;
    const part = (tag, name) => { const e = node(tag, ''); e.className = name; return e; };
    const head = part('header', 'nle-head'); on.saidLine = part('span', 'nle-said'); on.saidLine.setAttribute('role', 'status');
    on.undoButton = button('Undo', undo); on.redoButton = button('Redo', redo); on.backButton = button('Back to the cut before', async () => { if (await concert.sure('Go back to the cut as it was before the last changes were put in? Press it again to have them back.', { ok: 'Go back' })) put({ back: true }); });
    on.waysButton = button('Transitions', () => { const off = ways().length > 0; change(off ? 'straight cuts only' : 'transitions: split screens slide, quiet moments dissolve', [{ do: 'transitions', ways: off ? [] : ['slide', 'dissolve'] }]); });
    on.waysButton.title = 'Split screens slide into place and out again, and one camera dissolves into another where the music rests. Off: straight cuts only.';
    on.putButton = button('Put into the cut', () => put({ edits: on.draft.flatMap(g => g.edits) })); on.makeButton = button('Put in and make the video', () => put({ edits: on.draft.flatMap(g => g.edits), make: true }), 'primary');
    on.askButton = button('Questions', () => questions(), 'primary');
    head.append(node('strong', `Reviewing ${on.name}`), on.saidLine, on.askButton, on.undoButton, on.redoButton, on.waysButton, on.backButton, on.putButton, on.makeButton, button('Close', close));
    const main = part('div', 'nle-main'); on.side = part('section', 'nle-side'); on.side.setAttribute('aria-label', 'Questions');
    const monitor = part('section', 'nle-monitor'), screen = part('div', 'nle-screen'); on.look = part('section', 'nle-monitor review-look');
    on.showing = part('span', 'nle-showing');
    if (on.data.video) {
      on.video = part('video', 'nle-video'); on.video.src = `/api/imported-shows/video?${which()}`; on.video.preload = 'metadata'; on.video.playsInline = true; screen.append(on.video);
      on.video.addEventListener('timeupdate', () => { if (!on.video.seeking && !on.video.paused) here(on.video.currentTime, true); });
      on.video.addEventListener('loadedmetadata', () => { on.video.currentTime = on.at; }); on.video.addEventListener('pause', () => { if (on) stills(); });
      on.video.addEventListener('error', () => { screen.dataset.empty = 'This browser cannot play the video'; });
    } else screen.dataset.empty = 'No video yet: put your changes in and make it';
    const buttons = part('div', 'nle-buttons');
    buttons.append(button('⏮ Cut', () => step(-1)), button('Play / pause', playPause), button('Cut ⏭', () => step(1)));
    monitor.append(node('h4', 'The programme'), screen, buttons, on.showing); main.append(on.side, monitor, on.look);
    const below = part('section', 'nle-timeline'); below.append(on.line.root);
    on.line.tools.append(small('Space plays · ↑↓ from cut to cut · , . a frame · 1–9 a camera for the shot · drag a cut to move it · ⌘Z undo'));
    on.root.replaceChildren(head, main, below);
  }
  function draw() {
    if (!on?.data || !on.side) return;
    const busy = !!on.working, d = on.data, left = open_().length;
    on.askButton.disabled = busy; on.askButton.hidden = !d.asked.questions.length; on.askButton.textContent = left ? `Answer ${left} question${left > 1 ? 's' : ''}` : 'Your answers';
    on.undoButton.disabled = busy || !on.draft.length; on.redoButton.disabled = busy || !on.undone.length; on.backButton.disabled = busy || !d.back || !!on.draft.length;
    on.waysButton.disabled = busy; on.waysButton.setAttribute('aria-pressed', String(ways().length > 0)); on.waysButton.textContent = `Transitions: ${ways().length ? 'on' : 'off'}`;
    on.putButton.disabled = busy || !on.draft.length; on.makeButton.disabled = busy || !on.draft.length && !d.changed.length && d.video;
    on.makeButton.textContent = on.draft.length ? 'Put in and make the video' : 'Make the video';
    on.makeButton.onclick = () => on.draft.length ? put({ edits: on.draft.flatMap(g => g.edits), make: true }) : remake();
    const block = s => ({ from: s.from, to: s.to, colours: s.cameras.map(colour), text: s.who || (s.cameras.length > 1 ? 'side by side' : s.cameras[0] || (s.draft ? '' : 'black')), state: `${s.draft ? 'draft' : s.moved ? 'moved' : ''}${s.comes && ways().includes(s.comes) ? ' comes' : ''}`, title: `${clock(s.from)}–${clock(s.to)}: ${s.cameras.join(' + ') || s.who || 'nothing'}${s.why ? ` (${s.why})` : ''}${s.comes && ways().includes(s.comes) ? s.comes === 'slide' ? '. Slides into place' : '. Dissolves in' : ''}` });
    const rows = [{ key: 'shots', label: 'Shots', tall: true, movable: !busy, items: on.shots.map(block) }];
    const asks = open_().filter(q => q.from !== undefined).flatMap(q => (q.stretches || [[q.from, q.to]]).map(([from, to]) => ({ from, to, key: q.id, colours: ['#f2c14e'], title: `${clock(from)}–${clock(to)}: ${q.say} Press to answer.` })));
    rows.push({ key: 'ask', label: 'Not sure', items: asks });
    if (d.changed.length) rows.push({ key: 'changed', label: 'Not made yet', items: d.changed.map(([from, to]) => ({ from, to, colours: ['#8a5fd0'], title: `${clock(from)}–${clock(to)}: changed since the video was made` })) });
    rows.push({ key: 'sound', label: 'Sound', wave: d.asked.wave, step: d.asked.wave_seconds });
    on.line.draw({ seconds: d.seconds, rows }); on.line.at(on.at);
    side(); look(); showing();
  }

  // -- the questions -----------------------------------------------------------------------------------------------------
  const open_ = () => { const answered = new Set(on.draft.map(g => g.question).filter(Boolean)); return on.data.asked.questions.filter(q => !answered.has(q.id)); };
  function side() {
    const asked = open_(), box = node('div', ''); box.className = 'nle-panel review-asks';
    const answered = on.data.asked.questions.length - asked.length;
    box.append(node('h4', asked.length ? `${asked.length} question${asked.length > 1 ? 's' : ''}, in the order of the show${answered ? `, ${answered} answered` : ''}` : answered ? 'All answered: put them in' : 'Nothing to ask'));
    if (!asked.length && !answered) box.append(node('p', 'I was sure of who leads everywhere, or your notes said it. I can still be wrong: press any shot in the timeline and give it another camera or person.'));
    for (const q of asked) {
      const row = button('', () => questions(q.id), 'nle-item'), text = node('span', q.say);
      text.append(small(q.from === undefined ? 'before anything else' : q.stretches?.length > 1 ? `${q.stretches.length} places, first at ${clock(q.from)}` : `${clock(q.from)}–${clock(q.to)}, ${HEARD[q.kind]}`)); row.append(text); box.append(row);
    }
    if (on.draft.length) {
      box.append(node('h4', 'Your changes'));
      const list = node('ol', ''); for (const g of on.draft) list.append(node('li', g.label)); box.append(list);
    }
    const was = on.side.querySelector('.nle-panel')?.scrollTop || 0; on.side.replaceChildren(box); box.scrollTop = was;
  }

  // -- at the right: the cameras at the playhead -------------------------------------------
  function look() {
    const key = 'cameras';
    const whom = people().map(p => p.name).join('|');
    if (on.lookKey !== key || on.lookFor !== whom) { on.lookKey = key; on.lookFor = whom; cameras(); }
    stills();
  }
  function cameras() {
    const grid = node('div', ''); grid.className = 'review-cameras'; on.tiles = {};
    const pick = (name, label) => {
      if (!on.several) { give([name], label); return; }
      const i = on.several.indexOf(name); if (i >= 0) on.several.splice(i, 1); else if (on.several.length < 4) on.several.push(name);
      on.lookKey = null; look();
    };
    for (const [n, name] of on.data.cameras.entries()) {
      const tile = button('', () => pick(name === on.data.asked.home && !on.several ? 'whole' : name, name), 'review-tile'), img = document.createElement('img'), label = node('span', `${n + 1} ${name}`); img.alt = '';
      tile.style.setProperty('--colour', colour(name)); if (on.several?.includes(name)) tile.classList.add('chosen'); tile.append(img, label); grid.append(tile); on.tiles[name] = { tile, img };
    }
    const who = node('div', ''); who.className = 'nle-buttons';
    for (const p of people()) { const b = button(p.name, () => pick(p.name, p.name)); if (on.several?.includes(p.name)) b.setAttribute('aria-pressed', 'true'); who.append(b); }
    who.append(on.several ? button('Put side by side', () => { const of = on.several; on.several = null; on.lookKey = null; if (of.length > 1) give(of, `${of.join(' + ')} side by side`); else look(); }, 'primary') : button('Side by side…', () => { on.several = []; on.lookKey = null; look(); }));
    on.tileLine = node('p', ''); on.tileLine.className = 'nle-showing';
    on.look.replaceChildren(node('h4', on.several ? 'Press two to four, then put them side by side' : 'Give this shot to'), grid, who, on.tileLine); on.shown = null;
  }
  // The cameras' pictures at the playhead, asked for once it stands still.
  function stills() {
    if (!on?.tiles || on.asking) return;
    const shot = shotAt(on.at); for (const [name, t] of Object.entries(on.tiles)) t.tile.setAttribute('aria-pressed', String(shot.cameras.includes(name)));
    on.tileLine.textContent = `The shot from ${clock(shot.from)} to ${clock(shot.to)}${shot.why ? `: ${shot.why}` : ''}`;
    clearTimeout(on.stills);
    if (on.video && !on.video.paused) return;
    on.stills = setTimeout(() => {
      if (!on?.tiles || on.shown === on.at) return; on.shown = on.at;
      for (const [name, t] of Object.entries(on.tiles)) { t.img.onload = () => t.tile.classList.remove('none'); t.img.onerror = () => t.tile.classList.add('none'); t.img.src = `/api/imported-shows/still?${which({ camera: name, at: on.at.toFixed(2) })}`; }
    }, 250);
  }
  // Who is on stage: names put to the places people were seen at, or to one pressed on the picture. done(): what follows.
  function naming(q, done) {
    const box = node('div', ''), screen = node('div', ''), img = document.createElement('img'), rows = node('div', ''), spots = [], said = small('The numbers are where I saw people. Leave a name empty for one that is nobody; press the picture to add one.');
    const at = on.data.asked.places[Math.floor(on.data.asked.places.length / 2)]?.moment ?? on.data.seconds / 2;
    box.className = 'review-naming'; screen.className = 'review-clip'; screen.style.aspectRatio = '16 / 9'; img.src = `/api/imported-shows/still?${which({ camera: on.data.asked.home, at: at.toFixed(2) })}`; img.alt = 'The whole stage'; screen.append(img); rows.className = 'review-names';
    const add = across => {
      const n = spots.length + 1, tag = node('span', String(n)), row = node('p', ''), name = document.createElement('input'), plays = document.createElement('select'); tag.className = 'review-tag'; tag.style.left = `${across * 100}%`;
      name.placeholder = 'Name'; name.maxLength = 60; name.setAttribute('aria-label', `Name of number ${n}`); plays.setAttribute('aria-label', `What number ${n} plays`);
      for (const p of PLAYS) { const o = node('option', p); o.value = p; plays.append(o); }
      row.append(node('strong', `${n} `), name, plays); rows.append(row); screen.append(tag); spots.push({ across, name, plays });
    };
    img.onclick = event => { const r = img.getBoundingClientRect(); add(Math.round((event.clientX - r.left) / r.width * 1000) / 1000); };
    for (const p of on.data.asked.places) add(p.at);
    const ready = button('These are they', () => {
      const named = spots.filter(s => s.name.value.trim());
      if (!named.length) { said.textContent = 'Give at least one of them a name.'; return; }
      if (named.some(s => /[=,&#+]/.test(s.name.value))) { said.textContent = 'A name has no = , & + or # in it.'; return; }
      answer(q, named.map(s => `${s.name.value.trim()}: ${s.plays.value}`).join(', '), named.map(s => ({ do: 'person', name: s.name.value.trim(), across: s.across, plays: s.plays.value })), {});
      // With names there is more to ask: they go in at once, unless there is something else to answer first.
      if (on.data.asked.questions.length === 1) { leave(); put({ edits: on.draft.flatMap(g => g.edits) }); } else done();
    }, 'primary');
    const aside = node('div', ''); aside.append(said, rows, ready); box.append(screen, aside); return box;
  }

  // -- playing -----------------------------------------------------------------------------------------------------------
  function showing() {
    const inside = ([a, b]) => a <= on.at && on.at < b, shot = shotAt(on.at), old = shot.draft || shot.moved || on.data.changed.some(inside);
    on.showing.textContent = on.data.video && old ? 'The video still shows the old cut here: it changes when it is made again.' : `${shot.cameras.join(' + ')}${shot.who ? ` · ${shot.who}` : ''}`;
    on.showing.classList.toggle('recording-warning', !!(on.data.video && old));
  }
  function here(t, follow) { on.at = Math.min(on.data.seconds - 0.03, Math.max(0, t)); on.line.at(on.at, follow); showing(); stills(); }
  function seek(t) { here(t); if (on.video) on.video.currentTime = on.at; }
  function step(way) { const cuts = [0, ...on.shots.slice(0, -1).map(s => s.to)], next = way > 0 ? cuts.find(c => c > on.at + 0.05) : cuts.findLast(c => c < on.at - 0.05); if (next !== undefined) { seek(next + 0.001); on.line.at(on.at, true); } }
  function playPause() { if (!on.video) return; if (on.video.paused) { on.look.querySelector('video')?.pause(); on.video.play().catch(error => tell(error.message)); } else on.video.pause(); }
  async function remake() {
    on.working = true; on.video?.pause(); draw(); tell('Starting…'); const mine = on;
    try { await api('/api/imported-shows', { method: 'POST', body: JSON.stringify({ do: 'revise', show: on.show, name: on.name, edits: [], make: true }) }); await worked(); on.working = false; await load(); if (on === mine) tell('Done: the video is made again.'); }
    catch (error) { if (on === mine) { on.working = false; draw(); tell(error.message); } }
  }
  function keys(event) {
    if (!on?.data || event.target.closest?.('input, select, textarea') || document.querySelector('dialog[open]')) return;
    if (on.asking) { on.asking.keys(event); return; }
    const k = event.key, quick = event.metaKey || event.ctrlKey, done = () => event.preventDefault();
    if (quick && k.toLowerCase() === 'z') { done(); if (!on.working) event.shiftKey ? redo() : undo(); return; }
    if (quick || event.altKey) return;
    if (k === ' ') { if (event.target.closest?.('button, video')) return; done(); playPause(); }
    else if (k === 'ArrowUp' || k === 'ArrowDown') { done(); step(k === 'ArrowUp' ? -1 : 1); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { done(); seek(on.at + (k === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 10 : 1)); }
    else if (k === ',' || k === '.') { done(); seek(on.at + (k === ',' ? -1 : 1) / 30); }
    else if (/^[1-9]$/.test(k) && !on.working) { const name = on.data.cameras[Number(k) - 1]; if (name) { done(); give([name === on.data.asked.home ? 'whole' : name], name); } }
  }
  window.concertReview = { open };
})();
