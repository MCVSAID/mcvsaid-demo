'use strict';
// AI directed editing (socialcut.py), on Recordings › PC recordings: a short social cut of a finished recording, made
// on the operator's press after the show. Every word at normal speed, the quiet stretches between fast-forwarded, the
// pictures from each camera's own file, captions at each step; a 9:16 cut beside the 16:9 one, and subtitles in an .srt.
// Uses app.js's api(), node(), editing(), part, role and csrf; nav.js's concert.sure(); timeline.js.
(() => {
  const panel = document.querySelector('#social-cuts');
  if (!panel) return;
  let state = null, busy = false, said = '', drawn = '';
  // The review open (one recording at a time): {recording, view: GET /api/social-cuts/review, draft: the review being
  // changed, all: every shot shown, not only those to check first}.
  let reviewing = null;
  let lessonsOpen = false;        // the list of corrections kept, opened by the operator (kept open as the page repaints)
  const asked = {};               // recording -> [{from, to, use|avoid}] the operator is putting together, not yet sent
  const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  const seconds = text => String(text).trim().split(':').reduce((sum, p) => sum * 60 + Number(p), 0);

  async function send(path, body) {
    busy = true; said = ''; paint();
    try { await api(path, { method: 'POST', body: JSON.stringify(body) }); } catch (error) { said = error.message; }
    busy = false; await refresh(true);
  }
  function tick(key, label, help) {
    const line = node('label', ''), box = document.createElement('input'); box.type = 'checkbox'; box.checked = !!state.settings[key]; box.disabled = busy;
    box.onchange = () => send('/api/social-cuts/settings', { [key]: box.checked });
    line.append(box, node('span', ` ${label}`));
    const wrap = node('p', ''); wrap.append(line); if (help) wrap.append(node('small', ` ${help}`));
    return wrap;
  }
  function job() {
    const j = state.job;
    if (!j) return null;
    const box = node('div', '');
    if (j.state === 'making') {
      const bar = document.createElement('progress'); bar.max = 1; bar.value = j.share || 0;
      const line = node('p', ` ${String(j.task).startsWith('pack') ? 'Working on the marketing pack' : j.task === 'songs' ? 'Finding the songs of' : j.task === 'song' ? 'Making the song' : j.task === 'previews' ? 'Making the editor’s previews of' : 'Making the social cut of'} ${j.recording}: ${j.stage}${j.detail ? ` (${j.detail})` : ''} · ${Math.round((j.share || 0) * 100)}%`); line.className = 'activity running'; line.prepend(bar);
      const stop = node('button', 'Stop'); stop.disabled = busy; stop.onclick = () => send('/api/social-cuts/stop', {});
      box.append(line, stop);
    } else if (j.state === 'made' && j.result?.task === 'previews') {
      const line = node('p', `Made the editor’s previews of ${j.recording} in ${clock(j.result.took_seconds || 0)}.`); line.className = 'activity done'; box.append(line);
    } else if (j.state === 'made' && j.result?.task === 'songs') {
      const line = node('p', j.result.found ? `Found ${j.result.found} song${j.result.found === 1 ? '' : 's'} in ${j.recording}.` : `No recording of a single song was found among the footage of ${j.recording}: type where the song begins and ends.`); line.className = 'activity done'; box.append(line);
    } else if (String(j.task).startsWith('pack')) { const line = node('p', `The marketing pack ${j.recording} ${j.state === 'made' ? 'is as far as it was asked for' : j.state === 'stopped' ? 'was stopped' : `failed: ${j.problem}`}: see Marketing packs.`); line.className = j.state === 'failed' ? 'recording-warning' : 'activity done'; box.append(line);
    } else if (j.state === 'made' && j.result?.task === 'song') {
      const line = node('p', `Made the song ${j.recording} in ${clock(j.result.took_seconds || 0)}.`); line.className = 'activity done'; box.append(line);
    } else if (j.state === 'made') {
      const r = j.result || {}, versions = Object.entries(r.versions || {}).map(([v, made]) => `${v === 'short' ? 'the short version' : 'the full version'} ${clock(made.seconds || 0)}`);
      const line = node('p', `Made the social cut of ${j.recording} in ${clock(r.took_seconds || 0)}: ${versions.join(' and ')}, from ${clock(r.programme_seconds || 0)} of the show.`); line.className = 'activity done'; box.append(line);
    } else { const line = node('p', `The social cut of ${j.recording} ${j.state === 'stopped' ? 'was stopped' : 'failed'}: ${j.problem}`); line.className = 'recording-warning'; box.append(line); }
    return box;
  }
  function rulesFor(recording) {
    const list = asked[recording.recording] || (asked[recording.recording] = []);
    const box = node('details', ''); box.append(node('summary', `Cameras${list.length ? ` (${list.length} asked)` : ''}`));
    box.open = list.length > 0;
    box.append(node('small', 'The editor shows what the programme showed, and where the model is set up it looks at each long shot from every camera and takes a clearly better one. Ask for a camera, or against one, over a stretch of the show (minutes:seconds into the recording):'));
    for (const [n, rule] of list.entries()) {
      const line = node('p', `${rule.use ? 'Show' : 'No'} ${rule.use || rule.avoid} from ${clock(rule.from)} to ${clock(rule.to)} `);
      const drop = node('button', 'Remove'); drop.onclick = () => { list.splice(n, 1); drawn = ''; paint(); }; line.append(drop); box.append(line);
    }
    const kind = document.createElement('select'); kind.setAttribute('aria-label', 'Show or avoid');
    for (const [v, text] of [['use', 'Show'], ['avoid', 'No']]) { const o = node('option', text); o.value = v; kind.append(o); }
    const camera = document.createElement('select'); camera.setAttribute('aria-label', 'Camera');
    for (const name of recording.cameras) { const o = node('option', name); o.value = name; camera.append(o); }
    const from = document.createElement('input'), to = document.createElement('input');
    for (const [input, label] of [[from, 'From'], [to, 'To']]) { input.size = 6; input.placeholder = label === 'From' ? '21:14' : '22:51'; input.setAttribute('aria-label', label); }
    const add = node('button', 'Add');
    add.onclick = () => {
      const a = seconds(from.value), b = seconds(to.value);
      if (!(a >= 0 && b > a)) { said = 'Give the stretch as minutes:seconds, the end after the start.'; paint(); return; }
      list.push({ from: a, to: b, [kind.value]: camera.value }); said = ''; drawn = ''; paint();
    };
    const line = node('p', ''); line.append(kind, camera, node('span', ' from '), from, node('span', ' to '), to, add); box.append(line);
    return box;
  }
  // -- the editor: the operator reviews the cut and edits it, in a window of its own laid out as an editing program's is:
  // a media bin, a source monitor (a camera's own file, with in and out points), a program monitor (the edit as it
  // stands, or a cut as it was made) and a timeline of stacked tracks: V3 and V2 for clips of the operator's own over
  // V1, the cut's own camera at each moment; A1 the programme's sound, A2 the sound of clips that bring theirs. What is
  // changed is kept beside the recording and used by every cut of it from now on.
  const stillUrl = (recording, camera, at) => window.concertDemo?.still?.(camera)
    || `/api/social-cuts/still?recording=${encodeURIComponent(recording)}&camera=${encodeURIComponent(camera)}&at=${at.toFixed(1)}`;
  const mediaUrl = file => `/api/social-cuts/media?recording=${encodeURIComponent(reviewing.recording)}&file=${encodeURIComponent(file)}`;
  const media = () => reviewing.view.media || { programme: {}, cameras: [], cuts: [] };
  const clipLength = c => c.to - c.from;
  // A camera's file part with a preview at show second t, and where t is in it (and back).
  const partAt = (name, t) => (media().cameras.find(c => c.name === name)?.parts || []).find(p => t >= p.starts && t < p.starts + p.seconds * p.pace) || null;
  const into = (p, t) => (t - p.starts) / p.pace + p.lag;
  const outOf = (p, x) => (x - p.lag) * p.pace + p.starts;
  const level = track => { const a = reviewing.draft.audio[track]; return a.mute ? 0 : Math.min(1, 10 ** (a.gain_db / 20)); };
  let ed = null;                  // the editor's window and what plays in it, while it is open

  async function openReview(recording) {
    busy = true; said = ''; paint();
    try {
      const view = await api(`/api/social-cuts/review?recording=${encodeURIComponent(recording)}`);
      view.review.must_say ||= [];
      reviewing = { recording, view, draft: JSON.parse(JSON.stringify(view.review)), undone: [], done: [], all: false, playhead: view.shots[0]?.from || 0, clip: null,
        source: { name: view.cameras[0] || null, in: null, out: null, sound: false }, kept: JSON.stringify(view.review), last: JSON.stringify(view.review) };
      openEditor();
    } catch (error) { said = error.message; }
    busy = false; drawn = ''; paint();
  }
  async function saveReview(again) {
    const { recording, draft } = reviewing, sent = JSON.stringify(draft);
    busy = true; said = ''; ed && (ed.said.textContent = 'Keeping…');
    try {
      const back = await api('/api/social-cuts/review', { method: 'POST', body: JSON.stringify({ recording, review: draft }) });
      if (reviewing) reviewing.kept = sent;
      const learned = back?.learned?.added ? ` ${back.learned.added} correction${back.learned.added === 1 ? '' : 's'} of the cut’s shots kept for later cuts to learn from.` : '';
      if (again) { await api('/api/social-cuts', { method: 'POST', body: JSON.stringify({ recording }) }); closeEditor(); }
      else if (ed) ed.said.textContent = `Kept: the next cut of this recording uses it.${learned}`;
    } catch (error) { if (ed) ed.said.textContent = error.message; else said = error.message; }
    busy = false; drawn = ''; await refresh(true);
  }
  async function closeEditor(ask) {
    if (ask && reviewing && JSON.stringify(reviewing.draft) !== reviewing.kept && !await concert.sure('Close the editor without keeping your changes?', { ok: 'Close' })) return;
    if (ed) { cancelAnimationFrame(ed.frame); ed.root.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); ed.root.remove(); document.removeEventListener('keydown', ed.keys); }
    ed = null; reviewing = null; document.body.classList.remove('nle-open'); drawn = ''; paint();
  }
  const redraw = () => { noted(); if (ed) renderEditor(); else { drawn = ''; paint(); } };
  // Every change to the draft is one step to undo: the draft as it was before it, kept as text.
  function noted() {
    if (!reviewing) return;
    const now = JSON.stringify(reviewing.draft); if (now === reviewing.last) return;
    reviewing.done.push(reviewing.last); if (reviewing.done.length > 200) reviewing.done.shift();
    reviewing.undone = []; reviewing.last = now; undoable();
  }
  function undoable() { if (ed) { ed.undo.disabled = !reviewing.done.length; ed.redo.disabled = !reviewing.undone.length; } }
  function stepBack(from, onto) {
    noted(); if (!reviewing[from].length) return;
    reviewing[onto].push(reviewing.last); reviewing.last = reviewing[from].pop(); reviewing.draft = JSON.parse(reviewing.last);
    reviewing.clip = null; reviewing.select = null; undoable(); renderEditor();
  }
  const undo = () => stepBack('done', 'undone'), redo = () => stepBack('undone', 'done');

  function openEditor() {
    if (ed) closeEditor();
    const root = node('div', ''); root.className = 'nle'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', `Editing the social cut of ${reviewing.recording}`);
    const head = node('header', ''); head.className = 'nle-head';
    const keep = node('button', 'Keep'), again = node('button', 'Keep and make the cut again'), close = node('button', 'Close');
    keep.onclick = () => saveReview(false); again.onclick = () => saveReview(true); close.onclick = () => closeEditor(true);
    const saidLine = node('span', ''); saidLine.className = 'nle-said';
    const back = node('button', 'Undo'), forth = node('button', 'Redo'); back.onclick = undo; forth.onclick = redo; back.title = '⌘Z'; forth.title = '⇧⌘Z'; back.disabled = forth.disabled = true;
    head.append(node('strong', `Editing the social cut of ${reviewing.recording}`), saidLine, back, forth, keep, again, close);
    // A workspace that fills the window and never scrolls as a whole (2026-12-06, the owner: "cumbersome jumping down
    // the whole page and losing the timeline"): beside the monitors a panel of tabs (the media bin, what to check, the
    // shots, the short version, the words) that scrolls within itself; the timeline below, always in view.
    const main = node('div', ''); main.className = 'nle-main';
    const side = node('section', ''); side.className = 'nle-side';
    const tabs = node('nav', ''); tabs.className = 'nle-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'What the side panel shows');
    const panel = node('div', ''); panel.className = 'nle-panel'; panel.setAttribute('role', 'tabpanel');
    side.append(tabs, panel);
    const bin = node('div', ''); bin.className = 'nle-bin';
    const source = node('section', ''); source.className = 'nle-monitor';
    const program = node('section', ''); program.className = 'nle-monitor';
    main.append(side, source, program);
    const timelineBox = node('section', ''); timelineBox.className = 'nle-timeline';
    root.append(head, main, timelineBox);
    document.body.append(root); document.body.classList.add('nle-open');
    reviewing.tab = reviewing.tab || 'check';
    ed = { root, bin, source, program, timelineBox, tabs, panel, said: saidLine, again, undo: back, redo: forth, cams: {}, frame: 0, playing: false, mode: 'edit' };
    timelineBox.addEventListener('pointerup', () => buildBin());       // its pictures are of the playhead, let go of
    ed.line = shared(); ed.peek = node('div', ''); ed.peek.className = 'social-peek'; ed.peek.hidden = true; root.append(ed.peek);
    ed.keys = keys; document.addEventListener('keydown', keys);
    buildProgram(); buildSource(); renderEditor();
  }
  function renderEditor() {
    if (!ed) return;
    ed.again.disabled = busy || state.live || state.job?.state === 'making';
    buildBin();
    timeline();
    renderSide();
    showSourceMarks(); sync();
  }
  // The side panel: its tabs, and the one open (where it was scrolled kept while the same tab is redrawn).
  function renderSide() {
    const v = reviewing.view, tab = reviewing.tab;
    const tabs = [['media', 'Media'], ['check', `To check (${v.flags.length})`], ['shots', `Shots (${v.shots.length})`]];
    if (v.lines.length && (v.covers.length || v.lines.some(l => l.kept))) tabs.push(['short', 'Short version']);
    if ((v.fast_forwards.full || v.fast_forwards.short || []).length || (!v.show_overlay && v.captions.length)) tabs.push(['words', 'Words']);
    ed.tabs.replaceChildren(...tabs.map(([id, label]) => {
      const b = node('button', label); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(id === tab));
      b.onclick = () => { reviewing.tab = id; ed.panelTab = null; renderSide(); };
      return b;
    }));
    const kept = ed.panelTab === tab ? ed.panel.scrollTop : 0;
    ed.panel.replaceChildren(tab === 'media' ? ed.bin : inspector(tab));
    ed.panelTab = tab;
    if (!reviewing.focus && reviewing.flagFocus == null) ed.panel.scrollTop = kept;
  }
  // Keys, as editing programs have them: space plays the edit, I and O mark the source's in and out, the arrows step
  // (a second, ten with shift), Delete takes the chosen clip out, ⌘Z undoes and ⇧⌘Z redoes.
  function keys(event) {
    if (!ed || event.target.closest?.('input, select, textarea') || document.querySelector('dialog[open]')) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === ' ' && event.target.closest?.('video, button')) return;          // the source's own player, or a button pressed
    const k = event.key;
    if (k === ' ') { event.preventDefault(); playPause(); }
    else if (k === 'i' || k === 'I') { markSource('in'); }
    else if (k === 'o' || k === 'O') { markSource('out'); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') { event.preventDefault(); seek(reviewing.playhead + (k === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 10 : 1)); }
    else if ((k === 'Delete' || k === 'Backspace') && reviewing.clip !== null) { event.preventDefault(); reviewing.draft.clips.splice(reviewing.clip, 1); reviewing.clip = null; redraw(); }
    else if (k === 'Escape') { reviewing.clip = null; reviewing.select = null; redraw(); }
  }

  // -- the media bin ----------------------------------------------------------------------------------------------------
  function buildBin() {
    const m = media(), v = reviewing.view, box = ed.bin;
    // Built again only when something it shows has changed (the page asks for the job every few seconds).
    const key = JSON.stringify([reviewing.source.name, ed.mode, Math.round(reviewing.playhead), state.job?.state, state.job?.task, Math.round((state.job?.share || 0) * 100), busy, state.live,
      m.programme.preview, !!m.programme.wave, m.cameras.map(c => c.parts.map(p => p.preview))]);
    if (key === ed.binKey) return;
    ed.binKey = key;
    const list = node('div', ''); list.className = 'nle-items';
    const entry = (label, detail, picture, onclick, pressed) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'nle-item'; b.setAttribute('aria-pressed', String(!!pressed));
      if (picture) { const img = document.createElement('img'); img.alt = ''; img.width = 96; img.height = 54; img.loading = 'lazy'; img.src = picture; img.onerror = () => img.remove(); b.append(img); }
      const words = node('span', ''); words.append(node('strong', label), node('small', detail)); b.append(words); b.onclick = onclick; list.append(b);
    };
    entry('Programme', `${clock(m.programme.seconds || 0)} · as it went out${m.programme.preview ? '' : ' · no preview yet'}`, null, () => loadSource('programme'), reviewing.source.name === 'programme');
    for (const camera of v.cameras) {
      const parts = m.cameras.find(c => c.name === camera)?.parts || [];
      entry(camera, `${parts.length ? `its own file${parts.length > 1 ? `, ${parts.length} parts` : ''}${parts.some(p => p.preview) ? '' : ' · no preview yet'}` : 'no file'}`,
        stillUrl(v.recording, camera, Math.max(0, reviewing.playhead)), () => loadSource(camera), reviewing.source.name === camera);
    }
    for (const cut of m.cuts) entry(`${cut.version === 'short' ? 'Short' : 'Full'} version ${cut.shape === 'tall' ? '9:16' : '16:9'}`, `${clock(cut.seconds || 0)} · as made`, null,
      () => { ed.mode = `${cut.version}:${cut.shape}`; buildProgram(); }, ed.mode === `${cut.version}:${cut.shape}`);
    const parts = [node('h4', 'Media')];
    const unseen = !m.programme.preview || m.cameras.some(c => c.parts.some(p => !p.preview)), missing = !window.concertDemo && (unseen || !m.programme.wave);
    if (window.concertDemo) parts.push(node('small', 'In the demo the monitors show still pictures.'));
    else if (state.job?.state === 'making' && state.job.recording === reviewing.recording) parts.push(node('small', `Making ${state.job.task === 'previews' ? 'the previews' : 'the cut'}: ${Math.round((state.job.share || 0) * 100)}%`));
    else if (missing) {
      const make = node('button', unseen ? 'Make the previews' : 'Make the waveform'); make.disabled = busy || state.live || state.job?.state === 'making';
      make.title = unseen ? 'Small copies of the programme and each camera file, for the monitors, and the sound’s waveform: made at low priority, never during a show.' : 'The programme’s sound drawn on A1: made at low priority, never during a show.';
      make.onclick = async () => { try { await api('/api/social-cuts/previews', { method: 'POST', body: JSON.stringify({ recording: reviewing.recording }) }); reviewing.awaitingPreviews = true; } catch (error) { ed.said.textContent = error.message; } refresh(true); };
      const line = node('p', unseen ? 'The monitors play small copies of each file, not made yet. ' : 'The sound’s waveform for the timeline is not made yet. '); line.append(make); parts.push(line);
    }
    parts.push(list);
    box.replaceChildren(...parts);
  }

  // -- the source monitor: a camera's own file, its in and out points, and onto the timeline ------------------------------
  function buildSource() {
    const box = ed.source;
    const video = document.createElement('video'); video.className = 'nle-video'; video.preload = 'auto'; video.playsInline = true; video.controls = true;
    const still = document.createElement('img'); still.className = 'nle-video'; still.alt = ''; still.hidden = true;
    const screen = node('div', ''); screen.className = 'nle-screen'; screen.append(video, still);
    blank(still, screen);
    const title = node('h4', 'Source'), time = node('span', ''); time.className = 'nle-time';
    const marks = node('div', ''); marks.className = 'nle-marks';
    const markIn = node('button', 'Mark in (I)'), markOut = node('button', 'Mark out (O)'), toPlayhead = node('button', 'Go to the playhead');
    markIn.onclick = () => markSource('in'); markOut.onclick = () => markSource('out'); toPlayhead.onclick = () => loadSource(reviewing.source.name, reviewing.playhead);
    const sound = document.createElement('input'); sound.type = 'checkbox'; sound.checked = reviewing.source.sound; sound.onchange = () => { reviewing.source.sound = sound.checked; };
    const soundLabel = node('label', ''); soundLabel.append(sound, node('span', ' with its sound (A2)'));
    const put = (track, inSync) => {
      const s = reviewing.source; if (!s.name || s.name === 'programme') return;
      const from = s.in ?? sourceTime(), to = s.out && s.out > from ? s.out : from + 5;
      place({ track, camera: s.name, at: inSync ? from : reviewing.playhead, from, to, sound: s.sound });
    };
    const v2 = node('button', 'Put on V2 at the playhead'), v3 = node('button', 'On V3'), sync2 = node('button', 'On V2 at its own time');
    v2.onclick = () => put(2, false); v3.onclick = () => put(3, false); sync2.onclick = () => put(2, true);
    v2.title = 'Overwrites what V2 has there, from the playhead on'; sync2.title = 'Placed at the moment it was filmed, so it plays in time with the programme’s sound';
    // Dragged from the monitor onto V2 or V3, where it is dropped.
    const grab = node('span', '⠿ Drag to the timeline'); grab.className = 'nle-grab'; grab.draggable = true;
    grab.ondragstart = event => { event.dataTransfer.setData('text/plain', 'social-clip'); event.dataTransfer.effectAllowed = 'copy'; };
    const buttons = node('div', ''); buttons.className = 'nle-buttons'; buttons.append(markIn, markOut, toPlayhead, soundLabel, v2, v3, sync2, grab);
    box.replaceChildren(title, screen, time, marks, buttons);
    Object.assign(ed, { sourceVideo: video, sourceStill: still, sourceTitle: title, sourceTime: time, sourceMarks: marks, sourceButtons: [v2, v3, sync2, grab, markIn, markOut] });
    video.addEventListener('timeupdate', showSourceMarks);
    loadSource(reviewing.source.name, reviewing.playhead);
  }
  // The source's show time: for a camera, where in the show the moment on its monitor was.
  function sourceTime() {
    const s = reviewing.source, video = ed.sourceVideo;
    if (!s.name) return 0;
    if (ed.sourceStill.hidden === false || !video.dataset.src) return s.at ?? reviewing.playhead;
    return s.name === 'programme' ? video.currentTime : outOf(s.part, video.currentTime);
  }
  function loadSource(name, at = reviewing.playhead) {
    const s = reviewing.source;
    if (s.name !== name) Object.assign(s, { in: null, out: null });
    s.name = name; s.at = at;
    const video = ed.sourceVideo, still = ed.sourceStill;
    const file = name === 'programme' ? media().programme.preview : partAt(name, at)?.preview;
    s.part = name === 'programme' ? null : partAt(name, at);
    ed.sourceTitle.textContent = `Source: ${name === 'programme' ? 'the programme' : name}`;
    for (const b of ed.sourceButtons) b.disabled = name === 'programme';
    if (file && !window.concertDemo) {
      still.hidden = true; video.hidden = false; delete still.parentNode.dataset.empty;
      const src = mediaUrl(file);
      const go = () => { video.currentTime = name === 'programme' ? at : Math.max(0, into(s.part, at)); };
      if (video.dataset.src !== src) { video.dataset.src = src; video.src = src; video.addEventListener('loadedmetadata', go, { once: true }); } else go();
    } else {
      video.pause(); video.hidden = true; delete video.dataset.src; still.hidden = false;
      if (name && name !== 'programme') still.src = stillUrl(reviewing.recording, name, Math.max(0, at)); else still.removeAttribute('src');
    }
    if (ed.bin) buildBin();
    showSourceMarks();
  }
  function markSource(which) {
    const s = reviewing.source; if (!s.name || s.name === 'programme') return;
    s[which] = Math.round(sourceTime() * 10) / 10;
    if (s.in !== null && s.out !== null && s.out <= s.in) s[which === 'in' ? 'out' : 'in'] = null;
    showSourceMarks();
  }
  function showSourceMarks() {
    if (!ed?.sourceTime) return;
    const s = reviewing.source;
    ed.sourceTime.textContent = s.name ? `${clock(Math.max(0, sourceTime()))} of the show` : '';
    ed.sourceMarks.textContent = s.name === 'programme' ? 'The programme plays on A1 and shows on V1 where a camera has no file: clips come from the cameras.'
      : `In ${s.in !== null ? clock(s.in) : '—'} · Out ${s.out !== null ? clock(s.out) : '—'}${s.in !== null && s.out !== null ? ` · ${(s.out - s.in).toFixed(1)} s` : ''}`;
  }
  // A clip put on a track overwrites what that track had there.
  // What a track has between a and b taken out (a clip across an edge trimmed, one across both split).
  function clear(track, a, b) {
    const d = reviewing.draft, kept = [];
    for (const other of d.clips) {
      const x = other.at, y = other.at + clipLength(other);
      if (other.track !== track || y <= a || x >= b) { kept.push(other); continue; }
      if (x < a) kept.push({ ...other, to: other.from + (a - x) });
      if (y > b) kept.push({ ...other, at: b, from: other.from + (b - x) });
    }
    d.clips = kept.filter(c => clipLength(c) >= 0.2).sort((p, q) => p.track - q.track || p.at - q.at);
  }
  function place(clip) {
    const d = reviewing.draft, round = n => Math.round(n * 1000) / 1000;
    clear(clip.track, clip.at, clip.at + clipLength(clip));
    d.clips = [...d.clips, { ...clip, at: round(clip.at), from: round(clip.from), to: round(clip.to) }].sort((p, q) => p.track - q.track || p.at - q.at);
    reviewing.clip = d.clips.findIndex(c => c.track === clip.track && Math.abs(c.at - clip.at) < 0.01);
    redraw();
  }

  // -- the program monitor: the edit as it stands, played from the previews; or a cut as it was made --------------------
  // What shows at show second t: the highest clip there, else V1 (your camera for a stretch, else the shot's).
  function clipAt(t) {
    for (const track of [3, 2]) { const c = reviewing.draft.clips.find(c => c.track === track && t >= c.at && t < c.at + clipLength(c)); if (c) return c; }
    return null;
  }
  function v1At(t) {
    const rules = reviewing.draft.cameras.filter(r => r.use && t >= r.from && t < r.to);
    if (rules.length) return [rules[rules.length - 1].use];
    const shot = reviewing.view.shots.find(s => t >= s.from && t < s.to);
    if (!shot) return [];
    return chosenFor(shot) ? [chosenFor(shot)] : shot.shown.filter(n => n !== 'programme');
  }
  function pictureAt(t) { const c = clipAt(t); return c ? { cameras: [c.camera], t: t - c.at + c.from, clip: c } : { cameras: v1At(t), t, clip: null }; }

  function buildProgram() {
    const box = ed.program, m = media();
    cancelAnimationFrame(ed.frame); ed.playing = false;
    Object.values(ed.cams).forEach(v => v.pause()); ed.cams = {};
    const title = node('h4', 'Program');
    const mode = document.createElement('select'); mode.setAttribute('aria-label', 'What the program monitor shows');
    for (const [value, text] of [['edit', 'The edit, at the show’s time'], ...m.cuts.map(c => [`${c.version}:${c.shape}`, `The ${c.version} version ${c.shape === 'tall' ? '9:16' : '16:9'} as made`])]) {
      const o = node('option', text); o.value = value; mode.append(o);
    }
    mode.value = ed.mode; mode.onchange = () => { ed.mode = mode.value; buildProgram(); buildBin(); };
    title.append(node('span', ' '), mode);
    const screen = node('div', ''); screen.className = 'nle-screen';
    if (ed.mode !== 'edit') {
      const [version, shape] = ed.mode.split(':');
      const video = document.createElement('video'); video.className = 'nle-video'; video.controls = true; video.preload = 'metadata';
      if (!window.concertDemo) video.src = `/api/social-cuts/video?recording=${encodeURIComponent(reviewing.recording)}&version=${version}&shape=${shape}`;
      screen.append(video);
      box.replaceChildren(title, screen, node('small', window.concertDemo ? 'In the demo there is no video to watch.' : 'The cut as it was last made: fast-forwards, badges and the show’s overlay in it. Your changes show here once it is made again.'));
      ed.master = null; return;
    }
    // The programme's preview is the clock and A1; each camera's preview is laid over it where it shows.
    const master = document.createElement('video'); master.className = 'nle-video'; master.preload = 'auto'; master.playsInline = true;
    if (m.programme.preview && !window.concertDemo) master.src = mediaUrl(m.programme.preview);
    master.addEventListener('loadedmetadata', () => { master.currentTime = reviewing.playhead; sync(); }, { once: true });
    master.addEventListener('seeked', sync); master.addEventListener('pause', () => { ed.playing = false; sync(); });
    const still = document.createElement('img'); still.className = 'nle-video nle-still'; still.alt = ''; still.hidden = true;
    screen.append(master, still); blank(still, screen);
    const time = node('span', ''); time.className = 'nle-time';
    const play = node('button', '▶ Play (space)'); play.onclick = playPause; play.disabled = !master.src;
    const back = node('button', '−5 s'), on = node('button', '+5 s');
    back.onclick = () => seek(reviewing.playhead - 5); on.onclick = () => seek(reviewing.playhead + 5);
    const buttons = node('div', ''); buttons.className = 'nle-buttons'; buttons.append(play, back, on, time);
    const showing = node('small', ''); showing.className = 'nle-showing';
    box.replaceChildren(title, screen, buttons, showing);
    Object.assign(ed, { master, screen, still, programTime: time, playButton: play, showing });
    sync();
  }
  // A picture that cannot be had (no file at that moment, or none in the demo): the screen says so instead.
  function blank(img, screen) {
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; screen.dataset.empty = 'No picture of that moment'; });
    img.addEventListener('load', () => { img.style.visibility = ''; delete screen.dataset.empty; });
  }
  function camVideo(name) {
    if (!ed.cams[name]) {
      const video = document.createElement('video'); video.className = 'nle-video nle-cam'; video.preload = 'auto'; video.playsInline = true; video.muted = true; video.hidden = true;
      ed.screen.append(video); ed.cams[name] = video;
    }
    return ed.cams[name];
  }
  // Play starts the sound only once the pictures it needs are ready at the right moment: a camera seeking after the
  // sound has begun is seen late (2026-12-06, the owner: "the audio is not lining up in the editor playback").
  async function playPause() {
    if (!ed?.master?.src) return;
    if (!ed.master.paused || ed.starting) { ed.starting = false; ed.master.pause(); return; }
    ed.starting = true; ed.playing = false; sync();
    const t = reviewing.playhead, want = pictureAt(t);
    const ready = video => new Promise(resolve => {
      const done = () => resolve();
      if (video.readyState >= 3 && !video.seeking) return done();
      video.addEventListener('canplay', done, { once: true }); video.addEventListener('seeked', done, { once: true }); setTimeout(done, 2000);
    });
    await Promise.all([ed.master, ...want.cameras.map(name => ed.cams[name]).filter(Boolean)].map(ready));
    if (!ed?.starting) return;
    ed.starting = false; ed.playing = true;
    ed.master.play().catch(() => { ed.playing = false; }); loop();
  }
  // "Play it" beside a shot or a thing to check: the program monitor brought into view, the edit at the show's time,
  // and played from there (2026-12-06, the owner: pressing it "doesn't do anything": it only moved the playhead, with
  // the monitor scrolled out of sight above).
  async function playFrom(t) {
    if (!ed) return;
    if (ed.mode !== 'edit') { ed.mode = 'edit'; buildProgram(); buildBin(); }
    if (ed.master && !ed.master.paused) ed.master.pause();
    seek(t);
    ed.program.scrollIntoView({ block: 'start', behavior: 'smooth' });
    if (ed.master?.src) {
      if (ed.master.seeking) await new Promise(resolve => { ed.master.addEventListener('seeked', resolve, { once: true }); setTimeout(resolve, 2000); });
      if (ed.master.paused && !ed.starting) playPause();
    }
  }
  function loop() { cancelAnimationFrame(ed.frame); if (!ed.playing) return; sync(); ed.frame = requestAnimationFrame(loop); }
  function seek(t) {
    const end = media().programme.seconds || reviewing.view.shots.at(-1)?.to || t;
    reviewing.playhead = Math.max(0, Math.min(end, t));
    if (ed?.master?.src) ed.master.currentTime = reviewing.playhead;
    sync();
  }
  // The program monitor brought to the playhead: the right camera's preview shown at the right moment, the others
  // stopped; A1 and A2 at their levels.
  function sync() {
    if (!ed || ed.mode !== 'edit' || !ed.master) return;
    const master = ed.master;
    if (master.src && !master.seeking && master.readyState >= 1) reviewing.playhead = master.currentTime;
    const t = reviewing.playhead, want = pictureAt(t), playing = ed.playing && !master.paused;
    master.muted = reviewing.draft.audio.programme.mute; master.volume = level('programme');
    let shown = 0;
    // Every camera's preview is kept at its moment, the ones not shown too (hidden), so a cut to one is in step at once.
    // Each is steered: nudged a little faster or slower to stay within a frame of the sound, put back by a seek only
    // when far out (it measured 70 ms behind with the old 0.3 s leeway, never put right).
    const steer = (video, target) => {
      if (video.readyState < 1) return;
      const behind = target - video.currentTime;
      if (!playing) { video.playbackRate = 1; if (Math.abs(behind) > 0.02) video.currentTime = target; if (!video.paused) video.pause(); return; }
      if (Math.abs(behind) > 0.5 || (video.paused && Math.abs(behind) > 0.1)) { video.currentTime = target; video.playbackRate = 1; }
      else video.playbackRate = Math.abs(behind) < 0.015 ? 1 : Math.max(0.8, Math.min(1.25, 1 + behind * 2));
      if (video.paused) video.play().catch(() => {});
    };
    for (const camera of media().cameras) {
      if (window.concertDemo || want.cameras.includes(camera.name)) continue;
      const part = partAt(camera.name, t);
      if (!part?.preview) { if (ed.cams[camera.name]) { ed.cams[camera.name].hidden = true; ed.cams[camera.name].pause(); } continue; }
      const video = camVideo(camera.name), src = mediaUrl(part.preview);
      if (video.dataset.src !== src) { video.dataset.src = src; video.src = src; }
      video.hidden = true; video.muted = true;
      if (playing) steer(video, into(part, t)); else if (!video.paused) video.pause();
    }
    want.cameras.forEach((name, k) => {
      const part = partAt(name, want.t);
      if (!part?.preview || window.concertDemo) return;
      const video = camVideo(name), src = mediaUrl(part.preview);
      if (video.dataset.src !== src) { video.dataset.src = src; video.src = src; }
      steer(video, into(part, want.t));
      video.hidden = false; shown++;
      video.style.left = want.cameras.length > 1 ? `${k * 50}%` : '0'; video.style.width = want.cameras.length > 1 ? '50%' : '100%';
      const sound = want.clip?.sound;
      video.muted = !sound; video.volume = sound ? level('clips') : 0;
    });
    // No preview for it (the demo, or not made yet): its still picture, while stopped.
    const stillWanted = !shown && want.cameras.length && !playing;
    ed.still.hidden = !stillWanted; if (!stillWanted) delete ed.screen.dataset.empty;
    if (stillWanted) { const url = stillUrl(reviewing.recording, want.cameras[0], Math.max(0, want.t)); if (ed.still.dataset.url !== url) { ed.still.dataset.url = url; ed.still.src = url; } }
    master.style.visibility = shown || stillWanted ? 'hidden' : 'visible';
    ed.programTime.textContent = `${clock(t)} of ${clock(media().programme.seconds || 0)}`;
    ed.playButton.textContent = playing ? '❚❚ Pause (space)' : '▶ Play (space)';
    ed.showing.textContent = want.cameras.length ? `${want.clip ? `V${want.clip.track}` : 'V1'}: ${want.cameras.join(' + ')}${want.clip && Math.abs(want.t - t) > 0.05 ? ` (its ${clock(want.t)})` : ''}`
      + `${want.clip?.sound ? ' · A2: its sound' : ''}${reviewing.draft.audio.programme.mute ? ' · A1 muted' : ''}` : 'V1: the programme';
    ed.line.at(t, playing);
  }

  // -- the review's own parts: a shot's cameras, chosen ----------------------------------------------------------------
  function chosenFor(shot) {
    const rule = reviewing.draft.cameras.find(r => r.use && Math.abs(r.from - shot.from) < 0.05 && Math.abs(r.to - shot.to) < 0.05);
    return rule ? rule.use : null;
  }
  function choose(shot, camera) {
    const d = reviewing.draft;
    d.cameras = d.cameras.filter(r => !(Math.abs(r.from - shot.from) < 0.05 && Math.abs(r.to - shot.to) < 0.05));
    if (camera) d.cameras.push({ from: shot.from, to: shot.to, use: camera });
    redraw();
  }
  function shotCard(shot, flag) {
    const v = reviewing.view, box = node('div', ''); box.className = 'social-shot';
    const chosen = chosenFor(shot), shown = chosen || shot.shown.join(' + ');
    const head = node('p', `${clock(shot.from)}–${clock(shot.to)} · ${chosen ? `${chosen}, as you chose` : `${shown}${shot.why && !flag ? ` (${shot.why})` : ''}`}`);
    if (flag) { head.className = 'recording-warning'; head.append(node('small', ` · ${flag.say}`)); }
    const go = node('button', 'Play it'); go.onclick = () => playFrom(shot.from); head.append(node('span', ' '), go);
    box.append(head);
    const row = node('div', ''); row.className = 'social-stills';
    const at = (shot.from + shot.to) / 2;
    for (const camera of v.cameras) {
      const pick = document.createElement('button'); pick.type = 'button'; pick.className = 'social-still';
      pick.setAttribute('aria-pressed', String(camera === (chosen || shot.shown[0])));
      pick.title = `Show ${camera} for ${clock(shot.from)}–${clock(shot.to)}`;
      const img = document.createElement('img'); img.loading = 'lazy'; img.alt = camera; img.width = 192; img.height = 108; img.src = stillUrl(v.recording, camera, at);
      img.onerror = () => img.replaceWith(node('span', `${camera} (no picture)`));
      const rated = shot.ratings?.[camera];
      pick.append(img, node('small', `${camera}${rated !== undefined ? ` · model ${rated}` : ''}`));
      pick.onclick = () => choose(shot, camera);
      row.append(pick);
    }
    box.append(row);
    if (chosen) { const undo = node('button', 'Leave it to the editor'); undo.onclick = () => choose(shot, null); box.append(undo); }
    return box;
  }

  // -- the timeline: stacked tracks over the whole show, on the timeline every editor shares (timeline.js) ---------------
  const COLOURS = ['#5fb4ee', '#f2c14e', '#7fc8a9', '#e58a8a', '#b39ddb', '#ffab70'];
  const colour = name => COLOURS[Math.max(0, reviewing.view.cameras.indexOf(name)) % COLOURS.length];
  function shared() {
    return concert.timeline({ seek: t => { seek(t); }, pick: pressed, edge: moveEdge, carry: carried, stretch: (from, to) => { reviewing.select = { from, to }; reviewing.clip = null; redraw(); },
      rest: (t, x) => { if (t === null) ed.peek.hidden = true; else peekAt(ed.peek, Math.round(t), x); } });
  }
  // A press, not a drag: the playhead there, and a clip chosen, or a shot's cameras or what to check shown beside it.
  function pressed(row, item, t) {
    const d = reviewing.draft;
    if (item?.carry) { reviewing.clip = item.clip; seek(d.clips[item.clip].at); redraw(); return; }
    reviewing.clip = null; seek(t);
    if (item?.shot !== undefined) { reviewing.all = true; reviewing.focus = reviewing.view.shots[item.shot].from; reviewing.tab = 'shots'; }
    if (item?.flag !== undefined) { reviewing.flagFocus = item.flag; reviewing.tab = 'check'; }
    redraw();
  }
  // A clip let go of somewhere else, or trimmed: what it covers there is overwritten.
  function carried(row, item, { row: onto, from, to, edge }) {
    const d = reviewing.draft, clip = { ...d.clips[item.clip] };
    if (edge === 'start') { clip.from += from - clip.at; clip.at = from; } else if (edge === 'end') clip.to = clip.from + to - from; else { clip.at = from; clip.track = onto.takes; }
    d.clips.splice(item.clip, 1); place(clip);
  }
  function timeline() {
    const { view: v, draft: d } = reviewing, shots = v.shots, fast = v.fast_forwards || {}, m = media();
    const spans = [...shots.map(s => [s.from, s.to]), ...Object.values(fast).flat().map(f => [f.from, f.to]), ...v.lines.map(l => [l.from, l.to])];
    if (!spans.length) { ed.timelineBox.replaceChildren(); return; }
    const first = Math.min(...spans.map(s => s[0])), last = Math.max(...spans.map(s => s[1]), ...d.clips.map(c => c.at + clipLength(c)));
    const span = s => `${clock(s.from)}–${clock(s.to)}`, rows = [];
    if (v.steps?.length) rows.push({ key: 'steps', label: 'Steps', items: v.steps.filter(s => s.at >= first && s.at <= last).map(s => ({ from: s.at, to: s.at, text: String(s.number), title: `${clock(s.at)} step ${s.number}: ${s.text}` })) });
    // V3 and V2: the operator's clips, the higher over the lower.
    for (const track of [3, 2]) rows.push({ key: `v${track}`, label: `V${track}`, look: 'clips', takes: track, drop: (event, t) => {
      if (event.dataTransfer.getData('text/plain') !== 'social-clip') return;
      const s = reviewing.source; if (!s.name || s.name === 'programme') return;
      const from = s.in ?? sourceTime(), to = s.out && s.out > from ? s.out : from + 5;
      place({ track, camera: s.name, at: t, from, to, sound: s.sound });
    }, items: d.clips.flatMap((clip, n) => {
      if (clip.track !== track) return [];
      const inSync = Math.abs(clip.at - clip.from) < 0.02;
      return [{ from: clip.at, to: clip.at + clipLength(clip), clip: n, carry: { least: 0.2, first: clip.at - clip.from }, colours: [colour(clip.camera)], state: reviewing.clip === n ? 'picked' : '', text: `${clip.camera}${inSync ? '' : ` ${clock(clip.from)}`}`,
        title: `V${track}: ${clip.camera} ${span(clip)}${inSync ? ', at its own time' : `, put at ${clock(clip.at)}`}${clip.sound ? ', with its sound' : ''}. Drag to move it (to the other track too), its edges to trim it; press to choose it.` }];
    }) });
    // V1: the cut's own camera at each moment (the editor's, with yours drawn over).
    rows.push({ key: 'camera', label: 'V1', items: [...shots.map((shot, n) => {
      const chosen = chosenFor(shot), why = shot.why || '';
      return { from: shot.from, to: shot.to, shot: n, camera: chosen || shot.shown[0], edges: true, colours: chosen ? [colour(chosen)] : shot.shown.slice(0, 2).map(colour), text: chosen || shot.shown.join(' + '),
        state: why.startsWith('the model') ? 'swapped' : why.startsWith('the second pass') ? 'hindsight' : '',
        title: `${span(shot)}: ${chosen ? `${chosen}, as you chose` : shot.shown.join(' + ')}${why ? ` (${why})` : ''}. Press to see its cameras; drag an edge to move it; drag across to choose a stretch.` };
    }), ...d.cameras.map(rule => ({ from: rule.from, to: rule.to, colours: rule.use ? [colour(rule.use)] : [], text: rule.use || '', state: rule.use ? 'chosen' : 'avoided', title: `${span(rule)}: ${rule.use ? `${rule.use}, as you chose` : `no ${rule.avoid}, as you chose`}` }))] });
    // A1 and A2, each with its level and a mute.
    const levelControls = track => {
      const a = d.audio[track], wrap = node('span', ''); wrap.className = 'nle-level';
      const mute = node('button', 'M'); mute.title = a.mute ? 'Muted: press to hear it' : 'Mute it'; mute.setAttribute('aria-pressed', String(a.mute)); mute.onclick = () => { a.mute = !a.mute; redraw(); };
      const gain = document.createElement('input'); gain.type = 'number'; gain.min = '-60'; gain.max = '12'; gain.step = '1'; gain.value = String(a.gain_db); gain.title = 'Level, dB'; gain.setAttribute('aria-label', `${track === 'programme' ? 'A1' : 'A2'} level in dB`);
      gain.onchange = () => { const n = Number(gain.value); if (Number.isFinite(n)) { a.gain_db = Math.max(-60, Math.min(12, n)); redraw(); } };
      wrap.append(mute, gain); return wrap;
    };
    const a1 = d.audio.programme, heard = `A1: the programme’s sound, ${a1.mute ? 'muted' : `${a1.gain_db >= 0 ? '+' : ''}${a1.gain_db} dB`}`;
    rows.push({ key: 'a1', label: 'A1', look: `sound${a1.mute ? ' muted' : ''}`, extra: levelControls('programme'), title: heard, ...(m.programme.wave ? { wave: m.programme.wave, step: m.programme.wave_seconds, items: [] } : { items: [{ from: first, to: last, state: 'heard', title: heard }] }) });
    rows.push({ key: 'a2', label: 'A2', look: `sound${d.audio.clips.mute ? ' muted' : ''}`, extra: levelControls('clips'),
      items: d.clips.filter(c => c.sound).map(clip => ({ from: clip.at, to: clip.at + clipLength(clip), colours: [colour(clip.camera)], text: clip.camera, title: `A2: ${clip.camera}’s own sound with its clip on V${clip.track}` })) });
    for (const [version, list] of Object.entries(fast)) rows.push({ key: `pace:${version}`, label: version === 'short' ? 'Short' : 'Full', look: 'normal', items: [
      ...list.map(f => ({ from: f.from, to: f.to, version, speed: f.speed, edges: true, state: `fast${f.speed >= 24 ? ' faster' : ''}`, title: `${span(f)} fast-forwarded ${f.speed}× (shown in ${f.shown_seconds} s)${f.label ? `: ${f.label}` : ''}. Drag an edge to move it.` })),
      ...d.pace.filter(c => c.version === version).map(c => ({ from: c.from, to: c.to, state: `chosen ${c.speed === 1 ? 'normal' : 'fast'}`, title: `${span(c)}: ${c.speed === 1 ? 'normal speed' : `fast-forward ${c.speed === 'auto' ? 'at the editor’s speed' : `${c.speed}×`}`}, as you chose` }))] });
    if (v.flags.some(f => f.from !== null)) rows.push({ key: 'check', label: 'Check', items: v.flags.flatMap((f, n) => f.from === null ? [] : [{ from: f.from, to: f.to, flag: n, state: 'flag', title: `${span(f)}: ${f.say}. Press to see it in To check.` }]) });
    const below = [timelineActions(), timelineKey()];
    if (ed.line.root.parentNode !== ed.timelineBox) {
      ed.line.tools.append(node('small', 'Space plays · I/O mark the source · ←/→ step · Delete removes the chosen clip · ⌘Z undoes'));
      ed.below = node('div', ''); ed.timelineBox.replaceChildren(ed.line.root, ed.below);
    }
    ed.below.replaceChildren(...below);
    ed.line.draw({ begins: first, seconds: last, chosen: reviewing.select, rows }); ed.line.at(reviewing.playhead);
  }
  // An edge dragged: the stretch it uncovered or covered goes to the camera (or the speed) on its other side.
  function moveEdge(row, item, edge, t) {
    const d = reviewing.draft, was = edge === 'start' ? item.from : item.to;
    if (Math.abs(t - was) < 0.5) { redraw(); return; }
    const from = Math.min(t, was), to = Math.max(t, was), shots = reviewing.view.shots, growing = edge === 'start' ? t < was : t > was;
    if (item.shot !== undefined) {
      const neighbour = shots[edge === 'start' ? item.shot - 1 : item.shot + 1];
      const camera = growing ? item.camera : (chosenFor(neighbour || {}) || neighbour?.shown[0]);
      if (camera) d.cameras.push({ from, to, use: camera });
    } else d.pace.push({ version: item.version, from, to, speed: growing ? item.speed : 1 });
    redraw();
  }
  // The chosen clip's own settings, or what to do with a stretch dragged out.
  function timelineActions() {
    const s = reviewing.select, bar = node('div', ''); bar.className = 'social-actions';
    const d = reviewing.draft, v = reviewing.view;
    if (reviewing.clip !== null && d.clips[reviewing.clip]) {
      const clip = d.clips[reviewing.clip];
      bar.append(node('strong', `V${clip.track}: ${clip.camera} ${clock(clip.from)}–${clock(clip.to)} at ${clock(clip.at)} `));
      const sound = document.createElement('input'); sound.type = 'checkbox'; sound.checked = clip.sound; sound.onchange = () => { clip.sound = sound.checked; redraw(); };
      const label = node('label', ''); label.append(sound, node('span', ' its sound on A2'));
      const inSync = node('button', 'To its own time'); inSync.disabled = Math.abs(clip.at - clip.from) < 0.02; inSync.title = 'Moved to the moment it was filmed, in time with the programme’s sound';
      inSync.onclick = () => { const c = { ...clip, at: clip.from }; d.clips.splice(reviewing.clip, 1); place(c); };
      const match = node('button', 'Open in the source'); match.onclick = () => { Object.assign(reviewing.source, { in: clip.from, out: clip.to, sound: clip.sound }); loadSource(clip.camera, clip.from); reviewing.source.in = clip.from; reviewing.source.out = clip.to; showSourceMarks(); };
      const remove = node('button', 'Remove (Delete)'); remove.onclick = () => { d.clips.splice(reviewing.clip, 1); reviewing.clip = null; redraw(); };
      bar.append(label, inSync, match, remove);
      return bar;
    }
    if (!s) { bar.append(node('small', 'Drag across a track to choose a stretch; drag the edge of a shot, a fast-forward or a clip to move it; rest the pointer to see every camera there. Clips come from the source monitor.')); return bar; }
    bar.append(node('strong', `${clock(s.from)}–${clock(s.to)}: `));
    const camera = document.createElement('select'); camera.setAttribute('aria-label', 'Camera for the stretch');
    for (const [value, text] of [['', 'V1 camera…'], ...v.cameras.map(c => [c, c]), ['editor', 'Leave it to the editor']]) { const o = node('option', text); o.value = value; camera.append(o); }
    camera.onchange = () => {
      if (!camera.value) return;
      d.cameras = d.cameras.filter(r => !(r.from >= s.from - 0.05 && r.to <= s.to + 0.05));
      if (camera.value !== 'editor') d.cameras.push({ from: s.from, to: s.to, use: camera.value });
      reviewing.select = null; redraw();
    };
    bar.append(camera);
    for (const version of Object.keys(v.fast_forwards || {})) {
      const pace = document.createElement('select'); pace.setAttribute('aria-label', `${version === 'short' ? 'Short' : 'Full'} version's pace for the stretch`);
      for (const [value, text] of [['', `${version === 'short' ? 'Short' : 'Full'} version…`], ['1', 'Normal speed'], ['auto', 'Fast-forward'], ...v.speeds.map(x => [String(x), `Fast-forward ${x}×`]), ['editor', 'Leave it to the editor']]) {
        const o = node('option', text); o.value = value; pace.append(o);
      }
      pace.onchange = () => {
        if (!pace.value) return;
        d.pace = d.pace.filter(c => !(c.version === version && c.from >= s.from - 0.05 && c.to <= s.to + 0.05));
        if (pace.value !== 'editor') d.pace.push({ version, from: s.from, to: s.to, speed: pace.value === 'auto' ? 'auto' : Number(pace.value) });
        reviewing.select = null; redraw();
      };
      bar.append(node('span', ' '), pace);
    }
    const lift = node('button', 'Clear V2/V3 here'); lift.disabled = !d.clips.some(c => c.at < s.to && c.at + clipLength(c) > s.from);
    lift.onclick = () => { clear(2, s.from, s.to); clear(3, s.from, s.to); reviewing.select = null; reviewing.clip = null; redraw(); };
    const cancel = node('button', 'Cancel'); cancel.onclick = () => { reviewing.select = null; redraw(); };
    bar.append(node('span', ' '), lift, node('span', ' '), cancel);
    return bar;
  }
  function timelineKey() {
    const key = node('p', ''); key.className = 'social-key';
    for (const name of reviewing.view.cameras) { const swatch = node('span', ` ${name}`); swatch.style.setProperty('--swatch', colour(name)); swatch.className = 'social-swatch'; key.append(swatch); }
    key.append(node('small', ' · V3 covers V2 covers V1 · A1 and A2 mix · normal speed solid, fast-forwarded hatched (darker: faster) · outlined: your change; dashed: the model’s swap; dotted: the second pass’s'));
    return key;
  }
  // Every camera's picture at a moment, shown above the timeline where the pointer rests.
  function peekAt(peek, t, x) {
    const v = reviewing.view;
    peek.replaceChildren(node('strong', clock(t)));
    for (const camera of v.cameras) {
      const figure = node('div', ''), img = document.createElement('img'); img.width = 160; img.height = 90; img.alt = camera; img.src = stillUrl(v.recording, camera, t);
      img.onerror = () => img.replaceWith(node('span', '(no picture)'));
      figure.append(img, node('small', camera)); peek.append(figure);
    }
    // Over the timeline, wherever it stands in the window, and within the window's sides.
    peek.hidden = false; const wide = peek.offsetWidth; peek.style.left = `${Math.max(8, Math.min(innerWidth - wide - 8, x - 120))}px`; peek.style.bottom = `${Math.max(8, innerHeight - ed.timelineBox.getBoundingClientRect().top + 6)}px`;
  }

  // -- below the timeline: what to check, the shots' cameras, the short version's lines, the words ---------------------
  function inspector(tab) {
    const { view: v, draft: d } = reviewing, box = node('div', ''); box.className = 'social-review';
    if (tab === 'check') {
      if (v.flags.length) {
        const list = node('ul', ''); list.className = 'nle-checks';
        v.flags.forEach((f, n) => {
          const li = node('li', `${f.from !== null ? `${clock(f.from)}–${clock(f.to)}: ` : ''}${f.say}`);
          if (f.from !== null) { const go = node('button', 'Play it'); go.onclick = () => playFrom(f.from); li.append(node('span', ' '), go); }
          if (reviewing.flagFocus === n) { li.classList.add('focused'); setTimeout(() => li.scrollIntoView({ block: 'center' }), 30); }
          list.append(li);
        });
        reviewing.flagFocus = null;
        box.append(node('h4', `To check first (${v.flags.length})`), list);
      } else box.append(node('p', 'Nothing in particular to check: look over what you like.'));
      return box;
    }
    if (tab === 'shots') {
    box.append(node('h4', 'Cameras'));
    box.append(node('small', 'Each shot of V1 with every camera’s picture at its middle: press a picture to show that camera for the whole shot (pressing the one shown keeps it, and the model leaves it alone).'));
    const flagged = new Map(v.flags.filter(f => f.kind === 'camera').map(f => [f.from, f]));
    const shots = v.shots.filter(s => reviewing.all || flagged.has(s.from) || chosenFor(s));
    for (const shot of shots) {
      const card = shotCard(shot, flagged.get(shot.from)); box.append(card);
      if (reviewing.focus === shot.from) { card.classList.add('focused'); setTimeout(() => card.scrollIntoView({ block: 'center' }), 30); }
    }
    reviewing.focus = null;
    if (!reviewing.all && shots.length < v.shots.length) { const more = node('button', `Show all ${v.shots.length} shots`); more.onclick = () => { reviewing.all = true; redraw(); }; box.append(more); }
    return box;
    }
    if (tab === 'short' && v.lines.length && (v.covers.length || v.lines.some(l => l.kept))) {
      box.append(node('h4', 'The short version: what is said at normal speed'));
      if (v.covers.length) { const list = node('ul', ''); for (const c of v.covers) list.append(node('li', `${c.said_at !== null ? `✓ ${clock(c.said_at)}` : '✗ never found said'} · ${c.text}`)); box.append(list); }
      // Points of your own it must cover too: a step the recipe left out. Found where they are said at the next cut.
      box.append(node('p', 'Also must be said in the short version (a step the recipe leaves out, say): found where you say it at the next cut.'));
      d.must_say = d.must_say || [];
      d.must_say.forEach((text, n) => {
        const line = node('p', ''), input = document.createElement('input'); input.value = text; input.maxLength = 200; input.size = 60; input.setAttribute('aria-label', `Point ${n + 1} the short version must say`);
        input.onchange = () => { d.must_say[n] = input.value.trim(); d.must_say = d.must_say.filter(Boolean); redraw(); };
        const remove = node('button', 'Remove'); remove.onclick = () => { d.must_say.splice(n, 1); redraw(); };
        line.append(input, node('span', ' '), remove); box.append(line);
      });
      const add = document.createElement('input'); add.placeholder = 'Put it back in the turned-off oven for 2 minutes'; add.maxLength = 200; add.size = 60; add.setAttribute('aria-label', 'Another point the short version must say');
      const addButton = node('button', 'Add'); addButton.onclick = () => { if (add.value.trim()) { d.must_say.push(add.value.trim()); redraw(); } };
      const adding = node('p', ''); adding.append(add, node('span', ' '), addButton); box.append(adding);
      box.append(node('small', 'Ticked lines play at normal speed in the short version; the rest is fast-forwarded. Tick or untick to change it.'));
      const near = (t, list) => list.some(x => Math.abs(x - t) < 0.05);
      const lines = node('div', ''); lines.className = 'social-lines';
      for (const line of v.lines) {
        const label = node('label', ''), tickBox = document.createElement('input'); tickBox.type = 'checkbox';
        tickBox.checked = near(line.from, d.short.keep) || (line.kept && !near(line.from, d.short.drop));
        tickBox.onchange = () => {
          d.short.keep = d.short.keep.filter(x => Math.abs(x - line.from) >= 0.05); d.short.drop = d.short.drop.filter(x => Math.abs(x - line.from) >= 0.05);
          if (tickBox.checked && !line.kept) d.short.keep.push(line.from);
          if (!tickBox.checked && line.kept) d.short.drop.push(line.from);
          redraw();
        };
        label.append(tickBox, node('span', ` ${clock(line.from)} ${line.text}`));
        if (line.why) label.append(node('small', ` · ${line.why}`));
        lines.append(label);
      }
      box.append(lines);
      return box;
    }
    const fast = v.fast_forwards.full || v.fast_forwards.short || [];
    if (tab === 'words' && fast.length) {
      box.append(node('h4', 'The words on the fast-forwards'));
      box.append(node('small', 'What the badge says while each quiet stretch is sped up; empty for none.'));
      for (const f of fast) {
        const given = d.labels.find(l => Math.abs(l.from - f.from) < 0.05);
        const input = document.createElement('input'); input.value = given ? given.label : (f.label || ''); input.maxLength = 32; input.setAttribute('aria-label', `Words for ${clock(f.from)}–${clock(f.to)}`);
        input.onchange = () => { d.labels = d.labels.filter(l => Math.abs(l.from - f.from) >= 0.05); d.labels.push({ from: f.from, to: f.to, label: input.value.trim() }); noted(); };
        const line = node('p', `${clock(f.from)}–${clock(f.to)} at ${f.speed}× `); line.append(input); box.append(line);
      }
    }
    if (tab === 'words' && !v.show_overlay && v.captions.length) {
      box.append(node('h4', 'Captions'));
      const list = d.captions || v.captions.map(c => ({ at: c.at, text: c.text }));
      list.forEach((c, n) => {
        const input = document.createElement('input'); input.value = c.text; input.maxLength = 60; input.setAttribute('aria-label', `Caption at ${clock(c.at)}`);
        input.onchange = () => { d.captions = list.map((x, k) => k === n ? { ...x, text: input.value } : x).filter(x => x.text.trim()); noted(); };
        const line = node('p', `${clock(c.at)} `); line.append(input); box.append(line);
      });
    }
    return box;
  }

  function item(recording) {
    const card = node('article', ''); card.className = 'recording-item'; card.dataset.recording = recording.recording;
    card.append(node('h3', `${recording.title ? `${recording.title} · ` : ''}${recording.recording}`));
    const facts = [new Date(recording.modified * 1000).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      recording.mode ? `${recording.mode[0].toUpperCase()}${recording.mode.slice(1)}` : null, recording.steps ? `${recording.steps} step${recording.steps === 1 ? '' : 's'} marked` : null,
      recording.cameras.length ? `${recording.cameras.length} camera file${recording.cameras.length === 1 ? '' : 's'}` : null, recording.words_kept ? 'what was said is kept beside it' : null].filter(Boolean);
    card.append(node('small', facts.join(' · ')));
    const cut = recording.cut;
    if (cut) {
      for (const [version, made] of Object.entries(cut.versions || {})) {
        const fast = made.fast_forwards || [];
        const line = node('p', `${version === 'short' ? 'Short version' : 'Full version'}: ${clock(made.seconds || 0)} from ${clock(cut.programme_seconds || 0)} of the show; ${clock(made.normal_speed_seconds || 0)} at normal speed, ${fast.length} stretch${fast.length === 1 ? '' : 'es'} fast-forwarded. `);
        line.className = 'activity done';
        if (window.concertDemo) line.append(node('small', 'In the demo there is no video to watch.'));
        else for (const shape of Object.keys(made.files || {})) {
          const link = document.createElement('a'); link.href = `/api/social-cuts/video?recording=${encodeURIComponent(recording.recording)}&version=${version}&shape=${shape}`; link.target = '_blank'; link.rel = 'noopener';
          link.textContent = shape === 'wide' ? 'Watch 16:9' : 'Watch 9:16'; line.append(link, node('span', ' '));
        }
        card.append(line);
      }
      const covers = cut.short_covers || [];
      if (covers.length && cut.versions?.short) {
        const missed = covers.filter(c => c.said_at === null);
        const line = node('p', `The short version covers ${covers.length - missed.length} of the recipe’s ${covers.length} points, each where it is said${missed.length ? `. Never said in the show, so not in it: ${missed.map(c => c.text).join('; ')}` : ''}.`);
        if (missed.length) line.className = 'recording-warning';
        card.append(line);
      }
      const own = cut.show_overlay || {};
      if (own.states && !own.drawn) { const line = node('p', `The show’s own overlay was not drawn: ${own.why_not || 'it could not be'}.`); line.className = 'recording-warning'; card.append(line); }
      card.append(node('small', `${own.drawn ? 'With the show’s own overlay (recipe card, ingredients, step captions)' : `${(cut.captions || []).length} caption${(cut.captions || []).length === 1 ? '' : 's'}`}; words by ${cut.how?.captions || 'rules'}${cut.how?.short ? `, short version’s lines by ${cut.how.short}` : ''}. Beside the recording: ${Object.values(cut.versions || {}).flatMap(v => Object.values(v.files || {})).map(f => f.split('/').pop()).join(' · ')}`));
      const swaps = cut.cameras?.swapped_by_model || [];
      const hindsight = cut.cameras?.second_pass || [];
      if (hindsight.length) {
        const count = kind => hindsight.filter(c => c.kind === kind).length, parts = [];
        const add = (n, one, many) => { if (n) parts.push(n === 1 ? one : many.replace('#', n)); };
        add(count('call'), 'a call the director missed', '# calls the director missed'); add(count('call moved'), 'a called cut moved to the word', '# called cuts moved to the word');
        add(count('mention'), 'a station named in passing shown', '# stations named in passing shown'); add(count('step'), 'a step given its camera', '# steps given their camera');
        add(count('glance'), 'a glance left out', '# glances left out'); add(count('word'), 'a cut moved out of a word', '# cuts moved out of words');
        card.append(node('p', `The second pass over the live cuts: ${parts.join(', ')}.`));
      }
      const taught = cut.corrections?.used || [];
      if (taught.length) card.append(node('p', `The model was shown ${taught.length} of your earlier corrections as examples: ${taught.map(u => `${u.recording === recording.recording ? 'this show' : u.recording} ${clock(u.from)} (${u.chosen.use ? u.chosen.use : `no ${u.chosen.avoid}`}, ${u.times}×)`).join('; ')}.`));
      if (swaps.length) card.append(node('p', `The model took another camera ${swaps.length} time${swaps.length === 1 ? '' : 's'}: ${swaps.map(s => `${s.now} for ${s.was} ${clock(s.from)}–${clock(s.to)}`).join('; ')}.`));
      // Ready for the operator's review: what to look at first, counted.
      const open = reviewing?.recording === recording.recording;
      const ask = node('p', open ? '' : recording.to_check ? `Ready for your review: ${recording.to_check} thing${recording.to_check === 1 ? '' : 's'} to check first. ` : `Ready for your review${recording.review_saved ? ' (you have reviewed it)' : ''}. `);
      if (!open && recording.to_check && !recording.review_saved) ask.className = 'recording-warning';
      if (!open) { const go = node('button', 'Open in the editor'); go.className = 'primary'; go.disabled = busy; go.onclick = () => openReview(recording.recording); ask.append(go); }
      else ask.append(node('span', 'Open in the editor.'));
      card.append(ask);
    }
    const names = document.createElement('a'); names.href = window.concert.at(`/credits#${encodeURIComponent(recording.recording)}`); names.textContent = 'Credits page';
    if (recording.credits === 'empty' || recording.credits === 'carried') {
      const line = node('p', recording.credits === 'empty' ? 'Nobody is in this show’s credits yet: fill them in on the ' : 'This show’s credits were carried over from the show before: check them on the '); line.className = 'recording-warning'; line.append(names, node('span', '.')); card.append(line);
    } else if (cut?.credits?.problem) { const line = node('p', `The credits could not be put on: ${cut.credits.problem}. Try again on the `); line.className = 'recording-warning'; line.append(names, node('span', '.')); card.append(line); }
    // Its shots changed by hand, in the editor of the imported shows (importedreview.js): it opens files of this computer.
    if (recording.camera_files && !window.concertDemo && typeof role !== 'undefined' && role === 'admin') {
      const line = node('p', 'The shots as they went out, on a timeline, to be changed by hand: '), edit = node('button', 'Edit the recording'); edit.type = 'button'; edit.disabled = busy || state.live;
      edit.onclick = async () => { edit.disabled = true; try { await window.concertReview.edit(recording.recording); } catch (error) { concert.fail(error); } edit.disabled = false; };
      line.append(edit); card.append(line);
    }
    if (recording.why_not) { const line = node('p', `No social cut: ${recording.why_not}.`); line.className = 'recording-warning'; card.append(line); return card; }
    if (!recording.camera_files) { card.append(node('p', 'Its camera files have not been made, so no social cut: they are made when camera files are on (below) while it records.')); return card; }
    const making = state.job?.state === 'making';
    const go = node('button', cut ? 'Make it again' : 'Make a social cut');
    go.disabled = busy || making || state.live || !state.ready.speech || !state.ready.pillow;
    go.onclick = async () => {
      // Made without credits, it would name nobody who was in it or helped: said before the work, not after.
      const unnamed = state.settings.credits && (recording.credits === 'empty' || recording.credits === 'carried');
      if (unnamed && !await concert.sure(recording.credits === 'empty' ? 'Nobody is in this show’s credits yet, so the cut would name no one who performed or helped. Make it without them? You can fill them in on the Credits page and put them on afterwards.'
        : 'This show’s credits were carried over from the show before, and nobody has checked them. Make the cut with them as they are?', { ok: recording.credits === 'empty' ? 'Make it without credits' : 'Use them as they are' })) return;
      if (!await concert.sure(`Make a social cut of ${recording.recording}? It takes a while (about as long as the show), at low priority, and stops if a show starts.`, { ok: 'Make it' })) return;
      send('/api/social-cuts', { recording: recording.recording, cameras: asked[recording.recording] || [] });
    };
    card.append(go, rulesFor(recording));
    return card;
  }
  // What the reviews have taught: each shot the operator overrode in a review, kept with what was said around it, shown
  // to the model as an example at moments like it in later cuts (socialcorrections.py). Removing one keeps it out.
  function lessons() {
    const kept = state.corrections || [], box = node('details', '');
    box.open = lessonsOpen;
    box.ontoggle = () => { lessonsOpen = box.open; };
    box.append(node('summary', `What your reviews have taught (${kept.length} correction${kept.length === 1 ? '' : 's'})`));
    box.append(node('p', kept.length ? 'Each shot you changed in a review, kept with what was said around it, which camera the cut had and why, and which you chose. Later cuts show the model the ones most like the moment it is asked about.'
      : 'None yet. When you choose a camera for a stretch in the editor and keep the review, each shot it changes is kept here, and later cuts show it to the model as an example.'));
    if (!state.settings.learn && kept.length) { const line = node('p', 'They are not shown to the model now: “Show the model your earlier corrections” is off (How social cuts are made).'); line.className = 'recording-warning'; box.append(line); }
    const list = node('ul', ''); list.className = 'social-lessons';
    for (const c of kept) {
      const chosen = c.chosen.use ? `you chose ${c.chosen.use}` : `you did not want ${c.chosen.avoid}`;
      const roles = name => (c.roles?.[name] || []).map(r => r.replace(/^custom:/, '').replace('_', ' ')).join(', ');
      const had = c.cut.shown.map(n => roles(n) ? `${n} (${roles(n)})` : n).join(' + ');
      const used = Object.keys(c.used || {}).length;
      const li = node('li', '');
      li.append(node('strong', `${c.title ? `${c.title} · ` : ''}${clock(c.from)}–${clock(c.to)}`), node('span', ` ${c.recording}${c.step ? ` · step ${c.step.number}: ${c.step.text}` : ''}`));
      li.append(node('p', c.said ? `“${c.said}”` : '(nothing said)'));
      li.append(node('small', `The cut had ${had} (${c.cut.why || 'the editor'}); ${chosen}${c.chosen.use && roles(c.chosen.use) ? ` (${roles(c.chosen.use)})` : ''}.${c.note ? ` Note: ${c.note}` : ''}${c.source === 'taught' ? ' Given by hand.' : ''} ${used ? `Used in ${used} cut${used === 1 ? '' : 's'}.` : 'Not used in a cut yet.'} `));
      const remove = node('button', 'Remove'); remove.disabled = busy;
      remove.onclick = async () => { if (await concert.sure(`Remove this correction (${clock(c.from)}–${clock(c.to)} of ${c.recording})? Later cuts will not show it to the model, and keeping the review again does not bring it back.`, { ok: 'Remove' })) send('/api/social-cuts/corrections/remove', { id: c.id }); };
      li.append(remove);
      list.append(li);
    }
    if (kept.length) box.append(list);
    return box;
  }
  // Songs of imported shows: made in the editor of the Imported shows page (importedreview.js), listed here when they are.
  function songs() {
    const shows = state.shows || []; if (!shows.length) return null;
    const box = node('article', ''); box.className = 'recording-item'; box.append(node('h3', 'Songs from imported shows'));
    box.append(node('p', 'One whole song, or any stretch, of an imported show for social media: chosen on the timeline of its programme, in the editor.'));
    for (const show of shows) {
      const line = node('div', ''); line.className = 'actions'; line.append(node('strong', show.name));
      for (const set of show.sets) { const b = node('button', `Make a social cut of ${set.name}`); b.disabled = state.live; b.onclick = () => concertReview.open(show.id, set.name, true); line.append(b); }
      box.append(line); for (const made of show.songs) box.append(...concertReview.finished(show.id, { ...made, title: `${made.title} (${made.programme})` }, clock));
    }
    if (role === 'admin') { const p = node('p', 'Everything a band posts for its next show, made from one of these: '), a = node('a', 'Marketing packs'); a.href = window.concert.at('/packs'); p.append(a, '.'); box.append(p); }
    return box;
  }
  function paint() {
    if (!state || editing(panel)) return;
    const key = JSON.stringify([state, busy, said, asked, reviewing && [reviewing.recording, reviewing.draft, reviewing.all, reviewing.select]]);
    if (key === drawn) return;
    drawn = key;
    const out = [node('h2', 'Finished shows')];
    out.push(node('p', 'A cut of a finished show for social media, made by the manager on this computer: one unbroken run with nothing skipped, the talk at normal speed and the quiet stretches fast-forwarded (the longer, the faster), the pictures from each camera’s own file, and a few words on screen at each step. A full version with every word, and a short one with only what must be said (in Cooking, each ingredient and step of the recipe, where the cook says it). Made after the show, never during one.'));
    if (!state.ready.speech) { const line = node('p', 'Needs speech recognition, set up in AI assistance (Director page): it hears what was said, to pace the cut.'); line.className = 'recording-warning'; out.push(line); }
    else if (!state.ready.pillow) { const line = node('p', 'Needs Pillow for the captions: set speech recognition up again in AI assistance (Director page).'); line.className = 'recording-warning'; out.push(line); }
    out.push(node('small', state.ready.model ? 'The director’s model writes the captions and the words on fast-forwards, puts right what was misheard, and looks for a better camera; without it, rules do.' : 'No model is set up for the director, so rules write the captions and choose the cameras.'));
    if (state.live) { const line = node('p', 'A show is on: social cuts wait until it is over.'); line.className = 'recording-warning'; out.push(line); }
    const running = job(); if (running) out.push(running);
    if (said) { const line = node('p', said); line.className = 'recording-warning'; out.push(line); }
    if (!state.recordings.length) out.push(node('p', 'No programme recording with a cut log is in the recordings folder yet.'));
    for (const recording of state.recordings) out.push(item(recording));
    const one = songs(); if (one) out.push(one);
    out.push(lessons());
    const settings = node('details', ''); settings.append(node('summary', 'How social cuts are made'));
    settings.append(tick('full', 'The full version: every word at normal speed', 'Only the quiet between talking is fast-forwarded.'),
      tick('short', 'The short version: only what must be said, at normal speed', 'In Cooking each ingredient and step of the recipe, where the cook says it, with the greeting, warnings and the ending; the rest fast-forwarded, filler talk too. As long as that takes.'),
      tick('tall', 'A 9:16 cut as well, for phones (Reels, Shorts, TikTok)', 'Framed on where the action is in each shot; a split screen is stacked.'),
      tick('srt', 'Subtitles beside the video (.srt)', 'What was said, for the viewer to turn on. It writes down what was said; untick to keep no words but the captions.'),
      tick('credits', 'Put the show’s credits on', 'Who performed and who helped, at the end or the start, as set on the Credits page.'), tick('burn_subtitles', 'Subtitles in the picture too'), tick('use_model', 'Ask the director’s model for the words and cameras', 'Off: rules alone.'),
      tick('second_pass', 'Look again for cues the live director missed', 'With the whole show heard: a camera called or a station named (“let’s look at the oven”) shown as it is said, a step given its camera, glances left out. Each change is listed in the review.'),
      tick('judge_cameras', 'Let the model take a better camera for a long shot'),
      tick('learn', 'Show the model your earlier corrections', 'Where the second pass and the long-shot check ask the model, the corrections from your reviews most like that moment are shown it as examples. Each cut lists those it used.'));
    out.push(settings);
    panel.replaceChildren(...out);
  }
  async function refresh(now) {
    // Shown with the Recordings page's other sections (app.js's PARTS); asked only while it is.
    if (typeof part === 'undefined' || part !== '/social-cuts' || panel.hidden || document.hidden || !csrf || (busy && !now)) return;
    try { state = await api('/api/social-cuts'); } catch (error) { said = error.message; }
    paint(); openWanted();
    if (ed && reviewing && state) {
      if (reviewing.awaitingPreviews && state.job?.state !== 'making') {
        reviewing.awaitingPreviews = false;
        try {
          reviewing.view.media = (await api(`/api/social-cuts/review?recording=${encodeURIComponent(reviewing.recording)}`)).media;
          buildProgram(); loadSource(reviewing.source.name); timeline();
        } catch (error) { ed.said.textContent = error.message; }
      }
      ed.again.disabled = busy || state.live || state.job?.state === 'making'; buildBin();
    }
  }
  // Opened from a recording's "Social cut and editor ›" (/social-cuts#<its file name>): its editor, where it has a cut.
  // Asked for until the list of shows has come (the first ask can come before the page is logged in to).
  let wanted = decodeURIComponent(location.hash.slice(1)) || null;
  function openWanted() {
    if (!wanted || !state || reviewing) return;
    const named = wanted; wanted = null;
    if (state.recordings.some(r => r.recording === named && r.cut)) openReview(named);
    else document.querySelector(`#social-cuts [data-recording="${CSS.escape(named)}"]`)?.scrollIntoView({ block: 'start' });
  }
  async function shown() {
    wanted = decodeURIComponent(location.hash.slice(1)) || wanted;
    await refresh(true);
  }
  document.addEventListener('social-cuts-shown', shown);
  setInterval(refresh, 3000); shown();
})();
