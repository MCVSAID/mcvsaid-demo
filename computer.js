'use strict';
// The Computer page: what the show costs this computer (hostload.py), now and run by run. One line a measure, each in
// a panel of its own on one time axis (they have different units, so they never share a scale); a run set beside
// another is dashed. The colour is the Temperatures page's first, checked against the same dark surface.
const COLOR = '#3987e5', SVG = 'http://www.w3.org/2000/svg';
// [path in a reading, name, unit, decimals, the scale's fixed top (null: from the readings; 'memory': the computer's)]
const PANELS = [['processor.percent', 'Processor', '%', 0, 100], ['graphics.percent', 'Graphics chip', '%', 0, 100],
                ['memory.used_gb', 'Memory used', 'GB', 1, 'memory'], ['temperature.chip_c', 'Chip, hottest part', '°C', 1, null],
                ['relay.mbps', 'Cameras’ streams arriving', 'Mb/s', 0, null]];
const PROGRAMS = [['manager', 'The manager'], ['relay', 'Camera relay'], ['engine', 'Programme engine'], ['deskcapture', 'Desk capture'], ['model', 'The model'],
                  ['obs', 'OBS'], ['decoder', 'Video decoder (the system’s)'], ['windowserver', 'WindowServer (draws the screen)'], ['other', 'Everything else on this computer']];
const SHOWN = 30;            // runs in the table and the lists
let info = { runs: [] }, drawn = null;
const view = document.querySelector('#view'), compare = document.querySelector('#compare'), result = document.querySelector('#result');
function node(tag, text) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; }
function shape(tag, attributes) { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attributes || {})) e.setAttribute(k, v); return e; }
async function api(path, body) { const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const d = await r.json(); if (!r.ok) throw Error(d.detail || `HTTP ${r.status}`); return d; }
function clock(seconds, exact) { return new Date(seconds * 1000).toLocaleTimeString([], exact ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : { hour: '2-digit', minute: '2-digit' }); }
function day(seconds) { return new Date(seconds * 1000).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }); }
function elapsed(seconds) { const m = Math.max(0, Math.round(seconds / 60)); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; }
function length(minutes) { const m = Math.round(minutes); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; }
function read(sample, path) { let at = sample; for (const key of path.split('.')) at = at?.[key]; return typeof at === 'number' ? at : null; }
function figure(run, path, key) { const value = run?.figures?.[path]?.[key]; return typeof value === 'number' ? value : null; }
function said(value, unit, decimals = 0) { return value === null || value === undefined ? '—' : `${value.toFixed(decimals)}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`; }
function runName(run) {
  const cameras = run.show?.cameras_most || 0, processor = figure(run, 'processor.percent', 'mean'), chip = figure(run, 'temperature.chip_c', 'most');
  return `${day(run.start)} ${clock(run.start)}–${clock(run.end)} · ${length(run.minutes)} · ${cameras} camera${cameras === 1 ? '' : 's'}${processor === null ? '' : ` · processor ${processor.toFixed(0)}%`}${chip === null ? '' : ` · hottest ${chip.toFixed(0)} °C`}`;
}

async function enter(session) {
  document.querySelector('#password').value = ''; document.querySelector('#login').hidden = true; document.querySelector('#history').hidden = false;
  window.concert.session = session; window.concert.nav(session.role);
  await start();
}
document.querySelector('#login').onsubmit = async e => {
  e.preventDefault();
  try { await enter(await api('/api/login', { name: document.querySelector('#username').value, password: document.querySelector('#password').value })); }
  catch (error) { concert.fail(error); }
};
window.concert.resume().then(session => { if (session) enter(session); });

async function start() {
  await refresh();
  view.onchange = () => { listCompare(); load(); };
  compare.onchange = load;
  window.addEventListener('resize', () => { if (drawn) draw(drawn); });
  await load();
  // Now is read afresh at the log's own pace; the chart only while the run shown is the one being logged.
  setInterval(async () => { try { await refresh(); if (info.run && chosen()?.name === info.run) await load(); } catch (error) { /* the next one says */ } }, 10000);
}

async function refresh() {
  info = await api('/api/host-load');
  info.runs = (info.runs || []).filter(run => run && run.name);
  now(); listRuns(); table(); if (drawn) show(drawn);
}

// ---- now -----------------------------------------------------------------------------------------------------------
function tile(title, value, ...lines) {
  const box = node('div'); box.className = 'tile'; box.append(node('h3', title), node('b', value));
  for (const line of lines.filter(Boolean)) box.append(typeof line === 'string' ? node('small', line) : line);
  return box;
}
function now() {
  const last = info.last, holder = document.querySelector('#now'), words = document.querySelector('#now-said'), m = info.machine || info.runs[0]?.machine;
  document.querySelector('#machine').textContent = m ? [m.chip || m.model, m.cores && `${m.cores} cores`, m.memory_gb && `${m.memory_gb} GB`, m.system].filter(Boolean).join(' · ') : '';
  holder.replaceChildren();
  if (!last) {
    words.textContent = info.mode === 'off' ? 'This computer is not being read: its log is switched off (host_load_log in the settings).' : 'No reading yet: the first comes within a few seconds of the manager starting.';
    return;
  }
  const p = last.processor, g = last.graphics, mem = last.memory, t = last.temperature;
  let held = null;
  if (p && typeof p.speed_limit === 'number' && p.speed_limit < 100) { held = node('small', `⚠ Held back to ${p.speed_limit}% of its speed by the system, for heat or power`); held.className = 'held'; }
  holder.append(
    tile('Processor', said(p?.percent ?? null, '%'), p?.cores_busy != null ? `${p.cores_busy.toFixed(1)}${m?.cores ? ` of ${m.cores}` : ''} cores busy` : 'not read', held),
    tile('Graphics chip', said(g?.percent ?? null, '%'), g ? 'drawing and computing together: the programme and the model' : 'not read on this computer'),
    tile('Memory free', said(mem?.free_gb ?? null, 'GB', 1), mem ? `${mem.used_gb.toFixed(1)} GB in use${mem.swap_gb != null ? ` · ${mem.swap_gb.toFixed(1)} GB of swap` : ''}` : 'not read'),
    tile('Heat', said(t?.chip_c ?? null, '°C', 0), t ? [t.chip_c != null && 'the chip’s hottest part', t.chip_mean_c != null && `mean ${t.chip_mean_c.toFixed(0)} °C`, t.disk_c != null && `disk ${t.disk_c.toFixed(0)} °C`, t.battery_c != null && `battery ${t.battery_c.toFixed(0)} °C`].filter(Boolean).join(' · ') : 'no sensor this computer lets a program read'));
  const going = last.show?.obs;
  words.textContent = `Read at ${clock(last.at, true)}. ${going ? `The show is ${going}: this is being kept in the run’s log.` : info.mode === 'always' ? 'Every reading is being kept.' : 'Nothing is recording or streaming, so this reading is shown and not kept.'}`;
}

// ---- the runs ------------------------------------------------------------------------------------------------------
function listRuns() {
  const wanted = view.value || 'latest', against = compare.value, runs = info.runs.slice(0, SHOWN);
  view.replaceChildren();
  { const o = node('option', !runs.length ? 'no run yet' : info.run === runs[0].name ? 'the current run' : 'the most recent run'); o.value = 'latest'; view.append(o); }
  if (runs.length) { const group = document.createElement('optgroup'); group.label = 'A past run'; for (const run of runs) { const o = node('option', runName(run)); o.value = run.name; group.append(o); } view.append(group); }
  view.value = [...view.options].some(o => o.value === wanted) ? wanted : 'latest';
  listCompare(against);
}
function listCompare(keep) {
  const wanted = keep ?? compare.value, main = chosen();
  compare.replaceChildren(Object.assign(node('option', 'nothing'), { value: '' }));
  compare.disabled = !main;
  for (const run of info.runs.slice(0, SHOWN)) { if (run.name === main?.name) continue; const o = node('option', runName(run)); o.value = run.name; compare.append(o); }
  compare.value = [...compare.options].some(o => o.value === wanted) ? wanted : '';
}
function chosen() { return view.value === 'latest' || !view.value ? info.runs[0] : info.runs.find(run => run.name === view.value); }

async function load() {
  try {
    const run = chosen(), other = info.runs.find(r => r.name === compare.value && r.name !== run?.name);
    const state = { run, other, main: [], compare: [] };
    if (run) state.main = (await api(`/api/host-load/${run.name}`)).samples;
    if (other) state.compare = (await api(`/api/host-load/${other.name}`)).samples;
    result.textContent = ''; draw(state); show(state); programs(state);
  } catch (error) { concert.fail(error); }
}

// One measure's points from a run's readings: [[seconds from its start, value]].
function points(samples, path) { if (!samples.length) return []; const origin = samples[0].at; return samples.map(s => [s.at - origin, read(s, path)]).filter(p => p[1] !== null); }
function nearest(list, x) { let low = 0, high = list.length - 1; while (high - low > 1) { const mid = (low + high) >> 1; if (list[mid][0] < x) low = mid; else high = mid; } return Math.abs(list[low][0] - x) <= Math.abs(list[high][0] - x) ? list[low] : list[high]; }

function draw(state) {
  drawn = state;
  const chart = document.querySelector('#chart'), empty = document.querySelector('#empty'), tip = document.querySelector('#tip'), legend = document.querySelector('#legend');
  const panels = PANELS.map(([path, name, unit, decimals, top]) => ({ path, name, unit, decimals, top, main: points(state.main, path), other: points(state.compare, path) })).filter(p => p.main.length || p.other.length);
  if (!panels.length) {
    chart.hidden = true; empty.hidden = false;
    empty.textContent = state.run ? 'This run’s readings are no longer kept.' : 'No run kept yet. A run begins when the programme is recorded or streamed, and its readings are kept from then on.';
    return;
  }
  chart.hidden = false; empty.hidden = true; tip.hidden = true;
  const plot = document.querySelector('#plot'), width = Math.max(320, chart.clientWidth - 32);
  const left = 48, right = 16, head = 26, tall = 110, between = 14, bottom = 30, height = panels.length * (head + tall + between) + bottom;
  const x1 = Math.max(60, ...panels.flatMap(p => [p.main, p.other]).filter(l => l.length).map(l => l[l.length - 1][0]));
  const X = v => left + v / x1 * (width - left - right);
  plot.setAttribute('viewBox', `0 0 ${width} ${height}`); plot.replaceChildren();
  // A break in the readings (the manager restarted) is a break in the line, not a stroke across the gap.
  const gap = Math.max(60, x1 / 1200 * 6);
  const total = state.run?.machine?.memory_gb || info.machine?.memory_gb;
  panels.forEach((p, index) => {
    const y0 = index * (head + tall + between) + head, values = [...p.main, ...p.other].map(q => q[1]);
    const most = Math.max(...values), least = Math.min(...values);
    const high = p.unit === 'Mb/s' ? Math.max(10, Math.ceil(most / 20) * 20) : p.top === 'memory' ? Math.max(total || 0, Math.ceil(most)) : p.top ?? Math.ceil((most + 1) / 10) * 10, low = p.top === null && p.unit !== 'Mb/s' ? Math.max(0, Math.floor((least - 1) / 10) * 10) : 0;
    p.Y = v => y0 + (high - v) / (high - low) * tall;
    const name = shape('text', { x: left, y: y0 - 9, class: 'panel-name' }); name.textContent = p.name; plot.append(name);
    if (p.main.length) {
      const mean = p.main.reduce((sum, q) => sum + q[1], 0) / p.main.length, peak = Math.max(...p.main.map(q => q[1]));
      const words = shape('text', { x: width - right, y: y0 - 9, 'text-anchor': 'end', class: 'panel-said' }); words.textContent = `mean ${said(mean, p.unit, p.decimals)} · most ${said(peak, p.unit, p.decimals)}`; plot.append(words);
    }
    for (const v of [low, (low + high) / 2, high]) {
      plot.append(shape('line', { x1: left, x2: width - right, y1: p.Y(v), y2: p.Y(v), stroke: 'var(--grid)', 'stroke-width': 1 }));
      const label = shape('text', { x: left - 8, y: p.Y(v) + 4, 'text-anchor': 'end' }); label.textContent = `${Number.isInteger(v) ? v : v.toFixed(1)}${p.unit === '%' ? '%' : p.unit === '°C' ? '°' : ''}`; plot.append(label);
    }
    const path = list => { let d = '', last = null; for (const q of list) { d += `${last !== null && q[0] - last <= gap ? 'L' : 'M'}${X(q[0]).toFixed(1)} ${p.Y(q[1]).toFixed(1)}`; last = q[0]; } return d; };
    if (p.other.length) plot.append(shape('path', { d: path(p.other), fill: 'none', stroke: COLOR, 'stroke-width': 1.5, 'stroke-dasharray': '6 5', 'stroke-linejoin': 'round', opacity: 0.8 }));
    if (p.main.length) plot.append(shape('path', { d: path(p.main), fill: 'none', stroke: COLOR, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  });
  const span = x1 / 60, stepX = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360].find(m => span / m <= Math.max(3, Math.floor((width - left - right) / 90))) || 720;
  for (let m = 0; m * 60 <= x1; m += stepX) { const label = shape('text', { x: X(m * 60), y: height - 8, 'text-anchor': m ? 'middle' : 'start' }); label.textContent = elapsed(m * 60); plot.append(label); }
  // One line a panel needs no key; two runs do: which is solid and which dashed, in words.
  legend.replaceChildren();
  const note = node('span', state.other ? `Solid: ${day(state.run.start)} ${clock(state.run.start)} · Dashed: ${day(state.other.start)} ${clock(state.other.start)} · both from the start of the run (hours:minutes)`
    : `${day(state.run.start)} ${clock(state.run.start)}, from the start of the run (hours:minutes)`);
  note.className = 'note'; legend.append(note);
  // Hover: a hairline through every panel at the nearest moment, and each measure's reading there.
  const top = head, base = height - bottom - between;
  const hair = shape('line', { y1: top, y2: base, stroke: 'var(--text-secondary)', 'stroke-width': 1, visibility: 'hidden' }), dots = shape('g');
  const target = shape('rect', { x: left, y: top, width: width - left - right, height: base - top, fill: 'transparent' });
  plot.append(hair, dots, target);
  const hide = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); dots.replaceChildren(); };
  const moved = event => {
    const box = plot.getBoundingClientRect(), at = (Math.min(Math.max((event.clientX - box.left) / box.width * width, left), width - right) - left) / (width - left - right) * x1;
    const rows = []; dots.replaceChildren();
    for (const p of panels) {
      const a = p.main.length ? nearest(p.main, at) : null, b = p.other.length ? nearest(p.other, at) : null;
      const here = a && Math.abs(a[0] - at) <= gap ? a : null, there = b && Math.abs(b[0] - at) <= gap ? b : null;
      if (!here && !there) continue;
      for (const q of [here, there]) if (q) dots.append(shape('circle', { cx: X(q[0]), cy: p.Y(q[1]), r: 4, fill: COLOR, stroke: 'var(--surface-1)', 'stroke-width': 2 }));
      rows.push([p, here, there]);
    }
    if (!rows.length) { hide(); return; }
    hair.setAttribute('x1', X(at)); hair.setAttribute('x2', X(at)); hair.setAttribute('visibility', 'visible');
    tip.replaceChildren(Object.assign(node('div', `${elapsed(at)} into the run`), { className: 'when' }));
    for (const [p, here, there] of rows) {
      const row = node('div'); row.append(node('b', here ? said(here[1], p.unit, p.decimals) : '—'), node('span', p.name));
      if (state.other) row.append(Object.assign(node('span', there ? `· ${said(there[1], p.unit, p.decimals)} compared` : '· no reading compared'), { className: 'other' }));
      tip.append(row);
    }
    tip.hidden = false;
    const rootBox = chart.getBoundingClientRect(), px = event.clientX - rootBox.left, wide = tip.offsetWidth;
    tip.style.left = `${px + 16 + wide > rootBox.width ? Math.max(4, px - wide - 16) : px + 16}px`; tip.style.top = `${Math.max(8, event.clientY - rootBox.top - 20)}px`;
  };
  target.addEventListener('pointermove', moved); target.addEventListener('pointerdown', moved); target.addEventListener('pointerleave', hide);
}

// ---- what the show is made of: the cameras and their ways in, the programme, the sound -------------------------------
const WAYS = { srt: 'SRT', ndi: 'NDI' }, DECODED = { gpu: 'graphics chip', cpu: 'processor' }, NETWORKS = { wifi: 'Wi-Fi', ethernet: 'cable', cellular: 'mobile data' };
function counted(counts, names, how = '') { return Object.entries(counts || {}).filter(([, n]) => n).map(([key, n]) => `${n} ${how}${names?.[key] || key}`).join(', '); }
function sizes(counts) { return Object.entries(counts || {}).sort((a, b) => b[0] - a[0]).map(([height, n]) => `${n} at ${height}p`).join(', '); }
function picture(c) { return c.height ? `${c.width ? `${c.width}×` : ''}${c.height}${c.fps?.mean ?? c.fps ? ` at ${Math.round(c.fps?.mean ?? c.fps)}` : ''}` : '—'; }
function wayIn(c) { return `${c.kind === 'network' ? 'network camera' : 'phone'}, ${WAYS[c.protocol] || c.protocol || '—'}`; }
function network(c, level) { return c.network ? `${NETWORKS[c.network] || c.network}${level != null ? ` ${Math.round(level)} dBm` : ''}` : '—'; }
// The programme the engine makes and the desk's sound, in a sentence each; nothing where the log says nothing.
function madeOf(show, most) {
  const lines = [], ways = counted(most ? show.protocols_most : show.protocols, WAYS, 'over '), decoded = counted(most ? show.decode_most : show.decode, DECODED, 'decoded on the '), nets = counted(most ? show.networks_most : show.networks, NETWORKS, 'on ');
  const cameras = most ? show.cameras_most : show.cameras, heights = sizes(most ? show.sizes_most : show.sizes);
  if (cameras) lines.push(`${cameras} camera${cameras === 1 ? '' : 's'} streaming${most ? ' at most' : ''}${heights ? `: ${heights}` : ''}${ways ? `; ${ways}` : ''}${nets ? `; ${nets}` : ''}${decoded ? `; ${decoded}` : ''}.`);
  const p = show.programme;
  if (p?.height) lines.push(`Programme: ${p.width}×${p.height}${p.fps ? ` at ${p.fps}` : ''}${p.codec ? `, ${p.codec.toUpperCase().replace('H264', 'H.264').replace('HEVC', 'H.265')}` : ''}${p.kbps ? ` at ${Math.round(p.kbps / 1000)} Mb/s` : ''}${p.stream_width ? `; its stream ${p.stream_width} wide${p.stream_kbps ? ` at ${(p.stream_kbps / 1000).toFixed(p.stream_kbps % 1000 ? 1 : 0)} Mb/s` : ''}` : ''}.`);
  const s = show.sound;
  if (s?.device) lines.push(`Desk sound: ${s.device}${s.channels ? `, ${s.channels} channel${s.channels === 1 ? '' : 's'}` : ''}${s.rate ? ` at ${s.rate / 1000} kHz` : ''}.`);
  if (most) { const parts = [show.model_share != null && `the model asked for ${Math.round(show.model_share * 100)}% of the run`, show.engine_share != null && `the programme engine was on air for ${Math.round(show.engine_share * 100)}%`, (show.outputs || []).length && `it was ${show.outputs.join(' and ')}`].filter(Boolean); if (parts.length) lines.push(`${parts.join('; ').replace(/^./, c => c.toUpperCase())}.`); }
  else if (cameras) lines.push(`The director’s model is ${show.model ? 'asking' : 'not asking'}; the programme engine is ${show.engine ? 'on air' : 'not on air'}.`);
  return lines;
}
function show(state) {
  const section = document.querySelector('#show-section'), nowSaid = document.querySelector('#show-now'), runSaid = document.querySelector('#show-run'), table = document.querySelector('#show-cameras'), counts = document.querySelector('#counts');
  const last = info.last, run = state.run, nowLines = last?.show ? madeOf(last.show, false) : [], runLines = run?.show ? madeOf(run.show, true) : [];
  const nowOf = new Map((last?.cameras || []).map(c => [c.name, c])), inRun = run?.cameras || {}, names = [...new Set([...nowOf.keys(), ...Object.keys(inRun)])].sort();
  section.hidden = !nowLines.length && !runLines.length && !names.length;
  if (section.hidden) return;
  nowSaid.replaceChildren(...(nowLines.length ? [node('b', 'Now. '), nowLines.join(' ')] : [node('b', 'Now. '), 'No camera is streaming.']));
  runSaid.replaceChildren(...(runLines.length ? [node('b', 'The run shown. '), runLines.join(' ')] : []));
  table.replaceChildren(); table.hidden = !names.length;
  if (names.length) {
    const some = Object.keys(inRun).length > 0;
    const head = node('tr'); for (const title of ['Camera', 'Way in', 'Picture', 'Arriving now', 'Network now', 'Round trip now', ...(some ? ['Arriving over the run (mean / most)', 'Round trip (mean / most)', 'Packets lost / sent again', 'Frames dropped: phone / engine', 'Decoded on'] : ['Decoded on'])]) head.append(node('th', title)); table.append(head);
    for (const name of names) {
      const here = nowOf.get(name), over = inRun[name], what = here || over, row = node('tr');
      const pair = (figure, unit, decimals) => figure ? `${said(figure.mean, unit, decimals)} / ${said(figure.most, unit, decimals)}` : '—';
      const cells = [name, wayIn(what), picture(what), here ? said(here.mbps ?? null, 'Mb/s', 1) : 'not streaming', here ? network(here, here.rssi_dbm) : '—', here ? said(here.rtt_ms ?? null, 'ms', 0) : '—'];
      if (some) cells.push(pair(over?.mbps, 'Mb/s', 1), pair(over?.rtt_ms, 'ms', 0), over && (over.lost != null || over.retransmitted != null) ? `${over.lost ?? '—'} / ${over.retransmitted ?? '—'}` : '—',
        over && (over.phone_dropped != null || over.engine_dropped != null) ? `${over.phone_dropped ?? '—'} / ${over.engine_dropped ?? '—'}` : '—');
      cells.push(DECODED[what.decode] || '—');
      for (const text of cells) row.append(node('td', text));
      table.append(row);
    }
  }
  // The run's counts: what went wrong how often, in words, so a run with none of it says so.
  const c = run?.counts, lines = [];
  if (c) {
    if (c['engine.frames']) lines.push(`The engine made ${c['engine.frames'].toLocaleString()} frames: ${c['engine.late'] || 0} late, ${c['engine.skipped'] || 0} skipped, ${c['engine.mixer_dropped'] || 0} lost in its mixer (${(c['engine.late_percent'] ?? 0).toFixed(3)}%).`);
    if (c['relay.lost'] != null) lines.push(`The cameras’ links lost ${c['relay.lost'].toLocaleString()} packets and sent ${(c['relay.retransmitted'] || 0).toLocaleString()} again; ${c['relay.dropped'] || 0} never came. The relay fell behind ${c['relay.fell_behind'] || 0} time${c['relay.fell_behind'] === 1 ? '' : 's'} and sent ${c['relay.late_pictures'] || 0} picture${c['relay.late_pictures'] === 1 ? '' : 's'} late.`);
    if (c['sound.packets'] != null) lines.push(`The desk capture had ${c['sound.xruns'] || 0} break${c['sound.xruns'] === 1 ? '' : 's'} in its sound and restarted ${c['sound.restarts'] || 0} time${c['sound.restarts'] === 1 ? '' : 's'}.`);
  }
  counts.textContent = lines.join(' '); counts.hidden = !lines.length;
  document.querySelector('#show-old').hidden = !run || !!(run.show?.protocols_most || run.cameras);
}

// ---- the show's programs: now, and over the run shown ---------------------------------------------------------------
function programs(state) {
  const section = document.querySelector('#programs-section'), table = document.querySelector('#programs'), nowOf = info.last?.programs, run = state.run;
  const inRun = run && Object.keys(run.figures || {}).some(key => key.startsWith('programs.'));
  section.hidden = !nowOf && !inRun; table.replaceChildren();
  if (section.hidden) return;
  const head = node('tr'); for (const title of ['Program', 'Cores now', 'Memory now', ...(inRun ? ['Cores over the run (mean)', 'Cores at most in the run', 'Memory at most in the run'] : [])]) head.append(node('th', title)); table.append(head);
  for (const [key, name] of PROGRAMS) {
    const here = nowOf?.[key], row = node('tr');
    const cells = [name, said(here?.cores ?? null, '', 1), said(here?.memory_gb ?? null, 'GB', 1)];
    if (inRun) cells.push(said(figure(run, `programs.${key}.cores`, 'mean'), '', 1), said(figure(run, `programs.${key}.cores`, 'most'), '', 1), said(figure(run, `programs.${key}.memory_gb`, 'most'), 'GB', 1));
    if (cells.slice(1).every(text => text === '—')) continue;
    for (const text of cells) row.append(node('td', text));
    table.append(row);
  }
}

// ---- every run, in figures: the table the chart is drawn beside ------------------------------------------------------
function table() {
  const section = document.querySelector('#runs-section'), out = document.querySelector('#summary'), runs = info.runs.slice(0, SHOWN);
  section.hidden = !runs.length; out.replaceChildren();
  if (!runs.length) return;
  document.querySelector('#runs-said').textContent = `The 95th percentile is what a run needed but for its briefest peaks.${info.runs.length > SHOWN ? ` The newest ${SHOWN} of ${info.runs.length} runs kept.` : ''}`;
  const head = node('tr'); for (const title of ['Run', 'Length', 'Cameras', 'Ways in', 'Sizes', 'Processor: mean / 95th / most', 'Cores at the 95th', 'Graphics chip at the 95th', 'Least memory free', 'Hottest chip', 'Frames OBS skipped', 'Engine frames late or lost', 'Packets lost']) head.append(node('th', title)); out.append(head);
  for (const run of runs) {
    const row = node('tr'), f = (path, key) => figure(run, path, key), skipped = run.obs?.render_skipped_percent;
    const processor = ['mean', 'p95', 'most'].map(key => f('processor.percent', key));
    for (const text of [`${day(run.start)} ${clock(run.start)}${run.name === info.run ? ' (under way)' : ''}`, length(run.minutes), String(run.show?.cameras_most ?? '—'), counted(run.show?.protocols_most, WAYS) || '—', sizes(run.show?.sizes_most) || '—',
      processor.every(v => v === null) ? '—' : processor.map(v => v === null ? '—' : `${v.toFixed(0)}%`).join(' / '), said(f('processor.cores_busy', 'p95'), '', 1), said(f('graphics.percent', 'p95'), '%'),
      said(f('memory.free_gb', 'least'), 'GB', 1), said(f('temperature.chip_c', 'most'), '°C', 0), typeof skipped === 'number' ? `${skipped.toFixed(2)}%` : '—',
      typeof run.counts?.['engine.late_percent'] === 'number' ? `${run.counts['engine.late_percent'].toFixed(3)}%` : '—', run.counts?.['relay.lost'] != null ? run.counts['relay.lost'].toLocaleString() : '—']) row.append(node('td', text));
    out.append(row);
  }
}
