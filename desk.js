'use strict';
// The mixing desk (deskaudio.py, deskmix.py), on the Sound page: a strip per channel of the audio node, as an engineer
// reads a desk. Its name and colour (typed here), a meter (RMS the bar, the peak a mark held 1.5 s, a clip light held
// by the manager until cleared), a fader and a mute, and the master at the right. The faders and mutes are the
// stream's own mix of the channels (desk_mix), heard when the desk leads the programme's sound: this page only listens,
// and nothing on it can change the desk. Levels come over a WebSocket (/api/desk/meters) about 25 times a second, open
// only while this tab shows; everything else is GET /api/desk, every few seconds.
(() => {
  const panel = document.querySelector('#desk-audio');
  if (!panel) return;
  let state = null, said = '', busy = false, editing = false, socket = null, socketOpen = false, demoTimer = null, retry = null, latest = null;
  const pending = new Map();          // channel ('master' for the master) -> the fader as moved here, until the manager has it
  const sending = new Map();          // the same -> a POST on its way: the next waits for it, so a drag never piles them up

  // ---- the scales ----
  // A desk meter: more of its height near the top, marks at 0, -6, -12, -18, -24, -36, -48, -60 dBFS.
  const METER = [[-60, 0], [-48, 0.12], [-36, 0.26], [-24, 0.44], [-18, 0.58], [-12, 0.72], [-6, 0.86], [0, 1]];
  // A fader: unity three quarters of the way up, as on a desk, so the travel near it is fine.
  const FADER = [[-60, 0], [-40, 0.1], [-30, 0.2], [-20, 0.35], [-10, 0.55], [-5, 0.66], [0, 0.77], [6, 0.89], [12, 1]];
  const MASTER = [[-30, 0], [-20, 0.2], [-10, 0.45], [-5, 0.6], [0, 0.77], [6, 0.89], [12, 1]];
  const along = (table, db) => {
    if (db == null) return 0;
    if (db <= table[0][0]) return table[0][1];
    for (let i = 1; i < table.length; i++) if (db <= table[i][0]) { const [a, p] = table[i - 1], [b, q] = table[i]; return p + (q - p) * (db - a) / (b - a); }
    return 1;
  };
  const back = (table, f) => {
    if (f <= 0) return table[0][0];
    for (let i = 1; i < table.length; i++) if (f <= table[i][1]) { const [a, p] = table[i - 1], [b, q] = table[i]; return a + (b - a) * (f - p) / (q - p); }
    return table.at(-1)[0];
  };
  const half = db => Math.round(db * 2) / 2;
  const shown = db => `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
  const clock = at => new Date(at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const ago = seconds => seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${Math.round(seconds / 3600)} h`;
  // Each camera's colour by its slot, as Stage Shots and the room map draw it (stage.js COLOURS: a test keeps them alike).
  const CAMERA_COLOURS = ['#4cc9f0', '#f4a261', '#90be6d', '#f78fb3', '#b5a1ff', '#ffd166', '#2ec4b6', '#ff7b72'];
  const cameraColour = camera => CAMERA_COLOURS[((camera.slot || 1) - 1 + CAMERA_COLOURS.length) % CAMERA_COLOURS.length];
  // On air: what the dashboard already has of the director (nav.js keeps it, from /api/cameras), never asked for here.
  const onAir = () => { const d = window.concert.latest?.director || {}; return d.problem ? [] : d.pair || (d.on_air ? [d.on_air] : []); };
  const role = () => window.concert.session?.role;
  const admin = () => role() === 'admin';
  const mix = () => state?.mix || { mode: 'channels', pair: [17, 18], gains_db: {}, muted: [], master_db: 0, bypass: false, meter_point: 'desk' };
  const named = channel => state?.settings?.strips?.[String(channel)] || {};
  const label = channel => named(channel).name ? `${named(channel).name} (channel ${channel})` : `Channel ${channel}`;
  const ident = () => state?.identify || { running: false, run: null, channels: [], sure_at: 0.75 };
  const roleWord = role => (state?.roles || {})[role] || role;
  const percent = x => `${Math.round(x * 100)}%`;
  const FAMILY = { lead_vocal: 'blue', vocal: 'blue', speech: 'blue', kick: 'red', snare: 'red', toms: 'red', overheads: 'red', drums_other: 'red', bass: 'yellow', guitar: 'green', keys: 'cyan', playback: 'pink', audience: 'grey', unused: 'grey', talkback: 'orange' };

  // ---- the page: built once, filled in as it changes ----
  const head = node('h2', 'Mixing desk');
  const health = node('p', ''); health.setAttribute('aria-live', 'polite');
  const problems = node('div', '');
  const tools = node('div', ''); tools.className = 'desk-tools';
  // Sound-check identification (deskident.py): the run's line, under the toolbar.
  const identLine = node('div', ''); identLine.className = 'desk-ident'; identLine.setAttribute('aria-live', 'polite');
  // The channels balanced by themselves (deskauto.py): its switch, and what it is doing.
  const autoLine = node('div', ''); autoLine.className = 'desk-ident desk-auto'; autoLine.setAttribute('aria-live', 'polite');
  const autoOf = channel => { const s = state?.auto?.strips?.[String(channel)]; return s || null; };
  // Two of one instrument (deskpair.py): which camera shows whose channel, worked out by watching, a line each.
  const pairLine = node('div', ''); pairLine.className = 'desk-ident'; pairLine.hidden = true;
  const console_ = node('div', ''); console_.className = 'desk-console'; console_.setAttribute('role', 'group'); console_.setAttribute('aria-label', 'The desk’s channels');
  const legend = node('small', '');
  const listens = node('p', 'This page only listens: nothing here can change the desk. Its own faders, mutes, EQ and names stay as the engineer sets them. The faders and mutes here make the stream’s own mix of the channels, heard when the desk leads the programme’s sound (Programme sound).');
  listens.className = 'desk-listens';
  const tapLine = node('p', ''); tapLine.className = 'desk-listens';
  const leadsLine = node('p', '');
  const setup = document.createElement('details'); setup.className = 'fold';
  const setupSummary = node('summary', 'Set up: names, colours, and where the channels are tapped');
  const setupBody = node('div', '');
  setup.append(setupSummary, setupBody);
  const connection = document.createElement('details'); connection.className = 'fold';
  const connectionSummary = node('summary', 'Connection: the audio node');
  const form = document.createElement('form'); form.className = 'recipe-load-row';
  const status = node('div', '');
  // Or an interface plugged into this computer, captured by a service of its own as the node would (deskcapture.py).
  const captureForm = document.createElement('form'); captureForm.className = 'recipe-load-row';
  const captureStatus = node('div', '');
  connection.append(connectionSummary, form, status, captureForm, captureStatus);
  const message = node('p', ''); message.setAttribute('aria-live', 'polite');
  panel.append(head, health, problems, tools, autoLine, identLine, pairLine, console_, legend, leadsLine, listens, tapLine, setup, connection, message);

  // The toolbar: the stream's mix (each channel at its fader, or the board's stereo pair as it comes), what the meters
  // show, and one button that clears every held clip.
  const mode = document.createElement('select'); mode.setAttribute('aria-label', 'The stream’s mix of the desk');
  for (const [value, text] of [['channels', 'Each channel at its fader, as one sound'], ['pair', 'The board’s stereo pair, as it comes']]) { const o = node('option', text); o.value = value; mode.append(o); }
  mode.onchange = () => change({ mode: mode.value });
  const point = node('span', ''); point.className = 'desk-point'; point.setAttribute('role', 'radiogroup'); point.setAttribute('aria-label', 'The meters show');
  const points = [['desk', 'As it comes'], ['fader', 'After the fader']].map(([value, text]) => {
    const b = node('button', text); b.type = 'button'; b.setAttribute('role', 'radio'); b.onclick = () => change({ meter_point: value }); b.dataset.value = value; return b;
  });
  point.append(node('span', 'Meters: '), ...points);
  const clearAll = node('button', 'Clear clips'); clearAll.type = 'button'; clearAll.onclick = () => clear(null);
  const identify = node('button', 'Identify the channels at sound check'); identify.type = 'button'; identify.className = 'desk-identify';
  identify.onclick = () => identifySend('/api/desk/identify', { run: !ident().running }, ident().running ? 'Stopped: what was heard stays proposed below each strip.' : 'Listening to each channel: play them one at a time, then together.');
  tools.append(mode, point, clearAll, identify);

  // ---- the strips ----
  const scale = node('div', ''); scale.className = 'desk-scale'; scale.setAttribute('aria-hidden', 'true');
  scale.append(node('div', ''));
  const marks = node('div', ''); marks.className = 'desk-scale-marks';
  for (const db of [0, -6, -12, -18, -24, -36, -48, -60]) { const m = node('span', String(db)); m.style.bottom = `${along(METER, db) * 100}%`; marks.append(m); }
  scale.firstChild.className = 'desk-clip-row'; scale.append(marks);
  const strips = [];                  // one a channel: {channel, element, and its parts}
  let master = null;

  function fader(table, least, most, name, onMove, onDone) {
    // A fader: dragged (by mouse, pen or finger: it moves by how far it is dragged, so a tap never jumps it), the
    // arrow keys (half a decibel; Page Up and Down 3), Home and End, and 0 or a double click for unity.
    const el = node('div', ''); el.className = 'desk-fader'; el.tabIndex = 0;
    el.setAttribute('role', 'slider'); el.setAttribute('aria-valuemin', String(least)); el.setAttribute('aria-valuemax', String(most)); el.setAttribute('aria-label', name);
    el.setAttribute('aria-orientation', 'vertical');
    const track = node('div', ''); track.className = 'desk-fader-track';
    const unity = node('span', ''); unity.className = 'desk-unity'; unity.style.bottom = `${along(table, 0) * 100}%`;
    const cap = node('span', ''); cap.className = 'desk-cap';
    track.append(unity, cap); el.append(track);
    let start = null;
    const value = () => Number(el.getAttribute('aria-valuenow'));
    el.onpointerdown = event => {
      if (el.classList.contains('off')) return;
      el.setPointerCapture(event.pointerId); start = { y: event.clientY, f: along(table, value()), height: track.getBoundingClientRect().height };
      el.focus({ preventScroll: true }); event.preventDefault();
    };
    el.onpointermove = event => {
      if (!start || !el.hasPointerCapture(event.pointerId)) return;
      const f = Math.max(0, Math.min(1, start.f + (start.y - event.clientY) / start.height * (event.shiftKey ? 0.25 : 1)));
      onMove(half(back(table, f)));
    };
    el.onpointerup = el.onpointercancel = () => { if (start) { start = null; onDone(); } };
    el.ondblclick = () => { if (!el.classList.contains('off')) { onMove(0); onDone(); } };
    el.onkeydown = event => {
      if (el.classList.contains('off')) return;
      const steps = { ArrowUp: 0.5, ArrowRight: 0.5, ArrowDown: -0.5, ArrowLeft: -0.5, PageUp: 3, PageDown: -3 };
      let next = null;
      if (event.key in steps) next = value() + steps[event.key];
      else if (event.key === 'Home') next = most;
      else if (event.key === 'End') next = least;
      else if (event.key === '0') next = 0;
      if (next == null) return;
      event.preventDefault(); onMove(Math.max(least, Math.min(most, half(next)))); onDone();
    };
    const set = db => {
      el.setAttribute('aria-valuenow', String(db)); el.setAttribute('aria-valuetext', `${shown(db)} dB`);
      cap.style.bottom = `${along(table, db) * 100}%`;
    };
    return { el, set };
  }

  function valueBox(name, onValue) {
    const box = document.createElement('input'); box.type = 'text'; box.inputMode = 'decimal'; box.className = 'desk-value'; box.setAttribute('aria-label', name);
    box.onfocus = () => { box.dataset.was = box.value; };
    box.onkeydown = event => { if (event.key === 'Enter') box.blur(); if (event.key === 'Escape') { box.dataset.cancel = '1'; box.blur(); } };
    // Left as it was (tabbed through, or Escape): nothing is sent, so nothing is changed or audited.
    box.onblur = () => { if (box.dataset.cancel || box.value.trim() === box.dataset.was) { delete box.dataset.cancel; sync(); return; } onValue(box.value.trim()); };
    return box;
  }

  function meter() {
    const el = node('div', ''); el.className = 'desk-vu';
    el.setAttribute('role', 'meter'); el.setAttribute('aria-valuemin', '-60'); el.setAttribute('aria-valuemax', '0'); el.setAttribute('aria-valuenow', '-60');
    const cover = node('span', ''); cover.className = 'desk-vu-cover';
    const peak = node('span', ''); peak.className = 'desk-vu-peak';
    el.append(cover, peak);
    let said = 0;
    const set = (rms, pk) => {
      const f = along(METER, rms), p = along(METER, pk);
      cover.style.transform = `scaleY(${1 - f})`;
      peak.style.bottom = `${p * 100}%`; peak.hidden = pk == null;
      el.classList.toggle('over', pk != null && pk > 0);
      // Its value for a screen reader, twice a second: not every frame.
      const now = performance.now();
      if (now - said > 500) { said = now; el.setAttribute('aria-valuenow', String(rms == null ? -60 : Math.max(-60, Math.min(0, rms)))); el.setAttribute('aria-valuetext', rms == null ? 'silent' : `${rms} dB, peak ${pk} dB`); }
    };
    return { el, set };
  }

  function strip(channel) {
    const s = { channel };
    s.el = node('div', ''); s.el.className = 'desk-strip';
    s.clip = node('button', ''); s.clip.type = 'button'; s.clip.className = 'desk-clip'; s.clip.onclick = () => { if (s.clip.classList.contains('held')) clear(channel); };
    const body = node('div', ''); body.className = 'desk-body';
    s.meter = meter();
    s.fader = fader(FADER, -60, 12, '', db => move(channel, db), () => flush(channel));
    body.append(s.meter.el, s.fader.el);
    s.value = valueBox('', text => {
      if (/^(out|off|-)$/i.test(text) || text === '') { change({ gain: { channel, db: null } }); return; }
      const db = Number(text.replace(',', '.').replace(/db$/i, ''));
      if (Number.isFinite(db)) change({ gain: { channel, db: Math.max(-60, Math.min(12, half(db))) } }); else sync();
    });
    const buttons = node('div', ''); buttons.className = 'desk-buttons';
    s.mute = node('button', 'Mute'); s.mute.type = 'button'; s.mute.className = 'desk-mute';
    s.mute.onclick = () => change({ mute: { channel, on: !mix().muted.includes(channel) } });
    s.out = node('button', 'Out'); s.out.type = 'button'; s.out.className = 'desk-out';
    s.out.onclick = () => change({ gain: { channel, db: mix().gains_db[String(channel)] === null ? 0 : null } });
    buttons.append(s.mute, s.out);
    s.number = node('span', String(channel)); s.number.className = 'desk-number';
    s.name = node('span', ''); s.name.className = 'desk-name';
    s.auto = node('span', ''); s.auto.className = 'desk-auto-gain'; s.auto.hidden = true;
    s.feeds = node('div', ''); s.feeds.className = 'desk-feeds';
    s.heard = node('div', ''); s.heard.className = 'desk-heard';
    s.el.append(s.clip, body, s.value, s.auto, buttons, s.number, s.name, s.heard, s.feeds);
    return s;
  }

  // The feed label (deskfeeds.py): a chip a camera that shows the channel's source, in the camera's own colour, with
  // what it shows, and ON AIR on the one that is; a proposed link, from the channel's name and what a camera shows, as
  // a chip to press. A camera removed or set aside is simply not there.
  function feeds(s) {
    const c = s.channel, cams = new Map((state.cameras || []).map(cam => [cam.id, cam])), air = onAir();
    const linked = (named(c).cameras || []).map(id => cams.get(id)).filter(Boolean);
    const offered = (state.proposals?.[String(c)] || []).map(id => cams.get(id)).filter(Boolean);
    const key = JSON.stringify([linked.map(cam => [cam.id, cam.name, cam.slot, cam.shows, air.includes(cam.id)]), offered.map(cam => cam.id), admin(), busy]);
    if (s.feeds.dataset.drawn === key) return;
    s.feeds.dataset.drawn = key;
    const chips = linked.map(cam => {
      const on = air.includes(cam.id), chip = node('span', ''); chip.className = 'desk-feed' + (on ? ' on-air' : '');
      chip.style.setProperty('--camera', cameraColour(cam));
      const shows = cam.shows.length ? cam.shows.join(', ') : 'nothing given to show';
      chip.title = `${cam.name} shows ${label(c)}'s source: ${shows}${on ? '. On air now' : ''}`;
      chip.append(node('b', cam.name), node('small', on ? 'ON AIR' : shows));
      return chip;
    });
    for (const cam of offered) {
      const chip = node('button', `+ ${cam.name}?`); chip.type = 'button'; chip.className = 'desk-feed proposed';
      chip.style.setProperty('--camera', cameraColour(cam));
      chip.disabled = !admin() || busy;
      chip.title = `Proposed: “${named(c).name}” and what ${cam.name} shows (${cam.shows.join(', ') || 'the audience'}) agree. ${admin() ? 'Press to link it; say no under Set up.' : 'The administrator links it.'}`;
      chip.setAttribute('aria-label', `Link ${cam.name} to ${label(c)} (proposed)`);
      chip.onclick = () => setupSend({ strips: { [String(c)]: { cameras: [...(named(c).cameras || []), cam.id] } } }, `${cam.name} linked to ${label(c)}.`);
      chips.push(chip);
    }
    s.feeds.replaceChildren(...chips);
  }

  // What the sound check heard on a channel (deskident.py): nothing yet, listening, a proposed role with how sure (press
  // to accept it: its role, and its name, colour and cameras where proposed; No for not again this run), cannot tell,
  // or as accepted. Heard alone is ticked. A channel named like talkback is flagged while it is in the stream's mix.
  function heard(s) {
    const c = s.channel, f = (ident().channels || []).find(x => x.channel === c);
    const inMix = f?.talkback_in_stream;
    const key = JSON.stringify([f, admin(), busy, ident().running]);
    if (s.heard.dataset.drawn === key) return;
    s.heard.dataset.drawn = key;
    const parts = [];
    if (f?.talkback) {
      const flag = node(inMix ? 'button' : 'span', inMix ? 'Talkback in the stream: leave out?' : 'Talkback: out of the stream'); flag.className = 'desk-talkback' + (inMix ? ' warn' : '');
      flag.title = inMix ? `${label(c)} is named like talkback, and talkback should not go to the stream. Press to leave it out of the stream’s mix (its fader kept as it was on the desk; nothing is sent to the desk). Nothing is changed unless you press.`
        : `${label(c)} is named like talkback: it is out of the stream’s mix or muted, as it should be.`;
      if (inMix) { flag.type = 'button'; flag.disabled = busy; flag.onclick = () => change({ gain: { channel: c, db: null } }); }
      parts.push(flag);
    }
    if (f && f.state !== 'talkback' && (ident().run || f.proposal)) {
      if (f.alone) { const a = node('span', '✓ heard alone'); a.className = 'desk-alone'; a.title = `Heard alone for ${f.alone_s} s, while every other channel was quiet: what it heard then was its own source, so those moments count most.`; parts.push(a); }
      const p = f.proposal;
      if (p) {
        const yes = node('button', ''); yes.type = 'button'; yes.className = 'desk-propose' + (p.sure ? ' sure' : ''); yes.dataset.colour = p.colour || FAMILY[p.role] || '';
        yes.append(node('b', `${roleWord(p.role)}?`), node('small', `${percent(p.certainty)}${p.sure ? ' sure' : ' a guess'}`));
        const what = [`role ${roleWord(p.role)}`, p.name ? `name “${p.name}”` : null, p.colour ? `colour ${p.colour}` : null, p.cameras?.length ? `cameras ${p.cameras.map(id => (state.cameras || []).find(cam => cam.id === id)?.name || id).join(', ')}` : null].filter(Boolean).join(', ');
        yes.title = `${f.why}\n\nAccepting puts in: ${what}.${admin() ? '' : ' The administrator accepts, as the names and links are theirs.'}`;
        yes.setAttribute('aria-label', `Accept ${roleWord(p.role)} for ${label(c)} (${percent(p.certainty)})`);
        yes.disabled = !admin() || busy;
        yes.onclick = () => identifySend('/api/desk/identify/accept', { channels: [c] }, `${label(c)}: ${roleWord(p.role)} accepted.`);
        const no = node('button', 'No'); no.type = 'button'; no.className = 'desk-propose-no'; no.disabled = !admin() || busy;
        no.setAttribute('aria-label', `Not ${roleWord(p.role)}: do not propose it again for ${label(c)} in this run`);
        no.onclick = () => identifySend('/api/desk/identify/decline', { channel: c }, `${label(c)}: not proposed again this run.`);
        parts.push(yes, no);
      } else {
        const words = { nothing: 'nothing yet', listening: 'listening…', unsure: 'can’t tell', agrees: `✓ ${roleWord(f.role)}`, declined: `not ${roleWord(f.role)}: said no`, heard: f.role ? roleWord(f.role) : '', silent: 'silent' };
        const line = node('span', words[f.state] ?? ''); line.className = `desk-heard-${f.state}`; line.title = f.why || '';
        if (line.textContent) parts.push(line);
      }
    }
    s.heard.replaceChildren(...parts);
    s.heard.title = f?.why || '';
  }

  function masterStrip() {
    const s = { channel: 'master' };
    s.el = node('div', ''); s.el.className = 'desk-strip desk-master';
    s.clip = node('span', ''); s.clip.className = 'desk-clip-row';
    const body = node('div', ''); body.className = 'desk-body';
    s.meter = meter(); s.meter.el.setAttribute('aria-label', 'The stream’s mix of the desk: level');
    s.fader = fader(MASTER, -30, 12, 'Master fader', db => move('master', db), () => flush('master'));
    body.append(s.meter.el, s.fader.el);
    s.value = valueBox('Master, decibels', text => {
      const db = Number(text.replace(',', '.').replace(/db$/i, ''));
      if (Number.isFinite(db)) change({ master_db: Math.max(-30, Math.min(12, half(db))) }); else sync();
    });
    // The pair's two channels, where the master is: what goes left and right when the stream takes the board's pair.
    s.pair = node('div', ''); s.pair.className = 'desk-pair';
    s.sides = ['Left', 'Right'].map((side, index) => {
      const pick = document.createElement('select'); pick.setAttribute('aria-label', `The stereo pair’s ${side.toLowerCase()} channel`);
      pick.onchange = () => { const pair = [...mix().pair]; pair[index] = Number(pick.value); change({ pair }); };
      const line = node('label', `${side[0]} `); line.append(pick); s.pair.append(line);
      return pick;
    });
    s.number = node('span', ''); s.number.className = 'desk-number';
    s.name = node('span', 'Master'); s.name.className = 'desk-name';
    s.el.append(s.clip, body, s.value, s.pair, s.number, s.name);
    return s;
  }

  function build(count) {
    strips.length = 0;
    for (let channel = 1; channel <= count; channel++) strips.push(strip(channel));
    master = master || masterStrip();
    console_.replaceChildren(scale, ...strips.map(s => s.el), master.el);
  }

  // ---- changes: the faders, mutes, the master, the pair and the meters' choice (an operator's too) ----
  function move(channel, db) {
    const m = mix(), was = pending.has(channel) ? pending.get(channel) : channel === 'master' ? m.master_db : (m.gains_db[String(channel)] ?? 0);
    if (db === was) return;                                   // no move: nothing sent
    pending.set(channel, db);
    sync();
    if (!sending.has(channel)) post(channel);
  }
  async function post(channel) {
    const db = pending.get(channel);
    if (db === undefined) return;
    const body = channel === 'master' ? { master_db: db } : { gain: { channel, db } };
    const going = api('/api/desk/mix', { method: 'POST', body: JSON.stringify(body) });
    sending.set(channel, db);
    try { state = await going; said = ''; } catch (error) { said = error.message; pending.delete(channel); }
    sending.delete(channel);
    // Moved again while that was on its way: the newest goes now; otherwise the manager has it.
    if (pending.has(channel) && pending.get(channel) !== db) post(channel);
    else pending.delete(channel);
    paint();
  }
  // The fader let go: whatever is still to be sent goes (a POST on its way sends the newest after it).
  function flush(channel) { if (!sending.has(channel) && pending.has(channel)) post(channel); }
  async function change(body) {
    busy = true; paint();
    try { state = await api('/api/desk/mix', { method: 'POST', body: JSON.stringify(body) }); said = ''; }
    catch (error) { said = error.message; }
    finally { busy = false; paint(); }
  }
  async function clear(channel) {
    try { state = await api('/api/desk/clips', { method: 'POST', body: JSON.stringify(channel == null ? {} : { channel }) }); if (latest) latest.clips = pickClips(state); }
    catch (error) { said = error.message; }
    paint();
  }
  const pickClips = s => Object.fromEntries((s.meters || []).filter(m => m.clip_at).map(m => [String(m.channel), { at: m.clip_at, count: m.clips }]));

  // ---- drawing what the manager says ----
  function sync() {
    if (!state) return;
    const m = mix(), count = strips.length, pair = m.mode === 'pair', clips = latest?.clips || pickClips(state);
    for (const s of strips) {
      const c = s.channel, key = String(c), n = named(c), lab = label(c);
      const gain = pending.has(c) ? pending.get(c) : m.gains_db[key] === undefined ? 0 : m.gains_db[key];
      const out = gain === null, muted = m.muted.includes(c), inPair = m.pair.includes(c);
      s.el.classList.toggle('muted', muted); s.el.classList.toggle('left-out', out && !pair);
      s.el.classList.toggle('not-in-pair', pair && !inPair); s.el.classList.toggle('in-pair', pair && inPair);
      s.el.dataset.colour = n.colour || '';
      s.name.textContent = n.name || `Ch ${c}`; s.name.title = lab;
      s.number.textContent = pair && inPair ? `${c} ${m.pair[0] === c ? 'L' : 'R'}` : String(c);
      s.fader.el.classList.toggle('off', out || pair);
      s.fader.el.setAttribute('aria-label', `${lab}: fader${pair ? ' (not used while the stream takes the board’s stereo pair)' : ''}`);
      s.fader.el.setAttribute('aria-disabled', String(out || pair));
      s.fader.set(out ? -60 : gain);
      if (out) s.fader.el.setAttribute('aria-valuetext', 'left out');
      s.meter.el.setAttribute('aria-label', `${lab}: level`);
      if (document.activeElement !== s.value) s.value.value = pair ? (inPair ? 'pair' : '—') : out ? 'out' : shown(gain);
      s.value.disabled = pair; s.value.setAttribute('aria-label', `${lab}: fader in decibels (out: left out of the stream’s mix)`);
      s.mute.setAttribute('aria-pressed', String(muted)); s.mute.setAttribute('aria-label', `Mute ${lab}`);
      s.mute.disabled = busy || (pair && !inPair);
      s.out.setAttribute('aria-pressed', String(out)); s.out.disabled = busy || pair;
      s.out.setAttribute('aria-label', out ? `Put ${lab} back in the stream’s mix, at 0 dB` : `Leave ${lab} out of the stream’s mix`);
      s.out.title = out ? 'Left out of the stream’s mix: press to put it back in at 0 dB' : 'Leave it out of the stream’s mix (a mute keeps its fader; out does not)';
      const clip = clips[key];
      s.clip.classList.toggle('held', !!clip);
      s.clip.setAttribute('aria-label', clip ? `${lab}: clipped at ${clock(clip.at)}${clip.count > 1 ? `, ${clip.count} times` : ''}. Press to clear` : `${lab}: no clip`);
      s.clip.title = clip ? `Clipped at ${clock(clip.at)}${clip.count > 1 ? ` (${clip.count} times since cleared)` : ''}: press to clear` : 'No clip since cleared';
      s.clip.textContent = clip ? clock(clip.at).replace(/\s?[AP]M$/i, '') : '';
      const own = m.auto && !pair ? autoOf(c) : null;
      s.auto.hidden = !own;
      if (own) { s.auto.textContent = own.gain_db == null ? 'kept out' : `auto ${shown(own.gain_db)}`; s.auto.title = `Set by itself: ${own.state}. The fader is a trim on top.`; }
      feeds(s); heard(s);
    }
    if (master) {
      const db = pending.has('master') ? pending.get('master') : m.master_db;
      master.fader.set(db);
      if (document.activeElement !== master.value) master.value.value = shown(db);
      master.pair.hidden = !pair;
      for (const [index, pick] of master.sides.entries()) {
        if (document.activeElement === pick && pick.options.length) continue;
        const most = Math.max(count, ...m.pair);
        pick.replaceChildren(...Array.from({ length: most }, (_, i) => { const o = node('option', named(i + 1).name ? `${i + 1} ${named(i + 1).name}` : String(i + 1)); o.value = String(i + 1); return o; }));
        pick.value = String(m.pair[index]); pick.disabled = busy;
      }
    }
    mode.value = m.mode; mode.disabled = busy;
    for (const b of points) { b.setAttribute('aria-checked', String(m.meter_point === b.dataset.value)); b.disabled = busy; }
    clearAll.disabled = !Object.keys(clips).length;
  }

  // Each frame of levels: from the socket (or the demo), else from the last GET.
  function levels(frame) {
    latest = frame;
    const m = mix(), pair = m.mode === 'pair', after = m.meter_point === 'fader';
    strips.forEach((s, i) => {
      let [rms, pk] = frame.levels?.[i] || [null, null];
      const key = String(s.channel), gain = pending.has(s.channel) ? pending.get(s.channel) : m.gains_db[key] === undefined ? 0 : m.gains_db[key];
      if (after) {
        // After the strip's fader: its gain added; nothing when muted, left out, or not one of the pair.
        const silent = m.muted.includes(s.channel) || (pair ? !m.pair.includes(s.channel) : gain === null);
        if (silent) rms = pk = null;
        else if (!pair) {
          const own = m.auto ? autoOf(s.channel) : null, all = own ? own.gain_db == null ? null : gain + own.gain_db : gain;
          rms = rms == null || all == null ? null : Math.round((rms + all) * 10) / 10; pk = pk == null || all == null ? null : Math.round((pk + all) * 10) / 10;
        }
      }
      s.meter.set(rms, pk);
    });
    if (master) {
      const [rms, pk] = frame.mix || [null, null];
      master.meter.set(rms, pk);
      master.meter.el.title = frame.mix ? 'The stream’s mix of the desk (its faders, mutes and master), as it comes in' : 'The stream’s mix is metered while the desk leads the programme’s sound';
    }
    if (frame.clips && JSON.stringify(frame.clips) !== clipsDrawn) { clipsDrawn = JSON.stringify(frame.clips); sync(); }
  }
  let clipsDrawn = '';

  function paint() {
    if (!state) return;
    const s = state.settings, heard = state.state === 'receiving', count = state.channels || s.channels;
    // The one line always seen: is the node heard, and how well.
    const t = state.totals;
    health.textContent = state.state === 'receiving'
      ? `Receiving ${state.channels} channel${state.channels === 1 ? '' : 's'} from ${state.sender}${t ? ` · ${state.loss_percent}% lost` : ''}${state.drift_ppm != null ? ` · the mixer’s clock ${state.drift_ppm > 0 ? '+' : ''}${state.drift_ppm} ppm` : ''}${state.jitter_ms != null ? ` · jitter ${state.jitter_ms} ms` : ''}`
      : state.state === 'off' ? 'Not listening for the audio node: switch it on under Connection, below.'
        : state.state === 'waiting' ? 'Listening for the audio node; nothing has arrived yet.'
          : `${state.state === 'ended' ? 'The node stopped sending' : 'Not heard just now'}: last heard ${ago(state.heard_ago_s)} ago.`;
    health.className = heard ? 'activity done' : state.state === 'off' ? 'activity' : 'activity failed';
    problems.replaceChildren(...[state.problem, ...(state.problems || [])].filter(Boolean).map(p => { const line = node('p', p); line.className = 'recording-warning'; return line; }));
    if (count && (strips.length !== count)) build(count);
    if (!count) console_.replaceChildren();
    tools.hidden = console_.hidden = !count;
    sync();
    if (!socketOpen && !demoTimer && state.meters) levels({ levels: state.meters.map(m => [m.rms_db, m.peak_db]), clips: pickClips(state) });
    legend.hidden = !count;
    legend.textContent = `Each strip: the clip light (held until cleared, with when it last clipped), its level (RMS the bar, its peak the mark, held 1.5 s) ${mix().meter_point === 'fader' ? 'after its fader' : 'as it comes from the desk'}, `
      + 'its fader (-60 to +12 dB; drag, or the arrow keys; double-click or 0 for unity), Mute (its fader kept), and Out (left out of the stream’s mix altogether). The master is at the right.'
      + (mix().mode === 'pair' ? ' The stream takes the board’s stereo pair as it comes: the faders wait, and the pair’s two channels are chosen under the master.' : '');
    leadsLine.textContent = state.leads ? `The desk leads the programme’s sound now${state.leads === 'joined' ? ', the cameras joining it' : ''}: what these faders and mutes do is heard, each change ramped over 50 ms. On air or not, and why, is on Programme sound.`
      : 'The desk does not lead the programme’s sound: these faders and mutes set its mix for when it does (Programme sound, led by the mixing desk).';
    tapLine.textContent = `Where these channels are tapped on the desk — ${state.tap_says}.`;
    paintAuto(); paintIdent(); paintPairs();
    paintSetup(); paintConnection(); paintCapture();
    message.textContent = said; message.className = said ? 'recording-warning' : '';
  }

  // ---- The channels balanced by themselves (deskauto.py) ----
  let autoDrawn = '';
  function paintAuto() {
    const m = mix(), a = state.auto, drawn = JSON.stringify([m.auto, m.auto_hold, m.room, m.mode, a && [a.no_role, a.heard, a.going, a.problem, a.room], busy, state.leads]);
    if (drawn === autoDrawn) return;
    autoDrawn = drawn;
    if (m.mode === 'pair') { autoLine.replaceChildren(node('small', 'The stream takes the board’s own stereo pair, so there are no channels to balance here.')); return; }
    const tick = (id, on, text, body) => {
      const l = node('label', ''), box = document.createElement('input');
      box.type = 'checkbox'; box.id = id; box.checked = on; box.disabled = busy; box.onchange = () => change(body(box.checked));
      l.append(box, ` ${text}`); return l;
    };
    const parts = [tick('desk-auto-on', m.auto, 'Mix the channels by themselves', on => ({ auto: on }))];
    if (m.auto) {
      parts.push(tick('desk-auto-hold', m.auto_hold, 'Hold it where it is', on => ({ auto_hold: on })), tick('desk-auto-room', m.room, 'Room and crowd from the leading phone', on => ({ room: on })));
      const again = node('button', 'New band'); again.type = 'button'; again.disabled = busy; again.title = 'Forget what was learned of these channels’ levels, and listen again';
      again.onclick = () => change({ auto_again: true });
      parts.push(again);
      const none = a?.no_role || [];
      const line = !state.leads ? 'Waiting: it works while the desk leads the programme’s sound (Programme sound, led by the mixing desk).'
        : !a?.going ? 'Starting.' : `${a.heard} channel${a.heard === 1 ? '' : 's'} heard playing and set. The faders are trims on top.`;
      parts.push(node('small', line));
      if (none.length) { const warn = node('small', `No role yet: ${none.map(label).join(', ')}. ${none.length === 1 ? 'It is' : 'They are'} mixed as an instrument, talkback included: identify the channels, or set roles under Set up.`); warn.className = 'recording-warning'; parts.push(warn); }
      if (a?.problem) parts.push(node('small', a.problem));
    } else parts.push(node('small', 'Each channel is brought to its place by its role and how loud it is, the voice kept clear of the band, talkback kept out, and the stream brought to its loudness. Your faders come back when it is switched off.'));
    autoLine.replaceChildren(...parts);
  }

  // ---- Sound-check identification: started and stopped by a person; each strip says what was heard on it ----
  let identDrawn = '';
  function paintIdent() {
    const i = ident(), run = i.run, heardNow = state.state === 'receiving';
    identify.textContent = i.running ? 'Stop identifying' : run ? 'Identify again' : 'Identify the channels at sound check';
    identify.setAttribute('aria-pressed', String(!!i.running));
    identify.disabled = busy || (!i.running && !heardNow);
    identify.title = i.running ? 'Stop listening: what was heard stays proposed until the next run' : heardNow ? `Listens to each channel on its own while the band line-checks and plays (at most ${i.minutes} minutes), and proposes what it carries` : 'The desk is not heard: switch the node on under Connection';
    const key = JSON.stringify([i.running, run, i.model, i.model_problem, i.on_air, (i.channels || []).map(f => [f.state, f.proposal?.sure]), admin(), busy, i.cpu_percent, state.sees]);
    if (key === identDrawn) return;
    identDrawn = key;
    if (!run) { identLine.replaceChildren(); identLine.hidden = true; return; }
    identLine.hidden = false;
    const found = i.channels || [], proposed = found.filter(f => f.proposal), sure = proposed.filter(f => f.proposal.sure), alone = found.filter(f => f.alone);
    const left = Math.max(0, Math.round((run.ends_at - Date.now() / 1000) / 60));
    const head = node('p', i.running ? `Identifying since ${clock(run.started_at)}, started by ${run.by}; it stops by itself at ${clock(run.ends_at)}, ${left} min from now. Play each channel alone, then together: a channel heard alone counts ${i.alone_weight} times one heard with the band.`
      : `Identified at sound check from ${clock(run.started_at)}: ${run.ended ? `${run.ended.why} at ${clock(run.ended.at)}` : 'stopped'}.`);
    const counts = node('p', `${proposed.length} of ${found.length} channel${found.length === 1 ? '' : 's'} proposed, ${sure.length} sure (${percent(i.sure_at)} or more); ${alone.length} heard alone.${i.cpu_percent != null ? ` Listening takes ${i.cpu_percent}% of a core.` : ''}`);
    const parts = [head, counts];
    const all = node('button', `Accept all that are sure (${percent(i.sure_at)} or more): ${sure.length}`); all.type = 'button';
    all.disabled = !admin() || busy || !sure.length;
    all.onclick = () => identifySend('/api/desk/identify/accept', { sure: true }, `${sure.length} channel${sure.length === 1 ? '' : 's'} accepted.`);
    parts.push(all);
    const notes = [];
    if (!i.model) notes.push(`The sound model is not used (${i.model_problem || 'not loaded'}): the guesses come from measurements alone, so they are coarser: voice, guitar and keys are not told apart, and drums are told by how they sound only.`);
    if (i.on_air) notes.push('The desk is on air: listening at a slower pace, so the programme mix comes first.');
    notes.push('Proposals only: nothing changes until accepted. A name is proposed only for a strip with none; two voices are proposed as “vocal”, and which is the lead is yours to say (Set up). Talkback is never guessed from its sound.');
    if (!admin()) notes.push('Accepting or saying no is the administrator’s, as the names and feed labels are: you can start and stop the listening and see what it hears.');
    // Then the cameras (camerasees.py): asked what they see once channels are accepted, so what each shows is waiting too.
    const sees = state.sees;
    if (sees?.supported) {
      const cams = node('p', sees.running ? 'Looking at the cameras now, to suggest what each one shows…'
        : sees.waiting ? `${sees.waiting} camera suggestion${sees.waiting === 1 ? '' : 's'} waiting: ` : sees.finished ? 'The cameras were looked at: ' : sees.model ? 'Once channels are accepted, the cameras are looked at to suggest what each shows: ' : '');
      if (!sees.running && (sees.waiting || sees.finished || sees.model)) { const go = node('a', 'Cameras › What the cameras see'); go.href = '/cameras'; cams.append(go); }
      if (cams.textContent) parts.push(cams);
      for (const u of sees.unseen || []) { const line = node('small', `No camera shows the ${u.name.toLowerCase()} (${u.channels}): its channel cannot steer the shots until one does.`); parts.push(line); }
      parts.push(node('small', 'Accepted channels steer the director by themselves: each one’s level says when its instrument plays and who takes a solo (Director › Hear each instrument from its own channel).'));
    }
    for (const n of notes) { const line = node('small', n); parts.push(line); }
    identLine.replaceChildren(...parts);
  }
  let pairDrawn = '';
  function paintPairs() {
    const pairing = state.pairing || [], key = JSON.stringify([pairing.map(p => [p.state, p.applied, p.sure, Math.round(p.apart_s / 5), p.pairs]), admin(), busy]);
    if (key === pairDrawn) return;
    pairDrawn = key;
    pairLine.hidden = !pairing.length;
    const parts = [];
    for (const p of pairing) {
      const who = p.pairs.map(x => `${x.name} shows ${x.channels}`).join('; ');
      let line;
      if (p.applied) line = node('p', `${p.name}: paired by watching who plays: ${who}. Each camera now follows its own player, solos too. To change it, link or unlink under Set up.`);
      else if (p.state === 'one player') line = node('p', `${p.name}: ${p.channels.join(', ')} rise and fall together, so they are one player: nothing to pair.`);
      else if (p.state === 'paired') {
        line = node('p', `${p.name}: by watching who plays, a guess (${percent(p.certainty)}): ${who}. `);
        const yes = node('button', 'Pair them so'); yes.type = 'button'; yes.disabled = !admin() || busy;
        yes.onclick = () => identifySend('/api/desk/pair', { instrument: p.instrument }, `${p.name}: paired.`);
        line.append(yes);
      } else if (p.state === 'unsure') line = node('p', `${p.name}: ${p.channels.join(', ')}: watching the cameras showing it; their pictures do not yet follow one player each clearly enough to pair.`);
      else line = node('p', `${p.name}: ${p.channels.join(', ')} and the cameras showing it: watching who plays which (${Math.round(p.apart_s)} of ${p.needed_s} s heard apart; each one playing alone at the line check is quickest).`);
      parts.push(line);
    }
    if (pairing.length) parts.push(node('small', 'Two players of one instrument: each camera is paired with the channel its picture moves with, and a sure pairing is put on the strips by itself. Not tried with a real band.'));
    pairLine.replaceChildren(...parts);
  }
  async function identifySend(path, body, done) {
    busy = true; paint();
    try { state = await api(path, { method: 'POST', body: JSON.stringify(body) }); said = done; }
    catch (error) { said = error.message; }
    finally { busy = false; setupDrawn = ''; identDrawn = ''; pairDrawn = ''; paint(); }
  }

  // ---- Set up: names, colours (typed by hand: reading them from the mixer is later work) and the tap point ----
  let setupDrawn = '';
  function paintSetup() {
    const s = state.settings, count = state.channels || s.channels, key = JSON.stringify([s.strips, s.tap, count, admin(), busy, state.cameras, state.proposals]);
    if (key === setupDrawn || setup.contains(document.activeElement) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
    setupDrawn = key;
    const parts = [];
    const may = admin();
    if (!may) parts.push(node('small', 'Names, colours and where the channels are tapped are the administrator’s, as the rest of the desk’s set-up.'));
    const tap = document.createElement('select'); tap.setAttribute('aria-label', 'Where on the desk the node’s channels are tapped'); tap.disabled = !may || busy;
    for (const [value, text] of Object.entries(state.taps || {})) { const o = node('option', text); o.value = value; o.selected = s.tap === value; tap.append(o); }
    tap.onchange = () => setupSend({ tap: tap.value });
    const tapRow = node('p', 'Tapped on the desk: '); tapRow.append(tap, node('small', 'Said by you, as the desk is set up: nothing here can tell. On an MR18, the USB sends are chosen in its routing (USB returns and sends).'));
    parts.push(tapRow);
    const grid = node('div', ''); grid.className = 'desk-names';
    const rows = [];
    for (let channel = 1; channel <= count; channel++) {
      const n = s.strips[String(channel)] || {};
      const name = document.createElement('input'); name.maxLength = 16; name.value = n.name || ''; name.placeholder = `Ch ${channel}`; name.disabled = !may || busy;
      name.setAttribute('aria-label', `Channel ${channel}: name`);
      const colour = document.createElement('select'); colour.disabled = !may || busy; colour.setAttribute('aria-label', `Channel ${channel}: colour`);
      for (const c of ['', ...(state.colours || [])]) { const o = node('option', c || 'no colour'); o.value = c; o.selected = (n.colour || '') === c; colour.append(o); }
      const role = document.createElement('select'); role.disabled = !may || busy; role.setAttribute('aria-label', `Channel ${channel}: role`);
      for (const [value, text] of [['', 'no role'], ...Object.entries(state.roles || {})]) { const o = node('option', text); o.value = value; o.selected = (n.role || '') === value; role.append(o); }
      const row = node('label', ''); row.className = 'desk-name-row'; row.dataset.colour = n.colour || '';
      colour.onchange = () => { row.dataset.colour = colour.value; };
      row.append(node('span', String(channel)), name, colour, role);
      // Its feed label: the cameras that show this channel's source, each a toggle, and No to a proposed one.
      const links = node('div', ''); links.className = 'desk-name-feeds'; links.setAttribute('role', 'group'); links.setAttribute('aria-label', `Channel ${channel}: cameras that show it`);
      const have = n.cameras || [], proposed = state.proposals?.[String(channel)] || [];
      for (const cam of state.cameras || []) {
        const on = have.includes(cam.id), b = node('button', proposed.includes(cam.id) ? `${cam.name}?` : cam.name); b.type = 'button';
        b.className = 'desk-feed-toggle' + (proposed.includes(cam.id) ? ' proposed' : ''); b.style.setProperty('--camera', cameraColour(cam));
        b.setAttribute('aria-pressed', String(on)); b.disabled = !may || busy;
        b.title = `${cam.name}: ${cam.shows.join(', ') || 'nothing given to show'}${proposed.includes(cam.id) ? ' (proposed from the name)' : ''}`;
        b.onclick = () => setupSend({ strips: { [String(channel)]: { cameras: on ? have.filter(id => id !== cam.id) : [...have, cam.id] } } }, on ? `${cam.name} unlinked.` : `${cam.name} linked.`);
        links.append(b);
        if (proposed.includes(cam.id)) {
          const no = node('button', 'No'); no.type = 'button'; no.className = 'desk-feed-no'; no.disabled = !may || busy;
          no.setAttribute('aria-label', `Do not link ${cam.name} to channel ${channel}`);
          no.onclick = () => setupSend({ strips: { [String(channel)]: { declined: [...(n.declined || []), cam.id] } } }, 'Not proposed again.');
          links.append(no);
        }
      }
      grid.append(row, links); rows.push({ channel, name, colour, role, was: n });
    }
    const saveNames = node('button', 'Save names, colours and roles'); saveNames.type = 'button'; saveNames.disabled = !may || busy;
    saveNames.onclick = () => {
      const strips = {};
      for (const r of rows) {
        const name = r.name.value.trim(), colour = r.colour.value || null, role = r.role.value || null;
        if (name !== (r.was.name || '') || colour !== (r.was.colour || null) || role !== (r.was.role || null)) strips[String(r.channel)] = { name, colour, role };
      }
      if (Object.keys(strips).length) setupSend({ strips }, 'Names saved.'); else { said = 'Nothing changed.'; paint(); }
    };
    // Many at once: a list pasted from the desk's own scene, a spreadsheet or the band's input list.
    const paste = document.createElement('textarea'); paste.rows = 4; paste.disabled = !may || busy; paste.placeholder = 'Kick\nSnare\nHi-hat\n…';
    paste.setAttribute('aria-label', 'Names, one a line, from the channel given');
    const from = document.createElement('input'); from.type = 'number'; from.min = 1; from.max = 64; from.value = 1; from.disabled = !may || busy; from.setAttribute('aria-label', 'The first line’s channel');
    const putIn = node('button', 'Name them'); putIn.type = 'button'; putIn.disabled = !may || busy;
    putIn.onclick = () => {
      const lines = paste.value.replace(/\r/g, '').split('\n'), first = Math.max(1, Math.round(Number(from.value)) || 1);
      while (lines.length && !lines.at(-1).trim()) lines.pop();
      if (!lines.length) return;
      if (first + lines.length - 1 > 64) { said = `That is ${lines.length} names from channel ${first}: past channel 64.`; paint(); return; }
      const long = lines.find(l => l.trim().length > 16);
      if (long) { said = `“${long.trim()}” is longer than 16 characters: a scribble strip’s name is short.`; paint(); return; }
      setupSend({ strips: Object.fromEntries(lines.map((l, i) => [String(first + i), { name: l.trim() }])) }, `${lines.length} channel${lines.length === 1 ? '' : 's'} named.`);
    };
    const pasteRow = node('div', ''); pasteRow.className = 'desk-paste';
    const fromLabel = node('label', 'from channel '); fromLabel.append(from);
    pasteRow.append(node('span', 'Paste names, one a line (a blank line clears that channel’s):'), paste, fromLabel, putIn);
    parts.push(node('p', 'Names and colours, as on the desk’s scribble strips: shown on each strip, under Programme sound, and wherever a channel is named. Typed here; read from the mixer itself is not built yet. '
      + 'A role says what the channel carries (a lead vocal, the kick, playback, talkback…): set here, or accepted from what Identify the channels at sound check heard. Lead vocal is set here only: two voices sound alike. '
      + 'Under each, the cameras that show that channel’s source (its feed label, pressed to link or unlink at once): shown on the strip in the camera’s colour, with what it shows and ON AIR on the one going out. '
      + 'A camera whose “what it shows” shares a word with the name (Vox and the singer, Kick and the drums) is proposed with a ?: press it to link it, or No. A pasted list leaves the links alone.'), grid, saveNames, pasteRow);
    setupBody.replaceChildren(...parts);
    const named_ = Object.values(s.strips).filter(n => n.name).length;
    setupSummary.replaceChildren(document.createTextNode('Set up '), node('span', `· ${named_} of ${count} channels named · tapped ${(state.taps || {})[s.tap] || s.tap}`));
  }
  async function setupSend(body, done = 'Saved.') {
    busy = true; said = 'Saving…'; paint();
    try { state = await api('/api/desk', { method: 'POST', body: JSON.stringify(body) }); said = done; }
    catch (error) { said = error.message; }
    finally { busy = false; setupDrawn = ''; paint(); }
  }

  // ---- Connection: the node's address, port and channels, and how well it is heard (the administrator's) ----
  const on = document.createElement('input'); on.type = 'checkbox'; on.id = 'desk-on';
  const host = document.createElement('input'); host.placeholder = 'node name.local'; host.size = 18; host.setAttribute('aria-label', 'The audio node’s name, such as mcvsaid-audio-01.local, followed when its address changes (an address is not followed; empty: take it from any sender)');
  const port = document.createElement('input'); port.type = 'number'; port.min = 1024; port.max = 65534; port.setAttribute('aria-label', 'Port the node sends to');
  const channels = document.createElement('input'); channels.type = 'number'; channels.min = 1; channels.max = 64; channels.setAttribute('aria-label', 'Channels the node should send');
  const save = document.createElement('button'); save.textContent = 'Save'; save.type = 'submit';
  const onLabel = document.createElement('label'); onLabel.htmlFor = on.id; onLabel.textContent = ' Listen for the audio node ';
  form.append(on, onLabel, node('span', ' from '), host, node('span', ' on port '), port, node('span', ' (its sender reports on the next) · channels '), channels, save,
    node('small', ' Set the node to send to this computer’s address and port (its relay target); 18 channels for an MR18. With a name or address given, sound from anyone else is left out. Nothing is ever sent back to the node.'));
  for (const input of [host, port, channels]) input.oninput = () => { editing = true; };
  on.onchange = () => setupSend({ on: on.checked });
  form.onsubmit = event => {
    event.preventDefault(); editing = false;
    setupSend({ on: on.checked, host: host.value.trim(), port: Math.round(Number(port.value)) || 5004, channels: Math.round(Number(channels.value)) || 18 });
  };
  function paintConnection() {
    const s = state.settings;
    for (const input of [on, host, port, channels, save]) input.disabled = busy || !admin();
    if (!editing && !form.contains(document.activeElement)) { on.checked = s.on; host.value = s.host; port.value = s.port; channels.value = s.channels; }
    connectionSummary.replaceChildren(document.createTextNode('Connection '), node('span', `· ${s.on ? (state.capture?.settings?.on && s.host === '127.0.0.1' ? `captured on this computer from ${state.capture.settings.device}` : `port ${s.port}${s.host ? ` from ${s.host}` : ''}`) + `, ${s.channels} channels` : 'not listening'}`));
    const lines = [];
    if (state.totals) {
      const t = state.totals, gap = (state.gaps || []).at(-1), restart = (state.restarts || []).at(-1);
      lines.push(node('p', `${state.packets_per_s ?? '—'} packets a second · ${state.held_s} s held for the mix · lost on the way: ${t.lost} packet${t.lost === 1 ? '' : 's'} (${state.loss_percent}%) in ${t.gaps} gap${t.gaps === 1 ? '' : 's'}, ${Math.round(t.lost_frames / 48)} ms of silence put in their place`
        + `${gap ? `, the last at ${clock(gap.at)} (${gap.ms} ms)` : ''} · ${t.late} late · jitter ${state.jitter_ms} ms`
        + `${t.restarts ? ` · the node began again ${t.restarts} time${t.restarts === 1 ? '' : 's'}${restart ? `, last at ${clock(restart.at)} after ${restart.away_ms} ms away` : ''}` : ''}.`));
      lines.push(node('p', `The mixer’s clock: ${state.drift_ppm == null ? (state.reports ? `measured once its sender reports span 30 s (${state.reports_span_s ?? 0} s so far)` : 'no sender report yet')
        : `${state.drift_ppm > 0 ? '+' : ''}${state.drift_ppm} parts in a million against true time${state.drift_sure_ppm != null ? ` (±${state.drift_sure_ppm})` : ''}, from ${state.reports} sender reports`}`
        + `${state.drift_here_ppm != null ? `; ${state.drift_here_ppm > 0 ? '+' : ''}${state.drift_here_ppm} against this computer’s` : ''}`
        + `${state.delay_ms != null ? ` · arrives ${state.delay_ms} ms after the node stamped it` : ''}`
        + `${state.cpu_percent != null ? ` · receiving takes ${state.cpu_percent}% of a core${state.meter_cpu_percent != null ? `, the meters ${state.meter_cpu_percent}%` : ''}` : ''}.`));
    }
    status.replaceChildren(...lines);
  }

  // ---- Or captured on this computer: an interface plugged in here, as the node would send it (the administrator's) ----
  const captureOn = document.createElement('input'); captureOn.type = 'checkbox'; captureOn.id = 'desk-capture-on';
  const captureLabel = document.createElement('label'); captureLabel.htmlFor = captureOn.id; captureLabel.textContent = ' Or capture it on this computer from ';
  const captureDevice = document.createElement('select'); captureDevice.setAttribute('aria-label', 'The input to capture: a mixer’s USB or an audio interface plugged into this computer');
  const captureChannels = document.createElement('input'); captureChannels.type = 'number'; captureChannels.min = 0; captureChannels.max = 64;
  captureChannels.setAttribute('aria-label', 'How many of its channels (0: all it has)');
  const captureSave = document.createElement('button'); captureSave.textContent = 'Save'; captureSave.type = 'submit';
  let captureEditing = false;
  captureForm.append(captureOn, captureLabel, captureDevice, node('span', ' · channels '), captureChannels, captureSave,
    node('small', ' With no audio node: the mixer’s USB plugged into this computer, captured at its own 48 kHz and sent to the desk as the node’s stream, every channel kept while OBS records, for the multitrack export. 0 channels takes all it has. Switched on, the desk listens to this computer only.'));
  captureDevice.onchange = () => { captureEditing = true; };
  captureChannels.oninput = () => { captureEditing = true; };
  async function captureSend(body) {
    busy = true; said = 'Saving…'; paint();
    try { state = await api('/api/desk/capture', { method: 'POST', body: JSON.stringify(body) }); said = 'Saved.'; captureEditing = false; }
    catch (error) { said = error.message; }
    finally { busy = false; paint(); }
  }
  captureOn.onchange = () => captureSend({ on: captureOn.checked, device: captureDevice.value, channels: Math.round(Number(captureChannels.value)) || 0 });
  captureForm.onsubmit = event => {
    event.preventDefault();
    captureSend({ on: captureOn.checked, device: captureDevice.value, channels: Math.round(Number(captureChannels.value)) || 0 });
  };
  function paintCapture() {
    const c = state.capture || { settings: { on: false, device: '', channels: 0 }, devices: [], running: false };
    const s = c.settings, devices = c.devices || [];
    for (const input of [captureOn, captureDevice, captureChannels, captureSave]) input.disabled = busy || !admin();
    if (!captureEditing && !captureForm.contains(document.activeElement)) {
      const names = devices.map(d => d.name);
      if (s.device && !names.includes(s.device)) names.unshift(s.device);
      const options = names.map(name => {
        const d = devices.find(x => x.name === name);
        const option = document.createElement('option'); option.value = name;
        option.textContent = d ? `${name} (${d.channels} in${d.rate && d.rate !== 48000 ? `, ${d.rate / 1000} kHz` : ''})` : `${name} (not connected)`;
        return option;
      });
      if (s.on && !s.device && names.length) { const pick = document.createElement('option'); pick.value = ''; pick.textContent = 'choose the input'; options.unshift(pick); }
      if (!options.length) { const none = document.createElement('option'); none.value = ''; none.textContent = c.running ? 'no input found' : 'listed once switched on'; options.push(none); }
      captureDevice.replaceChildren(...options);
      captureDevice.value = s.device || (s.on ? '' : names[0] || '');
      captureOn.checked = s.on; captureChannels.value = s.channels;
    }
    const lines = [];
    if (s.on || c.running) {
      const words = { capturing: `capturing ${c.channels} channel${c.channels === 1 ? '' : 's'} of “${c.device}”`, waiting: 'waiting for the input', off: 'no input chosen', unavailable: 'it cannot capture here', stopped: 'its service is not running' };
      let line = `This computer: ${words[c.state] || c.state || '—'}`;
      if (c.state === 'capturing') line += ` · ${c.xruns} overrun${c.xruns === 1 ? '' : 's'}${c.restarts ? ` · opened again ${c.restarts} time${c.restarts === 1 ? '' : 's'}` : ''}${c.cpu_percent != null ? ` · ${c.cpu_percent}% of a core` : ''}`;
      const r = c.recording;
      if (r) line += r.refused ? ' · the backup is not being recorded (too little space)' : ` · keeping every channel for ${r.show}${r.stopping ? ' (finishing)' : ''}, segment ${(r.segment ?? 0) + 1}${r.late_s ? `, from ${r.late_s} s after the margin` : ''}`;
      else if (c.state === 'capturing') line += ` · kept while OBS records (${c.free_gb ?? '—'} GB free)`;
      lines.push(node('p', line + '.'));
      for (const problem of [c.problem, c.why_not, c.service_problem].filter(Boolean)) lines.push(node('p', problem));
    }
    captureStatus.replaceChildren(...lines);
  }

  // ---- the levels, pushed while the tab shows and the node is heard ----
  function listen(showing) {
    const wanted = showing && !document.hidden && state?.settings?.on;
    if (window.concertDemo?.deskMeters) {
      // The demonstration: no manager behind it, its own frames at the same rate.
      if (wanted && !demoTimer) demoTimer = setInterval(() => levels(window.concertDemo.deskMeters()), 40);
      if (!wanted && demoTimer) { clearInterval(demoTimer); demoTimer = null; }
      return;
    }
    if (!wanted) { clearTimeout(retry); retry = null; if (socket) socket.close(); return; }
    if (socket || retry) return;
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/desk/meters`);
    socket.onopen = () => { socketOpen = true; };
    socket.onmessage = event => { try { levels(JSON.parse(event.data)); } catch { /* a frame that is not one: the next will be */ } };
    socket.onclose = () => { socket = null; socketOpen = false; retry = setTimeout(() => { retry = null; refresh(); }, 2000); };
  }

  async function refresh() {
    const showing = typeof part !== 'undefined' && part === '/sound' && soundTab === 'desk' && csrf;
    panel.hidden = !showing;
    if (showing && !busy && !sending.size) {
      try { state = await api('/api/desk'); paint(); }
      catch (error) { said = error.message; message.textContent = said; }
    }
    listen(showing);
  }
  document.addEventListener('sound-section', refresh);
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('concert-fed', () => { if (state && !panel.hidden) sync(); });       // the tally, as soon as it is known
  setInterval(refresh, 3000);
  refresh();
})();
