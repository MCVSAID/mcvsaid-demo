'use strict';
// The review of an imported show's cut (showimport/review.py): what it is unsure of, asked one after another (reviewask.js), and
// a timeline where any shot, or any stretch marked across it, can be given another camera, a person or a split screen, a shot
// cut in two and any cut moved. A stretch can be opened in the questions too, as one of one's own. What is changed is a draft here until it is put into
// the cut; only those stretches change, and the notes say it for every later cut. Uses app.js's api(), node(); nav.js's
// concert.sure(); timeline.js. A recording of the manager's own opens here too (edit(); showimport/recorded.py): there is nothing
// to ask, nobody is known by name, and the recording itself is played until a video of the changed cut is made.
(() => {
  const COLOURS = ['#5fb4ee', '#f2a65a', '#7bc67e', '#c792ea', '#f07178', '#ffd866', '#80cbc4', '#b0bec5'];
  const PLAYS = ['vocals', 'electric guitar', 'bass guitar', 'drums', 'hand percussion', 'keyboard', 'harmonica', 'saxophone', 'trumpet'];
  const HEARD = { voice: 'a voice', guitar: 'a guitar', wind: 'a harmonica or a horn', keys: 'keys' };
  const SNAP = 1.5, HAND = 0.5, LEAST = 1, FILL = 12;  // review.py's and direct.py's: an end this near a cut is that cut's; the same for a stretch marked by hand; no shot is shorter, and no fill longer
  let on = null;                            // the review open
  const which = (given = {}) => new URLSearchParams({ show: on.show, name: on.name, ...given });       // the cut, for an address
  const button = (text, act, name) => { const b = node('button', text); b.type = 'button'; b.onclick = act; if (name) b.className = name; return b; };
  const small = text => node('small', text);
  const clock = s => on.line.clock(s);
  // To the tenth, for what somebody marks: 1:05.4.
  const fine = s => { const t = Math.round(s * 10); return `${clock(Math.floor(t / 10))}.${t % 10}`; };
  const near = (list, t) => list.reduce((best, x) => Math.abs(x - t) < Math.abs(best - t) ? x : best, list[0]);
  const cameraOf = name => on.data.cameras.includes(name);
  // The camera in "Ann on Side Camera", or null.
  const seenOn = name => cameraOf(name) ? null : on.data.cameras.find(c => name.endsWith(` on ${c}`)) || null;
  // The home camera is the whole stage; in a recording it is a camera like the others.
  const whole = name => name === on.data.asked.home && !on.several && !on.data.recorded ? 'whole' : name;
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
    let shots = on.data.shots.map(s => ({ ...s })); const set = [...on.data.set || []];
    for (const { edits } of on.draft) for (const e of edits) {
      if (e.do === 'show') {
        const mine = { from: e.from, to: e.to, cameras: e.show.map(n => cameraOf(n) ? n : seenOn(n)).filter(Boolean), who: e.show.filter(n => !cameraOf(n) && n !== 'whole').join(', ') || null, why: e.show[0] === 'whole' ? 'the whole stage' : e.show.join(', '), draft: true, inner: e.leads };
        if (e.show[0] === 'whole') mine.cameras = [on.data.asked.home];
        // An answer goes round what was set by hand.
        const kept = e.hand ? [] : set.flatMap(([a, b]) => shots.filter(s => s.from < Math.min(b, e.to) - 0.001 && s.to > Math.max(a, e.from) + 0.001).map(s => ({ ...s, from: Math.max(s.from, a, e.from), to: Math.min(s.to, b, e.to) })));
        // A shot goes on after it, when it lay within one.
        for (const one of [mine, ...kept]) shots = [...shots.filter(s => s.from < one.from - 0.001).map(s => ({ ...s, to: Math.min(s.to, one.from) })), one, ...shots.filter(s => s.to > one.to + 0.001).map(s => ({ ...s, from: Math.max(s.from, one.to) }))].sort((a, b) => a.from - b.from);
        if (e.hand) set.push([e.from, e.to]);
      } else if (e.do === 'no fill') { const s = shots.find(s => s.fill && s.from - 0.01 <= e.at && e.at < s.to + 0.01); if (s) { s.fill = undefined; s.moved = true; } } else if (e.do === 'fill') { const s = shots.find(s => s.from <= e.from && e.from < s.to); if (s) { s.fill = { at: e.from, who: e.who }; s.moved = true; } } else if (e.do === 'part') { const n = shots.findIndex(s => s.from + 0.05 < e.at && e.at < s.to - 0.05); if (n >= 0) shots.splice(n, 1, { ...shots[n], to: e.at, moved: true }, { ...shots[n], from: e.at, moved: true, comes: undefined }); } else if (e.do === 'cut') { const n = shots.findIndex(s => Math.abs(s.to - e.at) < 0.05); if (n >= 0 && shots[n + 1]) { shots[n].to = e.to; shots[n + 1].from = e.to; shots[n].moved = shots[n + 1].moved = true; } }
    }
    const over = ending(); if (over < on.data.seconds) shots = shots.filter(s => s.from < over - 0.02).map(s => ({ ...s, to: Math.min(s.to, over) }));
    return shots;
  }
  const ending = () => on.draft.flatMap(g => g.edits).findLast(e => e.do === 'end')?.at ?? on.data.seconds;
  // The programme over sooner: the rest of the cut goes, and what was put into it.
  function endAt(t) {
    const at = Math.round(t * 30) / 30; if (on.working) return;
    if (at < 60) { tell('Too near the beginning: that would leave less than a minute.'); return; }
    if (at > ending() - 1) { tell('Put the playhead where the programme should end.'); return; }
    unmark(); change(`the programme ends at ${fine(at)}: ${clock(ending() - at)} left out`, [{ do: 'end', at }]);
  }
  // An end near a cut is that cut's, as it is when it is put in (review.py, snapped).
  function snapped(a, b, hand) {
    const cuts = [0, ...on.shots.map(s => s.to)], [x, y] = [a, b].map(t => { const c = near(cuts, t); return Math.abs(c - t) < (hand ? HAND : SNAP) ? c : Math.round(t * 30) / 30; });
    return y - x >= 1 ? [x, y] : [a, b];
  }
  const people = () => { const known = new Map((on.data.asked.people || []).map(p => [p.name, p])); for (const g of on.draft) for (const e of g.edits) if (e.do === 'person') known.set(e.name, { name: e.name, across: e.across, plays: e.plays }); return [...known.values()]; };
  // Whether split screens slide and quiet moments dissolve: as the cut has it, or as it is asked for here.
  const ways = () => on.draft.flatMap(g => g.edits).findLast(e => e.do === 'transitions')?.ways ?? on.data.transitions ?? [];
  const shotAt = t => on.shots.find(s => s.from <= t && t < s.to) || on.shots.at(-1);
  // To the stretch that is marked, else to the shot at the playhead.
  function give(show, label, split) {
    const marked = on.mark, { from, to } = marked || shotAt(on.at); if (to - from < LEAST) { tell('That shot is shorter than a second.'); return; }
    on.mark = null; on.several = null; on.lookKey = null;
    change(`${marked ? `${fine(from)}–${fine(to)}` : clock(from)}: ${label}`, [{ do: 'show', from, to, show, leads: false, hand: true, ...(split ? { split } : {}) }]);
  }
  // -- a stretch marked by hand, wherever its shots begin and end ---------------------------------------------------------
  function mark(from, to) {
    if (on.working) return;
    [from, to] = [Math.max(0, from), Math.min(on.data.seconds, to)]; if (to - from < LEAST - 0.001) { tell('A stretch is a second or longer: zoom in to mark a short one.'); return; }
    [from, to] = snapped(from, to, true); on.mark = { from, to }; tell(''); on.lookKey = null; draw();
  }
  function unmark() { if (!on.mark && !on.several) return; on.mark = null; on.several = null; on.lookKey = null; draw(); }
  // One end put at the playhead; the other stays, or is the shot's when there is none that fits.
  function markFrom() { const t = on.at, shot = shotAt(t), end = on.mark && on.mark.to - t >= LEAST ? on.mark.to : shot.to; mark(t, end - t >= LEAST ? end : t + 4); }
  function markTo() { const t = on.at, shot = shotAt(t), begin = on.mark && t - on.mark.from >= LEAST ? on.mark.from : shot.from; mark(t - begin >= LEAST ? begin : t - 4, t); }
  // The shot at the playhead in two: each can then be given to somebody, and the cut dragged.
  function cutHere() {
    if (on.working) return; const at = Math.round(on.at * 30) / 30, shot = shotAt(at);
    if (Math.min(at - shot.from, shot.to - at) < LEAST) { tell('Too near a cut: a shot is a second or longer.'); return; }
    change(`cut at ${fine(at)}`, [{ do: 'part', at }]);
  }
  // A fill at the playhead taken out; and what is marked shown as somebody's fill beside the picture, which goes on.
  function noFill() { if (on.working) return; const shot = shotAt(on.at); if (!shot.fill) { tell('There is no fill in this shot.'); return; } const at = shot.fill.at + 0.5; change(`no fill at ${clock(at)}`, [{ do: 'no fill', at }]); }
  function asFill(who) {
    const { from, to } = on.mark; if (to - from > FILL) { tell(`A fill is ${FILL} seconds at the most: give the stretch to them for a solo.`); return; }
    on.mark = null; on.lookKey = null; change(`${fine(from)}–${fine(to)}: a fill of ${who}`, [{ do: 'fill', from, to, who }]);
  }
  // Moments of one's own among the questions: those answered are kept with the draft.
  function moments() { for (const g of on.draft) if (g.choice?.mine && !on.moments.some(m => m.id === g.question)) on.moments.push({ ...g.choice.mine, id: g.question, ask: 'mine' }); return on.moments; }
  // The stretch, or the shot, in the large view of the questions: every camera playing, a name on everybody.
  function large() { if (on.data.recorded) return; const { from, to } = on.mark || shotAt(on.at); if (to - from < LEAST) return; on.mark = null; on.several = null; on.lookKey = null; questions(null, { from, to }); }

  // -- opening it --------------------------------------------------------------------------------------------------------
  // before: what is waited for first (a recording being read); with `social` the panel of social cuts is open.
  async function open(show, name, social, before) {
    if (on) return;
    const root = node('div', ''); root.className = 'nle review'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', `${before ? 'Editing' : 'Reviewing'} ${name}`); root.tabIndex = -1;
    on = { show, name, root, draft: [], undone: [], shots: [], at: 0, said: '', several: null, mark: null, moments: [], job: null, social: null, from: document.activeElement };
    on.line = concert.timeline({ seek: t => seek(t), pick: (row, item, t) => { if (row.key === 'ask' && item) { questions(item.key); return; } if (row.key === 'songs' && item) { choose(item.key); return; } unmark(); seek(t); }, stretch: (from, to) => { mark(from, to); if (on.mark) seek(on.mark.from); }, move: (row, at, to) => change(`cut at ${clock(at)} moved to ${clock(to)}`, [{ do: 'cut', at, to }]) });
    on.keys = keys; document.addEventListener('keydown', keys); document.body.append(root); document.body.classList.add('nle-open');
    root.append(node('p', 'Opening…')); root.focus();
    if (before) try { await before(); } catch (error) { if (on?.root === root) { const p = node('p', error.message); p.className = 'recording-warning'; root.replaceChildren(p, button('Close', close)); } return; }
    if (on?.root !== root) return;
    await load();
    if (on?.data) { if (social) socially(); else if (open_().length) questions(); }
  }
  // A finished recording, by its file's name: read first where it was not opened before. Throws why it cannot be.
  async function edit(recording) {
    if (on) return;
    const got = await api('/api/imported-shows', { method: 'POST', body: JSON.stringify({ do: 'recording', recording }) });
    await open(got.show, got.name, false, async () => { if (got.opening) await worked(); });
  }
  // The questions one after another, over the whole window; id: beginning with that one; own: with a stretch of one's own.
  function questions(id, own) {
    if (on.working || on.asking) return;
    on.video?.pause(); const mine = on;
    on.asking = concert.askReview({
      data: on.data, clock, people, fine, plays: PLAYS, answer, fitted: snapped, moments: moments(), rows: () => [shotsRow(false), soundRow()], groups: () => on.draft, naming, close,
      media: (kind, more) => kind === 'clip' ? `/api/imported-shows/clip?${which(more)}` : `/api/imported-shows/still?${which(more)}`,
      take: ids => { if (ids.length) { on.draft = on.draft.filter(g => !ids.includes(g.question)); changed(); } },
      learnt: examples => api('/api/imported-shows/learnt', { method: 'POST', body: JSON.stringify({ show: mine.show, name: mine.name, examples }) }),
      who: (answers, asked) => api('/api/imported-shows/who', { method: 'POST', body: JSON.stringify({ show: mine.show, name: mine.name, answers, asked }) }),
      together,
      seen: (a, b) => api(`/api/imported-shows/seen?${which({ start: a.toFixed(2), end: b.toFixed(2) })}`),
      enough: said => { const key = `review-who:${mine.show}:${mine.name}`; try { if (said) localStorage.setItem(key, '1'); return localStorage.getItem(key) === '1'; } catch (error) { return false; } },
      person: p => change(`${p.name}: ${p.plays}`, [{ do: 'person', ...p }]),
      leave: () => leave(), put: make => { leave(); put({ edits: on.draft.flatMap(g => g.edits), make }); },
    });
    on.root.classList.add('asking'); on.root.append(on.asking.root); on.asking.begin(id, own); on.root.focus();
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
      on.moments = []; seek(at);
      tell(done.trouble?.length ? `Done, but: ${done.trouble.join('; ')}.` : body.make ? 'Done: the video is made again.' : on.data.recorded && !on.data.video ? 'Done. Quick preview shows it.' : 'Done. The video shows it once it is made again.');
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
    on.watchButton = button('Quick preview', watch); on.watchButton.title = 'A small, softer video of the cut as it is now, to watch here before the real one is made. What you changed is put into the cut first.';
    on.socialButton = button('Make a social cut', () => on.social?.open ? shut() : socially()); on.socialButton.title = 'One whole song, or the stretch you marked, as a video for Instagram, TikTok or YouTube.';
    on.askButton = button('Questions', () => questions(), 'primary');
    head.append(node('strong', `${on.data.recorded ? 'Editing' : 'Reviewing'} ${on.name}`), on.saidLine, on.askButton, on.undoButton, on.redoButton, on.waysButton, on.backButton, on.watchButton, on.putButton, on.makeButton, on.socialButton, button('Close', close));
    const main = part('div', 'nle-main'); on.side = part('section', 'nle-side'); on.side.setAttribute('aria-label', 'Questions');
    const monitor = part('section', 'nle-monitor'), screen = part('div', 'nle-screen'); on.look = part('section', 'nle-monitor review-look');
    on.showing = part('span', 'nle-showing');
    if (on.data.video || on.data.preview || on.data.original) {
      on.video = part('video', 'nle-video'); on.video.src = `/api/imported-shows/video?${which(on.data.preview ? { preview: on.data.preview } : on.data.video ? {} : { recorded: 1 })}`; on.video.preload = 'metadata'; on.video.playsInline = true; screen.append(on.video);
      on.video.addEventListener('timeupdate', () => { if (!on.video.seeking && !on.video.paused) here(on.video.currentTime, true); });
      on.video.addEventListener('loadedmetadata', () => { on.video.currentTime = on.at; }); on.video.addEventListener('pause', () => { if (on) stills(); });
      on.video.addEventListener('error', () => { screen.dataset.empty = 'This browser cannot play the video'; });
    } else screen.dataset.empty = 'No video yet: Quick preview shows this cut in a few minutes, or make the video';
    const buttons = part('div', 'nle-buttons');
    buttons.append(button('⏮ Cut', () => step(-1)), button('Play / pause', playPause), button('Cut ⏭', () => step(1)));
    const marks = part('div', 'nle-buttons'), titled = (b, title) => { b.title = title; return b; };
    marks.append(titled(button('From here  I', markFrom), 'Mark a stretch that begins at the playhead'), titled(button('To here  O', markTo), 'Mark a stretch that ends at the playhead'), titled(button('Cut here  C', cutHere), 'Cut the shot in two at the playhead: each piece can then be given to somebody'), titled(button('End here  E', () => endAt(on.at)), 'The programme ends at the playhead: everything after it is left out'));
    marks.append(on.fillButton = titled(button('Take the fill out', noFill), 'The bubble or split screen of a fill at the playhead goes, and the shot it was put into goes on'));
    monitor.append(node('h4', 'The programme'), screen, buttons, marks, on.showing); main.append(on.side, monitor, on.look);
    const below = part('section', 'nle-timeline'); below.append(on.line.root);
    on.line.tools.querySelector('small')?.remove();                          // built again after each change put in
    on.line.tools.append(small('Space plays · ↑↓ from cut to cut · , . a frame · drag across to mark a stretch, or I and O · 1–9 a camera for it, or for the shot · S several · C cut here · E end here · drag a cut to move it · ⌘Z undo'));
    on.root.replaceChildren(head, main, below);
  }
  function draw() {
    if (!on?.data || !on.side) return;
    const busy = !!on.working || making(), d = on.data, left = open_().length;
    on.askButton.disabled = busy; on.askButton.hidden = !d.asked.questions.length; on.askButton.textContent = left ? `Answer ${left} question${left > 1 ? 's' : ''}` : 'Your answers';
    on.undoButton.disabled = busy || !on.draft.length; on.redoButton.disabled = busy || !on.undone.length; on.backButton.disabled = busy || !d.back || !!on.draft.length;
    on.waysButton.hidden = on.socialButton.hidden = !!d.recorded; on.waysButton.disabled = busy; on.waysButton.setAttribute('aria-pressed', String(ways().length > 0)); on.waysButton.textContent = `Transitions: ${ways().length ? 'on' : 'off'}`;
    on.putButton.disabled = busy || !on.draft.length; on.makeButton.disabled = busy || !on.draft.length && !d.changed.length && (d.video || d.recorded);
    on.watchButton.disabled = busy; on.watchButton.hidden = !on.draft.length && (d.preview || (d.video || d.original) && !d.changed.length);
    on.makeButton.textContent = on.draft.length ? 'Put in and make the video' : 'Make the video';
    on.makeButton.onclick = () => on.draft.length ? put({ edits: on.draft.flatMap(g => g.edits), make: true }) : remake();
    const rows = [shotsRow(!busy)];
    const asks = open_().filter(q => q.from !== undefined).flatMap(q => (q.stretches || [[q.from, q.to]]).map(([from, to]) => ({ from, to, key: q.id, colours: ['#f2c14e'], title: `${clock(from)}–${clock(to)}: ${q.say} Press to answer.` })));
    if (!d.recorded) rows.push({ key: 'ask', label: 'Not sure', items: asks });
    if (d.changed.length) rows.push({ key: 'changed', label: 'Not made yet', items: d.changed.map(([from, to]) => ({ from, to, colours: ['#8a5fd0'], title: `${clock(from)}–${clock(to)}: changed since ${d.video ? 'the video was made' : 'it was recorded'}` })) });
    if (on.social?.found.length) rows.push({ key: 'songs', label: 'Songs', items: on.social.found.map((f, n) => ({ from: f.from, to: f.to, key: n, colours: ['#4c8f7d'], text: called(f), title: `${called(f)}, ${clock(f.from)}–${clock(f.to)}. Press to make a social cut of it.` })) });
    on.socialButton.disabled = !!on.working; on.socialButton.setAttribute('aria-pressed', String(!!on.social?.open));
    rows.push(soundRow());
    on.line.draw({ seconds: d.seconds, rows, chosen: on.mark }); on.line.at(on.at);
    side(); look(); showing();
  }

  function shotsRow(movable) {
    const block = s => ({ from: s.from, to: s.to, colours: s.cameras.map(colour), text: s.who || (s.cameras.length > 1 ? 'side by side' : s.cameras[0] || (s.draft ? '' : 'black')), state: `${s.draft ? 'draft' : s.moved ? 'moved' : ''}${s.comes && ways().includes(s.comes) ? ' comes' : ''}`, title: `${clock(s.from)}–${clock(s.to)}: ${s.cameras.join(' + ') || s.who || 'nothing'}${s.why ? ` (${s.why})` : ''}${s.comes && ways().includes(s.comes) ? s.comes === 'slide' ? '. Slides into place' : '. Dissolves in' : ''}` });
    return { key: 'shots', label: 'Shots', tall: true, movable, items: on.shots.map(block) };
  }
  const soundRow = () => ({ key: 'sound', label: 'Sound', wave: on.data.asked.wave, step: on.data.asked.wave_seconds });

  // -- the questions -----------------------------------------------------------------------------------------------------
  const open_ = () => { const answered = new Set(on.draft.map(g => g.question).filter(Boolean)); return on.data.asked.questions.filter(q => !answered.has(q.id)); };
  function side() {
    if (on.social?.open) { const was = on.side.querySelector('.nle-panel')?.scrollTop || 0, box = socialPanel(); on.side.replaceChildren(box); box.scrollTop = was; return; }
    const asked = open_(), box = node('div', ''); box.className = 'nle-panel review-asks';
    const answered = on.data.asked.questions.length - asked.length;
    box.append(node('h4', asked.length ? `${asked.length} question${asked.length > 1 ? 's' : ''}, in the order of the show${answered ? `, ${answered} answered` : ''}` : answered ? 'All answered: put them in' : 'Nothing to ask'));
    if (on.data.recorded) box.replaceChildren(node('h4', 'The shots, as they went out'), node('p', 'Press a shot in the timeline, or drag across a stretch, and give it another camera, or several side by side. “As it went out” gives a stretch back to the recording. The recording and its cut log are never changed: what you make is a video of its own.'));
    else if (!asked.length && !answered) box.append(node('p', 'I was sure of who leads everywhere, or your notes said it. I can still be wrong: press any shot in the timeline, or drag across a stretch of it, and give it another camera, a person or a split screen.'));
    for (const q of asked) {
      const row = button('', () => questions(q.id), 'nle-item'), text = node('span', q.say);
      text.append(small(q.from === undefined ? 'before anything else' : q.stretches?.length > 1 ? `${q.stretches.length} places, first at ${clock(q.from)}` : `${clock(q.from)}–${clock(q.to)}, ${HEARD[q.kind]}`)); row.append(text); box.append(row);
    }
    const quiet = on.data.music_ends; if (quiet && ending() > quiet + 1) {
      const p = node('p', `The music ends at ${clock(quiet)}, and ${clock(on.data.seconds - quiet)} of quiet follows. `); p.className = 'review-quiet';
      p.append(button('Leave the quiet out', () => endAt(quiet)), button('Show me', () => seek(Math.max(0, quiet - 5)))); box.prepend(p);
    }
    if (on.draft.length) {
      box.append(node('h4', 'Your changes'));
      const list = node('ol', ''); for (const g of on.draft) list.append(node('li', g.label)); box.append(list);
    }
    const was = on.side.querySelector('.nle-panel')?.scrollTop || 0; on.side.replaceChildren(box); box.scrollTop = was;
  }

  // -- a social cut: one song, or a marked stretch, of this programme (songcut.py) -----------------------------------------
  const called = f => `${f.number ? `${f.number}. ` : ''}${f.title || 'no title'}`;
  const making = () => on?.social?.job?.state === 'making';
  async function ask() {
    const mine = on, told = await api('/api/social-cuts'); if (on !== mine) return;
    const show = (told.shows || []).find(s => s.id === on.show), set = show?.sets.find(s => s.name === on.name);
    Object.assign(on.social, { live: told.live, job: told.job, found: set?.found || [], looked: !!show?.looked, made: (show?.songs || []).filter(s => s.programme === on.name) });
  }
  async function socially() {
    on.social ||= { found: [], made: [], title: '', tall: true, wide: false, said: '' }; on.social.open = true; draw();
    try { await ask(); } catch (error) { if (on?.social) on.social.said = error.message; }
    if (!on?.social) return; draw(); if (making()) follow();
  }
  function shut() { on.social.open = false; draw(); }
  function choose(n) { const f = on.social.found[n]; on.several = null; on.lookKey = null; on.mark = { from: f.from, to: f.to }; on.social.title = f.title || ''; on.social.open = true; seek(f.from); draw(); on.line.at(on.at, true); }
  // Until it is done; the timeline can be looked at, but not put into the cut, meanwhile.
  async function follow() {
    if (on.social.following) return; const mine = on; mine.social.following = true;
    while (on === mine && making()) { await new Promise(done => setTimeout(done, 1500)); if (on !== mine) return; try { await ask(); } catch (error) { continue; } if (on === mine && !on.side.contains(document.activeElement?.closest('input[type=text]'))) draw(); }
    if (on === mine) mine.social.following = false;
  }
  async function send(path, body) {
    const mine = on; on.social.said = '';
    try { const job = await api(path, { method: 'POST', body: JSON.stringify(body) }); if (on !== mine) return; on.social.job = job; draw(); follow(); }
    catch (error) { if (on === mine) { on.social.said = error.message; draw(); } }
  }
  // What was changed goes into the cut first: the song is made of the cut as it is seen here.
  async function song() {
    const mine = on, s = on.social, { from, to } = on.mark || {}, title = s.title.trim();
    if (!title) { s.said = 'Give it a title first.'; draw(); return; }
    if (on.draft.length) { await put({ edits: on.draft.flatMap(g => g.edits) }); if (on !== mine || on.draft.length) return; if (on.asking) leave(); on.mark = { from, to }; s.open = true; draw(); }
    send('/api/social-cuts/songs', { show: on.show, name: on.name, title, from, to: Math.min(to, on.data.seconds), tall: s.tall, wide: s.wide, clip: !!s.clip });
  }
  function socialPanel() {
    const s = on.social, box = node('div', ''), busy = making() || !!on.working, line = (text, warn) => { const p = node('p', text); if (warn) p.className = 'recording-warning'; box.append(p); return p; };
    box.className = 'nle-panel review-asks review-social'; box.append(node('h4', 'Make a social cut'));
    if (s.live) line('A show is on: social cuts wait until it is over.', true);
    if (s.found.length) for (const [n, f] of s.found.entries()) {
      const row = button('', () => choose(n), 'nle-item'), text = node('span', called(f)); text.append(small(`${clock(f.from)}–${clock(f.to)}, ${clock(f.to - f.from)} long`)); row.append(text);
      row.setAttribute('aria-pressed', String(!!on.mark && on.mark.from === f.from && on.mark.to === f.to)); box.append(row);
    } else if (!s.looked) { const p = line('Recordings of single songs among the footage tell where each song is. '), b = button('Find the songs', () => send('/api/social-cuts/songs/find', { show: on.show })); b.disabled = busy || s.live; p.append(b); }
    else line('No recordings of single songs were found among the footage: mark the song on the timeline.');
    if (!on.mark) line(s.found.length ? 'Choose a song, or drag across the timeline to mark any stretch.' : 'Drag across the timeline to mark the song, or press I where it begins and O where it ends.');
    else {
      line(`From ${fine(on.mark.from)} to ${fine(on.mark.to)}, ${clock(on.mark.to - on.mark.from)} long.`);
      const title = document.createElement('input'); title.type = 'text'; title.maxLength = 80; title.value = s.title; title.placeholder = 'Title'; title.setAttribute('aria-label', 'Title'); title.oninput = () => { s.title = title.value; }; box.append(title);
      const tick = (key, text) => { const label = node('label', ''), i = document.createElement('input'); i.type = 'checkbox'; i.checked = s[key]; i.onchange = () => { s[key] = i.checked; go.disabled = busy || s.live || !(s.tall || s.wide); }; label.append(i, ` ${text}`); return label; };
      const go = button(on.draft.length ? 'Put my changes in and make it' : 'Make it', song, 'primary'); go.disabled = busy || s.live || !(s.tall || s.wide);
      box.append(tick('tall', '9:16, for Reels, TikTok and Shorts'), tick('wide', '16:9'), tick('clip', 'A piece out of a song: leave its ends where I marked them'), go);
      box.append(small('In 9:16 the pictures are framed again from the camera files, from this cut: whom you gave a shot to, and cameras you chose by hand, stay.'));
    }
    if (making()) line(`${s.job.task === 'songs' ? 'Finding the songs' : `Making “${s.job.recording}”`}: ${s.job.stage}${s.job.detail ? ` (${s.job.detail})` : ''} · ${Math.round((s.job.share || 0) * 100)}%`).append(' ', button('Stop', () => api('/api/social-cuts/stop', { method: 'POST' }).then(ask).then(draw).catch(error => tell(error.message))));
    else if (s.job?.state === 'failed' && ['song', 'songs'].includes(s.job.task)) line(s.job.problem || 'It could not be made.', true);
    if (s.said) line(s.said, true);
    if (s.made.length) { box.append(node('h4', 'Made from this programme')); for (const one of s.made) box.append(...finished(on.show, one, clock)); }
    return box;
  }
  // A finished one: what to watch, and what its own review came to. The Social cuts page lists them with it too.
  function finished(show, made, clock) {
    const line = node('p', `${made.title}: `), out = [line], review = made.review, notes = [];
    for (const [shape, v] of Object.entries(made.versions)) { const a = node('a', `Watch ${shape === 'tall' ? '9:16' : '16:9'} · ${clock(v.seconds)}`); a.href = `/api/social-cuts/songs/video?show=${encodeURIComponent(show)}&file=${encodeURIComponent(v.file)}`; a.target = '_blank'; a.rel = 'noopener'; line.append(a, ' '); }
    if (made.asked) notes.push(`its ends were put right: ${clock(made.asked.from)} to ${clock(made.asked.to)} was asked for`);
    if (review?.fixed.length) notes.push(`${review.fixed.length} picture${review.fixed.length === 1 ? '' : 's'} replaced before it was made`);
    if (notes.length) out.push(small(`Looked over by itself: ${notes.join('; ')}.`));
    for (const f of [...(review?.left || []).map(l => ({ at: l.at, say: `${l.who || 'somebody'} is ${l.what}, and nothing better was found` })), ...made.faults]) { const w = node('p', `${f.at === undefined ? f.say[0].toUpperCase() + f.say.slice(1) : `At ${clock(f.at)}: ${f.say}`}.`); w.className = 'recording-warning'; out.push(w); }
    const credits = made.credits, bare = credits?.problem ? `Its credits could not be put on: ${credits.problem}` : credits?.state === 'empty' ? 'It has no credits: nobody is named for this show. Fill them in on the Credits page (Library), then make the song again' : '';
    if (bare) { const w = node('p', `${bare}.`); w.className = 'recording-warning'; out.push(w); }
    else if (credits?.seconds) out.push(small(`The show’s credits are ${credits.place === 'over' ? 'over its opening' : `at its ${credits.place === 'start' ? 'start' : 'end'}`}, ${Math.round(credits.seconds)} seconds.`));
    return out;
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
    const pick = on.pick = (name, label) => {
      if (!on.several) { give([name], label); return; }
      const i = on.several.indexOf(name); if (i >= 0) on.several.splice(i, 1); else if (on.several.length < 4) on.several.push(name);
      on.lookKey = null; look();
    };
    for (const [n, name] of on.data.cameras.entries()) {
      const tile = button('', () => pick(whole(name), name), 'review-tile'), img = document.createElement('img'), label = node('span', `${n + 1} ${name}`); img.alt = '';
      tile.style.setProperty('--colour', colour(name)); if (on.several?.includes(name)) tile.classList.add('chosen'); tile.append(img, label); grid.append(tile); on.tiles[name] = { tile, img };
    }
    const who = node('div', ''); who.className = 'nle-buttons';
    for (const p of people()) { const b = button(p.name, () => pick(p.name, p.name)); if (on.several?.includes(p.name)) b.setAttribute('aria-pressed', 'true'); who.append(b); }
    who.append(...on.several ? [...on.several.some(n => on.data.cameras.includes(n)) ? [] : [button('Put them together  ⏎', () => beside(), 'primary')], button(on.several.some(n => on.data.cameras.includes(n)) ? 'Put side by side  ⏎' : 'Always side by side', () => beside(true), on.several.some(n => on.data.cameras.includes(n)) ? 'primary' : ''), button('Only one', () => { on.several = null; on.lookKey = null; look(); })] : [button('Several…  S', () => { on.several = []; on.lookKey = null; look(); }), ...on.data.recorded ? [] : [button('See it large…  L', large)]]);
    const ends = node('div', ''); ends.className = 'nle-buttons review-ends';
    const fills = node('div', ''); fills.className = 'nle-buttons';
    if (on.mark && on.mark.to - on.mark.from <= FILL && people().length) { fills.append(small('Or beside the picture, as a fill of')); for (const p of people()) fills.append(button(p.name, () => asFill(p.name))); }
    if (on.mark) {
      // Within half a second of a cut there is only the cut itself: a shot that short would be a flicker.
      const cuts = [0, ...on.shots.map(s => s.to)], by = (t, way) => { const v = t + way * 0.2, c = near(cuts, v); return Math.abs(c - v) >= HAND - 0.001 ? v : Math.abs(c - t) < 0.01 ? c + way * HAND : c; };
      const { from, to } = on.mark, nudge = (text, title, a, b) => { const n = button(text, () => { on.mark = { from: Math.max(0, a), to: Math.min(on.data.seconds, b) }; on.lookKey = null; draw(); seek(a !== from ? on.mark.from : on.mark.to - 0.04); }); n.title = title; n.setAttribute('aria-label', title); n.disabled = b - a < LEAST || a < 0 || b > on.data.seconds; return n; };
      ends.append(small(`From ${fine(from)}`), nudge('−', 'Begin a little sooner', by(from, -1), to), nudge('+', 'Begin a little later', by(from, 1), to), small(`to ${fine(to)}`), nudge('−', 'End a little sooner', from, by(to, -1)), nudge('+', 'End a little later', from, by(to, 1)), button('Let it go', unmark));
    }
    const how = small(''); if (on.several?.length > 1 && !on.several.some(n => on.data.cameras.includes(n))) arrangement(how);
    on.tileLine = node('p', ''); on.tileLine.className = 'nle-showing';
    on.look.replaceChildren(node('h4', on.several ? `Press two to four, from the left${on.several.length ? `: ${on.several.join(' + ')}` : ''}` : on.mark ? 'Give this stretch to' : 'Give this shot to'), ends, grid, who, fills, how, on.tileLine); on.shown = null;
  }
  // How those pressed would be shown, said before they are put in.
  function arrangement(place) {
    const mine = on, of = [...on.several], { from, to } = on.mark || shotAt(on.at); if (to - from < LEAST) return; place.textContent = 'Looking for the best picture…';
    setTimeout(async () => {
      if (on !== mine || !place.isConnected) return;
      let said = ''; try { const got = await together(from, Math.min(to, from + 30), of); if (got.pictures) said = `Together: ${got.say}${got.pictures === 1 ? `, from ${got.camera}` : ''}`; } catch (error) { /* it is chosen as it is put in */ }
      place.textContent = said;
    }, 500);
  }
  const together = (from, to, of, split) => api('/api/imported-shows/together', { method: 'POST', body: JSON.stringify({ show: on.show, name: on.name, from, to, of, split }) });
  // People are put in one picture where they can be; with a camera's whole picture, or when it is asked for, side by side.
  function beside(always) { const of = on.several, split = always || of?.some(n => on.data.cameras.includes(n)); if (of?.length > 1) give(of, `${of.join(' + ')} ${split ? 'side by side' : 'together'}`, split); else tell('Press two to four of them first.'); }
  // The cameras' pictures at the playhead, asked for once it stands still.
  function stills() {
    if (!on?.tiles || on.asking) return;
    const shot = shotAt(on.at); for (const [name, t] of Object.entries(on.tiles)) t.tile.setAttribute('aria-pressed', String(shot.cameras.includes(name)));
    on.tileLine.textContent = `The shot from ${clock(shot.from)} to ${clock(shot.to)}${shot.why ? `: ${shot.why}` : ''}`;
    on.fillButton.hidden = !shot.fill; clearTimeout(on.stills);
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
    const inside = ([a, b]) => a <= on.at && on.at < b, shot = shotAt(on.at), old = shot.draft || shot.moved || !on.data.preview && on.data.changed.some(inside), plays = on.data.video || on.data.preview || on.data.original;
    on.showing.textContent = plays && old ? on.data.video || on.data.preview ? 'The video still shows the old cut here: it changes when it is made again.' : 'This plays the recording, as it went out: Quick preview shows it with your changes.' : `${on.data.preview ? 'Quick preview · ' : ''}${shot.cameras.join(' + ')}${shot.who ? ` · ${shot.who}` : ''}`;
    on.showing.classList.toggle('recording-warning', !!(plays && old));
  }
  function here(t, follow) { on.at = Math.min(on.data.seconds - 0.03, Math.max(0, t)); on.line.at(on.at, follow); showing(); stills(); }
  function seek(t) { here(t); if (on.video) on.video.currentTime = on.at; }
  function step(way) { const cuts = [0, ...on.shots.slice(0, -1).map(s => s.to)], next = way > 0 ? cuts.find(c => c > on.at + 0.05) : cuts.findLast(c => c < on.at - 0.05); if (next !== undefined) { seek(next + 0.001); on.line.at(on.at, true); } }
  function playPause() { if (!on.video) return; if (on.video.paused) { on.look.querySelector('video')?.pause(); on.video.play().catch(error => tell(error.message)); } else on.video.pause(); }
  // A small video of the cut as it is now, with what was changed put in first.
  async function watch() {
    if (on.working) return;
    const mine = on;
    if (on.draft.length) { await put({ edits: on.draft.flatMap(g => g.edits) }); if (on !== mine || on.draft.length || on.asking) return; }
    on.working = true; on.video?.pause(); draw(); tell('Starting…');
    try { await api('/api/imported-shows', { method: 'POST', body: JSON.stringify({ do: 'preview', show: on.show, name: on.name }) }); await worked(); on.working = false; await load(); if (on === mine) tell('The quick preview is ready: press Space to play it.'); }
    catch (error) { if (on === mine) { on.working = false; draw(); tell(error.message); } }
  }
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
    else if (on.working) return;
    else if (/^[1-9]$/.test(k)) { const name = on.data.cameras[Number(k) - 1]; if (name) { done(); on.pick(whole(name), name); } }
    else if (k === 'Enter') { if (on.several && !event.target.closest?.('button')) { done(); beside(); } }
    else if (k === 'Escape') { done(); unmark(); }
    else { const act = { e: () => endAt(on.at), i: markFrom, o: markTo, c: cutHere, l: large, s: () => { on.several = on.several ? null : []; on.lookKey = null; look(); } }[k.toLowerCase()]; if (act) { done(); act(); } }
  }
  window.concertReview = { open, edit, finished };
})();
