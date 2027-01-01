'use strict';
// Get ready (getready.py), on the Show page under the readiness line: one press that opens OBS, makes the scenes it lacks,
// arms and starts every phone, lines sound and picture up from the stage beacon, matches the cameras' colours, and says
// what is left. The manager does it, whatever page is looked at meanwhile; this shows its steps, asks before the beacon may
// sound, and puts the beacon run's questions to whoever started it (the colours are matched unasked, in a step of their own). It never says the show is ready: the readiness line above does.
(() => {
  const panel = document.querySelector('#get-ready');
  if (!panel) return;
  let state = null, said = '', busy = false, drawn = '', timer = null, asking = 0;
  const node = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
  const button = (text, act, className) => { const b = node('button', text, className); b.type = 'button'; b.disabled = busy; b.onclick = act; return b; };
  const MARK = { pending: ['○', 'to come'], running: ['…', 'going on'], done: ['✓', 'done'], attention: ['!', 'needs you'], skipped: ['–', 'not done'] };
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  async function begin() {
    const beacon = state.offer.beacon;
    const got = await window.concert.ask({ title: 'Get ready for the show?', ok: 'Get ready',
      text: (state.offer.without_obs || !window.concert.obsOn() ? (window.concert.obsOn() ? 'The programme comes from the programme engine, so OBS is left closed. ' : '') + 'This arms every phone, sets its clock and starts its stream, then has the stage beacon read the phones’ clocks for the engine and matches the cameras’ colours.\n\n'
        : 'This opens OBS if it is closed, adds any camera scenes it lacks, arms every phone, sets its clock and starts its stream, then lines up sound and picture and matches the cameras’ colours.\n\n')
        + 'It starts no recording and no live stream.' + (beacon ? '' : '\n\nNo stage beacon stands ready, so sound and picture are left for you to measure.'),
      fields: beacon ? [{ name: 'beacon', type: 'checkbox', value: true, label: `Let the stage beacon (${beacon.name}) sound: a hiss for about half a minute at a time, heard in the room, a few minutes from now` }] : [] });
    if (got) send({ do: 'start', beacon: !!got.beacon });
  }

  // What the beacon run asks (calibrate.py's run.ask), answered here by the page that started it; another can pick it up on Calibrate.
  function question(calibration) {
    const ask = calibration.ask, box = node('div', undefined, 'get-ready-ask');
    box.append(node('p', ask.said));
    if (!calibration.yours) { const link = node('a', 'Answer it on the Calibrate page'); link.href = window.concert.at('/calibration'); box.append(link); return box; }
    if (ask.pictures?.length) {
      const pictures = node('div', undefined, 'get-ready-pictures');
      for (const [words, which] of ask.pictures) {
        const figure = node('figure'), image = document.createElement('img');
        image.src = `/api/calibrate/picture/${which}?step=${ask.step}`; image.alt = words;
        figure.append(image, node('figcaption', words)); pictures.append(figure);
      }
      box.append(pictures);
    }
    let select = null;
    if (ask.kind === 'sound') {
      select = document.createElement('select'); select.setAttribute('aria-label', 'Camera');
      for (const camera of ask.cameras) select.append(new Option(camera.name, camera.id));
      if (ask.cameras.some(c => c.id === ask.now.camera)) select.value = ask.now.camera;
      box.append(select);
    }
    const row = node('p', undefined, 'get-ready-row');
    for (const [value, words] of ask.options) {
      row.append(button(words, async () => {
        busy = true; paint();
        try { await api('/api/calibrate/choose', { method: 'POST', body: JSON.stringify({ run: calibration.id, step: ask.step, choice: select && value !== 'keep' ? { camera: select.value, others: value } : value }) }); said = ''; }
        catch (error) { said = error.message; }
        busy = false; refresh();
      }, value === 'go' || value === 'keep' && ask.kind === 'keep' ? 'primary' : ''));
    }
    box.append(row); return box;
  }

  async function fix(what) {
    busy = true; said = 'Doing that…'; paint();
    try { said = (await api('/api/start-check', { method: 'POST', body: JSON.stringify({ what: 'record', fix: what.id }) })).did; }
    catch (error) { said = `Not done: ${error.message}`; }
    busy = false; refresh();
  }

  function items(title, list, open) {
    const fold = document.createElement('details'); fold.open = open; fold.dataset.fold = title;
    fold.append(node('summary', `${title} (${list.length})`));
    const rows = node('ul');
    for (const entry of list) {
      const row = node('li'); row.append(node('strong', entry.label), node('span', ` ${entry.detail}`));
      if (entry.action) { row.append(' '); if (entry.href) { const link = node('a', entry.action); link.href = window.concert.at(entry.href); row.append(link); } else row.append(node('em', `${entry.action}.`)); }
      rows.append(row);
    }
    fold.append(rows); return fold;
  }

  function left(found, parts) {
    for (const problem of found.problems) {
      const block = node('div', undefined, 'get-ready-ask'), row = node('p', undefined, 'get-ready-row');
      block.append(node('p', problem.said));
      for (const way of problem.fixes) {
        if (way.href) { const link = node('a', way.label, 'button'); link.href = window.concert.at(way.href); row.append(link); } else row.append(button(way.label, () => fix(way)));
      }
      block.append(row); parts.push(block);
    }
    if (found.cannot_check) parts.push(node('p', `Whether a recording could start cannot be told: ${found.cannot_check}`, 'recording-warning'));
    if (found.todo.length) { parts.push(items('Left for you', found.todo, true)); const p = node('p'), link = node('a', 'Put these right on the Calibrate page'); link.href = window.concert.at('/calibration'); p.append(link); parts.push(p); }
    if (found.unknown.length) parts.push(items('Cannot be told from here', found.unknown, false));
    if (found.measured.length) parts.push(items('What was measured', found.measured, false));
  }

  function paint() {
    if (!state) return;
    const { run, offer, calibration } = state, going = run?.state === 'running';
    panel.hidden = part !== '/' || (!!offer.cannot && !going);       // on air there is nothing to get ready: the room is the programme's
    const key = JSON.stringify([state, said, busy]);
    if (key === drawn) return;
    drawn = key;
    const folds = Object.fromEntries([...panel.querySelectorAll('details')].map(d => [d.dataset.fold, d.open]));
    const focused = panel.contains(document.activeElement) ? document.activeElement.textContent : null;
    const parts = [node('h2', 'Get ready')];
    if (!run) parts.push(node('p', offer.without_obs || !window.concert.obsOn() ? 'One press before a show: starts every camera, has the stage beacon read the phones’ clocks for the programme engine, matches the cameras’ colours, and lists what is left for you.' + (window.concert.obsOn() ? ' OBS is left closed.' : '') + ' It never starts a recording or a live stream.'
      : 'One press before a show: opens OBS, starts every camera, lines up sound and picture, matches the cameras’ colours, and lists what is left for you. It never starts a recording or a live stream.'));
    const row = node('p', undefined, 'get-ready-row');
    if (going) {
      row.append(button('Stop', () => send({ do: 'stop' }), 'danger'));
      if (run.beacon && !run.sounding && ['pending', 'running'].includes(run.steps.find(s => s.id === 'timing').state)) row.append(button('Leave the stage beacon out', () => send({ do: 'skip' })));
    } else {
      row.append(button(run ? 'Get ready again' : 'Get ready', begin, run ? '' : 'primary'));
      if (run) row.append(button('Put this away', () => send({ do: 'clear' })));
    }
    if (run) {
      const ended = { done: 'Finished', stopped: 'Stopped', failed: 'Could not finish' }[run.state];
      const summary = node('p', going ? 'Going on. You can leave this page: it carries on.' : run.state === 'done' ? `${ended} at ${new Date(run.ended * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : `${ended}. ${run.problem || ''}`, run.state === 'failed' ? 'recording-warning' : '');
      summary.setAttribute('role', 'status'); parts.push(summary);
      const list = node('ol', undefined, 'get-ready-steps');
      for (const step of run.steps) {
        const [mark, words] = MARK[step.state], line = node('li', undefined, step.state), sign = node('span', mark, 'mark');
        sign.setAttribute('role', 'img'); sign.setAttribute('aria-label', words);
        const body = node('div'); body.append(node('strong', step.label));
        if (step.said) body.append(node('span', ` ${step.said}`));
        if (going && step.id === 'timing' && run.sounds_in !== null) body.append(node('span', `. It sounds in ${clock(run.sounds_in)}`));
        if (step.notes.length) { const notes = node('ul'); for (const note of step.notes) notes.append(node('li', note)); body.append(notes); }
        // A camera the colour match found showing something else than the reference: proposed, never left out unasked (leftout.py).
        if (!going) for (const offer of step.proposals || []) {
          const ask = node('div', undefined, 'get-ready-ask'), choices = node('p', undefined, 'get-ready-row');
          ask.append(node('p', `${offer.name} shows something else than ${offer.reference}${offer.seen ? ` (${offer.seen})` : ''}. Leave it out of colour matching?`));
          choices.append(button('Leave it out', () => send({ do: 'leave_out', camera: offer.id }), 'primary'), node('small', ' It keeps its own colours, and later matches leave it alone. Put it back here or on the Colour page.'));
          ask.append(choices); body.append(ask);
        }
        // A camera left out of colour matching can be put back from here too: the Colour page is the administrator's.
        if (!going && step.left_out_cameras?.length) {
          const back = node('p', undefined, 'get-ready-row');
          for (const camera of step.left_out_cameras) back.append(button(`Put ${camera.name} back in colour matching`, () => putBack(camera)));
          body.append(back);
        }
        line.append(sign, body); list.append(line);
      }
      parts.push(list);
    }
    if (calibration?.ask) parts.push(question(calibration));
    if (state.left) left(state.left, parts);
    parts.push(row);
    if (said) { const line = node('p', said); line.setAttribute('role', 'status'); parts.push(line); }
    panel.replaceChildren(...parts);
    for (const fold of panel.querySelectorAll('details')) if (fold.dataset.fold in folds) fold.open = folds[fold.dataset.fold];
    if (focused) [...panel.querySelectorAll('button, a, summary')].find(e => e.textContent === focused)?.focus({ preventScroll: true });
  }

  async function putBack(camera) {
    busy = true; paint();
    try { await api('/api/colour/left-out', { method: 'POST', body: JSON.stringify({ camera: camera.id, left_out: false }) }); said = `${camera.name} is back in colour matching: the next match takes it in.`; }
    catch (error) { said = error.message; }
    busy = false; refresh();
  }

  async function send(body) {
    busy = true; asking++; paint();
    try { state = await api('/api/get-ready', { method: 'POST', body: JSON.stringify(body) }); said = ''; }
    catch (error) { said = error.message; }
    busy = false; paint(); schedule();
  }
  async function refresh() {
    const showing = typeof part !== 'undefined' && part === '/' && csrf && !document.hidden;
    if (showing && !busy) {
      const mine = ++asking;                                   // an answer that a press has overtaken is not drawn
      try { const got = await api('/api/get-ready'); if (mine === asking) { state = got; paint(); } } catch (error) { /* the page says when the manager does not answer */ }
    }
    schedule();
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(refresh, state?.run?.state === 'running' ? 1000 : 5000); }
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('concert-part', refresh);
  refresh();
})();
