'use strict';
// The Live page's Steer view: its Monitor (monitor.py, routes/monitor.py): what OBS's multiview, preview and stats dock gave, without
// OBS. Every camera in use as a small picture once a second (only its keyframes are decoded), the programme engine's
// own picture of the programme twice a second, and the engine's state: late frames, frozen cameras, the recording and
// the stream. The small pictures are the page's cameras to choose from: pressing one shows it large with its controls
// (operateView, operate.js) and puts nothing on air. Monitor, in View and controller settings (kept in this browser), off:
// no pictures and nothing decoded for them, the cameras still there by name. It reads the Operate page's `state`
// (operate.js) for the cameras and what is on air; the clickable demo (demo-site) gives its drawn stills instead.
(() => {
  const section = document.querySelector('#monitor'), wall = document.querySelector('#multiview'), panel = document.querySelector('#engine-panel');
  const fold = document.querySelector('#engine-fold'), foldSaid = document.querySelector('#engine-said');
  const preview = document.querySelector('#programme-preview'), toggle = document.querySelector('#monitor-on');
  const demo = () => window.concertDemo?.feed;
  const PROGRAMME = '*programme', OLD_S = 4, GONE_S = 10;
  const tiles = new Map(), urls = new Map(), seen = new Map();     // tag -> tile; tag -> object URL; tag -> when its picture came
  let socket = null, open = false, sent = '', monitor = null;
  const node = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
  let on = true; try { on = localStorage.getItem('operate.monitor') !== 'off'; } catch (error) { /* shown */ }
  toggle.checked = on;
  { const img = preview.querySelector('img'); img.onload = () => { img.hidden = false; preview.querySelector('.said').hidden = true; }; }
  toggle.onchange = () => { on = toggle.checked; try { localStorage.setItem('operate.monitor', on ? 'on' : 'off'); } catch (error) { /* this visit */ } show(); };

  // Every camera in use but the stage beacon (a phone showing the beacon to the others, no camera of the show).
  const cameras = () => (typeof state !== 'undefined' && state?.cameras ? state.cameras.filter(c => c.in_use !== false && !(c.kind !== 'network' && c.telemetry?.beacon?.on)) : []);
  const onAir = () => { const d = (typeof state !== 'undefined' && state?.director) || {}; return new Set([...(d.pair || []), ...(d.on_air ? [d.on_air] : [])]); };

  function picture(tag, jpeg) {
    const tile = tag === PROGRAMME ? preview : tiles.get(tag); if (!tile) return;
    const img = tile.querySelector('img'), url = URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' }));
    img.src = url; seen.set(tag, Date.now());
    const before = urls.get(tag); urls.set(tag, url); if (before) URL.revokeObjectURL(before);
  }
  function said(tag, text) {
    const tile = tag === PROGRAMME ? preview : tiles.get(tag); if (!tile) return;
    const line = tile.querySelector('.said'); line.hidden = !text; line.textContent = text || '';
    if (text) tile.querySelector('img').hidden = true;
  }

  // One connection for every picture, as the live pictures below have (a browser keeps six to an address).
  function connect() {
    if (demo() || !on) return;
    const wanted = () => JSON.stringify({ cameras: [...tiles.keys()], programme: true });
    if (socket) { if (open && wanted() !== sent) { sent = wanted(); socket.send(sent); } return; }
    socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/monitor/feeds`);
    socket.binaryType = 'arraybuffer';
    socket.onopen = () => { open = true; sent = wanted(); socket.send(sent); };
    socket.onmessage = event => {
      if (typeof event.data === 'string') { const told = JSON.parse(event.data); said(told.id, `No picture: ${told.error}`); return; }
      const bytes = new Uint8Array(event.data), length = bytes[0], tag = new TextDecoder().decode(bytes.subarray(1, 1 + length));
      picture(tag, bytes.subarray(1 + length));
    };
    socket.onclose = () => { socket = null; open = false; if (on) setTimeout(connect, 2000); };
  }

  function show() {
    section.hidden = fold.hidden = !on;
    document.querySelector('#pictures').classList.toggle('names-only', !on);
    if (!on && listening) listen(false);
    draw();
    if (!on && socket) { socket.close(); return; }
    connect();
  }

  function draw() {
    const all = cameras(), air = onAir(), states = new Map((on && monitor?.cameras || []).map(c => [c.id, c]));
    const view = window.operateView, chosen = view?.selected();
    for (const [id, tile] of tiles) if (!all.some(c => c.id === id)) { tile.remove(); tiles.delete(id); const url = urls.get(id); if (url) URL.revokeObjectURL(url); urls.delete(id); }
    for (const camera of all) {
      let tile = tiles.get(camera.id);
      if (!tile) {
        tile = node('button', undefined, 'glimpse'); tile.type = 'button'; tile.dataset.id = camera.id;
        tile.title = `Show ${camera.name} large, with its controls (does not put it on air)`;
        tile.onclick = () => view?.select(camera.id, true);
        const box = node('span', undefined, 'picture'), img = document.createElement('img'), line = node('span', 'Waiting for its picture…', 'said');
        img.alt = ''; img.hidden = true; img.onload = () => { img.hidden = false; line.hidden = true; };
        if (demo()) { img.onerror = () => { img.hidden = true; line.hidden = false; }; img.src = window.concertDemo.feed(camera.id); }
        box.append(img, line); tile.append(box, node('span', undefined, 'marks'), node('span', undefined, 'caption'));
        wall.append(tile); tiles.set(camera.id, tile);
      }
      const engine = states.get(camera.id), marks = tile.querySelector('.marks');
      // Its name under the picture, and over the picture how it stands: a mark that comes or goes moves no other camera's button.
      tile.querySelector('.caption').replaceChildren(node('span', camera.name, 'name')); marks.replaceChildren();
      const stands = typeof state !== 'undefined' && state?.director ? window.concert.stands(state.director, camera.id) : null;
      if (stands) marks.append(node('span', stands.word, `mark ${stands.kind}`));
      for (const index of view?.drivers(camera.id) || []) { const badge = node('span', `Controller ${index + 1}`, 'badge'); badge.style.background = view.colour(index); badge.style.color = '#101820'; marks.append(badge); }
      if (engine && engine.state !== 'on_time') marks.append(node('span', engine.state === 'frozen' && engine.frozen_seconds ? `frozen ${engine.frozen_seconds} s` : engine.said, 'badge warn'));
      const age = seen.has(camera.id) ? (Date.now() - seen.get(camera.id)) / 1000 : null;
      if (on && !demo() && age !== null && age > OLD_S) marks.append(node('span', age > GONE_S ? 'no new picture' : `${Math.round(age)} s old`, 'badge old'));
      tile.setAttribute('aria-pressed', String(camera.id === chosen));
      tile.classList.toggle('on-air', air.has(camera.id)); tile.classList.toggle('off', stands?.kind === 'off'); tile.classList.toggle('next', stands?.kind === 'next');
      tile.classList.toggle('missing', !!engine && engine.state !== 'on_time');
    }
    if (on) { drawProgramme(); drawPanel(); }
  }

  // Which picture of the programme it is, under it.
  const from = engine => { const words = engine ? '(the engine’s, twice a second)' : `(${window.concert.obsOn() ? 'from OBS, every 2 seconds: ' : ''}the programme engine is not running)`, line = document.querySelector('#programme-from'); if (line.textContent !== words) line.textContent = words; preview.querySelector('img').alt = engine ? 'The programme, as the engine makes it' : `The programme${window.concert.obsOn() ? ', as OBS shows it' : ''}`; };
  let asking = false, askedAt = 0;
  async function fromObs() {
    if (asking || document.hidden || Date.now() - askedAt < 1900) return;
    asking = true; askedAt = Date.now();
    try {
      const response = await fetch('/api/programme/picture?width=960');
      if (!response.ok) { const why = (await response.json().catch(() => ({}))).detail || `HTTP ${response.status}`; if (!monitor?.running) said(PROGRAMME, /^No picture/.test(why) ? why : `No picture: ${why}`); return; }
      const jpeg = await response.arrayBuffer(); if (!monitor?.running) picture(PROGRAMME, jpeg);
    } catch (error) { said(PROGRAMME, 'No picture: the manager did not answer'); }
    finally { asking = false; }
  }
  setInterval(() => { if (on && !demo() && monitor && !monitor.running && window.concert.role !== 'tech') fromObs(); }, 1000);

  function drawProgramme() {
    const img = preview.querySelector('img'), air = [...onAir()];
    if (demo()) {
      // The demo has no engine: the on-air camera's drawn still stands in for the programme.
      const want = air.length ? window.concertDemo.feed(air[0]) : ''; from(monitor?.running);
      if (want && img.dataset.src !== want) { img.dataset.src = want; img.src = want; }
      if (!want) said(PROGRAMME, 'Nothing on air yet');
      return;
    }
    if (!monitor) return;                 // not told yet whether the engine runs: it waits for the picture, and says so
    if (!monitor.running) {
      // The engine makes no picture: OBS's is shown instead, the one the Pictures view shows, and said to be that. It is not a setup tech's to see.
      if (window.concert.role !== 'tech') { from(false); fromObs(); }
      else said(PROGRAMME, monitor.level === 'off' ? `The programme engine is off${window.concert.obsOn() ? ': the programme is OBS’s, seen in OBS' : ''}` : 'The programme engine is not running');
      return;
    }
    from(true);
    const age = seen.has(PROGRAMME) ? (Date.now() - seen.get(PROGRAMME)) / 1000 : null;
    if (age === null || (!monitor.preview && age > OLD_S)) said(PROGRAMME, 'Waiting for the engine’s picture…');
  }

  const size = bytes => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round((bytes || 0) / 1e6)} MB`;
  const time = seconds => seconds >= 3600 ? `${Math.floor(seconds / 3600)} h ${Math.floor(seconds % 3600 / 60)} min` : seconds >= 60 ? `${Math.floor(seconds / 60)} min` : `${seconds} s`;
  function drawPanel() {
    const m = monitor; if (!m) return;
    panel.className = fold.className = `level-${m.level}`;
    const lines = [];
    if (!m.running) { lines.push(node('p', m.said)); foldSaid.textContent = ' · not running'; }
    else {
      lines.push(node('p', m.programme_from === 'engine' ? `On air from the engine, each picture ${m.delay_seconds} s after it was taken.` : `The engine runs off air${window.concert.obsOn() ? ' (the programme is from OBS’s cameras)' : ''}, each picture ${m.delay_seconds} s after it was taken.`));
      const r = m.recent;
      lines.push(node('p', r ? `Last ${r.seconds} s: ${r.frames} frames made, ${r.late} late, ${r.skipped} skipped${r.mixer_dropped ? `, ${r.mixer_dropped} dropped by the mixer` : ''}.` : 'Frames: counting…'));
      if (m.resting) lines.push(node('p', `Resting for ${time(Math.round(m.resting.seconds || 0))}: no camera is sending, so nothing is encoded. It wakes at once when a camera sends, or Record or Stream is pressed.`));
      const frozen = m.cameras.filter(c => c.state === 'frozen'), other = m.cameras.filter(c => c.state !== 'frozen' && c.state !== 'on_time');
      lines.push(node('p', !m.cameras.length ? 'No cameras yet.' : !frozen.length && !other.length ? `All ${m.cameras.length} cameras on time.`
        : [frozen.length ? `Frozen: ${frozen.map(c => `${c.name}${c.on_air ? ' (on air)' : ''}${c.frozen_seconds ? ` ${c.frozen_seconds} s` : ''}`).join(', ')}` : '',
           other.length ? other.map(c => `${c.name}: ${c.said}`).join(', ') : ''].filter(Boolean).join('. ') + '.'));
      lines.push(node('p', m.recording ? `Recording its own programme: ${time(m.recording.seconds || 0)}, ${size(m.recording.bytes)} so far.` : m.recording_refused ? `Not recording: ${m.recording_refused}.` : 'Not recording.'));
      // Folded, its state in a few words.
      foldSaid.textContent = ` · ${m.problem || (frozen.length ? `frozen: ${frozen.map(c => c.name).join(', ')}` : other.length ? `${other.length} camera${other.length > 1 ? 's' : ''} not on time` : m.programme_from === 'engine' ? 'on air' : 'off air')}`;
      const s = m.stream;
      lines.push(node('p', s ? `Stream: ${s.state}${s.bitrate_kbps ? `, ${(s.bitrate_kbps / 1000).toFixed(1)} Mb/s` : ''}${s.reconnects ? `, ${s.reconnects} reconnects` : ''}${s.problem ? ` (${s.problem})` : ''}.` : window.concert.obsOn() ? 'Stream: OBS’s (the engine does not stream yet).' : 'Not streaming.'));
      if (m.problem) lines.push(node('p', `Problem: ${m.problem}`));
    }
    panel.replaceChildren(...lines);
  }

  // Listen: the programme's sound as the engine makes it (enginelisten.py, /api/monitor/listen), played here. Each piece
  // is scheduled LEAD_S after the one before it ends, from when the first came: enough to ride out the network's
  // unevenness. Late (the browser fell behind, or a piece was lost), it starts again LEAD_S on; far ahead, a piece is
  // let go, so the hold never grows. The meter is each piece's peak, falling back slowly; the figure beside it the
  // level over the last few pieces (root mean square). The picture above is written 43 ms after the sound of the same
  // moment leaves the engine, but only twice a second, and looked for four times a second: the sound plays about LEAD_S
  // after it comes, so it is heard about 0.3 s before the picture on average (docs/PROGRAMME_ENGINE.md).
  const listenButton = document.querySelector('#listen-button'), meter = document.querySelector('#listen-level');
  const levelText = document.querySelector('#listen-db'), listenSaid = document.querySelector('#listen-said');
  const LEAD_S = 0.12, MOST_S = 0.5, FLOOR_DB = -60;
  let sound = null, soundSocket = null, playAt = 0, shown = FLOOR_DB, energy = [], listening = false;
  const db = value => value > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(value)) : FLOOR_DB;
  function level(peak, rms) {
    shown = Math.max(db(peak), shown - 1.5);
    energy.push(rms * rms); if (energy.length > 15) energy.shift();
    meter.value = shown; meter.textContent = `${Math.round(shown)} dB`;
    levelText.textContent = `${Math.round(db(Math.sqrt(energy.reduce((a, b) => a + b, 0) / energy.length)))} dB`;
  }
  function play(data, rate) {
    const pcm = new Int16Array(data); if (!pcm.length) return;
    const buffer = sound.createBuffer(1, pcm.length, rate), channel = buffer.getChannelData(0);
    let peak = 0, sum = 0;
    for (let i = 0; i < pcm.length; i++) { const v = pcm[i] / 32768; channel[i] = v; const a = Math.abs(v); if (a > peak) peak = a; sum += v * v; }
    level(peak, Math.sqrt(sum / pcm.length));
    const now = sound.currentTime;
    if (playAt > now + MOST_S) return;                     // far ahead: this piece let go
    if (playAt < now + 0.01) playAt = now + LEAD_S;        // the first, or late: LEAD_S on again
    const source = sound.createBufferSource(); source.buffer = buffer; source.connect(sound.destination); source.start(playAt);
    playAt += buffer.duration;
    listenSaid.textContent = `Playing, ${Math.round((playAt - now) * 1000 + (sound.outputLatency || sound.baseLatency || 0) * 1000)} ms held here.`;
  }
  function hear() {
    if (!listening || soundSocket) return;
    let rate = 48000;
    soundSocket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/monitor/listen`);
    soundSocket.binaryType = 'arraybuffer';
    soundSocket.onmessage = event => {
      if (typeof event.data !== 'string') { play(event.data, rate); return; }
      const told = JSON.parse(event.data);
      if (told.rate) rate = told.rate;
      if (told.quiet) { listenSaid.textContent = `Nothing to hear: ${told.quiet}.`; level(0, 0); }
    };
    soundSocket.onclose = () => { soundSocket = null; if (listening) { listenSaid.textContent = 'Reconnecting…'; setTimeout(hear, 2000); } };
  }
  function listen(on) {
    listening = on; listenButton.setAttribute('aria-pressed', String(on)); listenButton.textContent = on ? 'Stop listening' : 'Listen';
    if (on) {
      if (demo()) { listenSaid.textContent = 'The demo has no sound.'; listening = false; listenButton.setAttribute('aria-pressed', 'false'); listenButton.textContent = 'Listen'; return; }
      // Made on the click, so the browser lets it play; at the engine's rate, so nothing is resampled here.
      if (!sound) { const Context = window.AudioContext || window.webkitAudioContext; sound = new Context({ latencyHint: 'interactive', sampleRate: 48000 }); }
      sound.resume(); playAt = 0; listenSaid.textContent = 'Connecting…'; hear();
    } else {
      if (soundSocket) soundSocket.close();
      if (sound) { sound.close(); sound = null; }
      shown = FLOOR_DB; energy = []; meter.value = FLOOR_DB; levelText.textContent = ''; listenSaid.textContent = '';
    }
  }
  listenButton.onclick = () => listen(!listening);

  const read = window.concert.single(async () => {
    if (!on || !document.querySelector('#operate') || document.querySelector('#operate').hidden) return;
    // Given up after 10 s (concert.fetchJson); the page's own refresh says when the manager cannot be reached.
    const { response, data } = await window.concert.fetchJson('/api/monitor').catch(() => ({}));
    if (response?.ok) monitor = data;
    draw(); connect();
  });
  window.concert.every(read, 1000);
    // A camera's last small picture, while it is fresh: what its large one shows until the live one comes.
  const last = id => on && seen.has(id) && Date.now() - seen.get(id) < OLD_S * 1000 ? urls.get(id) : null;
  window.operateMonitor = { draw, last };
  show();
})();
