'use strict';
let csrf = '', busy = new Set();
// The page is drawn one run at a time (concert.single): asked again meanwhile, it runs once more when done.
const refresh = () => drawAllOnce();
const drawAllOnce = (() => { let run = null; return () => (run ||= window.concert.single(drawAll))(); })();
// Latest command per camera: shown on its card while running and until the next one.
const activity = new Map();
function paintActivity() {
  // Only the per-camera command lines; other status boxes share the styling but are not driven from here.
  for (const line of document.querySelectorAll('.activity[data-camera]')) {
    const current = activity.get(line.dataset.camera);
    line.hidden = !current;
    if (!current) continue;
    line.replaceChildren();
    if (current.state === 'RUNNING') {
      line.className = 'activity running';
      line.append(document.createElement('progress'), node('span', `${current.label}: waiting for the camera… ${Math.round((Date.now() - current.started) / 1000)} s`));
    } else {
      line.className = `activity ${current.state === 'SUCCEEDED' ? 'done' : 'failed'}`;
      line.append(node('span', `${current.label}: ${current.state === 'SUCCEEDED' ? 'done' : current.state}${current.error ? ` — ${current.error}` : ''} (${new Date(current.finished).toLocaleTimeString()})`));
    }
  }
}
// Only while a command is running or has just ended (its line shows its seconds); not on every half-second for nothing.
setInterval(() => { if (!document.hidden && [...activity.values()].some(a => a.state === 'RUNNING')) paintActivity(); }, 500);
const result = document.querySelector('#result');
async function api(path, options = {}) {
  // A reading that is not answered in 10 s is given up, so that hung requests do not pile up to the browser's limit.
  const { response, data, unreachable } = await window.concert.fetchJson(path, { ...options, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, ...options.headers } });
  if (!response.ok) { const failure = new Error(data.detail || `HTTP ${response.status}`); failure.unreachable = unreachable; throw failure; }
  return data;
}
// Which part of the main page is showing, and which sections belong to it.
const PARTS = {
  '/': ['#ready', '#show-today', '#get-ready', '#end-show', '#credits-reminder', '#recording-alerts', '#awake-alert', '#program', '#show-line', '#recipe-now', '#all-cameras', '#fleet', '#heat-plan', '#show-details', '#program-details'],
  '/recipe': ['#recipe'],
  // The shows ahead (showbook.py): planned here, loaded here or on the Live page (showbook.js).
  '/shows': ['#shows'],
  '/cameras': ['#cameras', '#studio', '#bands-fold', '#bands', '#plug-switch'],
  '/colour': ['#colour'],
  '/director': ['#director-settings', '#looks-fold', '#looks-settings', '#face-blur', '#model-fold', '#model-settings', '#timing-fold', '#obs-sync', '#captions-fold', '#explain', '#ai-fold', '#ai-setup'],
  // Sound in a page of its own (2026-10-25): listening and voice calls, and the programme's sound and lip sync, each a section (SOUND).
  '/sound': ['#sound-tabs', '#voice-shots', '#programme-sound', '#desk-audio'],
  // Power in a page of its own (2026-11-06): the plugs the chargers are on, and what each one charges.
  '/power': ['#power', '#keep-awake'],
  // The live stream's destination and quality, a page of its own (2026-12-21): livestream.js draws it.
  '/live-stream': ['#live-stream'],
  '/recordings': ['#recordings-tabs', '#pc-recordings', '#relay'],
  // Social cuts and their editor, a page of their own in the Library (2026-12-06).
  '/social-cuts': ['#social-cuts'],
  // Who performed and who helped (credits.py), and what they look like at the end of a release (credits.js).
  '/credits': ['#credits'],
  '/packs': ['#packs'],                    // a band's marketing pack, made of an imported show (bandpack.js)
  '/brand': ['#brand'],                    // an organisation's fonts, colours and logo for its credits (brand.js)
  '/imported-shows': ['#imported-shows'],
  '/system': ['#system-tabs', '#devices-setup', '#manager-update', '#release', '#battery', '#silence', '#phone-recording', '#network', '#access', '#locations', '#transfer', '#support', '#ai-system', '#addons', '#relay-system', '#decoding', '#face-blur-system'],
};
// System's own sections, each a tab: [address after the #, name, its panels]. Done once per installation, phone or venue.
const SYSTEM = [
  ['devices', 'Cameras', ['#devices-setup', '#battery', '#silence', '#phone-recording']],
  // This computer's manager and the phones' camera app, updated in one place (2026-10-25: "more intuitive").
  ['updates', 'Updates', ['#manager-update', '#release']],
  ['network', 'Network', ['#network']],
  ['logins', 'Logins', ['#access']],
  ['locations', 'Locations & backups', ['#locations', '#transfer']],
  ['pc', 'This computer', ['#support', '#ai-system', '#addons', '#relay-system', '#decoding', '#face-blur-system']],
];
// The tab an older link (/system#release, /locations) means.
const systemTabOf = name => SYSTEM.find(([id, , panels]) => id === name || panels.includes(`#${name}`))?.[0] || 'devices';
// Sound's sections, each a tab like System's: what is said aloud, and what the programme sounds like. Programme sound is
// the administrator's, so anyone else has Voice shot calls alone, and no tabs.
// The mixing desk (deskaudio.py): the audio node's channels, as they arrive here.
const SOUND = [['voice', 'Voice shot calls', '#voice-shots'], ['programme', 'Programme sound', '#programme-sound'], ['desk', 'Mixing desk', '#desk-audio']];
// The tab an older link (/sound#programme-sound) means.
const soundTabOf = name => SOUND.find(([id, , panel]) => id === name || panel === `#${name}`)?.[0] || 'voice';
const ADMIN_ONLY = ['/system', '/colour', '/live-stream', '/brand', '/packs', '/imported-shows'];
let part = '/', role = 'admin', systemTab = 'devices', soundTab = 'voice';
const powerOpen = new Set();             // the Power page's folds opened by hand (a plug's id, 'add', 'login'): kept so across refreshes
let powerDirty = false;                  // something typed or ticked there and not yet saved: the page is not redrawn under it
const powerPanel = document.querySelector('#power');
function show(path) {
  if (path === '/locations') { path = '/system'; systemTab = 'locations'; }
  else if (path === '/system') systemTab = systemTabOf(location.hash.slice(1));
  else if (path === '/sound') soundTab = soundTabOf(location.hash.slice(1));
  part = PARTS[path] ? path : '/';
  // The Recipe page is Cooking's: in another kind of event it is the Show page.
  if (part === '/recipe' && window.concert.mode && window.concert.mode.mode !== 'cooking') { part = '/'; history.replaceState(null, '', window.concert.at('/')); }
  if (ADMIN_ONLY.includes(part) && role !== 'admin') { part = '/'; history.replaceState(null, '', window.concert.at('/')); }
  for (const [name, sections] of Object.entries(PARTS)) for (const id of sections) { const section = document.querySelector(id); if (section) section.hidden = name !== part; }
  if (part === '/system') {
    for (const [id, , panels] of SYSTEM) for (const panel of panels) document.querySelector(panel).hidden = id !== systemTab;
    window.concert.tabs(document.querySelector('#system-tabs'), window.concert.systemTabs.map(([href, name]) => [href.replace('/system', ''), name]), `#${systemTab}`, href => { history.pushState(null, '', `/system${href}`); show('/system'); });
    // Setting a phone up by cable: at this computer, or by an administrator on the network (the server says if it is kept to the PC).
    document.querySelector('#add-phone').hidden = !!window.concert.session?.away && window.concert.session?.role !== 'admin';
    document.querySelector('#add-network-camera').hidden = window.concert.session?.role !== 'admin';
  }
  if (part === '/sound') {
    const tabs = document.querySelector('#sound-tabs'); tabs.hidden = false;
    for (const [id, , panel] of SOUND) document.querySelector(panel).hidden = id !== soundTab;
    window.concert.tabs(tabs, SOUND.map(([id, name]) => [`#${id}`, name]), `#${soundTab}`, href => { history.pushState(null, '', `/sound${href}`); show('/sound'); });
    document.dispatchEvent(new Event('sound-section'));          // voice.js and programmesound.js draw the one that is open
  }
  if (part === '/recordings') window.concert.tabs(document.querySelector('#recordings-tabs'), window.concert.recordingTabs, part);
  if (part === '/shows') document.dispatchEvent(new Event('shows-shown'));
  if (part === '/credits') document.dispatchEvent(new Event('credits-shown'));               // credits.js asks at once, and opens the show named after the #
  if (part === '/brand') document.dispatchEvent(new Event('brand-shown'));                   // brand.js asks at once
  if (part === '/packs') document.dispatchEvent(new Event('packs-shown'));                   // bandpack.js asks at once
  if (part === '/social-cuts') document.dispatchEvent(new Event('social-cuts-shown'));     // socialcut.js asks at once, and opens one named after the #
  const page = part === '/' ? window.concert.views[0] : window.concert.pages.find(p => p[0] === window.concert.pageFor(part));
  const title = part === '/recordings' ? 'PC recordings' : part === '/imported-shows' ? 'Imported shows' : part === '/system' ? SYSTEM.find(([id]) => id === systemTab)[1] : part === '/sound' ? SOUND.find(([id]) => id === soundTab)[1] : part === '/power' ? 'Power · Health' : part === '/brand' ? 'Brand kits · Credits' : part === '/packs' ? 'Marketing packs · Social cuts' : page[1];
  document.title = `${title}${part === '/' ? ' · Live' : ''} · MCVSAID`;
  document.querySelector('header h1').textContent = part === '/recordings' ? 'Recordings' : part === '/' ? 'Live: Pictures' : part === '/power' ? 'Health: Power' : part === '/brand' ? 'Credits: Brand kits' : part === '/packs' ? 'Social cuts: Marketing packs' : page[1];
  // The side bar marks the section that is open, and shows the pages' state.
  window.concert.subCurrent = part === '/system' ? `/system#${systemTab}` : part === '/sound' ? `/sound#${soundTab}` : part === '/recordings' ? part : null;
  window.concert.nav(role, show);
  document.dispatchEvent(new Event('concert-part'));             // a panel that keeps its own showing (sees.js) follows at once
  refresh();
}
let polling = false;
async function enter(session) {
  csrf = session.csrf; role = session.role || 'admin'; window.concert.session = session;
  document.querySelector('#password').value = '';
  document.querySelector('#login').hidden = true; document.querySelector('#dashboard').hidden = false;
  window.concert.nav(role, show);
  show(location.pathname.replace(/\/+$/, '') || '/');
  // Opened at a panel (the Add a phone page links to /system#release): go to it once it has been drawn.
  const wanted = location.hash && document.querySelector(location.hash);
  if (wanted) refresh().then(() => { if (!wanted.hidden) wanted.scrollIntoView({ block: 'start' }); });
  if (!polling) { polling = true; window.concert.every(refresh, 2000); }       // not while the page is hidden
}
window.addEventListener('hashchange', () => { if (csrf && (part === '/system' || part === '/sound')) show(part); });
document.addEventListener('concert-directed', () => { if (csrf) { refresh(); settle(); } });      // something pressed in the control bar (nav.js)
window.addEventListener('popstate', () => { if (csrf) { show(location.pathname.replace(/\/+$/, '') || '/'); window.concert.nav(role, show); } });
document.querySelector('#login').onsubmit = async event => {
  event.preventDefault();
  try { await enter(await api('/api/login', { method: 'POST', body: JSON.stringify({ name: document.querySelector('#username').value, password: document.querySelector('#password').value }) })); }
  catch (error) { concert.fail(error); }
};
// A login made on another page, or before this one was reloaded, is picked up: the password is asked for once.
window.concert.resume().then(session => { if (session) enter(session); });
// A group of a card's settings, folded until opened. It stays open, or shut, through the two-second redraw.
const opened = new Set();
function fold(key, title) {
  const group = document.createElement('details'); group.className = 'fold'; group.open = opened.has(key); group.dataset.fold = key.split(':').pop();
  group.append(node('summary', title));
  group.addEventListener('toggle', () => { if (group.open) opened.add(key); else opened.delete(key); });
  return group;
}
// A fold of a whole page (details.page-fold in index.html): it is never redrawn itself, so it stays open or shut through the
// redraws of what is in it. Its heading says how what is in it stands, so that it need not be opened to know.
function foldSaid(id, text, warn = false) {
  const said = document.querySelector(`${id} > summary .fold-said`); if (!said) return;
  if (said.textContent !== text) said.textContent = text;
  said.classList.toggle('warn', warn);
}
// The Show page's All cameras: open by itself while no camera streams (what is in it is what is needed then), shut again once
// the show goes out. Opened or shut by a person, or by something gone to in it, it stays as they left it.
const allCameras = { fold: document.querySelector('#all-cameras'), set: false, byHand: false };
allCameras.fold.addEventListener('toggle', () => { if (allCameras.fold.open !== allCameras.set) { allCameras.byHand = true; allCameras.set = allCameras.fold.open; } });
function openAllCameras(streaming, goingOut) {
  if (allCameras.byHand || (streaming && !goingOut)) return;
  const open = !streaming; if (allCameras.fold.open !== open) { allCameras.set = open; allCameras.fold.open = open; }
}
const targetEditing = new Map();                    // camera id -> the saved gimbal target being renamed on its card
// The OBS and NDI add-ons (addons.py; concert.obsOn): what names OBS or NDI, and what stands in its place with it switched off.
const withObs = (on, off = '') => concert.obsOn() ? on : off, withNdi = (on, off = '') => concert.ndiOn() ? on : off;
function node(tag, text) { const element = document.createElement(tag); element.textContent = text; return element; }
// Aiming a camera's gimbal: a move every 300 ms for as long as an arrow is held (each lasts half a second on the phone,
// so a closed page stops it by itself), and a stop on letting go, wherever that happens: the card is redrawn every two
// seconds beneath the pointer. A stop waits for a move on its way, so that it is the last word.
let aiming = null;
const aimSpeeds = new Map();
async function aimSend(cameraId, command, parameters) {
  try {
    const outcome = await api(`/api/cameras/${encodeURIComponent(cameraId)}/commands`, { method: 'POST', body: JSON.stringify({ request_id: crypto.randomUUID(), command, parameters, timeout_seconds: 3 }) });
    if (outcome.state !== 'SUCCEEDED') result.textContent = `Gimbal: ${outcome.result?.error || outcome.state}`;
  } catch (error) { if (!/rate limit/i.test(error.message)) concert.fail(error, `Gimbal: `); }
}
function aimStart(camera, pan, tilt) {
  aimStop();
  const held = aiming = { id: camera.id };
  const step = () => {
    if (aiming !== held) return;
    const began = Date.now();
    held.flight = aimSend(held.id, 'gimbal.move', { pan, tilt }).then(() => { if (aiming === held) held.timer = setTimeout(step, Math.max(0, 300 - (Date.now() - began))); });
  };
  step();
}
function aimStop() {
  if (!aiming) return;
  const held = aiming; aiming = null; clearTimeout(held.timer);
  Promise.resolve(held.flight).finally(() => aimSend(held.id, 'gimbal.stop', {}));
}
for (const event of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(event, aimStop);
document.addEventListener('visibilitychange', () => { if (document.hidden) aimStop(); });
/** A button that turns the gimbal while held, by mouse, touch or keyboard. */
function aimButton(camera, label, title, pan, tilt, off) {
  const button = node('button', label); button.title = title; button.setAttribute('aria-label', title); button.disabled = off;
  const speed = () => aimSpeeds.get(camera.id) || 50;
  button.onpointerdown = event => { event.preventDefault(); aimStart(camera, pan * speed(), tilt * speed()); };
  button.onkeydown = event => { if ((event.key === 'Enter' || event.key === ' ') && !event.repeat) { event.preventDefault(); aimStart(camera, pan * speed(), tilt * speed()); } };
  button.onkeyup = event => { if (event.key === 'Enter' || event.key === ' ') aimStop(); };
  button.oncontextmenu = event => event.preventDefault();
  return button;
}
async function send(camera, command, parameters = {}, label = command) {
  if (busy.has(camera.id)) return;
  const warnings = {
    'camera.disarm': 'Disarm stops the capture service. Remote Arm only works on a phone set up as device owner; otherwise someone must tap Arm on the phone. Stop stream / Stop recording leave the camera armed and idle.',
    'system.reboot': 'Reboot the phone? It reconnects by itself after starting. Recording stays unavailable until the screen lock has been entered once.',
    'stream.stop': 'This can interrupt capture.', 'stream.restart': 'This can interrupt capture.', 'recording.stop': 'This can interrupt capture.' };
  if (warnings[command] && !await concert.sure(`${label} on ${camera.name}?\n${warnings[command]}`, { ok: label, danger: true })) return;
  busy.add(camera.id);
  activity.set(camera.id, { label, started: Date.now(), state: 'RUNNING' });
  result.textContent = `${camera.name}: waiting for final acknowledgement…`;
  refresh();
  try {
    const outcome = await api(`/api/cameras/${encodeURIComponent(camera.id)}/commands`, { method: 'POST', body: JSON.stringify({ request_id: crypto.randomUUID(), command, parameters }) });
    result.textContent = JSON.stringify(outcome, null, 2);
    activity.set(camera.id, { label, state: outcome.state, error: outcome.result?.error, finished: Date.now() });
  } catch (error) {
    concert.fail(error, `${camera.name}: `);
    activity.set(camera.id, { label, state: 'FAILED', error: error.message, finished: Date.now() });
  }
  finally { busy.delete(camera.id); refresh(); settle(); }
}
// Runs several commands in order on one camera, stopping at the first that does not succeed.
// An X3's roll (gimbal.orient), its recentre, work mode and battery, on the camera's card. The phone turns its picture to
// match as its camera starts, so a roll that turns the picture stops a running camera first and starts it again after.
const ORIENTS = [['portrait', 'Portrait', 'Roll the phone upright'], ['landscape_left', '⟲ Landscape', 'Roll the phone to landscape, its top to the left (seen from behind it)'],
  ['landscape_right', 'Landscape ⟳', 'Roll the phone to landscape, its top to the right (seen from behind it)']];
const ORIENT_ROTATION = { portrait: 90, landscape_left: 0, landscape_right: 180, upside_down: 270 };
const HANGS = { portrait: 'portrait', landscape_left: 'landscape, top to the left', landscape_right: 'landscape, top to the right', upside_down: 'upside down', between: 'between portrait and landscape' };
const ROLL_SAID = { turning: 'rolling', arrived: 'there', stuck: 'stopped short (an end stop, or held?)', timed_out: 'took too long; stopped', no_attitude: 'lost how the phone hangs; stopped',
  hands_on: 'taken over by the arrows', stopped: 'stopped', replaced: 'replaced', not_connected: 'the gimbal disconnected', failed: 'failed' };
const RECENTRE_SAID = { recentring: 'recentring', restoring: 'recentred; rolling the phone back', done: 'recentred', rolled_back: 'recentred, and the phone rolled back', not_restored: 'recentred, but the phone did not roll back' };
// Until the phone says the roll is over (and, once there, that its picture's rotation matches), for a stop-roll-start.
async function rolled(camera, to) {
  await new Promise(resolve => setTimeout(resolve, 2500));
  for (const end = Date.now() + 45000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 1000))) {
    let cameras = []; try { cameras = (await api('/api/cameras')).cameras || []; } catch (error) { continue; }
    const o = cameras.find(c => c.id === camera.id)?.gimbal?.orientation, roll = o?.roll;
    if (!roll || roll.to !== to || roll.state === 'turning') continue;
    if (roll.state !== 'arrived') throw new Error(ROLL_SAID[roll.state] || roll.state);
    if (o.rotation === ORIENT_ROTATION[o.now || to]) return;
  }
  throw new Error('the phone did not say it was there');
}
function x3Block(camera, gimbal, off) {
  const box = node('div', ''), o = gimbal.orientation || {}, t = camera.telemetry || {};
  const capturing = t.recording || t.streaming || t.capture?.streamRequested, streaming = t.streaming || t.capture?.streamRequested, recording = t.recording;
  const rolling = o.roll?.state === 'turning' || ['recentring', 'restoring'].includes(o.recentre);
  const line = node('p', 'Phone: ');
  for (const [to, text, title] of ORIENTS) {
    const reachable = !o.reachable || o.reachable.includes(to);
    const b = node('button', text); b.title = reachable ? title : 'Past the gimbal’s end stops with the phone top down in its clamp: turn the phone over, then Recentre';
    b.disabled = off || rolling || o.now === to || !reachable;
    if (o.now === to) b.setAttribute('aria-pressed', 'true');
    b.onclick = async () => {
      const label = `Roll to ${HANGS[to]}`;
      // The same picture rotation (or a camera that is not running): rolled as it is. Otherwise stopped, rolled, started.
      if (!capturing || o.rotation === ORIENT_ROTATION[to]) { send(camera, 'gimbal.orient', { to }, label); return; }
      if (!await concert.sure(`${camera.name}: this stops its ${[streaming && 'stream', recording && 'recording'].filter(Boolean).join(' and ')}, rolls the phone to ${HANGS[to]} (a few seconds), turns its picture to match, then starts ${recording && streaming ? 'them' : 'it'} again.${recording ? ' The current recording file is closed and a new one begins.' : ''}${to === 'portrait' || o.now === 'portrait' ? ' Its picture changes shape, so check its scene in OBS.' : ''}`, { ok: label })) return;
      sequence(camera, [streaming && ['Stop stream', 'stream.stop'], recording && ['Stop recording', 'recording.stop'], ['Roll', 'gimbal.orient', { to }], ['Wait until it is there', () => rolled(camera, to)],
        recording && ['Start recording', 'recording.start'], streaming && ['Start stream', 'stream.start']].filter(Boolean), label);
    };
    line.append(b, ' ');
  }
  const centre = node('button', 'Recentre'); centre.disabled = off || rolling; centre.title = 'Back to the centre (as the gimbal’s trigger does); if that rolls the phone too, it is rolled back';
  centre.onclick = () => send(camera, 'gimbal.recentre', {}, 'Recentre the gimbal');
  line.append(centre);
  box.append(line);
  const said = [o.now ? `It hangs ${HANGS[o.now]}${o.source === 'assumed' ? ' (as last left: the phone’s rotation sensor is not reporting)' : ''}` : 'How it hangs is not known yet'];
  if (o.roll) said.push(`last roll: ${ROLL_SAID[o.roll.state] || o.roll.state}${o.roll.state === 'turning' && o.roll.left != null ? `, ${Math.round(o.roll.left)}° to go` : ''}`);
  if (o.recentre) said.push(RECENTRE_SAID[o.recentre]);
  box.append(node('small', `${said.join('; ')}.`));
  if (o.picture_right === false) {
    const warn = node('p', capturing ? 'Its picture is turned for another way up: it comes out sideways until the camera is started again (stop it, then start it).' : 'Its picture will be turned to match when the camera next starts.');
    if (capturing) warn.className = 'recording-warning';
    box.append(warn);
  }
  const modeRow = node('label', 'Mode ');
  const mode = document.createElement('select'); mode.setAttribute('aria-label', 'Gimbal work mode'); mode.disabled = off || !gimbal.work_mode;
  for (const [value, text] of [['ptf', 'Pan & tilt follow'], ['pf', 'Pan follow'], ['lock', 'All locked'], ['pov', 'POV']]) { const option = node('option', text); option.value = value; option.selected = gimbal.work_mode === value; mode.append(option); }
  if (!gimbal.work_mode) { const option = node('option', 'not read yet'); option.selected = true; option.value = ''; mode.prepend(option); }
  mode.onchange = () => { if (mode.value) send(camera, 'gimbal.mode', { mode: mode.value }, `Gimbal mode: ${mode.selectedOptions[0].textContent}`); };
  modeRow.append(mode);
  const b = gimbal.battery;
  box.append(modeRow, node('span', b ? ` · Battery ${b.volts.toFixed(2)} V${b.percent != null ? `, about ${b.percent}%` : ''}${b.charging ? ', charging' : ''}` : ' · Battery not read yet'));
  return box;
}
async function sequence(camera, steps, label) {
  if (busy.has(camera.id)) return;
  busy.add(camera.id); refresh();
  let done = 0;
  try {
    for (const [name, command, parameters] of steps) {
      activity.set(camera.id, { label: `${label} — step ${done + 1} of ${steps.length}: ${name}`, started: Date.now(), state: 'RUNNING' });
      paintActivity();
      // A step may be a wait of its own (an X3's roll, until the phone says it is there) rather than a command.
      if (typeof command === 'function') { await command(); done++; continue; }
      const outcome = await api(`/api/cameras/${encodeURIComponent(camera.id)}/commands`, { method: 'POST', body: JSON.stringify({ request_id: crypto.randomUUID(), command, parameters: parameters || {} }) });
      result.textContent = JSON.stringify(outcome, null, 2);
      if (outcome.state !== 'SUCCEEDED') throw new Error(`${name}: ${outcome.state}${outcome.result?.error ? ` — ${outcome.result.error}` : ''}`);
      done++;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    activity.set(camera.id, { label, state: 'SUCCEEDED', finished: Date.now() });
  } catch (error) {
    activity.set(camera.id, { label, state: 'FAILED', error: `stopped at step ${done + 1} of ${steps.length} (${error.message})`, finished: Date.now() });
  } finally { busy.delete(camera.id); refresh(); }
}
// What a camera's temperature means right now, in one sentence; null when there is nothing to say.
// Until the manager has been restarted with temperature tracking, work from the phone's reading alone.
function heatOf(camera) {
  if (camera.thermal) return camera.thermal;
  const value = camera.telemetry?.temperature_c;
  if (typeof value !== 'number') return null;
  return { temperature_c: value, warn_c: 45, stop_c: 47, danger_c: 50, level: value >= 50 ? 'critical' : value >= 47 ? 'hot' : value >= 45 ? 'warm' : 'ok', phone_safeguard: !!camera.telemetry?.capabilities?.thermal_safeguard };
}
function heatMessage(camera) {
  const h = heatOf(camera);
  if (!h || h.temperature_c == null || h.level === 'ok' || h.level === 'unknown') return null;
  const at = `${h.temperature_c.toFixed(1)} °C`;
  if (!camera.online) return `went offline while hot (${at}). It has probably shut itself down; let it cool before switching it on.`;
  if (h.level === 'critical') return `very hot at ${at}. Phones shut themselves down around ${h.danger_c} °C and above. Cool it now: airflow, shade, or stop its stream.`;
  if (h.level === 'hot') return h.phone_safeguard ? `at its heat limit (${at}). The phone stops its local recording to cool down; the stream continues.`
    : `hot at ${at}. Stop its local recording to reduce heat; this phone's app has no automatic safeguard yet.`;
  return `getting warm at ${at}${h.minutes_to_stop != null ? `, about ${Math.max(1, Math.round(h.minutes_to_stop))} min from its ${h.stop_c} °C limit` : ''}. Improve airflow or keep it out of the sun.`;
}
// Where a camera's temperature is heading under what it is doing now, in a sentence or two.
const about = minutes => minutes >= 90 ? `about ${(minutes / 60).toFixed(1)} hours` : `about ${Math.max(1, Math.round(minutes))} min`;
function heatOutlook(camera) {
  const h = camera.thermal, p = h?.projection;
  if (!p || !camera.online || h.temperature_c == null) return null;
  const doing = { idle: 'idle', stream: 'streaming', record: 'recording', both: 'streaming and recording' }[p.load] || p.load;
  let text, concern = false;
  if (p.method === 'learned') {
    if (p.minutes_to_stop == null) text = `While ${doing} it should level off near ${p.levels_off_c} °C, below its ${h.stop_c} °C limit: fine for a ${p.show_minutes}-minute show.`;
    else if (p.minutes_to_stop > 0) {
      concern = !p.lasts_show;
      text = `While ${doing} it is heading for ${p.levels_off_c} °C: ${about(p.minutes_to_stop)} until its ${h.stop_c} °C limit${p.minutes_to_danger ? `, ${about(p.minutes_to_danger)} until ${h.danger_c} °C` : ''}. ${p.lasts_show ? `That is longer than a ${p.show_minutes}-minute show.` : `It will not last a ${p.show_minutes}-minute show at this load.`}`;
    }
  } else if (p.method === 'trend' && p.minutes_to_stop > 0) {
    concern = !p.lasts_show;
    text = `Rising: at this pace ${about(p.minutes_to_stop)} until its ${h.stop_c} °C limit. This is a rough estimate from the last few minutes; phones usually slow down as they warm.`;
  } else if (p.method === 'steady') text = `Holding steady while ${doing}.`;
  else if (!p.method) text = 'Heat projection needs a few more minutes of readings.';
  // Worth saying only when a rest is likely to be needed: it is heading for its limit, or already warm.
  if (p.rest_minutes && (p.lasts_show === false || h.level !== 'ok')) text = `${text ? text + ' ' : ''}${p.rest_from_c > h.temperature_c ? 'Once at its limit, a rest of' : 'A rest of'} ${about(p.rest_minutes)} idle would bring it back to ${p.rest_to_c} °C.`;
  return text ? { text, concern } : null;
}
function heatPanel(camera) {
  const h = heatOf(camera);
  if (!h || h.temperature_c == null) return null;
  const box = node('div', ''); box.className = `heat ${h.level}`;
  // Green below the warning temperature, amber up to the recording limit, red beyond.
  const meter = document.createElement('meter'); meter.min = 20; meter.max = 60; meter.low = h.warn_c; meter.high = h.stop_c; meter.optimum = 25;
  meter.value = Math.max(20, Math.min(60, h.temperature_c));
  let reading = `Temperature ${h.temperature_c.toFixed(1)} °C`;
  if (!camera.online) reading += ' when last heard from';
  else if (h.trend_c_per_minute != null) reading += Math.abs(h.trend_c_per_minute) < 0.1 ? ' · steady' : ` · ${h.trend_c_per_minute > 0 ? 'rising' : 'falling'} ${Math.abs(h.trend_c_per_minute).toFixed(1)} °C/min`;
  if (h.peak_c != null && h.peak_c > h.temperature_c + 0.5) reading += ` · peak ${h.peak_c.toFixed(1)} °C`;
  box.append(meter, node('span', reading));
  const message = heatMessage(camera);
  if (message) { const line = node('p', message[0].toUpperCase() + message.slice(1)); line.className = 'recording-warning'; box.append(line); }
  // A battery charged to full adds heat: said beside a heat warning when this phone's charge is not limited.
  if (message && camera.online && h.battery_limited === false && h.battery_note) { const line = node('p', h.battery_note[0].toUpperCase() + h.battery_note.slice(1) + '.'); line.className = 'recording-warning'; box.append(line); }
  const outlook = heatOutlook(camera);
  if (outlook) { const line = node('p', outlook.text); if (outlook.concern) line.className = 'recording-warning outlook'; box.append(line); }
  box.append(node('small', `Warning from ${h.warn_c} °C · recording stops at ${h.stop_c} °C${h.phone_safeguard ? '' : ' once this phone has app 0.7.5'}`));
  return box;
}
// Starts the update on one camera and waits for it to come back on the new version.
// Stops its stream and recording first when asked to. Returns null on success, else why it failed.
async function updateCamera(camera, release, stopCapture) {
  const t = camera.telemetry || {};
  const steps = [];
  if (stopCapture && (t.streaming || t.capture?.streamRequested)) steps.push(['Stop stream', 'stream.stop']);
  if (stopCapture && t.recording) steps.push(['Stop recording', 'recording.stop']);
  steps.push(['Start update', 'app.update']);
  busy.add(camera.id);
  try {
    for (const [name, command] of steps) {
      activity.set(camera.id, { label: `Update to ${release.version_name} — ${name}`, started: Date.now(), state: 'RUNNING' }); paintActivity();
      const outcome = await api(`/api/cameras/${encodeURIComponent(camera.id)}/commands`, { method: 'POST', body: JSON.stringify({ request_id: crypto.randomUUID(), command, parameters: {} }) });
      if (outcome.state !== 'SUCCEEDED') throw new Error(`${name}: ${outcome.state}${outcome.result?.error ? ` — ${outcome.result.error}` : ''}`);
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    activity.set(camera.id, { label: `Update to ${release.version_name} — installing, waiting for the camera to return`, started: Date.now(), state: 'RUNNING' }); paintActivity();
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 3000));
      const now = (await api('/api/cameras')).cameras.find(c => c.id === camera.id);
      if (now?.online && now.app?.version_code >= release.version_code) { activity.set(camera.id, { label: `Update to ${release.version_name}`, state: 'SUCCEEDED', finished: Date.now() }); return null; }
      if (now?.app?.status?.startsWith('Update failed')) throw new Error(now.app.status);
    }
    throw new Error('the camera did not come back on the new version within five minutes');
  } catch (error) {
    activity.set(camera.id, { label: `Update to ${release.version_name}`, state: 'FAILED', error: error.message, finished: Date.now() });
    return error.message;
  } finally { busy.delete(camera.id); refresh(); }
}
let updatingAll = false;
// Actions that apply to every camera at once. Each lists exactly which cameras it will touch
// and which it will leave alone, and does nothing until the operator accepts.
let fleetBusy = false, fleetNote = '', coolerJob = null;
const { offered, armedNow, streamingNow, recordsWithStream } = window.concertFleet;     // fleet.js, shared with the Operate page
// A phone in its stage beacon mode (stagebeacon.is_beacon): paired like a camera, never a camera of the show.
const isStageBeacon = c => c.kind !== 'network' && !!c.telemetry?.beacon?.on;
// A camera not used at this location is set aside, kept paired; one no longer wanted at all is removed (administrator).
function asideButton(camera) {
  const inUse = camera.in_use !== false;
  const button = node('button', inUse ? 'Set aside' : 'Use here');
  button.title = inUse ? 'Set it aside: it stays paired, but is left out of the shows at this location' : 'Use this camera at this location again';
  button.onclick = async () => {
    if (inUse && !await concert.sure(`Set ${camera.name} aside at this location?\n\nIt stays paired and keeps its settings, but the director never chooses it, “Start All” leaves it out, no OBS scenes are made for it and it is not checked for readiness. If it connects it is shown under “Not in use here”, and nothing more. Each location keeps its own cameras set aside: switching location brings back that location's.`)) return;
    try { await api(`/api/cameras/${encodeURIComponent(camera.id)}/in-use`, { method: 'POST', body: JSON.stringify({ in_use: !inUse }) }); } catch (error) { concert.fail(error); }
    refresh();
  };
  return button;
}
/** Coolers or gimbals other cameras have, each with Move here: that phone lets it go, and this one takes it. */
function moveHere(camera, kind, paired) {
  const word = kind === 'cooler' ? 'cooler' : 'gimbal';
  const others = paired.filter(other => other.id !== camera.id && other[kind]?.address);
  if (!others.length) return null;
  const list = node('ul', '');
  for (const other of others) {
    const item = node('li', `${other[kind].name || word} on ${other.name}${other[kind].connected ? '' : ' (not connected there)'} `);
    const move = node('button', 'Move here'); move.disabled = !camera.online || busy.has(camera.id);
    move.onclick = async () => {
      if (!await concert.sure(`Move the ${word} from ${other.name} to ${camera.name}?\n\n${other.name} lets it go${other.online ? '' : ' when it is next connected'}, and ${camera.name} connects to it. Put it on ${camera.name} first.`, { ok: 'Move here' })) return;
      try { const done = await api(`/api/cameras/${encodeURIComponent(camera.id)}/accessory`, { method: 'POST', body: JSON.stringify({ kind, from: other.id }) }); result.textContent = done.state === 'SUCCEEDED' ? `${camera.name} has the ${word} now.` : JSON.stringify(done, null, 2); }
      catch (error) { concert.fail(error); }
      refresh();
    };
    item.append(move); list.append(item);
  }
  const box = node('div', ''); box.append(node('small', `Or move one here from another camera:`), list);
  return box;
}
function renameButton(camera) {
  const button = node('button', 'Rename…'); button.disabled = busy.has(camera.id);
  button.title = withObs('Change this camera\'s name here and in OBS: its source, its scene and its split screens.', 'Change this camera\'s name here.');
  button.onclick = async () => {
    const got = await concert.ask({ title: `Rename ${camera.name}`, text: withObs('It keeps its slot, its settings and its place in OBS. Its OBS source and scenes take the new name too, and a default shot naming one of them follows; the programme stays on air.', 'It keeps its slot and its settings, and the programme stays on air.') + ' Recordings already on this computer stay in its old folder; new ones go in a folder with the new name.',
      fields: [{ name: 'name', label: 'New name', value: camera.name }], ok: 'Rename' });
    if (!got || got.name.trim() === camera.name) return;
    try { const done = await api(`/api/cameras/${encodeURIComponent(camera.id)}/name`, { method: 'POST', body: JSON.stringify({ name: got.name }) }); result.textContent = `${done.was} is now ${done.name}.` + inObs(done.obs); }
    catch (error) { concert.fail(error); }
    refresh();
  };
  return button;
}
function removeButton(camera) {
  // A network camera cannot be stopped from here and has nothing to lose by going: only being on air holds it (the manager says so).
  const network = camera.kind === 'network';
  const t = camera.telemetry || {}, capturing = !network && camera.online && (t.streaming || t.recording || t.capture?.streamRequested);
  const button = node('button', 'Remove camera…'); button.className = 'danger';
  button.disabled = !!capturing || busy.has(camera.id);
  button.title = capturing ? 'Stop its stream and recording first' : 'Unpair it for good';
  button.onclick = async () => {
    if (!await concert.sure(network ? `Remove ${camera.name} (slot ${camera.slot})?\n\nIt is taken off the manager's list and its slot is free; what is set for it here (what it shows, its delay) goes with it.${withObs(' Its NDI source and scenes in OBS are left as they are: delete them there if they are not wanted.')} It can be added again on the Add a network camera page.`
      : `Remove ${camera.name} (slot ${camera.slot}) for good?\n\nIt is unpaired: its credential stops working, so the phone can no longer connect${camera.online ? ' (it is disconnected now)' : ''}, and its slot is free. What is set for it here is cleared: what it shows, its place on the stage picture, its microphone, telephoto, decoding and colour. Its recordings stay, and a restore point is kept (System › Locations & backups).\n\nTo use the phone again it must be paired again. To keep it for another time, use “Not used here” instead.`)) return;
    try { const done = await api(`/api/cameras/${encodeURIComponent(camera.id)}`, { method: 'DELETE' }); result.textContent = `Removed ${done.removed}: slot ${done.slot} is free.`; } catch (error) { concert.fail(error); }
    refresh();
  };
  return button;
}
async function fleetAction(action, cameras) {
  // Before anything starts: set the clocks, then show each camera's readiness in the prompt.
  if (action.preflight && cameras.some(action.targets)) cameras = await preflight(cameras);
  const targets = cameras.filter(action.targets);
  const left = cameras.filter(c => !action.targets(c)).map(c => [c, action.skipped(c)]).filter(([, why]) => why);
  if (!targets.length) return;
  let question = `${action.lead(targets.length)}\n\n${targets.map(c => `  • ${c.name}${action.detail && action.detail(c) ? ` (${action.detail(c)})` : ''}${action.preflight && c.readiness ? (problems(c) ? `\n      ${c.readiness.overall === 'fail' ? 'NOT READY' : 'check'}: ${problems(c)}` : ' — ready') : ''}`).join('\n')}\n\n${action.tail}`;
  if (left.length) question += `\n\nNOT included:\n${left.map(([c, why]) => `  • ${c.name} (${why})`).join('\n')}`;
  if (!await concert.sure(question, { ok: action.ok(targets.length), danger: !!action.danger })) return;
  fleetBusy = true; fleetNote = ''; refresh();
  const done = [], failed = [];
  // Started a third of a second apart (the manager limits how fast commands arrive), then awaited together.
  await Promise.all(targets.map(async (camera, index) => {
    await new Promise(resolve => setTimeout(resolve, index * 350));
    if (busy.has(camera.id)) { failed.push(`${camera.name}: busy with another command`); return; }
    busy.add(camera.id);
    activity.set(camera.id, { label: `${action.label} — ${action.step}`, started: Date.now(), state: 'RUNNING' }); paintActivity();
    try {
      const outcome = await api(`/api/cameras/${encodeURIComponent(camera.id)}/commands`, { method: 'POST', body: JSON.stringify({ request_id: crypto.randomUUID(), command: action.command, parameters: action.parameters ? action.parameters(camera) : {} }) });
      if (outcome.state !== 'SUCCEEDED') throw new Error(`${outcome.state}${outcome.result?.error ? ` — ${outcome.result.error}` : ''}`);
      activity.set(camera.id, { label: action.label, state: 'SUCCEEDED', finished: Date.now() }); done.push(camera.name);
    } catch (error) {
      activity.set(camera.id, { label: action.label, state: 'FAILED', error: error.message, finished: Date.now() }); failed.push(`${camera.name}: ${error.message}`);
    } finally { busy.delete(camera.id); }
  }));
  fleetBusy = false;
  fleetNote = `${new Date().toLocaleTimeString()} ${action.label}: ${action.did} ${done.length ? done.join(', ') : 'no cameras'}.${failed.length ? ` FAILED: ${failed.join('; ')}.` : ''}${left.length ? ` Not included: ${left.map(([c, why]) => `${c.name} (${why})`).join('; ')}.` : ''}`;
  result.textContent = fleetNote;
  refresh(); settle();
}
// Pre-flight: one line per camera saying whether it is ready, then anything that is not right. A camera with nothing to
// look at says "Ready" and no more: the checks that passed are not listed.
const notRight = camera => (camera.readiness?.checks || []).filter(check => check.status !== 'ok');
const problems = camera => notRight(camera).map(check => `${check.label}: ${check.detail}`).join('; ');
// A network camera's card (netcams.py): a camera that is not a phone, taken into OBS over NDI. Only what applies to
// it: whether OBS has and shows it, the NDI source it is taken from, and the delay it is held by: timed by its picture against the phones', and moved as their delay is. Nothing
// of a phone's (arming, streaming and recording buttons, battery, temperature, storage, lens, gimbal, cooler, app).
function networkCard(camera, { card, head, chip, facts, alerts, actions, more, picture, upkeep, role, director, sync }) {
  const t = camera.telemetry || {}, off = busy.has(camera.id);
  head.prepend(cardShot(camera, !!director?.usable?.includes(camera.id), director?.kept_out?.[camera.id]));
  const viaRelay = camera.route === 'srt';
  chip('Network camera', 'quiet').title = viaRelay ? `Not a phone: it calls the camera relay over SRT, as a phone does${withObs(', and OBS shows it from there')}` : 'Not a phone: OBS takes its picture over NDI';
  if (!camera.online) chip(withObs('No OBS source', 'Not coming in'), 'bad').title = !concert.obsOn() ? 'No picture of it reaches this computer' : viaRelay ? 'OBS has no media source for it yet: Refresh OBS scenes makes one' : 'OBS has no NDI source for it yet, or cannot take NDI: see below';
  else if (t.stream_stopped) chip('Stream stopped', 'quiet').title = 'Stopped with Stop stream: nothing of it reaches this computer, and the director does not choose it';
  else if (t.streaming) chip('Sending a picture', 'on');
  else chip('No picture', 'bad');
  const fact = text => { const made = node('span', text); made.className = 'fact'; facts.append(made); return made; };
  if (viaRelay) fact(`SRT to the relay, port ${camera.srt_port}`).title = `The camera calls the camera relay on this port; the relay passes its stream to ${withObs('OBS, holds it', 'the programme engine')} and keeps it`;
  else fact(`NDI: ${camera.ndi_name}`).title = 'The NDI source OBS takes its picture from';
  if (concert.obsOn()) fact(camera.delay_ms || camera.delay_follows ? `Held by ${camera.delay_ms} ms${camera.delay_follows ? ', following the phones' : ''}` : 'Not held back').title = camera.delay_follows ? 'Its delay in OBS: set by hand under Maintenance, and moved since as the phones’ delay moved' : 'Its delay in OBS, set by hand under Maintenance';
  card.append(facts);
  const ready = readinessPanel(camera);
  if (ready && camera.readiness.overall === 'ok' && ready.childElementCount === 1) chip('Ready', 'ok'); else if (ready) card.append(ready);
  card.append(alerts, actions);
  // Start stream and Stop stream, as a phone's: the manager does them for it (Manager.network_stream), since it takes
  // no command. Stopped, nothing of it reaches this computer. It is not armed, so there is no Arm before it.
  if (camera.online && camera.in_use) {
    const stopped = !!t.stream_stopped;
    const toggle = node('button', stopped ? 'Start stream' : 'Stop stream'); toggle.disabled = off; toggle.className = stopped ? 'primary' : 'danger';
    toggle.title = stopped ? 'Its picture comes to this computer again; its timing is then measured again' : `Nothing of it reaches this computer until Start stream: ${withObs('OBS stops receiving it, ')}the relay stops taking it, and the director does not choose it`;
    toggle.onclick = () => send(camera, stopped ? 'stream.start' : 'stream.stop', {}, stopped ? 'Start stream' : 'Stop stream');
    actions.append(toggle);
  }
  const change = async (body, said, more) => {
    busy.add(camera.id);
    try {
      const done = await api(`/api/cameras/${encodeURIComponent(camera.id)}/network`, { method: 'POST', body: JSON.stringify(body) });
      result.textContent = said + (more ? more(done) : '') + (!concert.obsOn() ? '' : done.obs_problem ? ` OBS was not changed (${done.obs_problem}): save it again when OBS is running.` : done.obs_source ? ` Its OBS source “${done.obs_source}” takes it too.` : '');
    } catch (error) { concert.fail(error); }
    busy.delete(camera.id); refresh();
  };
  // Its own stream, kept by the camera relay for its camera file (relay.Pulled): stopped and started here, as Stop stream
  // is for a phone, so that nothing of it is written to disk. Its address stays; OBS has its picture over NDI either way.
  if (camera.has_stream && camera.camera_files && camera.in_use) {
    const keeps = camera.keeps_stream !== false;
    if (!keeps) chip('Stream not kept', 'quiet').title = 'The camera relay is not keeping its own stream, so nothing of it is written to this computer and a recording has no file of its own from it';
    const keep = node('button', keeps ? 'Stop keeping its stream' : 'Keep its stream'); keep.disabled = off; if (keeps) keep.className = 'danger';
    keep.title = keeps ? 'The camera relay stops fetching its own stream, so nothing of it is written to this computer.' + withObs(' OBS goes on showing it.') : 'The camera relay fetches its own stream again and keeps it, for its file of each programme recording.';
    keep.onclick = async () => {
      if (keeps && director?.recording && !(await concert.sure(`The programme is being recorded. Stop keeping ${camera.name}’s stream? Its own file of this recording ends here.`, { ok: 'Stop keeping it', danger: true }))) return;
      change({ keep_stream: !keeps }, keeps ? `${camera.name}’s own stream is no longer written to this computer.${withObs(' OBS still has its picture.')}` : `${camera.name}’s own stream is kept again.`,
        done => keeps ? (done.recording ? ' Its file of this recording ends here.' : ' What was already kept is cleared in about ten minutes.') : (done.recording ? ' Its file of this recording comes in parts.' : ''));
    };
    actions.append(keep);
  }
  // Picture & stream: how its picture reaches OBS (netcams.py): over NDI, or over SRT through the camera relay as a phone's.
  if (role === 'admin') {
    const way = document.createElement('select'); way.setAttribute('aria-label', 'How its picture reaches OBS'); way.disabled = off;
    for (const [value, label] of [['ndi', 'NDI, taken by OBS itself'], ['srt', 'SRT, through the camera relay']]) { const option = node('option', label); option.value = value; option.selected = (camera.route || 'ndi') === value; way.append(option); }
    way.onchange = async () => {
      const to = way.value;
      if (to === (camera.route || 'ndi')) return;
      const ask = to === 'srt' ? `Take ${camera.name} over SRT through the camera relay? In OBS a media source takes its NDI source’s place in its scenes (the NDI source is kept, switched off). Then send the camera to the relay, below.`
        : `Take ${camera.name} over NDI again? In OBS its NDI source takes its media source’s place in its scenes. Its SRT can then be stopped, below.`;
      if (!(await concert.sure(ask))) { way.value = camera.route || 'ndi'; return; }
      change({ route: to }, `${camera.name} now comes ${to === 'srt' ? 'over SRT through the camera relay' : 'over NDI'}.`,
        done => (done.obs?.swapped || []).length ? ` In OBS “${done.obs.swapped[0].to}” took the place of “${done.obs.swapped[0].from}” in ${done.obs.swapped[0].scenes} scene${done.obs.swapped[0].scenes === 1 ? '' : 's'}.`
          : (done.obs?.left_out || []).length ? ` OBS was not changed: ${done.obs.left_out[0].why}.` : done.obs_problem ? '' : ' Press Refresh OBS scenes to make its source.');
    };
    const wayRow = node('label', 'Its picture reaches OBS by '); wayRow.append(way);
    if (concert.ndiOn() || !viaRelay) picture.append(wayRow);
    picture.append(node('small', viaRelay
      ? `The camera calls this computer over SRT on port ${camera.srt_port}, as a phone does: the camera relay passes its stream to ${withObs('OBS, holds its delay as compressed video,', 'the programme engine')} and keeps it for its camera file.${withNdi(' It keeps steady time where NDI over Wi-Fi may not.')}${camera.relay ? '' : ' The camera relay is off (System › This computer), so OBS listens for it itself, unencrypted.'}`
      : 'NDI is taken by OBS’s NDI plugin directly. Over Wi-Fi an NDI picture can arrive unevenly and slide in time; a camera that can send SRT (its Network page has SRT settings) can call the camera relay instead, as the phones do.'));
    if (viaRelay) {
      const encrypt = document.createElement('input'); encrypt.type = 'checkbox'; encrypt.checked = true; encrypt.disabled = off || !camera.relay || !camera.has_control;
      const send = node('button', 'Send it to the relay'); send.dataset.fix = 'send-srt'; send.disabled = off || !camera.has_control;
      send.title = camera.has_control ? 'Sets the camera’s own SRT, over its control address: caller, this computer’s address and its port here' : 'Needs its control address (Following, below)';
      send.onclick = () => change({ srt: 'send', encrypt: encrypt.checked }, '', done => done.srt === 'sent' ? `${camera.name} is set to call the relay on port ${done.srt_port}${done.encrypted ? ', encrypted' : ', not encrypted'}.` : `${camera.name} did not keep the SRT settings it was sent: check its Network page.`);
      const stop = node('button', 'Stop its SRT'); stop.disabled = off || !camera.has_control;
      stop.onclick = () => change({ srt: 'stop' }, `${camera.name} was told to stop sending over SRT.`);
      const encryptRow = node('label', ''); encryptRow.append(encrypt, node('span', ' Encrypt its stream (AES-128)'));
      const sendRow = document.createElement('div'); sendRow.className = 'actions'; sendRow.append(send, stop);
      picture.append(sendRow, encryptRow, node('small', (camera.srt_keyed ? 'The camera has been given its stream passphrase, and the relay lets in only a caller that has it. ' : '')
        + `Or set it on the camera’s own page: SRT on, mode caller, this computer’s address, port ${camera.srt_port}, latency 80 ms. Set there, the relay asks for no passphrase.`));
    }
  } else if (viaRelay) picture.append(node('small', `It calls the camera relay over SRT on port ${camera.srt_port}, as a phone does.`));
  // Its clock: kept from this computer's time server (timeserver.py), so the times it writes into its frames can be set
  // beside the phones'. Said for everyone; set by an administrator, over its control address.
  if (camera.clock?.on) {
    const c = camera.clock;
    const said = !c.serving ? `This computer’s time server is not answering${c.problem ? `: ${c.problem}` : ''}.`
      : c.kept ? `Its clock is kept by this computer’s: it last asked ${c.asked_ago_s} s ago.`
      : `Its clock is not kept by this computer’s${c.asked_ago_s != null ? ` (it last asked ${Math.floor(c.asked_ago_s / 60)} minutes ago)` : ''}, so the times in its frames cannot be set beside the phones’.`;
    picture.append(node('small', said));
    if (role === 'admin') {
      const keepClock = node('button', 'Keep its clock here'); keepClock.dataset.fix = 'keep-clock'; keepClock.disabled = off || !camera.has_control || !c.serving;
      keepClock.title = camera.has_control ? 'Sets the camera’s own NTP, over its control address: this computer’s address, asked every minute' : 'Needs its control address (Following, below)';
      keepClock.onclick = () => change({ clock: 'keep' }, '', done => done.clock === 'kept' ? `${camera.name} now keeps its clock from this computer, asking every minute. Its card says so once it has asked.` : `${camera.name} did not keep the NTP settings it was sent: check its Network page.`);
      const ownClock = node('button', 'Let it keep its own'); ownClock.disabled = off || !camera.has_control;
      ownClock.onclick = () => change({ clock: 'own' }, `${camera.name} no longer asks this computer the time.`);
      const clockRow = document.createElement('div'); clockRow.className = 'actions'; clockRow.append(keepClock, ownClock);
      picture.append(clockRow, node('small', 'Best set before the show: what the camera does to its picture times when its clock is put right mid-stream is not known yet. Or on the camera’s own page: Network › NTP Settings, on, this computer’s address, every 1 minute.'));
    }
  }
  // Where OBS takes it from over NDI.
  const source = document.createElement('input'); source.type = 'text'; source.maxLength = 255; source.value = camera.ndi_name; source.size = 28; source.setAttribute('aria-label', 'NDI source name');
  source.disabled = role !== 'admin' || off;
  const save = node('button', 'Save'); save.disabled = role !== 'admin' || off;
  save.onclick = () => { const name = source.value.trim(); if (name && name !== camera.ndi_name) change({ ndi_name: name }, `${camera.name} is now taken from “${name}”.`); };
  const sourceRow = node('label', 'NDI source name '); sourceRow.append(source, node('span', ' '), save);
  if (concert.ndiOn() || !viaRelay) picture.append(sourceRow);
  picture.append(node('small', (concert.ndiOn() || !viaRelay ? 'As OBS lists it, for example STAGE-PTZ (Camera 1). ' : '') + 'Its size, frame rate and exposure are set on the camera itself; it is aimed and zoomed in Live › Steer, once it has its control address (Following, below).'));
  // Its own stream, for its camera file (relay.Pulled): the relay fetches it from the camera and keeps it, as it keeps a phone's. Kept, never shown again.
  if (role === 'admin') {
    const stream = document.createElement('input'); stream.type = 'text'; stream.maxLength = 500; stream.size = 28; stream.placeholder = 'rtsp://192.0.2.10:554/live/av0'; stream.disabled = off; stream.setAttribute('aria-label', 'Address of the camera’s own stream');
    stream.autocomplete = 'off'; stream.spellcheck = false;
    const kept = done => done.camera_files ? ' The camera relay keeps it from now on.' : ' Nothing is kept until camera files are switched on (Recordings › PC recordings).';
    const set = node('button', camera.has_stream ? 'Change' : 'Set'); set.disabled = off;
    set.onclick = () => { const a = stream.value.trim(); if (a) change({ stream_address: a }, `${camera.name} has its own file of each programme recording.`, kept); };
    const row = node('label', 'Its own stream, for its camera file '); row.append(stream, node('span', ' '), set);
    if (camera.has_stream) { const clear = node('button', 'Forget'); clear.disabled = off; clear.onclick = () => change({ stream_address: '' }, `${camera.name}’s own stream is no longer kept.`); row.append(node('span', ' '), clear); }
    picture.append(row, node('small', (camera.has_stream ? 'Kept on the record and never shown again. ' : '') + withNdi('NDI itself cannot be kept as it arrives, but the', 'The') + ' camera serves the same video over RTSP: its settings page gives the address. With it, and camera files on, the camera relay keeps that stream and every programme recording comes with this camera’s own file, as with the phones’.' + withNdi(' OBS goes on taking its picture over NDI.')
      + (camera.camera_files ? (camera.has_stream && camera.keeps_stream === false ? ' Keeping it is stopped just now (Keep its stream, above), so nothing of it is written.' : '') : ' Camera files are off (Recordings › PC recordings), so nothing is kept now.')));
  } else if (camera.has_stream) picture.append(node('small', camera.keeps_stream === false ? 'Keeping its own stream is stopped just now (Keep its stream, above): nothing of it is written, and a recording has no file of its own from it.' : 'Its own stream is kept by the camera relay for its file of each programme recording, with camera files on.'));
  // Maintenance: its delay. The manager times it against the phones by what the pictures show and sets it; it can be set by hand too.
  const delay = document.createElement('input'); delay.type = 'number'; delay.min = 0; delay.max = sync?.most_hold_ms || 6000; delay.step = 10; delay.value = camera.delay_ms; delay.setAttribute('aria-label', 'Delay in milliseconds');
  delay.disabled = off;
  const set = node('button', 'Set delay'); set.disabled = off;
  set.onclick = () => { const ms = Number(delay.value); if (!(ms >= 0 && ms <= Number(delay.max))) { result.textContent = `A delay is from 0 to ${delay.max} ms.`; return; } if (ms !== camera.delay_ms || !camera.delay_follows) change({ delay_ms: ms }, `${camera.name} is held by ${ms} ms from the next sync round`, done => done.follows ? ', and follows the phones from there.' : '. The phones are not being lined up just now, so it stays at that: set it again once they are and it follows them.'); };
  const delayRow = node('label', 'Delay '); delayRow.append(delay, node('span', ' ms '), set);
  const target = sync?.target_ms;
  // Its delay is OBS's: the programme engine places its pictures by when they come.
  if (concert.obsOn()) upkeep.append(delayRow, node('small', `Holds its picture, and its sound with it, in OBS. It has no timing strip, so nothing measures it: the manager watches its picture beside the phones’ and, when the same things are seen to happen in both, sets this by itself and keeps it right through the show. Its sound is a second check, and stands in when the pictures are still. It moves with the phones’ own delay in between. Set by hand, it is a starting point until it has been timed. To time it at once, hold the calibrate page up where it and a phone camera both see it (Set up › Calibrate, Time the network cameras).${target ? ` The phones are lined up ${Math.round(target)} ms behind real life just now.` : ''}`));
  const aligned = sync?.cameras?.[camera.id];
  if (aligned?.status && concert.obsOn()) { const tag = node('p', `OBS sync: ${aligned.status}`); tag.className = 'app-version'; upkeep.append(tag); }
  if (concert.obsOn() && (aligned?.timed || aligned?.untimed)) {
    const timed = aligned.timed, ago = timed ? Math.max(0, Math.round(Date.now() / 1000 - timed.at)) : 0;
    const said = [timed ? `Last timed ${ago < 90 ? `${ago} s` : `${Math.round(ago / 60)} min`} ago ${timed.by === 'sound' ? 'by its sound ' : timed.by === 'flash' ? 'by the calibrate page’s flashes ' : 'by its picture '}against ${timed.against}: ${Math.abs(timed.error_ms) <= 25 ? 'with the phones' : `${Math.abs(timed.error_ms)} ms ${timed.error_ms < 0 ? 'early' : 'late'}`}, ${timed.natural_ms} ms late by itself.${timed.by !== 'sound' && timed.sound_agrees != null ? ` Its sound agrees (within ${Math.abs(timed.sound_agrees)} ms).` : ''}` : 'Not timed against the phones yet.',
      aligned.untimed ? `Last look: ${aligned.untimed}.` : ''].filter(Boolean).join(' ');
    const tag = node('p', said); tag.className = 'app-version'; upkeep.append(tag);
  }
  upkeep.append(node('p', `Slot ${camera.slot}${withObs(` · OBS source ${t.obs_source ? `“${t.obs_source}”` : 'not made yet'}`)} · last seen${withObs(' in OBS')} ${camera.last_contact ? new Date(camera.last_contact * 1000).toLocaleTimeString() : 'never'}`));
  networkFollow(camera, { more, change, role, off, fact });
  if (role === 'admin') { const manage = node('div', ''); manage.className = 'camera-controls'; manage.append(renameButton(camera), asideButton(camera), removeButton(camera)); upkeep.append(manage); }
}

// The following controls on a network PTZ camera's card (netcontrol.py / tenveo.py): the manager turns and tracks it
// like a following gimbal. It chooses its own subject within the area it is aimed at and cannot be given a named
// performer, so there is no performer picker — only the follow plan's parts, the tracker's mode and framing, its
// on/off, and named shots that recall the camera's own presets.
function networkFollow(camera, { more, change, role, off, fact }) {
  const nf = camera.netfollow || {};
  const box = fold(`${camera.id}:follow`, 'Following'); box.classList.add('network-follow');
  // In view on the card: whether it is turned from here, and what it is doing.
  const doing = !nf.controllable ? 'not turned from here' : nf.state === 'following' ? 'following' : nf.armed ? 'ready to follow' : 'following off';
  fact(capital(doing)).title = nf.controllable ? nf.why || 'Under Controls and settings, Following' : 'It needs its control address: Controls and settings, Following';
  box.querySelector('summary').append(node('span', ` · onboard AI tracking, ${doing}`));
  const caveat = node('p', nf.caveat || 'The camera chooses its own subject within the area it is aimed at.'); caveat.className = 'app-version'; box.append(caveat);
  // post(route, body) adds the camera's path, as follow.js does (the demo-coverage test's RESOLVED names the routes).
  const post = async (route, body, said) => { busy.add(camera.id); try { const done = await api(`/api/cameras/${encodeURIComponent(camera.id)}/${route}`, { method: 'POST', body: JSON.stringify(body) }); if (said && done.did !== undefined) result.textContent = done.did || said; else if (said) result.textContent = said; } catch (e) { concert.fail(e); } busy.delete(camera.id); refresh(); };
  // The camera's control address (administrator): kept on the record, never shown again, no password.
  if (role === 'admin') {
    const addr = document.createElement('input'); addr.type = 'text'; addr.maxLength = 255; addr.size = 16; addr.placeholder = '192.0.2.10'; addr.disabled = off; addr.setAttribute('aria-label', 'Camera control address');
    const save = node('button', camera.has_control ? 'Change' : 'Set'); save.disabled = off;
    save.onclick = () => { const a = addr.value.trim(); if (a) change({ control_address: a }, `${camera.name} can now be turned and tracked.`); };
    const row = node('label', 'Control address '); row.append(addr, node('span', ' '), save);
    if (camera.has_control) { const clr = node('button', 'Forget'); clr.disabled = off; clr.onclick = () => change({ control_address: '' }, `${camera.name} is no longer turned from here.`); row.append(node('span', ' '), clr); }
    box.append(row, node('small', camera.has_control ? 'Kept on the record and never shown again; its control API needs no password.' : 'Its address on the camera network, so the manager can reach it. Needs no password.'));
  } else if (!camera.has_control) {
    box.append(node('p', 'An administrator can give the camera’s address so the manager can turn and track it.'));
  }
  if (nf.controllable) {
    if (role === 'admin') {
      const arm = document.createElement('input'); arm.type = 'checkbox'; arm.checked = !!nf.armed; arm.disabled = off;
      arm.onchange = () => post('network-follow', { follow: arm.checked }, arm.checked ? `${camera.name}: the manager will aim and track it.` : `${camera.name}: following off.`);
      const row = node('label', ''); row.append(arm, node('span', ' Let the manager turn and track it')); box.append(row);
    }
    // The phone mounted beside it (netcontrol.py): the camera is aimed from that phone's picture, with no guess at how
    // far back anyone stands. Set lines the two up, with the camera aimed by hand at the middle of the phone's picture.
    const beside = nf.beside || {};
    if (role === 'admin') {
      const pick = document.createElement('select'); pick.disabled = off; pick.setAttribute('aria-label', 'Director View camera');
      const none = node('option', 'none'); none.value = ''; none.selected = !beside.camera; pick.append(none);
      for (const c of beside.choices || []) { const o = node('option', c.name); o.value = c.id; o.selected = beside.camera === c.id; pick.append(o); }
      pick.onchange = () => post('network-follow', { beside: pick.value || null }, pick.value ? `${camera.name}: aimed from its Director View camera, once the two are lined up.` : `${camera.name}: no Director View camera; aimed from the room map.`);
      const line = node('div', ''); line.className = 'camera-controls';
      const row = node('label', 'Director View camera '); row.append(pick); line.append(row); box.append(line);
      if (beside.camera) {
        const set = node('button', beside.set ? 'Set again' : 'Set'); set.disabled = off;
        set.title = `Aim ${camera.name} by hand at whatever is in the middle of ${beside.name}'s picture, then press this. Nothing moves the camera: it is only asked where it points.`;
        set.onclick = () => post('network-follow', { beside_set: true }, `${camera.name} is lined up with ${beside.name}.`);
        line.append(set);
        if (beside.set) { const forget = node('button', 'Forget'); forget.disabled = off; forget.onclick = () => post('network-follow', { beside_set: false }, `${camera.name}: lining up forgotten.`); line.append(forget); }
      }
    }
    if (beside.camera) box.append(node('small', beside.lined === 'set' ? `Aimed from ${beside.name}'s picture, lined up by Set. Set again if either is moved.`
      : beside.lined === 'map' ? `Aimed from ${beside.name}'s picture, lined up by the room map${beside.tilt_known ? '' : ' (across only: the phone has no tilt there)'}. Set is more exact: aim the camera at the middle of that phone's picture first.`
      : `Not lined up with ${beside.name} yet: aim the camera at the middle of that phone's picture and press Set, or put both on the room map.`));
    else if (role === 'admin') box.append(node('small', 'Director View camera: a phone fixed right beside this camera, showing the whole stage, so it is aimed from that phone\u2019s picture.'));
    // The onboard tracker's mode and framing.
    const controls = node('div', ''); controls.className = 'camera-controls';
    const modeSel = document.createElement('select'); modeSel.disabled = off; modeSel.setAttribute('aria-label', 'Tracker mode');
    for (const m of nf.modes || []) { const o = node('option', m); o.value = m; o.selected = nf.mode === m; modeSel.append(o); }
    modeSel.onchange = () => post('network-follow', { mode: modeSel.value }, `${camera.name}: tracker mode ${modeSel.value}.`);
    const frameSel = document.createElement('select'); frameSel.disabled = off; frameSel.setAttribute('aria-label', 'Framing');
    for (const f of nf.framings || []) { const o = node('option', f); o.value = f; o.selected = nf.framing === f; frameSel.append(o); }
    frameSel.onchange = () => post('network-follow', { framing: frameSel.value }, `${camera.name}: framing ${frameSel.value}.`);
    controls.append(node('label', 'Mode '), modeSel, node('label', ' Framing '), frameSel); box.append(controls);
    // Its onboard tracking on or off, live (autoswitch.py), the same switch "stop tracking" uses aloud.
    const track = node('button', nf.tracking_on ? 'Stop tracking' : 'Start tracking'); track.disabled = off;
    track.onclick = async () => { busy.add(camera.id); try { const a = await api('/api/auto', { method: 'POST', body: JSON.stringify({ kind: 'tracking', on: !nf.tracking_on, camera_id: camera.id }) }); result.textContent = a.did; } catch (e) { concert.fail(e); } busy.delete(camera.id); refresh(); };
    box.append(track);
    if (nf.state) box.append(node('p', `${nf.state === 'following' ? '● ' : '○ '}${nf.why || nf.state} — subject ${nf.subject || 'chosen onboard'}`));
    // The follow plan's parts (whom to favour). No performer picker: the camera cannot be handed a named person.
    const plan = nf.plan || {}, parts = node('div', ''); parts.className = 'camera-controls';
    for (const [key, label] of [['solos', 'a soloist'], ['prominent', 'a prominent instrument'], ['anyone', 'anyone in view'], ['zoom', 'frame tighter']]) {
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!plan[key]; cb.disabled = off;
      cb.onchange = () => post('gimbal-plan', { [key]: cb.checked }, `${camera.name}: follow plan updated.`);
      const l = node('label', ''); l.append(cb, node('span', ` ${label}`)); parts.append(l);
    }
    box.append(node('p', `Follow plan: it aims at the ${plan.count || 0} performer${plan.count === 1 ? '' : 's'} it follows, in order, and whoever the sound favours; the camera frames whoever is in that area.`), parts);
    // Named shots: the camera's own presets, recalled by name ("show the pot"); "Back" lets it follow again.
    const targets = nf.targets || {}, shots = node('div', ''); shots.className = 'gimbal-targets';
    if (targets.away) shots.append(node('p', `Showing “${targets.away.name}”.`));
    for (const shot of targets.list || []) {
      const row = node('div', ''); row.className = 'camera-controls';
      const go = node('button', shot.name); go.disabled = off; go.onclick = () => post('gimbal-targets', { action: 'go', id: shot.id });
      const del = node('button', 'Delete'); del.disabled = off; del.onclick = () => post('gimbal-targets', { action: 'delete', id: shot.id });
      row.append(go, node('small', ` preset ${shot.preset} `), del); shots.append(row);
    }
    const name = document.createElement('input'); name.type = 'text'; name.maxLength = 40; name.size = 14; name.placeholder = 'the pot'; name.disabled = off; name.setAttribute('aria-label', 'Name this shot');
    const saveShot = node('button', 'Save this shot'); saveShot.disabled = off;
    saveShot.onclick = () => { const n = name.value.trim(); if (n) { name.value = ''; post('gimbal-targets', { action: 'save', name: n }, `${camera.name}: ${n} saved.`); } };
    const back = node('button', targets.back || 'back'); back.disabled = off || !targets.away; back.onclick = () => post('gimbal-targets', { action: 'back' });
    const shotRow = node('div', ''); shotRow.className = 'camera-controls'; shotRow.append(name, saveShot, back); shots.append(shotRow);
    box.append(node('p', 'Named shots recall the camera’s own presets: aim it, name the shot and Save, then say its name ("show the pot"). "Back" lets it follow again.'), shots);
  }
  more.append(box);
}
function readinessPanel(camera) {
  const report = camera.readiness;
  if (!report) return null;
  const box = node('div', ''); box.className = `readiness ${report.overall}`;
  const issues = notRight(camera);
  box.append(node('strong', report.overall === 'ok' ? 'Ready' : report.overall === 'warn' ? `Ready, with ${issues.length} thing${issues.length === 1 ? '' : 's'} to check` : 'Not ready'));
  for (const check of issues) {
    const line = node('p', `${check.status === 'fail' ? '✖' : '!'} ${check.label}: ${check.detail}`); line.className = check.status; box.append(line);
    if (check.id === 'clock') { const fix = clockFix(camera); if (fix) box.append(fix); }
  }
  // A clock repair just finished: say how it went for a minute, though the warning it fixed has gone.
  const done = camera.clock_fix;
  if (done && done.state !== 'RUNNING' && !issues.some(check => check.id === 'clock') && Date.now() / 1000 - done.at < 60)
    box.append(node('p', done.state === 'SUCCEEDED' ? `✔ Clock set${done.detail ? ` (${done.detail})` : ''}; back in the choosing` : `✖ Clock not set: ${done.detail}`));
  return box;
}
// The clock warning's Fix button: the manager takes the camera off air, stops its stream, sets its clock, starts it
// again and puts it back in the choosing once it is in sync (server.fix_clock). Its progress shows in place of the button.
function clockFix(camera) {
  const fix = camera.clock_fix;
  if (fix && fix.state === 'RUNNING') {
    const line = node('p', `⟳ Fixing the clock: ${fix.step}${fix.detail ? ` · ${fix.detail}` : ''}`); line.className = 'activity'; return line;
  }
  if (!camera.online || !camera.telemetry?.capabilities?.time_sync) return null;
  const row = node('div', ''); row.className = 'fix';
  if (fix && fix.state === 'FAILED' && Date.now() / 1000 - fix.at < 300) row.append(node('small', `Last try failed: ${fix.detail} `));
  const button = node('button', 'Fix'); button.dataset.fix = 'clock'; button.title = 'Take this camera off air, set its clock, and bring it back once it is in sync';
  button.onclick = async () => {
    button.disabled = true;
    try { await api(`/api/cameras/${encodeURIComponent(camera.id)}/fix-clock`, { method: 'POST' }); }
    catch (error) { concert.tell(`${camera.name}: ${error.message}`); }
    refresh();
  };
  row.prepend(button); return row;
}
// Sets each phone's clock from this computer where it is off, then returns the cameras as they are afterwards.
async function syncClocks(cameras, note) {
  const off = cameras.filter(c => c.online && c.telemetry?.capabilities?.time_sync && typeof c.clock_offset_ms === 'number' && Math.abs(c.clock_offset_ms) > 20 && !busy.has(c.id));
  if (!off.length) return { cameras, synced: [], failed: [] };
  const synced = [], failed = [];
  await Promise.all(off.map(async (camera, index) => {
    await new Promise(resolve => setTimeout(resolve, index * 350));
    busy.add(camera.id);
    activity.set(camera.id, { label: 'Sync clock', started: Date.now(), state: 'RUNNING' }); paintActivity();
    try {
      const outcome = await api(`/api/cameras/${encodeURIComponent(camera.id)}/commands`, { method: 'POST', body: JSON.stringify({ request_id: crypto.randomUUID(), command: 'time.sync', parameters: {} }) });
      if (outcome.state !== 'SUCCEEDED') throw new Error(`${outcome.state}${outcome.result?.error ? ` — ${outcome.result.error}` : ''}`);
      activity.set(camera.id, { label: `Sync clock (moved ${Math.round(camera.clock_offset_ms)} ms)`, state: 'SUCCEEDED', finished: Date.now() }); synced.push(camera.name);
    } catch (error) {
      activity.set(camera.id, { label: 'Sync clock', state: 'FAILED', error: error.message, finished: Date.now() }); failed.push(`${camera.name}: ${error.message}`);
    } finally { busy.delete(camera.id); }
  }));
  // The manager needs a few fresh readings to measure the clocks again.
  if (note) note('Clocks set; measuring again…');
  await new Promise(resolve => setTimeout(resolve, 7000));
  return { cameras: (await api('/api/cameras')).cameras, synced, failed };
}
async function preflight(cameras) {
  fleetBusy = true; fleetNote = 'Pre-flight: checking clocks…'; refresh();
  const outcome = await syncClocks(cameras, text => { fleetNote = `Pre-flight: ${text}`; refresh(); });
  fleetBusy = false; fleetNote = '';
  refresh();
  return outcome.cameras;
}
// How one camera's app version compares with the published release: text plus whether it is a mismatch.
function versionOf(camera, release) {
  const app = camera.app || {};
  const name = app.version_name || 'not reported (older than 0.7.6)';
  if (!release) return { text: name, mismatch: false };
  if (app.version_code == null) return { text: `${name} — cannot be compared with the published ${release.version_name}`, mismatch: true };
  if (app.version_code < release.version_code) return { text: `${name} — older than the published ${release.version_name}`, mismatch: true };
  if (app.version_code > release.version_code) return { text: `${name} — newer than the published ${release.version_name}`, mismatch: true };
  return { text: `${name} — matches the published release`, mismatch: false };
}
function bytes(value) {
  return Number.isFinite(value) ? `${(value / 1073741824).toFixed(1)} GiB` : 'unavailable';
}
function duration(seconds) {
  if (!Number.isFinite(seconds)) return 'unavailable';
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
document.querySelector('#capacity-form').onsubmit = async event => {
  event.preventDefault();
  try {
    await api('/api/settings/camera-capacity', { method: 'POST', body: JSON.stringify({camera_capacity: Number(document.querySelector('#camera-capacity').value)}) });
    result.textContent = 'Camera capacity saved. Existing pairings preserved.';
    await refresh();
  } catch (error) { concert.fail(error); }
};
// A panel is left alone only while someone is typing in it or has a list open, so their entry is not wiped by the
// two-second redraw. A button or tick box that was just clicked keeps the keyboard focus, and used to freeze its whole
// panel the same way: the new state (armed, recording, switched on) did not show until the page was reloaded.
// A phone reports its new state a second or two after it is told to do something. Looking again shortly after an
// action shows that state without waiting for the next regular redraw.
function settle() { for (const wait of [700, 1800, 3500]) setTimeout(refresh, wait); }
// What the operator has picked in the "how the phones find this manager" list but not yet confirmed. The panel is
// redrawn every two seconds from what the manager says; without this the list snapped back before "Use this" could be pressed.
let networkPicked = null;
let githubApp = null, githubBusy = false;   // the last look at GitHub for a newer camera app, and whether one is under way
// Why the last request about the manager's own version was refused, shown in its panel.
let updateSaid = '';
let supportSaid = '', supportBusy = false;                // the support file: what came of the last press, and one being made
// The look-ahead just asked for, until the cameras have reached it.
// ---- settings, saved as they are changed --------------------------------------------------------------------------------
// Every setting of the Director page is saved the same way: a list or tick box as it is chosen, a number or words on leaving
// the field or pressing Enter, each with "Saved" beside it for a few seconds, or why it was refused, which stays until it is
// put right. `marks` is what each says, `drafts` what was typed and is not (yet) what the manager has, so that a redraw takes
// neither away.
const saves = { marks: new Map(), drafts: new Map(), last: Promise.resolve() };
const markClass = kind => `save-mark${kind ? ` ${kind}` : ''}`;
function savedMark(key) {
  const said = saves.marks.get(key), mark = node('span', said?.text || ''); mark.className = markClass(said?.kind);
  mark.dataset.saved = key; mark.setAttribute('role', 'status'); return mark;
}
function sayMark(key, kind, text) {
  const said = kind ? { kind, text } : null;
  if (said) saves.marks.set(key, said); else saves.marks.delete(key);
  for (const mark of document.querySelectorAll(`[data-saved="${CSS.escape(key)}"]`)) { mark.className = markClass(kind); if (mark.textContent !== (text || '')) mark.textContent = text || ''; }
  if (kind === 'saved') setTimeout(() => { if (saves.marks.get(key) === said) sayMark(key); }, 4000);
}
/** Sends one setting, after those before it, and says beside it how it went. Answers whether it was taken. */
function saveSetting(key, send) {
  sayMark(key, 'saving', 'Saving…');
  return saves.last = saves.last.then(async () => {
    let taken = true;
    try { await send(); sayMark(key, 'saved', 'Saved'); } catch (error) { taken = false; sayMark(key, 'refused', `Not saved: ${error.message}`); }
    await refresh(); settle(); return taken;
  });
}
/** Fields that are typed in, saved together (a shortest and a longest are held to each other) on leaving one or on Enter;
 * Shift and Enter is a new line where there can be one. `send` is given their words, `check` says what is wrong with them.
 * Going to another window or tab in the middle of typing is not leaving the field. */
function savedTyped(key, fields, send, { check = () => '', secret = false } = {}) {
  const slot = n => `${key}:${n}`, was = fields.map(field => field.value);
  if (!secret) fields.forEach((field, n) => { if (saves.drafts.has(slot(n))) field.value = saves.drafts.get(slot(n)); });
  const forget = () => fields.forEach((field, n) => saves.drafts.delete(slot(n)));
  let asked = null;
  const commit = async () => {
    const now = fields.map(field => field.value), typed = JSON.stringify(now);
    if (now.every((value, n) => value === was[n])) { forget(); asked = null; if (saves.marks.get(key)?.kind === 'refused') sayMark(key); return; }
    if (typed === asked) return;                         // Enter, then leaving the field: once
    asked = typed;
    if (!secret) now.forEach((value, n) => saves.drafts.set(slot(n), value));
    const wrong = fields.map(numberWrong).find(Boolean) || check(now);
    if (wrong) { sayMark(key, 'refused', `Not saved: ${wrong}`); asked = null; return; }
    if (secret) fields.forEach(field => { field.value = ''; });         // a key is not kept on the page, taken or not
    const taken = await saveSetting(key, () => send(now));
    if (!secret && taken) { now.forEach((value, n) => { was[n] = value; if (saves.drafts.get(slot(n)) === value) saves.drafts.delete(slot(n)); }); }
    asked = null;
  };
  for (const field of fields) {
    field.addEventListener('blur', () => { if (document.hasFocus()) commit(); });
    field.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); commit(); } });
    // The arrows of a number change it without leaving it: saved once they rest.
    if (field.type === 'number') { let rest; field.addEventListener('change', () => { clearTimeout(rest); rest = setTimeout(commit, 600); }); }
  }
}
function numberWrong(field) {
  if (field.type !== 'number') return '';
  const value = Number(field.value);
  return field.value.trim() === '' || !Number.isFinite(value) || value < Number(field.min) || value > Number(field.max) ? `enter a number from ${field.min} to ${field.max}.` : '';
}
/** What is wrong with the address of a model server: one not finished ("http://192.168.1", which a browser would read as
 * another computer's) is not an address yet. */
function addressWrong(text) {
  const address = text.trim(); if (!address) return '';
  const typed = address.match(/^https?:\/\/(?:[^/?#@]*@)?(\[[^\]]*\]|[^/?#:]*)(?::([0-9]*))?(?=[/?#]|$)/i);
  if (!typed) return 'an address begins with http:// or https:// and has no spaces.';
  try { const read = new URL(address); if (typed[1] && !typed[1].endsWith('.') && typed[2] !== '' && read.hostname.toLowerCase() === typed[1].toLowerCase() && !/\s/.test(address)) return ''; } catch (error) { /* said below */ }
  return 'the address is not finished, or not one a computer has.';
}
/** A setting's row: its label, or fields, with what was said of saving it beside it. */
function settingRow(label, key) { const row = node('div', ''); row.className = 'setting'; row.append(label, savedMark(key)); return row; }

let holdAsked = 0;
// What the last thing asked of a location came to, shown on its page.
let placeSaid = '';
// The band profile picked in the list, and what the last thing asked of one came to.
let bandPicked = '', bandSaid = '';
// Whether the list of things worth a look is open under the readiness line.
let readyOpen = false;
let relayAdvancedOpen = false;     // the camera relay's Troubleshooting fold, kept open across refreshes
// Making in OBS what the cameras need: a listening source for each, its scene and its split screens.
let scenesSaid = '';
let splitOpen = false;                    // Build a split pressed: its cameras are shown to pick from
let splitPick = [];                       // the cameras pressed for a split of your own (Show page), in their order on screen
const MOST_SPLIT = 9;                     // the most cameras one split screen shows (scenes.py MOST_SPLIT)
// Names as a list: "A and B", "A, B and C".
const listed = names => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
async function refreshScenes(button) {
  button.disabled = true; scenesSaid = 'Looking at OBS…'; refresh();
  try {
    const done = await api('/api/obs/scenes', { method: 'POST', body: '{}' });
    const parts = [];
    if (done.sources_made.length) parts.push(`made a source for ${done.sources_made.join(', ')}`);
    if ((done.rerouted || []).length) parts.push(done.rerouted.map(r => `put “${r.to}” in place of “${r.from}”`).join(', '));
    if (done.scenes_made.length) parts.push(`made ${done.scenes_made.length} scene${done.scenes_made.length === 1 ? '' : 's'}`);
    scenesSaid = `${new Date().toLocaleTimeString()} OBS: ${parts.length ? parts.join(' and ') : `nothing missing for the ${done.cameras} cameras`}.`
      + (done.unused.length ? ` Sources with no camera on their port, left as they are: ${done.unused.join(', ')}.` : '')
      + ((done.left_out || []).length ? ` Not made: ${done.left_out.map(l => `${l.camera} (${l.why})`).join('; ')}.` : '')
      + (done.sources_made.length ? ' A new source shows its picture once that camera is streaming.' : '');
  } catch (error) { scenesSaid = `Could not refresh OBS scenes: ${error.message}`; }
  button.disabled = false; refresh();
}
// What renaming did in OBS (scenes.rename), in a sentence; '' when there was nothing to rename.
function inObs(obs) {
  if (!obs || !concert.obsOn()) return '';
  if (obs.error) return ` OBS was not changed (${obs.error}): press Refresh names in OBS once it is running.`;
  const sources = Object.keys(obs.sources || {}).length, scenes = Object.keys(obs.scenes || {}).length;
  return (sources ? ` In OBS: ${sources} source${sources === 1 ? '' : 's'} and ${scenes} scene${scenes === 1 ? '' : 's'} renamed.` : '')
    + (obs.skipped || []).map(left => ` ${left.camera} left as it is in OBS: ${left.why}.`).join('');
}
async function refreshNames(button) {
  button.disabled = true; scenesSaid = 'Looking at OBS…'; refresh();
  try {
    const done = await api('/api/obs/names', { method: 'POST', body: '{}' });
    scenesSaid = `${new Date().toLocaleTimeString()}` + (inObs(done) || ' OBS: every camera\'s source already has its name.');
  } catch (error) { scenesSaid = `Could not refresh names in OBS: ${error.message}`; }
  button.disabled = false; refresh();
}
function namesButton() {
  const button = node('button', 'Refresh names in OBS');
  button.title = 'Gives each camera\'s OBS source the camera\'s name here, and its full-screen scene, split screens and face blur scenes the names that go with it. Their contents are not changed, and the programme stays on air.';
  button.onclick = () => refreshNames(button);
  return button;
}
// Start OBS (obsapp.py): the manager opens OBS on this computer and waits for its remote control to answer. An OBS
// that is open is never started again or restarted, and nothing is put on air or recorded by it.
let obsOpening = false;
function startObsButton(obs) {
  const busy = obsOpening || obs.starting;
  const button = node('button', busy ? 'Starting OBS: waiting for its remote control…' : 'Start OBS'); button.disabled = busy; button.dataset.fix = 'start-obs';
  button.title = 'Opens OBS on this computer and waits for its remote control to answer. Nothing is put on air or recorded.';
  button.onclick = async () => {
    obsOpening = true; button.disabled = true; button.textContent = 'Starting OBS: waiting for its remote control…';
    try { result.textContent = (await api('/api/obs/start', { method: 'POST', body: '{}' })).said; }
    catch (error) { result.textContent = `OBS was not started: ${error.message}`; }
    obsOpening = false; refresh();
  };
  return button;
}
// "Start the mix afresh" (POST /api/programme-mix/restart): what puts right a programme mix OBS plays late (mixlate.py).
// About ten seconds with the cameras' own microphones, so it asks first while OBS records or streams.
let mixRestartSaid = '';
function mixRestartButton(live) {
  const button = node('button', 'Start the mix afresh'); button.dataset.fix = 'mix';
  button.title = 'Stops the programme mix and starts a new one, which OBS takes up with a new timing: the cameras’ own microphones are heard for about ten seconds meanwhile. Time the mix again afterwards (Before the show).';
  button.onclick = async () => {
    if (live && !await concert.sure('Start the mix afresh now?\n' + withObs('OBS is recording or streaming', 'The programme is being recorded or streamed') + ': the cameras’ own microphones are on air for about ten seconds while the mix begins anew.', { ok: 'Start the mix afresh' })) return;
    button.disabled = true; mixRestartSaid = 'Starting the mix afresh…'; refresh();
    try { await api('/api/programme-mix/restart', { method: 'POST', body: '{}' }); mixRestartSaid = `${new Date().toLocaleTimeString()} The mix was started afresh: the cameras’ own microphones stand in for a few seconds. Time it again before trusting its lip sync (Before the show).`; }
    catch (error) { mixRestartSaid = `The mix was not started afresh: ${error.message}`; }
    refresh();
  };
  return button;
}
function scenesButton() {
  const button = node('button', 'Refresh OBS scenes'); button.dataset.fix = 'scenes';
  button.title = 'Makes in OBS what the cameras need and it does not have: a listening source for each camera, its full-screen scene and its split screens. Nothing is changed or removed.';
  button.onclick = () => refreshScenes(button);
  return button;
}
// ---- Power (the Power page, plug.py) ----
const KIND_WORD = { gimbal: 'Gimbal', cooler: 'Cooler', other: '' };
function plugStateLine(plug, power) {
  const ago = plug.checked ? ` · read ${Math.max(0, Math.round(Date.now() / 1000 - plug.checked))} s ago` : '';
  const text = !power.installed ? `Cannot be used here: the package for ${power.brand} plugs is not installed (pip install -r requirements-plug-lock.txt)`
    : !plug.configured ? `Not ready: give the ${power.brand} account the plugs are in, below`
    : plug.on === true ? `On${ago}` : plug.on === false ? `Off${ago}`
    : plug.error ? `${plug.reachable === false ? 'Not answering' : 'Not read'}: ${plug.error}` : 'Reading it…';
  const line = node('p', text);
  line.className = plug.on === true ? 'activity done' : plug.configured && plug.on === null && plug.error ? 'activity failed' : 'activity';
  if (plug.on !== null && (plug.model || plug.nickname)) line.append(node('small', ` (${[plug.nickname, plug.model, plug.address].filter(Boolean).join(', ')})`));
  return line;
}
// A device on a plug's charger, and where it is now: which camera it is on, and a gimbal's battery.
function deviceWords(device) {
  const now = device.now;
  const name = [KIND_WORD[device.kind], device.label || (now && now.name) || (device.kind === 'other' ? '' : device.address)].filter(Boolean).join(': ');
  if (device.kind === 'other') return name;
  if (!now) return `${name} · not seen on any camera now`;
  const battery = now.battery && Number.isFinite(now.battery.percent) ? `, battery ${now.battery.percent}%${now.battery.charging ? ', charging' : ''}` : '';
  return `${name} · on ${now.camera || 'a camera'}${now.connected ? '' : ' (not connected now)'}${now.armed ? ', armed' : ''}${battery}`;
}
async function switchPlug(plug, on) {
  const name = plug.name || 'this plug';
  if (!on) {
    const lines = plug.devices.map(d => `• ${deviceWords(d)}`);
    const cooling = plug.devices.filter(d => d.kind === 'cooler' && d.now?.armed).map(d => d.now.camera);
    const warning = cooling.length ? `\n${cooling.join(', ')} ${cooling.length > 1 ? 'are' : 'is'} armed: ${cooling.length > 1 ? 'their coolers stop cooling, and the phones' : 'its cooler stops cooling, and the phone'} will warm up.` : '';
    const text = lines.length ? `These stop charging:\n${lines.join('\n')}${warning}` : 'Whatever is on its charger stops charging. (Nothing is listed on it yet: say what is, under Health › Power.)';
    if (!await concert.sure(`Switch ${name} off?\n${text}`, { ok: 'Switch off', danger: true })) return;
  }
  try { await api('/api/power/switch', { method: 'POST', body: JSON.stringify({ id: plug.id, on }) }); result.textContent = ''; } catch (error) { concert.fail(error); }
  refresh();
}
function plugButtons(plug, power) {
  const row = node('p', '');
  if (!plug.configured || !power.installed) return row;
  const on = node('button', 'Switch on'), off = node('button', 'Switch off');
  on.disabled = plug.on === true; off.disabled = plug.on === false;
  on.onclick = () => switchPlug(plug, true); off.onclick = () => switchPlug(plug, false);
  row.append(on, ' ', off);
  return row;
}
// On the Cameras page, once a plug is set up: each plug's state and its switches, in one panel.
function drawPlugSwitches(power) {
  const panel = document.querySelector('#plug-switch');
  panel.replaceChildren();
  for (const plug of power.plugs.filter(p => p.configured)) {
    const row = node('div', ''); row.className = 'plug-row';
    const head = node('strong', plug.name || plug.address); const state = plugStateLine(plug, power);
    state.prepend(head, ': ');
    row.append(state, plugButtons(plug, power));
    if (plug.devices.length) row.append(node('small', plug.devices.map(deviceWords).join(' · ')));
    panel.append(row);
  }
  const more = document.createElement('a'); more.href = '/power'; more.textContent = 'What each plug charges…'; panel.append(more);
  const plugs = power.plugs.filter(p => p.configured), on = plugs.filter(p => p.on === true).length, lost = plugs.filter(p => p.on !== true && p.on !== false && p.error).length;
  foldSaid('#power-fold', `${on} of ${plugs.length} plug${plugs.length === 1 ? '' : 's'} on${lost ? ` · ${lost} not answering` : ''}`, lost > 0);
}
function powerFold(key, title, openByDefault) {
  const fold = document.createElement('details');
  fold.open = powerOpen.has(key) || (openByDefault && !powerOpen.has(`-${key}`));
  fold.ontoggle = () => { powerOpen.delete(key); powerOpen.delete(`-${key}`); powerOpen.add(fold.open ? key : `-${key}`); if (!fold.open) powerDirty = false; };
  fold.append(node('summary', title));
  fold.addEventListener('input', () => { powerDirty = true; });
  return fold;
}
function powerField(fold, text, value, width, type = 'text') {
  const input = document.createElement('input'); input.type = type; input.value = value; input.size = width; input.spellcheck = false; input.autocomplete = type === 'password' ? 'new-password' : 'off';
  const label = node('label', text + ' '), row = node('p', ''); label.append(input); row.append(label); fold.append(row);
  return input;
}
async function powerSave(path, body, button) {
  if (button) button.disabled = true;
  try { await api(path, { method: 'POST', body: JSON.stringify(body) }); result.textContent = ''; powerDirty = false; return true; }
  catch (error) { concert.fail(error); if (button) button.disabled = false; return false; }
  finally { refresh(); }
}
// Keeping this computer awake (keepawake.py), on the Power page: when (during shows, always, never), a few hours from now for
// setting up, the screen too or not, and a schedule of times to stay awake, weekly or on one date.
const awakePanel = document.querySelector('#keep-awake');
let awakeAdding = false;                  // the Add a time form open: kept open across refreshes
async function awakeSave(body, button) {
  if (button) button.disabled = true;
  try { await api('/api/keep-awake', { method: 'POST', body: JSON.stringify(body) }); result.textContent = ''; return true; }
  catch (error) { concert.fail(error); if (button) button.disabled = false; return false; }
  finally { refresh(); }
}
function awakeChoice(label, pressed, onclick) {
  const b = node('button', label); b.type = 'button'; b.setAttribute('aria-pressed', String(pressed)); if (pressed) b.className = 'chosen'; b.onclick = onclick; return b;
}
function awakeWindowForm(k, window = null) {
  const form = document.createElement('form'); form.className = 'awake-window';
  const name = document.createElement('input'); name.placeholder = 'Friday show'; name.maxLength = 60; name.value = window?.name || ''; name.size = 18;
  const start = document.createElement('input'); start.type = 'time'; start.required = true; start.value = window?.start || '18:00';
  const end = document.createElement('input'); end.type = 'time'; end.required = true; end.value = window?.end || '23:30';
  const once = document.createElement('input'); once.type = 'checkbox'; once.checked = Boolean(window?.date);
  const date = document.createElement('input'); date.type = 'date'; date.value = window?.date || new Date().toLocaleDateString('en-CA');
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => { const box = document.createElement('input'); box.type = 'checkbox'; box.checked = window?.days ? window.days.includes(i) : i === 4; const l = node('label', ` ${d} `); l.prepend(box); return [box, l]; });
  const weekly = node('span', ''); for (const [, l] of days) weekly.append(l);
  const onDate = node('span', ''); onDate.append(date);
  const show = () => { weekly.hidden = once.checked; onDate.hidden = !once.checked; };
  once.onchange = show; show();
  const label = (text, input) => { const l = node('label', text + ' '); l.append(input); return l; };
  const onceLabel = node('label', ' Once, on a date'); onceLabel.prepend(once);
  const save = node('button', window ? 'Save' : 'Add'), cancel = node('button', 'Cancel'); cancel.type = 'button';
  cancel.onclick = () => { awakeAdding = false; refresh(); };
  form.onsubmit = async event => {
    event.preventDefault();
    const body = { name: name.value.trim(), start: start.value, end: end.value, ...(window ? { id: window.id } : {}) };
    if (once.checked) body.date = date.value; else body.days = days.map(([box], i) => box.checked ? i : -1).filter(i => i >= 0);
    if (await awakeSave({ window: body }, save)) awakeAdding = false;
  };
  form.append(label('Name', name), ' ', label('From', start), ' ', label('to', end), node('br', ''), onceLabel, ' ', weekly, onDate, node('br', ''), save, ' ', cancel,
              node('small', ' An end before the start runs past midnight. Times are this computer’s clock.'));
  return form;
}
function drawKeepAwake(k) {
  const panel = awakePanel;
  panel.replaceChildren(node('h2', 'Keep this computer awake'));
  if (!k.available) { panel.append(node('p', 'Only on a Mac: this computer is not one, so it sleeps as its own settings say.')); return; }
  const state = node('p', `${k.awake ? 'Awake: kept awake now.' : 'Not kept awake now.'} ${k.why}.`);
  state.className = k.awake ? 'awake-on' : '';
  panel.append(state);
  if (k.problem) { const p = node('p', k.problem); p.className = 'recording-warning'; panel.append(p); }
  for (const w of k.warnings) { const p = node('p', w); p.className = 'recording-warning'; panel.append(p); }
  const modes = node('p', 'Keep it awake: ');
  for (const [mode, words] of [['show', 'During shows and scheduled times'], ['always', 'Always, while the manager runs'], ['off', 'Never']])
    modes.append(awakeChoice(words, k.mode === mode, () => awakeSave({ mode })), ' ');
  panel.append(modes);
  if (k.mode === 'show') {
    const after = document.createElement('input'); after.type = 'number'; after.min = 0; after.max = 240; after.value = k.after_minutes; after.size = 4;
    const set = node('button', 'Set'); set.onclick = () => awakeSave({ after_minutes: Number(after.value) }, set);
    const line = node('p', 'A show is live while OBS records or streams, or a camera streams or records. Stay awake for '); line.append(after, ' minutes after, between sets ', set);
    panel.append(line);
    const hours = node('p', k.until_words ? `Kept awake until ${k.until_words}. ` : 'Setting up? Keep it awake for the next ');
    if (k.until_words) hours.append(awakeChoice('Stop that', false, () => awakeSave({ hours: 0 })));
    else for (const h of k.hours) hours.append(awakeChoice(`${h} h`, false, () => awakeSave({ hours: h })), ' ');
    panel.append(hours);
    panel.append(node('h3', 'Schedule'));
    panel.append(node('p', k.windows.length ? (k.next ? `Next: ${k.next.name}, from ${k.next.words}.` : 'Nothing more is coming up in the next week.') : 'No times yet. Add the times of your shows, so the Mac is awake for them even before anything is live.'));
    if (k.windows.length) {
      const list = node('ul', '');
      for (const w of k.windows) {
        const item = node('li', `${w.name ? w.name + ': ' : ''}${w.words}${w.running ? ' (now)' : ''}${w.past ? ' (past)' : ''} `);
        if (w.show) { const go = node('a', 'A planned show'); go.href = concert.at('/shows'); item.append(go); list.append(item); continue; }     // its times are the Shows page's
        const remove = node('button', 'Remove'); remove.className = 'danger'; remove.onclick = async () => { if (await concert.sure(`Remove ${w.name || w.words} from the schedule?`, { ok: 'Remove', danger: true })) awakeSave({ remove: w.id }); };
        item.append(remove); list.append(item);
      }
      panel.append(list);
    }
    if (awakeAdding) panel.append(awakeWindowForm(k));
    else if (k.windows.filter(w => !w.show).length < k.most_windows) { const add = node('button', 'Add a time'); add.onclick = () => { awakeAdding = true; drawKeepAwake(k); }; panel.append(add); }
  }
  const display = document.createElement('input'); display.type = 'checkbox'; display.checked = k.display;
  display.onchange = () => awakeSave({ display: display.checked });
  const dl = node('label', ' Keep the screen on too, not only the computer'); dl.prepend(display);
  const dp = node('p', ''); dp.append(dl); panel.append(dp);
  panel.append(node('small', 'This uses macOS’s own caffeinate while it is wanted, and stops it after. It ends by itself if the manager quits, so the Mac is never left stuck awake. Nothing in the Mac’s settings is changed.'));
}
// On the Show page, only when it matters: the show is live and the Mac is not kept awake, or something can still sleep it.
function drawAwakeAlert(k) {
  const box = document.querySelector('#awake-alert');
  const live = k.live.length > 0;
  const lines = !k.available ? [] : [...(live && !k.awake ? [`The show is live (${k.live.join(', ')}), but this computer is not being kept awake (${k.mode === 'off' ? 'Keep awake is switched off' : k.problem || 'starting'}): it may sleep mid-show.`] : []),
                                        ...((live || k.awake) ? k.warnings.filter(w => !w.startsWith('Not being kept awake')) : [])];
  box.replaceChildren(...lines.map(text => { const p = node('p', text); p.className = 'recording-warning'; return p; }));
  if (lines.length) { const more = document.createElement('a'); more.href = '/power'; more.textContent = 'Keep awake settings…'; box.append(more); }
}
// The Power page: each plug, what is on its charger and where those are now; for an administrator, the plugs' settings,
// which gimbals and coolers each charges, and the one login they are all reached with.
function drawPower(power, operator) {
  const panel = powerPanel;
  panel.replaceChildren(node('p', 'The smart plugs the USB chargers for the gimbals and coolers are on. Nothing switches a plug but its buttons here and on the Cameras page. Say what is on each plug’s charger, so that switching one off says what stops charging.'));
  if (!power.installed) { const warn = node('p', `Plugs cannot be used here: the package for ${power.brand} plugs is not installed (pip install -r requirements-plug-lock.txt).`); warn.className = 'recording-warning'; panel.append(warn); }
  if (!power.plugs.length) panel.append(node('p', operator ? 'No plug is set up yet: an administrator adds them here.' : 'No plug is set up yet: add one below.'));
  for (const plug of power.plugs) {
    const card = document.createElement('article'); card.className = 'plug';
    card.append(node('h2', plug.name || `Plug at ${plug.address}`), plugStateLine(plug, power), plugButtons(plug, power));
    if (plug.devices.length) {
      card.append(node('p', 'On its charger:'));
      const list = node('ul', ''); for (const d of plug.devices) list.append(node('li', deviceWords(d))); card.append(list);
    } else card.append(node('p', 'Nothing listed on its charger yet.'));
    if (!operator) card.append(plugEditor(plug, power));
    panel.append(card);
  }
  if (power.unplaced.length) {
    const box = document.createElement('article');
    box.append(node('h2', 'Not on any plug yet'), node('p', 'Gimbals and coolers the phones report that no plug is said to charge. They may be on batteries, or on a charger not listed here.'));
    const list = node('ul', ''); for (const d of power.unplaced) list.append(node('li', deviceWords({ kind: d.kind, address: d.address, label: '', now: d }))); box.append(list);
    panel.append(box);
  }
  if (operator) return;
  if (power.plugs.length < power.max_plugs) {
    const fold = powerFold('add', 'Add a plug', !power.plugs.length);
    const address = powerField(fold, `Address (as the ${power.brand} app or the router shows it)`, '', 18), name = powerField(fold, 'Name', '', 24);
    name.placeholder = 'Charger hub by the stage';
    const add = node('button', 'Add and check the plug'); add.className = 'primary';
    add.onclick = async () => { if (await powerSave('/api/power/plug', { address: address.value.trim(), name: name.value.trim() }, add)) powerOpen.delete('add'); };
    fold.append(add, node('p', ''), node('small', 'Give it a fixed address on the router, so that it keeps the one it has here.'));
    panel.append(fold);
  }
  const login = powerFold('login', `${power.brand} login`, !(power.username_set && power.password_set));
  const username = powerField(login, `${power.brand} account email (${power.username_set ? 'one is saved; leave empty to keep it' : 'the account the plugs are in'})`, '', 28, 'email');
  const password = powerField(login, `${power.brand} password (${power.password_set ? 'one is saved; leave empty to keep it' : `the same as in the ${power.brand} app`})`, '', 20, 'password');
  const save = node('button', 'Save and check the plugs'), forget = node('button', 'Forget the login'); save.className = 'primary'; forget.className = 'danger';
  save.onclick = () => { const body = {}; if (username.value.trim()) body.username = username.value.trim(); if (password.value) body.password = password.value; if (!Object.keys(body).length) body.password = ''; powerSave('/api/power/login', body, save); };
  forget.onclick = async () => { if (await concert.sure(`Forget the ${power.brand} login saved for the plugs?`, { ok: 'Forget', danger: true })) powerSave('/api/power/login', { forget: true }); };
  forget.disabled = !(power.username_set || power.password_set);
  login.append(save, ' ', forget, node('p', ''), node('small', `The manager switches the plugs itself, on this network, without ${power.brand}’s cloud. They want the account’s login even so: it is kept with this computer’s other secrets and is never shown again or exported. A ${power.brand} plug locks itself for a while after several wrong passwords, so a refused login is not tried again until it is saved again.`));
  panel.append(login);
}
// A plug's settings, for an administrator: its address and name, and what is on its charger, ticked from the gimbals
// and coolers the phones report (known by their Bluetooth addresses) or named by hand.
function plugEditor(plug, power) {
  const fold = powerFold(plug.id, 'Change this plug, or what it charges', false);
  const address = powerField(fold, 'Address', plug.address, 18), name = powerField(fold, 'Name', plug.name, 24);
  fold.append(node('p', 'On its charger:'));
  const choices = [...plug.devices.filter(d => d.kind !== 'other'), ...power.unplaced.map(d => ({ kind: d.kind, address: d.address, label: '', now: d }))];
  const ticks = [];
  for (const device of choices) {
    const label = node('label', ''); const box = document.createElement('input'); box.type = 'checkbox'; box.checked = plug.devices.includes(device);
    label.append(box, ` ${deviceWords(device)}`); fold.append(label, document.createElement('br')); ticks.push([box, device]);
  }
  // Those on another plug are not offered here: ticking one there moves it.
  if (!choices.length) fold.append(node('small', 'No gimbal or cooler is reported by a phone just now that is not on another plug. '));
  const others = powerField(fold, 'Anything else on it (separated by commas)', plug.devices.filter(d => d.kind === 'other').map(d => d.label).join(', '), 36);
  others.placeholder = 'Spare phone batteries, a light';
  const save = node('button', 'Save'), forget = node('button', 'Forget this plug'); forget.className = 'danger';
  save.onclick = () => {
    const devices = ticks.filter(([box]) => box.checked).map(([, d]) => ({ kind: d.kind, address: d.address, label: d.label || d.now?.name || '' }));
    for (const text of others.value.split(',').map(t => t.trim()).filter(Boolean)) devices.push({ kind: 'other', address: null, label: text.slice(0, 40) });
    powerSave('/api/power/plug', { id: plug.id, address: address.value.trim(), name: name.value.trim(), devices }, save);
  };
  forget.onclick = async () => { if (await concert.sure(`Forget ${plug.name || 'this plug'}?\nIt is left as it is, on or off; the manager no longer switches it.`, { ok: 'Forget', danger: true })) powerSave('/api/power/plug', { id: plug.id, forget: true }); };
  fold.append(node('p', ''), save, ' ', forget);
  fold.addEventListener('change', () => { powerDirty = true; });
  return fold;
}
function editing(panel) {
  const active = document.activeElement;
  return !!active && panel.contains(active) && active.matches('input:not([type=checkbox]):not([type=radio]), select, textarea');
}
// One section of the page, drawn off the page and put in only when it built and only when it differs from what shows: a
// failed section keeps what it had (with a line saying so) and the others are drawn as usual; keyboard focus and text
// selection are not lost to a redraw that changes nothing. `build` gets a stand-in for each panel (same name, same
// class) and may answer false for "nothing to show: leave it". `loose` is for a live region (aria-live): the words
// are compared without their numbers, so that a reading moving by a digit is not read out again.
const labelOf = element => (element.getAttribute('aria-label') || element.textContent.trim() || element.title || element.name || '').slice(0, 80);
async function paint(panels, when, build, { loose = false } = {}) {
  const list = [].concat(panels).filter(Boolean);
  if (!when || !list.length || list.every(p => p.hidden) || list.some(editing)) return;
  const stages = list.map(p => p.cloneNode(false));
  try { if (await build(...stages) === false) return; }
  catch (error) {
    console.error(error);
    for (const panel of list) if (!panel.hidden && !panel.querySelector(':scope > .section-error')) { const line = node('p', `Part of this page could not be drawn (${error.message}); what is shown may be out of date.`); line.className = 'recording-warning section-error'; panel.prepend(line); }
    return;
  }
  list.forEach((panel, index) => {
    if (panel.hidden) return;
    panel.querySelectorAll(':scope > .section-error').forEach(line => line.remove());
    if (window.concert.sig(stages[index], loose) === window.concert.sig(panel, loose)) return;
    const active = document.activeElement, inside = active && active !== panel && panel.contains(active);
    const same = inside ? [...panel.querySelectorAll(active.localName)].filter(e => labelOf(e) === labelOf(active)) : [], nth = same.indexOf(active), label = inside ? labelOf(active) : '';
    panel.className = stages[index].className;
    panel.replaceChildren(...stages[index].childNodes);
    if (inside) { const now = [...panel.querySelectorAll(active.localName)].filter(e => labelOf(e) === label); (now[nth] || now[0])?.focus({ preventScroll: true }); }
  });
}
// A card that could not be built, in its place, so that the others are not lost with it.
function failedCard(name, error) {
  const card = node('article', ''); card.append(node('h2', name)); const line = node('p', `Could not be drawn: ${error.message}`); line.className = 'recording-warning'; card.append(line); return card;
}
// A list or tick box has done its job once it changes; letting go of it lets its panel show the result.
document.addEventListener('change', event => { if (event.target.matches?.('select, input[type=checkbox], input[type=radio]')) event.target.blur(); });
// The dashboard's words for the kind of event in use (modes.UI): live music's until the manager has said otherwise.
let folderDraft = null, folderSaid = null, folderSaving = false;      // the recordings folder's form (Recordings page)
let studioSummary = null;                           // Creator Studio's framings, as /api/cameras last gave them
const words = () => window.concert.mode?.words || { profile: 'band', role: 'instrument', roles: 'instruments', anyone: 'anyone performing', crowd: 'crowd', example: 'banjo, harmonica, pedal steel', performer: 'performer' };
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
// A new kind of event changes what each camera can be given: shown at once.
document.addEventListener('event-mode', () => { if (csrf) { if (part === '/recipe' && window.concert.mode?.mode !== 'cooking') show('/'); else refresh(); } });
// S marks the next recipe step while the programme records (the button is there only then), unless typing somewhere.
document.addEventListener('keydown', event => {
  if (event.key.toLowerCase() !== 's' || event.metaKey || event.ctrlKey || event.altKey || event.repeat || event.target.closest?.('input, textarea, select, [contenteditable], dialog')) return;
  const mark = document.querySelector('#mark-step'); if (!mark || mark.closest('[hidden]')) return;
  event.preventDefault(); mark.click();
});
// 1 to 9 put the camera with that number on air (its slot's, shown on its picture): on the Show page alone, and not while
// typing, in a dialog, with a modifier key held or as a held key repeats.
document.addEventListener('keydown', event => {
  if (!csrf || part !== '/' || !/^[1-9]$/.test(event.key) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.repeat || event.isComposing || event.defaultPrevented) return;
  if (event.target.closest?.('input, textarea, select, [contenteditable], dialog') || document.querySelector('dialog[open]')) return;
  const thumb = [...monitor.thumbs.values()].find(each => each.isConnected && each.dataset.key === event.key); if (!thumb) return;
  event.preventDefault();
  if (thumb.disabled) result.textContent = `${thumb.querySelector('strong').textContent} was not put on air. ${thumb.title}.`; else thumb.click();
});

// Tracking and the zoom switched off and on live (autoswitch.py): for every camera (camera null, the Show page) or one
// (its card). Off, a gimbal stops where it points and the zoom holds where it is; on again, each takes up from there.
// The all-cameras switch overrides each camera's own while it is off, and gives each its own back when switched on.
function autoSwitches(auto, camera, cameras) {
  const row = node(camera ? 'p' : 'div', camera ? 'Automatic: ' : ''); row.className = 'auto-switches';
  if (!camera) { row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Automatic tracking and zoom, every camera'); }
  const flip = async (kind, on, whole = false) => {
    try { const answer = await api('/api/auto', { method: 'POST', body: JSON.stringify({ kind, ...(whole ? { whole: true } : { on }), ...(camera ? { camera_id: camera.id } : {}) }) }); result.textContent = answer.did; }
    catch (error) { concert.tell(error.message); }
    refresh();
  };
  const gimbals = auto.tracking.gimbals || [];
  for (const [kind, word, about] of [['tracking', 'Tracking', 'the gimbal following someone, aimed from the stage and sent home when it loses them'],
                                      ['zoom', 'Auto zoom', 'the director’s crop of the picture in OBS, and its telephoto changes']]) {
    const mine = auto[kind];
    if (camera && kind === 'tracking' && !gimbals.includes(camera.id)) continue;      // no gimbal: nothing to track with
    const own = camera ? mine.cameras[camera.id] : null, on = camera ? own.on : mine.all;
    const box = document.createElement('input'); box.type = 'checkbox'; box.checked = camera ? own.own : mine.all;
    const label = node('label', ''); label.className = on ? 'auto-on' : 'auto-off';
    label.title = `${word}: ${about}. Off, it holds where it is; on again, it takes up from there.`;
    box.onchange = () => flip(kind, box.checked);
    const off = camera ? (!mine.all ? ' (off for every camera)' : '') : (mine.off.length ? ` (off on ${mine.off.map(id => cameras.find(c => c.id === id)?.name || id).join(', ')})` : '');
    label.append(box, node('span', ` ${word}${on ? '' : ': off, holding'}${off} `));
    row.append(label);
    if (kind === 'zoom') {
      // A crop gone wrong: back to the whole picture at once (gliding on air), and the zoom off so that it stays so.
      const whole = node('button', 'Whole picture');
      whole.title = `${camera ? '' : 'Every camera: '}${camera ? 'Show' : 'show'} the whole picture now and stop the automatic zoom, for a zoom that has gone wrong. Switch Auto zoom on again to let it zoom.`;
      whole.onclick = () => flip('zoom', false, true);
      row.append(whole);
    }
  }
  if (camera && auto.tracking.held?.[camera.id]) row.append(node('small', ' Follows again when tracking is switched on.'));
  return row.childElementCount ? row : node('span', '');
}

// The Show page's pictures: the programme (what OBS is showing) large, and a small one of each camera, pressed to put
// that camera on air. Stills from OBS, one request a second in turn (the programme every other second, a camera's
// thumbnail in between) and only while the Show page is in front: enough to see what is on air and what each camera
// has, for far less work than the Operate page's live pictures. The box is made once and left where it is, so its pictures
// are not asked for again every two seconds and the camera focused stays so.
const monitor = { box: null, programme: null, tag: null, said: null, strip: null, thumbs: new Map(), urls: new Map(), order: '', turn: 0, busy: false, soon: false };
async function monitorPicture(key, path, img, said) {
  try {
    const response = await fetch(path);
    if (!response.ok) { let why = `HTTP ${response.status}`; try { why = (await response.json()).detail || why; } catch (error) { /* not said */ } throw new Error(why); }
    const url = URL.createObjectURL(await response.blob());
    img.src = url; img.hidden = false; if (said) said.hidden = true;
    const before = monitor.urls.get(key); monitor.urls.set(key, url); if (before) URL.revokeObjectURL(before);
  } catch (error) {
    // No stale picture is left standing as if it were what is on air now.
    img.hidden = true; img.removeAttribute('src');
    if (said) { said.hidden = false; said.textContent = /^No picture/.test(error.message) ? error.message : `No picture: ${error.message}`; }
  }
}
const monitorThumb = id => monitorPicture(id, `/api/stage/set/grab/${encodeURIComponent(id)}?width=320`, monitor.thumbs.get(id).querySelector('img'));
async function monitorTick() {
  if (!csrf || part !== '/' || document.hidden || monitor.busy || !monitor.box?.isConnected) return;
  monitor.busy = true;
  try {
    const wanted = [...monitor.thumbs].filter(([, thumb]) => thumb.dataset.picture === 'yes').map(([id]) => id);
    if (monitor.soon || monitor.turn % 2 === 0 || !wanted.length) { monitor.soon = false; await monitorPicture('programme', '/api/programme/picture?width=960', monitor.programme, monitor.said); }
    else await monitorThumb(wanted[((monitor.turn - 1) / 2) % wanted.length]);
    monitor.turn += 1;
  } finally { monitor.busy = false; }
}
setInterval(monitorTick, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) monitor.soon = true; });
/** The pictures (#show-pictures), brought up to date with who is on air. */
function showMonitor(cameras, director, said, named, direct) {
  const m = monitor;
  if (!m.box) {
    m.box = node('div', ''); m.box.className = 'monitor';
    const big = node('figure', ''); big.className = 'monitor-programme';
    m.programme = document.createElement('img'); m.programme.hidden = true;
    m.said = node('p', `Waiting for the picture${withObs(' from OBS')}…`); m.tag = node('figcaption', '');
    big.append(m.programme, m.said, m.tag);
    m.strip = node('div', ''); m.strip.className = 'monitor-cameras'; m.strip.setAttribute('role', 'group'); m.strip.setAttribute('aria-label', 'Put a camera on air');
    m.box.append(big, m.strip); document.querySelector('#show-pictures').replaceChildren(m.box);
    m.soon = true;
  }
  const what = director.pair ? `split screen, ${listed(director.pair.map(named))}` : director.on_air ? named(director.on_air) : director.scene ? `scene “${director.scene}”` : '';
  m.tag.textContent = what ? `${said.word}: ${what}${said.suffix}` : ''; m.tag.hidden = !what || !!director.problem; m.tag.className = said.kind;
  m.programme.alt = `${withObs('What OBS is showing', 'The programme')}${what ? `: ${what}` : ''}`;
  const members = director.pair || (director.on_air ? [director.on_air] : []);
  for (const [id, thumb] of m.thumbs) if (!cameras.some(c => c.id === id)) { thumb.remove(); m.thumbs.delete(id); const url = m.urls.get(id); if (url) { URL.revokeObjectURL(url); m.urls.delete(id); } }
  for (const camera of cameras) {
    let thumb = m.thumbs.get(camera.id);
    if (!thumb) {
      thumb = node('button', ''); thumb.type = 'button'; thumb.className = 'monitor-camera';
      const img = document.createElement('img'); img.alt = ''; img.hidden = true;
      const key = node('kbd', ''); key.setAttribute('aria-hidden', 'true');
      thumb.append(img, node('span', ''), node('strong', ''), node('em', ''), key);
      m.thumbs.set(camera.id, thumb);
    }
    // kept: OBS has its picture, but the director keeps it out of the choosing (its gimbal lost its person, say). Its
    // still stays, with the reason over it: "No picture" is only for a camera OBS has no picture from.
    const usable = director.usable.includes(camera.id), kept = usable ? null : director.kept_out?.[camera.id], picture = usable || !!kept, alone = director.on_air === camera.id && !director.pair, shown = members.includes(camera.id);
    const [img, none, name, tag, key] = thumb.children, number = camera.slot >= 1 && camera.slot <= 9 ? String(camera.slot) : '';
    key.textContent = number; key.hidden = !number; thumb.dataset.key = number;
    if (number) thumb.setAttribute('aria-keyshortcuts', number); else thumb.removeAttribute('aria-keyshortcuts');
    const next = !shown && concert.stands(director, camera.id)?.kind === 'next';
    name.textContent = camera.name; tag.textContent = shown ? said.word : next ? 'Next' : ''; tag.hidden = !shown && !next;
    none.textContent = usable ? '' : kept ? kept.label : 'No picture'; none.hidden = usable;
    thumb.className = `monitor-camera${shown ? ` shown ${said.kind}` : next ? ' next' : ''}${kept ? ' kept-out' : ''}`;
    thumb.disabled = !usable && !shown; thumb.setAttribute('aria-pressed', String(alone));
    thumb.title = alone ? `${said.word} now` : usable ? `Cut to ${camera.name}${number ? ` (key ${number})` : ''}` : kept ? `${withObs('OBS has its picture', 'Its picture comes in')}, but it is out of the choosing for now: ${kept.why}` : `Not usable right now: offline, not streaming, or no picture${withObs(' in OBS (or no “Cam” scene for it)')}`;
    thumb.onclick = async () => { if (alone || !usable) return; await direct({ take: camera.id }); monitor.soon = true; };
    // A camera OBS has no picture from is not asked for one; one that has just come back is asked at once.
    const before = thumb.dataset.picture; thumb.dataset.picture = picture ? 'yes' : 'no';
    if (!picture) { img.hidden = true; img.removeAttribute('src'); }
    else if (before !== 'yes') monitorThumb(camera.id);
  }
  const order = cameras.map(c => c.id).join(' ');
  if (order !== m.order) { m.order = order; m.strip.replaceChildren(...cameras.map(c => m.thumbs.get(c.id))); m.strip.dataset.many = cameras.length > 8 ? 'yes' : 'no'; }
}
// The Cameras page's small picture on each card: the same stills from OBS as the Show page's thumbnails, one camera
// every two seconds in turn, and only while that page is in front. Each picture is kept and put back into its card at
// each redraw, so it is not asked for again every two seconds.
const cardShots = { imgs: new Map(), turn: 0, busy: false };
const cardShotFetch = id => monitorPicture(`card:${id}`, `/api/stage/set/grab/${encodeURIComponent(id)}?width=320`, cardShots.imgs.get(id));
// kept: the director's kept_out entry for a camera OBS has a picture from but that is out of the choosing; its still
// stays, with the reason under it in a strip.
function cardShot(camera, usable, kept) {
  let img = cardShots.imgs.get(camera.id);
  if (!img) { img = document.createElement('img'); img.hidden = true; cardShots.imgs.set(camera.id, img); }
  img.alt = `What ${camera.name} sees`;
  const box = node('figure', ''); box.className = 'card-shot'; box.append(img);
  // A camera OBS has no picture from is not asked for one; one that has just come back is asked at once.
  const picture = usable || !!kept;
  const before = img.dataset.picture; img.dataset.picture = picture ? 'yes' : 'no';
  if (!picture) { img.hidden = true; img.removeAttribute('src'); box.append(node('span', 'No picture')); }
  else {
    if (kept) { const why = node('span', kept.label); why.className = 'kept-out'; why.title = `Out of the choosing for now: ${kept.why}`; box.append(why); }
    if (before !== 'yes') cardShotFetch(camera.id);
  }
  return box;
}
setInterval(async () => {
  if (!csrf || part !== '/cameras' || document.hidden || cardShots.busy) return;
  const wanted = [...cardShots.imgs].filter(([, img]) => img.isConnected && img.dataset.picture === 'yes').map(([id]) => id);
  if (!wanted.length) return;
  cardShots.busy = true;
  try { await cardShotFetch(wanted[cardShots.turn++ % wanted.length]); } finally { cardShots.busy = false; }
}, 2000);
// The Band and Power blocks come after the cameras' cards, which are what the Cameras page is opened for.
// A camera's Controls and settings opened: its card takes the whole row (style.css), so what was pressed may land on another
// line; it is kept where it was under the finger.
document.querySelector('#cameras').addEventListener('click', event => {
  const summary = event.target.closest?.('details.card-more > summary'); if (!summary) return;
  const was = summary.getBoundingClientRect().top;
  requestAnimationFrame(() => window.scrollBy({ top: summary.getBoundingClientRect().top - was, behavior: 'instant' }));
});
async function drawAll() {
  let answer;
  try { answer = await api('/api/cameras'); } catch (error) { concert.polled(!error.unreachable); concert.fail(error); return; }
  concert.polled(true);
  try {
    window.concert.feed(answer);
    const { cameras: paired, camera_capacity = 5, release, app_auto_update, battery_protect, phone_silence, phone_recording = false, power, keep_awake, sync, show_minutes, director, manager_version, away = false, ready, clocks_set_automatically, auto, obs } = answer;
    studioSummary = answer.creator || null;          // Creator Studio's framings, for each card's What it shows (shows.js)
    // The cameras in use at this location; those set aside are left out of everything but their own short list.
    const cameras = paired.filter(c => c.in_use !== false), aside = paired.filter(c => c.in_use === false);
    // A stage beacon (stagebeacon.py) is paired like a camera but is no camera of the show: it has no card here, only a line
    // saying where it is looked after (Set up › Calibrate).
    const beacons = paired.filter(isStageBeacon);
    // Show length, and which cameras are not expected to last it at their present load.
    const heatPlan = document.querySelector('#heat-plan');
    await paint(heatPlan, show_minutes !== undefined, async (heatPlan) => {
      heatPlan.replaceChildren(node('h3', 'Show plan'));
      const length = document.createElement('input'); length.type = 'number'; length.min = 5; length.max = 720; length.value = show_minutes; length.size = 4;
      const set = node('button', 'Set'); set.onclick = async () => { try { await api('/api/settings/show-minutes', { method: 'POST', body: JSON.stringify({ minutes: Number(length.value) }) }); } catch (error) { concert.fail(error); } length.blur(); refresh(); };
      const row = node('label', 'Show length in minutes (used for heat projections) '); row.append(length, set); heatPlan.append(row);
      const short = cameras.filter(c => c.online && c.thermal?.projection?.lasts_show === false);
      const known = cameras.filter(c => c.online && ['learned', 'trend'].includes(c.thermal?.projection?.method));
      const line = node('p', short.length ? `Heat outlook: ${short.map(c => `${c.name} reaches its limit in ${about(c.thermal.projection.minutes_to_stop)}`).join('; ')}. Give ${short.length === 1 ? 'it' : 'them'} a lighter load, more airflow, or a planned rest.`
        : known.length ? `Heat outlook: every camera with a projection is expected to last a ${show_minutes}-minute show at its present load.` : 'Heat outlook: projections appear after a few minutes of readings.');
      if (short.length) line.className = 'recording-warning'; heatPlan.append(line);
    });
    // The programme: its pictures, a line on what is on air, and the row of splits, tracking and zoom. Recording, the stream
    // and who chooses the shots are in the bar along the top of every page (nav.js drawBar); what is read now and then is in Details.
    const named = identifier => cameras.find(c => c.id === identifier)?.name || identifier;
    const direct = async body => { try { await api('/api/director', { method: 'POST', body: JSON.stringify(body) }); } catch (error) { concert.fail(error); } refresh(); settle(); };
    const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
    const nowSeconds = Date.now() / 1000;
    if (director && part === '/') showMonitor(concert.counted(cameras).sort((one, other) => one.slot - other.slot), director, concert.programme(director), named, direct);
    await paint(document.querySelector('#show-line'), director, async line => {
      const said = concert.programme(director), cut = director.cuts[director.cuts.length - 1];
      // Why it is on air: what the last cut was made for, when that is still the shot.
      const same = cut && (cut.pair ? !!director.pair && [...cut.pair].sort().join() === [...director.pair].sort().join() : !director.pair && (cut.camera_id ? cut.camera_id === director.on_air : cut.scene === director.scene));
      const why = director.holding?.reason || (same ? `${cut.reason}${cut.by === 'ai' && !/\bmodel\b/.test(cut.reason || '') ? ', chosen by the model' : ''}` : '');
      const air = node('p', ''); air.className = `on-air-line${director.problem || said.blank ? ' recording-warning' : ''}`;
      if (director.problem) air.append(node('strong', `Programme control is not working: ${director.problem}`));
      else {
        air.append(node('strong', `${said.word}: ${director.pair ? `split screen, ${listed(director.pair.map(named))}` : director.on_air ? named(director.on_air) : director.scene ? `scene “${director.scene}”` : 'unknown'}${said.suffix}`));
        if (director.since) air.append(node('span', `for ${clock(Math.max(0, nowSeconds - director.since))}`));
        const held = concert.held(director), coming = director.planned ? director.planned.pair || [director.planned.camera_id] : [];
        const next = held ? held : coming.length ? `next: ${listed(coming.map(named))}`
          : !director.enabled ? '' : concert.shots(director) !== 'ai' && director.next_cut_at ? `next cut in about ${Math.max(0, Math.round(director.next_cut_at - nowSeconds))} s` : director.usable.length < 2 ? 'fewer than two usable cameras, so nothing to cut to' : '';
        if (next) air.append(node('span', next));
        if (why) { const reason = node('span', why); reason.className = 'why'; reason.title = why; air.append(reason); }
      }
      line.append(air);
      const aiNow = concert.aiState(director);
      if (aiNow?.nudge) {
        // The show is going out and the AI could be choosing it: asked once a show, until it is switched on or told not this show.
        const nudge = node('p', `The AI could be choosing the shots now: ${director.nudge.join('; ')}.`); nudge.className = 'recording-warning ai-nudge';
        const on = node('button', 'Switch to AI'); on.className = 'primary'; on.onclick = () => direct({ mode: 'ai' });
        const quiet = node('button', 'Not this show'); quiet.title = 'Stop asking until the programme stops recording and streaming'; quiet.onclick = () => direct({ nudge: 'quiet' });
        nudge.append(on, quiet); line.append(nudge);
      }
      // One row: the splits there are, one of your own, and tracking and the zoom for every camera at once (autoswitch.py;
      // each camera's own switches are on its card).
      const row = node('div', ''), splits = node('div', ''); row.className = 'show-row'; splits.className = 'show-splits'; splits.setAttribute('role', 'group'); splits.setAttribute('aria-label', 'Split screens');
      for (const scene of Object.keys(director.splits || {})) {
        const members = director.splits[scene], usable = members.every(identifier => director.usable.includes(identifier)), live = director.scene === scene;
        const button = node('button', members.map(named).join(' + ')); button.disabled = !usable && !live;
        button.setAttribute('aria-pressed', String(live)); if (live) { button.className = 'on-air-now'; button.setAttribute('aria-disabled', 'true'); }
        button.title = live ? 'On air now' : usable ? `Show ${listed(members.map(named))} side by side` : 'One of these cameras is not usable right now';
        button.onclick = live ? null : () => direct({ take: scene }); splits.append(button);
      }
      // A split of your own, of two to nine cameras: pressed in their order on screen (left to right, then down), and
      // made in OBS the first time it is shown (scenes.py make_split).
      const pickable = cameras.filter(c => director.usable.includes(c.id));
      splitPick = splitPick.filter(id => pickable.some(c => c.id === id));
      const build = node('button', 'Build a split'), building = splitOpen && pickable.length >= 2; build.disabled = pickable.length < 2;
      build.setAttribute('aria-expanded', String(building)); build.setAttribute('aria-controls', 'split-build');
      build.title = pickable.length < 2 ? 'It takes two cameras with a picture' : `Put two to ${MOST_SPLIT} cameras of your choice on air together`;
      build.onclick = () => { splitOpen = !building; if (building) splitPick = []; refresh(); };
      if (splits.childElementCount) row.append(node('span', 'Splits'), splits);
      row.append(build);
      if (auto) row.append(autoSwitches(auto, null, cameras));
      line.append(row);
      if (building) {
        const buildRow = node('div', ''); buildRow.className = 'split-build'; buildRow.id = 'split-build'; buildRow.setAttribute('role', 'group'); buildRow.setAttribute('aria-label', 'Cameras for the split');
        for (const camera of pickable) {
          const at = splitPick.indexOf(camera.id), button = node('button', at >= 0 ? `${at + 1}. ${camera.name}` : camera.name);
          button.setAttribute('aria-pressed', String(at >= 0));
          button.disabled = at < 0 && splitPick.length >= MOST_SPLIT;
          button.title = at >= 0 ? 'Picked: press again to take it out' : 'Add to the split, after those already picked';
          button.onclick = () => { splitPick = at >= 0 ? splitPick.filter(id => id !== camera.id) : [...splitPick, camera.id]; refresh(); };
          buildRow.append(button);
        }
        if (splitPick.length) {
          const show = node('button', `Show split of ${splitPick.length}`); show.disabled = splitPick.length < 2; show.className = 'primary';
          show.title = splitPick.length < 2 ? 'Pick at least two cameras' : `Put ${listed(splitPick.map(named))} on air together, in that order`;
          show.onclick = () => { const members = splitPick; splitPick = []; splitOpen = false; direct({ split: members }); };
          const clear = node('button', 'Clear'); clear.onclick = () => { splitPick = []; refresh(); };
          buildRow.append(show, clear);
        }
        buildRow.append(node('small', splitPick.length ? 'Laid out in the order picked: 2 side by side, 3 in columns, 4 as two over two, then rows of three.' : `Press up to ${MOST_SPLIT} cameras in order, then Show.`));
        line.append(buildRow);
      }
      const recording = director.recording;
      if (recording && words().step && !director.recipe) {        // with a recipe loaded, its own Next step does this (recipe.js)
        // A step of the recipe, marked as it begins: "Step N: <text>" in the cut log, and markers in the edit (also the S key).
        const next = (recording.step_count || 0) + 1, mark = node('button', `Mark ${words().step} ${next}`); mark.id = 'mark-step'; mark.title = 'Shortcut: S';
        mark.onclick = async () => {
          const got = await concert.ask({ title: `Step ${next}`, fields: [{ name: 'text', label: 'What this step is (for example: fold in the flour)' }], ok: 'Mark it' });
          if (got) direct({ step: (got.text || '').trim().slice(0, 120) });
        };
        const steps = (recording.steps || []).map(step => `${step.number}: ${step.text || '—'} at ${clock(step.offset_seconds)}`).join(' · ');
        const stepRow = node('p', ''); stepRow.append(mark, node('span', steps ? ` Marked: ${steps}` : ' Mark each step as it begins: the editor finds it in the cut log and as markers beside the camera files.')); line.append(stepRow);
      }
    });
    // Details: what is read now and then in a show, not acted on. What warns in it is counted on its heading.
    await paint(document.querySelector('#program-details'), director, async program => {
      const recording = director.recording, last = director.finished[director.finished.length - 1];
      const recordRow = node('p', recording ? `Recording: ${clock(recording.seconds)} · ${(recording.bytes / 1048576).toFixed(0)} MiB · ${recording.cuts} shot${recording.cuts === 1 ? '' : 's'} logged`
        : director.recorder === 'engine' || !concert.obsOn() ? `Record show saves the programme engine’s programme into ${director.folder}${withObs(' (OBS stays idle)')}` : `Record show saves what OBS is showing into ${director.folder}`);
      if (recording) recordRow.className = 'activity running'; program.append(recordRow);
      if (last) {
        const line = node('p', last.ok ? `Last recording: ${last.file} · ${clock(last.seconds)} · ${(last.bytes / 1048576).toFixed(0)} MiB · ${last.video}${last.audio ? ` + ${last.audio} sound` : ' · NO SOUND TRACK'} · ${last.cuts} shot${last.cuts === 1 ? '' : 's'} in its cut log` : `Last recording has a problem: ${last.detail} (${last.file})`); line.className = last.ok && last.audio ? 'activity done' : 'recording-warning'; program.append(line);
        // Each camera's own file of a recording, and the edit of them, are with the recordings.
        const more = node('p', ''), link = document.createElement('a'); link.href = concert.at('/recordings'); link.textContent = `Programme recordings${last.camera_files ? ', with each camera’s own file and the edit (EDL)' : ''} →`; more.append(link); program.append(more);
      }
      // The outgoing stream: OBS's own, to whatever service is set up in OBS, or while the programme comes from the
      // programme engine, the engine's (concert.streamWords).
      const stream = concert.streamWords(director), streamRow = node('p', stream.live ? `${stream.line.trim()} for ${clock(stream.seconds)}${stream.reconnecting ? ' · RECONNECTING' : ''}` : `${stream.line.trim()}.`);
      if (stream.live) streamRow.className = stream.reconnecting ? 'recording-warning' : 'activity running'; program.append(streamRow);
      // A shot held a long while, said plainly with the director's reason.
      if (director.holding) {
        const h = director.holding, minutes = Math.floor(h.seconds / 60), seconds = h.seconds % 60;
        const line = node('p', `Holding ${h.camera_id ? named(h.camera_id) : `“${h.scene}”`} for ${minutes ? `${minutes} min ` : ''}${seconds} s${h.reason ? `: ${h.reason}` : ''}.${director.max_stay_seconds ? '' : ' Set “move on after at most” on the Director page to limit this.'}`);
        line.className = 'recording-warning'; program.append(line);
      }
      const cut = director.cuts[director.cuts.length - 1];
      if (cut) program.append(node('p', `Last cut ${new Date(cut.at * 1000).toLocaleTimeString()}, ${cut.pair ? `split of ${listed(cut.pair.map(named))}` : cut.camera_id ? named(cut.camera_id) : `scene “${cut.scene}”`}: ${cut.reason}${cut.by === 'ai' && !/\bmodel\b/.test(cut.reason || '') ? ', chosen by the model' : ''}.`));
      const held = (director.stays || [])[(director.stays || []).length - 1];
      if (held && (!cut || held.at > cut.at)) program.append(node('p', `Last look ${new Date(held.at * 1000).toLocaleTimeString()}: ${held.reason}.`));
      if (concert.shots(director) === 'ai' && director.looked) {
        // Look-ahead, camera by camera: whose pictures the model is seeing early, and for any that are not, since when and why.
        const phoneless = id => cameras.find(c => c.id === id)?.kind === 'network';       // a network camera is only ever seen through OBS
        const watch = (director.lookahead || []).filter(w => !phoneless(w.camera_id)), behind = watch.filter(w => !w.ahead), ahead = watch.length - behind.length;
        const line = node('small', !watch.length ? 'Look-ahead: no camera is being looked at yet.'
          : `Look-ahead: ${ahead} of ${watch.length} cameras seen from their own phones${ahead ? `, about ${Math.max(0, director.looked.ahead_seconds).toFixed(1)} s before ${withObs('OBS', 'the programme')} shows that moment` : ''}${director.planned ? ` · a cut to ${director.planned.pair ? director.planned.pair.map(named).join(' + ') : named(director.planned.camera_id)} is due in ${Math.max(0, director.planned.at - nowSeconds).toFixed(1)} s` : ''}.`);
        program.append(line);
        for (const w of behind) {
          const note = node(w.warn ? 'p' : 'small', `${named(w.camera_id)} is ${withObs('being seen through OBS, not ahead,', 'not being seen ahead')} for ${w.seconds < 90 ? `${Math.round(w.seconds)} s` : `${Math.round(w.seconds / 60)} min`}: ${w.reason}. Cuts to it are made as its picture arrives, so they land a little late.`);
          if (w.warn) note.className = 'recording-warning';
          program.append(note);
        }
        // The model's pace against OBS's late frames (modelpace.py): what is seen of the two on one graphics chip, and what is done.
        const pace = director.pace;
        if (pace && pace.eased) {
          const eased = node('p', `${pace.said || `${withObs('OBS', 'The programme engine')} drew frames late while the model worked`}. The model now rests ${pace.rest_per_second_of_work} s for each second it works, so the AI looks less often${pace.at_most ? '; that is the longest rest allowed (director_ai_ease_most_rest)' : ''}.`);
          eased.className = 'recording-warning'; program.append(eased);
        } else if (pace && pace.pressing && pace.said) {
          const pressing = node('p', `${pace.said}. The model is not rested for it (director_ai_ease_for_obs is off).`);
          pressing.className = 'recording-warning'; program.append(pressing);
        } else if (pace && pace.no_help && pace.said) program.append(node('small', `${pace.said}: resting the model would not help, so it is not rested.`));
        else if (pace && pace.rest_seconds > 0) program.append(node('small', `The model rests ${pace.rest_seconds} s after each question (director_ai_rest_seconds).`));
        // An empty room: said whatever else is said of the model's pace, as is its last waking.
        const room = pace && pace.empty_room;
        if (room && room.empty) program.append(node('small', `The room is empty: every camera rated 0 for ${clock(room.nobody_for_seconds || 0)}, so the model is asked only every ${room.every_seconds} s and the shots go round without it.`));
        else if (room && room.woke && nowSeconds - room.woke.at < 60) program.append(node('small', `The room woke ${Math.round(nowSeconds - room.woke.at)} s ago (${room.woke.why}): the model is asked at full pace again.`));
      }
      // The bar's shot switch, in words: each of its choices, the one in use marked, and what stops the AI.
      const shots = concert.shots(director), memory = director.model_keeper?.local && director.model_keeper.frees
        ? director.model_keeper.state === 'stopped' ? ' The model is stopped and its graphics memory is free: switching to AI loads it again, which takes up to 90 s.'
        : director.model_keeper.stops_in != null ? ` The model stops in about ${Math.max(1, Math.ceil(director.model_keeper.stops_in / 60))} min to free its graphics memory, unless the AI is switched on again.` : '' : '';
      program.append(node('h3', 'Who chooses the shots'));
      const modes = node('ul', ''); modes.className = 'shot-modes';
      for (const [value, word, about] of [['hand', 'By hand', 'The shot changes only when someone cuts: a picture above, the Stage map, a key or a called-out shot. The model is not asked.'],
        ['rules', 'Rules', `Cut automatically every ${director.min_shot_seconds}–${director.max_shot_seconds} s without the model: timed rotation, whoever is talking, and the safety rules. The model is not asked.`],
        ['ai', 'AI', `Only the model changes the shot: a camera stays on air for as long as it is rated best${director.max_stay_seconds ? `, up to ${director.max_stay_seconds} s` : ''}. The rules keep a camera with no picture off air, and choose while the model is slow or loading.`]]) {
        if (value === 'ai' && (!director.ai_tier || director.ai_tier === 'none')) continue;       // No AI: the bar has no such choice
        const item = node('li', ''); item.append(node('strong', `${word}${value === shots ? ' (now)' : ''}: `), node('span', about + (value === shots && value !== 'ai' ? memory : '') + (value === 'ai' && director.ai_why_not ? ` The AI cannot choose yet: ${director.ai_why_not}.` : ''))); modes.append(item);
      }
      program.append(modes);
      const warns = program.querySelectorAll('.recording-warning').length;
      foldSaid('#show-details', warns ? `${warns} thing${warns === 1 ? '' : 's'} to look at` : 'last recording, last cut, look-ahead', !!warns);
    });
    // How the shots are chosen: the Director page.
    const settings = document.querySelector('#director-settings');
    if (part === '/director') document.querySelector('#ai-fold').hidden = role !== 'admin';       // its panel is the administrator's (ai.js)
    await paint([settings, document.querySelector('#looks-settings'), document.querySelector('#model-settings')], director, async (settings, looks, modelled) => {
      settings.replaceChildren(node('h2', 'How shots are chosen'));
      const post = body => api('/api/director', { method: 'POST', body: JSON.stringify(body) });
      // A list or a tick box, saved as it is chosen, in the row it is put in.
      const row = (into, key, label) => { const made = settingRow(label, key); into.append(made); return made; };
      const chosen = (key, body) => saveSetting(key, () => post(body));
      // At No AI (AI assistance, ai.py) there is no model: what needs one is left off, and the page says so.
      const aiOff = director.ai_tier === 'none';
      const number = (value, min, max, label) => { const field = document.createElement('input'); field.type = 'number'; field.min = min; field.max = max; field.step = 'any'; field.value = value; if (label) field.setAttribute('aria-label', label); return field; };
      const lengths = node('label', 'Shot length, seconds: shortest '), shortest = number(director.min_shot_seconds, 2, 600, 'Shortest shot, seconds'), longest = number(director.max_shot_seconds, 2, 600, 'Longest shot, seconds');
      savedTyped('shot_lengths', [shortest, longest], ([least, most]) => post({ min_shot_seconds: Number(least), max_shot_seconds: Number(most) }), { check: ([least, most]) => Number(least) > Number(most) ? 'the shortest shot cannot be longer than the longest.' : '' });
      lengths.append(shortest, node('span', ' longest '), longest); row(settings, 'shot_lengths', lengths);
      // With the model choosing, the longest length above does not apply: this does.
      if (!aiOff) {
        const stayRow = node('label', 'With the model choosing, move on after at most '), stay = number(director.max_stay_seconds || 0, 0, 600, 'Longest shot with the model, seconds');
        savedTyped('max_stay_seconds', [stay], ([most]) => post({ max_stay_seconds: Number(most) }));
        stayRow.append(stay, node('span', ' s ')); row(settings, 'max_stay_seconds', stayRow);
        settings.append(node('small', director.max_stay_seconds ? 'Then it cuts to the best other camera with a picture, unless the shot on air is the only one the model rates worth showing.' : '0: it stays on a shot until the model rates another clearly better, however long that takes.'));
      }
      const fallback = node('label', 'Default shot, used when the model is not answering or the camera on air loses its picture ');
      const pick = document.createElement('select');
      for (const [value, text] of [['', 'none: stay on the current shot'], ...(director.scenes || []).map(scene => [scene, scene])]) { const option = document.createElement('option'); option.value = value; option.textContent = text; option.selected = (director.default_shot || '') === value; pick.append(option); }
      pick.onchange = () => chosen('default_shot', { default_shot: pick.value || null });
      fallback.append(pick); row(settings, 'default_shot', fallback);
      if (director.default_shot && !(director.scenes || []).includes(director.default_shot)) { const gone = node('p', `The default shot “${director.default_shot}” is not a scene${withObs(' in OBS')} any more, so there is no fallback.`); gone.className = 'recording-warning'; settings.append(gone); }
      // Favoured split screens: taken by the director whenever both cameras are worth showing (director.py favoured_pair).
      const pairs = [], seenPairs = new Set();
      for (const members of Object.values(director.splits || {})) { if (members.length !== 2) continue; const key = [...members].sort().join('|'); if (!seenPairs.has(key)) { seenPairs.add(key); pairs.push([...members]); } }
      const favoured = new Set((director.favoured_splits || []).map(pair => [...pair].sort().join('|')));
      if (pairs.length) {
        const box = document.createElement('fieldset'); box.className = 'favoured-splits';
        box.append(node('legend', 'Favoured split screens'));
        for (const pair of pairs) {
          const key = [...pair].sort().join('|'), line = node('label', ''), tick = document.createElement('input'); tick.type = 'checkbox'; tick.checked = favoured.has(key);
          tick.onchange = () => { const next = new Set(favoured); if (tick.checked) next.add(key); else next.delete(key); chosen(`favoured:${key}`, { favoured_splits: [...next].map(k => k.split('|')) }); };
          line.append(tick, node('span', ` ${pair.map(named).join(' and ')} side by side`)); row(box, `favoured:${key}`, line);
        }
        box.append(node('small', `With the model choosing, a ticked pair goes on air whenever both cameras show someone and no other camera is clearly better, without waiting for the model to ask. It stays a shot’s length at most (${director.max_shot_seconds || 18} s) unless the model wants it longer, then rests for 30 s.`));
        looks.append(box);
      }
      // The model's, down to who is talking: left off at No AI.
      if (!aiOff) {
      const zoom = node('label', ''); const zoomBox = document.createElement('input'); zoomBox.type = 'checkbox'; zoomBox.checked = director.zoom; zoomBox.disabled = !!director.ai_why_not;      // set before the show: it works while the switch is at AI
      zoomBox.onchange = () => chosen('zoom', { zoom: zoomBox.checked });
      zoom.append(zoomBox, node('span', ` Let the model zoom in on the performer${director.zoom && director.zoomed > 1 ? ` · on air at ${director.zoomed}×${director.on_air && director.lenses?.[director.on_air]?.lens?.startsWith('telephoto') ? ' through the telephoto' : ''}` : ''}`)); row(settings, 'zoom', zoom);
      // How far it may go: never fewer than this many rows of the camera's real picture, so the picture stays sharp.
      const least = Number(director.zoom_least_height) || 720;
      const leastRow = node('label', 'A zoom never shows less than ');
      const leastPick = document.createElement('select'); leastPick.disabled = !director.zoom; leastPick.setAttribute('aria-label', 'Least of the camera’s picture a zoom shows');
      for (const rows of [720, 1080, 1440]) { const option = document.createElement('option'); option.value = rows; option.textContent = `${rows}p`; option.selected = rows === least; leastPick.append(option); }
      leastPick.onchange = () => chosen('zoom_least_height', { zoom_least_height: Number(leastPick.value) });
      // What that allows from each size of camera (at most 3×; a zoom of less than about 1.1× is not made at all).
      const reach = rows => { const times = Math.min(3, (rows - Math.ceil(rows * 16 / 1080) - 2) / least);      // less the timing strip, as framing() does
        return times < 1.12 ? `none from ${rows === 2160 ? '4K' : `${rows}p`}` : `up to ${+times.toFixed(2)}× from ${rows === 2160 ? 'a 4K camera' : `${rows}p`}`; };
      leastRow.append(leastPick, node('span', ` of the camera’s real picture: ${[2160, 1440, 1080].map(reach).join(', ')}. Higher keeps the picture sharper and zooms less.`));
      row(looks, 'zoom_least_height', leastRow);
      const focus = node('label', 'Zoom in on ');
      const focusPick = document.createElement('select'); focusPick.disabled = !director.zoom;
      for (const [value, text] of [['person', 'the whole person (zooms least)'], ['waist', 'head to waist'], ['chest', 'head and chest'], ['face', 'the face (zooms most)'], ['chest_only', 'the chest'], ['hips', 'the waist and hips'], ['hands', 'the hands'], ['face_hands', 'the face and hands together']]) { const option = document.createElement('option'); option.value = value; option.textContent = text; option.selected = (director.zoom_focus || 'person') === value; focusPick.append(option); }
      focusPick.onchange = () => chosen('zoom_focus', { zoom_focus: focusPick.value });
      focus.append(focusPick); row(settings, 'zoom_focus', focus);
      // A list of numbers to choose from, with the one set now among them even when it is not one of the usual.
      const picker = (label, values, now, said, act) => {
        const pick = document.createElement('select'); pick.setAttribute('aria-label', label);
        for (const v of [...new Set([...values, ...(now == null ? [] : [Number(now)])])].sort((a, b) => a - b)) { const option = document.createElement('option'); option.value = v; option.textContent = said(v); option.selected = v === Number(now); pick.append(option); }
        pick.onchange = () => act(Number(pick.value)); return pick;
      };
      // The model and OBS share one graphics chip (modelpace.py): rest the model while OBS draws frames late because of it.
      if (director.pace && director.pace.watching && director.ai_tier !== 'none') {
        const pace = director.pace, paceRow = node('label', ''), paceBox = document.createElement('input'); paceBox.type = 'checkbox'; paceBox.checked = pace.easing;
        paceBox.onchange = () => chosen('ease_for_obs', { ease_for_obs: paceBox.checked });
        const resting = pace.eased ? ` · resting ${pace.rest_per_second_of_work} s for each second it works${pace.at_most ? ' (the most allowed)' : ''}` : '';
        paceRow.append(paceBox, node('span', ` Rest the model while ${withObs('OBS', 'the programme engine')} draws frames late because of it${pace.said ? ` · ${pace.said}` : ''}${resting}`)); row(modelled, 'ease_for_obs', paceRow);
        // How far the easing may go: the share of frames the model's work may make late, and the longest rest.
        const limits = node('label', 'Allow ');
        const allowPick = picker('Share of frames the model may make late', [0.5, 1, 2, 5], pace.allowed_percent, v => `${v}%`, v => chosen('ease_limits', { ease_late_percent: v }));
        const mostPick = picker('Longest rest for each second of work', [1, 2, 3, 4, 6], pace.most_rest, v => `${v} s`, v => chosen('ease_limits', { ease_most_rest: v }));
        allowPick.disabled = mostPick.disabled = !pace.easing;
        limits.append(allowPick, node('span', ' of frames late from the model’s work, resting it at most '), mostPick, node('span', ' for each second it works.')); row(modelled, 'ease_limits', limits);
      }
      // The model's pace by hand (modelpace.py): a rest after every answer whatever OBS or the engine is drawing, the two
      // kinds of question taking turns, and the width of the pictures it is shown (smaller is fewer tokens, less of the chip).
      if (director.pace && director.ai_tier !== 'none') {
        const pace = director.pace;
        const restRow = node('label', 'Rest the model ');
        restRow.append(picker('Rest after each answer', [0, 0.5, 1, 1.5, 2, 3, 5], pace.rest_seconds, v => v ? `${v} s` : 'not at all', v => chosen('ai_rest_seconds', { ai_rest_seconds: v })),
          node('span', ' after each answer, whatever the programme is drawing (each question takes about a second or two).')); row(modelled, 'ai_rest_seconds', restRow);
        const turnsRow = node('label', ''), turnsBox = document.createElement('input'); turnsBox.type = 'checkbox'; turnsBox.checked = pace.one_at_a_time;
        turnsBox.onchange = () => chosen('ai_one_at_a_time', { ai_one_at_a_time: turnsBox.checked });
        turnsRow.append(turnsBox, node('span', ' Ask the model one thing at a time (shot ratings and zooms take turns; always so while it rests)')); row(modelled, 'ai_one_at_a_time', turnsRow);
        const widthRow = node('label', 'Show the model pictures ');
        widthRow.append(picker('Width of the pictures the model is shown', [320, 384, 448, 512, 640], pace.frame_width, v => `${v} wide`, v => chosen('ai_frame_width', { ai_frame_width: v })),
          node('span', ': smaller is quicker and lighter on the graphics chip, but the model sees less.')); row(modelled, 'ai_frame_width', widthRow);
        // An empty room (director.py stage_quiet): every camera rated 0 for a while, and the model is asked only now and then.
        const empty = pace.empty_room;
        if (empty) {
          const emptyRow = node('label', 'When every camera has been rated 0 for ');
          emptyRow.append(picker('How long every camera is rated 0 before the room is taken as empty', [0, 30, 60, 120, 300], empty.after_seconds, v => v ? (v < 120 ? `${v} s` : `${v / 60} min`) : 'off: always full pace', v => chosen('ai_empty_after_seconds', { ai_empty_after_seconds: v })),
            node('span', ', ask the model only every '),
            picker('Seconds between two ratings in an empty room', [8, 10, 12, 15, 20, 30], empty.every_seconds, v => `${v} s`, v => chosen('ai_empty_after_seconds', { ai_empty_every_seconds: v })),
            node('span', `: the shots still go round, and anything heard or seen of someone brings it back at once.${empty.empty ? ' The room is empty now.' : empty.awake_by ? ` Not empty: ${empty.awake_by}.` : ''}`));
          row(modelled, 'ai_empty_after_seconds', emptyRow);
        }
      }
      // Following the performer's eyes: the camera they look into goes on air. Scored on this computer from the phones' pictures.
      if (director.gaze) {
        const gaze = director.gaze, gazeRow = node('label', ''), gazeBox = document.createElement('input'); gazeBox.type = 'checkbox'; gazeBox.checked = gaze.enabled;
        gazeBox.onchange = () => chosen('gaze', { gaze: gazeBox.checked });
        const looked = gaze.camera ? ` · looking at ${named(gaze.camera)}` : gaze.enabled && gaze.minutes != null ? ' · not looking at any camera: the other choices apply' : '';
        gazeRow.append(gazeBox, node('span', ` Cut to the camera the performer is looking at${gaze.enabled && gaze.problem ? ` · not working: ${gaze.problem}` : looked}`)); row(looks, 'gaze', gazeRow);
        const holdRow = node('label', 'Keep a shot the eyes chose at least ');
        const hold = number(director.gaze_min_hold_seconds, 0.5, 60, 'Least time on air for a shot chosen by gaze, seconds'); hold.disabled = !gaze.enabled;
        savedTyped('gaze_min_hold_seconds', [hold], ([least]) => post({ gaze_min_hold_seconds: Number(least) }));
        holdRow.append(hold, node('span', ' s, so a glance does not cut ')); row(looks, 'gaze_min_hold_seconds', holdRow);
        // A look into a camera ends the hold on a chosen shot: the host brings the camera back to them with no call.
        const overRow = node('label', 'A new look into a camera ends the hold '), over = document.createElement('select'); over.disabled = !gaze.enabled;
        for (const [value, text] of [['off', 'never: a chosen shot is held its full time'], ['calls', 'after a called-out shot (“cut to the stove”)'], ['all', 'after any chosen shot, called or by hand']]) { const o = node('option', text); o.value = value; o.selected = (director.gaze_overrides || 'off') === value; over.append(o); }
        over.onchange = () => chosen('gaze_overrides', { gaze_overrides: over.value });
        overRow.append(over); row(looks, 'gaze_overrides', overRow);
        looks.append(node('small', 'Only a look that begins after the shot was chosen counts, so looking into the camera while calling a shot does not undo the call. By default after called-out shots in Cooking and Creator Studio, never elsewhere.'));
        if (gaze.enabled && gaze.minutes != null) {
          // How well the cut follows the eyes, over the last few minutes.
          const value = (v, unit, digits = 1) => v == null ? '–' : `${Number(v).toFixed(digits)}${unit}`;
          const scores = Object.entries(gaze.scores || {}).map(([id, s]) => `${named(id)} ${s.face ? Math.round(s.score * 100) + '%' : 'no face'}`).join(', ');
          looks.append(node('small', `Over the last ${gaze.minutes} min: a look every ${value(gaze.every_seconds, ' s', 2)} (each takes ${value(gaze.look_seconds, ' s', 2)}, scoring ${value(gaze.score_ms, ' ms')} a picture) · `
            + `look to cut ${value(gaze.react_seconds, ' s', 2)}${gaze.after_shown_seconds != null ? ` (${value(gaze.after_shown_seconds, ' s', 2)} after the programme showed the look)` : ''} · `
            + `${value(gaze.switches_per_minute, '', 2)} cuts a minute, the eyes moved to another camera ${value(gaze.changes_per_minute, '', 2)} times a minute, ${gaze.held_back} held back as glances · `
            + `looking at a camera ${gaze.looking_share == null ? '–' : Math.round(gaze.looking_share * 100) + '%'} of the time${scores ? ` · now: ${scores}` : ''}`));
        }
      }
      const crowd = node('label', `${capital(words().crowd)} camera `);
      const crowdPick = document.createElement('select');
      for (const [value, text] of [['', 'none'], ...cameras.map(c => [c.id, c.name])]) { const option = document.createElement('option'); option.value = value; option.textContent = text; option.selected = (director.crowd_camera || '') === value; crowdPick.append(option); }
      crowdPick.onchange = () => chosen('crowd_camera', { crowd_camera: crowdPick.value || null });
      const every = number(director.crowd_every_seconds, 5, 3600, 'At most every, seconds'), most = number(director.crowd_max_seconds, 2, 120, 'For up to, seconds');
      savedTyped('crowd_times', [every, most], ([apart, long]) => post({ crowd_every_seconds: Number(apart), crowd_max_seconds: Number(long) }));
      crowd.append(crowdPick); row(settings, 'crowd_camera', crowd);
      const crowdTimes = node('label', `Shown only when the ${words().crowd} is lively and ${director.event_mode?.speaking ? 'nobody is clearly the one to watch' : 'the stage is quiet'}, at most every `);
      crowdTimes.append(every, node('span', ' s, for up to '), most, node('span', ' s ')); row(settings, 'crowd_times', crowdTimes);
      if (director.sound) {
        const sound = node('label', ''), soundBox = document.createElement('input'); soundBox.type = 'checkbox'; soundBox.checked = director.sound.enabled;
        soundBox.onchange = () => chosen('audio_cues', { audio_cues: soundBox.checked });
        const heard = Object.entries(director.sound.heard || {}).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([key, level]) => `${(director.instruments || []).find(i => i[0] === key)?.[1] || key} ${Math.round(level * 100)}%`);
        sound.append(soundBox, node('span', ` ${words().listen ? words().listen : director.event_mode?.music === false ? `Listen to the room: laughter and applause favour the ${words().crowd} camera` : director.event_mode?.mode && director.event_mode.mode !== 'concert' ? 'Listen for which instrument or voice is to the fore, and favour its camera' : 'Listen for which instrument is to the fore, and favour its camera'}${director.sound.enabled || director.sound.desk?.leads ? (director.sound.enabled && director.sound.problem && !director.sound.desk?.leads ? ` · not listening: ${director.sound.problem}` : heard.length ? ` · hearing ${heard.join(', ')}` : ' · nothing clearly to the fore') : ''}${director.sound.solo ? ` · SOLO: ${(director.instruments || []).find(i => i[0] === director.sound.solo.instrument)?.[1] || director.sound.solo.instrument} for ${Math.round(director.sound.solo.seconds)} s` : ''}`)); row(looks, 'audio_cues', sound).dataset.fix = 'listening';
        // The mixing desk's channels whose roles were confirmed at sound check (deskfore.py): each one's own level says how
        // strongly its instrument plays, in place of the guess from the mixed sound. Shown once any channel carries one.
        const desk = director.sound.desk, carried = Object.entries(desk?.names || {});
        if (desk && (carried.length || desk.on === false)) {
          const line = node('label', ''), box = document.createElement('input'); box.type = 'checkbox'; box.checked = desk.on !== false;
          box.onchange = () => chosen('audio_cues_from_desk', { audio_cues_from_desk: box.checked });
          const named = key => (director.instruments || []).find(i => i[0] === key)?.[1] || key;
          const state = desk.on === false ? '' : desk.leads ? ' · following the desk now' : ' · the desk is not being heard (Sound › Mixing desk)';
          const waiting = desk.leads && desk.waiting?.length ? ` · channel${desk.waiting.length === 1 ? '' : 's'} ${desk.waiting.join(', ')} not heard playing yet` : '';
          line.append(box, node('span', ` Hear each instrument from its own channel on the mixing desk, as confirmed at sound check${carried.length ? `: ${carried.map(([key, who]) => `${named(key)} ← ${who}`).join('; ')}` : ''}${state}${waiting}`));
          row(looks, 'audio_cues_from_desk', line);
          // A camera linked to some of an instrument's channels follows those only (two guitarists, each their own camera).
          const own = Object.entries(desk.own_names || {}).map(([id, keys]) => `${cameras.find(c => c.id === id)?.name || id} ← ${Object.entries(keys).map(([key, who]) => `${named(key)}: ${who}`).join('; ')}`);
          looks.append(node('small', own.length ? `Each its own: ${own.join(' · ')}. Only the camera whose channels play out takes the solo.`
            : 'Two players of one instrument (two guitarists)? Which camera shows whose channel is worked out by watching each picture move as each channel plays (Sound › Mixing desk); until then both cameras follow both.'));
        }
        // Not listening for want of something installable: the AI assistance panel has the steps, with buttons or commands.
        if (director.sound.enabled && director.sound.problem && role === 'admin') {
          const fix = node('button', 'Set up listening…');
          fix.onclick = () => { document.querySelector('#ai-setup').querySelectorAll('details').forEach(d => { d.open = true; }); concert.reveal('#ai-setup'); };
          looks.append(fix);
        }
      }
      } else settings.append(node('p', `AI assistance is off (No AI): shots are chosen by hand, on the Live page or by timed rotation, and the safety rules still cut away from a camera that breaks. The model, zoom, listening and following the performer’s eyes come with Standard or Plus AI${role === 'admin' ? ': see AI set-up below' : ''}.`));
      if (director.talk && director.event_mode?.speaking) {
        // Who is talking, from each person's own microphone on a mixer (talk.py): the cameras are given their channel on the Cameras page.
        const talk = director.talk, line = node('label', ''), box = document.createElement('input'); box.type = 'checkbox'; box.checked = talk.switched_on;
        box.onchange = () => chosen('talk', { talk: { enabled: box.checked } });
        const who = talk.speaking?.length ? ` · talking: ${talk.speaking.map(named).join(', ')}` : talk.crosstalk ? ' · several talking at once: the wide shot' : talk.enabled && !talk.problem ? ` · nobody talking for ${Math.round(talk.silent_seconds)} s` : '';
        const why = !talk.switched_on ? '' : !talk.device ? ' · give the mixer’s sound device below' : !Object.keys(talk.mics || {}).length ? ' · give each camera its microphone’s channel on the Cameras page' : talk.problem ? ` · not listening: ${talk.problem}` : '';
        line.append(box, node('span', ` Switch to whoever is talking, from each person’s microphone on the mixer${why}${who}`)); row(looks, 'talk', line);
        const deviceRow = node('label', 'Mixer’s sound device '), device = document.createElement('input'); device.type = 'text'; device.size = 28; device.value = talk.device || ''; device.placeholder = 'for example RODECaster Pro II'; device.spellcheck = false;
        savedTyped('talk_device', [device], ([name]) => post({ talk: { device: name.trim() } }));
        deviceRow.append(device); row(looks, 'talk_device', deviceRow);
        const levels = Object.entries(talk.levels || {}).map(([channel, db]) => `${channel}: ${Math.round(db)} dB`).join(' · ');
        looks.append(node('small', `A mixer or audio interface that gives the computer each microphone on its own channel. Without one, the model rates whoever is visibly speaking${director.event_mode?.mode === 'worship' ? ', and in a service the sound of speech favours the pastor’s and readers’ cameras' : ''}.${levels ? ` Levels now: ${levels}.` : ''}`));
      }
      const turn = node('label', ''); const turnBox = document.createElement('input'); turnBox.type = 'checkbox'; turnBox.checked = director.rotate; turnBox.onchange = () => chosen('rotate', { rotate: turnBox.checked });
      turn.append(turnBox, node('span', ` With no model choosing, rotate through the cameras by the clock (${director.min_shot_seconds}–${director.max_shot_seconds} s each)`)); row(looks, 'rotate', turn);
      if (!aiOff && !director.ai_why_not && !director.cameras_told) { const untold = node('p', 'The model has not been told what any camera shows (Cameras page), so it rates them by your wishes alone and may find little worth cutting to.'); untold.className = 'recording-warning'; settings.append(untold); }
      // A vision model that advises on the next shot: any server that speaks the OpenAI chat format.
      const ai = director.ai;
      if (ai && !aiOff) {
        // Whether it chooses is the bar's shot switch (By hand, Rules, AI): one place, on every page.
        const where = concert.shots(director) === 'ai' ? `The model ${ai.model} is choosing the shots: the shot switch in the bar above is at AI. The rules still keep dead cameras off air, and take over while it is slow.`
          : ai.configured ? `The model ${ai.model} chooses the shots when the shot switch in the bar above is at AI. It is at ${concert.shots(director) === 'rules' ? 'Rules' : 'By hand'} now.` : 'Give the model server address and model name below; then the shot switch in the bar above can be put at AI.';
        modelled.prepend(node('p', where));
        const keeper = director.model_keeper;
        if (keeper?.local) {
          // The model on this computer: stopped while the AI is off, to free its graphics memory (modelkeep.py).
          const free = node('label', ''); const freeBox = document.createElement('input'); freeBox.type = 'checkbox'; freeBox.checked = keeper.frees;
          freeBox.onchange = () => chosen('free_memory', { free_memory: freeBox.checked });
          free.append(freeBox, node('span', ` Free the graphics memory while the AI is off: the model stops 5 min after the switch leaves AI, and loads again (up to 90 s) when it is put back or something else asks it${keeper.state === 'stopped' ? ' · stopped now' : keeper.state === 'starting' ? ' · loading now' : keeper.state === 'ready' ? ' · loaded now' : ''}`));
          row(modelled, 'free_memory', free);
        }
        // The model server is the administrator's (routes/director.py): anyone else reads it.
        const mine = role === 'admin';
        const field = (key, text, value, width, type = 'text') => { const input = document.createElement('input'); input.type = type; input.value = value; input.size = width; input.spellcheck = false; input.autocomplete = 'off'; input.disabled = !mine; const label = node('label', text + ' '); label.append(input); row(modelled, key, label); return input; };
        modelled.append(node('h3', 'Model server'));
        const url = field('ai_url', 'Model server address (chat completions)', ai.url, 52), model = field('ai_model', 'Model name', ai.model, 28);
        savedTyped('ai_url', [url], ([address]) => post({ ai: { url: address.trim() } }), { check: ([address]) => addressWrong(address) });
        savedTyped('ai_model', [model], ([name]) => post({ ai: { model: name.trim() } }));
        if (mine) {
          // Never shown: the manager says only that there is one. Left empty, the one it has stays.
          const secret = field('ai_key', `API key (${ai.key_set ? 'one is saved; leave empty to keep it' : 'if the server needs one'})`, '', 28, 'password'); secret.autocomplete = 'new-password';
          savedTyped('ai_key', [secret], ([typed]) => post({ ai: { key: typed } }), { secret: true });
          modelled.append(node('small', 'Each is saved on leaving the field or pressing Enter. The key goes with every question to the address above, so change the key first if the new address is someone else’s server.'));
        } else modelled.append(node('small', 'Which model server is used is for an administrator to change.'));
        // The standing brief. Wishes typed during the show go on top of it, in Scene Chat on the Show and Stage Shots pages.
        const wishes = document.createElement('textarea'); wishes.rows = 3; wishes.cols = 70; wishes.value = ai.guidance; wishes.maxLength = 2000; wishes.placeholder = `What you want favoured, in your own words: e.g. ${words().brief || 'stay on whoever is singing; wide shot between songs.'}`;
        savedTyped('ai_guidance', [wishes], ([brief]) => post({ ai: { guidance: brief } }));
        const wishRow = node('label', 'Your wishes for the shots (the standing brief) '); wishRow.append(wishes); row(settings, 'ai_guidance', wishRow);
        settings.append(node('small', 'Saved on leaving it or pressing Enter; Shift and Enter begins a new line. During the show, type wishes such as “more on the keyboards” in Scene Chat, on the Live page: they go on top of this brief.'));
        if (ai.last) { const said = node('small', ai.last.ok ? `Model’s last answer (${ai.last.ms} ms): rates ${Object.entries(ai.last.scores || {}).map(([identifier, score]) => `${named(identifier)} ${score}`).join(', ')}${ai.last.reason ? ` — ${ai.last.reason}` : ''}` : `Model’s last answer failed: ${ai.last.detail}. The rules are choosing meanwhile.`); if (!ai.last.ok) said.className = 'recording-warning'; modelled.append(said); }
        foldSaid('#model-fold', [ai.model || 'no model named yet', director.pace?.eased ? 'resting now' : director.pace?.rest_seconds ? `rests ${director.pace.rest_seconds} s after each answer` : '', ai.last && !ai.last.ok ? 'its last answer failed' : ''].filter(Boolean).join(' · '), !!ai.last && !ai.last.ok);
      } else { modelled.append(node('p', 'No AI: there is no model to set up or pace.')); foldSaid('#model-fold', 'no model: AI assistance is off'); }
      if (!aiOff) settings.append(node('small', `What each camera shows${director.event_mode?.music === false ? '' : ', and how it zooms during a solo,'} are set on the Cameras page.`));
      foldSaid('#looks-fold', [pairs.length ? `${favoured.size || 'no'} favoured split${favoured.size === 1 ? '' : 's'}` : '', !aiOff && director.gaze ? `eyes ${director.gaze.enabled ? 'followed' : 'not followed'}` : '', !aiOff && director.sound ? (director.sound.enabled ? director.sound.problem && !director.sound.desk?.leads ? 'not listening' : 'listening' : 'not listening') : '', director.rotate ? 'rotates without the model' : ''].filter(Boolean).join(' · '), !aiOff && !!director.sound?.enabled && !!director.sound.problem && !director.sound.desk?.leads);
    });
    // Keeping the feeds aligned in OBS: the switch, what it is aiming for, and what it last corrected.
    // How the phones find the manager: by its address alone, or by a name that follows it to whatever address it has.
    // An operator sees what runs a show. What only the administrator may change is left off their page altogether.
    const operator = role !== 'admin';               // a tester (users.py) sees what an operator does
    document.body.classList.toggle('operator', operator);
    const who = document.querySelector('#who') || (() => { const made = node('p', ''); made.id = 'who'; document.querySelector('header').append(made); return made; })();
    who.textContent = role === 'tester' ? 'Logged in as a tester: look at anything here; change it only while an administrator has testing allowed (System › Users) and OBS is neither recording nor streaming, or only recording a test run they confirmed.' : operator ? `Logged in as an operator${away ? ' from the camera network' : ''}: cameras, streams, recording and shots. Updating, pairing, deleting from the phones and passwords are for the administrator, at the manager PC.` : '';
    // Locations: sets of cameras and settings for different places, switching between them, and going back.
    const placesPanel = document.querySelector('#locations');
    await paint(placesPanel, !operator, async (placesPanel) => {
      let places = null; try { places = await api('/api/locations'); } catch (error) { places = null; }
      if (places) {
        const ask = async body => { try { const answer = await api('/api/locations', { method: 'POST', body: JSON.stringify(body) }); placeSaid = ''; if (answer.restarting) { placeSaid = 'Restarting the manager for the change…'; setTimeout(() => location.reload(), 7000); } else if (answer.restart_needed) placeSaid = 'Done. Restart the manager for it to take effect.'; return answer; } catch (error) { placeSaid = error.message; return null; } finally { refresh(); } };
        const when = at => at ? new Date(at * 1000).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
        placesPanel.replaceChildren(node('h2', 'Locations'), node('p', 'A location is a set of cameras with its own way of running a show: what each camera shows, the stage picture, how shots are chosen. One is in use at a time. Switching restarts the manager, and it then answers to that location’s cameras only.'));
        for (const place of places.locations) {
          const card = node('article', ''); card.className = place.active ? 'place in-use' : 'place';
          card.append(node('h3', place.active ? `${place.name} · in use` : place.name));
          card.append(node('p', `${place.cameras.length ? `${place.cameras.length} camera${place.cameras.length === 1 ? '' : 's'}: ${place.cameras.join(', ')}` : 'No cameras yet: pair some into it'}${place.answers_to ? ` · answers to ${place.answers_to}` : ''} · ${place.restore_points} restore point${place.restore_points === 1 ? '' : 's'}`));
          const row = node('div', '');
          if (!place.active) {
            const use = node('button', 'Switch to this'); use.disabled = places.connected > 0;
            use.onclick = async () => { if (await concert.sure(`Switch to “${place.name}”? The location in use is put away exactly as it is, and the manager restarts answering to ${place.cameras.length ? place.cameras.join(', ') : 'no cameras yet'}. Stop any recording first.`)) ask({ switch: place.id }); };
            row.append(use);
          }
          const rename = node('button', 'Rename'); rename.onclick = async () => { const got = await concert.ask({ title: 'Rename this location', fields: [{ name: 'name', label: 'Name', value: place.name }], ok: 'Rename' }); const name = got?.name?.trim(); if (name && name !== place.name) ask({ rename: { id: place.id, name } }); };
          row.append(rename);
          const send = node('button', 'Export…');
          send.onclick = async () => {
            const got = await concert.ask({ title: `Export “${place.name}”`, text: 'The file is encrypted with this passphrase. It holds what its cameras trust: with the passphrase it lets a PC stand in for this manager, so keep the two apart. The passphrase is not kept anywhere.',
              fields: [{ name: 'passphrase', label: 'Passphrase (12 characters or more)', type: 'password', minLength: 12 }, { name: 'again', label: 'The same passphrase again', type: 'password', minLength: 12 }], ok: 'Export' });
            if (!got) return;
            const passphrase = got.passphrase;
            if (passphrase.length < 12) { placeSaid = 'The passphrase has to be 12 characters or more; nothing was exported.'; refresh(); return; }
            if (got.again !== passphrase) { placeSaid = 'The two passphrases were not the same; nothing was exported.'; refresh(); return; }
            try { const made = await api('/api/locations/export', { method: 'POST', body: JSON.stringify({ id: place.id, passphrase }) }); const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([JSON.stringify(made, null, 1)], { type: 'application/json' })); link.download = `concert-camera-location-${place.name.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`; document.body.append(link); link.click(); link.remove(); placeSaid = `“${place.name}” exported with ${made.cameras} cameras.`; } catch (error) { placeSaid = error.message; } refresh();
          };
          row.append(send);
          if (!place.active) { const remove = node('button', 'Remove'); remove.className = 'danger'; remove.onclick = async () => { if (await concert.sure(`Remove “${place.name}” from this computer, with its ${place.cameras.length} cameras’ pairing and its restore points? Its phones would have to be paired again to be used. This cannot be undone; export it first if in doubt.`)) ask({ remove: place.id }); }; row.append(remove); }
          card.append(row); placesPanel.append(card);
        }
        if (places.connected > 0) placesPanel.append(node('small', `${places.connected} camera${places.connected === 1 ? ' is' : 's are'} connected, so the location cannot be switched now. Disarm and disconnect them, or switch when they are off.`));
        // A new one, to pair cameras into.
        const fresh = document.createElement('input'); fresh.type = 'text'; fresh.placeholder = 'Name, for example the venue'; fresh.maxLength = 60; fresh.setAttribute('aria-label', 'Name of the new location');
        const copy = document.createElement('input'); copy.type = 'checkbox'; copy.checked = true; const copyLabel = node('label', ''); copyLabel.append(copy, node('span', ' start with the settings in use now'));
        const make = node('button', 'New location'); make.onclick = async () => { if (!fresh.value.trim()) { placeSaid = 'Give the new location a name.'; refresh(); return; } const made = await ask({ create: { name: fresh.value.trim(), copy_settings: copy.checked } }); if (made) { fresh.value = ''; fresh.blur(); placeSaid = 'Made. Switch to it to pair cameras into it.'; refresh(); } };
        const makeRow = node('div', ''); makeRow.append(fresh, make, copyLabel); placesPanel.append(node('h3', 'A new location'), makeRow);
        // One from a file.
        const file = document.createElement('input'); file.type = 'file'; file.accept = '.json,application/json'; file.setAttribute('aria-label', 'A location file');
        const opening = document.createElement('input'); opening.type = 'password'; opening.autocomplete = 'off'; opening.placeholder = 'Its passphrase'; opening.setAttribute('aria-label', 'Its passphrase');
        const bring = node('button', 'Add a location from a file');
        bring.onclick = () => { const chosen = file.files[0]; if (!chosen) { placeSaid = 'Choose the location file first.'; refresh(); return; } const reader = new FileReader(); reader.onload = async () => { try { const answer = await api('/api/locations/import', { method: 'POST', body: JSON.stringify({ file: JSON.parse(reader.result), passphrase: opening.value }) }); placeSaid = `Added “${answer.brought_in.name}” with ${answer.brought_in.cameras.length} cameras. It is in the list; nothing about the location in use has changed.`; opening.value = ''; file.value = ''; opening.blur(); } catch (error) { placeSaid = error.message; } refresh(); }; reader.readAsText(chosen); };
        const bringRow = node('div', ''); bringRow.append(file, opening, bring); placesPanel.append(bringRow);
        // Going back.
        placesPanel.append(node('h3', 'Going back'), node('p', 'Restore points for the location in use. One is kept by itself before a switch, an import or a restore; make one before changing things you may want back.'));
        const label = document.createElement('input'); label.type = 'text'; label.placeholder = 'What this is, for example “Friday’s show”'; label.maxLength = 80; label.setAttribute('aria-label', 'A name for the restore point');
        const keep = node('button', 'Make a restore point'); keep.onclick = async () => { const made = await ask({ save_point: label.value }); if (made) { label.value = ''; label.blur(); placeSaid = 'Restore point made.'; refresh(); } };
        const keepRow = node('div', ''); keepRow.append(label, keep); placesPanel.append(keepRow);
        for (const point of places.restore_points.slice(0, 15)) {
          const line = node('div', ''); line.className = 'restore-point';
          line.append(node('span', `${when(point.at)} · ${point.label}${point.automatic ? ' (kept automatically)' : ''} · ${point.cameras.length} cameras, ${point.settings} settings `));
          const back = node('button', 'Restore settings'); back.onclick = async () => { if (await concert.sure(`Put the settings back to how they were at “${point.label}”? The cameras stay as they are. How things are now is kept as a restore point first.`)) ask({ restore: { point: point.id } }); };
          const all = node('button', 'Restore settings and cameras'); all.disabled = places.connected > 0;
          all.onclick = async () => { if (await concert.sure(`Go back to the settings and the cameras of “${point.label}” (${point.cameras.join(', ') || 'none'})? Cameras paired since then will no longer be let in. The manager restarts. How things are now is kept as a restore point first.`)) ask({ restore: { point: point.id, cameras_too: true } }); };
          line.append(back, all); placesPanel.append(line);
        }
        if (places.restore_points.length > 15) placesPanel.append(node('small', `…and ${places.restore_points.length - 15} older.`));
        if (placeSaid) { const line = node('p', placeSaid); line.className = /cannot|not |No |wrong|Give|Choose/.test(placeSaid) && !/^Made|^Added|^Restore point|exported/.test(placeSaid) ? 'recording-warning' : ''; placesPanel.append(line); }
      }
    });
    // Carrying this set-up to another PC, or bringing one here. Drawn once: it shows nothing that changes by itself.
    const transferPanel = document.querySelector('#transfer');
    await paint(transferPanel, !operator && !transferPanel.childElementCount, async (transferPanel) => {
      const save = (name, content) => { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([JSON.stringify(content, null, 1)], { type: 'application/json' })); link.download = name; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 10000); };
      const read = input => new Promise((resolve, reject) => { const file = input.files[0]; if (!file) { reject(new Error('Choose the file first.')); return; } if (file.size > 2000000) { reject(new Error('That file is far too large to be one of these.')); return; } const reader = new FileReader(); reader.onload = () => { try { resolve(JSON.parse(reader.result)); } catch (error) { reject(new Error('That file is not one of these: it could not be read.')); } }; reader.onerror = () => reject(new Error('The file could not be read.')); reader.readAsText(file); });
      const said = node('p', ''); const tell = (text, bad) => { said.textContent = text; said.className = bad ? 'recording-warning' : ''; };
      const stamp = new Date().toISOString().slice(0, 10);
      transferPanel.append(node('h3', 'Settings alone, as a file'));
      // Settings: nothing secret.
      transferPanel.append(node('p', 'Settings: how shots are chosen, what each camera shows, the stage picture, the look-ahead. Nothing in the file is secret.'));
      const exportSettings = node('button', 'Export settings');
      exportSettings.onclick = async () => { try { save(`mcvsaid-settings-${stamp}.json`, await api('/api/transfer/settings')); tell('Settings exported.'); } catch (error) { tell(error.message, true); } };
      const settingsFile = document.createElement('input'); settingsFile.type = 'file'; settingsFile.accept = '.json,application/json'; settingsFile.setAttribute('aria-label', 'A settings file');
      const importSettings = node('button', 'Import settings');
      importSettings.onclick = async () => { try { const file = await read(settingsFile); if (!await concert.sure('Load these settings over the ones here? The settings in the file replace this computer’s; nothing else is touched.')) return; const report = await api('/api/transfer/settings', { method: 'POST', body: JSON.stringify({ file }) }); tell(`${report.applied.length} settings loaded.${report.for_cameras_not_here.length ? ` ${report.for_cameras_not_here.length} left out because they are for cameras this location does not have.` : ''}`); settingsFile.value = ''; refresh(); } catch (error) { tell(error.message, true); } };
      const settingsRow = node('div', ''); settingsRow.append(exportSettings, settingsFile, importSettings); transferPanel.append(settingsRow);
      transferPanel.append(node('small', 'A settings file carries no cameras. To move cameras to another PC, export the location above: it carries the cameras and their settings together, encrypted. Neither carries passwords and passcodes (each PC keeps its own), recordings and history, or OBS, which exports its own scenes and settings from its Scene Collection and Profile menus.'), said);
    });
    // The manager's own version: look for a newer one, install it, restart.
    const updatePanel = document.querySelector('#manager-update');
    await paint(updatePanel, !operator, async (updatePanel) => {
      let up = null; try { up = await api('/api/updates'); } catch (error) { up = null; }
      if (up) {
        updatePanel.replaceChildren(node('h2', 'This manager'));
        const ask = async (body, button, doing) => { if (button) { button.disabled = true; button.textContent = doing; } try { await api('/api/updates', { method: 'POST', body: JSON.stringify(body) }); updateSaid = ''; } catch (error) { updateSaid = error.message; } refresh(); };
        const found = up.found, work = up.work, busy = work?.state === 'installing';
        updatePanel.append(node('p', `Running version ${up.installed}.${found && !found.problem ? (found.newer ? ` Version ${found.latest} is available.` : ' That is the newest.') : ''}${found ? ` Last looked ${new Date(found.checked * 1000).toLocaleTimeString()}.` : ''}`));
        const row = node('div', '');
        const check = node('button', 'Check for updates'); check.disabled = busy || !up.repository_ready; check.onclick = () => ask({ check: true }, check, 'Looking…');
        const restart = node('button', 'Restart manager'); restart.disabled = busy || !up.restartable;
        restart.onclick = async () => { if (await concert.sure('Restart the manager? The cameras drop for a few seconds and reconnect by themselves. OBS, the streams and a recording in progress are not interrupted, but shots are not chosen automatically until it is back.')) { ask({ restart: true }, restart, 'Restarting…'); setTimeout(() => location.reload(), 6000); } };
        row.append(check, restart); updatePanel.append(row);
        if (!up.restartable) updatePanel.append(node('small', 'The manager is not running as its service here, so it cannot restart itself.'));
        if (found?.problem) { const line = node('p', `${found.problem[0].toUpperCase()}${found.problem.slice(1)}.`); line.className = 'recording-warning'; updatePanel.append(line); }
        if (found?.newer && !busy && work?.state !== 'installed') {
          updatePanel.append(node('small', `What is new in ${found.latest}:`));
          const list = node('ul', ''); for (const change of found.changes) list.append(node('li', change)); if (found.more) list.append(node('li', `…and ${found.more} more`)); updatePanel.append(list);
          const install = node('button', `Install ${found.latest} and restart`);
          install.onclick = async () => { if (await concert.sure(`Install ${found.latest} and restart the manager? It downloads the new version, which takes a minute or two, then restarts: the cameras drop for a few seconds and reconnect. The version running now is kept, to go back to.`)) ask({ install: true, restart: true }, install, 'Starting…'); };
          updatePanel.append(install);
        }
        if (work) { const line = node('p', `${work.version}: ${work.detail}`); if (work.state === 'failed') line.className = 'recording-warning'; updatePanel.append(line); if (work.state === 'installed' && /Restarting/.test(work.detail)) setTimeout(() => location.reload(), 7000); }
        if (updateSaid) { const line = node('p', updateSaid); line.className = 'recording-warning'; updatePanel.append(line); }
        // Where newer versions are looked for: the installation's own copy unless another has been named.
        if (!up.repository_ready) { const line = node('p', `There is no copy of the repository at ${up.repository || 'the usual place'} to look for updates in. Run scripts/bootstrap.sh from a clone to make one.`); line.className = 'recording-warning'; updatePanel.append(line); }
        else updatePanel.append(node('small', `Looks for newer versions in ${up.repository}${up.repository_chosen ? ' (set by hand)' : ', this installation’s own copy'}, on the ${up.branch} branch.`));
      }
    });
    // The support file (support.py): made at a press and saved by the browser; nothing is sent. With the phones' crashes.
    const supportPanel = document.querySelector('#support');
    await paint(supportPanel, !operator, async (supportPanel) => {
      let help = null; try { help = await api('/api/support'); } catch (error) { help = null; }
      if (!help) return false;
      supportPanel.replaceChildren(node('h2', 'Support file'), node('p', 'When something has gone wrong and you want help: one file with the logs of the last days, what the checks say, the settings and what each camera last reported. It is saved on this computer and sent nowhere; look through it, then pass it on yourself.'));
      const make = node('button', supportBusy ? 'Making the file…' : 'Make a support file'); make.disabled = supportBusy;
      make.onclick = async () => {
        supportBusy = true; supportSaid = ''; make.disabled = true; make.textContent = 'Making the file…';
        try {
          const response = await fetch('/api/support/file', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: '{}' });
          if (!response.ok) throw new Error((await response.json().catch(() => ({}))).detail || `HTTP ${response.status}`);
          const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'mcvsaid-support.zip';
          const link = document.createElement('a'); link.href = URL.createObjectURL(await response.blob()); link.download = name; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 10000);
          supportSaid = `Made: ${name}, in this browser’s downloads.`;
        } catch (error) { supportSaid = `Not made: ${error.message}`; }
        supportBusy = false; refresh();
      };
      supportPanel.append(make);
      if (supportSaid) { const line = node('p', supportSaid); line.setAttribute('role', 'status'); if (supportSaid.startsWith('Not')) line.className = 'recording-warning'; supportPanel.append(line); }
      const inside = node('ul', ''); for (const part of help.contents) inside.append(node('li', part.what));
      supportPanel.append(node('small', 'In it:'), inside, node('small', 'Left out: passwords and keys, and what was said or typed (voice calls, scripts, recipes, chat). People, locations, Wi-Fi names and network addresses are replaced by stand-ins. The names you gave the cameras stay.'));
      if (help.crashes.length) {
        supportPanel.append(node('h3', 'Camera app crashes'));
        const kinds = { crash: 'crashed', native: 'crashed in native code', anr: 'stopped answering', memory: 'closed by Android: out of memory', resources: 'closed by Android: used too much', signal: 'killed', start: 'could not start' };
        const list = node('ul', '');
        for (const one of help.crashes) list.append(node('li', `${new Date(one.at * 1000).toLocaleString()} · ${one.camera}${one.app_version ? `, app ${one.app_version}` : ''}: ${kinds[one.kind] || one.kind}${one.error ? ` (${one.error})` : ''}`));
        supportPanel.append(list);
      }
    });
    // Who else can get in: the operator's password, the dashboard on the camera network, and who is logged in now.
    const accessPanel = document.querySelector('#access');
    await paint(accessPanel, !operator, async (accessPanel) => {
      let access = null; try { access = await api('/api/access'); } catch (error) { access = null; }
      if (access) {
        accessPanel.replaceChildren(node('h2', 'Who else can log in'));
        const change = async body => { try { return await api('/api/access', { method: 'POST', body: JSON.stringify(body) }); } catch (error) { concert.fail(error); return null; } finally { refresh(); } };
        // The accounts themselves, each a name with its own password and role, are on the Users page.
        const accounts = node('p', access.operators ? `${access.operators} operator account${access.operators === 1 ? '' : 's'}. ` : 'No operator accounts, so only administrators can log in. ');
        const manage = document.createElement('a'); manage.href = '/users'; manage.textContent = 'Add people, change their roles and passwords under System › Users.'; accounts.append(manage);
        accessPanel.append(accounts);
        // The dashboard on the camera network, for a tablet.
        const net = access.network, offer = node('label', ''), box = document.createElement('input'); box.type = 'checkbox'; box.checked = net.wanted;
        box.onchange = () => change({ network: box.checked });
        const away = !!window.concert.session?.away;
        box.disabled = away;                           // switching it off from there would shut the page being used
        offer.append(box, node('span', ' Offer this dashboard to the camera network, for a tablet or a laptop. Operators and setup techs log in there; administrators too, once allowed below.')); accessPanel.append(offer);
        if (net.wanted !== net.running) accessPanel.append(node('small', `Restart the manager to ${net.wanted ? 'start' : 'stop'} offering it.`));
        else if (net.running) {
          accessPanel.append(node('small', `On the tablet, joined to the camera Wi-Fi, open ${net.addresses[0]}${net.addresses.length > 1 ? ` (or ${net.addresses.slice(1).join(', ')})` : ''}. If this computer has a firewall, open the port once: sudo ufw allow in ${net.interface ? `on ${net.interface} ` : ''}to any port ${net.port} proto tcp`));
          accessPanel.append(node('small', `To stop the tablet warning about the certificate: on the tablet open ${net.addresses[0]}authority.crt, install the profile it downloads, then switch on full trust for “MCVSAID (this installation)” (on an iPad: Settings › General › About › Certificate Trust Settings). This is done once; it covers this dashboard and Stage Shots.`));
          if (!access.operators) { const need = node('small', 'Nobody can log in from the network until there is an operator account (System › Users).'); need.className = 'recording-warning'; accessPanel.append(need); }
        }
        // Administering from the camera network (twofactor.py): switched on here at the PC, with an authenticator code.
        const remote = access.remote_admin;
        if (remote) {
          const block = node('article', ''); block.className = 'fold';
          block.append(node('h3', 'Administering from the camera network'));
          block.append(node('p', `For a PC that is out of reach once it is set up. An administrator logs in on the network dashboard with their password and a six-digit code from an authenticator app, or on a device they chose to trust when they last gave the code (for ${remote.trust_days} days). Their administrator rights rest after ${remote.rest_minutes} minutes without using them, and changing accounts, the network or the fleet asks for the password again. Every such login is in the audit log and listed below.`));
          const label = node('label', ''), on = document.createElement('input'); on.type = 'checkbox'; on.checked = remote.on;
          on.disabled = (away && !remote.on) || (!remote.on && !remote.admins_with_code);
          on.onchange = async () => {
            if (!on.checked && !await concert.sure(`Stop administering from the camera network?${away ? '\nYou are on the network: this login becomes an operator at once, and only an administrator at the manager PC can switch it back on.' : '\nAdministrators logged in from the network become operators at once.'}`, { danger: away })) { on.checked = true; return; }
            change({ remote_admin: on.checked });
          };
          label.append(on, node('span', ' Let administrators work from the camera network, with an authenticator code')); block.append(label);
          if (!remote.admins_with_code) { const need = node('small', 'No administrator has an authenticator code yet: set one up under System › Users first.'); need.className = 'recording-warning'; block.append(need); }
          else block.append(node('small', `${remote.admins_with_code} of ${remote.admins} administrator${remote.admins === 1 ? '' : 's'} ${remote.admins_with_code === 1 ? 'has' : 'have'} a code. One without a code is an operator on the network.`));
          if (remote.on && !net.wanted) { const need = node('small', 'Offer the dashboard to the camera network (above) for this to be used.'); need.className = 'recording-warning'; block.append(need); }
          block.append(node('p', away ? 'Kept to the manager PC (changed only there):' : 'Keep these to this PC, out of reach of an administrator on the network:'));
          for (const [group, words] of Object.entries(remote.groups)) {
            const line = node('label', ''), keep = document.createElement('input'); keep.type = 'checkbox'; keep.checked = remote.pc_only.includes(group); keep.disabled = away;
            keep.onchange = () => change({ pc_only: Object.keys(remote.groups).filter(g => g === group ? keep.checked : remote.pc_only.includes(g)) });
            line.append(keep, node('span', ` ${words}`)); block.append(line);
          }
          block.append(node('small', 'Switching this on, and what is kept here, are always done at this PC.'));
          accessPanel.append(block);
        }
        // Who is logged in now, and a way to log any of them out.
        accessPanel.append(node('p', 'Logged in now:'));
        const ago = at => { if (!at) return ''; const s = Math.max(0, Date.now() / 1000 - at); return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };
        const gadget = text => /iPad/.test(text) ? 'iPad' : /iPhone/.test(text) ? 'iPhone' : /Android/.test(text) ? 'Android device' : /Macintosh/.test(text) ? 'Mac' : /Windows/.test(text) ? 'Windows PC' : /Linux/.test(text) ? 'Linux PC' : 'a browser';
        for (const person of access.logged_in) {
          const line = node('small', `${person.who ? `${person.who} (${person.what})` : person.what}, ${person.where}, ${gadget(person.device || '')}, since ${person.since ? new Date(person.since * 1000).toLocaleTimeString() : 'earlier'}, last active ${ago(person.seen)} `);
          const mine = person.what === 'administrator' && person.where === 'this computer' && access.logged_in.filter(p => p.what === 'administrator').length === 1;
          if (!mine) { const end = node('button', 'Log out'); end.onclick = () => change({ end: person.id }); line.append(end); }
          accessPanel.append(line);
        }
        if (access.logged_in.length > 1) { const all = node('button', 'Log everyone else out'); all.onclick = async () => { if (await concert.sure('Log out every other device, including phones on Stage Shots?')) change({ end_all: true }); }; accessPanel.append(all); }
      }
    });
    // The camera relay (System › This computer): it holds each camera's look-ahead as compressed video, where OBS would hold
    // decoded pictures. On by default; switching it off is a troubleshooting step, so it is kept under Troubleshooting.
    const relaySystem = document.querySelector('#relay-system'), relayFiles = document.querySelector('#relay');
    const relay = !operator && (!relaySystem.hidden || !relayFiles.hidden) ? await api('/api/relay').catch(() => null) : null;
    const switchRelay = async (on, question) => {
      if (!await concert.sure(question)) return false;
      try { await api('/api/relay', { method: 'POST', body: JSON.stringify({ enabled: on }) }); result.textContent = on ? 'Camera relay on.' : 'Camera relay off.'; }
      catch (error) { concert.fail(error); }
      refresh(); return true;
    };
    const MEMORY = 'Measured on a Mac with 48 GB and six cameras at 4K (25 Mb/s, 5.5 s look-ahead): OBS used 11.0 GB with the relay off and 2.6 GB with it on, the relay itself 0.13 GB; the whole Mac 38.8 GB against 30.7 GB.';
    await paint(relaySystem, relay, async (relaySystem) => {
      const obsOn = concert.obsOn();
      relaySystem.replaceChildren(node('h2', withObs('Camera relay: the look-ahead, held as video', 'Camera relay and programme engine')));
      relaySystem.append(node('p', !obsOn ? 'Each camera’s stream passes through a relay on this computer, unchanged, to the programme engine, which makes, records and streams the programme. The phones do no extra work.' : 'Each camera’s stream passes through a relay on this computer on its way to OBS, unchanged. The relay holds the look-ahead (the seconds the programme runs behind the stage, so the director’s cuts land on time) as the compressed stream, about 12 MB for 4 s, where OBS would hold it as pictures, about 1.5-1.8 GB per 4K camera. The phones do no extra work.'));
      if (relay.switched_on && relay.unavailable) {
        const why = node('p', `The relay is switched on but cannot run on this computer: ${relay.unavailable}. ${withObs('The cameras go straight to OBS instead, which holds the look-ahead in memory. Put it right, then restart the manager (or switch the relay off and on again below).', 'No picture reaches the programme engine without it. Put it right, then restart the manager.')}`);
        why.className = 'recording-warning'; relaySystem.append(why);
      } else if (relay.enabled) {
        const state = node('p', relay.running ? `The relay is running${relay.files ? ', and keeping each camera’s file of every programme recording' : ''}.` : `The relay is switched on but not running${relay.problem ? `: ${relay.problem}` : ''}. ${withObs('Pictures cannot reach OBS: switch it off and on again under Troubleshooting.', 'Pictures cannot reach the programme engine: restart the manager.')}`);
        state.className = relay.running ? 'activity done' : 'recording-warning'; relaySystem.append(state);
        const list = document.createElement('ul');
        for (const [slot, camera] of Object.entries(relay.cameras || {})) {
          const said = camera.state === 'connected' ? `passing ${camera.mbps.toFixed(1)} Mb/s to ${withObs('OBS', 'the engine')}` : camera.state === 'listening' ? 'waiting for the camera to stream' : `${camera.state}${camera.problem ? `: ${camera.problem}` : ''}`;
          const held = camera.delay_ms && obsOn ? `; holding it ${(camera.delay_ms / 1000).toFixed(1)} s before OBS (${((camera.held_bytes || 0) / 1048576).toFixed(0)} MB)` : '';
          const p = camera.pacing, paced = p && obsOn ? `; paced (${p.state}${p.used_ms ? `, its pictures came up to ${p.used_ms.most} ms after their time of a ${p.hold_ms} ms hold` : ''}${p.late_spells ? `, ${p.late_spells} time${p.late_spells === 1 ? '' : 's'} too late` : ''})` : '';
          // How late the relay itself sent what it held (relay.SendTiming): only said when it matters.
          const s = camera.sent_late, slow = s && (s.over || (s.most_ms || 0) > 20) ? `; the relay sent it up to ${Math.round(s.most_ms || 0)} ms late in the last minute${s.over ? `, ${s.over} piece${s.over === 1 ? '' : 's'} more than ${s.over_ms} ms late since it started` : ''}` : '';
          // Pieces of its stream that never arrived (streamloss.py): breaks in its packets' counters, said when there are any.
          const l = camera.lost, missing = l && l.breaks ? `; ${l.minute} piece${l.minute === 1 ? '' : 's'} of its stream missing in the last minute (${l.sound_minute} in its sound), ${l.breaks} since the relay started` : '';
          const line = node('li', `${camera.name} (UDP ${camera.port}): ${said}${held}${paced}${slow}${missing}${camera.spool_problem ? `; NOT KEPT: ${camera.spool_problem}` : ''}.`);
          if (camera.spool_problem || (camera.state !== 'connected' && camera.problem) || (l && l.minute >= 5)) line.className = 'recording-warning';
          list.append(line);
        }
        if (list.children.length) relaySystem.append(list);
        if (obsOn) relaySystem.append(node('small', ' Each camera’s look-ahead is moved from OBS into the relay while that camera is off air. OBS keeps half a second of it, to adjust.'));
        // Pacing (docs/PACED_RELAY.md): each camera held from when its pictures were taken, so a late picture over Wi-Fi
        // no longer leaves it behind. Not yet tried on the real phones, so off until switched on here.
        const pacing = relay.pacing || { on: false, hold_ms: 1000 };
        const paceLabel = node('label', ''), paceBox = document.createElement('input'), paceHold = document.createElement('input');
        paceBox.type = 'checkbox'; paceBox.checked = !!pacing.on; paceBox.disabled = !relay.can_pace && !pacing.on;
        paceHold.type = 'number'; paceHold.min = 0; paceHold.max = 5000; paceHold.step = 100; paceHold.value = pacing.hold_ms; paceHold.style.width = '6em';
        const pace = async (body, said) => {
          paceBox.disabled = paceHold.disabled = true;
          try { await api('/api/relay', { method: 'POST', body: JSON.stringify(body) }); result.textContent = said; }
          catch (error) { concert.fail(error); }
          refresh();
        };
        paceBox.onchange = () => pace({ pacing: paceBox.checked }, paceBox.checked ? 'Pacing on.' : 'Pacing off.');
        paceHold.onchange = () => pace({ pacing_hold_ms: Math.round(Number(paceHold.value)) }, `Pacing’s hold set to ${Math.round(Number(paceHold.value))} ms.`);
        paceLabel.append(paceBox, node('span', ' Pace each camera by when its pictures were taken, and hold each at least '), paceHold, node('span', ' ms (not yet tried on the real phones)'));
        // It is of what goes to OBS: the engine is given every picture as it comes, and holds them itself.
        if (obsOn) relaySystem.append(paceLabel, node('small', ' A picture that comes over the Wi-Fi later than the hold is dropped until the next keyframe: the camera holds its last picture for a moment and carries on in its place, instead of staying behind. Each camera holds its picture for about a second as pacing starts or stops, so change it while nothing is on air.' + (relay.can_pace ? '' : ' The relay running now is too old to pace: it is updated when it is next restarted.')));
        // The programme engine (docs/PROGRAMME_ENGINE.md, phase 1): the programme made on this computer, every picture placed
        // by when it was taken, off air. It records its own programme beside OBS's; nothing of it reaches OBS yet.
        const engine = relay.engine || { switched_on: false };
        const engineLabel = node('label', ''), engineBox = document.createElement('input'), engineDelay = document.createElement('input');
        engineBox.type = 'checkbox'; engineBox.checked = !!engine.switched_on; engineBox.disabled = (!relay.can_feed_engine && !engine.switched_on) || (!obsOn && !!engine.switched_on);
        if (!obsOn && engine.switched_on) engineBox.title = 'It stays on while the OBS add-on is off: the programme comes only from it';
        engineDelay.type = 'number'; engineDelay.min = 1; engineDelay.max = 15; engineDelay.step = 0.5; engineDelay.value = engine.delay_seconds || 6.5; engineDelay.style.width = '5em';
        const switchEngine = async (body, said) => {
          engineBox.disabled = engineDelay.disabled = true;
          try { await api('/api/engine', { method: 'POST', body: JSON.stringify(body) }); result.textContent = said; }
          catch (error) { concert.fail(error); }
          refresh();
        };
        engineBox.onchange = () => switchEngine({ enabled: engineBox.checked }, engineBox.checked ? withObs('Programme engine on, off air.', 'Programme engine on.') : 'Programme engine off.');
        engineDelay.onchange = () => switchEngine({ delay_seconds: Number(engineDelay.value) }, `The programme engine shows each picture ${Number(engineDelay.value)} s after it was taken.`);
        engineLabel.append(engineBox, node('span', ` Programme engine: make the programme here${withObs(' too')}, each picture and its sound played `), engineDelay, node('span', ' s after they were taken'));
        relaySystem.append(engineLabel, node('small', withObs(' It takes the same cuts and zooms as OBS, carries the programme mix, and records its programme beside OBS’s recording (.engine-live.ts).', ' It makes the director’s cuts and zooms, carries the programme mix, and records and streams the programme.') + ' A camera whose pictures do not come in time freezes in place there and carries on in its place, instead of falling behind.' + (relay.can_feed_engine ? '' : ' The relay running now is too old to feed it: it is updated when it is next restarted.')));
        if (engine.switched_on) {
          // Programme from: the engine (OBS shows its one source, the overlay above it) or OBS's cameras as before, the
          // fallback for when something is wrong (phase 2; not yet tried on air with the phones).
          const fromRow = node('p', ''), fromEngine = document.createElement('input'), fromObs = document.createElement('input');
          for (const [input, value] of [[fromEngine, 'engine'], [fromObs, 'obs']]) { input.type = 'radio'; input.name = 'programme-from'; input.value = value; }
          fromEngine.checked = engine.programme_from === 'engine'; fromObs.checked = !fromEngine.checked;
          fromEngine.disabled = !!engine.on_air_refused && !fromEngine.checked;
          const choose = async (value) => {
            fromEngine.disabled = fromObs.disabled = true;
            try {
              await api('/api/engine/programme', { method: 'POST', body: JSON.stringify({ from: value }) });
              result.textContent = value === 'engine' ? 'The programme now comes from the engine: OBS shows its one source, with the overlay above it.' : 'The programme comes from OBS’s cameras again, as before.';
            } catch (error) { concert.fail(error); }
            refresh();
          };
          fromEngine.onchange = () => choose('engine'); fromObs.onchange = () => choose('obs');
          const engineChoice = node('label', ''); engineChoice.append(fromEngine, node('span', ' the engine'));
          const obsChoice = node('label', ''); obsChoice.append(fromObs, node('span', ' OBS cameras (as before)'));
          fromRow.append(node('strong', 'Programme from: '), engineChoice, node('span', ' '), obsChoice, node('span', ' (not yet tried on air with the phones)'));
          if (obsOn) relaySystem.append(fromRow);
          // Phase 3: with the programme from the engine, Record records the engine's own programme (a .mov), OBS idle; its codec.
          const codecRow = node('p', ''), codec = document.createElement('select');
          for (const [value, words] of [['h264', `H.264 at the programme’s own ${Math.round((engine.record_codec === 'h264' ? engine.record_kbps : 60000) / 1000)} Mb/s`], ['hevc', `HEVC at ${engine.record_codec === 'hevc' ? Math.round(engine.record_kbps / 1000) : 40} Mb/s in its place (half the space)`]]) {
            const option = node('option', words); option.value = value; codec.append(option);
          }
          codec.value = engine.record_codec || 'h264'; codec.setAttribute('aria-label', 'The engine’s recording: codec');
          codec.onchange = () => switchEngine({ record_codec: codec.value }, codec.value === 'hevc' ? 'The engine records the programme in HEVC.' : 'The engine records the programme in the programme’s own H.264.');
          codecRow.append(node('strong', 'Its recording: '), codec, node('small', withObs(' The engine makes its programme in one encode, in this codec, and sends OBS the same. With the programme from the engine, Record records the engine’s programme as a .mov and OBS stays idle; from OBS cameras, OBS records as before.', ' Record records the engine’s programme as a .mov, in this codec.')));
          // The engine takes up a codec as it starts: once nothing is recorded and nobody would see it stop.
          if (engine.codec_restart_waiting) codecRow.append(node('small', ' The engine changes codec when it next restarts, once nothing is being recorded or shown.'));
          relaySystem.append(codecRow);
          const onAir = !obsOn ? (engine.on_air_refused ? `The programme cannot come from the engine now: ${engine.on_air_refused}.` : null)
            : engine.on_air_now ? 'On air: OBS shows the engine’s programme, picture and sound; the cameras’ own sources and the Programme mix source are kept open but muted, and cuts go to the engine only. Choosing OBS cameras puts OBS’s own scenes back at once.'
            : engine.programme_from === 'engine' ? `Asked for the engine, but OBS still shows its own cameras${engine.obs_problem ? `: ${engine.obs_problem}` : engine.on_air_refused ? `: ${engine.on_air_refused}` : ' (a moment)'}.`
            : engine.on_air_refused ? `The programme cannot come from the engine now: ${engine.on_air_refused}.` : null;
          if (onAir) { const line = node('small', onAir); line.className = engine.on_air_now ? '' : 'recording-warning'; relaySystem.append(line); }
          const how = engine.unavailable ? `It cannot run on this computer: ${engine.unavailable}.` : !engine.running ? `It is switched on but not running${engine.problem ? `: ${engine.problem}` : ''}.`
            : `It is running: ${engine.frames} frames made${engine.late ? `, ${engine.late} late` : ''}${engine.resting ? '; resting (no camera is sending, so nothing is encoded until one does, or Record or Stream is pressed)' : ''}${engine.recording ? `; recording to ${engine.recording.path.split('/').pop()}` : ''}${engine.recording_refused ? `. It is not recording: ${engine.recording_refused}` : ''}.`;
          const line = node('p', how); line.className = engine.running && !engine.problem && !engine.recording_refused ? 'activity done' : 'recording-warning'; relaySystem.append(line);
          // Its supervisor (enginewatch.py): each time it was lost and started again, how long that took, and the alarm.
          const watch = engine.supervisor;
          if (watch && (watch.failures || watch.state === 'down' || watch.state === 'restarting' || watch.alarm)) {
            const parts = [];
            if (watch.state === 'down') parts.push(`Lost ${Math.round(watch.down_seconds)} s ago (${watch.why}): being started again.`);
            else if (watch.state === 'restarting') parts.push(`Being restarted (${watch.why}).`);
            if (watch.failures) parts.push(`Lost and started again ${watch.failures === 1 ? 'once' : `${watch.failures} times`} since the manager started${watch.last ? `; the last time ${watch.last.seconds != null ? `back in ${watch.last.seconds} s` : 'not yet back'} (${watch.last.why})` : ''}${watch.failures > 1 ? `; the longest ${watch.longest_seconds} s` : ''}.`);
            if (watch.alarm) parts.push(`It keeps failing: ${watch.alarm.failures} times within ${Math.round(watch.within_seconds / 60)} minutes. It is started again each time, each time after a longer wait; its log is mcvsaid-engine.log.`);
            const said = node('p', parts.join(' ')); said.className = watch.alarm || watch.state === 'down' ? 'recording-warning' : ''; relaySystem.append(said);
          }
          // Phase 3, step 1: a second, stream encode with the overlay laid on in the engine by capture time (engineoverlay.py),
          // recorded beside each recording to be compared with OBS's overlay by eye. Not yet tried in a show.
          const streamRow = node('p', ''), streamLink = document.createElement('a'); streamLink.href = '/live-stream'; streamLink.textContent = 'Set up under Live stream';
          streamRow.append(node('strong', `Live stream from the engine: ${engine.stream_wanted ? 'on' : 'off'}. `), streamLink);
          relaySystem.append(streamRow);
          if (engine.stream_wanted || engine.stream) {
            const s = engine.stream, o = engine.overlay || {};
            const said = engine.stream_restart_waiting ? `Waiting to restart the engine onto it: it restarts once nothing is recorded${withObs(' and OBS neither records nor streams it', ' or streamed')}.`
              : !s ? 'Not made now.'
              : `${s.frames} frames encoded${s.plan.single ? ' (one encode for both the recording and the stream, the overlay on both)' : ` at ${s.plan.width ? `${s.plan.width * 9 / 16}p` : '4K'}`} at ${s.plan.bitrate_kbps / 1000} Mb/s${s.recording ? `; recorded beside the programme as ${s.recording.split('/').pop()}` : '; recorded beside each programme recording (.engine-stream.ts)'}${s.plan.port && obsOn ? `; to look at live, a Media Source in OBS reading udp://127.0.0.1:${s.plan.port} (the live stream from the engine has a port of its own)` : ''}. `
                + (!engine.overlay_wanted ? `No overlay is wanted now (the recipe${withObs(' in OBS')}, or the director’s captions).`
                  : `Overlay: ${o.drawn || 0} pictures drawn${o.draw_ms != null ? `, ${o.draw_ms} ms each` : ''}${o.late ? `, ${o.late} after their moment` : ''}${o.problem || s.overlay.problem ? `. Problem: ${o.problem || s.overlay.problem}` : ''}.`);
            const streamLine = node('small', said); if (o.problem || (s && s.overlay.problem)) streamLine.className = 'recording-warning';
            relaySystem.append(streamLine);
            // Phase 3, step 2: the live stream from the engine; where it goes and how good it is are set on the Live stream page.
            const out = engine.stream_out || {};
            if (out.wanted) { const live = node('small', concert.streamWords({ engine_stream: { ...out, from_engine: true } }).line.trim()); live.className = out.state === 'connected' ? 'activity running' : 'recording-warning'; relaySystem.append(live); }
          }
          // Its sound: the programme mix placed by the sound camera's own samples (enginesound.py).
          const sound = engine.sound;
          if (engine.running && sound) {
            const from = sound.from_percent || {};
            const said = !sound.camera ? 'No sound: no camera is chosen under Programme sound, whose clock the mix runs on.'
              : `Sound: ${sound.placed ? `the mix placed by its leading camera${sound.drift_ppm ? ` (its sound clock ${sound.drift_ppm > 0 ? '+' : ''}${sound.drift_ppm} parts in a million)` : ''}` : 'the mix not yet placed'}; of the last seconds ${from.mix || 0}% from the mix, ${from.camera || 0}% from the leading camera alone, ${from.silence || 0}% silence`
                + (sound.mix_ahead_seconds != null && sound.mix_ahead_seconds < 0.5 ? `. The mix comes only ${sound.mix_ahead_seconds} s before it is played${withObs(': is it held for OBS?')}` : '')
                + (engine.sound_late_measured ? '' : '. The leading phone’s own sound against its picture is not measured (a stage beacon or flash reading of it): taken as nothing') + '.';
            const soundLine = node('small', said);
            if (!sound.camera || !sound.placed || (from.silence || 0) > 20) soundLine.className = 'recording-warning';
            relaySystem.append(soundLine);
          }
          // Each phone's clock as the stage beacon last measured it: how far behind the real moment its strip runs.
          const clocks = Object.values(engine.cameras || {}).filter(c => c.state !== 'never_seen' && c.placed_by === 'strip');
          // And followed since, from what each phone reports of its own clock (clockfollow.py): a clock that gains or loses
          // through a long show is kept up with, with no beacon run.
          const followed = engine.clocks_followed || {}, signed = ms => `${ms > 0 ? '+' : ''}${ms}`;
          if (clocks.length) relaySystem.append(node('small', clocks.some(c => c.clock_ms)
            ? `Each phone's clock, put right by the stage beacon's last run${clocks.some(c => followed[c.id] != null) ? ' and followed since by the phone’s own reports (in brackets: how far it has moved since)' : ''}: ${clocks.map(c => `${c.name} ${signed(c.clock_ms)} ms${followed[c.id] != null ? ` (${signed(followed[c.id])})` : ''}`).join(', ')}.`
            : 'The phones\u2019 clocks are taken as they are: a stage beacon run measures how far each is from the others, and puts it right here.'));
          // A network camera draws no strip: placed by when its pictures come, less how late the beacon found them to be.
          const late = Object.values(engine.cameras || {}).filter(c => c.state !== 'never_seen' && c.placed_by === 'arrival');
          if (late.length) relaySystem.append(node('small', late.map(c => c.late_ms
            ? `${c.name} draws no timing strip: its pictures are taken to come ${c.late_ms} ms late, as the stage beacon measured.`
            : `${c.name} draws no timing strip, and how late its pictures come is not measured: it is shown a little behind the phones until a stage beacon run measures it.`).join(' ')));
          const words = { on_time: 'on time', frozen: 'frozen', waiting: 'arriving, not yet placed', never_seen: 'never seen' };
          const states = document.createElement('ul');
          for (const camera of Object.values(engine.cameras || {})) {
            const frozen = camera.state === 'frozen' ? ` for ${camera.frozen_seconds} s` : '';
            const item = node('li', `${camera.name}: ${words[camera.state] || camera.state}${frozen}${camera.strips_read_percent != null ? `; timing strip read on ${camera.strips_read_percent}% of its pictures` : ''}${camera.frozen_spells ? `; frozen ${camera.frozen_spells} time${camera.frozen_spells === 1 ? '' : 's'}, at most ${camera.longest_frozen_seconds} s` : ''}${camera.problem ? `; ${camera.problem}` : ''}.`);
            if (camera.state === 'frozen') item.className = 'recording-warning';
            states.append(item);
          }
          if (states.children.length) relaySystem.append(states);
        }
      } else {
        // An installation from before the relay was the default: recommended, not switched on behind the operator's back.
        const advice = node('article', ''); advice.className = 'recording-warning';
        advice.append(node('p', `Recommended: switch the camera relay on. With it off, OBS holds every camera’s look-ahead in memory, about 1.5-1.8 GB per 4K camera${relay.cameras_4k ? `, and ${relay.cameras_4k} of your cameras stream at 4K` : ''}. ${MEMORY}`));
        const on = node('button', 'Switch the camera relay on');
        on.onclick = () => switchRelay(true, 'Switch the camera relay on? Every camera’s OBS source is pointed at the relay. A camera that is streaming drops for a few seconds and comes back by itself. Camera files stay as they are (PC recordings).');
        advice.append(on); relaySystem.append(advice);
      }
      // Off, as a troubleshooting step only.
      if (!obsOn) relaySystem.append(node('small', ' Neither can be switched off here: the programme comes only through them.'));
      else if (relay.switched_on) {
        const fold = document.createElement('details'); fold.className = 'fold'; fold.open = relayAdvancedOpen;
        fold.ontoggle = () => { relayAdvancedOpen = fold.open; };
        const summary = node('summary', 'Advanced: troubleshooting'); fold.append(summary);
        const warning = node('p', 'Turn off only to troubleshoot or if the relay fails: OBS then holds the look-ahead in memory, about 1.5-1.8 GB per 4K camera, and recordings get no camera files.'); warning.className = 'recording-warning';
        const off = node('button', 'Switch the camera relay off'); off.className = 'danger';
        off.onclick = () => switchRelay(false, 'Switch the camera relay off? Every camera’s OBS source is pointed back at the camera and OBS holds the look-ahead in memory, about 1.5-1.8 GB per 4K camera. A streaming camera drops for a few seconds.');
        fold.append(warning, off); relaySystem.append(fold);
      }
    });
    // Camera files (PC recordings): each camera's whole stream kept while the programme is recorded, for its own file and the EDL.
    await paint(relayFiles, relay, async (relayFiles) => {
      relayFiles.replaceChildren(node('h2', 'Camera files: each camera’s own file'));
      relayFiles.append(node('p', 'With this on, the camera relay keeps each camera’s stream while the programme is recorded. When the recording stops, each camera gets its own file of it beside the programme, at the stream’s own quality, with the cuts as an edit (EDL), and every camera in time on one timeline (multicam) for Final Cut, Premiere or Resolve, that a videographer can open, change or re-cut.'));
      relayFiles.append(node('p', 'It takes disk space: about 3 GB an hour per camera at 1080p, 5 GB at 1440p and 11 GB at 4K, and as much again for one camera at a time while the files are being made. The readiness check counts it when this is on.'));
      const label = node('label', ''), box = document.createElement('input'); box.type = 'checkbox'; box.checked = !!relay.files;
      box.disabled = !relay.enabled;
      box.onchange = async () => {
        box.disabled = true;
        try { await api('/api/relay', { method: 'POST', body: JSON.stringify({ files: box.checked }) }); result.textContent = box.checked ? 'Camera files on.' : 'Camera files off.'; }
        catch (error) { concert.fail(error); }
        refresh();
      };
      label.append(box, node('span', ' Keep each camera’s own file of every programme recording')); relayFiles.append(label);
      if (!relay.enabled) {
        const link = document.createElement('a'); link.href = '/system#pc'; link.textContent = 'System › This computer';
        const need = node('small', relay.switched_on ? 'Camera files need the camera relay, which cannot run on this computer now: see ' : 'Camera files need the camera relay, which is off: switch it on in ');
        need.append(link, node('span', '.')); relayFiles.append(need);
      } else if (relay.files) relayFiles.append(node('small', ' Without a recording the relay keeps about ten minutes of each camera.'));
      else relayFiles.append(node('small', ' Off: the relay keeps only the last minute or so of each camera, and nothing for the length of a recording.'));
    });
    // Decoding each camera on the graphics card or the processor, with a measurement to help choose.
    const decodingPanel = document.querySelector('#decoding');
    await paint(decodingPanel, !operator && concert.obsOn(), async (decodingPanel) => {
      let d = null; try { d = await api('/api/decoding'); } catch (error) { d = null; }
      if (d) {
        decodingPanel.replaceChildren(node('h2', 'Decoding: graphics card or processor'));
        decodingPanel.append(node('p', `OBS decodes every camera, on the graphics card's video decoder unless it is set to the processor. On the PC this was built on the processor did better: six 4K cameras took about 16% of it, while the graphics card, shared with the shot-choosing model, filled up at three. The suggestion below starts every camera on the processor and moves the largest to the graphics card only if the processor would be over half busy. Now: video decoder ${d.decoder_percent ?? '—'}% busy, processor ${d.processor_percent ?? '—'}%.`));
        const ask = async body => { try { await api('/api/decoding', { method: 'POST', body: JSON.stringify(body) }); } catch (error) { concert.fail(error); } refresh(); };
        for (const camera of d.cameras) {
          const row = node('label', `${camera.name}${camera.height ? ` (${camera.height === 2160 ? '4K' : `${camera.height}p`})` : ''}: decode on `);
          const pick = document.createElement('select'); pick.setAttribute('aria-label', `Where ${camera.name} is decoded`);
          for (const [value, text] of [['gpu', 'the graphics card'], ['cpu', 'the processor']]) { const option = document.createElement('option'); option.value = value; option.textContent = text; option.selected = camera.decode === value; pick.append(option); }
          pick.onchange = () => ask({ camera_id: camera.id, decode: pick.value });
          row.append(pick); if (camera.on_air) row.append(node('small', ' on air: changed once it is off air'));
          decodingPanel.append(row);
        }
        const m = d.measurement, running = d.measuring?.running;
        const measure = node('button', running ? `Measuring… ${d.measuring.step || ''}` : 'Measure this computer'); measure.disabled = running || d.cameras.some(c => c.streaming);
        measure.onclick = () => ask({ measure: true });
        decodingPanel.append(measure, node('small', d.cameras.some(c => c.streaming) ? ' Not while a camera is streaming: the measurement uses the same hardware as OBS.' : ' About two minutes. Decodes the real phone footage captured for the tests, on each, until they fall behind.'));
        if (d.measuring?.problem) { const said = node('p', `The measurement failed: ${d.measuring.problem}`); said.className = 'recording-warning'; decodingPanel.append(said); }
        if (m) {
          const size = h => Number(h) === 2160 ? '4K' : `${h}p`;
          const lines = [];
          for (const [kind, label, of] of [['gpu', 'graphics card', 'of its decoder'], ['cpu', 'processor', 'of the processor']])
            for (const [h, r] of Object.entries(m.results[kind] || {})) lines.push(`${label}: each ${size(h)} camera about ${r.per_stream_percent.toFixed(1)}% ${of}${r.streams < 8 ? ` (most that kept up: ${r.streams})` : ' (8 kept up, the most tried)'}`);
          decodingPanel.append(node('p', `Measured ${new Date(m.at * 1000).toLocaleString()}: ${lines.join('; ')}.`));
          const s = d.suggested;
          if (s) {
            const onCpu = d.cameras.filter(c => s.decode[c.id] === 'cpu').map(c => c.name);
            const differs = d.cameras.some(c => (s.decode[c.id] || 'gpu') !== c.decode);
            const onGpu = d.cameras.filter(c => s.decode[c.id] === 'gpu').map(c => c.name);
            const where = !onGpu.length ? 'every camera on the processor' : !onCpu.length ? 'every camera on the graphics card' : `${onGpu.join(', ')} on the graphics card, the rest on the processor`;
            const line = node('p', `Suggested for the sizes set now: ${where}, for about ${s.cpu_percent}% of the processor and ${s.gpu_percent}% of the decoder${s.fits ? '' : ': MORE THAN THIS PC SHOULD CARRY. Lower some stream sizes'}.`);
            if (!s.fits) line.className = 'recording-warning';
            decodingPanel.append(line);
            if (differs) { const apply = node('button', 'Use the suggestion'); apply.onclick = async () => { if (await concert.sure('Change where the cameras are decoded as suggested? A camera\'s picture in OBS restarts as it changes; one on air changes once it is off air.', { ok: 'Move the cameras' })) ask({ apply: 'suggested' }); }; decodingPanel.append(apply); }
          }
        } else decodingPanel.append(node('p', 'Not measured yet on this computer.'));
      }
    });
    const networkPanel = document.querySelector('#network');
    await paint(networkPanel, !operator, async (networkPanel) => {
      let net = null; try { net = await api('/api/network'); } catch (error) { net = null; }
      if (net) {
        networkPanel.replaceChildren(node('h2', 'How the phones find this manager'));
        const change = async body => { try { await api('/api/network', { method: 'POST', body: JSON.stringify(body) }); } catch (error) { concert.fail(error); } refresh(); };
        const here = net.addresses.join(' and ');
        networkPanel.append(node('p', net.name ? `By name: ${net.name}, at ${here}. A phone paired to the name follows the manager if its address changes.` : `By address alone: ${here}. A phone paired this way has to be paired again if the address ever changes.`));
        // The choices, each with what it needs of the network.
        const pick = document.createElement('select'); pick.setAttribute('aria-label', 'How the phones find the manager');
        const saved = !net.name ? 'address' : net.name === net.suggested ? 'suggested' : net.kind === 'announced' ? 'local' : 'router';
        const kind = networkPicked?.kind ?? saved;
        for (const [value, text] of [['address', 'its address alone'], ['suggested', `${net.suggested} (announced by this computer; nothing to set on the router)`], ['local', 'another name ending in .local (announced by this computer)'], ['router', 'a name I have given an address on the router']]) { const option = document.createElement('option'); option.value = value; option.textContent = text; option.selected = value === kind; pick.append(option); }
        const typed = document.createElement('input'); typed.type = 'text'; typed.autocomplete = 'off'; typed.spellcheck = false; typed.setAttribute('aria-label', 'The name');
        typed.value = networkPicked ? networkPicked.text : net.name && saved !== 'suggested' ? net.name : ''; typed.hidden = !['local', 'router'].includes(pick.value);
        typed.oninput = () => { networkPicked = { kind: pick.value, text: typed.value }; };
        const note = node('small', '');
        const explain = () => {
          typed.hidden = !['local', 'router'].includes(pick.value); typed.placeholder = pick.value === 'local' ? 'for example stage-cameras.local' : 'for example cameras.myvenue.com';
          note.textContent = pick.value === 'address' ? 'Nothing is announced. Give this computer a fixed address on the router (a DHCP reservation), because every phone is tied to it.'
            : pick.value === 'router' ? `On the router, add a local name record (often under “DNS”, “Hostnames” or “Static leases”) giving this name the address ${net.addresses[0]}, and give this computer a fixed address there. The phones must use the router for looking names up, which is the usual arrangement. Avoid a name ending in a public ending you do not own (.camera, .com and so on): on a network with internet it could lead to someone else’s server.`
            : 'Nothing to set on the router, and no fixed address needed: the name follows the PC. The network must let the phones hear the PC’s announcements: on the Wi-Fi, switch off “client isolation” (also called “AP isolation”) and any “multicast” or “mDNS filtering”.';
        };
        pick.onchange = () => { networkPicked = { kind: pick.value, text: typed.value }; explain(); }; explain();
        const set = node('button', 'Use this');
        set.onclick = () => { const name = pick.value === 'address' ? null : pick.value === 'suggested' ? net.suggested : typed.value.trim(); if (pick.value !== 'address' && !name) { result.textContent = 'Type the name first.'; return; } if (pick.value === 'local' && !name.toLowerCase().endsWith('.local')) { result.textContent = 'A name this computer announces has to end in .local'; return; } networkPicked = null; set.disabled = true; set.textContent = 'Setting…'; change({ name }); };
        const row = node('label', 'Phones find it by '); row.append(pick, typed, set); networkPanel.append(row, note);
        // The adapter whose address the manager follows: a replacement router handing out another range is then followed.
        const port = document.createElement('select'); port.setAttribute('aria-label', 'Camera network adapter');
        const ports = [['', `none: stay at ${net.interface ? 'the address it was set up with' : here}`], ...Object.entries(net.adapters || {}).map(([name, at]) => [name, `${name} (${at.join(', ')})`])];
        if (net.interface && !(net.interface in (net.adapters || {}))) ports.push([net.interface, `${net.interface} (no address now)`]);
        for (const [value, text] of ports) { const option = document.createElement('option'); option.value = value; option.textContent = text; option.selected = value === (net.interface || ''); port.append(option); }
        const follow = node('button', 'Use this');
        follow.onclick = () => { follow.disabled = true; follow.textContent = 'Setting…'; change({ interface: port.value || null }); };
        const portRow = node('label', 'Follow the address of '); portRow.append(port, follow);
        // What the phones are meant to be on: a phone on anything else shows in its readiness.
        const expect = document.createElement('select'); expect.setAttribute('aria-label', 'What the cameras are meant to be on');
        for (const [value, text] of [['any', 'either'], ['ethernet', 'wired Ethernet'], ['wifi', 'Wi-Fi']]) { const option = document.createElement('option'); option.value = value; option.textContent = text; option.selected = (net.expect || 'any') === value; expect.append(option); }
        expect.onchange = () => change({ expect: expect.value });
        const expectRow = node('label', 'The cameras are meant to be on '); expectRow.append(expect);
        networkPanel.append(expectRow, node('small', net.expect === 'ethernet' ? ' A camera on Wi-Fi shows as a warning in its readiness: usually an adapter not plugged in.' : ' Choose wired Ethernet to be warned of any camera that is on Wi-Fi instead.'));
        // The camera Wi-Fi: an armed phone that loses it rejoins it by itself; this is its name for phones that do not know it, and whether they may drift.
        const wifiName = document.createElement('input'); wifiName.type = 'text'; wifiName.autocomplete = 'off'; wifiName.spellcheck = false; wifiName.setAttribute('aria-label', 'Camera Wi-Fi name');
        wifiName.value = net.camera_wifi_set || ''; wifiName.placeholder = net.camera_wifi ? `${net.camera_wifi} (from the set-up codes)` : 'the camera network’s Wi-Fi name';
        const nameSet = node('button', 'Use this');
        nameSet.onclick = () => { nameSet.disabled = true; nameSet.textContent = 'Setting…'; change({ camera_wifi: wifiName.value.trim() || null }); };
        const wifiRow = node('label', 'The camera Wi-Fi is '); wifiRow.append(wifiName, nameSet);
        const hold = document.createElement('input'); hold.type = 'checkbox'; hold.checked = !!net.wifi_hold;
        hold.onchange = () => change({ hold: hold.checked });
        const holdRow = node('label', ''); holdRow.append(hold, node('span', ' While armed, switch each phone’s other saved Wi-Fi networks off, so it cannot drift to them'));
        networkPanel.append(wifiRow, node('small', net.camera_wifi ? ` An armed phone on Wi-Fi that loses “${net.camera_wifi}” rejoins it by itself, retrying every few seconds up to a minute apart. Phones on Ethernet are left alone.` : ' Type it so that an armed phone that loses the camera Wi-Fi can rejoin it by itself.'),
          holdRow, node('small', ' They are switched back on when the phone is disarmed, or after 5 minutes without the camera Wi-Fi, so a phone is never left with nowhere to go.'));
        networkPanel.append(portRow, node('small', net.interface
          ? `The manager listens at whatever address ${net.interface} has (now on ${net.networks.join(', ')}), and accepts recordings from that range. A replacement router handing out another range is followed within about 10 seconds.`
          : 'Pick the adapter the camera switch is plugged into, so that a replacement router handing out another range does not strand the manager. Phones paired by name follow it.'));
        // The adapter the engine's live stream goes out through is chosen on the Live stream page (livestream.js).
        const outRow = node('small', ' Which connection the live stream goes out through is set under '), outLink = document.createElement('a'); outLink.href = '/live-stream'; outLink.textContent = 'Live stream'; outRow.append(outLink, node('span', '.'));
        networkPanel.append(outRow);
        // The named adapter has no address while another is on the camera network (2026-12-14: the USB Ethernet adapter
        // pulled, Wi-Fi on the same network). Said, with the other adapter offered; never switched to by itself.
        const standIns = Object.entries(net.stand_ins || {});
        if (net.interface && standIns.length) {
          const warn = node('p', `${net.interface} has no address now, so the cameras cannot reach the manager through it. ${standIns.map(([name, at]) => `${name} is on the camera network too (${at.join(', ')})`).join('; ')}: choose it to go on without ${net.interface}. Phones paired by name follow; a stream that then sends nothing is restarted by itself.`);
          warn.className = 'recording-warning'; networkPanel.append(warn);
          for (const [name] of standIns) {
            const use = node('button', `Use ${name} instead`);
            use.onclick = () => { use.disabled = true; use.textContent = 'Setting…'; change({ interface: name }); };
            networkPanel.append(use);
          }
        }
        if (networkPicked && kind !== saved) { const pending = node('small', 'Not set yet: press “Use this” to make the change.'); pending.className = 'recording-warning'; networkPanel.append(pending); }
        if (net.name) {
          const ok = net.leads_here, line = node('p', ok ? `Checked from this computer: ${net.name} leads to ${net.looked_up.join(', ')}, which is here.${net.kind === 'announced' ? ' It is being announced.' : ''}`
            : net.looked_up.length ? `${net.name} leads to ${net.looked_up.join(', ')}, which is not this computer (${here}). ${net.kind === 'router' ? 'Correct the record on the router.' : 'Something else on the network is using this name: choose another.'}`
            : net.kind === 'router' ? `${net.name} does not lead anywhere yet: the record on the router is missing, or this computer does not look names up there.` : `${net.name} cannot be looked up from this computer${net.problem ? `: ${net.problem}` : ' yet; it can take a few seconds after being set'}.`);
          if (!ok) line.className = 'recording-warning'; networkPanel.append(line);
          const byName = net.cameras.filter(c => c.reaches_manager_at === net.name), movable = net.cameras.filter(c => c.online && c.can_be_moved && c.reaches_manager_at !== net.name), stuck = net.cameras.filter(c => c.reaches_manager_at !== net.name && !c.can_be_moved);
          networkPanel.append(node('p', `${byName.length} of ${net.cameras.length} cameras reach the manager by this name${byName.length ? `: ${byName.map(c => c.name).join(', ')}` : ''}.`));
          if (movable.length) {
            const move = node('button', `Move ${movable.map(c => c.name).join(', ')} to ${net.name}`); move.disabled = !ok;
            move.onclick = async () => { move.disabled = true; move.textContent = 'Moving…'; try { const answer = await api('/api/network/move', { method: 'POST', body: JSON.stringify({}) }); result.textContent = answer.outcomes.map(o => `${net.cameras.find(c => c.id === o.camera_id)?.name || o.camera_id}: ${o.moved ? 'now by name' : `not moved (${o.why})`}`).join('\n'); } catch (error) { concert.fail(error); } refresh(); };
            networkPanel.append(move, node('small', 'Each phone tries the name first and keeps its present pairing if that does not work. Its stream is not interrupted.'));
          }
          if (stuck.length) networkPanel.append(node('small', `${stuck.map(c => c.name).join(', ')} ${stuck.length === 1 ? 'needs' : 'need'} a newer app before ${stuck.length === 1 ? 'it' : 'they'} can be moved without a cable; until then ${stuck.length === 1 ? 'it goes' : 'they go'} on connecting by address.`));
        }
        for (const old of net.names.filter(n => !n.current)) {
          const using = net.cameras.filter(c => c.reaches_manager_at === old.name), retire = node('button', `Stop answering to ${old.name}`);
          retire.onclick = async () => { if (await concert.sure(`Stop answering to ${old.name}? ${using.length ? `${using.map(c => c.name).join(', ')} still use it and will not be able to connect.` : 'No camera is using it.'}`)) change({ retire: old.name }); };
          networkPanel.append(node('small', `Still answering to an earlier name, ${old.name}${using.length ? `, used by ${using.map(c => c.name).join(', ')}` : ', which no camera is using'}. `), retire);
        }
      }
    });
    const syncPanel = document.querySelector('#obs-sync');
    await paint(syncPanel, sync && concert.obsOn(), async (syncPanel) => {
      syncPanel.replaceChildren();
      const post = body => api('/api/settings/obs-sync', { method: 'POST', body: JSON.stringify(body) }), stepSet = (key, body) => saveSetting(key, () => post(body)), row = (key, label) => { const made = settingRow(label, key); syncPanel.append(made); return made; };
      const label = node('label', ''); const box = document.createElement('input'); box.type = 'checkbox'; box.checked = sync.enabled;
      box.onchange = () => stepSet('sync_enabled', { enabled: box.checked });
      label.append(box, node('span', ' Keep camera feeds aligned in OBS automatically')); row('sync_enabled', label);
      // A camera out of step with the others (rotation.py): left out of the shots until it is lined up again, and, only
      // when asked for, swapped for another while a person chooses the shots.
      const stepRow = node('label', ''), stepBox = document.createElement('input'); stepBox.type = 'checkbox'; stepBox.checked = sync.rotation !== false; stepBox.disabled = !sync.enabled;
      stepBox.onchange = () => stepSet('rotation', { rotation: stepBox.checked });
      stepRow.append(stepBox, node('span', ' Keep a camera that is out of step with the others off the programme until it is lined up again'));
      const handRow = node('label', ''), handBox = document.createElement('input'); handBox.type = 'checkbox'; handBox.checked = !!sync.rotation_by_hand; handBox.disabled = !sync.enabled || sync.rotation === false;
      handBox.onchange = () => stepSet('rotation_by_hand', { rotation_by_hand: handBox.checked });
      handRow.append(handBox, node('span', ' Also while I choose the shots: swap a camera that has been out of step on air for a minute for one that is in step'));
      const outMs = Math.round(sync.out_of_step_ms || 150);
      row('rotation', stepRow); syncPanel.append(node('small', `Out of step means its picture is shown ${outMs} ms or more before or after the others, by the timing in its picture. While the director chooses the shots it does not cut to such a camera, takes it off air if it is on, and chooses it again once it reads in step. One camera always stays: the nearest in step. A camera you put on air yourself is left for as long as your choice is held.`),
        settingRow(handRow, 'rotation_by_hand'), node('small', 'Off unless you switch it on. Ten seconds before the swap it is said across the top of every page, with Keep it on air to call it off; choosing another shot calls it off too. The camera is lined up off air and put back once it is in step, if the stand-in is still the shot. With this off, a camera out of step is only labelled while you choose the shots.'));
      const astray = Object.entries(sync.out_of_step || {});
      if (astray.length) {
        const kept = director?.rotation?.kept_in || {};
        const said = node('p', `Out of step now: ${astray.map(([identifier, entry]) => `${cameras.find(c => c.id === identifier)?.name || identifier} (${Math.abs(entry.ms)} ms ${entry.ms > 0 ? 'behind' : 'ahead'}${entry.sure ? '' : ', read once'}${kept[identifier] ? `; kept in the shots: ${kept[identifier]}` : ''})`).join(', ')}.`);
        said.className = 'recording-warning'; syncPanel.append(said);
      }
      const scenesRow = node('p'); scenesRow.append(scenesButton(), ' ', namesButton(), node('small', scenesSaid ? ` ${scenesSaid}` : ' Makes a source, a scene and split screens in OBS for any camera that has none, and gives them the cameras\' names.')); syncPanel.append(scenesRow);
      const states = Object.values(sync.cameras || {}), reading = states.filter(s => s.latency_ms != null);
      let summary = sync.problem ? `OBS sync cannot run: ${sync.problem}.`
        : !reading.length ? 'OBS sync: no camera with a readable timing strip is streaming yet.'
        : `OBS sync: ${reading.filter(s => s.status === 'in sync' || s.status === 'corrected').length} of ${reading.length} streaming cameras aligned · all feeds held ${(sync.target_ms / 1000).toFixed(2)} s behind real life${sync.enabled ? '' : ' · measuring only, not correcting'}`;
      if ((sync.wandering || []).length) summary += ` · ${sync.wandering.map(identifier => cameras.find(c => c.id === identifier)?.name || identifier).join(', ')} wandering: held at a steady delay`;
      const line = node('p', summary); if (sync.problem || reading.some(s => s.status === 'out of sync')) line.className = 'recording-warning'; syncPanel.append(line);
      const audio = document.createElement('input'); audio.type = 'text'; audio.size = 18; audio.placeholder = 'none'; audio.value = sync.audio_input || '';
      savedTyped('audio_input', [audio], ([name]) => post({ audio_input: name.trim() || null }));
      const audioRow = node('label', 'Soundboard audio input in OBS (delayed to match the pictures) '); audioRow.append(audio); row('audio_input', audioRow);
      const most = sync.most_hold_ms || 3000;
      const hold = document.createElement('input'); hold.type = 'number'; hold.min = 0; hold.max = most; hold.step = 'any'; hold.value = sync.hold_ms || 0; hold.setAttribute('aria-label', 'Look-ahead in milliseconds');
      savedTyped('hold_ms', [hold], async ([wanted]) => { await post({ hold_ms: Number(wanted) }); holdAsked = Number(wanted); });
      // What is set, and where the cameras are now: the two differ for a few seconds after a change, and showing only
      // the second made a change that had been taken look as if it had not.
      const where = !sync.target_ms ? '' : holdAsked && Math.abs(sync.target_ms - holdAsked) >= 60 ? `(set to ${holdAsked} ms; the cameras are at ${sync.target_ms} ms and follow within about ten seconds)` : `(the cameras are at ${sync.target_ms} ms)`;
      if (holdAsked && sync.target_ms && Math.abs(sync.target_ms - holdAsked) < 60) holdAsked = 0;
      const holdRow = node('label', 'Look-ahead: keep the programme at least '); holdRow.append(hold, node('span', ` ms behind real life ${where}`)); row('hold_ms', holdRow); syncPanel.append(node('small', `0 to ${most}. 0 means no more than the slowest camera needs. More gives the shot chooser longer to look, and to change its mind, before a moment is on air; the recording and stream run that much later, and a shot chosen by hand lands that much ahead of what the audience sees. ${most > 6000 ? 'The camera relay holds it, compressed: about 3 MB a second for a 4K camera. A network camera over NDI is held in OBS as pictures instead, about 0.4 GB more for each second of a 4K one.' : 'With the camera relay off OBS holds it in system memory: at 5000 ms about 1.5 GB for a 4K camera and 0.65 GB for a 1440p one. Up to 8000 ms with the relay on.'}`));
      const called = identifier => cameras.find(c => c.id === identifier)?.name || identifier;
      // A camera that fell well behind after a stall: say so, and count down to the restart of its OBS source.
      for (const [identifier, state] of Object.entries(sync.cameras || {})) if (state.fell_behind_ms) {
        const due = (sync.pending_restarts || []).find(p => p.camera_id === identifier);
        const warn = node('p', `${called(identifier)} has fallen ${state.fell_behind_ms} ms behind its normal. ${due ? `Its OBS source restarts in ${Math.max(0, Math.round(due.at - Date.now() / 1000))} s: about 8 seconds without its picture, so cut away from it now.` : sync.enabled ? 'If it stays behind, its OBS source will be restarted.' : 'Switch automatic alignment on to have its OBS source restarted, or restart that source in OBS by hand.'}`);
        warn.className = 'recording-warning'; syncPanel.append(warn);
      }
      const good = reading.filter(s => s.status === 'in sync' || s.status === 'corrected').length, behind = Object.values(sync.cameras || {}).filter(s => s.fell_behind_ms).length;
      foldSaid('#timing-fold', sync.problem ? 'OBS sync cannot run' : [reading.length ? `${good} of ${reading.length} aligned` : 'nothing to line up yet', astray.length && `${astray.length} out of step`, behind && `${behind} fallen behind`, !sync.enabled && 'measuring only'].filter(Boolean).join(' · '), !!sync.problem || astray.length > 0 || behind > 0);
      const last = (sync.corrections || []).slice(-1)[0];
      if (last) syncPanel.append(node('small', last.restart ? `Last action ${new Date(last.at * 1000).toLocaleTimeString()}: restarted ${called(last.camera_id)}’s OBS source (it was ${last.was_ms - last.normal_ms} ms behind its normal).`
        : `Last correction ${new Date(last.at * 1000).toLocaleTimeString()}: ${called(last.camera_id)} delay ${last.from_ms} → ${last.to_ms} ms (was ${Math.abs(last.error_ms)} ms ${last.error_ms < 0 ? 'early' : 'late'}).`));
    });
    // One answer, kept current without being asked for: is everything ready? The PC and every camera together.
    const readyPanel = document.querySelector('#ready');
    await paint(readyPanel, ready && part === '/', async (readyPanel) => {
      readyPanel.replaceChildren(); readyPanel.className = `ready-${ready.state}`;
      const count = ready.worth_checking.length, counted = concert.counted(cameras).length;
      readyPanel.append(node('strong', ready.state === 'ok' ? 'Ready for a show' : ready.state === 'warn' ? `Ready, with ${count} thing${count === 1 ? '' : 's'} worth a look` : 'Not ready'));
      readyPanel.append(node('span', ready.state === 'ok' ? ` · this computer ${counted ? `and ${counted === 1 ? 'its camera' : `all ${counted} cameras`} ` : ''}checked${clocks_set_automatically ? ', clocks kept set' : ''}${counted ? '' : ' · no cameras paired yet'}` : ''));
      // Each with the button that opens its control (nav.js warningRows). While the show goes out, what threatens it comes
      // first and the rest is under Later; before it, what stops the show, then on asking what is worth a look.
      // What this page does itself is done from the row: OBS closed on this computer (obsapp.py; not offered while the
      // programme comes from the programme engine and OBS is not needed, obs.unneeded: a press would open what the show does
      // without), a camera OBS has no source for, and the programme's sound late against its picture (mixlate.py).
      const mixLate = (answer.system?.checks || []).find(check => check.id === 'programme_mix' && check.status !== 'ok' && check.detail.includes('start the mix afresh'));
      const here = {};
      if (concert.obsOn() && obs && obs.state === 'closed' && !obs.unneeded && (obs.can_start || obs.starting)) here['Start OBS'] = () => startObsButton(obs);
      if (concert.obsOn() && [...ready.stopping, ...ready.worth_checking].some(item => item.includes('Stream target'))) here['Refresh OBS scenes'] = () => scenesButton();
      if (mixLate) here['Start the mix afresh'] = () => mixRestartButton(Boolean(director?.recording || director?.streaming));
      const rows = concert.warningRows(answer, here), stopping = concert.warnings(answer).filter(item => item.status === 'fail').length;
      const calm = concert.goingOut(answer) && !concert.warnings(answer).some(item => item.threat);
      if (calm) {
        // One line: the bar has the warnings, each with its button.
        readyPanel.className = 'ready-ok'; const said = node('span', count ? ` · ${count} thing${count === 1 ? '' : 's'} for later, under the warnings in the bar above` : ` · this computer and ${counted === 1 ? 'its camera' : `all ${counted} cameras`} checked`);
        readyPanel.replaceChildren(node('strong', 'Nothing threatens the show now'), said);
      } else if (concert.goingOut(answer)) readyPanel.append(...rows);
      else {
        readyPanel.append(...(ready.state === 'fail' || readyOpen ? rows : rows.slice(0, stopping)));
        if (count && ready.state !== 'fail') { const more = node('button', readyOpen ? 'Hide' : `See the ${count}`); more.onclick = () => { readyOpen = !readyOpen; refresh(); }; readyPanel.append(more); }
      }
      // ...or under the list, where its row is not shown.
      const does = [...readyPanel.querySelectorAll('.warning-row button')].map(button => button.dataset.fix);
      for (const make of Object.values(here)) { const button = make(); if (!does.includes(button.dataset.fix)) readyPanel.append(button); }
      if (scenesSaid && !calm) readyPanel.append(node('p', scenesSaid));
      if (mixRestartSaid && (mixLate || mixRestartSaid.startsWith('The mix was not'))) readyPanel.append(node('p', mixRestartSaid));
      // The light no longer the one the colour LUTs in use were made in (lightsetups.py): its row is shown whether or not
      // the rest is unfolded or folded under Later, with its button to the Colour page's lighting setups.
      const light = concert.warnings(answer).find(item => item.id === 'colour_light');
      if (light && ![...readyPanel.querySelectorAll('.warning-row')].some(row => !row.closest('details:not([open])') && row.textContent.includes(light.text))) readyPanel.append(concert.warningRow(light));
    }, { loose: true });
    // Actions for every camera at once.
    const fleet = document.querySelector('#fleet');
    await paint(fleet, true, async (fleet) => {
      fleet.replaceChildren();
      const shown = concert.counted(cameras), online = shown.filter(c => c.online), FLEET = offered(phone_recording, cameras);
      const recordingNow = online.filter(c => c.telemetry?.recording).length;
      // Starting and stopping apart, so that one is not pressed for the other: the starts first and larger, then how the
      // cameras stand, then the stops in red in a box of their own further down.
      for (const [heading, actions] of [['Start', FLEET.filter(a => !a.danger)], ['Stop', [...FLEET.filter(a => a.danger)].sort((a, b) => FLEET.indexOf(b) - FLEET.indexOf(a))]]) {
        const row = node('div', ''); row.className = `fleet-row ${heading.toLowerCase()}`; row.setAttribute('role', 'group'); row.setAttribute('aria-label', `${heading} on every camera`);
        row.append(node('span', heading));
        let next = true;      // the filled button: the first start, in the order they are done, that a camera is waiting for
        for (const action of actions) {
          const count = cameras.filter(action.targets).length;
          const button = node('button', count ? `${action.label} (${count})` : action.label);
          if (action.danger) button.className = 'danger';
          else if (count && next) { button.className = 'primary'; next = false; }
          button.disabled = !count || fleetBusy;
          button.title = count ? cameras.filter(action.targets).map(c => c.name).join(', ') : 'No camera needs this right now';
          button.onclick = () => fleetAction(action, cameras);
          row.append(button);
        }
        fleet.append(row);
        if (heading === 'Start') fleet.append(node('p', fleetBusy ? (fleetNote || 'Working…') : `${online.length} of ${shown.length} cameras online · armed ${online.filter(armedNow).length} · streaming ${online.filter(streamingNow).length}${phone_recording || recordingNow ? ` · recording on the phone ${recordingNow}` : ''}`));
      }
      if (fleetNote && !fleetBusy) { const note = node('p', fleetNote); note.className = fleetNote.includes('FAILED') || fleetNote.includes('Not included') ? 'recording-warning' : 'activity done'; fleet.append(note); }
      const streaming = online.filter(streamingNow).length, armed = online.filter(armedNow).length, short = shown.filter(c => c.online && c.thermal?.projection?.lasts_show === false).length;
      foldSaid('#all-cameras', [fleetBusy ? 'working…' : !shown.length ? 'none paired yet' : streaming ? `${streaming === shown.length ? '' : `${streaming} of `}${shown.length} streaming` : armed ? `none streaming, ${armed} armed` : 'none streaming',
        recordingNow && `${recordingNow} recording on the phone`, short && `${short} may not last the show`].filter(Boolean).join(' · '), !!short);
      openAllCameras(streaming, concert.goingOut(answer));
    });
    // The recordings on this computer: the programme, each camera's own file of it with the edit, and the colour LUTs that go with them.
    const pcPanel = document.querySelector('#pc-recordings');
    await paint(pcPanel, director, async (pcPanel) => {
      let colour = null;
      if (!operator) try { colour = await api('/api/colour'); } catch (error) { colour = null; }
      const clock = seconds => `${Math.floor(seconds / 3600) ? `${Math.floor(seconds / 3600)}:` : ''}${String(Math.floor(seconds / 60) % 60).padStart(Math.floor(seconds / 3600) ? 2 : 1, '0')}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
      pcPanel.replaceChildren(node('h2', 'Programme recordings'));
      const where = node('p', `${director.recorder === 'engine' || !concert.obsOn() ? `The programme engine records the programme${withObs(' (OBS stays idle)')}` : 'OBS records the programme'} into ${director.folder}. Recording is started and stopped on the `); const showLink = document.createElement('a'); showLink.href = window.concert.at('/'); showLink.textContent = 'Live page'; where.append(showLink, node('span', '.')); pcPanel.append(where);
      if (director.folder_problem) { const lost = node('p', `${director.recording ? 'The programme is no longer being recorded' : 'Nothing can be recorded'}: ${director.folder_problem}. Connect it, or choose another folder below.`); lost.className = 'recording-warning'; pcPanel.append(lost); }
      // Where the programme is recorded, and the drives connected now, each a press away (POST /api/settings/recordings-folder).
      if (!operator) {
        let places = null; try { places = await api('/api/settings/recordings-folder'); } catch (error) { places = null; }
        if (places) {
          const form = document.createElement('form'); form.id = 'recordings-folder';
          const label = node('label', 'Record into '), path = document.createElement('input'); path.type = 'text'; path.size = 48; path.required = true; path.spellcheck = false; path.autocomplete = 'off'; path.setAttribute('aria-label', 'Recordings folder');
          path.value = folderDraft ?? places.folder; path.oninput = () => { folderDraft = path.value; };
          const save = node('button', folderSaving ? 'Checking the folder…' : 'Save folder'); save.type = 'submit'; save.disabled = folderSaving || !!director.recording; label.append(path);
          const browse = node('button', 'Browse…'); browse.type = 'button'; browse.disabled = save.disabled; browse.onclick = async () => { const got = await window.concert.browse({ title: 'Where should recordings go?', start: places.problem ? null : places.folder, ok: 'Record into this folder' }); if (got) { path.value = folderDraft = got.path; form.requestSubmit(); } };
          form.append(label, browse, save);
          form.onsubmit = async event => {
            event.preventDefault(); folderSaving = true; save.disabled = true; save.textContent = 'Checking the folder…';
            try { const saved = await api('/api/settings/recordings-folder', { method: 'POST', body: JSON.stringify({ path: path.value }) }); folderDraft = null; folderSaid = { ok: true, text: `Recording into ${saved.folder}. ${saved.note}` }; }
            catch (error) { folderSaid = { ok: false, text: error.message }; }
            folderSaving = false; document.activeElement?.blur(); refresh();
          };
          pcPanel.append(form);
          for (const drive of places.drives.filter(d => places.folder !== d.path && !places.folder.startsWith(`${d.path}/`))) {
            const use = node('button', `Use ${drive.name}`); use.type = 'button'; use.disabled = folderSaving || !!director.recording;
            use.onclick = () => { path.value = `${drive.path}/MCVSAID/Program`; folderDraft = path.value; form.requestSubmit(); };
            const row = node('p', ''); row.append(use, node('span', ` ${(drive.free / 1073741824).toFixed(0)} GB free`)); pcPanel.append(row);
          }
          if (director.recording) pcPanel.append(node('small', 'The folder can be changed once the recording is stopped.'));
          if (folderSaid) { const said = node('p', folderSaid.text); said.className = folderSaid.ok ? 'activity done' : 'recording-warning'; pcPanel.append(said); }
        }
      }
      if (director.recording) { const now = node('p', `Recording now: ${clock(director.recording.seconds)} · ${(director.recording.bytes / 1048576).toFixed(0)} MiB · ${director.recording.cuts} shot${director.recording.cuts === 1 ? '' : 's'} logged`); now.className = 'activity running'; pcPanel.append(now); }
      // What the relay still keeps of recordings whose camera files were never made (a restart part way, a full disk):
      // how big, and a press to make the files or let it go (POST /api/relay/kept).
      for (const kept of director.kept_spool || []) {
        const at = seconds => new Date(seconds * 1000).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
        const item = node('article', ''); item.className = 'recording-item';
        item.append(node('h3', `Camera streams kept: the recording begun ${at(kept.since)}`));
        const size = kept.bytes >= 1073741824 ? `${(kept.bytes / 1073741824).toFixed(1)} GB` : `${(kept.bytes / 1048576).toFixed(0)} MB`;
        const line = node('p', `The camera relay keeps ${size} of ${kept.cameras} camera${kept.cameras === 1 ? '' : 's'}’ streams of it${kept.until ? `, to ${at(kept.until)}` : ''}: ${kept.why || (kept.state === 'left' ? 'some camera files could not be made' : 'its camera files were not made')}. `
          + `Kept until you make its camera files or let it go, or the next recording begins.`);
        line.className = 'recording-warning'; item.append(line);
        item.append(node('small', kept.programme ? `Its programme: ${kept.programme}` : 'Its programme recording is not in the recordings folder: the camera files cannot be made without it.'));
        if (!operator) {
          const row = node('p', ''), make = document.createElement('button'), drop = document.createElement('button');
          make.textContent = 'Make its camera files'; make.disabled = !kept.programme || !!director.recording;
          if (director.recording) make.title = 'Not while the programme is being recorded: make them once it stops';
          drop.textContent = `Let it go (frees ${size})`;
          const act = async (what, ask) => {
            if (ask && !await concert.sure(ask, { ok: 'Let it go', danger: true })) return;
            make.disabled = drop.disabled = true;
            try { await api('/api/relay/kept', { method: 'POST', body: JSON.stringify({ since: kept.since, do: what }) }); }
            catch (error) { concert.fail(error); }
            refresh();
          };
          make.onclick = () => act('make');
          drop.onclick = () => act('release', `Remove the ${size} of camera streams kept from this recording? Its camera files can no longer be made. The programme recording itself is not touched.`);
          row.append(make, node('span', ' '), drop); item.append(row);
        }
        pcPanel.append(item);
      }
      const finished = [...(director.finished || [])].reverse();
      if (!finished.length) pcPanel.append(node('p', 'No programme has been recorded since the manager last started. The last five are listed here.'));
      for (const done of finished) {
        const item = node('article', ''); item.className = 'recording-item';
        item.append(node('h3', (done.file || '').split('/').pop() || 'Recording'));
        const summary = node('p', done.ok ? `${done.stopped ? `${new Date(done.stopped * 1000).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })} · ` : ''}${clock(done.seconds || 0)} · ${((done.bytes || 0) / 1048576).toFixed(0)} MiB · ${done.video}${done.audio ? ` + ${done.audio} sound` : ' · NO SOUND TRACK'} · ${done.cuts} shot${done.cuts === 1 ? '' : 's'} in its cut log` : `This recording has a problem: ${done.detail}`);
        summary.className = done.ok && done.audio ? 'activity done' : 'recording-warning'; item.append(summary, node('small', done.file));
        if (done.cut_log) item.append(node('small', `Cut log: ${done.cut_log}`));
        const files = done.camera_files;
        if (files) {
          const problems = Object.entries(files.problems || {});
          const line = node('p', files === 'being made' || files.state === 'making' ? 'Each camera’s own file of it, and the edit (EDL), are being made…'
            : files.state === 'made' ? `Camera files: ${files.cameras} in “${files.folder}”, with the cuts as an edit in ${files.edl}${files.multicam ? `, and every camera on one timeline in ${files.multicam.fcpxml} (Final Cut) and ${files.multicam.xml} (Premiere, Resolve)` : ''}${problems.length ? `. Not made: ${problems.map(([name, why]) => `${name} (${why})`).join('; ')}` : ''}.`
            : `The camera files could not be made: ${files.problem}`);
          if (files.state === 'failed' || problems.length) line.className = 'recording-warning';
          item.append(line);
          const still = Object.entries(files.still_kept || {});
          if (still.length) {
            const left = node('p', `Still on this computer until the next recording begins, as the relay received it: ${still.map(([name, folder]) => `${name} (${folder})`).join('; ')}.`);
            left.className = 'recording-warning'; item.append(left);
          }
        } else item.append(node('small', 'No camera files: camera files (below) were off while it was recorded.'));
        // Its credits (credits.py): what stands of them, and the page they are filled in on.
        if (done.ok && done.credits) {
          const line = node('p', done.credits === 'carried' ? 'Its credits were carried over from the show before: check them. ' : done.credits === 'empty' ? 'Nobody was in its credits when it stopped. ' : ''), go = document.createElement('a');
          go.href = window.concert.at(`/credits#${encodeURIComponent((done.file || '').split('/').pop())}`); go.className = 'button'; go.textContent = 'Credits ›';
          line.append(go); item.append(line);
        }
        // Its social cut, and the editor, a press away (the page of their own in the Library).
        if (done.ok && files?.state === 'made') {
          const name = (done.file || '').split('/').pop(), go = document.createElement('a');
          go.href = window.concert.at(`/social-cuts#${encodeURIComponent(name)}`); go.className = 'button'; go.textContent = 'Social cut and editor ›';
          const line = node('p', ''); line.append(go); item.append(line);
          // Its cut changed by hand, in the editor of the imported shows (importedreview.js): it opens files of this computer.
          if (role === 'admin' && !window.concertDemo) { const edit = node('button', 'Edit the recording'); edit.type = 'button'; edit.onclick = async () => { edit.disabled = true; try { await window.concertReview.edit(name); } catch (error) { concert.fail(error); } edit.disabled = false; }; line.append(node('span', ' '), edit); }
        }
        pcPanel.append(item);
      }
      if (colour) {
        const graded = colour.cameras.filter(c => c.calibration), link = document.createElement('a'); link.href = '/colour'; link.textContent = 'Colour page';
        const line = node('p', graded.length ? `${graded.map(c => c.name).join(', ')} ${graded.length === 1 ? 'has a LUT' : 'have LUTs'} from a colour chart, copied beside ${graded.length === 1 ? 'its' : 'their'} camera files so the edit can match the programme. Calibrate on the `
          : 'No camera has been calibrated from a colour chart, so camera files come without a LUT. Calibrate on the ');
        line.append(link, node('span', '.')); pcPanel.append(node('h3', 'Colour LUTs'), line);
      }
    });
    // Battery protection: each charging phone holds its battery short of full where it can, which keeps it cooler. On by default.
    const batteryPanel = document.querySelector('#battery');
    await paint(batteryPanel, battery_protect !== undefined, async (batteryPanel) => {
      batteryPanel.replaceChildren(node('h3', 'Battery protection'));
      const label = node('label', ''); const box = document.createElement('input'); box.type = 'checkbox'; box.checked = !!battery_protect;
      box.onchange = async () => { try { await api('/api/settings/battery-protection', { method: 'POST', body: JSON.stringify({ enabled: box.checked }) }); } catch (error) { concert.fail(error); } refresh(); };
      label.append(box, node('span', ' While a phone is charging (on its Ethernet hub, say), hold its battery at about 80–85% instead of full'));
      batteryPanel.append(label, node('small', ' A battery charged to full adds to a camera’s heat over a long show, and kept full and hot it wears out fastest. Each phone uses its own charge limit, switched on after 30 s on power, and gets its own setting back 2 minutes after it is unplugged. Phones are allowed to do this when set up over USB.'));
      const said = c => {
        const g = c.telemetry?.battery_protection;
        if (!g) return 'needs a newer app';
        if (!g.supported) return `not possible: ${g.why_not}`;
        if (!g.allowed) return 'not allowed yet: run its set-up again over USB';
        if (g.error) return `failed: ${g.error}`;
        if (g.effect === 'not_holding') return `on, but still charging past ${g.limit_percent}%`;
        const how = `using the phone’s ${g.method === 'protect_battery' ? 'battery protection' : g.method === 'charge_optimization_mode' ? 'charge optimisation' : 'own setting'}${g.verified ? '' : ', not confirmed on this phone'}`;
        return g.on === true ? `on, ${how}${g.effect === 'holding' ? ', holding the charge back' : ''}` : g.on_power ? `switching on, ${how}` : `can be switched on, ${how}; not charging now`;
      };
      if (paired.length) { const list = node('ul', ''); for (const c of paired) list.append(node('li', `${c.name}: ${said(c)}`)); batteryPanel.append(list); }
    });
    // Silence while armed: each phone's microphone feeds the show, so the phone itself plays nothing. On by default.
    const silencePanel = document.querySelector('#silence');
    await paint(silencePanel, phone_silence !== undefined, async (silencePanel) => {
      silencePanel.replaceChildren(node('h3', 'Silence while armed'));
      const label = node('label', ''); const box = document.createElement('input'); box.type = 'checkbox'; box.checked = !!phone_silence;
      box.onchange = async () => { try { await api('/api/settings/phone-silence', { method: 'POST', body: JSON.stringify({ enabled: box.checked }) }); } catch (error) { concert.fail(error); } refresh(); };
      label.append(box, node('span', ' While a phone is armed, keep it from playing any sound or vibrating: no notifications, calls, alarms, key or charging sounds'));
      silencePanel.append(label, node('small', ' Its microphone feeds the show, so anything the phone plays could be heard in the recording. Each phone switches Do Not Disturb to total silence and mutes its sounds as it arms (as device owner), turns touch vibration off where it was set up over USB, and gets its owner’s settings back 10 s after it is disarmed. Recording is not affected.'));
      const said = c => {
        const q = c.telemetry?.phone_silence;
        if (!q) return 'needs a newer app';
        if (!q.can?.do_not_disturb) return `cannot: ${q.missing}`;
        if (q.error) return `failed: ${q.error}`;
        const vibration = q.can.touch_vibration ? '' : '; touch vibration stays on (set it up again over USB)';
        if (!q.armed) return `ready, not armed${vibration}`;
        return (q.silenced ? 'silenced' : q.level === 'partly' ? 'partly silenced' : 'not silenced') + vibration;
      };
      if (paired.length) { const list = node('ul', ''); for (const c of paired) list.append(node('li', `${c.name}: ${said(c)}`)); silencePanel.append(list); }
    });
    // Recording on the phones: off, since they only stream and the camera relay keeps each one's file on this computer.
    const recordingPanel = document.querySelector('#phone-recording');
    await paint(recordingPanel, phone_silence !== undefined, async (recordingPanel) => {
      recordingPanel.replaceChildren(node('h3', 'Recording on the phones'));
      const label = node('label', ''); const box = document.createElement('input'); box.type = 'checkbox'; box.checked = !!phone_recording;
      box.onchange = async () => { try { await api('/api/settings/phone-recording', { method: 'POST', body: JSON.stringify({ enabled: box.checked }) }); } catch (error) { concert.fail(error); } refresh(); };
      label.append(box, node('span', ' Show the buttons that start recording on the phones themselves'));
      recordingPanel.append(label, node('small', ' Off, the phones only stream: the programme is recorded on this computer, and the camera relay can keep each camera’s own file here. Recording on a phone as well runs a second encoder, which makes it hotter. A phone that is recording always shows its Stop. This changes only what the dashboard shows.'));
    });
    // Power (plug.py): the smart plugs the coolers' and gimbals' USB charger hubs are on, each with what is on its
    // charger, switched from here and nowhere else. Set up by an administrator; switched by operators too, here and
    // from the Cameras page once a plug is set up.
    if (power && !powerDirty) drawPower(power, operator);          // not under something typed or ticked and not yet saved
    // This computer kept awake through a show (keepawake.py): on the Power page, and a word on the Show page when it matters.
    if (keep_awake && !editing(awakePanel) && !awakeAdding) drawKeepAwake(keep_awake);   // not under a time being added
    if (keep_awake) drawAwakeAlert(keep_awake);
    const plugged = !!power?.plugs.some(p => p.configured);
    document.querySelector('#power-fold').hidden = part !== '/cameras' || !plugged; if (plugged) drawPlugSwitches(power);
    // Which app version the manager offers, and whether cameras take it by themselves.
    const panel = document.querySelector('#release');
    await paint(panel, true, async (panel) => {
      panel.replaceChildren(node('h2', 'Camera app'));
      // Only phones run the camera app: a network camera has no version to report, so it is never counted or named here.
      const phones = cameras.filter(c => c.kind !== 'network');
      if (release === undefined) { /* manager not yet restarted with update support */ }
      else if (!release) {
        panel.append(node('p', 'App updates: no release published. Bring the newest build from GitHub below, or publish a file with the manager’s “release” command.'));
        // With nothing published to compare against, still say when the cameras differ from each other.
        const seen = [...new Set(phones.map(c => c.app?.version_name || 'not reported'))];
        if (seen.length > 1) { const warn = node('p', `Cameras are on different app versions: ${phones.map(c => `${c.name} ${c.app?.version_name || 'not reported'}`).join('; ')}.`); warn.className = 'recording-warning'; panel.append(warn); }
      }
      else {
        const behind = phones.filter(c => c.app?.update_available).length;
        panel.append(node('p', `App release offered to cameras: ${release.version_name} · ${behind ? `${behind} camera${behind === 1 ? '' : 's'} not on it yet` : 'all paired cameras are on it'}`));
        const odd = phones.filter(c => versionOf(c, release).mismatch);
        if (odd.length) { const warn = node('p', `App version mismatch: ${odd.map(c => `${c.name} is on ${c.app?.version_name || 'an older, unreported version'}`).join('; ')}. Published: ${release.version_name}.`); warn.className = 'recording-warning'; panel.append(warn); }
        const label = node('label', ''); const box = document.createElement('input'); box.type = 'checkbox'; box.checked = !!app_auto_update;
        box.onchange = async () => { try { await api('/api/settings/app-auto-update', { method: 'POST', body: JSON.stringify({ enabled: box.checked }) }); } catch (error) { concert.fail(error); } refresh(); };
        label.append(box, node('span', ' Update unarmed cameras automatically, one at a time')); panel.append(label);
        // Update now: every camera that can take the release without interrupting a stream or recording.
        const ready = cameras.filter(c => c.online && c.app?.can_update), waiting = cameras.filter(c => c.app?.update_available && !(c.online && c.app?.can_update));
        const all = node('button', ready.length ? `Update ${ready.length} camera${ready.length === 1 ? '' : 's'} now` : 'Update cameras now');
        all.disabled = !ready.length || updatingAll; all.className = 'primary';
        all.onclick = async () => {
          if (!await concert.sure(`Update ${ready.map(c => c.name).join(', ')} to ${release.version_name} now, one after another? Each disarms, disconnects for about half a minute and comes back unarmed.`, { ok: `Update ${ready.length} camera${ready.length === 1 ? '' : 's'}` })) return;
          updatingAll = true; refresh();
          const failures = [];
          for (const camera of ready) { const failure = await updateCamera(camera, release, false); if (failure) { failures.push(`${camera.name}: ${failure}`); break; } }
          updatingAll = false;
          result.textContent = failures.length ? `Update stopped. ${failures.join('; ')}` : `Updated ${ready.length} camera${ready.length === 1 ? '' : 's'} to ${release.version_name}.`;
          refresh();
        };
        panel.append(all);
        if (!ready.length && !waiting.length) panel.append(node('small', ' Nothing to update: every paired camera is on this release.'));
        for (const camera of waiting) panel.append(node('small', ` ${camera.name}: ${!camera.online ? 'offline' : camera.app.blocked_reason || 'not ready'}.`));
        if (release.halted) { const stop = node('p', `Automatic updates are paused for this release: ${release.halted}. Check that camera, then untick and tick the box to continue.`); stop.className = 'recording-warning'; panel.append(stop); }
      }
      // Bringing a newer app from GitHub: looking is one button, publishing another, because the cameras start taking a published release.
      if (!operator && release !== undefined) {
        const look = node('button', githubBusy ? 'Working…' : 'Check GitHub for a newer app'); look.disabled = githubBusy;
        look.onclick = async () => { githubBusy = true; refresh(); try { githubApp = await api('/api/app-release/github'); } catch (error) { githubApp = { problem: error.message }; } githubBusy = false; refresh(); };
        panel.append(look);
        if (githubApp?.problem) { const said = node('p', `Could not check GitHub: ${githubApp.problem}`); said.className = 'recording-warning'; panel.append(said); }
        else if (githubApp && !githubApp.newest) panel.append(node('small', ' GitHub has no app release yet.'));
        else if (githubApp && !githubApp.newer) panel.append(node('small', ` Newest on GitHub: ${githubApp.newest.tag}. The manager already offers it.`));
        else if (githubApp) {
          const tag = githubApp.newest.tag, when = new Date(githubApp.newest.published_at).toLocaleString();
          const publish = node('button', `Publish ${tag} to the cameras`); publish.disabled = githubBusy;
          publish.onclick = async () => {
            const then = app_auto_update ? 'Automatic updates are on: unarmed cameras start taking it, one at a time, within a minute. Cameras that are streaming or recording wait.' : 'Automatic updates are off: cameras take it when you press “Update cameras now”.';
            if (!await concert.sure(`Publish ${tag} as the app offered to the cameras? ${then}`, { ok: 'Publish to the cameras' })) return;
            githubBusy = true; refresh();
            try { const done = await api('/api/app-release/github', { method: 'POST', body: JSON.stringify({ tag }) }); result.textContent = `Published app ${done.published.version_name} from ${tag}.`; githubApp = null; }
            catch (error) { concert.fail(error); }
            githubBusy = false; refresh();
          };
          panel.append(node('p', `GitHub has a newer app: ${tag}, built ${when}${githubApp.published ? `; the cameras are offered ${githubApp.published.version_name}` : ''}.`), publish);
        }
      }
    });
    // A live region: written to only when its words change, a reading moving by a digit being no news to a screen reader.
    await paint(document.querySelector('#recording-alerts'), true, async alerts => {
    if (director?.folder_problem) {
      const alert = node('p', `${director.recording ? 'The programme is no longer being recorded' : 'Nothing can be recorded'}: ${director.folder_problem}. Connect it, or `);
      const link = document.createElement('a'); link.href = window.concert.at('/recordings'); link.textContent = 'choose another folder'; alert.append(link, node('span', '.'));
      alert.className = 'recording-warning'; alert.id = 'folder-problem'; alerts.append(alert);
    }
    for (const camera of cameras) {
      if (camera.telemetry?.recording_warning) {
        const alert = node('p', `${camera.name}${camera.online ? '' : ' (last reported)'}: ${camera.telemetry.recording_warning}`);
        alert.className = 'recording-warning'; alerts.append(alert);
      }
      const heat = heatMessage(camera);
      if (heat && (heatOf(camera).level !== 'warm' || !camera.online)) { const alert = node('p', `${camera.name} ${heat}`); alert.className = 'recording-warning'; alerts.append(alert); }
    }
    }, { loose: true });
    // Band profiles: who is where on stage, kept by name and loaded in one step when the same band is back.
    const bandPanel = document.querySelector('#bands');
    await paint(bandPanel, part === '/cameras', async (bandPanel) => {
      let kept = null; try { kept = await api('/api/bands'); } catch (error) { kept = null; }
      if (!kept) return false;                    // no answer: what shows stays
      if (kept) {
        const ask = async (body, said) => { try { const answer = await api('/api/bands', { method: 'POST', body: JSON.stringify(body) }); bandSaid = said ? said(answer) : ''; return answer; } catch (error) { bandSaid = error.message; return null; } finally { refresh(); } };
        const loaded = kept.bands.find(band => band.id === kept.loaded);
        const profile = words().profile; bandPanel.replaceChildren();
        const heading = document.querySelector('#bands-fold h2'); if (heading.textContent !== `${capital(profile)} profiles`) heading.textContent = `${capital(profile)} profiles`;
        foldSaid('#bands-fold', loaded ? `set up for ${loaded.name}${kept.changed ? ', with changes not saved' : ''}` : kept.bands.length ? `${kept.bands.length} saved, none loaded` : 'none saved yet');
        bandPanel.append(node('p', loaded ? `Set up for ${loaded.name}${kept.changed ? ', with changes made since that are not saved to it' : ''}.` : kept.bands.length ? `No ${profile} profile is loaded. Load one, or set the cameras up above and save it as one.` : `Set up what each camera shows on its card, then save it as a ${profile} profile to bring it back in one step next time.`));
        if (kept.bands.length) {
          const pick = document.createElement('select'); pick.setAttribute('aria-label', `${capital(profile)} profile`);
          for (const band of kept.bands) { const option = document.createElement('option'); option.value = band.id; option.textContent = `${band.name} · ${band.cameras} camera${band.cameras === 1 ? '' : 's'}${band.instruments.length ? `: ${band.instruments.map(key => (director?.instruments || []).find(i => i[0] === key)?.[1] || director?.role_names?.[key] || key.replace(/^custom:/, '')).join(', ')}` : ''}`; option.selected = band.id === (bandPicked || kept.loaded || kept.bands[0].id); pick.append(option); }
          pick.onchange = () => { bandPicked = pick.value; };
          const chosen = () => kept.bands.find(band => band.id === pick.value);
          const load = node('button', 'Load'); load.onclick = async () => { const band = chosen(); if (!kept.changed && !loaded || await concert.sure(`Set the cameras up for ${band.name}? What each camera shows, the stage picture and the zoom choices are replaced. How they are now is kept as a restore point.`, { ok: `Set up for ${band.name}` })) ask({ load: band.id }, answer => `Set up for ${answer.loaded.name}.${answer.loaded.left_out ? ` ${answer.loaded.left_out} thing${answer.loaded.left_out === 1 ? '' : 's'} in the profile ${answer.loaded.left_out === 1 ? 'is' : 'are'} for cameras this location no longer has, and ${answer.loaded.left_out === 1 ? 'was' : 'were'} left out.` : ''}`); };
          const over = node('button', 'Save over it'); over.onclick = async () => { const band = chosen(); if (await concert.sure(`Replace the profile for ${band.name} with how the cameras are set up now?`)) ask({ save_over: band.id }, () => `Saved over ${band.name}.`); };
          const rename = node('button', 'Rename'); rename.onclick = async () => { const band = chosen(); const got = await concert.ask({ title: `Rename this ${profile} profile`, fields: [{ name: 'name', label: 'Name', value: band.name }], ok: 'Rename' }); const name = got?.name?.trim(); if (name && name !== band.name) ask({ rename: { id: band.id, name } }); };
          const remove = node('button', 'Remove'); remove.className = 'danger'; remove.onclick = async () => { const band = chosen(); if (await concert.sure(`Remove the ${profile} profile for ${band.name}? The cameras stay set up as they are; only the saved profile goes.`)) { bandPicked = ''; ask({ remove: band.id }, () => `Removed the profile for ${band.name}.`); } };
          const row = node('div', ''); row.append(pick, load, over, rename, remove); bandPanel.append(row);
        }
        const name = document.createElement('input'); name.type = 'text'; name.maxLength = 60; name.placeholder = `${capital(profile)} name`; name.setAttribute('aria-label', `Name for a new ${profile} profile`);
        const save = node('button', `Save as a new ${profile} profile`); save.onclick = async () => { if (!name.value.trim()) { bandSaid = `Give the ${profile} profile a name.`; refresh(); return; } const done = await ask({ save: name.value.trim() }, () => `Saved as ${name.value.trim()}.`); if (done) { bandPicked = ''; name.value = ''; name.blur(); refresh(); } };
        name.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); save.click(); } });
        const saveRow = node('div', ''); saveRow.append(name, save); bandPanel.append(saveRow);
        bandPanel.append(node('small', `A ${profile} profile keeps what each camera shows, its solo zoom, the stage picture, the ${words().crowd} camera, the default shot, the zoom choices and your wishes for the shots. It belongs to this location, since it is written in terms of its cameras. The kind of event is not part of it: that is chosen under the name in the side bar.`));
        if (bandSaid) { const line = node('p', bandSaid); if (/already|No such|Give /.test(bandSaid)) line.className = 'recording-warning'; bandPanel.append(line); }
      }
    });
    // Every paired camera, in use here or not: where a camera is set aside, brought back or removed.
    const pairedPanel = document.querySelector('#paired-cameras');
    await paint(pairedPanel, true, async (pairedPanel) => {
      pairedPanel.replaceChildren(node('h3', 'Paired cameras'));
      if (!paired.length) pairedPanel.append(node('p', 'No cameras are paired at this location yet.'));
      for (const camera of paired) {
        const row = node('div', ''); row.className = 'paired-camera';
        row.append(node('span', `${camera.name} · slot ${camera.slot} · ${camera.online ? 'connected' : 'offline'}${camera.in_use === false ? ' · set aside here' : ''}`));
        if (role === 'admin') row.append(renameButton(camera), asideButton(camera), removeButton(camera));
        pairedPanel.append(row);
      }
      pairedPanel.append(node('small', 'A camera this location does not use is set aside: it stays paired, for another location or another time. Removing a camera unpairs it for good; its recordings stay.'));
    });
    // On System › Cameras (they were on the Show page until 2026-11-13: setting-up work, not a show's).
    if (pairedPanel && role === 'admin' && part === '/system' && systemTab === 'devices') {
      // Coolers, all at once: forget them all, or let every phone go of its own and give each cooler to the phone that hears
      // it loudest (the one it is clamped to). The work is the manager's; this shows how it goes and what it did.
      const cooled = cameras.filter(c => c.telemetry?.capabilities?.cooler);
      let box = document.querySelector('#coolers-all');
      if (!box) { box = node('article', ''); box.id = 'coolers-all'; pairedPanel.after(box); }
      box.hidden = !cooled.length;
      if (cooled.length) {
        box.replaceChildren(node('h3', 'Coolers'), node('p', 'Every camera\'s cooler at once, for setting up or packing away. One camera\'s cooler is on its card (Cameras page).'));
        try { coolerJob = await api('/api/coolers/job'); } catch (error) { /* the last one known stands */ }
        const running = coolerJob?.state === 'running';
        const row = node('div', ''); row.className = 'fleet-row coolers'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Coolers on every camera');
        const start = async (action, question) => {
          if (!await concert.sure(question, { ok: action === 'repair' ? 'Re-pair' : 'Forget all', danger: action === 'forget' })) return;
          try { coolerJob = await api(`/api/coolers/${action}`, { method: 'POST', body: '{}' }); } catch (error) { concert.fail(error); }
          refresh();
        };
        const repair = node('button', 'Re-pair all coolers'); repair.disabled = running;
        repair.title = 'Every phone lets go of its cooler and looks for 10 s; each cooler then goes to the phone that hears it loudest. Phones streaming or recording keep theirs.';
        repair.onclick = () => start('repair', `Re-pair all coolers?\n\nEvery phone that is not streaming or recording lets go of its cooler and looks for 10 seconds. Each cooler then goes to the phone that hears it loudest, which is the one it is clamped to. It takes about half a minute.\n\nSwitch every cooler on and close the Black Shark app on the phones first.`);
        const forget = node('button', 'Forget all coolers'); forget.className = 'danger'; forget.disabled = running;
        forget.title = 'Every phone lets go of its cooler (an offline one, when it is next connected).';
        forget.onclick = () => start('forget', `Forget all coolers?\n\nEvery phone lets go of its cooler; one that is offline does when it is next connected. A phone does not take back the cooler it let go of.`);
        row.append(repair, forget);
        box.append(row);
        if (coolerJob?.state) {
          const word = coolerJob.kind === 'repair' ? 'Re-pairing coolers' : 'Forgetting coolers';
          const lines = [running ? `${word}: ${coolerJob.step || 'working'}…` : `${word}: ${coolerJob.state === 'done' ? 'done' : 'failed'}`];
          for (const d of coolerJob.done || []) lines.push(d.cooler ? `${d.camera}: ${d.name || 'cooler'} ${d.cooler.slice(-5)} (${d.how})` : coolerJob.kind === 'repair' ? `${d.camera}: no cooler heard` : `${d.camera}: let go`);
          for (const s of coolerJob.skipped || []) lines.push(`Left as it was: ${s}`);
          for (const f of coolerJob.failed || []) lines.push(`FAILED: ${f}`);
          if (coolerJob.unclaimed?.length) lines.push(`Heard but given to no phone: ${coolerJob.unclaimed.join(', ')}`);
          const note = node('pre', lines.join('\n')); note.className = coolerJob.failed?.length ? 'recording-warning' : 'activity done'; box.append(note);
        }
      }
    }
    const grid = document.querySelector('#cameras');
    window.studioCameras = cameras;                  // for Creator Studio's preview (creator.js)
    if (document.activeElement !== document.querySelector('#camera-capacity')) document.querySelector('#camera-capacity').value = camera_capacity;
    // Each card is built on its own and put in only if it built: one camera's odd value leaves the others as they were.
    await paint(grid, true, async grid => {
    for (let slot = 1; slot <= camera_capacity; slot++) {
      try {
      const camera = paired.find(c => c.slot === slot);
      if (camera?.in_use === false) continue;              // set aside here: in the short list below, not a card
      if (camera && isStageBeacon(camera)) continue;      // a stage beacon: a line below, not a card
      const card = node('article', ''); card.className = 'camera-card'; if (camera) card.id = `card-${camera.id}`;       // gone to by the warnings (nav.js cameraFix)
      // The card is a summary: name, a chip per fact, temperature, battery and storage, whether it is ready, anything
      // wrong, and the next step. Everything else is under "Controls and settings", in groups, each opened when wanted.
      const key = camera ? camera.id : `slot-${slot}`;
      const head = node('div', ''), titled = node('div', ''), chips = node('p', ''), facts = node('p', ''), alerts = node('div', ''), actions = node('div', '');
      head.className = 'card-head'; chips.className = 'chips'; facts.className = 'facts'; alerts.className = 'card-alerts'; actions.className = 'card-actions';
      titled.append(node('h2', camera ? camera.name : `Camera ${slot} — not paired`), chips); head.append(titled); card.append(head);
      const chip = (text, kind = '') => { const made = node('span', text); made.className = `chip ${kind}`; chips.append(made); return made; };
      const more = fold(`${key}:more`, 'Controls and settings'); more.classList.add('card-more');
      // A line that warns is said on the summary, never folded away; the same line when all is well goes under the fold.
      const put = line => (line.classList.contains('recording-warning') ? alerts : more).append(line);
      const shots = fold(`${key}:shows`, 'What it shows'), picture = fold(`${key}:picture`, 'Picture & stream'), upkeep = fold(`${key}:upkeep`, 'Maintenance');
      if (camera && director?.event_mode?.mode === 'creator') {
        // Creator Studio: which framing it leads with, for anyone (shows.js, as on the Operate page); then the rest of its
        // Studio settings, the administrator's (creator.js).
        const made = window.whatItShows.build(camera, director, { words, studio: studioSummary, framing: async (id, framing) => {
          try { await api(`/api/cameras/${encodeURIComponent(id)}/framing`, { method: 'POST', body: JSON.stringify({ framing }) }); } catch (error) { concert.fail(error); } refresh(); } });
        shots.append(...made.element.childNodes);
        shots.querySelector('summary').append(node('span', ` · ${made.summary}`));
        if (concert.role === 'admin' && window.studioCard) window.studioCard(camera, shots);
      } else if (camera && concert.role === 'admin') {
        // Particular people, rather than instruments: reference pictures of consenting performers, on the People page.
        const people = node('small', 'Particular performers, and stars: '); const go = document.createElement('a'); go.href = '/people'; go.textContent = 'reference pictures and who this camera follows (People)';
        people.append(go); shots.append(people);
      }
      // Voice shot calls: what the host can say to put this camera on air (voice.js).
      if (camera && window.voiceCard) window.voiceCard(camera, shots);
      if (camera && director && director.event_mode?.mode !== 'creator') {
        // What this camera is there to show (shows.js, shared with the Operate page so both are the same setting).
        const made = window.whatItShows.build(camera, director, { words, ask: dialog => concert.ask(dialog), tell: message => { result.textContent = message; },
          direct: async body => { try { await api('/api/director', { method: 'POST', body: JSON.stringify(body) }); } catch (error) { concert.fail(error); } refresh(); } });
        shots.append(...made.element.childNodes);
        // The folded group says what is set, so it need not be opened to know.
        shots.querySelector('summary').append(node('span', ` · ${made.summary}`));
        if (made.urgent) alerts.append(made.urgent);
      }
      if (camera?.kind === 'network') networkCard(camera, { card, head, chip, facts, alerts, actions, more, picture, upkeep, role, director, sync });
      else if (camera) {
        const t = camera.telemetry || {};
        const sending = !!(t.streaming || t.capture?.streamRequested);
        // Its picture, small, beside its name (OBS's still of it, as on the Show page).
        head.prepend(cardShot(camera, !!director?.usable?.includes(camera.id), director?.kept_out?.[camera.id]));
        // One chip per fact. An offline camera's are what it last reported.
        if (!camera.online) chip('Offline', 'bad').title = 'Not connected: what follows is what it last reported';
        if (t.armed) chip('Armed');
        if (sending) chip('Streaming', 'on');
        if (t.recording) chip('Recording', 'rec');
        if (camera.online && !t.armed && !sending && !t.recording) chip('Not armed', 'quiet');
        if (t.camera_state && !['UNARMED', 'ARMED', 'STREAMING', 'RECORDING'].includes(t.camera_state)) chip(capital(String(t.camera_state).toLowerCase().replace(/_/g, ' ')), 'quiet');
        if (!camera.online) for (const made of [...chips.children].slice(1)) made.classList.add('stale');
        // Temperature and where it is heading, battery, and room left with the recording time that is.
        const storage = camera.storage || {}, warmth = heatOf(camera);
        const fact = (text, kind = '') => { const made = node('span', text); made.className = `fact ${kind}`; facts.append(made); return made; };
        if (warmth && warmth.temperature_c != null) {
          const pace = warmth.trend_c_per_minute;
          const trend = !camera.online || pace == null ? '' : Math.abs(pace) < 0.1 ? ' → steady' : pace > 0 ? ` ↗ rising ${pace.toFixed(1)}°/min` : ` ↘ falling ${Math.abs(pace).toFixed(1)}°/min`;
          fact(`${warmth.temperature_c.toFixed(1)} °C${trend}`, warmth.level === 'ok' || warmth.level === 'unknown' ? '' : 'warn').title = 'Temperature, and where it is heading';
        }
        // On power and still losing charge (camera.battery: its level over time, rundown.py): how fast, and how long it has.
        const losing = camera.online && camera.battery?.state === 'falling' ? camera.battery : null;
        if (t.battery_percent != null) {
          const left = losing && (losing.minutes_left < 60 ? `${Math.max(1, Math.round(losing.minutes_left))} min` : `${Math.floor(losing.minutes_left / 60)} h ${Math.round(losing.minutes_left % 60)} min`);
          // Before it streams: what the phone says of its charger (camera app 0.9.81, charger.py). The Power line has the words.
          const plugged = camera.online ? camera.battery?.charger : null;
          const weak = plugged?.state === 'weak' && t.battery_charging !== false && !losing;
          const chip = fact(`Battery ${t.battery_percent}%${t.battery_charging === false ? ', not charging' : losing ? ` ↘ losing ${Math.max(1, Math.round(losing.percent_per_hour))}% an hour on its charger` : weak ? ', weak charger' : ''}`, t.battery_charging === false || weak || (losing && losing.minutes_left <= 360) ? 'warn' : '');
          if (losing) chip.title = `Plugged in, but its charger gives less than it uses: flat in about ${left} at this rate`;
          else if (weak) chip.title = plugged.why === 'low_power' ? `Its charger offers ${plugged.max_w} W: less than streaming 4K takes (about ${plugged.needs_w} W)` : 'Plugged in, but its battery is not taking charge: see Power in its readiness';
          else if (plugged && t.battery_charging !== false && (plugged.max_w != null || plugged.current_ma != null))
            chip.title = [plugged.max_w != null && `Its charger offers ${plugged.max_w} W`, plugged.current_ma != null && `${Math.round(plugged.current_ma)} mA into the battery`].filter(Boolean).join('; ');
        }
        if (Number.isFinite(storage.free_bytes)) fact(`${bytes(storage.free_bytes)} free${Number.isFinite(storage.estimated_seconds_to_full) ? ` · ${duration(storage.estimated_seconds_to_full)} of recording` : ''}`);
        if (!facts.childElementCount) fact('No readings from it yet.');
        card.append(facts);
        // Whether it is ready: a chip when it is, the things to look at when it is not.
        const ready = readinessPanel(camera);
        if (ready && camera.readiness.overall === 'ok' && ready.childElementCount === 1) chip('Ready', 'ok'); else if (ready) card.append(ready);
        card.append(alerts);
        const line = node('p', ''); line.className = 'activity'; line.dataset.camera = camera.id; line.hidden = true; card.append(line);
        card.append(actions);
        // This camera's own tracking and zoom switches (autoswitch.py).
        if (auto) more.append(autoSwitches(auto, camera, cameras));
        // Anything wrong is said on the summary itself, never folded away.
        if (t.recording_warning) { const warning = node('p', t.recording_warning); warning.className = 'recording-warning'; alerts.append(warning); }
        if (t.last_error) { const failed = node('p', t.last_error); failed.className = 'recording-warning'; alerts.append(failed); }
        if (Math.abs(t.clock_skew_ms ?? 0) > 30000) { const skew = node('p', `Phone clock differs from this computer by ${Math.round(t.clock_skew_ms / 1000)} s. Recording timestamps will be off; correct the phone date/time.`); skew.className = 'recording-warning'; alerts.append(skew); }
        if (t.locked_since_boot) { const locked = node('p', 'Phone has not been unlocked since it started: streaming can be controlled, recording and offload wait for the screen lock.'); locked.className = 'recording-warning'; alerts.append(locked); }
        // Each camera must send to its own OBS input. A phone first armed from here, before
        // ever being armed on its own screen, used the first camera's port until app 0.7.4.
        const sendingTo = t.capture?.srtPort;
        if (Number.isInteger(sendingTo) && sendingTo > 0 && sendingTo !== camera.srt_port) { const wrong = node('p', `This camera is sending to UDP ${sendingTo}, but its OBS input is UDP ${camera.srt_port}. Press “Send to UDP ${camera.srt_port}” under Picture & stream.`); wrong.className = 'recording-warning'; alerts.append(wrong); }
        if (recordsWithStream(camera)) { const auto = node('p', 'Start stream would also start recording on this camera, because it was armed on the phone with app 0.7.6. Press Arm to turn that off.'); auto.className = 'recording-warning'; alerts.append(auto); }
        // The temperature in full is under the fold; what it warns of is said on the summary too (where it is heading only
        // once: the readiness lines say it when they have a temperature line of their own).
        const heat = heatPanel(camera), heatSaid = notRight(camera).some(check => check.id === 'heat');
        if (heat) { for (const warned of heat.querySelectorAll('.recording-warning')) if (!(heatSaid && warned.classList.contains('outlook'))) alerts.append(warned.cloneNode(true)); more.append(heat); }
        // At a glance: what it sends, its battery, its network and its room; what it has not said is left out.
        const glance = [t.resolution, t.encoder_fps != null && `${Math.round(t.encoder_fps)} fps`, t.video_bitrate_mbps != null && `${t.video_bitrate_mbps} Mbps`,
          t.battery_percent != null && `battery ${t.battery_percent}%${t.battery_charging === false ? ' (not charging)' : losing ? ` (losing ${Math.max(1, Math.round(losing.percent_per_hour))}% an hour on its charger)` : ''}`,
          t.network === 'ethernet' ? 'wired Ethernet' : t.wifi_rssi_dbm != null && `Wi-Fi ${t.wifi_rssi_dbm} dBm`,
          Number.isFinite(storage.free_bytes) && `${bytes(storage.free_bytes)} free${Number.isFinite(storage.estimated_seconds_to_full) ? `, about ${duration(storage.estimated_seconds_to_full)} of recording` : ''}`].filter(Boolean);
        more.append(node('p', glance.length ? glance.join(' · ') : 'No readings from it yet.'));
        // The capture controls, in the order they are used; the ones that interrupt are apart, last and red.
        const controls = node('div', ''), stops = node('div', ''); controls.className = 'camera-controls'; stops.className = 'camera-controls stop';
        controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', `Start on ${camera.name}`); stops.setAttribute('role', 'group'); stops.setAttribute('aria-label', `Stop on ${camera.name}`);
        const capturing = t.recording || t.streaming || t.capture?.streamRequested;
        const command = (label, command, danger) => {
          const button = node('button', label); button.disabled = !camera.online || busy.has(camera.id); if (danger) button.className = 'danger';
          const clockOff = ['stream.start', 'recording.start'].includes(command) && t.capabilities?.time_sync && typeof camera.clock_offset_ms === 'number' && Math.abs(camera.clock_offset_ms) > 20;
          button.onclick = () => clockOff ? sequence(camera, [['Sync clock', 'time.sync'], [label, command]], label)
            : send(camera, command, command === 'camera.arm' && t.capabilities?.stream_only_arm ? { local_recording: false } : {}, label);
          return button;
        };
        const nextStep = !camera.online ? null : !t.armed ? 'camera.arm' : !sending ? 'stream.start' : !t.recording && phone_recording ? 'recording.start' : null;   // the filled button
        // Recording on the phone is offered only where the administrator has it so (System › Cameras); its stop, whenever it records.
        controls.append(command('Arm', 'camera.arm'), command('Start stream', 'stream.start'));
        if (phone_recording) controls.append(command('Start recording', 'recording.start'));
        if (nextStep) controls.children[['camera.arm', 'stream.start', 'recording.start'].indexOf(nextStep)].className = 'primary';
        if (phone_recording || t.recording) stops.append(command('Stop recording', 'recording.stop', true));
        stops.append(command('Stop stream', 'stream.stop', true), command('Disarm', 'camera.disarm', true));
        more.append(controls, stops);
        // On the summary: the next step to start, and (apart, to the right) the one that undoes the last. Each asks as it
        // does under the fold. An offline camera can be told nothing, so it has neither.
        if (camera.online) {
          const next = !t.armed ? ['Arm', 'camera.arm'] : !sending ? ['Start stream', 'stream.start'] : !t.recording && phone_recording ? ['Start recording', 'recording.start'] : null;
          const undo = t.recording ? ['Stop recording', 'recording.stop'] : sending ? ['Stop stream', 'stream.stop'] : t.armed ? ['Disarm', 'camera.disarm'] : null;
          const first = next ? command(...next) : node('span', ''); if (next) first.className = 'primary';
          actions.append(first);
          if (undo) actions.append(command(...undo, true));
        }
        // Local recording is a deliberate step: say so.
        if (phone_recording && t.armed && !t.recording && !recordsWithStream(camera)) more.append(node('small', 'The phone is not recording. Recording starts only when you press “Start recording”.'));

        // Picture & stream: how it captures and sends.
        const latency = document.createElement('select');
        latency.setAttribute('aria-label', 'Requested SRT latency');
        // 500 to 2000 ms are for Wi-Fi (time to send a lost packet again), offered to a phone that says it takes them.
        const latencies = [['Busy Wi-Fi: 2000 ms', 2000], ['Wi-Fi: 1000 ms', 1000], ['Quiet Wi-Fi: 500 ms', 500], ['Stable: 200 ms', 200], ['Balanced: 120 ms', 120], ['Low Latency: 80 ms', 80]]
          .filter(([, ms]) => ms <= 200 || (t.capabilities?.srt_latencies || []).includes(ms));
        for (const [label, ms] of latencies) {
          const option = node('option', label); option.value = ms; option.selected = ms === (t.capture?.srtLatencyMs ?? t.srt_latency_ms ?? 80); latency.append(option);
        }
        latency.disabled = !camera.online || busy.has(camera.id) || capturing || (t.armed !== false && !t.capabilities?.idle_settings);
        latency.onchange = () => send(camera, 'settings.update', { latency_ms: Number(latency.value) }, 'Change latency');
        const latencyRow = node('label', 'Latency '); latencyRow.dataset.fix = 'latency'; latencyRow.append(latency);
        picture.append(latencyRow, node('small', 'Stop the stream and recording to change latency. On Wi-Fi choose 500 ms or more: ' + withObs('OBS sync holds every camera to one delay', 'the programme engine places every picture by when it was taken') + ', so a longer latency does not put this one out of step.'));
        // The phone's send queue: what it keeps waiting while the Wi-Fi cannot take it. Full, it drops the oldest, which
        // OBS heard as sound lagging and restarted (2026-12-09, 19:38: a 1.4 s stall, 32 items).
        const queue = document.createElement('select');
        queue.setAttribute('aria-label', 'Send queue');
        const queued = t.capture?.srtQueueDepth;
        for (const [label, items] of [['32 items, about 0.4 s', 32], ['64 items, about 0.8 s', 64], ['96 items, about 1.2 s', 96], ['128 items, about 1.7 s', 128]]) {
          const option = node('option', label); option.value = items; option.selected = items === (queued ?? 32); queue.append(option);
        }
        queue.disabled = latency.disabled;
        queue.onchange = () => send(camera, 'settings.update', { queue_depth: Number(queue.value) }, 'Change send queue');
        const queueRow = node('label', 'Send queue '); queueRow.append(queue);
        picture.append(queueRow, node('small', 'How much the phone keeps waiting while the Wi-Fi stalls (at 4K with sound), before it drops the oldest. With the relay pacing the cameras, 128 lets a stall of up to about 1.5 s arrive late rather than go missing; afterwards the phone sends what it kept in a burst. Stop the stream to change it.' + (queued == null ? ' This phone does not say its queue until camera app 0.9.80: 32 unless changed.' : '')));
        // Stream picture size. Larger pictures cost heat on the phone and Wi-Fi for everyone.
        if (t.capabilities?.video_heights) {
          // Each size's usual rate in the stream's codec: HEVC needs about 40% fewer bits (docs/HEVC_CAMERAS.md).
          const hevc = t.video_codec === 'hevc';
          const sizes = hevc ? { 1080: ['1080p · HEVC 4 Mbps', 4], 1440: ['1440p · HEVC 8 Mbps', 8], 2160: ['4K · HEVC 15 Mbps', 15] }
            : { 1080: ['1080p · 7 Mbps', 7], 1440: ['1440p · 12 Mbps', 12], 2160: ['4K · 25 Mbps', 25] };
          const size = document.createElement('select'); size.setAttribute('aria-label', 'Stream picture size');
          for (const height of t.capabilities.video_heights) if (sizes[height]) { const option = node('option', sizes[height][0]); option.value = height; option.selected = height === (t.video_height ?? 1080); size.append(option); }
          size.disabled = !camera.online || busy.has(camera.id) || capturing;
          size.onchange = async () => {
            const height = Number(size.value);
            // What this computer would make of it, from what is measured now: the video decoder and the memory OBS needs.
            let said = null; try { said = await api('/api/capacity/estimate', { method: 'POST', body: JSON.stringify({ camera_id: camera.id, video_height: height }) }); } catch (error) { said = null; }
            const ahead = said?.warnings?.length ? `\n\nOn this computer: ${said.warnings.join('; ')}.` : said?.decoder_percent != null ? `\n\nOn this computer the video decoder would be about ${said.decoder_percent}% busy.` : '';
            if ((height > 1080 || said?.warnings?.length) && !await concert.sure(`${camera.name}: switch its stream to ${sizes[height][0]}? Larger pictures make the phone run hotter and use more of the network. It applies the next time the stream starts.${ahead}`)) { refresh(); return; }
            send(camera, 'settings.update', { video_height: height, video_bitrate_mbps: sizes[height][1] }, `Set stream to ${sizes[height][0]}`);
          };
          const sizeRow = node('label', 'Stream size '); sizeRow.dataset.fix = 'stream-size'; sizeRow.append(size);
          picture.append(sizeRow, node('small', 'Stream picture size at 30 fps. Stop the stream and recording to change it.'));
          // The stream's codec, where the phone has a hardware HEVC encoder (camera app 0.9.106 on). Its own recording stays H.264.
          if (t.capabilities?.video_codecs?.includes('hevc')) {
            const codec = document.createElement('select'); codec.setAttribute('aria-label', 'Stream codec');
            for (const [value, label] of [['h264', 'H.264'], ['hevc', 'HEVC (H.265)']]) { const option = node('option', label); option.value = value; option.selected = value === (t.video_codec ?? 'h264'); codec.append(option); }
            codec.disabled = size.disabled;
            codec.onchange = async () => {
              const label = codec.value === 'hevc' ? 'HEVC' : 'H.264';
              if (!await concert.sure(`${camera.name}: send its stream in ${label}, at that codec's usual rate for its size? It applies the next time the stream starts.`)) { refresh(); return; }
              send(camera, 'settings.update', { video_codec: codec.value }, `Set stream to ${label}`);
            };
            const codecRow = node('label', 'Stream codec '); codecRow.append(codec);
            picture.append(codecRow, node('small', 'HEVC carries the same picture in about 40% fewer bits, so less Wi-Fi airtime; still on trial. The phone keeps recording its own file in H.264. Stop the stream and recording to change it.'));
          }
        }
        // The picture turned round, for a phone mounted upside down (with a gimbal or without). Portrait is set on the phone,
        // or by an X3 that rolled it there; a portrait picture is offered the way back to landscape, since a landscape
        // phone left at portrait streams its picture sideways.
        // The phone takes it when its camera starts: a running camera is stopped, turned and started again, once asked.
        const turnPicture = async (rotation, label, undo = () => {}) => {
          if (!capturing) { send(camera, 'settings.update', { rotation }, label); return; }
          const streaming = t.streaming || t.capture?.streamRequested, recording = t.recording;
          if (!await concert.sure(`${camera.name}: this stops its ${[streaming && 'stream', recording && 'recording'].filter(Boolean).join(' and ')} for a few seconds, turns the picture ${rotation === 180 ? 'round 180°' : 'the right way up'}, then starts ${recording && streaming ? 'them' : 'it'} again.${recording ? ' The current recording file is closed and a new one begins.' : ''}`, { ok: label })) { undo(); return; }
          sequence(camera, [streaming && ['Stop stream', 'stream.stop'], recording && ['Stop recording', 'recording.stop'], [label, 'settings.update', { rotation }],
            recording && ['Start recording', 'recording.start'], streaming && ['Start stream', 'stream.start']].filter(Boolean), label);
        };
        const turnNote = capturing ? 'Changing it stops this camera for a few seconds and starts it again: the phone turns its picture as its camera starts.'
          : 'Applies the next time the camera starts.';
        if (t.capabilities?.picture_turn && (t.rotation ?? 0) % 180 === 0) {
          const turnRow = node('label', ''), turnBox = document.createElement('input'); turnBox.type = 'checkbox';
          turnBox.checked = t.rotation === 180; turnBox.disabled = !camera.online || busy.has(camera.id);
          turnBox.onchange = () => {
            const rotation = turnBox.checked ? 180 : 0;
            turnPicture(rotation, rotation ? 'Turn picture 180°' : 'Picture the right way up', () => { turnBox.checked = !turnBox.checked; });
          };
          turnRow.append(turnBox, node('span', ' Turn picture 180° (phone mounted upside down)'));
          picture.append(turnRow, node('small', turnNote));
        } else if (t.capabilities?.picture_turn) {
          const back = node('button', 'Back to landscape'); back.disabled = !camera.online || busy.has(camera.id);
          back.onclick = () => turnPicture(0, 'Picture back to landscape');
          picture.append(node('p', `Portrait picture (rotation ${t.rotation}°), set on the phone or by its gimbal. A phone that is in landscape streams it sideways. `), back,
            node('small', ` ${turnNote}`));
        }
        // Which rear lens the phone uses, and zoom on its sensor. Phones with one lens show only the zoom.
        if (t.capabilities?.lens_choice) {
            const lenses = t.lenses || [];
            const row = node('p', '');
            if (lenses.length > 1) {
              const lens = document.createElement('select'); lens.setAttribute('aria-label', 'Lens');
              for (const [value, text] of [['', 'usual lens'], ...lenses.map(l => [l.id, `${l.label}${l.sensor ? ` · ${l.sensor}` : ''}`])]) { const option = node('option', text); option.value = value; option.selected = (t.lens_id || '') === value; lens.append(option); }
              lens.disabled = !camera.online || busy.has(camera.id);
              lens.onchange = async () => {
                const chosen = lenses.find(l => l.id === lens.value);
                if ((t.streaming || t.capture?.streamRequested) && !await concert.sure(`${camera.name} is streaming. Changing lens breaks its picture for a moment while the camera reopens. Change it now?`)) { refresh(); return; }
                if (chosen && !chosen.listed && !await concert.sure(`${chosen.label}: this lens is not one the phone offers to apps. It may not open; if the picture goes black, choose another lens. Try it?`)) { refresh(); return; }
                send(camera, 'camera.lens', { lens_id: lens.value }, `Use ${chosen ? chosen.label : 'the usual lens'}`);
              };
              row.append(node('span', 'Lens '), lens, node('span', ' '));
            }
            const least = (t.zoom_min_percent ?? 100) / 100, most = (t.zoom_max_percent ?? 800) / 100;
            const zoom = document.createElement('input'); zoom.type = 'number'; zoom.min = least; zoom.max = most; zoom.step = 0.1; zoom.value = ((t.zoom_percent ?? 100) / 100).toFixed(1); zoom.setAttribute('aria-label', 'Zoom on the sensor');
            const zoomSet = node('button', 'Set zoom'); zoomSet.disabled = !camera.online || busy.has(camera.id);
            zoomSet.onclick = () => { const times = Number(zoom.value); if (!(times >= least && times <= most)) { result.textContent = `${camera.name} zooms from ${least} to ${most}.`; return; } send(camera, 'camera.lens', { zoom_percent: Math.round(times * 100) }, `Zoom ${times.toFixed(1)}×`); };
            row.append(node('span', 'Zoom '), zoom, node('span', '× '), zoomSet); picture.append(row);
            if (t.lens_error) { const failed = node('p', t.lens_error); failed.className = 'recording-warning'; alerts.append(failed); }
            picture.append(node('small', `Zooming on the sensor keeps real detail up to about ${t.video_height === 2160 ? '1.0' : t.video_height === 1440 ? '1.5' : '2.1'}× at this stream size; beyond that the picture is enlarged.${least < 1 ? ` Below 1× this phone hands over to its ultrawide lens.` : ''}${lenses.length > 1 ? ' A lens change is best made while the camera is off air.' : ''}`));
        }
        // White balance and exposure, as set on the Colour page (administrator), and what the phone is doing.
        if (t.colour?.wb_mode) {
          const c = t.colour;
          const line = node('p', `Colour: white balance ${c.wb_mode === 'kelvin' ? `${c.wb_kelvin} K` : c.wb_mode === 'preset' ? `${(c.wb_preset || '').replace('_', ' ')} preset` : c.wb_mode === 'lock' ? 'locked' : 'automatic'}${c.actual?.kelvin_estimate ? ` (at about ${c.actual.kelvin_estimate} K)` : ''} · exposure ${c.ae_mode === 'manual' ? `1/${Math.round(1e6 / c.exposure_us)} s, ISO ${c.iso}` : c.ae_mode === 'lock' ? 'locked' : 'automatic'}${c.ae_mode !== 'manual' && c.ae_compensation ? ` ${c.ae_compensation > 0 ? '+' : ''}${c.ae_compensation}` : ''}`);
          line.className = c.error ? 'app-version recording-warning' : 'app-version'; if (c.error) line.textContent += ` — ${c.error}`;
          if (role === 'admin') { const link = document.createElement('a'); link.href = '/colour'; link.textContent = ' Set on the Colour page'; line.append(link); }
          (c.error ? alerts : picture).append(line);
        }
        // One press: stop what is running, set the port, and start the same things again.
        const port = node('button', `Send to UDP ${camera.srt_port} (its ${withObs('OBS input', 'own port')})`); port.dataset.fix = 'port'; port.title = 'Stops this camera briefly, points it at its assigned ' + withObs('OBS ') + 'port, then restarts what was running';
        port.disabled = !camera.online || busy.has(camera.id);
        port.onclick = async () => {
          const streaming = t.streaming || t.capture?.streamRequested, recording = t.recording;
          if (capturing && !await concert.sure(`${camera.name}: this stops its ${[streaming && 'stream', recording && 'recording'].filter(Boolean).join(' and ')} for a few seconds, sets UDP ${camera.srt_port}, then starts ${recording && streaming ? 'them' : 'it'} again. The current recording file is closed and a new one begins.`)) return;
          sequence(camera, [streaming && ['Stop stream', 'stream.stop'], recording && ['Stop recording', 'recording.stop'], [`Set UDP ${camera.srt_port}`, 'settings.update', { srt_port: camera.srt_port }],
            recording && ['Start recording', 'recording.start'], streaming && ['Start stream', 'stream.start']].filter(Boolean), `Send to UDP ${camera.srt_port}`);
        };
        picture.append(port);

        // Maintenance: its app, its timing in OBS, its storage, and the commands used when something is wrong.
        if (camera.app) { const version = versionOf(camera, release); const tag = node('p', `App ${version.text}${camera.online ? '' : ' (last reported)'}`); tag.className = version.mismatch ? 'app-version recording-warning' : 'app-version'; (version.mismatch ? alerts : upkeep).append(tag); }
        const aligned = sync?.cameras?.[camera.id];
        if (aligned && camera.online && concert.obsOn()) {
          const text = aligned.latency_ms != null ? `OBS sync: ${aligned.status}${aligned.error_ms ? ` (${Math.abs(aligned.error_ms)} ms ${aligned.error_ms < 0 ? 'early' : 'late'})` : ''} · picture ${(aligned.latency_ms / 1000).toFixed(2)} s behind · held back ${(aligned.delay_ms / 1000).toFixed(2)} s` : `OBS sync: ${aligned.status}`;
          const bad = aligned.status.startsWith('out of sync') || aligned.status.startsWith('fell behind') || aligned.status.startsWith('no picture') || aligned.status.startsWith('held too long');
          const tag = node('p', text); tag.className = bad ? 'app-version recording-warning' : 'app-version'; (bad ? alerts : upkeep).append(tag);
          // Out of step with the others (rotation.py): what that means for the shots, in the card's own words.
          const astray = director?.rotation?.out?.[camera.id];
          if (astray) {
            const keptIn = director.rotation.kept_in?.[camera.id], doubt = !astray.sure;
            const step = node('p', `Out of step: ${astray.why}. ${keptIn ? `Still in the shots (${keptIn}).` : doubt ? 'Not cut to until it is read again.' : 'Left out of the shots until it reads in step again.'}`);
            step.className = 'app-version recording-warning'; alerts.append(step);
          }
          // Held too long by the camera relay, and waiting (to be off air, or to see whether it stays so): a person may have it done now.
          if (aligned.fix_offered || aligned.status === 'held too long by the relay: corrected once off air') {
            const fix = node('button', 'Put right now');
            fix.title = 'Lowers what the camera relay holds this camera by and opens its OBS source afresh: its picture stops for about 1.5 s, on air too.';
            fix.onclick = async () => {
              if (!await concert.sure(`Put ${camera.name} right now? Its picture stops for about a second and a half, on air too. Otherwise it is put right off air, once it has stayed late for a minute.`)) return;
              try { await api('/api/sync/relay-fix', { method: 'POST', body: JSON.stringify({ camera: camera.id }) }); fix.disabled = true; fix.textContent = 'Putting right…'; } catch (e) { concert.fail(e); }
            };
            alerts.append(fix);
          }
        }
        const app = camera.app;
        if (app) {
          if (app.updating) { const going = node('p', ''); going.className = 'activity running'; going.append(document.createElement('progress'), node('span', `Updating: ${app.status || 'starting'}. The camera disconnects briefly and returns on the new version.`)); alerts.append(going); }
          else if (app.status && (app.update_available || app.status.startsWith('Update failed'))) upkeep.append(node('small', `Last update: ${app.status}`));
          if (release && !app.updating) {
            // Always shown, so it is clear where updating happens; greyed out with the reason when it cannot run.
            const capturingNow = app.update_available && (app.blocked_reason || '').startsWith('Stop stream');
            const update = node('button', app.update_available ? `Update now to ${release.version_name}` : 'Up to date'); update.dataset.fix = 'update';
            update.disabled = !app.update_available || !camera.online || busy.has(camera.id) || updatingAll || !(app.can_update || capturingNow);
            update.onclick = async () => {
              if (await concert.sure(capturingNow ? `Update ${camera.name} to ${release.version_name}? This STOPS its stream and recording first. It then disconnects for about half a minute and comes back unarmed; you start it again afterwards.`
                : `Update ${camera.name} to ${release.version_name}? It disarms, disconnects for about half a minute and comes back unarmed.`)) updateCamera(camera, release, capturingNow);
            };
            upkeep.append(update);
            if (app.update_available && app.blocked_reason && !capturingNow) upkeep.append(node('small', `Cannot update yet: ${app.blocked_reason}.`));
            if (capturingNow) upkeep.append(node('small', 'Updating will stop this camera’s stream and recording first.'));
          }
        }
        upkeep.append(node('p', `UDP ${camera.srt_port} · queue ${t.queue_depth ?? '—'} · dropped ${t.frames_dropped ?? '—'} · SRT RTT ${t.srt_rtt_ms ?? 'unavailable'} · last contact ${camera.last_contact ? new Date(camera.last_contact * 1000).toLocaleTimeString() : 'never'}`));
        upkeep.append(node('p', `Camera storage: ${bytes(storage.free_bytes)} free${storage.total_bytes ? ` / ${bytes(storage.total_bytes)} total` : ''}`));
        upkeep.append(node('p', `Estimated local recording time to full: ${duration(storage.estimated_seconds_to_full)}${t.recording ? '' : ' (if recording starts)'}`));
        upkeep.append(node('small', `${storage.estimate_basis || 'No storage telemetry'}; approximate, not a safe-stop guarantee.`));
        if (Number.isFinite(storage.estimated_seconds_to_recording_stop)) more.append(node('p', `Estimated time until recording safety stop: ${duration(storage.estimated_seconds_to_recording_stop)}`));
        if (t.capabilities) upkeep.append(node('small', `Remote arm/reboot: ${t.capabilities.device_owner ? 'available (device owner)' : 'unavailable until the phone is set up as device owner'}`));
        // On the camera Wi-Fi but unable to reach this computer, the phone dropped and rejoined it (in the last hour).
        if (camera.wifi_rejoined) { const line = node('p', camera.wifi_rejoined); line.className = 'app-version'; upkeep.append(line); }
        // No cooler found yet (none, or not heard): a quiet line here, and a way to look again, instead of a card section.
        if (t.capabilities?.cooler && !camera.cooler && t.cooler) {
          const c = t.cooler, last = c.last_look;
          const said = c.looking ? 'looking now…' : c.state === 'no_permission' ? 'the app is not allowed to use Bluetooth: allow it on the phone' : c.state === 'bluetooth_off' ? 'Bluetooth is off on the phone'
            : `none found${last ? ` (looked ${Math.max(1, Math.round(last.seconds_ago / 60))} min ago)` : ''}`;
          const row = node('p', `Black Shark cooler: ${said}${c.error ? ` · ${c.error}` : ''} `); row.className = 'app-version';
          const look = node('button', 'Look for a cooler'); look.disabled = !camera.online || busy.has(camera.id) || c.looking;
          look.title = 'Switch the cooler on and close the Black Shark app first: while it holds the cooler, the cooler cannot be found. Not while streaming or recording.';
          look.onclick = () => send(camera, 'cooler.settings', { look: true }, 'Look for a cooler');
          if (capturing) look.title += ' It looks once this camera stops.';
          row.append(look); upkeep.append(row);
          // A look asked from here is made with the phone's screen off, mostly: Android then gives only what is named in
          // the app's list, so a cooler it does not know by name is missed. The phone's own button listens to everything.
          if (!c.looking && c.state === 'not_found' && last && !last.wide)
            upkeep.append(node('small', 'Not found? Switch the cooler on, close the Black Shark app, and tap Black Shark cooler… in the camera app on the phone: with its screen on, the phone hears every cooler, not only those it knows by name.'));
          const moving = moveHere(camera, 'cooler', paired); if (moving) upkeep.append(moving);
        }
        // No gimbal: the same, to look for one (a new one: pair it with the phone once in Hohem's app, or look here).
        if (t.capabilities?.gimbal && !camera.gimbal && t.gimbal) {
          const g = t.gimbal;
          const said = g.looking ? 'looking now…' : g.state === 'no_permission' ? 'the app is not allowed to use Bluetooth: allow it on the phone' : g.state === 'bluetooth_off' ? 'Bluetooth is off on the phone' : 'none paired with this phone';
          const row = node('p', `Hohem gimbal: ${said}${g.error ? ` · ${g.error}` : ''} `); row.className = 'app-version';
          const look = node('button', 'Look for a gimbal'); look.disabled = !camera.online || busy.has(camera.id) || g.looking;
          look.title = 'Switch the gimbal on and close Hohem’s app first: while it holds the gimbal, the gimbal cannot be found. Not while streaming or recording.' + (capturing ? ' It looks once this camera stops.' : '');
          look.onclick = () => send(camera, 'gimbal.settings', { look: true }, 'Look for a gimbal');
          row.append(look); upkeep.append(row);
          const moving = moveHere(camera, 'gimbal', paired); if (moving) upkeep.append(moving);
        }
        const tools = node('div', ''); tools.className = 'camera-controls';
        tools.append(command('Status', 'status.get'), command('Telemetry', 'metrics.get'), command('Restart stream', 'stream.restart'), command('Reboot phone', 'system.reboot', true));
        tools.children[2].dataset.fix = 'restart-stream'; upkeep.append(tools);
        if (role === 'admin') { const manage = node('div', ''); manage.className = 'camera-controls'; manage.append(renameButton(camera), asideButton(camera), removeButton(camera)); upkeep.append(manage); }
      } else if (role === 'admin') {
        // An empty slot is where a new camera goes: say how.
        const add = document.createElement('a'); add.href = '/phones'; add.className = 'button primary'; add.textContent = 'Add a phone…';
        const other = document.createElement('a'); other.href = '/network-camera'; other.className = 'button'; other.textContent = 'Add a network camera…';
        card.append(node('p', 'No camera is in this slot.'), add, node('span', ' '), other);
      }
      // A Black Shark cooler on the phone: what it is doing stays in view, its fan is in a fold. Nothing for a phone without one.
      const chill = fold(`${key}:cooler`, 'Cooler');
      if (camera?.cooler) {
        const cooler = camera.cooler, off = !camera.online || busy.has(camera.id);
        const set = (parameters, label) => send(camera, 'cooler.settings', parameters, label);
        if (cooler.summary) { const line = node('p', cooler.summary); line.className = cooler.address && (!cooler.connected || cooler.fan_refused || cooler.asking_to_pair) ? 'app-version recording-warning' : 'app-version'; put(line); }
        // Since when it has been on or off, and why it last dropped (Manager.observe_cooler).
        const h = cooler.history;
        if (h && cooler.address) {
          const since = new Date(h.since * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const lasted = s => s == null ? '' : s >= 3600 ? `${Math.round(s / 360) / 10} h` : s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`;
          more.append(node('small', h.connected ? `Cooler connected since ${since}${h.after_seconds != null ? ` (off ${lasted(h.after_seconds)} before)` : ''}.` :
            `Cooler off since ${since}${h.after_seconds != null ? `, after ${lasted(h.after_seconds)} on` : ''}${h.why ? ` (${h.why})` : ''}. If it stays off, press its button to switch it on; once connected, the phone switches its Auto Shutdown off.`));
        }
        if (cooler.address) {
          const fan = document.createElement('select'); fan.setAttribute('aria-label', 'Cooler fan');
          for (const [value, text] of [['smart', 'Smart'], ['overclock_streaming', 'Overclock while streaming'], ['overclock', 'Overclock'], ['silent', 'Silent'], ['manual', 'Fixed speed']]) {
            const option = node('option', text); option.value = value; option.selected = cooler.fan === value; fan.append(option);
          }
          fan.disabled = off; fan.onchange = () => set({ fan: fan.value }, `Cooler fan: ${fan.selectedOptions[0].textContent}`);
          const row = node('p', ''); row.append(node('span', 'Fan '), fan);
          if (cooler.fan === 'manual') {
            const speed = document.createElement('select'); speed.setAttribute('aria-label', 'Cooler fan speed');
            for (let level = 1; level <= 5; level++) { const option = node('option', `${level}${level === 1 ? ' (quietest)' : level === 5 ? ' (fastest)' : ''}`); option.value = level; option.selected = cooler.fan_level === level; speed.append(option); }
            speed.disabled = off; speed.onchange = () => set({ level: Number(speed.value) }, `Cooler speed ${speed.value}`);
            row.append(node('span', ' speed '), speed);
          }
          chill.append(row);
          if (cooler.fan_refused) chill.append(node('small', `The cooler refused ${fan.querySelector(`option[value="${cooler.fan_refused}"]`)?.textContent || cooler.fan_refused}, so it runs Smart; it is asked again every 5 minutes. Black Shark's own app gets the same answer. A stronger USB charger may help.`));
          chill.append(node('small', 'Its lights are kept off while this phone holds it: they sit beside the lens, and could tint the shot or show in a reflection.'));
          // A trial of the cooler's own Auto Shutdown: does it switch itself off, and can it be woken after?
          if (cooler.connected) {
            const trial = node('p', 'Test: '); const stop = node('button', 'Switch off in 30 min'), cancel = node('button', 'Cancel');
            stop.disabled = cancel.disabled = off;
            stop.onclick = async () => { if (await concert.sure(`${camera.name}: set its cooler to switch itself off in 30 minutes? This is a test: it may need its button pressed, or unplugging, to come back on.`, { ok: 'Set' })) send(camera, 'cooler.settings', { shutdown: 1 }, 'Cooler off in 30 min'); };
            cancel.onclick = () => send(camera, 'cooler.settings', { shutdown: 0 }, 'Cancel cooler shutdown');
            trial.append(stop, node('span', ' '), cancel);
            const s = cooler.shutdown;
            if (s) trial.append(node('small', `Set to ${['off', '30 min', '60 min'][s.set]} ${Math.round(s.seconds_ago / 60)} min ago; the cooler reads ${s.read || 'nothing yet'}`));
            chill.append(trial);
          }
          const other = node('button', 'Pair a different cooler'); other.disabled = off;
          other.title = 'Lets go of this one and looks for coolers near the phone. Not while streaming or recording.';
          other.onclick = async () => { if (await concert.sure(`${camera.name}: let go of this cooler and look for another? Switch the new one on near the phone first.`, { ok: 'Look' })) set({ address: '', look: true }, 'Pair a different cooler'); };
          chill.append(other);
          const forget = node('button', 'Forget this cooler'); forget.className = 'danger'; forget.disabled = off;
          forget.onclick = async () => { if (await concert.sure(`${camera.name}: forget its cooler? The phone lets go of it and looks for coolers nearby again.`, { ok: 'Forget' })) set({ address: '' }, 'Forget cooler'); };
          chill.append(node('p', `${cooler.name || 'Cooler'} ${cooler.address}${cooler.firmware ? ` · firmware ${cooler.firmware}` : ''}`), forget);
          // Which cooler is it? Its lights flash a few times, then go off again (app 0.9.47).
          if ((camera.telemetry || {}).capabilities?.cooler_flash) {
            const flash = node('button', 'Flash its lights'); flash.disabled = off || !cooler.connected;
            flash.title = cooler.connected ? 'The cooler this phone holds blinks its lights five times, so you can see which one it is' : 'Only once it is connected';
            flash.onclick = () => set({ flash: true }, `Flash ${camera.name}'s cooler lights`);
            chill.append(node('span', ' '), flash);
          }
        }
        if (!cooler.address && cooler.let_go) {
          // Let go of (Forget, or Pair a different cooler): the phone never takes it back by itself, so its looks found
          // "nothing" while it was right there (2026-10-24, Pixel8_2). Offered back here.
          const gone = cooler.let_go;
          const line = node('p', `Let go of: ${gone.name || 'Cooler'} ${gone.address}${gone.nearby ? ` · nearby${gone.rssi != null ? `, ${gone.rssi} dBm` : ''}` : ' · not seen in the last look'}. The phone does not take it back by itself. `);
          const back = node('button', 'Take it back'); back.disabled = off; back.onclick = () => set({ address: gone.address }, `Take back cooler ${gone.address}`);
          line.append(back);
          if (!cooler.nearby.length) { const again = node('button', 'Look again'); again.disabled = off; again.onclick = () => set({ look: true }, 'Look for coolers'); line.append(node('span', ' '), again); }
          chill.append(line);
        }
        if (cooler.nearby.length) {
          chill.append(node('p', cooler.address ? 'Other coolers nearby:' : 'Several coolers are nearby. Which one is clamped to this phone? The nearest is usually the strongest signal.'));
          const list = node('ul', '');
          for (const other of cooler.nearby) {
            const item = node('li', `${other.name || 'Cooler'} ${other.address}${other.rssi != null ? ` · ${other.rssi} dBm` : ''} `);
            const use = node('button', 'This one'); use.disabled = off; use.onclick = () => set({ address: other.address }, `Use cooler ${other.address}`);
            item.append(use); list.append(item);
          }
          const again = node('button', 'Look again'); again.disabled = off; again.onclick = () => set({ look: true }, 'Look for coolers');
          chill.append(list, again);
        }
        chill.append(node('small', ' Power the cooler from a USB charger, not from the camera switch. Close the Black Shark app on the phone: it holds the cooler while it is open.'));
      }
      // Which lens makes the picture now, and the zoom: the phone's own report each frame with app 0.9.38, which hands
      // over between lenses as it zooms; before that, the lens chosen.
      if (camera?.lens_now) { const lensLine = node('p', ''); lensLine.className = 'app-version'; lensLine.append(window.lensChip(camera.lens_now)); more.append(lensLine); }
      // A Hohem gimbal holding the phone: hold an arrow to turn it. Nothing for a phone without one.
      const turn = fold(`${key}:gimbal`, 'Gimbal');
      if (camera?.gimbal) {
        const gimbal = camera.gimbal, off = !camera.online || busy.has(camera.id);
        const set = (parameters, label) => send(camera, 'gimbal.settings', parameters, label);
        if (gimbal.summary) { const line = node('p', gimbal.summary); line.className = gimbal.address && !gimbal.connected ? 'app-version recording-warning' : 'app-version'; put(line); }
        // The director keeps a camera whose gimbal lost its person off air until it is following again (director.gimbal_out).
        const keptOut = director?.gimbal_out?.[camera.id];
        if (keptOut) { const kept = node('p', `Off air for now: ${keptOut}. The director cuts back once it is following again.`); kept.className = 'app-version recording-warning'; alerts.append(kept); }
        if (gimbal.address) {
          if (gimbal.connected) {
            // An MT3's AI tracker steers it too while it tracks: the arrows still work, but say they will fight it.
            const tracking = gimbal.ai_tracker === 'tracking', fighting = tracking ? ' — the AI tracker is steering it too' : '';
            if (tracking) { const warn = node('p', 'The gimbal’s AI tracker is following someone, so the arrows will fight it. Pause or stop tracking at the gimbal (the trigger) to aim by hand.'); warn.className = 'recording-warning'; turn.append(warn); }
            else if (gimbal.ai_tracker) turn.append(node('small', `AI tracker: ${{ ready: 'ready', starting: 'starting' }[gimbal.ai_tracker] || `in a state not yet known (${gimbal.ai_tracker})`}. It is started and stopped at the gimbal (a gesture or the trigger).`));
            const pad = node('div', ''); pad.className = tracking ? 'aim-pad tracking' : 'aim-pad';
            const stop = node('button', '■'); stop.title = 'Stop'; stop.setAttribute('aria-label', 'Stop the gimbal'); stop.disabled = !camera.online;
            stop.onclick = () => { aimStop(); aimSend(camera.id, 'gimbal.stop', {}); };
            pad.append(node('span', ''), aimButton(camera, '▲', `Tilt up (hold)${fighting}`, 0, 1, off), node('span', ''),
              aimButton(camera, '◀', `Pan left (hold)${fighting}`, -1, 0, off), stop, aimButton(camera, '▶', `Pan right (hold)${fighting}`, 1, 0, off),
              node('span', ''), aimButton(camera, '▼', `Tilt down (hold)${fighting}`, 0, -1, off), node('span', ''));
            const speed = document.createElement('select'); speed.setAttribute('aria-label', 'Gimbal speed');
            for (const [text, value] of [['Slow', 20], ['Medium', 50], ['Fast', 100]]) { const option = node('option', text); option.value = value; option.selected = (aimSpeeds.get(camera.id) || 50) === value; speed.append(option); }
            speed.onchange = () => aimSpeeds.set(camera.id, Number(speed.value));
            const row = node('div', ''); row.className = 'aim-row'; row.append(pad, speed);
            turn.append(row, node('small', 'Hold an arrow to turn the camera; it stops when you let go, and by itself within half a second if this page or the network goes.'));
            // Its home position (app 0.9.37's gimbal.point), also on the Operate page: set where it points now, go back there.
            if (gimbal.home) {
              const homeLine = node('p', 'Home position: '), home = gimbal.home;
              const gimbalHome = async (action, label) => {
                try { const done = await api(`/api/cameras/${encodeURIComponent(camera.id)}/gimbal-home`, { method: 'POST', body: JSON.stringify({ action }) }); if (done?.restored) concert.tell(`${camera.name}: home set; ${done.restored}`); refresh(); }
                catch (error) { concert.tell(`${camera.name}: ${label}: ${error.message}`); }
              };
              const go = node('button', 'Home'); go.disabled = off || !home.set || home.stale; go.title = 'Turn it back to its home position (stops following); or say “let’s bring it back home” while it is on air';
              go.onclick = () => gimbalHome('go', 'Home');
              const keep = node('button', home.set ? 'Set again' : 'Set home'); keep.disabled = off; keep.title = 'Keep where it points now as its home position';
              keep.onclick = () => gimbalHome('set', 'Set home');
              homeLine.append(go, ' ', keep);
              if (home.findable) {
                // After a phone restart: home and the positions found again from what it sees (matchhome.py). On air the
                // manager refuses first, and it is asked again only once the operator has said yes.
                const find = node('button', 'Find home'); find.disabled = off; find.title = 'Find its home and saved positions again from what it sees: it stops, zooms out, turns to check and ends at home';
                const ask = onAir => api(`/api/cameras/${encodeURIComponent(camera.id)}/gimbal-home`, { method: 'POST', body: JSON.stringify({ action: 'find', on_air: onAir }) });
                find.onclick = async () => {
                  try { concert.tell((await ask(false)).did); }
                  catch (error) {
                    if (!/is on air/.test(error.message)) { concert.tell(`${camera.name}: Find home: ${error.message}`); return; }
                    if (!await concert.sure(`${camera.name} is on air: Find home turns it and zooms out, and the audience sees it. Go ahead?`, { ok: 'Find home', danger: true })) return;
                    try { concert.tell((await ask(true)).did); } catch (again) { concert.tell(`${camera.name}: Find home: ${again.message}`); }
                  }
                  refresh();
                };
                homeLine.append(' ', find);
              }
              if (home.set) homeLine.append(node('span', home.stale ? ' · the phone restarted since it was set: aim it where home was and set it again, which brings its saved positions back too' : ` · pan ${home.pan}°, tilt ${home.tilt}°${home.zoom_percent ? `, zoom ${(home.zoom_percent / 100).toFixed(1)}x` : ''}`));
              turn.append(homeLine);
            }
            // The picture check after a turn to home or a saved target: what it saw against the room kept there (matchhome.py).
            if (gimbal.checked) {
              const c = gimbal.checked, deg = v => `${Math.abs(v).toFixed(1)}°`, ago = Math.round((c.ago_seconds || 0) / 60);
              const off = c.checked ? `${deg(c.off_pan)} ${c.off_pan < 0 ? 'left' : 'right'} and ${deg(c.off_tilt)} ${c.off_tilt < 0 ? 'low' : 'high'}` : '';
              const said = c.busy && !c.name ? 'Checking where it points by what it sees…'
                : `Checked ${c.name} by what it sees ${ago ? `${ago} min ago` : 'just now'}: `
                  + (c.turned ? `it was ${off}, turned onto it (${deg(Math.max(Math.abs(c.left_pan), Math.abs(c.left_tilt)))} left)` : c.checked && !c.why ? `on it, within ${deg(Math.max(Math.abs(c.off_pan), Math.abs(c.off_tilt), 0.1))}` : c.checked ? `${off}; ${c.why}` : c.why)
                  + (c.busy ? ' · checking again…' : '');
              const line = node('p', said); line.className = 'app-version';
              line.title = 'After Home or Go here, the picture is matched against the room kept when it was saved, and what is left is turned off (up to 3°, never on air)';
              turn.append(line);
            }
            // Saved targets (gimbaltargets.py), for this kind of event: aim it at a thing (the pot), Save as target; then
            // "show the pot" said aloud, or Go here, turns and zooms it there, and Back puts it back as it was.
            if (gimbal.targets) {
              const targets = gimbal.targets, box = node('div', ''); box.className = 'gimbal-targets';
              const gimbalTarget = async (body, label) => {
                try { const answer = await api(`/api/cameras/${encodeURIComponent(camera.id)}/gimbal-targets`, { method: 'POST', body: JSON.stringify(body) }); if (answer.did) result.textContent = answer.did; targetEditing.delete(camera.id); refresh(); }
                catch (error) { concert.tell(`${camera.name}: ${label}: ${error.message}`); }
              };
              box.append(node('p', `Saved targets (${targets.mode_name}): `));
              if (targets.away) {
                const away = node('p', `On ${targets.away.name} now${targets.away.by === 'voice' ? ', called aloud' : ''}. `); away.className = 'app-version';
                const back = node('button', 'Back'); back.disabled = off; back.title = `Put it back as it was before: its aim, its zoom, and following if it was (or say “${targets.back}”)`;
                back.onclick = () => gimbalTarget({ action: 'back' }, 'Back');
                away.append(back); box.append(away);
              }
              // A spot remembered live ("remember where we are"): the way back goes there instead, until cleared or replaced.
              const spotLine = node('p', ''); spotLine.className = 'app-version';
              if (targets.spot) {
                const spot = targets.spot, ago = Math.max(0, Math.round((spot.ago_seconds || 0) / 60));
                spotLine.append(node('span', spot.stale ? 'Spot remembered, but the phone restarted since: remember it again. '
                  : `Spot remembered${spot.by === 'voice' ? ' aloud' : ''} ${ago ? `${ago} min ago` : 'just now'}: pan ${spot.pan}°, tilt ${spot.tilt}°${spot.zoom_percent ? `, ${(spot.zoom_percent / 100).toFixed(1)}x` : ''}${spot.following ? ', following' : ''}. The way back comes here. `));
                if (!spot.stale) {
                  const bring = node('button', 'Bring it back'); bring.disabled = off; bring.title = `Turn it to the spot remembered, zoom as it was, and follow again if it did (or say “${targets.back}”)`;
                  bring.onclick = () => gimbalTarget({ action: 'back' }, 'Bring it back');
                  spotLine.append(bring, ' ');
                }
                const clear = node('button', 'Clear'); clear.title = 'Forget the spot: the way back is then to where it was before its first target';
                clear.onclick = () => gimbalTarget({ action: 'clear' }, 'Clear the spot');
                spotLine.append(clear);
              } else {
                const mark = node('button', 'Remember where it is'); mark.disabled = off;
                mark.title = `Keep where it points now, its zoom and whether it follows as the way back (or say “and ${targets.remember}” while it is on air)`;
                mark.onclick = () => gimbalTarget({ action: 'remember' }, 'Remember where it is');
                spotLine.append(node('span', 'No spot remembered. '), mark);
              }
              box.append(spotLine);
              const list = node('ul', '');
              for (const target of targets.list) {
                const item = node('li', '');
                if (targetEditing.get(camera.id) === target.id) {
                  const name = document.createElement('input'); name.type = 'text'; name.maxLength = 40; name.value = target.name; name.setAttribute('aria-label', `Name of ${target.name}`);
                  const phrases = document.createElement('input'); phrases.type = 'text'; phrases.maxLength = 250; phrases.value = target.phrases.join(', '); phrases.placeholder = 'other words for it, with commas';
                  phrases.setAttribute('aria-label', `Other words for ${target.name}`);
                  const keep = node('button', 'Keep'); keep.onclick = () => gimbalTarget({ action: 'change', id: target.id, name: name.value, phrases: phrases.value.split(',').map(p => p.trim()).filter(Boolean) }, 'Change target');
                  const cancel = node('button', 'Cancel'); cancel.onclick = () => { targetEditing.delete(camera.id); refresh(); };
                  for (const field of [name, phrases]) field.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); keep.click(); } });
                  item.append(name, ' ', phrases, ' ', keep, ' ', cancel);
                } else {
                  const said = [target.name, ...target.phrases].map(p => `“${p}”`).join(', ');
                  item.append(node('span', `${target.name}${target.zoom_percent ? ` · ${(target.zoom_percent / 100).toFixed(1)}x` : ''} · heard as ${said}${target.stale ? ' · the phone restarted since it was saved: aim it where its home was and set home again, or aim it and save it again' : ''} `));
                  const go = node('button', 'Go'); go.disabled = off || target.stale; go.title = 'Turn it there now, to check (it stops following until Back)';
                  go.onclick = () => gimbalTarget({ action: 'go', id: target.id }, `Go to ${target.name}`);
                  const edit = node('button', 'Rename'); edit.title = 'Change its name, or the other words it is called by';
                  edit.onclick = () => { targetEditing.set(camera.id, target.id); refresh(); };
                  const drop = node('button', 'Delete'); drop.onclick = async () => { if (await concert.sure(`Delete the target “${target.name}” from ${camera.name}?`, { ok: 'Delete', danger: true })) gimbalTarget({ action: 'delete', id: target.id }, 'Delete target'); };
                  item.append(go, ' ', edit, ' ', drop);
                }
                list.append(item);
              }
              if (targets.list.length) box.append(list);
              if (targets.list.length < targets.most) {
                const name = document.createElement('input'); name.type = 'text'; name.maxLength = 40; name.placeholder = 'what it shows: the pot'; name.setAttribute('aria-label', `Name for a new target on ${camera.name}`);
                const save = node('button', 'Save as target'); save.disabled = off; save.title = 'Aim it (and zoom) with the arrows first: where it points now and its zoom are kept under this name';
                save.onclick = () => { if (!name.value.trim()) { concert.tell('Give the target a name: what it shows, as you will say it.'); return; } gimbalTarget({ action: 'save', name: name.value }, 'Save as target'); };
                name.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); save.click(); } });
                const row = node('div', ''); row.append(name, ' ', save); box.append(row);
              }
              box.append(node('small', targets.list.length
                ? (targets.voice ? `Say “show the ${targets.list[0].name}” (with listening on) to turn it there; “and ${targets.remember}” first keeps a spot to come back to; “${targets.back}” puts it back there, or as it was, following again if it was.` : 'Target calls are switched off for this kind of event (Director page, Voice).')
                : `Aim it at something it should show on cue (the pot, the board), then Save as target. Kept for ${targets.mode_name} only.`));
              turn.append(box);
            }
            // An X3 (app 0.9.56): roll the phone between portrait and either landscape, recentre, its mode and battery.
            if (gimbal.can_orient) turn.append(x3Block(camera, gimbal, off));
            // Following someone (app 0.9.27): the phone finds faces in its own picture and turns the gimbal itself; the
            // arrows take over for a few seconds whenever they are used.
            if ((camera.telemetry || {}).capabilities?.gimbal_follow) {
              // Whom to follow, and its follow plan: follow.js, shared with the Operate page so both are the same setting.
              turn.append(gimbalFollow.block(camera, { role, off, post: (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) }),
                send: (c, command, parameters, label) => send(c, command, parameters, label), refresh, tell: message => concert.tell(message) }),
                node('small', 'The phone turns the gimbal to keep that face a little above the middle, and keeps someone who turns away by their body (app 0.9.30); for performers, the manager recognises them about once a second and points the phone at whom its plan says. The arrows take over for three seconds whenever you use them.'));
            }
            // Aiming from the stage (app 0.9.37, stageaim.py): the wide shot says where someone stands, the room map which
            // way that is from here. Calibrated once: aim it at the middle of the stage with the arrows, then Set.
            if (gimbal.stage) {
              const stage = gimbal.stage, gimbalStage = async (action, label) => {
                try { await api(`/api/cameras/${encodeURIComponent(camera.id)}/gimbal-stage`, { method: 'POST', body: JSON.stringify({ action }) }); refresh(); }
                catch (error) { concert.fail(error, `${label}: `); }
              };
              const aimed = node('p', 'Aim from the stage: ');
              const calibrate = node('button', stage.calibrated ? 'Set again' : 'Set: it points at centre stage'); calibrate.disabled = off || !stage.on_map;
              calibrate.title = stage.on_map ? 'Aim it at the middle of the stage with the arrows first. The manager then turns it towards whoever the wide shot sees, when it has lost them or before the director needs it.' : 'Put this camera on the room map first (Stage layout)';
              calibrate.onclick = () => gimbalStage('calibrate', 'Set centre stage');
              aimed.append(calibrate);
              if (stage.calibrated) {
                const centre = node('button', 'Centre stage'); centre.disabled = off; centre.title = 'Turn it back to the middle of the stage, to check the calibration';
                centre.onclick = () => gimbalStage('centre', 'Centre stage');
                const drop = node('button', 'Forget'); drop.className = 'danger'; drop.disabled = off; drop.onclick = () => gimbalStage('forget', 'Forget the calibration');
                aimed.append(' ', centre, ' ', drop);
                if (stage.why) aimed.append(node('span', ` · ${{ following: '', pointing: 'turning it to ', waiting: 'waiting: ', idle: '' }[stage.state] ?? ''}${stage.why}`));
              } else if (!stage.on_map) aimed.append(node('small', ' Put this camera and the wide camera on the room map first (Stage layout).'));
              turn.append(aimed);
              if (gimbal.attitude) turn.append(node('small', `The phone says its camera points at pan ${gimbal.attitude.pan}°, tilt ${gimbal.attitude.tilt}° (from its rotation sensor; the pan counts from wherever the sensor started, and is kept anchored from the wide shot while it follows someone).`));
            }
          }
          // Hung upside down: the arrows are turned round. The picture is turned round on its own, under Picture & stream.
          const hung = node('p', ''), hungLabel = node('label', ''), hungBox = document.createElement('input'); hungBox.type = 'checkbox';
          hungBox.checked = gimbal.upside_down; hungBox.disabled = off;
          hungBox.onchange = () => set({ upside_down: hungBox.checked }, `Gimbal: upside down ${hungBox.checked ? 'on' : 'off'}`);
          hungLabel.append(hungBox, node('span', ' Mounted upside down (hanging)'));
          hung.append(hungLabel);
          turn.append(hung, node('small', 'Turns both arrows round, so they still go the way they point. To turn the picture itself, see Picture & stream.'));
          // Right on an X3 or MT3 as it comes; for a gimbal that turns another way, put right here once, for this phone.
          const axes = node('p', 'If it turns the wrong way: ');
          for (const [key, text] of [['swap', 'swap pan and tilt'], ['invert_pan', 'reverse pan'], ['invert_tilt', 'reverse tilt']]) {
            const label = node('label', ''), box = document.createElement('input'); box.type = 'checkbox'; box.checked = gimbal[key]; box.disabled = off;
            box.onchange = () => set({ [key]: box.checked }, `Gimbal: ${text} ${box.checked ? 'on' : 'off'}`);
            label.append(box, node('span', ` ${text} `)); axes.append(label);
          }
          const other = node('button', 'Pair a different gimbal'); other.disabled = off;
          other.title = 'Lets go of this one and looks for gimbals near the phone. Not while streaming or recording.';
          other.onclick = async () => { if (await concert.sure(`${camera.name}: let go of this gimbal and look for another? Switch the new one on near the phone, and close Hohem’s app.`, { ok: 'Look' })) set({ address: '', look: true }, 'Pair a different gimbal'); };
          turn.append(other);
          const forget = node('button', 'Forget this gimbal'); forget.className = 'danger'; forget.disabled = off;
          forget.onclick = async () => { if (await concert.sure(`${camera.name}: forget its gimbal? The phone lets go of it until one is chosen again.`, { ok: 'Forget' })) set({ address: '' }, 'Forget gimbal'); };
          turn.append(axes, node('p', `${gimbal.model ? `Hohem ${gimbal.model} · ` : ''}${gimbal.name || 'Gimbal'} ${gimbal.address}`), forget);
        }
        if (gimbal.nearby.length) {
          // A gimbal let go of here is listed again by a later look, but never taken by itself: it may be the only one.
          turn.append(node('p', gimbal.address ? 'Other gimbals nearby:' : gimbal.nearby.length === 1 ? 'A gimbal is nearby. Is it the one holding this phone?' : 'Several gimbals are nearby. Which one holds this phone?'));
          const list = node('ul', '');
          for (const other of gimbal.nearby) {
            const item = node('li', `${other.name || 'Gimbal'} ${other.address}${other.rssi ? ` · ${other.rssi} dBm` : ''} `);
            const use = node('button', 'This one'); use.disabled = off; use.onclick = () => set({ address: other.address }, `Use gimbal ${other.address}`);
            item.append(use); list.append(item);
          }
          const again = node('button', 'Look again'); again.disabled = off; again.onclick = () => set({ look: true }, 'Look for gimbals');
          turn.append(list, again);
        }
        turn.append(node('small', ' Pair the gimbal with the phone once (Hohem’s app does it), then close Hohem’s app: it holds the gimbal while it is open.'));
      }
      for (const group of [shots, picture, upkeep, chill, turn]) if (group.childElementCount > 1) more.append(group);
      const following = more.querySelector(':scope > .network-follow'); if (following && upkeep.parentNode === more) upkeep.before(following);
      if (more.childElementCount > 1) {
        // Open, the card has the whole width: its readings and buttons on one side, its groups on the other (style.css).
        const [, ...inside] = more.children, groups = inside.filter(each => each.matches('details.fold')), rest = inside.filter(each => !groups.includes(each));
        const side = (name, children) => { const made = node('div', ''); made.className = name; made.append(...children); return made; }, body = node('div', ''); body.className = 'card-body';
        if (rest.length) body.append(side('card-now', rest)); if (groups.length) body.append(side('card-groups', groups));
        more.append(body); card.append(more);
      }
      grid.append(card);
      } catch (error) { console.error(error); grid.append(failedCard(`Camera ${slot}`, error)); }
    }
    try {
    if (aside.length) {
      // Paired, but not used at this location: one line each, and the way back.
      const card = node('article', ''); card.className = 'set-aside';
      card.append(node('h2', 'Not in use here'));
      for (const camera of aside) {
        const t = camera.telemetry || {}, row = node('div', ''); row.className = 'paired-camera';
        row.append(node('span', `${camera.name} · slot ${camera.slot} · ${camera.online ? `connected, not used${t.armed ? ' · armed' : ''}${t.streaming ? ' · streaming' : ''}${t.recording ? ' · RECORDING' : ''}` : 'offline'}`));
        if (role === 'admin') row.append(renameButton(camera), asideButton(camera), removeButton(camera));
        card.append(row);
      }
      card.append(node('small', 'Kept paired with their settings, and left out of the director, “Start All”, ' + withObs('the OBS scenes ') + 'and the readiness checks at this location.'));
      grid.append(card);
    }
    } catch (error) { console.error(error); grid.append(failedCard('Not in use here', error)); }
    if (beacons.length) {
      const card = node('article', ''); card.className = 'set-aside';
      const line = node('small', `Not shown here, being ${beacons.length === 1 ? 'a stage beacon' : 'stage beacons'}: ${beacons.map(b => `${b.name} (${b.online ? 'connected' : 'offline'})`).join(', ')}. Looked after on `);
      const go = document.createElement('a'); go.href = '/calibration'; go.textContent = 'Set up › Calibrate'; line.append(go, '.');
      card.append(line); grid.append(card);
    }
    });
    paintActivity();
  } catch (error) { console.error(error); concert.fail(error); }
}
