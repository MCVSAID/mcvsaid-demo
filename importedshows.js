'use strict';
// Imported shows (showimport/): cameras and a soundboard recorded outside MCVSAID, lined up by their sound and made into a
// multicam programme. Uses app.js's api(), node(), part and csrf; nav.js's concert.sure().
(() => {
  const panel = document.querySelector('#imported-shows');
  if (!panel) return;
  let state = null, busy = false, said = '', drawn = '';
  const typed = {};                 // what is being typed in a field, by its name: kept as the page is drawn again
  const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
  const seconds = text => { const parts = String(text).trim().split(':').map(Number); return parts.some(Number.isNaN) ? NaN : parts.reduce((sum, p) => sum * 60 + p, 0); };
  const line = (text, name) => { const p = node('p', text); if (name) p.className = name; return p; };
  let picked = null;                // the footage chosen in the folder window, before it is added: {path, holds, into}
  async function send(body) {
    busy = true; said = ''; paint();
    let ok = true;
    try { ok = await api('/api/imported-shows', { method: 'POST', body: JSON.stringify(body) }) || true; } catch (error) { said = error.message; ok = false; }
    busy = false; await refresh(true); return ok;
  }
  function field(key, label, hint, size) {
    const box = node('label', `${label} `), input = document.createElement('input');
    input.value = typed[key] || ''; input.placeholder = hint || ''; if (size) input.size = size; input.dataset.key = key;
    input.oninput = () => { typed[key] = input.value; };
    box.append(input); return box;
  }
  function choice(key, label, options, first) {
    const box = node('label', `${label} `), select = document.createElement('select'); select.dataset.key = key;
    for (const [value, text] of options) { const o = node('option', text); o.value = value; select.append(o); }
    select.value = typed[key] ?? first; select.onchange = () => { typed[key] = select.value; };
    box.append(select); return box;
  }
  function writing(key, label, first, hint) {
    const box = node('label', `${label} `), area = document.createElement('textarea');
    area.value = typed[key] ?? first; area.placeholder = hint; area.rows = 9; area.style.width = '100%'; area.dataset.key = key; area.spellcheck = false;
    area.oninput = () => { typed[key] = area.value; };
    box.append(area); return box;
  }
  const working = () => state.job?.state === 'making';
  function button(text, act, always) { const b = node('button', text); b.type = 'button'; b.disabled = busy || (!always && (working() || state.live)); b.onclick = act; return b; }
  function job() {
    const j = state.job, box = node('div', '');
    if (!j) return null;
    if (j.state === 'making') {
      const bar = document.createElement('progress'); bar.max = 1; bar.value = j.share || 0;
      const text = line(`${j.name}: ${j.stage}${j.detail ? ` (${j.detail})` : ''} · ${Math.round((j.share || 0) * 100)}%`, 'activity running'); text.append(bar);
      box.append(text, button('Stop', () => send({ do: 'stop' }), true));
    } else if (j.state === 'made') {
      const r = j.result || {}, what = { look: 'looked through', like: 'finished video read', cut: `cut “${r.name}”`, make: `made “${r.name}”`, join: `joined “${r.name}”`, review: `went over “${r.name}”: ${r.questions ? `${r.questions} question${r.questions > 1 ? 's' : ''}` : 'nothing to ask'}`, revise: `your changes are in “${r.name}”` }[j.step];
      box.append(line(`${j.name}: ${what}, in ${clock(r.took_seconds || 0)}.`, 'activity done'));
      if (r.timeline_problem) box.append(line(`No timeline for an editor: ${r.timeline_problem}`, 'recording-warning'));
    } else box.append(line(`${j.name}: ${j.state === 'stopped' ? 'stopped' : 'not done'}: ${j.problem}`, 'recording-warning'));
    return box;
  }
  function partOf(show, part) {
    const box = node('div', ''), key = `${show.id}:${part.number}`;
    box.append(node('h4', `${part.name} · ${clock(part.seconds)}`));
    for (const c of part.cameras) {
      const text = [`${c.name}: ${c.placed} of ${c.files} files placed by their sound`];
      if (c.lost) text.push(`${c.lost} lost pictures near their end, and are not shown there`);
      box.append(line(`${text.join('; ')}.`));
    }
    const row = node('p', '');
    row.append(field(`${key}:name`, 'Name', part.name, 24), field(`${key}:from`, 'From', '0:00', 7), field(`${key}:to`, 'To', clock(part.seconds), 7),
      choice(`${key}:size`, 'Size', [['1080p', '1080p'], ['1440p', '1440p'], ['2160p', '4K']], '1440p'), field(`${key}:seed`, 'Cut number', '1', 4));
    // The notes of the programme of this name, until others are typed.
    const kept = show.made.find(m => m.name === (typed[`${key}:name`] || part.name))?.notes || '';
    const asked = () => {
      const start = typed[`${key}:from`] ? seconds(typed[`${key}:from`]) : 0, end = typed[`${key}:to`] ? seconds(typed[`${key}:to`]) : null, seed = Number(typed[`${key}:seed`] || 1);
      if (Number.isNaN(start) || Number.isNaN(end) || !Number.isInteger(seed)) { said = 'Times are like 22:41 or 1:05:30, and the cut number is a whole number.'; paint(); return null; }
      return { show: show.id, part: part.number, start, end, seed, size: typed[`${key}:size`] || '1440p', name: typed[`${key}:name`] || part.name, notes: typed[`${key}:notes`] ?? kept };
    };
    const cutThenMake = button('Cut and make the programme', async () => { const a = asked(); if (!a) return; if (show.made.some(m => m.name === a.name) && !await concert.sure(`Make “${a.name}” again, with a new cut? The one there is replaced.`)) return; await send({ do: 'make', again: true, ...a }); });
    row.append(cutThenMake, button('Only the cut', async () => { const a = asked(); if (!a) return; if (show.made.some(m => m.name === a.name) && !await concert.sure(`Cut “${a.name}” again? Its cut there is replaced.`)) return; await send({ do: 'cut', ...a }); }));
    box.append(row, node('small', 'Another cut number gives another cut of the same kind.'));
    const more = node('details', ''); more.append(node('summary', 'Direct it: who is seen when, names and credits')); more.open = !!typed[`${key}:more`]; more.ontoggle = () => { typed[`${key}:more`] = more.open; };
    more.append(writing(`${key}:notes`, 'Notes, one to a line', kept, 'Ann = 0.31, harmonica\nBo = 0.73, guitar\n1:05-1:50 Ann\n8:05-9:30 Bo & Ann\nheard 0:20-0:30 Bo\n6:42-7:02 Drums\n8:50-8:56 split Bo, Ann, Drums\ncaptions\nopening 6\nThe Quiet Hours\nLive at the Harbour Hall\nend\ncredits 10\nThe Quiet Hours\nAnn Lee | Harmonica\nend'),
      node('small', 'A name with where they stand in the home camera’s picture (0 is its left edge, 1 its right) and what they play; then times of the video and who, or which camera, has them. “Bo & Ann” go back and forth by the sound. “heard 0:20-0:30 Bo” is an example of Bo leading: three or more for each of two who play the same tell them apart. Opening cards and credits are the lines up to “end”.'));
    box.append(more);
    return box;
  }
  // Its credits, on the page every show's are on (credits.js).
  function creditsOf(show, name) { const a = document.createElement('a'); a.href = concert.at(`/credits#${encodeURIComponent(`imported/${show.id}/${name}`)}`); a.textContent = 'Credits'; a.className = 'button'; a.hidden = !!window.concertDemo; return a; }
  function madeOf(show, made) {
    const p = line(`${made.name}: ${clock(made.end - made.start)}, ${made.numbers.shots} shots (${Object.entries(made.numbers.shares).map(([n, s]) => `${n} ${Math.round(s * 100)}%`).join(', ')}) `);
    // The demo's show has no footage behind it to look at.
    if (!window.concertDemo) p.append(button(made.questions ? `Review: ${made.questions} question${made.questions > 1 ? 's' : ''}` : 'Review it', () => window.concertReview.open(show.id, made.name), true), ' ');
    if (made.video) {
      const link = document.createElement('a'); link.href = `/api/imported-shows/video?show=${encodeURIComponent(show.id)}&name=${encodeURIComponent(made.name)}`; link.target = '_blank'; link.textContent = 'Watch'; link.className = 'button'; p.append(link, ' ', creditsOf(show, made.name));
      p.append(node('small', ` ${made.video}${made.timeline ? ', with a timeline for Final Cut Pro, Premiere Pro and DaVinci Resolve beside it' : ''}`));
    } else p.append(button('Make it', () => send({ do: 'make', show: show.id, part: made.part, start: made.start, end: made.end, name: made.name })));
    return p;
  }
  function joining(show) {
    const videos = show.made.filter(m => m.video).map(m => m.name), box = node('div', ''), key = `${show.id}:join`;
    for (const j of show.joined || []) {
      const p = line(`${j.name}: ${clock(j.seconds)}, ${j.parts.map(q => `${q.title} from ${clock(q.at)}`).join(', ')} `), link = document.createElement('a');
      link.href = `/api/imported-shows/video?show=${encodeURIComponent(show.id)}&name=${encodeURIComponent(j.name)}`; link.target = '_blank'; link.textContent = 'Watch'; link.className = 'button'; p.append(link, ' ', creditsOf(show, j.name), node('small', ` ${j.video}`)); box.append(p);
    }
    if (videos.length < 2) return box;
    const row = node('p', '');
    typed[`${key}:names`] ??= videos.join(', ');
    row.append(field(`${key}:names`, 'Join, in this order', videos.join(', '), 28), field(`${key}:lines`, 'On each card, below its name', 'The Quiet Hours, Harbour Hall', 32), field(`${key}:name`, 'Name', `${show.name}, whole show`, 24),
      button('Join them', async () => {
        const list = text => (text || '').split(',').map(t => t.trim()).filter(Boolean), name = typed[`${key}:name`] || `${show.name} whole show`;
        if ((show.joined || []).some(j => j.name === name) && !await concert.sure(`Join “${name}” again? The one there is replaced.`)) return;
        await send({ do: 'join', show: show.id, names: list(typed[`${key}:names`]), lines: list(typed[`${key}:lines`]), name });
      }));
    box.append(row, node('small', 'One video with a card before each after the first, all equally loud, and a chapter for each. They must be of one size.'));
    return box;
  }
  function card(show) {
    const box = node('article', ''); box.className = 'card';
    box.append(node('h3', show.name), node('small', `${show.folder} · made things go in ${show.into}`));
    if (!show.there) box.append(line('Its folder is not there: is the drive plugged in?', 'recording-warning'));
    if (!show.parts.length) box.append(line('Not looked through yet: each camera’s files are found and lined up with the soundboard by their sound.'));
    for (const part of show.parts) box.append(partOf(show, part));
    for (const [name, why] of Object.entries(show.problems)) box.append(line(`${name}: ${why}`, 'recording-warning'));
    if (show.parts.length) {
      const more = node('details', ''); more.append(node('summary', 'Lenses and the way of cutting')); more.open = !!typed[`${show.id}:more`]; more.ontoggle = () => { typed[`${show.id}:more`] = more.open; };
      if (show.like) more.append(line(`Read from ${show.like.file}: ${show.like.style.home || 'no camera'} is home.`));
      const p = node('p', ''); p.append(button('Do it like a finished video of this show…', async () => { const got = await concert.browse({ title: 'Which finished video?', text: 'One of this show, cut by hand.', start: show.folder, ok: 'Do it like this one', files: true }); if (got) send({ do: 'like', show: show.id, video: got.path }); }));
      more.append(p, node('small', 'Its lens corrections, its framing and how long it stays on each camera are read from it.'));
      for (const name of new Set(show.parts.flatMap(part => part.cameras.map(c => c.name)))) {
        const k1 = show.views[name]?.k1 || 0, row = node('p', `${name}: ${k1 ? `${Math.round(k1 / -0.4574 * 100)}% of a wide lens’s bend taken out` : 'its lens as it is'} `);
        for (const [text, share] of [['As it is', 0], ['Some', 0.6], ['All', 1]]) row.append(button(text, () => send({ do: 'lens', show: show.id, camera: name, share })));
        more.append(row);
      }
      box.append(more);
    }
    if (show.made.length) { box.append(node('h4', 'Made')); for (const made of show.made) box.append(madeOf(show, made)); box.append(joining(show)); }
    const last = node('p', '');
    last.append(button(show.parts.length ? 'Look through it again' : 'Look through it', () => send({ do: 'look', show: show.id })),
      button('Take off this list', async () => { if (await concert.sure(`Take ${show.name} off this list? Its footage and what was made stay where they are.`)) send({ do: 'forget', show: show.id }); }));
    box.append(last); return box;
  }
  // What waits for an answer, at the top: one press from the page to the first question.
  function waiting() {
    const them = window.concertDemo ? [] : state.shows.filter(s => s.there).flatMap(s => s.made.filter(m => m.questions).map(m => [s, m])); if (!them.length) return null;
    const box = node('section', ''); box.className = 'card review-waiting'; box.append(node('h3', 'Waiting for you'));
    for (const [show, made] of them) { const p = node('p', ''), b = button(`Answer ${made.questions} question${made.questions > 1 ? 's' : ''}`, () => window.concertReview.open(show.id, made.name)); b.classList.add('primary'); p.append(b, ' ', node('strong', made.name), node('small', ` ${show.name}: who should be seen when`)); box.append(p); }
    return box;
  }
  // Shows worked on elsewhere on this computer, found by themselves.
  function near() {
    const them = state.near || []; if (!them.length) return null;
    const box = node('section', ''); box.className = 'card'; box.append(node('h3', 'Found on this computer'));
    for (const n of them) { const p = node('p', ''); p.append(button('Add', () => send({ do: 'add', folder: n.folder, into: n.into })), ' ', node('strong', n.name), node('small', ` ${n.into}`)); box.append(p); }
    return box;
  }
  // A show brought in: its footage is pointed at in a window, and it is looked through at once.
  function adding() {
    const box = node('section', ''); box.className = 'card'; box.append(node('h3', 'Bring in a show'));
    const footage = button(picked ? 'Another folder…' : 'Choose the footage…', async () => { const got = await concert.browse({ title: 'Where is the footage?', text: 'Open the folder that has a folder for each camera and the soundboard’s recording in it.', start: picked?.path || null, ok: 'Use this folder', footage: true }); if (got) { picked = { into: picked?.into, ...got }; paint(); } }, true);
    if (!picked) { footage.classList.add('primary'); const p = node('p', ''); p.append(footage); box.append(p, node('small', 'A folder for each camera, its files named by the clock as the camera names them, and the soundboard’s recording. The footage is only read.')); return box; }
    const what = concert.holdsText(picked.holds), p = node('p', ''), to = node('p', 'The programmes made go in '), last = node('p', ''); p.append(node('strong', picked.path.split('/').at(-1)), node('small', ` ${what} `), footage);
    to.append(node('strong', picked.into || state.into), ' ', button('Change…', async () => { const got = await concert.browse({ title: 'Where should the programmes go?', text: 'A folder with the show’s name is made there. It takes some gigabytes for each hour.', start: picked.into || null, ok: 'Put them here' }); if (got) { picked.into = got.path; paint(); } }, true));
    const go = button('Add it and look through it', async () => { const one = await send({ do: 'add', folder: picked.path, into: picked.into || null }); if (!one) return; picked = null; drawn = ''; if (one.id && !state.shows.find(s => s.id === one.id)?.parts.length) await send({ do: 'look', show: one.id }); else paint(); }); go.classList.add('primary');
    last.append(go, button('Cancel', () => { picked = null; paint(); }, true)); box.append(p, to, last); return box;
  }
  function paint() {
    if (!state) { panel.replaceChildren(line(said || 'Asking…', said ? 'recording-warning' : '')); return; }
    const now = JSON.stringify([state, busy, said, picked]);
    // Not drawn again under somebody typing, nor when nothing changed.
    if (now === drawn || (panel.contains(document.activeElement) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName) && !busy && !said)) return;
    drawn = now;
    const out = [line('A show filmed with other cameras and recorded at the soundboard, made into one programme: every camera is lined up with the soundboard by its sound, straightened, cut and mastered. The footage is only read.')];
    if (said) out.push(line(said, 'recording-warning'));
    if (!state.ready) out.push(line('This needs OpenCV on this computer (requirements-people.txt).', 'recording-warning'));
    if (state.live) out.push(line('A show is on: this waits until it is over.', 'recording-warning'));
    const j = job(); if (j) out.push(j);
    const w = waiting(), found = near(); if (w) out.push(w); if (found) out.push(found);
    out.push(adding(), ...state.shows.map(card));
    panel.replaceChildren(...out);
  }
  async function refresh(now) {
    if (typeof part === 'undefined' || part !== '/imported-shows' || panel.hidden || document.hidden || !csrf || (busy && !now)) return;
    try { state = await api('/api/imported-shows'); } catch (error) { said = error.message; }
    paint();
  }
  document.addEventListener('concert-part', () => refresh(true));
  setInterval(refresh, 2000);
})();
