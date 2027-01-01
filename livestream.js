'use strict';
// The Live stream page (Set up): where the programme engine's live stream goes, how good its picture is, and how it
// leaves this computer. The services, their addresses and the bitrates suggested come from the manager
// (streamservices.py). Nothing here starts a stream: Start stream is on the Show and Operate pages. What is being
// chosen is kept in `draft` until it is saved, so the reading every few seconds never undoes it.
(() => {
  const panel = document.querySelector('#live-stream');
  if (!panel) return;
  let state = null, draft = {}, busy = false, said = '', failed = false, timer = null, drawn = '';
  const el = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
  const mbps = kbps => `${Number((kbps / 1000).toFixed(1))} Mb/s`;
  const service = id => state.services.find(s => s.id === id);
  const chosen = () => draft.service ?? state.service ?? 'obs';
  const width = () => state.single ? 3840 : draft.width ?? state.width;
  const suggested = w => (service(chosen()) || service('other')).kbps[w];
  const nameOf = w => state.qualities.find(q => q.width === w)?.name || `${w} wide`;
  const link = (href, text) => { const a = el('a', text); a.href = href; if (/^https/.test(href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } return a; };

  async function save(path, body, done, clear) {
    busy = true; said = 'Saving…'; failed = false; draw();
    try {
      await api(path, { method: 'POST', body: JSON.stringify(body) });
      for (const name of clear) delete draft[name];
      said = done;
    } catch (error) { said = error.message; failed = true; }
    busy = false;
    await read(); draw();
  }
  const button = (text, act, className) => { const b = el('button', text, className); b.type = 'button'; b.disabled = busy; b.onclick = act; return b; };
  function radio(group, checked, title, detail, pick, disabled) {
    const label = el('label', undefined, `stream-choice${checked ? ' chosen' : ''}${disabled ? ' off' : ''}`), input = document.createElement('input');
    input.type = 'radio'; input.name = `stream-${group}`; input.checked = checked; input.disabled = !!disabled || busy; input.setAttribute('aria-label', title); input.onchange = pick;
    label.append(input, el('strong', title)); if (detail) label.append(el('small', detail));
    return label;
  }
  function tick(checked, words, change, disabled) {
    const label = el('label', undefined, 'stream-tick'), input = document.createElement('input');
    input.type = 'checkbox'; input.checked = checked; input.disabled = busy || !!disabled; input.onchange = () => change(input.checked);
    label.append(input, el('span', ` ${words}`)); return label;
  }

  function status() {
    const box = el('div', undefined, 'stream-status'), out = state.out;
    const where = state.service ? `${service(state.service).name}${state.service === 'other' && state.server ? ` (${state.server})` : ''}` : window.concert.obsOn() ? 'the service set up in OBS' : 'nowhere yet: choose a service below';
    if (out.wanted) box.append(el('p', window.concert.streamWords({ engine_stream: { ...out, from_engine: true } }).line.trim(), out.state === 'connected' ? 'activity running' : 'recording-warning'));
    else box.append(el('p', `Set to go to ${where}${state.service && !out.key_set ? ', with no stream key yet' : ''}, in ${nameOf(state.single ? 3840 : state.width)} at ${mbps(state.kbps)}.`, state.service && !out.key_set ? 'recording-warning' : ''));
    if (!state.engine_on) {
      const p = el('p', 'These settings are for the programme engine’s own stream, and the engine is switched off' + (window.concert.obsOn() ? ': Start stream starts OBS’s stream, to the service set up in OBS. ' : '. ')); p.append(link('/system#pc', 'Switch the engine on under System › This computer')); box.append(p);
    } else {
      if (!out.switched_on) {
        const p = el('p', 'The engine is not making a live stream yet. ', 'recording-warning');
        p.append(button('Switch the live stream on', () => save('/api/engine', { stream: true }, 'Switched on: the engine makes the live stream from its next restart, once nothing is being recorded or streamed.', []), 'primary')); box.append(p);
      } else if (state.restart_waiting) box.append(el('p', 'The picture settings are saved, and the engine takes them up when it next restarts: by itself, once nothing is being recorded or streamed.'));
      if (window.concert.obsOn() && state.programme_from !== 'engine' && !out.wanted) { const p = el('p', 'The programme comes from OBS now, so Start stream starts OBS’s stream, not this one. '); p.append(link('/system#pc', 'Change it under System › This computer')); box.append(p); }
      if (state.programme_from === 'engine') { const p = el('p', ''); p.append(link(window.concert.at('/'), out.wanted ? 'Stop the stream on the Live page' : 'Start the stream on the Live page')); box.append(p); }
    }
    return box;
  }

  function destination() {
    const box = el('article'); box.append(el('h3', '1. Where it goes'));
    const cards = el('div', undefined, 'stream-choices'); cards.setAttribute('role', 'radiogroup'); cards.setAttribute('aria-label', 'Where the stream goes');
    const pick = id => () => { draft.service = id; delete draft.server; delete draft.key; said = ''; draw(); };
    for (const s of state.services) cards.append(radio('service', chosen() === s.id, s.name, state.service === s.id ? 'in use' : '', pick(s.id)));
    if (window.concert.obsOn()) cards.append(radio('service', chosen() === 'obs', 'As set up in OBS', state.service ? '' : 'in use', pick('obs')));
    box.append(cards);
    const s = service(chosen()), same = chosen() === (state.service || 'obs');
    if (!s && !window.concert.obsOn()) { box.append(el('p', 'Choose the service the stream goes to.')); return box; }
    if (!s) {
      box.append(el('p', 'Uses the server and key in OBS under Settings › Stream. OBS must be open when the stream starts, with an rtmp:// or rtmps:// address there: a service picked from OBS’s list with an automatic server does not work. Choosing a service here is simpler.'));
      if (!same) box.append(button('Use the one in OBS', () => save('/api/engine', { stream_server: '', stream_key: '' }, 'Saved: the stream goes to the service set up in OBS.', ['service', 'server', 'key']), 'primary'));
      return box;
    }
    let address = null;
    if (s.servers.length > 1) {
      const label = el('label', s.id === 'twitch' ? 'Server nearest the venue ' : 'Connection '), select = document.createElement('select');
      if (same && !state.server_url) select.append(new Option(`The address set now (${state.server})`, ''));
      for (const one of s.servers) select.append(new Option(one.name, one.url));
      select.value = draft.server ?? (same ? state.server_url || '' : s.servers[0].url); select.disabled = busy;
      select.onchange = () => { draft.server = select.value; }; address = () => select.value; label.append(select); box.append(label);
    } else if (s.servers.length) address = () => same && !state.server_url ? '' : s.servers[0].url;
    else {
      const label = el('label', 'Server address '), input = document.createElement('input');
      input.type = 'text'; input.spellcheck = false; input.autocomplete = 'off'; input.className = 'wide'; input.disabled = busy; input.value = draft.server || '';
      input.placeholder = same ? `${state.server || 'set'} (type to change)` : 'rtmp://… or rtmps://…'; input.oninput = () => { draft.server = input.value; };
      address = () => input.value.trim(); label.append(input); box.append(label);
    }
    const keyLabel = el('label', 'Stream key '), key = document.createElement('input');
    key.type = 'password'; key.autocomplete = 'off'; key.className = 'wide'; key.disabled = busy; key.value = draft.key || '';
    key.placeholder = same && state.out.key_set ? 'a key is kept (type to change it)' : 'paste the stream key'; key.oninput = () => { draft.key = key.value; };
    keyLabel.append(key); box.append(keyLabel);
    const help = el('p', `${s.key_help} `); if (s.key_page) help.append(link(s.key_page, `Open ${s.name}`)); box.append(help);
    box.append(el('small', 'The key is kept with this computer’s other secrets and never shown again. Anyone who has it can stream to your channel.' + (same ? '' : ' The key saved for the service used before is removed when you change service.')));
    const row = el('p', '');
    row.append(button('Save destination', () => {
      const server = address(), body = { ...(server ? { stream_server: server } : {}), ...(key.value.trim() ? { stream_key: key.value.trim() } : {}) };
      if (!same && !server) { said = 'Give the server address first.'; failed = true; draw(); return; }
      if (!same && !body.stream_key && s.id !== 'other') { said = `Paste the stream key from ${s.name} first.`; failed = true; draw(); return; }
      // One encode for both is the recording too: never brought down for a service that takes no 4K.
      if (state.single && !s.kbps[3840]) { said = `One encode for both is on, and it is 4K, which ${s.name} is not offered: switch it off under Options first, so that the recording keeps its quality.`; failed = true; draw(); return; }
      if (!Object.keys(body).length) { said = 'Nothing was changed.'; failed = false; draw(); return; }
      // Another service with a lower ceiling: the size and bitrate come down to what it takes, in the same save.
      if (!state.single && !s.kbps[state.width]) Object.assign(body, { stream_width: 1920, stream_kbps: s.kbps[1920] });
      else if (s.most_kbps && state.kbps > s.most_kbps) body.stream_kbps = s.most_kbps;
      save('/api/engine', body, `Saved: the stream goes to ${s.name} from the next Start stream.${body.stream_kbps ? ` Its picture was brought down to what ${s.name} takes.` : ''}`, ['service', 'server', 'key', 'width', 'kbps']);
    }, 'primary'));
    box.append(row); return box;
  }

  function quality() {
    const box = el('article'), s = service(chosen()) || service('other'), w = width(), now = draft.kbps ?? (draft.width ? suggested(w) : state.kbps);
    box.append(el('h3', '2. Picture quality'));
    const cards = el('div', undefined, 'stream-choices'); cards.setAttribute('role', 'radiogroup'); cards.setAttribute('aria-label', 'Picture quality');
    for (const q of state.qualities) {
      const kbps = s.kbps[q.width];
      cards.append(radio('quality', w === q.width, q.name, kbps ? `${mbps(kbps)} suggested` : `not offered for ${s.name}`, () => { draft.width = q.width; draft.kbps = kbps; said = ''; draw(); }, !kbps || state.single));
    }
    box.append(cards);
    const label = el('label', 'Bitrate '), input = document.createElement('input');
    input.type = 'number'; input.min = 1; input.max = 60; input.step = 0.5; input.value = now / 1000; input.disabled = busy; input.setAttribute('aria-label', 'Bitrate in Mb/s');
    const need = el('p', ''), warn = el('p', '', 'recording-warning');
    const words = () => {
      const kbps = Math.round(Number(input.value) * 1000);
      need.textContent = `Needs about ${Math.ceil(kbps * 1.3 / 1000)} Mb/s of upload at the venue, to leave some room: run a speed test there first.`;
      warn.textContent = [s.most_kbps && kbps > s.most_kbps ? `${s.name} takes at most ${mbps(s.most_kbps)}: above that it may refuse the stream.` : '',
        !s.kbps[w] ? `${nameOf(w)} is more than ${s.name} is offered here: choose 1080p.` : '',
        w === 3840 && !state.single ? '4K beside the 4K recording is a second heavy encode: in tests on a Mac it lost about 15% of its frames, where 1080p lost none. Try it before a show, or use one encode for both under Options.' : ''].filter(Boolean).join(' ');
      warn.hidden = !warn.textContent;
    };
    input.oninput = () => { draft.kbps = Math.round(Number(input.value) * 1000); words(); }; words();
    label.append(input, el('span', ' Mb/s ')); if (suggested(w)) label.append(button('Use the suggested', () => { draft.kbps = suggested(w); draw(); }));
    box.append(label, need, warn); if (service(chosen())) box.append(el('small', s.note));
    if (state.single) box.append(el('p', `One encode for both is on, so the stream is the programme’s own 4K, and this is the recording’s bitrate too.`));
    const row = el('p', '');
    row.append(button('Save quality', () => {
      const kbps = Math.round(Number(input.value) * 1000);
      if (!(kbps >= 1000 && kbps <= 60000)) { said = 'The bitrate goes from 1 to 60 Mb/s.'; failed = true; draw(); return; }
      save('/api/engine', { ...(state.single ? {} : { stream_width: w }), stream_kbps: kbps }, `Saved: ${nameOf(w)} at ${mbps(kbps)}.`, ['width', 'kbps']);
    }, 'primary'));
    box.append(row); return box;
  }

  function options() {
    const box = el('article'); box.append(el('h3', '3. Options'));
    box.append(tick(state.overlay, 'Show the overlay (titles, captions, the recipe) on the stream', on => save('/api/engine', { stream_overlay: on }, on ? 'The stream carries the overlay.' : 'The stream goes out without the overlay.', [])));
    box.append(tick(state.out.adapts, 'Lower the bitrate by itself when the internet line cannot keep up', on => save('/api/engine', { stream_adapt: on }, on ? 'Lowered by itself on a slow line.' : 'The bitrate stays as set; on a slow line the stream may stutter or reconnect.', []), state.single));
    box.append(tick(state.single, 'One encode for both the stream and the recording (a trial)', on => save('/api/engine', { stream_single: on, stream_kbps: on ? Math.max(20000, suggested(3840) || 0) : suggested(state.width) || 7000 }, on ? `One encode for both, at ${mbps(Math.max(20000, suggested(3840) || 0))}, from the engine’s next restart.` : 'The stream has an encode of its own again, from the engine’s next restart.', ['width', 'kbps'])));
    box.append(el('small', 'One encode is lighter on this computer and is the way to stream in 4K without a second 4K encode. The recording is then only as good as the stream’s bitrate, and has the overlay on it.'));
    if (state.engine_on && state.out.switched_on) box.append(tick(true, 'Make the live stream in the engine', () => save('/api/engine', { stream: false }, 'Switched off from the engine’s next restart.', []), state.out.wanted));
    box.append(el('h4', 'Which internet connection'));
    const adapters = Object.entries(state.adapters || {}), at = draft.adapter ?? (state.out.interface_set || ''), spare = draft.backup ?? (state.out.backup_set || '');
    const choices = (title, first, value, change) => {
      const label = el('label', `${title} `), select = document.createElement('select'); select.setAttribute('aria-label', title); select.append(new Option(first, ''));
      for (const [name, addresses] of adapters) select.append(new Option(`${name} (${addresses.join(', ')})${name === state.camera_adapter ? ': the camera network' : ''}`, name));
      if (value && !(value in (state.adapters || {}))) select.append(new Option(`${value} (no address now)`, value));
      select.value = value; select.disabled = busy; select.onchange = () => { change(select.value); draw(); }; label.append(select); return label;
    };
    box.append(choices('Send the stream through', 'whichever this computer uses (usual)', at, v => { draft.adapter = v; }));
    if (at) box.append(choices('If that fails, use', 'nothing else: keep trying', spare, v => { draft.backup = v; }));
    box.append(el('small', !at ? 'Choose the venue’s internet line to keep the stream off the cameras’ network.'
      : `The stream goes only through ${at}${spare ? `, or ${spare} while ${at} is down or cannot reach the service; it goes back by itself` : ', and never through another that is not chosen here'}.`));
    if (at && [at, spare].includes(state.camera_adapter)) box.append(el('p', 'That is the cameras’ own network: the stream shares it with the phones.', 'recording-warning'));
    if (draft.adapter !== undefined || draft.backup !== undefined) {
      const row = el('p', '');
      row.append(button('Save connection', () => {
        if (at && at === spare) { said = 'The second connection has to be another one.'; failed = true; draw(); return; }
        save('/api/network', { stream_interface: at || null, stream_backup: (at && spare) || null }, 'Saved: a stream going out now moves to it at once.', ['adapter', 'backup']);
      }, 'primary'));
      box.append(row);
    }
    return box;
  }

  function draw() {
    if (!state) return;
    const active = panel.contains(document.activeElement) ? document.activeElement : null, name = active && (active.getAttribute('aria-label') || active.textContent);
    const line = el('p', said, failed ? 'recording-warning' : 'activity done'); line.hidden = !said; line.setAttribute('role', 'status');
    panel.replaceChildren(el('p', 'Where the show is streamed, and how good it looks. Pick a service, paste its key, choose a quality. Nothing on this page starts a stream.'),
      status(), line, destination(), quality(), options());
    if (name) [...panel.querySelectorAll(active.localName)].find(e => (e.getAttribute('aria-label') || e.textContent) === name)?.focus({ preventScroll: true });
    drawn = JSON.stringify(state);
  }
  async function read() { try { state = await api('/api/stream'); } catch (error) { if (!state) panel.replaceChildren(el('h2', 'Live stream'), el('p', error.message, 'recording-warning')); } }
  const typing = () => { const a = document.activeElement; return !!a && panel.contains(a) && a.matches('input:not([type=checkbox]):not([type=radio]), select'); };
  async function refresh() {
    clearTimeout(timer);
    if (part === '/live-stream' && csrf && !document.hidden && !busy) {
      await read();
      if (state && !busy && !typing() && JSON.stringify(state) !== drawn) draw();
    }
    clearTimeout(timer); timer = setTimeout(refresh, 3000);
  }
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('concert-part', () => { said = ''; refresh(); });
  refresh();
})();
