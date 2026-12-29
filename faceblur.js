'use strict';
// Face blur (faceblur.py), on the Director page: the administrator's only. EXPERIMENTAL: hidden, and nothing blurred,
// until switched on in System › This computer (the switch is drawn here too). Then every face, or everyone but consenting
// performers, for the show and camera by camera; margin, strength, the fail-safe, and recordings. And, camera by camera,
// every face blurred on the phone itself, before anything is recorded or sent (blurred for good).
// Uses app.js's api(), node(), editing(), part, systemTab, role and csrf; nav.js's concert.sure().
(() => {
  const panel = document.querySelector('#face-blur'), system = document.querySelector('#face-blur-system');
  if (!panel) return;
  let state = null, said = '', busy = false, drawn = '', switchDrawn = '';
  const statuses = {}, phoneStatuses = {};   // camera id -> its status lines (here, on the phone), updated in place between rebuilds
  const body = node('div', ''), message = node('p', '');
  const heading = node('h3', 'Face blur '), badge = node('span', 'Experimental'); badge.className = 'badge warn'; heading.append(badge); heading.hidden = true;
  panel.append(heading, body, message);
  panel.hidden = true;                 // until the manager says whether it is switched on
  const caution = () => { const line = node('p', state.experimental); line.className = 'recording-warning'; return line; };

  // Saved as every setting of the Director page is (app.js saveSetting): said beside it.
  const send = async settings => { state = await api('/api/face-blur', { method: 'POST', body: JSON.stringify(settings) }); };
  const change = (settings, key) => saveSetting(key, () => send(settings)).then(() => { drawn = ''; paint(); });       // refused: back to what it is
  function select(options, value, pick, label) {
    const choice = document.createElement('select'); choice.setAttribute('aria-label', label); choice.disabled = busy;
    for (const [v, text] of options) { const option = node('option', text); option.value = v; option.selected = String(v) === String(value); choice.append(option); }
    const key = `face:${label}`; choice.dataset.saves = key; choice.onchange = () => pick(choice.value, key);
    return choice;
  }
  const row = (label, ...controls) => { const line = node('p', ''); line.append(node('span', `${label} `), ...controls, ' ', ...controls.filter(each => each.dataset?.saves).map(each => savedMark(each.dataset.saves))); return line; };
  const modeName = id => state.modes.find(m => m.id === id)?.name || id;

  function cameraLine(camera) {
    const own = state.own[camera.id], phone = (state.phones || {})[camera.id];
    const line = node('li', '');
    const options = [['', `As the show (${modeName(state.mode).toLowerCase()})`], ...state.modes.map(m => [m.id, m.name])];
    const here = select(options, own || '', (v, key) => change({ cameras: { [camera.id]: v || null } }, key), `Face blur for ${camera.name}`);
    if (phone === 'phone') { here.disabled = true; here.title = 'Blurred on the phone only: nothing is done here.'; }
    if (phone === 'both') { here.disabled = true; here.title = 'The phone blurs every face; this computer blurs every face it left showing.'; }
    line.append(node('strong', `${camera.name} `), here, ' ', savedMark(here.dataset.saves));
    statuses[camera.id] = node('small', ''); line.append(statuses[camera.id]); status(camera.id);
    // On the phone: every face, before anything leaves it. Switching it on is asked about, since it cannot be undone
    // for what is recorded meanwhile.
    const phoneOptions = [['', 'Not on the phone'], ...(state.phone_choices || []).map(c => [c.id, `${c.name}: every face, blurred for good`])];
    const onPhone = select(phoneOptions, phone || '', async (v, key) => {
      if (v && !phone && !await concert.sure(`Blur every face on ${camera.name}'s phone?\n\n${state.permanent}`, { ok: 'Blur on the phone' })) { drawn = ''; paint(); return; }
      change({ phones: { [camera.id]: v || null } }, key);
    }, `Face blur on ${camera.name}'s phone`);
    const phoneLine = node('div', ''); phoneLine.append(node('span', 'On the phone: '), onPhone, ' ', savedMark(onPhone.dataset.saves));
    phoneStatuses[camera.id] = node('small', ''); phoneLine.append(phoneStatuses[camera.id]);
    if (phone) { const warning = node('p', 'Recordings on the phone, camera files and the stream are blurred for good: no unblurred copy is kept anywhere.'); warning.className = 'recording-warning'; phoneLine.append(warning); }
    line.append(phoneLine);
    return line;
  }
  function status(id) {
    const now = state.cameras[id] || { mode: 'off' }, line = statuses[id];
    if (!line) return;
    let text = '';
    if (now.mode === 'off') text = '';
    else if (now.blind) text = `${state.failsafe === 'off' ? 'faces may show unblurred' : state.failsafe === 'off_air' ? 'kept off air and blurred whole' : 'whole picture blurred'} for ${Math.round(now.blind_seconds)} s: ${now.why}`;
    else if (now.why) text = now.why;
    else text = `${now.looks_per_second} looks a second${now.ahead_seconds != null ? `, ${now.ahead_seconds.toFixed(1)} s ahead of OBS` : ''}${now.detect_ms != null ? `, ${Math.round(now.detect_ms)} ms to find faces (at most ${Math.round(now.detect_ms_most)})` : ''}, ${now.faces ?? 0} face${now.faces === 1 ? '' : 's'} now${now.decoder ? `, ${now.decoder === 'processor' ? 'decoded on the processor' : `decoded by ${now.decoder}`}` : ''}${now.in_obs ? '' : ' · not in OBS yet'}`;
    line.textContent = text ? ` ${text}` : now.phone === 'phone' ? ' nothing here: the phone blurs it' : '';
    if (now.backup && !now.blind && !now.why) line.textContent = ` Backing up the phone: ${backupWords(now.backup)}${now.in_obs ? '' : ' · not in OBS yet'}`;
    line.className = now.mode !== 'off' && (now.blind || (now.why && !now.looks_per_second)) ? 'recording-warning' : '';
    const phoneLine = phoneStatuses[id];
    if (!phoneLine) return;
    const said = now.phone_state;
    phoneLine.textContent = now.phone ? ` ${now.phone_check || 'not heard from yet'}` : '';
    phoneLine.className = now.phone && (!said || ['failsafe', 'unavailable'].includes(said.state)) ? 'recording-warning' : '';
  }

  // What the backup of a phone found (faceblur.backup): what the phone blurred, what was added here, and how often the
  // phone left a face showing (as faceblur.backup_words says it in readiness).
  function backupWords(b) {
    const last = b.last_minute, all = b.since_start, misses = last.missed + last.partly;
    const faces = n => `${n} face${n === 1 ? '' : 's'}`;
    let text = `in the last minute the phone blurred ${faces(last.phone_faces)} in the frames looked at here; ${faces(misses)} it left showing were blurred here`;
    if (misses && last.missed_share != null) text += ` (${Math.round(last.missed_share * 100)}% of the faces seen; ${last.caught} as they appeared${last.partly ? `, ${last.partly} partly outside its blur` : ''})`;
    if (all.looks) text += `. Since the manager started: ${all.caught || 0} caught${all.missed_share != null ? `, the phone missed ${Math.round(all.missed_share * 100)}% of the faces` : ''}`;
    if (!b.reports) text += '. The phone is not reporting where it blurs (app 0.9.33 does): every face found is blurred here';
    else if (b.phone_now === 'blind') text += '. The phone is blind now: every face found is blurred here';
    return text;
  }

  function paint() {
    if (!state) return;
    if (editing(panel)) return;
    // Rebuilt only when a setting changes; otherwise only the cameras' lines, so nothing moves under the pointer.
    const { cameras, files_job, ...settings } = state;
    const key = JSON.stringify([settings, Object.fromEntries(Object.entries(cameras).map(([id, c]) => [id, c.mode])), files_job, busy, said]);
    if (key === drawn) { Object.keys(statuses).forEach(status); return; }
    drawn = key;
    body.replaceChildren();
    body.append(node('p', 'Faces in the programme made unrecognisable, placed as OBS shows each moment: the manager finds them in each camera’s picture a few seconds before OBS shows it, on this computer. Off unless chosen here.'));
    if (state.migrated) body.append(node('p', 'Switched on for you when the manager was updated, because face blur was already in use here: it was not stopped. Switch it off in System › This computer.'));
    const caveat = node('p', state.caveat); caveat.className = 'recording-warning'; body.append(caveat);
    body.append(row('For the show:', select(state.modes.map(m => [m.id, m.name]), state.mode, (v, key) => change({ mode: v }, key), 'Face blur for the show')));
    body.append(caution());
    if (!state.chosen && state.event_default !== 'off') body.append(node('small', `This kind of event starts with “${modeName(state.event_default).toLowerCase()}”.`));
    const used = [state.mode, ...Object.values(state.own)];
    if ((used.includes('others') || used.includes('chosen')) && !state.recognising)
      body.append(node('p', 'No performer can be recognised now (Plus AI, with performers enrolled on the People page and recognition on): every face is blurred.'));
    if (used.includes('chosen')) {
      const chosen = node('p', state.recognising ? `${state.chosen_people} ${state.chosen_people === 1 ? 'person is' : 'people are'} chosen. ` : '');
      chosen.append('Choose who on the ');
      const link = document.createElement('a'); link.href = '/people'; link.textContent = 'People page'; chosen.append(link);
      chosen.append(': enrol them from a camera’s picture, with their consent, and tick “Blur their face”. Only enrolled people can be recognised: a chosen person the camera does not recognise (turned away, changed clothes) may show unblurred.');
      body.append(chosen);
    }
    const list = node('ul', ''); list.className = 'face-blur-cameras';
    for (const camera of state.cameras_list) list.append(cameraLine(camera));
    body.append(node('h3', 'Camera by camera'), node('small', 'Experimental, on every camera: it may miss faces. “On the phone” blurs every face on the camera itself, before anything is recorded or sent, for a camera whose picture must never leave it unblurred; the look and the fail-safe below apply there too.'), list);
    body.append(node('h3', 'How'));
    const margin = document.createElement('input'); margin.type = 'number'; margin.min = 0; margin.max = 150; margin.step = 'any'; margin.value = Math.round(state.margin * 100); margin.size = 4; margin.disabled = busy;
    margin.setAttribute('aria-label', 'Margin round each face, percent of the face');
    margin.dataset.saves = 'face:margin'; savedTyped('face:margin', [margin], ([percent]) => send({ margin: Number(percent) / 100 }));
    body.append(row('Margin round each face:', margin, node('span', ' % of the face')));
    body.append(row('Strength:', select(state.style === 'smooth' ? [['strong', 'Strong'], ['medium', 'Medium'], ['light', 'Light']] : [['strong', 'Strong (at most 4 blocks down a face)'], ['medium', 'Medium (at most 6)'], ['light', 'Light (at most 9)']], state.strength, (v, key) => change({ strength: v }, key), 'Strength')));
    body.append(row('What is covered:', select([['whole', 'The whole face, and some of the head round it'], ['face', 'The face: ears, forehead, eyes, nose and chin'], ['eyes', 'Only the eyes and nose']], state.area, (v, key) => change({ area: v }, key), 'What is covered')));
    if (state.area === 'eyes') body.append(node('small', 'Covering only the eyes and nose hides less: people can still be recognised by their mouth, jaw, hair and voice. For anonymity, cover the whole face.'));
    if (state.area === 'face') body.append(node('small', 'The face from ear to ear and forehead to chin; hair and neck stay visible, and people can be recognised by them. For anonymity, cover the whole face and head.'));
    body.append(row('Shape:', select([['oval', 'An oval'], ['rectangle', 'A rectangle']], state.shape, (v, key) => change({ shape: v }, key), 'Shape')));
    body.append(row('Look:', select([['pixelate', 'Square blocks'], ['smooth', 'Soft blur']], state.style, (v, key) => change({ style: v }, key), 'Look')));
    body.append(row('If detection stalls or falls behind:', select(state.failsafes.map(f => [f.id, f.name]), state.failsafe, (v, key) => change({ failsafe: v }, key), 'Fail-safe')));
    body.append(node('small', 'For strict anonymity, keep a fail-safe on: a camera whose pictures were not all looked at in time is blurred whole (or kept off air) for exactly those moments, logged and shown in its readiness.'));
    body.append(node('h3', 'Recordings'));
    const files = [['off', 'No'], ['copy', 'Yes, a blurred copy beside it'], ['replace', 'Yes, and keep only the blurred one']];
    body.append(row('Blur each camera file afterwards:', select(files, state.files, (v, key) => change({ files: v }, key), 'Camera files')));
    body.append(row('Blur the programme recording afterwards:', select(files, state.programme, (v, key) => change({ programme: v }, key), 'Programme recording')));
    body.append(node('small', 'Afterwards every picture is looked at, more closely than live, so faces the live blur missed are caught too. It takes about as long as the recording for each file. Exports: python -m camera_manager.blurfiles "<file>"'));
    const job = state.files_job;
    if (job) body.append(node('p', `${job.state === 'blurring' ? 'Blurring' : job.state === 'failed' ? `Could not blur: ${job.problem}` : 'Last blurred'}: ${(job.files || []).map(f => `${f.file.split('/').pop()} ${f.state === 'blurring' ? Math.round(f.share * 100) + '%' : f.state}${f.problem ? ` (${f.problem})` : ''}${f.result && f.result.phone_blurred ? ` (blurred on the phone; ${f.result.faces} faces it left showing found)` : ''}`).join(' · ')}`));
    const detector = node('p', state.problem ? `Face detector: ${state.problem}` : state.detector ? `Faces are found by ${state.detector}, on this computer.` : `Face detector: ${state.detector_kind === 'vision' ? 'Apple Vision' : 'YuNet'}, loaded when face blur is first used.`);
    if (state.problem) detector.className = 'recording-warning';
    body.append(detector);
    if (state.detector_kind === 'vision') body.append(node('small', 'Download YuNet in AI set-up below to find small faces too: Vision misses faces smaller than about a twentieth of the picture’s height.'));
    if (state.obs_problem) { const trouble = node('p', `OBS: ${state.obs_problem}`); trouble.className = 'recording-warning'; body.append(trouble); }
    const off = state.mode === 'off' && !Object.values(state.own).some(m => m !== 'off') && !Object.values(state.phones || {}).some(m => m === 'both');
    if (off) {
      const remove = node('button', 'Take face blur out of OBS'); remove.disabled = busy;
      remove.title = 'Removes the scenes face blur made in OBS and its layer from every scene. It makes them again when face blur is next on.';
      remove.onclick = async () => { busy = true; try { const done = await api('/api/face-blur/remove', { method: 'POST', body: '{}' }); said = `Removed ${done.removed.length} scenes from OBS.`; } catch (error) { said = error.message; } busy = false; refresh(); };
      body.append(remove);
    }
    message.textContent = said; message.className = said && said !== 'Saving…' ? 'recording-warning' : '';
  }
  // The switch (System › This computer): face blur exists only once an administrator switches it on.
  async function flip(on) {
    const question = on
      ? `Switch experimental face blur on?\n\n${state.experimental}\n\nIts settings then appear on the Director page; nothing is blurred until you choose it there.`
      : 'Switch face blur off?\n\nNothing is blurred from now on, live or in recordings, and its settings are hidden. They are kept for when it is next switched on.';
    if (!await concert.sure(question, { ok: on ? 'Switch on' : 'Switch off', danger: !on })) { switchDrawn = ''; paintSwitch(); return; }
    busy = true;
    try { state = await api('/api/face-blur/experimental', { method: 'POST', body: JSON.stringify({ enabled: on }) }); said = ''; } catch (error) { said = error.message; }
    busy = false; drawn = ''; switchDrawn = ''; paintSwitch();
  }
  function paintSwitch() {
    if (!system || !state || editing(system)) return;
    const key = JSON.stringify([state.enabled, state.migrated, busy, said]);
    if (key === switchDrawn) return;
    switchDrawn = key;
    const label = node('label', ''), box = document.createElement('input'); box.type = 'checkbox'; box.checked = !!state.enabled; box.disabled = busy;
    box.onchange = () => flip(box.checked);
    label.append(box, node('span', ' Face blur (experimental): may miss faces, especially small, turned or fast-moving ones. Do not rely on it to hide anyone.'));
    system.replaceChildren(node('h3', 'Experimental features'), label);
    system.append(node('small', state.enabled ? ' On: set it up on the Director page (Face blur).' : ' Off: nothing is blurred, and face blur’s settings are hidden everywhere.'));
    if (state.migrated) system.append(node('p', 'Switched on when the manager was updated, because face blur was already in use here, so that it did not silently stop blurring.'));
    if (said) { const trouble = node('p', said); trouble.className = 'recording-warning'; system.append(trouble); }
  }
  async function refresh() {
    const director = typeof part !== 'undefined' && part === '/director', switching = system && !system.hidden;
    if (role !== 'admin' || !csrf || !(director || switching)) { if (!director || role !== 'admin') panel.hidden = true; return; }
    if (busy || editing(panel) || (system && editing(system))) return;
    try { state = await api('/api/face-blur'); } catch (error) { message.textContent = error.message; return; }
    panel.hidden = !director || !state.enabled; heading.hidden = !state.enabled;
    if (!state.enabled) { body.replaceChildren(); drawn = ''; }
    else if (director) paint();
    paintSwitch();
  }
  setInterval(refresh, 3000); refresh();
})();
