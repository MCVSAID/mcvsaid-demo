'use strict';
// Set up › Calibrate (calibration.html, calibrate.py): before the show, what is lined up and what is not (preshow.py);
// the address of the calibrate page for a phone, with its QR code;
// the run going on (started from that phone), followed here and stopped from here if need be; and what was measured.
// And "Do what is due from the stage beacon" (calibrate.py, kind 'beacon'): started here, at the PC or on a tablet, its
// questions shown and answered here, and nobody walked on stage; what the beacon could not do is listed for the phone.
// And OBS itself (obsapp.py): closed, it is said first in Before the show and on the Stage beacon card, with Start OBS.
(() => {
  const $ = selector => document.querySelector(selector);
  let session = null, timer = null, drawn = '', going = null, obs = null;
  function node(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; }
  // How far sound is from its picture, in words; and a moment, with its day when that is not today (a timing kept may be days old).
  const late = ms => `${Math.abs(ms)} ms ${ms >= 0 ? 'late' : 'early'}`;
  const moment = at => { const d = new Date(at * 1000), clock = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? `at ${clock}` : `on ${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} at ${clock}`; };
  // The programme mix's own timing as the check's last step left it (calibrate.Calibrate.mix_timing): set with the flashes,
  // or by the stage beacon set, checked (left as it was, being as good as right), or read and not set over what is kept.
  function mixTimed(m) {
    const what = m.desk ? 'Mixing desk' : 'Programme mix';       // the desk on air: what a run times is the desk (Manager.mix_timed)
    if (m.by !== 'beacon') return m.trim_ms != null ? `${what}: timing set to ${m.trim_ms} ms` : `${what} not measured: ${m.why}`;
    if (m.state === 'ready') return `${what}: timing left at ${m.trim_ms} ms: it is not due`;
    if (m.state === 'set') return `${what}: timing set to ${m.trim_ms} ms from the stage beacon (it was heard ${late(m.off_ms)} against the leading camera’s picture)`;
    if (m.state === 'checked') return `${what}: timing left at ${m.trim_ms} ms, checked from the stage beacon (heard ${late(m.off_ms)}, within what that reading can tell)`;
    if (m.state === 'left') return `${what}: the stage beacon heard it ${late(m.off_ms)} and set nothing (it is still ${m.trim_ms} ms): ${m.why}`;
    // Read, and further after its picture than any timing can take out (mixlate.py): a problem, said as one.
    if (m.beyond) return `${what}: ${m.problem}`;
    return `${what} not timed from the stage beacon: ${m.why}`;
  }
  async function api(path, body) {
    const response = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session?.csrf || '' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(data.detail || `HTTP ${response.status}`); error.status = response.status; throw error; }
    return data;
  }

  async function enter(found) {
    session = found; window.concert.session = session;
    $('#password').value = ''; $('#login').hidden = true; $('#calibration').hidden = false;
    window.concert.nav(session.role);
    refresh();
  }
  $('#login').onsubmit = async event => {
    event.preventDefault();
    try { await enter(await api('/api/login', { name: $('#username').value, password: $('#password').value })); }
    catch (error) { concert.fail(error); }
  };
  window.concert.resume().then(found => { if (found) enter(found); });

  async function refresh() {
    clearTimeout(timer);
    let state = null;
    try { state = await api('/api/calibrate'); window.concert.polled(true); }
    catch (error) { if (error.status === 401) { location.reload(); return; } window.concert.polled(false); }
    if (state) { obs = state.obs || null; draw(state); }
    try { preshow(await api('/api/preshow')); } catch (error) { if (error.status === 401) { location.reload(); return; } }
    let lit = null;
    try { lit = await api('/api/beacon'); beacon(lit); } catch (error) { if (error.status === 401) { location.reload(); return; } }
    timer = setTimeout(refresh, state?.run?.state === 'running' || lit?.running ? 1000 : 3000);
  }

  function draw(state) {
    going = state.run?.state === 'running' ? state.run : null;
    const sig = JSON.stringify(state);
    if (sig === drawn) return; drawn = sig;
    phone(state); now(state); cameras(state);
  }

  // OBS not answering the manager (obsapp.py, "obs" in GET /api/calibrate): closed, or open and not letting it in. Or
  // answering and frozen (no longer drawing pictures), when what would be measured through it stands still.
  // Switched off (addons.py) it is not away: nothing here says it is, or offers to start it.
  const obsAway = () => obs && !obs.off && (obs.state === 'closed' || obs.state === 'refusing' || obs.state === 'frozen') ? obs : null;
  // Start OBS: asks the manager to open it on its computer and waits for its remote control. An OBS that is open is
  // never started again or restarted, and nothing is put on air or recorded by it.
  const START_OBS = 'Start OBS';
  function startObs() {
    const button = node('button', obs?.starting ? 'Starting OBS…' : START_OBS); button.type = 'button'; button.className = 'primary'; button.disabled = !!obs?.starting;
    button.title = 'Opens OBS on the manager’s computer and waits for its remote control to answer. Nothing is put on air or recorded.';
    button.onclick = async () => {
      button.disabled = true; button.textContent = 'Starting OBS: waiting for its remote control…';
      try {
        const found = await api('/api/obs/start', {});
        obs = found.obs;
        if (found.answered) window.concert.say(found.said); else window.concert.fail(new Error(found.said));
      } catch (error) { window.concert.fail(error); }
      shown = ''; beaconDrawn = ''; drawn = ''; refresh();
    };
    return button;
  }

  // Before the show (preshow.py): each thing with its state, what is known of it, and the one thing to do about it.
  const STATES = { ready: ['Ready', 'ok'], todo: ['Needs doing', 'fail'], unknown: ['Cannot tell', 'warn'], idle: ['Not in use', ''] };
  let shown = '';
  // The page leads with one line and one button; the rest is folded. A fold opened by hand stays open when the list is drawn again.
  const opened = new Set();
  function fold(key, title, said, open) {
    const box = node('details', undefined, 'fold'), summary = node('summary', title);
    if (said) summary.append(node('span', ` ${said}`));
    box.open = opened.has(key) || (!!open && !opened.has(`${key}:shut`));
    summary.onclick = () => { const opening = !box.open; opened[opening ? 'add' : 'delete'](key); opened[opening ? 'delete' : 'add'](`${key}:shut`); };
    box.append(summary); return box;
  }
  const unfold = selector => { const box = $(selector); box.open = true; box.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  // What a run can put right, from the stage beacon or with a phone on stage; the rest of the list is a person's (a charger, a cable).
  const MEASURED = /^(lip-sync|timed|mix-trim|desk-timing|engine-clocks|engine-late|colour|colour-chart)(:|$)/;
  const measurable = i => MEASURED.test(i.id) && (i.state === 'todo' || i.state === 'unknown' && /^(lip-sync|timed):/.test(i.id));
  function preshow(report) {
    // How long Do what is due still waits (its 'in_s') changes every poll: counted down here instead (dueCountdown).
    const lit = report.beacon, wait = lit?.wait;
    const sig = JSON.stringify({ ...report, at: undefined, beacon: lit && { ...lit, wait: wait && { ...wait, in_s: undefined } } });
    if (sig === shown) return; shown = sig;
    const body = $('#preshow-body'); body.replaceChildren();
    const worst = report.counts.todo ? 'todo' : report.counts.unknown ? 'unknown' : 'ready';
    const head = node('p', undefined, 'preshow-said'); head.append(node('span', STATES[worst][0], `badge ${STATES[worst][1]}`), node('b', ` ${report.said}.`));
    body.append(head);
    const all = report.groups.flatMap(group => group.items), away = all.find(i => i.id === 'obs' && i.state === 'todo');
    // The one thing to press: OBS first when it is away, then the stage beacon when it stands ready, else a phone on stage.
    if (away?.start) { const line = node('p'); line.append(startObs()); body.append(line); }
    if (report.beacon) body.append(beaconDue(report, all.some(measurable)));
    else if (all.some(measurable) && !away) {
      const line = node('div', undefined, 'beacon-due'), go = node('button', 'Measure with a phone'); go.type = 'button'; go.className = 'primary'; go.onclick = () => unfold('#phone-fold');
      const set = node('button', 'Set up a stage beacon'); set.type = 'button'; set.onclick = () => unfold('#beacon-fold');
      line.append(go, ' ', set, node('p', 'One person walks a phone past the cameras. With a spare phone as a stage beacon it is one press from here.', 'hint'));
      body.append(line);
    }
    // What needs doing, a fold for each kind of thing with the cameras it is about; then all the rest, folded in one.
    const todo = report.counts.todo;
    for (const group of report.groups) {
      const needs = group.items.filter(i => i.state === 'todo');
      if (!needs.length) continue;
      const names = needs.filter(i => i.id.includes(':')).map(i => i.label.split(': ')[0]).filter((name, index, every) => every.indexOf(name) === index);
      const box = fold(group.id, group.title, `${needs.length} to do${names.length ? `: ${names.join(', ')}` : ''}`, todo <= 2);
      box.append(rows(needs)); body.append(box);
    }
    const rest = report.groups.map(group => ({ ...group, items: group.items.filter(i => i.state !== 'todo') })).filter(group => group.items.length || group.empty);
    if (rest.length) {
      const count = state => all.filter(i => i.state === state).length;
      const box = fold('rest', 'Everything else that was checked', [[count('unknown'), 'cannot be told'], [count('ready'), 'ready'], [count('idle'), 'not in use']].filter(([n]) => n).map(([n, word]) => `${n} ${word}`).join(', '), false);
      for (const group of rest) box.append(node('h3', group.title), group.items.length ? rows(group.items) : node('p', group.empty, 'hint'));
      body.append(box);
    }
  }

  function rows(items) {
    const list = node('ul', undefined, 'preshow-list');
    for (const item of items) {
    const row = node('li', undefined, `preshow-${item.state}`);
    const [word, cls] = STATES[item.state] || STATES.unknown;
    const said = node('div'); said.append(node('b', item.label), node('span', ` ${item.detail}`));
    if (item.action) {
      const action = node('p', undefined, 'preshow-action'); action.append(node('span', 'To do: '));
      if (item.href) { const link = node('a', item.action); link.href = item.href; action.append(link); } else action.append(node('span', item.action));
      action.append(node('span', '.'));
      said.append(action);
    }
    if (item.start) said.append(startObs());
    if (item.measure) {
      // Its lip sync from the room's sound, now (lipsync.py): its picture on air and its microphone alone meanwhile.
      const words = 'Measure it now from the room’s sound';
      const button = node('button', words); button.type = 'button';
      button.onclick = async () => {
        button.disabled = true; button.textContent = 'Measuring: its picture is on air for a quarter of a minute…';
        try {
          const found = await api('/api/sync/measure', { camera: item.measure });
          shown = ''; preshow(found.preshow);
          if (found.measured.why) window.concert.fail(new Error(`${found.measured.name} was not measured: ${found.measured.why}`));
        } catch (error) { window.concert.fail(error); button.disabled = false; button.textContent = words; }
      };
      said.append(button);
    }
    row.append(node('span', word, `badge ${cls}`), said);
      list.append(row);
    }
    return list;
  }

  // A stage beacon standing ready (calibrate.Calibrate.standing): what the check on the phone offers it for, and what is still a person's.
  function beaconSaid(report) {
    const lit = report.beacon, timing = lit.timing ? ' and time the network cameras by its light' : '';
    // With the programme mix: whether the check's last step asks it for the mix's own timing (standing's 'mix'), and why not.
    const mixed = !lit.mix ? '' : !lit.mix.cannot ? ' With the programme mix, the check offers it once more as its last step, for the mix’s own timing: the camera that leads the mix is put on air and OBS records the programme for about half a minute, and nobody goes back on stage.'
      : lit.mix.cannot === lit.cannot ? ' Nor is it asked for the programme mix’s own timing until then: that is measured with the flashes at the camera that leads the mix.'
      : ` It is not asked for the programme mix’s own timing, which is measured with the flashes at the camera that leads the mix: ${lit.mix.cannot}.`;
    return node('p', (lit.cannot ? `The stage beacon (${lit.name}) is ready${lit.timing ? ', and the check on the phone offers it for the network cameras’ timing' : ''}, but it sets no lip sync yet: ${lit.cannot}. Until then each camera is walked to.`
      : `The stage beacon (${lit.name}) is ready: the check on the phone offers it first. From where it stands it can set the lip sync of each camera that is due${timing}, and the phone is walked only to a camera it could not see or hear, or was not sure of to within 25 ms.`)
      + mixed + ' Still a person’s: the beacon’s own part, measured once against a camera measured with the flashes (Stage beacon, below); the cameras’ colours; and where the programme’s sound comes from.', 'hint');
  }

  // Do what is due from the stage beacon (calibrate.py, kind 'beacon'): the check's steps from here, with nobody on stage.
  const BY_BEACON = 'Do what is due from the stage beacon';
  // While what the programme's timing rests on settles (Manager.timing_wait: the manager, the mix, the desk, the leading
  // camera's stream or OBS's take of the mix begun anew a few minutes ago), the button waits, counting down, with why.
  let dueUntil = 0;
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  setInterval(() => {
    const button = document.querySelector('.beacon-due button.primary'), left = Math.ceil((dueUntil - Date.now()) / 1000);
    if (!button || !dueUntil) return;
    if (left > 0) { button.textContent = `${BY_BEACON} (ready in ${clock(left)})`; return; }
    dueUntil = 0; shown = ''; refresh();          // its time has come: asked again, and drawn as it now is
  }, 1000);
  function beaconDue(report, due) {
    const box = node('div', undefined, 'beacon-due'), more = fold('how', 'What the stage beacon does, and what is left for a person', '', false);
    const go = node('button', BY_BEACON); go.type = 'button'; go.className = 'primary';
    const lit = report.beacon, away = report.groups.some(g => g.items.some(i => i.id === 'obs' && i.state === 'todo'));
    const wait = lit?.wait;
    dueUntil = wait ? Date.now() + wait.in_s * 1000 : 0;
    if (wait) go.textContent = `${BY_BEACON} (ready in ${clock(wait.in_s)})`;
    go.disabled = !lit || away || (going && !going.waiting) || !!wait;
    go.onclick = async () => {
      go.disabled = true;
      try { drawn = ''; draw(await api('/api/calibrate/start', { kind: 'beacon' })); $('#now').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
      catch (error) { go.disabled = false; concert.fail(error); }
    };
    // With nothing it could put right, there is no button to press: only what it is for, folded.
    if (due) box.append(go);
    else dueUntil = 0;
    if (due && wait) box.append(node('p', `Waiting: ${wait.why}. It can be pressed when the time is up.`, 'hint due-wait'));
    if (due && away) box.append(node('p', 'Not until OBS is open and answering (OBS, the first thing in the list below): the beacon sets and times what OBS plays, and with OBS closed there is nothing to measure.', 'hint'));
    if (due && !wait && !away) box.append(node('p', 'Nobody needs to be on stage. The beacon hisses for about half a minute at a time.', 'hint'));
    more.append(beaconSaid(report), node('p', `From here or a tablet, with nobody on stage: the stage beacon (${lit.name}) sets the lip sync of each camera that is due${lit.timing ? ' and times the network cameras by its light' : ''}`
        + `${lit.mix && !lit.mix.cannot ? ', and with the programme mix its timing too' : ''}, all from this one press: it waits for the cameras to be lined up, looks again when a reading needs a second one, and tries once more by itself when a run fails. It asks only for the cameras’ colours when those are due (turn the cameras to the same view), and where the programme’s sound comes from when nothing is chosen yet. `
        + (lit.cannot ? 'It sets no lip sync until what is said above is done. ' : '')
        + 'Whatever the beacon cannot do surely is listed at the end, for the Pre-show calibration check on a phone. Before the show only: its hiss is heard.', 'hint'));
    box.append(more);
    return box;
  }

  // A question the run asks the page that drives it (run.ask), answered here: as the phone's page answers the check's.
  function question(run, body) {
    const ask = run.ask, box = node('div', undefined, 'calibrate-ask');
    const answer = async choice => {
      box.querySelectorAll('button, select').forEach(e => { e.disabled = true; });
      try { await api('/api/calibrate/choose', { run: run.id, step: ask.step, choice }); drawn = ''; refresh(); }
      catch (error) { concert.fail(error); drawn = ''; refresh(); }
    };
    // A colour match by the scene: the camera matched to, and this camera with its match on, both as OBS has them.
    if (ask.pictures?.length) {
      const pictures = node('div', undefined, 'calibrate-pictures');
      for (const [words, which] of ask.pictures) {
        const figure = node('figure'), image = document.createElement('img');
        image.src = `/api/calibrate/picture/${which}?step=${ask.step}`; image.alt = words;
        figure.append(image, node('figcaption', words)); pictures.append(figure);
      }
      box.append(pictures);
    }
    let select = null;
    if (ask.kind === 'sound') {
      select = document.createElement('select');
      for (const camera of ask.cameras) select.append(new Option(camera.name, camera.id));
      if (ask.cameras.some(c => c.id === ask.now.camera)) select.value = ask.now.camera;
      const label = node('label', 'Camera: '); label.append(select); box.append(label);
    }
    const row = node('p');
    ask.options.forEach(([value, words], index) => {
      const button = node('button', words); button.type = 'button';
      if (ask.prefer ? value === ask.prefer : !(value === 'skip' || value === 'keep' || (ask.kind !== 'sound' && index))) button.className = 'primary';
      button.onclick = () => answer(select && value !== 'keep' ? { camera: select.value, others: value } : value);
      row.append(button, ' ');
    });
    box.append(row);
    body.append(box);
  }

  function phone(state) {
    const body = $('#phone-body'); body.replaceChildren();
    if (state.phone) {
      const link = node('a', state.phone); link.href = state.phone; link.target = '_blank'; link.rel = 'noopener';
      const line = node('p', 'On the camera Wi-Fi, open '); line.append(link, node('span', ' on the phone, or scan this, and log in as a setup tech or an operator.'));
      const code = document.createElement('img'); code.src = '/api/calibrate/qr.svg'; code.alt = `QR code for ${state.phone}`; code.className = 'qr'; code.width = 180; code.height = 180;
      body.append(line, code);
    } else {
      const here = node('a', 'the calibrate page'); here.href = '/calibrate';
      const line = node('p', 'The calibrate page is not offered on the camera network yet: offer the dashboard, Stage Shots or the teleprompter there (System › Logins), or set calibrate_page to true, and it is at https://calibrate.mcvsaid.local. Until then, try ');
      line.append(here, node('span', ' on this computer.'));
      body.append(line);
    }
    body.append(node('p', 'Brightness up, and Night Shift, True Tone or any eye-comfort mode off. Hold it still and facing the cameras, under the show’s lights; a stand or a mic clip helps.', 'hint'));
  }

  function now(state) {
    const body = $('#now-body'); body.replaceChildren();
    const run = state.run;
    $('#now').hidden = !run;
    if (!run) return;
    $('#now-title').textContent = run.state === 'running' ? 'Measuring now' : 'The last measurement';
    const what = { sync: 'Sound', timing: 'Network camera timing', walk: 'Camera by camera', beacon: 'From the stage beacon' }[run.kind] || 'Colour';
    const when = new Date(run.started * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const head = node('p'); head.append(node('b', `${what}, `), node('span', `started ${when} by ${run.by_name}: `),
      // Done, and not well: a run that found something it could not put right says so here, not "done." alone.
      node('span', run.state === 'running' ? run.said : run.state === 'done' ? (run.problem ? `done, with a problem. ${run.problem}` : 'done.') : `${run.state}. ${run.problem || ''}`, run.state === 'failed' || (run.state === 'done' && run.problem) ? 'bad' : ''));
    body.append(head);
    // From the stage beacon: this page drives it, and answers what it asks; another page may take it over while it waits.
    if (run.state === 'running' && run.kind === 'beacon') {
      if (run.yours && run.ask) question(run, body);
      else if (!run.yours && run.waiting) {
        const take = node('button', 'Answer it here'); take.type = 'button';
        take.onclick = async () => { try { drawn = ''; draw(await api('/api/calibrate/take', { run: run.id })); } catch (error) { concert.fail(error); } };
        body.append(node('p', `It is waiting for an answer on the page that started it (${run.by_name}).`, 'hint'), take, ' ');
      }
    }
    if (run.state === 'running' && run.kind !== 'sync') {      // a walk stops between cameras, or once the camera on air has been measured
      const stop = node('button', 'Stop'); stop.type = 'button'; stop.className = 'danger';
      stop.onclick = async () => { try { draw(await api('/api/calibrate/stop', { anyone: true })); } catch (error) { concert.fail(error); } };
      body.append(stop);
    }
    if (run.kind === 'colour' && run.result?.cameras) {
      const table = node('table'); const head = node('tr');
      for (const h of ['Camera', 'Phone seen', 'ΔE before → after', '']) head.append(node('th', h));
      table.append(head);
      for (const camera of Object.values(run.result.cameras)) {
        const row = node('tr');
        const reference = camera.name === run.result.reference;
        row.append(node('td', camera.name), node('td', camera.share && !camera.problem ? `${(camera.share * 100).toFixed(1)}% of the picture` : '—'),
          node('td', reference ? 'the one the others match' : camera.delta_e ? `${camera.delta_e.before.mean} → ${camera.delta_e.after.mean} (worst ${camera.delta_e.after.max})` : '—'), node('td', camera.problem || (camera.warnings || []).join('; '), camera.problem || camera.warnings?.length ? 'bad' : ''));
        table.append(row);
      }
      body.append(table);
      if (run.result.reference) body.append(node('p', `Matched to ${run.result.reference}${run.result.in_obs ? ', and put in OBS' : run.result.held ? ' (measured only: not put on the pictures; look at it on the Colour page)' : ''}. The Colour page has each camera’s LUT.`, 'hint'));
    }
    // Calibrate sound with OBS closed: each phone's own stream, for the programme engine (Manager.calibrate_streams).
    if (run.kind === 'sync' && run.result?.calibration?.streams) {
      const list = node('ul');
      for (const [name, c] of Object.entries(run.result.calibration.cameras)) list.append(node('li', c.stream ? `${name}: ${streamSaid(c.stream)}` : `${name}: not measured: ${c.why}`, c.why ? 'bad' : ''));
      body.append(list);
    }
    if (run.kind === 'timing' && run.result?.cameras) {
      const list = node('ul');
      for (const c of Object.values(run.result.cameras)) list.append(node('li', c.why ? `${c.name}: not timed: ${c.why}` : `${c.name}: ${c.own_ms} ms late by itself, now held by ${c.held_ms} ms (was ${c.from_ms}); ${c.pairs} flashes seen with ${c.against.join(' and ')}, ±${c.spread_ms} ms`, c.why ? 'bad' : ''));
      body.append(list);
      body.append(node('p', 'The picture matching keeps each camera there from now on, and its card on Cameras says how it was last timed.', 'hint'));
    }
    if ((run.kind === 'walk' || run.kind === 'beacon') && run.result) {
      const list = node('ul'), r = run.result;
      if (r.beacon && !r.beacon.skipped) {
        if (r.beacon.why) list.append(node('li', `Stage beacon: did not measure: ${r.beacon.why}`, 'bad'));
        else {
          list.append(node('li', `Stage beacon (${r.beacon.beacon}) first: ${r.beacon.settled.length ? `settled ${r.beacon.settled.join(', ')}, not walked to` : 'settled no camera'}`));
          if (!r.left) for (const [name, why] of Object.entries(r.beacon.left)) list.append(node('li', `${name}: left to walk to by the beacon: ${why}`));      // from the beacon alone: said once, under what is left
          if (r.beacon.timed?.length) list.append(node('li', `Stage beacon: timed ${r.beacon.timed.join(', ')} against the phones by its light`));
          for (const [name, why] of Object.entries(r.beacon.untimed || {})) list.append(node('li', `${name}: not timed by the beacon, left to the flashes: ${why}`, 'bad'));
        }
      }
      for (const c of Object.values(r.cameras || {})) list.append(node('li', `${c.name}: ${c.set_ms != null ? `lip sync set to ${c.set_ms} ms, measured alone in the programme (${c.pairs} flashes, ±${c.spread_ms} ms)` : c.skipped ? 'skipped' : `not measured: ${c.why}`}`, c.why ? 'bad' : ''));
      if (r.timing && !r.timing.skipped) for (const c of Object.values(r.timing.cameras || {})) list.append(node('li', c.why ? `${c.name}: not timed: ${c.why}` : `${c.name}: held by ${c.held_ms} ms (${c.pairs} flashes, ±${c.spread_ms} ms${c.spread_ms > 20 ? ': loose, worth timing again' : ''})`, c.why || c.spread_ms > 20 ? 'bad' : ''));
      if (r.timing?.why) list.append(node('li', `Network cameras not timed: ${r.timing.why}`, 'bad'));
      if (r.colour && !r.colour.skipped) {
        const missed = Object.values(r.colour.cameras || {}).filter(c => c.problem);
        list.append(node('li', r.colour.why ? `Colour not matched: ${r.colour.why}` : !r.colour.reference ? 'Colour: no camera’s chart was read' : `Colour: matched to ${r.colour.reference}${r.colour.in_obs ? ', and put in OBS' : ''}${missed.length ? `; not ${missed.map(c => `${c.name} (${c.problem})`).join('; ')}` : ''}`, r.colour.why || missed.length ? 'bad' : ''));
      }
      if (r.sound) list.append(node('li', r.sound.kept ? 'Programme sound left as it was' : `Programme sound: ${r.sound.camera}${{ muted: ' alone', aligned: ', the others joined in time', mixed: ' leading the programme mix' }[r.sound.others] || ''}`));
      if (r.mix && !r.mix.skipped) list.append(node('li', mixTimed(r.mix), r.mix.why ? 'bad' : ''));
      // With the mixing desk leading: the cameras' own mix, what the programme falls back to, timed with the desk bypassed for it (Calibrate.fallback_timing).
      if (r.fallback && !r.fallback.skipped) list.append(node('li', `The fall-back, with the desk taken off air for it and put back. ${mixTimed(r.fallback)}`, r.fallback.why ? 'bad' : ''));
      body.append(list);
      // From the stage beacon alone: what it left, for the Pre-show calibration check on a phone (which finds just that due).
      if (r.left && run.state !== 'running') {
        const left = Object.entries(r.left);
        if (!left.length) body.append(node('p', 'Nothing is left for anyone to do on stage.', 'hint'));
        else {
          body.append(node('h3', 'Left for the Pre-show calibration check on a phone'));
          const rest = node('ul');
          for (const [what, why] of left) rest.append(node('li', `${what}: ${why}`, 'bad'));
          const link = node('a', 'the calibrate page'); link.href = state.phone || '/calibrate'; link.target = '_blank'; link.rel = 'noopener';
          const line = node('p', 'Open '); line.append(link, node('span', ' on a phone and choose Pre-show calibration check: it walks only to these.'));
          body.append(rest, line);
        }
      }
    }
    if (run.kind === 'sync' && run.result?.calibration?.cameras) {
      const list = node('ul');
      for (const [name, r] of Object.entries(run.result.calibration.cameras)) list.append(node('li', `${name}: ${r.set_ms != null ? `lip sync set to ${r.set_ms} ms (${r.pairs} flashes, ±${r.spread_ms} ms)` : `not measured: ${r.why}`}`));
      body.append(list);
    }
  }

  // The stage beacon (stagebeacon.py): the beacon phones, measuring from one now, what it found of each camera, and
  // (the administrator's) whether it puts a camera right and measures by itself.
  let beaconDrawn = '', beaconNote = '', beaconPick = '', beaconAgainst = '', beaconTick = true;
  // The beacon's stopwatch (beaconclock.py), as long as it has run: h:mm:ss.
  const runFor = ms => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const clocked = answer => { const c = answer.clock_said; if (c) beaconNote = c.screen || `${c.name}’s stopwatch ${c.on ? 'is running' : 'is stopped'}.`; };
  const switched = answer => { beaconNote = `${answer.switched.name} ${answer.switched.on ? 'is a stage beacon now' : 'is a camera again'}: ${answer.switched.screen}.`; };
  const FOUND = { marked: 'its mark taken (lip sync as it is now)', checked: 'unchanged', moved: 'moved', corrected: 'moved, and its lip sync put right', beacon: 'moved with every other camera: the beacon, not the camera' };
  // What a run made of a camera's sound against its picture for the programme engine (soundlate.taken), in words.
  const streamSaid = s => { const ms = v => `${Math.abs(v)} ms ${v >= 0 ? 'later' : 'earlier'} than its picture`;
    return s.state === 'set' ? `For the programme engine: its sound is ${ms(s.ms)}, to within about ${s.unsure_ms} ms, resting on ${s.rests_on.join('; ')}.${s.smooths ? ` But ${s.smooths}.` : ''}`
      : s.state === 'checked' ? `For the programme engine: its sound is ${ms(s.ms)} as kept, and this reading (${s.read_ms} ms) agrees.` : `For the programme engine, ${s.ms != null ? 'not changed' : 'not measured'}: ${s.why}.`; };
  function beacon(state) {
    const away = obsAway();
    const sig = JSON.stringify([state, away && [away.state, away.said, away.starting, away.can_start]]);
    if (sig === beaconDrawn) return; beaconDrawn = sig;
    const body = $('#beacon-body'); body.replaceChildren();
    // Its fold's one line; opened by itself while a run or its stopwatch goes on, as Stop is in it.
    const ready = state.beacons.find(b => b.online && b.open);
    $('#beacon-said').textContent = state.running ? 'Measuring now' : state.clock_running ? 'Its stopwatch is running' : ready ? 'Ready' : state.beacons.length ? 'Not ready: its phone is away, or its beacon screen is not up' : 'Not set up';
    if (state.running || state.clock_running) $('#beacon-fold').open = true;
    // OBS closed, or open and not letting the manager in: said before anything is pressed, with Start OBS when it would start it.
    if (away) {
      const line = node('p', `${away.said.replace(/\.$/, '')}${away.state === 'closed' && away.cannot_start ? `. ${away.cannot_start}` : ''}. A run that sets lip sync, times the network cameras or times the programme mix waits for it; a check, and the beacon’s own part, are read from the camera relay and still run. While the programme comes from the programme engine, so does a run that sets: it measures each camera’s sound against its picture in its own stream, which is what the engine uses. `, 'bad');
      if (away.can_start || away.starting) line.append(startObs());
      body.append(line);
    }
    const admin = session?.role === 'admin';
    // Managing the beacon phones (StageBeacon.set_mode/test/stop): the administrator's, but stopping a run.
    const act = (button, path, body, done) => async () => {
      button.disabled = true;
      try { const answer = await api(path, body); if (done) done(answer); beaconDrawn = ''; beacon(answer); }
      catch (error) { button.disabled = false; concert.fail(error); }
    };
    const button = (words, title) => { const b = node('button', words); b.type = 'button'; if (title) b.title = title; return b; };
    if (!state.beacons.length) body.append(node('p', `No phone is a stage beacon. Make a spare phone paired like a camera one below${admin ? '' : ' (the administrator’s)'}, or choose Stage beacon in the camera app on it; it then shows here.`, 'hint'));
    else {
      const list = node('ul', undefined, 'beacon-phones');
      for (const b of state.beacons) {
        const item = node('li', undefined, b.online && b.open ? '' : 'bad');
        const bits = [!b.online ? 'not connected' : b.running ? 'running' : b.open ? 'ready, its beacon screen up' : 'connected, its beacon screen not open'];
        if (b.battery_percent != null) bits.push(`battery ${b.battery_percent}%${b.charging ? ', charging' : ', not charging'}`);
        if (b.temperature_c != null) bits.push(`${b.temperature_c} °C`);
        if (b.route) bits.push(b.route === 'speaker' ? 'sound to its own speaker' : `sound would go to ${b.route}: disconnect it, the beacon refuses`);
        if (b.app_version) bits.push(`app ${b.app_version}`);
        // Its own part (beacon.own_from): what it puts between its screen and its speaker, taken off every reading.
        const how = (state.own_measured || {})[b.id];
        bits.push(b.own_known ? `its own part ${b.own_ms} ms${how ? ` (measured ${new Date(how.at * 1000).toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${how.how})` : ''}` : 'its own part not measured yet');
        item.append(node('b', b.name), node('span', `: ${bits.join(' · ')}`));
        // Its stopwatch (StageBeacon.clock, beacon.clock): started and stopped from here, with its tick or without, and
        // what it has kept of the beacon itself meanwhile (its own stalls, its screen hidden) in its log file.
        if (b.online && b.clockable) {
          const c = b.clock, row = node('div', undefined, 'beacon-clock');
          if (c) {
            const tick = c.tick ? (c.tick.stopped ? `its tick stopped: ${c.tick.stopped}` : `ticking every ${c.tick.every_s} s (${c.tick.played} so far)`) : 'no tick';
            row.append(node('span', `Stopwatch running ${runFor(c.running_ms ?? c.running_s * 1000)}, since ${new Date(c.started_at_ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })} · ${c.stalls} stall${c.stalls === 1 ? '' : 's'} of its own screen${c.hidden ? ` · hidden ${c.hidden}×` : ''} · ${tick}${c.missed ? ` · ${c.missed} events not seen` : ''}${c.log ? ` · log: ${c.log}` : ''} `));
            if (c.tick && !c.tick.stopped) { const quiet = button('Stop the tick'); quiet.onclick = act(quiet, '/api/beacon/clock', { camera_id: b.id, on: true, tick: false }, clocked); row.append(quiet, ' '); }
            else { const loud = button('Tick every 10 s', 'A soft chirp from its speaker on every whole ten seconds, for sound against picture all through the test'); loud.onclick = act(loud, '/api/beacon/clock', { camera_id: b.id, on: true, tick: true }, clocked); row.append(loud, ' '); }
            const stop = button('Stop the stopwatch'); stop.onclick = act(stop, '/api/beacon/clock', { camera_id: b.id, on: false }, clocked); row.append(stop);
          } else {
            const start = button('Start the stopwatch', 'A running time on its screen, figures and a band the recordings can be read by (tools/beacon_clock_read.py), for a long test of the cameras facing it. While it runs nothing is set or timed by the beacon; a reading that changes nothing is made every few minutes');
            start.disabled = b.running;
            const box = document.createElement('input'); box.type = 'checkbox'; box.checked = beaconTick; box.onchange = () => { beaconTick = box.checked; };
            const label = node('label'); label.append(box, node('span', ' with a soft tick every 10 s'));
            start.onclick = act(start, '/api/beacon/clock', { camera_id: b.id, on: true, get tick() { return beaconTick; } }, clocked);
            row.append(start, ' ', label);
          }
          item.append(row);
        }
        if (admin) {
          const row = node('span', undefined, 'beacon-actions');
          const test = button(`Test (${state.test_seconds || 8} s)`, 'Its light code and hiss for a few seconds, measuring nothing: look and listen on stage');
          test.disabled = state.running || !b.online;
          test.onclick = act(test, '/api/beacon/test', { camera_id: b.id });
          const back = button('Make it a camera again', b.switchable ? '' : 'Its camera app is too old to be switched from here: hold the beacon screen for three seconds on the phone');
          back.disabled = !b.online || !b.switchable;
          back.onclick = act(back, '/api/beacon/mode', { camera_id: b.id, on: false }, switched);
          row.append(' ', test, ' ', back);
          item.append(row);
        }
        list.append(item);
      }
      body.append(list);
    }
    if (beaconNote) body.append(node('p', beaconNote));
    if (state.running) {
      const stop = button('Stop the beacon'); stop.onclick = act(stop, '/api/beacon/stop', {}); body.append(stop, ' ');
    }
    const tested = state.tested;
    if (tested) {
      const when = new Date(tested.at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const said = tested.said ? ` (${tested.said.frames} refreshes, ${tested.said.late_frames} late; sound began after ${tested.said.start_delay_ms} ms)` : '';
      const words = tested.state === 'running' ? 'testing: look at its screen and listen near it' : tested.state === 'done' ? `it ran as it should${said}` : tested.state === 'stopped' ? 'stopped' : `it did not run as it should: ${tested.why}`;
      body.append(node('p', `${tested.beacon} tested at ${when}, ${tested.by}: ${words}.`, tested.state === 'failed' ? 'bad' : ''));
    }
    const go = node('button', !state.running ? 'Measure every camera now' : state.tested?.state === 'running' ? 'Testing…' : 'Measuring…'); go.type = 'button'; go.disabled = state.running || !state.beacons.some(b => b.online && b.open) || !!state.clock_running;
    // A reading (StageBeacon.read_only): every camera read and each phone's clock found, nothing kept or changed; the one
    // run made while the stopwatch runs.
    const reading = button('Measure without changing anything', 'Every camera read and each phone’s clock found, said beside what is kept; no lip sync, mark, clock or timing is changed');
    reading.disabled = state.running || !state.beacons.some(b => b.online && b.open && (!state.clock_running || b.clockable));
    reading.onclick = act(reading, '/api/beacon/measure', { purpose: 'reading' });
    if (state.clock_running) body.append(node('p', `${state.clock_running} is showing its stopwatch: nothing is set or timed by the beacon while it runs, but a reading that changes nothing can be made.`, 'hint'));
    go.onclick = async () => { try { beacon(await api('/api/beacon/measure', {})); } catch (error) { concert.fail(error); } };
    // Lip sync from nothing (beacon.from_reading): every phone's set from its reading, then marked.
    // With the programme mix on air and able to be timed (StageBeacon.mix_facts), that run times the mix too, which is
    // no longer nothing on air and nothing recorded: said before it is begun, and why not when it will not.
    const mix = state.mix?.chosen ? state.mix : null, leads = mix?.leader || 'the camera that leads the mix';
    const records = `${leads} is put on air and OBS records the programme for about half a minute, with ${leads}’s microphone alone in the mix and every other sound in OBS muted meanwhile; all of it is put back after`;
    const set = node('button', 'Set lip sync from the beacon'); set.type = 'button'; set.disabled = go.disabled;
    set.onclick = async () => {
      const mixToo = !mix ? '' : mix.cannot ? ` The programme mix’s own timing is not measured with it: ${mix.cannot}.` : ` Programme sound is the programme mix, so the mix’s own timing is measured in the same run, and for that ${records}. Before the show only.`;
      if (!await concert.sure('Measure every camera from the beacon and set each phone’s lip sync from what it finds? Each is set from its reading less its distance from the beacon (the room map, Stage layout) and the beacon’s own part, with OBS’s part as last measured.' + (away ? ' OBS is closed: what is set is each camera’s sound against its picture in its own stream, for the programme engine, and OBS’s lip sync is left as it is.' : mixToo), { ok: 'Set lip sync' })) return;
      try { beacon(await api('/api/beacon/measure', { purpose: 'set' })); } catch (error) { concert.fail(error); }
    };
    body.append(go, ' ', set, ' ', reading);
    // The programme mix's own timing alone (a 'mix' run): what it is on now and what that rests on (Manager.mix_kept), and
    // the run that sets it, which no camera's lip sync, mark or timing is touched by. Disabled with the reason said.
    if (mix) {
      const kept = mix.kept;
      const rests = !kept ? `its usual ${mix.trim_ms} ms, not measured here`
        : `${mix.trim_ms} ms, ${kept.by === 'beacon' ? 'set from the stage beacon' : 'measured with the flashes'}${kept.at ? ` ${moment(kept.at)}` : ''}${kept.by === 'beacon' && kept.sure === false ? `, to within about ${kept.unsure_ms} ms only` : ''}`
          + `${kept.checked_at > (kept.at || 0) ? `, and checked by the beacon ${moment(kept.checked_at)}` : ''}${kept.stale?.length ? `; no longer known to hold: ${kept.stale.join('; ')}` : ''}`;
      const time = button('Set the mix’s timing from the beacon', mix.cannot ? `Not just now: ${mix.cannot}` : `${records}. No camera’s lip sync is touched`);
      time.disabled = go.disabled || !!mix.cannot;
      time.onclick = async () => {
        if (!await concert.sure(`Time the programme mix from the beacon? ${records}. Its timing is set from how far the beacon’s hiss is from its light in that recording, less the beacon’s own part and its distance from ${leads} (the room map, Stage layout); a timing measured better than this run can is left as it is. Before the show only.`, { ok: 'Set the mix’s timing' })) return;
        try { beacon(await api('/api/beacon/measure', { purpose: 'mix' })); } catch (error) { concert.fail(error); }
      };
      const line = node('p'); line.append(time, node('span', ` The programme mix’s timing: ${rests}.${mix.cannot ? ` It cannot be set from the beacon just now: ${mix.cannot}.` : ''}`, !kept || kept.stale?.length || (kept.by === 'beacon' && kept.sure === false) ? 'hint bad' : 'hint'));
      body.append(line);
    }
    // A run for the network cameras' timing alone (beaconsync.py): the light only, its hiss too soft to hear.
    if (state.network_cameras?.length) {
      const time = button('Time the network cameras now', `${state.network_cameras.join(', ')}: timed against the phones by the beacon’s light as OBS shows it from each. Next to no hiss, and no camera’s lip sync is measured`);
      time.disabled = go.disabled; time.onclick = act(time, '/api/beacon/measure', { purpose: 'network' }); body.append(' ', time);
    }
    // The beacon's own part: held up to a camera whose flash reading is known, or where it stands, by the room map.
    const own = node('p'), against = document.createElement('select');
    for (const [value, words] of [['', 'every camera with a flash reading, the beacon where the room map has it'], ...(state.flashed || []).map(c => [c.id, `held up to ${c.name}, about ${state.held_m} m in front of it`])]) {
      const o = document.createElement('option'); o.value = value; o.textContent = words; against.append(o);
    }
    against.value = beaconAgainst; against.onchange = () => { beaconAgainst = against.value; };
    const measureOwn = node('button', 'Measure the beacon’s own part'); measureOwn.type = 'button'; measureOwn.disabled = go.disabled || !(state.flashed || []).length;
    measureOwn.onclick = async () => { try { beacon(await api('/api/beacon/measure', { purpose: 'own', ...(against.value ? { camera: against.value } : {}) })); } catch (error) { concert.fail(error); } };
    own.append(measureOwn, node('span', ' against '), against);
    body.append(own);
    if (!(state.flashed || []).length) body.append(node('p', 'To measure the beacon’s own part, Calibrate sync one camera with the flash page first: the beacon is measured against what that reading found.', 'hint'));
    const last = state.last;
    if (last) {
      const when = new Date(last.at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const [doing, did, not] = last.light_only ? ['Timing the network cameras', 'Timed the network cameras', 'not timed'] : last.purpose === 'mix' ? ['Timing the programme mix', 'Timed the programme mix', 'not timed']
        : last.purpose === 'reading' ? ['Reading every camera, changing nothing', 'Read every camera, changing nothing', 'not read'] : ['Measuring', 'Measured', 'not measured'];
      // A run that times the mix, its own or a lip sync run's by the way, has a camera on air and OBS recording meanwhile (last.on_air).
      const onAir = last.on_air || (last.purpose === 'mix' ? 'the camera that leads the mix' : null);
      const showing = onAir ? `: OBS is recording the programme, ${onAir} on air, while the beacon shows its code (about 40 seconds)` : ': the beacon is showing its code (about 20 seconds)';
      // Stopped (Stop the beacon): said as that, not as a run that measured.
      body.append(node('p', last.state === 'stopped' ? `${doing} at ${when}, ${last.by}, was stopped before it was done.`
        : `${last.state === 'running' ? doing : did} at ${when}, ${last.by}${last.state === 'failed' ? `: ${not}: ${last.why}` : last.state === 'running' ? showing : ''}.`, last.state === 'failed' ? 'bad' : ''));
      // Its hiss played louder by itself (stagebeacon.StageBeacon.run): this run is the second, made because the first was not
      // heard clearly (last.louder); or this one was not, and is about to be made once more (last.louder_next).
      const fellShort = l => `at ${l.from_db} dB its hiss was ${l.clear_db == null ? 'not heard' : `heard ${l.clear_db} dB clear, where ${l.needed_db} is needed,`} by ${l.unheard.join(', ')}`;
      if (last.louder) body.append(node('p', last.louder.failed ? `Not heard clearly: ${fellShort(last.louder)}. The run made once more by itself at ${last.louder.to_db} dB did not go: ${last.louder.failed}.`
        : `Made once more by itself with its hiss louder, at ${last.louder.to_db} dB, for what did not hear it: ${fellShort(last.louder)}. The rest stands as the first run read it.`, last.louder.failed ? 'bad' : 'hint'));
      if (last.louder_next && last.state === 'done') body.append(node('p', `Not heard clearly: ${fellShort(last.louder_next)}. Running once more by itself at ${last.louder_next.to_db} dB.`, 'hint'));
      // What the run muted in OBS for its recording and could not unmute again, OBS having gone away (Manager.mutes_owed_back).
      if (last.left_muted?.length) body.append(node('p', `${last.left_muted.join(', ')} could not be unmuted in OBS again after this run (OBS did not answer). The manager unmutes ${last.left_muted.length > 1 ? 'them' : 'it'} once OBS answers again: look at OBS’s mixer before the show.`, 'bad'));
      const list = node('ul');
      for (const [name, c] of Object.entries(last.cameras || {})) {
        const words = last.purpose === 'reading' && !c.why && !c.soundless ? `${c.own_ms} ms (sound after picture in its own stream; seen ${c.likeness}, heard ${c.clear_db} dB clear)${c.delta_ms != null ? `, ${c.delta_ms >= 0 ? '+' : ''}${c.delta_ms} ms from its mark (${c.mark_ms} ms)` : ', no mark to set it beside'}` : c.soundless ? 'sends no sound in its stream, so it has no lip sync to measure (its picture is timed against the phones by the beacon’s light)' : c.why ? `not measured: ${c.why}` : `${c.own_ms} ms (sound after picture in its own stream, the distance included; seen ${c.likeness}, heard ${c.clear_db} dB clear)${c.state ? `: ${FOUND[c.state] || c.state}` : last.purpose === 'own' ? ', the beacon’s own part included' : ''}${c.delta_ms != null && c.state !== 'checked' ? ` by ${c.delta_ms} ms` : c.state === 'checked' ? ` (${c.delta_ms >= 0 ? '+' : ''}${c.delta_ms} ms)` : ''}${c.set_ms != null ? `, to ${c.set_ms} ms` : ''}${c.state === 'moved' && c.waits ? (c.again ? ', as the reading before found' : ': one reading alone moves nothing, and its lip sync is put right if the next finds the same') : c.state === 'moved' && c.again ? ', as the reading before found' : ''}${c.state === 'moved' && c.cannot ? ' (the beacon cannot put this one right by itself: measure it again)' : ''}`;
        const made = c.from_beacon, item = node('li', `${name}: ${words}`, (c.why && !c.soundless) || c.state === 'moved' || c.state === 'beacon' ? 'bad' : '');
        if (made) item.append(node('div', made.why ? `Lip sync not set from it: ${made.why}.` : `Lip sync set from it to ${made.set_ms} ms (to within about ${made.unsure_ms} ms), resting on ${made.rests_on.join('; ')}.${made.sure ? '' : ' Measure it through OBS when you can (Pre-show calibration check).'}`, 'hint'));
        // Its sound against its picture in its own stream, for the programme engine (soundlate.py): with OBS closed or the programme the engine's.
        if (c.stream) item.append(node('div', streamSaid(c.stream), c.stream.why ? 'hint bad' : 'hint'));
        // A phone that smooths its pictures until it warms shows the beacon's light late: what was taken out for it (lightlate.py).
        if (c.light_late_ms) item.append(node('div', `Read while its camera was smoothing its pictures: the beacon’s light came ${c.light_late_ms} ms late in them, which is taken out of this reading.`));
        list.append(item);
      }
      if (list.children.length) body.append(list);
      // Each phone's clock as the reading found it, beside the one kept for the programme engine (camera_clock_ms).
      if (last.clocks_read && Object.keys(last.clocks_read).length) {
        const kept = node('ul');
        for (const [name, c] of Object.entries(last.clocks_read)) kept.append(node('li', `${name}: its clock ${c.found_ms} ms${c.kept_ms != null ? ` against ${c.kept_ms} ms kept (moved ${c.moved_ms >= 0 ? '+' : ''}${c.moved_ms} ms)` : ', none kept'}${c.followed_ms != null ? `; followed since by its own reports (${c.followed_ms >= 0 ? '+' : ''}${c.followed_ms} ms), so the programme engine has it at ${c.engine_ms} ms` : ''}${c.out_ms != null ? `: ${Math.abs(c.out_ms)} ms out of step with the other phones there` : ''}`, Math.abs((c.out_ms != null ? c.out_ms : c.moved_ms) || 0) > 33 ? 'bad' : ''));
        body.append(node('p', 'The phones’ clocks as this reading found them (nothing changed):'), kept);
      }
      // The programme mix's own timing, as this run read it in OBS's recording of the programme (StageBeacon.mixed): set,
      // checked (as good as right: left), left (not set over a better measurement), or not read, with why.
      const mixed = last.mix;
      if (mixed && last.state !== 'running') {
        const heard = mixed.off_ms == null ? '' : `heard ${late(mixed.off_ms)} against ${mixed.leader}’s picture in OBS’s recording of the programme${mixed.clear_db != null ? ` (its hiss ${mixed.clear_db} dB clear)` : ''}`;
        const rests = !mixed.rests_on ? '' : ` ${mixed.unsure_ms ? `To within about ${mixed.unsure_ms} ms, resting` : 'Resting'} on ${mixed.rests_on.join('; ')}.`;
        const words = mixed.state === 'set' ? `The programme mix: ${heard}. Its timing is set to ${mixed.trim_ms} ms, from ${mixed.from_ms}.${rests}`
          : mixed.state === 'checked' ? `The programme mix: ${heard}, which is within what this reading can tell. Its timing is left at ${mixed.trim_ms} ms, and counts as checked.${rests}`
          : mixed.beyond ? `The programme mix: ${heard}. ${mixed.problem}`
          : mixed.off_ms != null ? `The programme mix: ${heard}. Nothing was changed (its timing is still ${mixed.trim_ms} ms): ${mixed.why}.${rests}`
          : `The programme mix’s timing was not measured: ${mixed.why}${mixed.clear_db != null ? ` (its hiss ${mixed.clear_db} dB clear)` : ''}.${mixed.kept ? ' OBS’s recording of it is kept on this computer, with what it was read for, to be looked into (the one before it replaced).' : ''}`;
        // The mixing desk on air: it was held where it was played from while OBS recorded (Manager.mix_recorded), and
        // how far that stood from where it should be is taken off what was heard.
        const held = !mixed.desk ? '' : mixed.desk_off_ms == null ? ' The mixing desk was on air: what was timed is the desk.'
          : ` The mixing desk was on air: what was timed is the desk, held where it was played from while OBS recorded (${Math.abs(mixed.desk_off_ms)} ms ${mixed.desk_off_ms < 0 ? 'sooner' : 'later'} than where it should be, taken off; that place moved ${Math.abs(mixed.desk_moved_ms || 0)} ms meanwhile).`;
        body.append(node('p', words + held, mixed.state === 'set' || mixed.state === 'checked' ? '' : 'bad'));
      }
      if (last.own) body.append(node('p', last.own.why ? `The beacon’s own part was not measured: ${last.own.why}.` : `The beacon’s own part: ${last.own.own_ms} ms (${last.own.how}${Object.keys(last.own.cameras).length > 1 ? `, the cameras within ${last.own.spread_ms} ms of each other` : ''}).`, last.own.why ? 'bad' : ''));
      // The network cameras, timed against the phones by the same light (sync.SyncKeeper.time_by_beacon).
      const net = last.network;
      if (net?.why) body.append(node('p', `The network cameras were not timed: ${net.why}.`, 'bad'));
      else if (net) {
        const timed = node('ul');
        for (const [name, c] of Object.entries(net.cameras || {})) {
          const words = c.why ? `not timed: ${c.why}${c.likeness != null ? ` (seen ${c.likeness})` : ''}`
            : `${Math.abs(c.own_ms)} ms ${c.own_ms < 0 ? 'early' : 'late'} by itself against ${c.against.join(', ')} (seen ${c.likeness}): ${c.held_ms === c.from_ms ? `left as it is, held by ${c.held_ms} ms` : `held by ${c.held_ms} ms now, from ${c.from_ms} ms`}`;
          timed.append(node('li', `${name}: ${words}`, c.why ? 'bad' : ''));
        }
        body.append(node('p', `Network cameras, timed by the beacon’s light as OBS shows it (phones watched: ${(net.phones || []).join(', ') || 'none'}):`), timed);
      }
      // How late each network camera's pictures come to the programme engine, from the relay against the phones' light
      // (stagebeacon.StageBeacon.late: camera_late_ms): the only timing of them a run makes with OBS closed.
      const engineLate = last.late;
      if (engineLate?.why) body.append(node('p', `The network cameras’ lateness for the programme engine was not read: ${engineLate.why}.`, 'bad'));
      else if (engineLate && Object.keys(engineLate).length) {
        const lates = node('ul');
        for (const [name, c] of Object.entries(engineLate)) lates.append(node('li', `${name}: ${c.why ? `${c.late_ms != null ? `kept at ${c.late_ms} ms; ` : 'not read: '}${c.why}` : `${c.late_ms} ms late`}`, c.why && c.late_ms == null ? 'bad' : ''));
        body.append(node('p', 'Network cameras, how late their pictures come to the programme engine (read from the camera relay):'), lates);
      }
    }
    for (const [key, words] of [['corrects', 'Put a camera’s lip sync right by itself when its own lateness has moved'], ['auto', 'Measure by itself before the show (its hiss is then heard in the room every quarter of an hour, and after a stream restarts, until OBS records or streams)'],
      ['network', 'Time the network cameras against the phones by its light, with every run'],
      ['level_auto', 'Play its hiss louder by itself, once, when a run somebody asked for did not hear it clearly (never louder than the loudest, and never a run it makes by itself)']]) {
      if (state[key] == null) continue;
      const label = node('label'), box = document.createElement('input'); box.type = 'checkbox'; box.checked = state[key]; box.disabled = !admin;
      box.onchange = async () => { try { beacon(await api('/api/beacon/settings', { [key]: box.checked })); } catch (error) { box.checked = !box.checked; concert.fail(error); } };
      label.append(box, node('span', ` ${words}`)); body.append(label);
    }
    // How loud its hiss is (beacon.LEVELS): a gentle "shhh", never a beep; louder only for a camera far off or a loud room.
    const LOUDNESS = { '-42': 'softest', '-36': 'soft (as it comes)', '-30': 'clearer, for a camera far off or a loud room', '-24': 'loudest' };
    const loud = node('label'), pick = document.createElement('select'); pick.disabled = !admin;
    for (const level of state.levels || []) { const o = document.createElement('option'); o.value = String(level); o.textContent = `${LOUDNESS[String(level)] || ''} (${level} dB)`; pick.append(o); }
    if (state.level_db != null) pick.value = String(state.level_db);
    const was = pick.value;
    pick.onchange = async () => { try { beacon(await api('/api/beacon/settings', { level_db: Number(pick.value) })); } catch (error) { pick.value = was; concert.fail(error); } };
    if (state.levels) { loud.append(node('span', 'Its hiss: '), pick); const line = node('p'); line.append(loud); body.append(line); }
    // The level a run found it had to be played at to be heard (StageBeacon.level_found), until the manager starts again or a level is chosen here.
    if (state.level_found && state.level_now_db != null && state.level_now_db !== state.level_db) {
      const at = new Date(state.level_found.at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      body.append(node('p', `Played at ${state.level_now_db} dB for now: a run at ${at} was not heard clearly at ${state.level_found.from_db} dB${state.level_found.clear_db == null ? '' : ` (${state.level_found.clear_db} dB clear)`} and was at ${state.level_found.db}. Choosing a level here forgets that.`, 'hint'));
    }
    // How often a run is made by itself for the network cameras' timing alone (stagebeacon.NETWORK_MINUTES), in a show too.
    if (state.network_choices) {
      const often = node('label'), every = document.createElement('select'); every.disabled = !admin || !state.network;
      for (const minutes of state.network_choices) { const o = document.createElement('option'); o.value = String(minutes); o.textContent = minutes ? `every ${minutes} minutes` : 'never'; every.append(o); }
      every.value = String(state.network_minutes);
      const before = every.value;
      every.onchange = async () => { try { beacon(await api('/api/beacon/settings', { network_minutes: Number(every.value) })); } catch (error) { every.value = before; concert.fail(error); } };
      often.append(node('span', 'Time the network cameras by itself, during a show too (its light only, next to no hiss): '), every); const line = node('p'); line.append(often); body.append(line);
    }
    // How often a reading is made by itself while the stopwatch runs (stagebeacon.READING_MINUTES).
    if (state.reading_choices) {
      const often = node('label'), every = document.createElement('select'); every.disabled = !admin;
      for (const minutes of state.reading_choices) { const o = document.createElement('option'); o.value = String(minutes); o.textContent = minutes ? `every ${minutes} minutes` : 'never'; every.append(o); }
      every.value = String(state.reading_minutes);
      const before = every.value;
      every.onchange = async () => { try { beacon(await api('/api/beacon/settings', { reading_minutes: Number(every.value) })); } catch (error) { every.value = before; concert.fail(error); } };
      often.append(node('span', 'While its stopwatch runs, read every camera changing nothing (its hiss is heard): '), every); const line = node('p'); line.append(often); body.append(line);
    }
    if (admin && state.candidates?.length) {
      const make = node('label'), choose = document.createElement('select');
      for (const c of state.candidates) {
        const o = document.createElement('option'); o.value = c.id;
        o.textContent = `${c.name}${!c.online ? ' (not connected)' : c.armed ? ' (armed as a camera: disarm it first)' : !c.switchable ? ` (app ${c.app_version || 'too old'}: choose Stage beacon on the phone)` : ''}`;
        o.disabled = !c.online || c.armed || !c.switchable; choose.append(o);
      }
      const first = state.candidates.find(c => c.online && !c.armed && c.switchable && (c.id === beaconPick || !beaconPick)) || state.candidates.find(c => c.online && !c.armed && c.switchable);
      if (first) choose.value = first.id;
      choose.onchange = () => { beaconPick = choose.value; };
      const go = button('Make it a stage beacon', 'It stops being a camera of the show: it shows the beacon screen and refuses to be armed until made a camera again');
      go.disabled = !first;
      go.onclick = act(go, '/api/beacon/mode', { get camera_id() { return choose.value; }, on: true }, switched);
      make.append(node('span', 'Make a paired phone a stage beacon: '), choose); const line = node('p'); line.append(make, ' ', go); body.append(line);
    }
    if (!admin) body.append(node('p', 'Those, and managing the beacon phones, are the administrator’s.', 'hint'));
    if (!state.relay) body.append(node('p', 'The cameras’ own streams are read from the camera relay, which is off: switch it on (System › Network) first. The network cameras’ timing is read from OBS and needs no relay.', 'hint bad'));
  }

  function cameras(state) {
    const body = $('#cameras-body'); body.replaceChildren();
    if (!state.cameras.length) { body.append(node('p', 'No camera is paired.', 'hint')); return; }
    const list = node('ul');
    for (const c of state.cameras) {
      const lips = state.lip_sync_by_camera[c.name];
      list.append(node('li', `${c.name}: ${c.online ? (c.streaming ? 'streaming' : 'connected, not streaming') : 'not connected'}${lips != null ? ` · lip sync ${lips} ms, measured` : ''}`));
    }
    body.append(list);
    if (!state.relay) body.append(node('p', 'Sound is measured from the camera relay, which is off: switch it on (System › Network) first.', 'hint bad'));
  }
})();
