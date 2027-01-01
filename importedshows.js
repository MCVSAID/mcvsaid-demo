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
  // The sound recordings there are, by what they were asked for (a folder, or a show with what it uses), and which are ticked.
  const found = {}, ticks = {};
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
  const some = (count, what) => `${count} ${what}${count === 1 ? '' : 's'}`;
  /** Asks once which sound recordings there are; key is what the answer is kept under. Null until it is here. */
  function recordings(key, query) {
    if (found[key]) return found[key].recordings || found[key].error ? found[key] : null;
    found[key] = {};
    api(`/api/imported-shows/recordings?${new URLSearchParams(query)}`).then(got => { found[key] = got; ticks[key] ??= got.recordings.filter(r => r.ticked).map(r => r.sound); }, error => { found[key] = { error: error.message }; }).then(paint);
    return null;
  }
  /** The recordings with a tick each. changed() is called with how many are ticked, now and at each change. */
  function choosing(key, query, changed) {
    const box = node('fieldset', ''), got = recordings(key, query); box.className = 'recordings-choice';
    box.append(node('legend', 'Which sound recordings to use'));
    if (!got) { box.append(line('Looking at the sound recordings…', 'activity running')); changed(0); return box; }
    if (got.error) {
      box.append(line(got.error, 'recording-warning'), button('Look again', () => { delete found[key]; paint(); }, true)); changed(0); return box;
    }
    if (!got.recordings.length) { box.append(line('No sound recording in this folder: the soundboard’s recording is what the cameras are lined up to.', 'recording-warning')); changed(0); return box; }
    if (got.why) box.append(line(got.why));
    const all = node('p', ''), list = node('div', ''), count = node('small', ''), boxes = []; list.className = 'recordings-list';
    const tell = () => { count.textContent = ` ${ticks[key].length} of ${got.recordings.length} ticked`; changed(ticks[key].length); };
    for (const r of got.recordings) {
      const row = node('label', ''), tick = document.createElement('input'); tick.type = 'checkbox'; tick.dataset.key = `${key}:${r.sound}`; tick.checked = ticks[key].includes(r.sound); tick.disabled = !r.seconds || busy || working();
      tick.onchange = () => { ticks[key] = got.recordings.filter(o => o.sound === r.sound ? tick.checked : ticks[key].includes(o.sound)).map(o => o.sound); tell(); };
      row.append(tick, node('span', r.name), node('small', r.seconds ? clock(r.seconds) : 'cannot be read'), node('small', r.folder ? `in ${r.folder}` : '')); if (r.why) row.title = r.why;
      list.append(row); boxes.push([tick, r]);
    }
    const every = on => () => { ticks[key] = on ? got.recordings.filter(r => r.seconds).map(r => r.sound) : []; for (const [tick, r] of boxes) tick.checked = ticks[key].includes(r.sound); tell(); };
    if (got.recordings.length > 2) all.append(button('Tick all', every(true)), button('Tick none', every(false)));
    all.append(count); box.append(list, all, node('small', 'Each ticked recording is lined up with every camera and is a part of the show. Fewer take less time.')); tell(); return box;
  }
  /** What becomes of the programmes made from recordings that are taken out, in words. */
  const stays = (names, from) => !names.length ? '' : names.length > 1 ? ` ${names.map(n => `“${n}”`).join(', ')} were made from ${from}: they stay as they are, and you can still watch, review and change them. Only a new cut needs the recording back.`
    : ` “${names[0]}” was made from ${from}: it stays as it is, and you can still watch, review and change it. Only a new cut needs the recording back.`;
  async function use(show, sounds) {
    const out = show.parts.filter(p => !sounds.includes(p.sound)), made = show.made.filter(m => out.some(p => p.number === m.part)).map(m => m.name);
    if (out.length && !await concert.sure(`Remove ${out.length > 3 ? some(out.length, 'recording') : out.map(p => `“${p.name}”`).join(' and ')} from this show? The files stay where they are, and you can bring ${out.length > 1 ? 'them' : 'it'} back under Choose recordings.${stays(made, out.length > 1 ? 'them' : 'it')}`)) return;
    if (await send({ do: 'choose', show: show.id, sounds })) { afresh(show); paint(); }
  }
  // Listed and ticked anew: what was ticked for another choice is not what is used.
  function afresh(show) { for (const kept of [found, ticks]) for (const key of Object.keys(kept)) if (key.startsWith(`${show.id} `)) delete kept[key]; }
  const usedBy = show => `${show.id} ${JSON.stringify(show.parts.map(p => p.sound))}`;           // asked again when what is used has changed
  function changing(show) {
    const more = node('details', ''), key = usedBy(show); more.append(node('summary', `Choose recordings (${show.parts.length} used)`)); more.open = !!typed[`${show.id}:choose`];
    more.ontoggle = () => { if (more.open === !!typed[`${show.id}:choose`]) return; typed[`${show.id}:choose`] = more.open; if (more.open) afresh(show); paint(); };
    if (!more.open) return more;
    const go = button('Use the ticked ones', () => use(show, ticks[key])), p = node('p', ''), off = go.disabled;
    more.append(choosing(key, { show: show.id }, count => { go.disabled = off || !count; }));
    p.append(go); more.append(p, node('small', 'One that was lined up before is back at once; any other is lined up now, and only that one. Look through it again keeps to this choice.')); return more;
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
      const r = j.result || {}, what = { open: `opened “${r.name}”: ${r.shots} shots`, preview: `quick preview of “${r.name}” made`, look: 'looked through', place: `lined up ${r.name || 'the recordings'}`, like: 'finished video read', cut: `cut “${r.name}”`, make: `made “${r.name}”`, join: `joined “${r.name}”`, review: `went over “${r.name}”: ${r.questions ? `${r.questions} question${r.questions > 1 ? 's' : ''}` : 'nothing to ask'}`, revise: `your changes are in “${r.name}”` }[j.step];
      box.append(line(`${j.name}: ${what}, in ${clock(r.took_seconds || 0)}.`, 'activity done'));
      if (r.timeline_problem) box.append(line(`No timeline for an editor: ${r.timeline_problem}`, 'recording-warning'));
    } else box.append(line(`${j.name}: ${j.state === 'stopped' ? 'stopped' : 'not done'}: ${j.problem}`, 'recording-warning'));
    return box;
  }
  function partOf(show, part) {
    const box = node('div', ''), key = `${show.id}:${part.number}`;
    box.append(node('h4', `${part.name} · ${clock(part.seconds)}`));
    const others = show.parts.filter(p => p !== part).map(p => p.sound), remove = () => button('Remove this recording', () => use(show, others));
    if (part.waiting) {
      const p = line('Not lined up with the cameras yet. '); p.append(button('Line it up', () => send({ do: 'choose', show: show.id, sounds: show.parts.map(q => q.sound) }))); if (others.length) p.append(remove());
      box.append(p); return box;
    }
    for (const c of part.cameras) {
      const text = [`${c.name}: ${c.placed} of ${c.files} files placed by their sound`];
      if (c.lost) text.push(`${c.lost} lost pictures near their end, and are not shown there`);
      box.append(line(`${text.join('; ')}.`));
    }
    // As the cut of this name was made, until another is chosen.
    const focused = () => show.made.find(m => m.name === (typed[`${key}:name`] || part.name))?.focus || 'balanced', filled = () => show.made.find(m => m.name === (typed[`${key}:name`] || part.name))?.fills || 'off';
    const row = node('p', '');
    row.append(field(`${key}:name`, 'Name', part.name, 24), field(`${key}:from`, 'From', part.music_begins ? clock(part.music_begins) : part.begins_known ? '0:00' : 'the set’s start', 9), field(`${key}:to`, 'To', part.music_ends ? clock(part.music_ends) : part.music_known ? clock(part.seconds) : 'the music’s end', 9),
      choice(`${key}:size`, 'Size', [['1080p', '1080p'], ['1440p', '1440p'], ['2160p', '4K']], '1440p'), choice(`${key}:pace`, 'Pace', [['calm', 'Calm'], ['lively', 'Lively']], 'calm'), choice(`${key}:focus`, 'Focus', [['balanced', 'Balanced'], ['vocals', 'Vocals'], ['handwork', 'Handwork']], focused()), choice(`${key}:fills`, 'Short fills', [['off', 'Not shown'], ['on', 'Bubble or split screen']], filled()), choice(`${key}:loud`, 'Loudness', [['web', 'Websites'], ['broadcast', 'Television']], 'web'), choice(`${key}:lens`, 'Lens', [['straight', 'Straightened'], ['own', 'As recorded']], 'straight'), field(`${key}:seed`, 'Cut number', '1', 4));
    // The notes of the programme of this name, until others are typed.
    const kept = show.made.find(m => m.name === (typed[`${key}:name`] || part.name))?.notes || '';
    const asked = () => {
      const start = typed[`${key}:from`] ? seconds(typed[`${key}:from`]) : null, end = typed[`${key}:to`] ? seconds(typed[`${key}:to`]) : null, seed = Number(typed[`${key}:seed`] || 1);
      if (Number.isNaN(start) || Number.isNaN(end) || !Number.isInteger(seed)) { said = 'Times are like 22:41 or 1:05:30, and the cut number is a whole number.'; paint(); return null; }
      return { show: show.id, part: part.number, start, end, seed, size: typed[`${key}:size`] || '1440p', pace: typed[`${key}:pace`] || 'calm', focus: typed[`${key}:focus`] || focused(), fills: typed[`${key}:fills`] || filled(), straight: typed[`${key}:lens`] !== 'own', loud: typed[`${key}:loud`] || 'web', name: typed[`${key}:name`] || part.name, notes: typed[`${key}:notes`] ?? kept };
    };
    const cutThenMake = button('Cut and make the programme', async () => { const a = asked(); if (!a) return; if (show.made.some(m => m.name === a.name) && !await concert.sure(`Make “${a.name}” again, with a new cut? The one there is replaced.`)) return; await send({ do: 'make', again: true, ...a }); });
    row.append(cutThenMake, button('Only the cut', async () => { const a = asked(); if (!a) return; if (show.made.some(m => m.name === a.name) && !await concert.sure(`Cut “${a.name}” again? Its cut there is replaced.`)) return; await send({ do: 'cut', ...a }); }));
    if (others.length) row.append(remove());
    box.append(row, node('small', `${part.music_begins ? 'The set begins there; the sound check before it is left out. Put 0:00 to have all of it. ' : ''}${part.music_ends ? `The music ends there; ${clock(part.seconds - part.music_ends)} of quiet after it is left out. Put ${clock(part.seconds)} to have all of it. ` : ''}Another cut number gives another cut of the same kind. Focus: Vocals stays with the singer more, Handwork goes to the players’ hands more, and what you ask for goes before both. Short fills: a drum break or a lick between sung lines is shown beside the picture for a few seconds, now and then.`));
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
    if (!window.concertDemo) p.append(button(made.questions ? `Review: ${made.questions} question${made.questions > 1 ? 's' : ''}` : show.recorded ? 'Edit' : 'Review it', () => window.concertReview.open(show.id, made.name), true), ' ');
    if (made.video) {
      const link = document.createElement('a'); link.href = `/api/imported-shows/video?show=${encodeURIComponent(show.id)}&name=${encodeURIComponent(made.name)}`; link.target = '_blank'; link.textContent = 'Watch'; link.className = 'button'; p.append(link, ' ', creditsOf(show, made.name));
      p.append(node('small', ` ${made.video}${made.timeline ? ', with a timeline for Final Cut Pro, Premiere Pro and DaVinci Resolve beside it' : ''}`));
      const c = made.checks; if (c) {
        const box = node('details', ''); box.append(node('summary', c.checks.length ? `Broadcast check: ${c.checks.length} thing${c.checks.length > 1 ? 's' : ''} to look at` : `Broadcast check: nothing found${c.unseen ? ' in what was looked at' : ''}`));
        const list = node('ul', ''); for (const one of c.checks.slice(0, 60)) list.append(node('li', one.kind === 'sound' ? `The sound: ${one.say}` : `${clock(one.at)}–${clock(one.to)}: ${one.say}`)); box.append(list, node('small', `Sound ${c.sound.lufs?.toFixed?.(1) ?? '?'} LUFS, peaks ${c.sound.peak_db?.toFixed?.(1) ?? '?'} dBTP. Looked for: flashing, black or still pictures, shots under two seconds, split screens crowded together, loudness and peaks.${c.unseen ? ' Some pieces were made by an earlier version, and their pictures were not looked at.' : ''}`)); p.append(box);
      }
    } else p.append(button('Make it', () => send({ do: 'make', show: show.id, part: made.part, start: made.start, end: made.end, name: made.name })));
    if (made.missed?.length) p.append(node('small', ` No camera had a picture for what you asked for at ${made.missed.map(([a, b]) => `${clock(a)}–${clock(b)}`).join(', ')}: something else is shown there.`));
    if (made.removed) p.append(node('small', ` Made from ${made.removed}, which this show does not use any more. It stays as it is; to cut it anew, bring the recording back.`));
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
  // A recording of the manager's own, opened in the editor (showimport/recorded.py): only its cut is worked on here.
  function recording(show) {
    const box = node('article', ''); box.className = 'card';
    box.append(node('h3', `${show.name}, a recording`), node('small', `${show.recorded} · it is only read; what is made goes in ${show.into}`));
    if (!show.there) box.append(line('Its folder is not there: is the drive plugged in?', 'recording-warning'));
    for (const [name, why] of Object.entries(show.problems)) box.append(line(`${name}: ${why}`, 'recording-warning'));
    for (const made of show.made) box.append(madeOf(show, made));
    if (!show.made.length) box.append(line('It was not read to the end: open it again from the Recordings page.'));
    const p = node('p', ''); p.append(button('Take it off this list', async () => { if (await concert.sure(`Take ${show.name} off this list? The recording, and what was made of it, stay where they are. Edit the recording, on the Recordings page, brings it back.`)) send({ do: 'forget', show: show.id }); }, true)); box.append(p);
    return box;
  }
  function card(show) {
    if (show.recorded) return recording(show);
    const box = node('article', ''); box.className = 'card';
    box.append(node('h3', show.name), node('small', `${show.folder} · made things go in ${show.into}`));
    if (!show.there) box.append(line('Its folder is not there: is the drive plugged in?', 'recording-warning'));
    const look = button(show.parts.length ? 'Look through it again' : 'Look through it', () => send({ do: 'look', show: show.id, ...(show.parts.length ? {} : { sounds: ticks[usedBy(show)] }) }));
    if (!show.parts.length) {
      box.append(line('Not looked through yet: each camera’s files are found and lined up with the soundboard by their sound.'));
      const off = look.disabled; if (show.there && !working() && !state.live) box.append(choosing(usedBy(show), { show: show.id }, count => { look.disabled = off || !count; }));
    }
    for (const part of show.parts) box.append(partOf(show, part));
    for (const [name, why] of Object.entries(show.problems)) box.append(line(`${name}: ${why}`, 'recording-warning'));
    if (show.parts.length) {
      if (show.there) box.append(changing(show));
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
    last.append(look,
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
    const footage = button(picked ? 'Another folder…' : 'Choose the footage…', async () => { const got = await concert.browse({ title: 'Where is the footage?', text: 'Open the folder that has a folder for each camera and the soundboard’s recording in it.', start: picked?.path || null, ok: 'Use this folder', footage: true }); if (got) { picked = { into: picked?.into, ...got }; delete found[got.path]; delete ticks[got.path]; paint(); } }, true);
    if (!picked) { footage.classList.add('primary'); const p = node('p', ''); p.append(footage); box.append(p, node('small', 'A folder for each camera, its files named by the clock as the camera names them, and the soundboard’s recording. The footage is only read.')); return box; }
    const what = concert.holdsText(picked.holds), p = node('p', ''), to = node('p', 'The programmes made go in '), last = node('p', ''); p.append(node('strong', picked.path.split('/').at(-1)), node('small', ` ${what} `), footage);
    to.append(node('strong', picked.into || state.into), ' ', button('Change…', async () => { const got = await concert.browse({ title: 'Where should the programmes go?', text: 'A folder with the show’s name is made there. It takes some gigabytes for each hour.', start: picked.into || null, ok: 'Put them here' }); if (got) { picked.into = got.path; paint(); } }, true));
    const go = button('Add it and look through it', async () => { const sounds = ticks[picked.path], one = await send({ do: 'add', folder: picked.path, into: picked.into || null }); if (!one) return; picked = null; drawn = ''; if (one.id && !state.shows.find(s => s.id === one.id)?.parts.length) await send({ do: 'look', show: one.id, sounds }); else { said = 'This show is in the list already, as it was: change its recordings there, under Choose recordings.'; paint(); } }); go.classList.add('primary');
    const off = go.disabled, which = choosing(picked.path, { folder: picked.path }, count => { go.disabled = off || !count; });
    last.append(go, button('Cancel', () => { picked = null; paint(); }, true)); box.append(p, which, to, last); return box;
  }
  function paint() {
    if (!state) { panel.replaceChildren(line(said || 'Asking…', said ? 'recording-warning' : '')); return; }
    const now = JSON.stringify([state, busy, said, picked, found, Object.keys(typed).filter(k => k.endsWith(':choose') && typed[k])]), at = document.activeElement;
    // Not drawn again under somebody typing, nor when nothing changed.
    if (now === drawn || (panel.contains(at) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(at.tagName) && at.type !== 'checkbox' && !busy && !said)) return;
    drawn = now;
    const out = [line('A show filmed with other cameras and recorded at the soundboard, made into one programme: every camera is lined up with the soundboard by its sound, straightened, cut and mastered. The footage is only read.')];
    if (said) out.push(line(said, 'recording-warning'));
    if (!state.ready) out.push(line('This needs OpenCV on this computer (requirements-people.txt).', 'recording-warning'));
    if (state.live) out.push(line('A show is on: this waits until it is over.', 'recording-warning'));
    const j = job(); if (j) out.push(j);
    for (const each of [waiting(), near()]) if (each) out.push(each);
    out.push(adding(), ...state.shows.map(card));
    const on = panel.contains(at) && at.type === 'checkbox' && at.dataset.key, down = Object.fromEntries([...panel.querySelectorAll('.recordings-list')].map((l, n) => [n, l.scrollTop]));
    panel.replaceChildren(...out);
    // Somebody ticking by the keys goes on from where they were.
    panel.querySelectorAll('.recordings-list').forEach((l, n) => { l.scrollTop = down[n] || 0; });
    if (on) [...panel.querySelectorAll('input[type=checkbox]')].find(b => b.dataset.key === on)?.focus({ preventScroll: true });
  }
  async function refresh(now) {
    if (typeof part === 'undefined' || part !== '/imported-shows' || panel.hidden || document.hidden || !csrf || (busy && !now)) return;
    try { state = await api('/api/imported-shows'); } catch (error) { said = error.message; }
    paint();
  }
  document.addEventListener('concert-part', () => refresh(true));
  setInterval(refresh, 2000);
})();
