'use strict';
// A picture of the stage with one button per camera, named for what that camera shows. On Stage Shots (stage.html),
// press one to put it on air. On Stage layout (stage-layout.html, under Set up) the same picture is arranged: drag the
// buttons to where the cameras stand, as monitors are dragged about in a computer's display settings. Both pages load
// this file; LAYOUT says which one it is, and `arranging` is true on Stage layout and nowhere else.
//
// It reads like a stage plot, from the stage outward: the performers and instruments at the top, from the back of the
// stage to the front; under them the wide (whole band) shots, across the full width; at the bottom the audience, as it
// sits in front of the stage. Left and right are the performers' (stage left is the right of the page), and each
// button is as wide as its camera's framing: narrow for one performer, the whole width for the band or the crowd. A
// small mark on each button's edge shows where its camera stands and which way it points: from the room map (room.js)
// where the camera is on it, unless a mark is set by hand on Stage layout.
const LAYOUT = document.querySelector('#shots').dataset.page === 'layout', arranging = LAYOUT;
let csrf = '', state = null, splitting = false, picked = [], dragging = null, selected = null, shown = '', justMoved = false;
const places = {}, sizes = {}, talls = {}, marks = {}, tiles = new Map();
const stage = document.querySelector('#stage'), result = document.querySelector('#result'), hint = document.querySelector('#hint'), now = document.querySelector('#now');
const zones = { single: document.querySelector('#performers'), wide: document.querySelector('#wides'), crowd: document.querySelector('#crowds') };
const MOST_SPLIT = 9;           // the most cameras one split screen shows (scenes.py MOST_SPLIT): three rows of three
const buttons = { auto: document.querySelector('#auto'), split: document.querySelector('#split'), splitgo: document.querySelector('#splitgo'),
  tracking: document.querySelector('#tracking'), autozoom: document.querySelector('#autozoom'), whole: document.querySelector('#wholepicture') };
// Each camera's colour, by its slot: its wedge here and on the room map, and its outline when placing from the wide shot.
const COLOURS = ['#4cc9f0', '#f4a261', '#90be6d', '#f78fb3', '#b5a1ff', '#ffd166', '#2ec4b6', '#ff7b72'];
const cameraColour = camera => COLOURS[(camera.slot - 1 + COLOURS.length) % COLOURS.length];
const FRONT = 0.625;            // the middle of a button's lower edge, a quarter round its edge for each side from the top left
const listed = names => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
function node(tag, text, className) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; }
async function api(path, body) { const { response: r, data: d, unreachable } = await window.concert.fetchJson(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: body === undefined ? undefined : JSON.stringify(body) }); if (r.status === 401 && csrf) location.reload(); if (!r.ok) { const failure = Error(d.detail || `HTTP ${r.status}`); failure.unreachable = unreachable; throw failure; } return d; }
async function act(path, body) { try { const answer = await api(path, body); result.textContent = ''; return answer; } catch (error) { concert.fail(error); return null; } finally { refresh(); } }

async function enter(session) {
  csrf = session.csrf; document.querySelector('#password').value = ''; document.querySelector('#login').hidden = true; document.querySelector('#shots').hidden = false;
  if (window.concert) { window.concert.session = session; window.concert.nav(session.role); }
  await refresh(); window.concert.every(refresh, 1000);        // not while the page is hidden
}
document.querySelector('#login').onsubmit = async e => {
  e.preventDefault();
  try { await enter(await api('/api/login', { name: document.querySelector('#username').value, password: document.querySelector('#password').value })); }
  catch (error) { concert.fail(error); }
};
// A login already made, on this page or another, is picked up without asking again.
fetch('/api/session').then(r => r.ok ? r.json() : null).then(session => { if (session) enter(session); }).catch(() => {});

const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
const words = () => state.words || { crowd: 'crowd', audience: 'audience', any: 'Any performer' };
// What a camera is called here: what it shows, not which phone it is.
function shows(camera) {
  // In the words of the kind of event in use: the crowd, the congregation or the audience; anyone performing or speaking.
  const said = words();
  // The stage beacon (stagebeacon.py): on the room map only so each camera's distance from it is known.
  if (camera.beacon) return 'Stage beacon';
  if (camera.crowd) return capital(said.crowd);
  const given = camera.instruments;
  return !given.length ? said.any : camera.wide ? camera.wide : given.length > 2 ? `${given.slice(0, 2).join(' + ')} + ${given.length - 2} more` : given.join(' + ');
}
const kindOf = camera => camera.kind || (camera.crowd ? 'crowd' : camera.wide ? 'wide' : 'single');
const saved = id => state.layout[id] || {};
const widthOf = camera => sizes[camera.id] ?? saved(camera.id).w ?? state.widths?.[kindOf(camera)] ?? (kindOf(camera) === 'single' ? 0.18 : 1);
const heightOf = camera => talls[camera.id] ?? saved(camera.id).h ?? 1;
const fromRoom = id => state.room?.derived?.[id];
// A camera placed on the room map takes its mark from there: the map is where it stands and points, so a mark set
// earlier by hand no longer applies (it is kept, and used again if the camera comes off the map).
const onMap = id => !!state.room?.map?.[id];
const markOf = camera => marks[camera.id] || (onMap(camera.id) && fromRoom(camera.id)?.cam) || saved(camera.id).cam || { at: FRONT, aim: 0 };
// How wide it sees, in degrees, as the room map draws it: set by the administrator, else from the lens in use.
const fovOf = camera => state.room?.map?.[camera.id]?.fov ?? state.room?.views?.[camera.id]?.fov ?? 70;
function place(camera) {
  // Performers not yet arranged stand in a row across the front of the stage, in slot order, spaced so that they do
  // not cover each other. A wide or crowd camera's place is its order along its row.
  if (places[camera.id]) return places[camera.id];
  if (saved(camera.id).x !== undefined) return { x: saved(camera.id).x, y: saved(camera.id).y };
  const loose = state.cameras.filter(c => kindOf(c) === kindOf(camera) && !places[c.id] && saved(c.id).x === undefined), index = loose.findIndex(c => c.id === camera.id);
  return { x: (index + 0.5) / loose.length, y: loose.length > 4 && index % 2 ? 0.86 : 0.7 };
}

// Where a mark stands on a button's edge, as shares of its width and height.
function onEdge(at) {
  const t = ((at % 1) + 1) % 1 * 4, side = Math.floor(t), f = t - side;
  return [[f, 0], [1, f], [1 - f, 1], [0, 1 - f]][side];
}
// The point on a button's edge nearest to x, y (shares of its width and height), as a share of the way round.
function nearestAt(x, y, width, height) {
  x = Math.min(1, Math.max(0, x)); y = Math.min(1, Math.max(0, y));
  const away = [y * height, (1 - x) * width, (1 - y) * height, x * width], side = away.indexOf(Math.min(...away));
  return [x, 1 + y, 3 - x, 4 - y][side] / 4 % 1;
}
// The way from a mark to the middle of its button: a camera on the edge usually points at what it stands beside.
function inward(at, width, height) {
  const [x, y] = onEdge(at), degrees = Math.atan2((0.5 - x) * width, -(0.5 - y) * height) * 180 / Math.PI;
  return (Math.round(degrees / 15) * 15 + 360) % 360;
}
// In the performers' words: stage left is to their left as they face the audience, the right of this page.
function standsWord(at) { return ['behind it, upstage', 'on its stage-left side', 'in front of it, downstage', 'on its stage-right side'][Math.floor(((at % 1) + 1) % 1 * 4)]; }
function aimWord(aim) {
  return ['up the stage', 'upstage, towards stage left', 'across to stage left', 'downstage, towards stage left', `out at the ${words().audience || 'audience'}`,
    'downstage, towards stage right', 'across to stage right', 'upstage, towards stage right'][Math.round(aim / 45) % 8];
}
const markWords = camera => { const m = markOf(camera); return `camera ${standsWord(m.at)}, pointing ${aimWord(m.aim)}`; };

// One run at a time; asked again meanwhile, once more when done (concert.single).
const refresh = window.concert.single(async () => {
  if (dragging || window.roomBusy) return;
  try { state = await api('/api/stage'); } catch (error) { window.concert.polled(!error.unreachable); window.concert.fail(error); return; }
  window.concert.polled(true);
  draw();
});

// Until a layout exists (no button placed, nothing on the room map), one line that says so, with the way to the page
// that sets it up. Buttons only sized, or given a mark, still stand in the default row.
function unset() {
  const line = document.querySelector('#unset');
  if (line) line.hidden = !state.cameras.length || Object.values(state.layout).some(entry => entry.x !== undefined) || Object.keys(state.room?.map || {}).length > 0;
}

function draw() {
  const director = state.director, cameras = state.cameras, usable = new Set(director.usable || []), pair = director.pair || [];
  const named = id => { const camera = cameras.find(c => c.id === id); return camera ? `${shows(camera)} (${camera.name})` : id; };
  // What is coming next, when the director has decided a cut and waits for its moment: the preview, in green.
  const solo = director.sound?.solo, planned = director.planned ? (director.planned.pair || [director.planned.camera_id]) : [];
  // What is on air and the show-time controls: Stage Shots only.
  if (!LAYOUT) {
    const seconds = Date.now() / 1000, held = director.hold_until && director.hold_until > seconds ? Math.ceil(director.hold_until - seconds) : 0;
    const soloName = solo && ((director.instruments || []).find(i => i[0] === solo.instrument)?.[1] || solo.instrument);
    const said = window.concert ? window.concert.programme(director) : { word: 'On air', suffix: '', blank: false };
    // The bar along the top (nav.js drawBar) has the shot switch, and says when performers are recognised: neither is said
    // again here. Whoever has no bar (a Stage Shots phone), or none of that in it, has them here. The switch is the bar's
    // from the start, before its first answer, so that no camera's button moves when it fills; the notice stays in the line
    // until the bar is seen to show it.
    const shown = id => !!document.querySelector(id)?.getClientRects().length;
    const barSwitch = !!window.concert?.sees?.() && shown('#control-bar') && (!window.concert.latest || shown('#bar-shots .shot-switch')), barNotice = shown('#bar-people');
    const nowText = `${said.word}: ${pair.length ? listed(pair.map(named)) + ' (split screen)' : director.on_air ? named(director.on_air) : director.scene || 'nothing known'}${said.suffix}`
      + (planned.length ? ` · next: ${listed(planned.map(named))}` : '')
      + (barSwitch ? '' : director.enabled ? held ? '' : window.concert?.shots(director) === 'ai' ? ' · the AI is choosing' : ' · choosing by the rules, without the AI' : ' · by hand: the AI is off')
      + (soloName ? ` · solo heard: ${soloName}` : '') + (director.problem ? ` · ${director.problem}` : '')
      + (state.people_recognition && !barNotice ? ' · Performer recognition: ON' : '') + (held ? ' · held by you' : '');
    // A live region: written to only when its words change. The seconds to go ride in a part hidden from screen readers.
    if (now.dataset.said !== nowText) { now.dataset.said = nowText; now.textContent = nowText; now.append(node('span', '')); now.lastChild.setAttribute('aria-hidden', 'true'); }
    now.lastChild.textContent = held ? ` for ${held} s more` : '';
    // The shot switch, as on the Show page: by hand, the rules, or the AI (nav.js shotSwitch), with the AI badge beside it.
    buttons.auto.hidden = barSwitch;
    if (window.concert?.shotSwitch && !barSwitch) {
      const ai = window.concert.aiState(director), drawn = `${window.concert.shots(director)}|${director.ai_why_not || ''}|${director.ai_tier}|${ai ? ai.kind + ai.text : ''}`;
      if (buttons.auto.dataset.drawn !== drawn) {
        buttons.auto.dataset.drawn = drawn;
        const parts = [window.concert.shotSwitch(director, value => act('/api/director', { mode: value }).then(() => { window.concert.fedAt = 0; window.concert.poll(); }))];
        if (ai) { const badge = node('span', ai.text, `pill ai-state ${ai.kind}`); badge.title = ai.title; parts.push(badge); }
        buttons.auto.replaceChildren(...parts);
      }
    }
    // Tracking and the zoom for every camera (autoswitch.py): at the dashboard only, for operators and administrators.
    for (const [button, kind, word] of [[buttons.tracking, 'tracking', 'Tracking'], [buttons.autozoom, 'zoom', 'Auto zoom']]) {
      const all = state.auto?.[kind]; button.hidden = !all;
      if (all) { button.setAttribute('aria-pressed', String(all.all)); button.textContent = `${word}: ${all.all ? 'on' : 'off'}${all.all && all.off.length ? ` (${all.off.length} off)` : ''}`; }
    }
    buttons.whole.hidden = !state.auto;
    buttons.split.setAttribute('aria-pressed', String(splitting));
    buttons.split.disabled = cameras.length < 2;
    buttons.splitgo.hidden = !(splitting && picked.length >= 2); buttons.splitgo.textContent = `Show split of ${picked.length}`;
    unset();
  }
  stage.classList.toggle('arranging', arranging);
  hint.textContent = arranging ? 'Drag a button to where its camera’s subject stands; drag a corner to resize it; drag the small camera mark round its edge to where the camera really is. Press one to set it exactly. Saved as you let go.'
    : splitting ? (!picked.length ? 'Press the cameras to show together, in order: the first goes on the left (of four or more, the top left).'
      : picked.length === 1 ? 'Now press the next camera.' : `${picked.length} picked, laid out in that order. Press Show split, or more cameras (up to ${MOST_SPLIT}); press one again to take it out.`)
    : 'Press a camera to put it on air.';
  zones.crowd.querySelector('.label').textContent = capital(words().audience || 'audience'); zones.crowd.setAttribute('aria-label', capital(words().audience || 'audience'));
  offer();
  if (selected && !cameras.some(c => c.id === selected)) selected = null;
  for (const [id, tile] of tiles) if (!cameras.some(c => c.id === id)) { tile.remove(); tiles.delete(id); }
  // Along the wide and crowd rows, by each camera's place from left to right.
  const along = new Map(), rows = { wide: [], crowd: [] };
  cameras.forEach(c => { if (kindOf(c) !== 'single') rows[kindOf(c)].push(c); });
  for (const row of Object.values(rows)) row.map(c => [c, place(c).x]).sort((a, b) => a[1] - b[1] || a[0].slot - b[0].slot).forEach(([c], i) => along.set(c.id, i));
  // On air while the programme goes out, else only in the programme (nav.js programme), as the Live page's other views say it.
  const onAirWord = window.concert ? window.concert.programme(director).word : 'On air';
  zones.wide.hidden = !rows.wide.length; zones.crowd.hidden = !rows.crowd.length;
  cameras.forEach(camera => {
    let tile = tiles.get(camera.id);
    if (!tile) {
      tile = node('button', undefined, 'shot'); tile.append(node('b'), node('span'), node('em'), mark());
      // A handle at each corner, as a window or a picture is resized: the opposite corner stays where it is.
      for (const corner of ['nw', 'ne', 'se', 'sw']) { const handle = node('span', undefined, 'corner'); handle.dataset.corner = corner; handle.setAttribute('aria-hidden', 'true'); tile.append(handle); }
      wire(tile, camera.id); tiles.set(camera.id, tile);
    }
    const kind = kindOf(camera);
    if (tile.parentNode !== zones[kind]) zones[kind].append(tile);
    tile.dataset.kind = kind;
    const live = usable.has(camera.id), kept = live ? null : director.kept_out?.[camera.id], on = camera.id === director.onAir || camera.id === director.on_air || pair.includes(camera.id), next = !on && planned.includes(camera.id);
    tile.children[0].textContent = shows(camera); tile.children[1].textContent = camera.name;
    // While picking a split, a camera's place in it comes first: one on air may be picked too.
    tile.children[2].textContent = picked.includes(camera.id) ? `PICKED · ${picked.indexOf(camera.id) + 1}` : on ? onAirWord.toUpperCase() : next ? 'NEXT' : kept ? kept.label.toUpperCase() : !live ? 'NO PICTURE'
      : solo && (director.camera_focus?.[camera.id] || []).includes(solo.instrument) ? 'SOLO' : '';
    tile.classList.toggle('on-air', on); tile.classList.toggle('off', on && onAirWord !== 'On air'); tile.classList.toggle('next', next); tile.classList.toggle('dead', !live && !on); tile.classList.toggle('picked', picked.includes(camera.id));
    tile.classList.toggle('selected', arranging && selected === camera.id);
    tile.setAttribute('aria-label', `${shows(camera)}, ${camera.name}${on ? `, ${onAirWord.toLowerCase()}` : next ? ', next' : kept ? `, ${kept.label.toLowerCase()}` : !live ? ', no picture' : ''}; ${markWords(camera)}`);
    if (kind !== 'single') tile.style.order = String(along.get(camera.id));
    size(tile, camera); aim(tile, camera);
  });
  apart(); views(); tools(); defaults();
  if (window.roomDraw) window.roomDraw();
  if (window.placeDraw) window.placeDraw();
}
window.stageDraw = draw;

// Buttons kept from covering each other, as shown, not as saved: on a phone the smallest button a thumb can press is
// wider than the space between two cameras placed side by side at a computer. Overlapping pairs are eased apart along
// the way they overlap least, a few times over, and the stage keeps the arrangement's shape.
function apart() {
  // While arranging, room between buttons for their corner handles.
  const zone = zones.single, W = zone.clientWidth, H = zone.clientHeight, gap = arranging ? 24 : 6;
  if (!W || !H) return;
  const boxes = [...zone.querySelectorAll('.shot')].filter(t => !t.classList.contains('dragging'))
    .map(t => ({ t, w: t.offsetWidth, h: t.offsetHeight, x: parseFloat(t.style.left) / 100 * W, y: parseFloat(t.style.top) / 100 * H }));
  for (let round = 0; round < 40; round++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j], ox = (a.w + b.w) / 2 + gap - Math.abs(a.x - b.x), oy = (a.h + b.h) / 2 + gap - Math.abs(a.y - b.y);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      if (ox / W < oy / H) { const s = a.x <= b.x ? -1 : 1; a.x += s * ox / 2; b.x -= s * ox / 2; }
      else { const s = a.y <= b.y ? -1 : 1; a.y += s * oy / 2; b.y -= s * oy / 2; }
      for (const box of [a, b]) { box.x = Math.min(W - box.w / 2, Math.max(box.w / 2, box.x)); box.y = Math.min(H - box.h / 2, Math.max(box.h / 2, box.y)); }
    }
    if (!moved) break;
  }
  for (const box of boxes) { box.t.style.left = `${box.x / W * 100}%`; box.t.style.top = `${box.y / H * 100}%`; }
}

// A button's size, and among the performers its place, kept wholly on the stage. Its height is in buttons: never less
// than its words need.
function size(tile, camera) {
  const w = widthOf(camera), h = heightOf(camera);
  tile.style.minHeight = h > 1 ? `calc(var(--tall) * ${h})` : '';
  if (kindOf(camera) !== 'single') { tile.style.width = `max(calc(${w * 100}% - ${(1 - w) * 8}px), var(--least))`; tile.style.left = tile.style.top = ''; return; }
  tile.style.width = `max(${w * 100}%, var(--least))`;
  const zone = zones.single, at = place(camera), half = tile.offsetWidth / 2 / (zone.clientWidth || 1), tall = tile.offsetHeight / 2 / (zone.clientHeight || 1);
  const x = half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, at.x)), y = tall >= 0.5 ? 0.5 : Math.min(1 - tall, Math.max(tall, at.y));
  tile.style.left = `${x * 100}%`; tile.style.top = `${y * 100}%`;
}
// What each camera on the room map sees, drawn across the stage as on the map: the same wedge, only the part of it on
// the stage. The stage here is the map's stage stretched to this picture's shape, so a wedge covers the same performers
// here as there. The camera on air has the strongest; on Stage layout, the one pressed.
function views() {
  const zone = zones.single, room = state.room;
  let svg = zone.querySelector('svg.views');
  if (!room?.stage || !Object.keys(room.map || {}).length) { svg?.remove(); return; }
  const NS = 'http://www.w3.org/2000/svg', left = room.stage.left, deep = room.stage.front * room.depth;
  if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'views'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('preserveAspectRatio', 'none'); zone.prepend(svg); }
  svg.setAttribute('viewBox', `${left} 0 ${room.stage.right - left} ${deep}`);
  const pair = state.director.pair || [], live = id => id === state.director.on_air || pair.includes(id);
  const wanted = state.cameras.filter(c => room.map[c.id]).sort((a, b) => live(a.id) - live(b.id));
  svg.replaceChildren(...wanted.map(camera => {
    const entry = room.map[camera.id], fov = Math.min(170, Math.max(2, fovOf(camera))), x = entry.x, y = entry.y * room.depth, far = 4, path = document.createElementNS(NS, 'path');
    // The wedge's two edges and an arc between them, far beyond the stage; the picture's edge cuts it to the stage.
    const points = Array.from({ length: 13 }, (_, i) => { const t = (entry.aim - fov / 2 + fov * i / 12) * Math.PI / 180; return `${(x + far * Math.sin(t)).toFixed(4)} ${(y - far * Math.cos(t)).toFixed(4)}`; });
    path.setAttribute('d', `M${x} ${y} L${points.join(' L')} Z`);
    path.setAttribute('class', `view${live(camera.id) ? ' live' : ''}${arranging && selected === camera.id ? ' chosen' : ''}`);
    path.style.fill = path.style.stroke = cameraColour(camera);
    return path;
  }));
}

// The camera mark: a dot for the camera, an arrowhead the way it points.
// The camera mark: a dot for the camera and, opening from it the way it points, a wedge as wide as it sees, as on the
// room map: a telephoto's is a sliver, an ultrawide's a broad fan.
function mark() {
  const holder = node('span', undefined, 'cam'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '-10 -10 20 20'); svg.setAttribute('aria-hidden', 'true');
  const view = document.createElementNS(svg.namespaceURI, 'path'); view.setAttribute('class', 'view');
  const dot = document.createElementNS(svg.namespaceURI, 'circle'); dot.setAttribute('r', '3.4');
  svg.append(view, dot); holder.append(svg); return holder;
}
function wedge(fov) {
  // Pointing up the page before it is turned; long enough to read its angle, short enough to stay near its button's edge.
  const r = 22, half = Math.min(170, Math.max(2, fov)) / 2 * Math.PI / 180, x = (r * Math.sin(half)).toFixed(2), y = (-r * Math.cos(half)).toFixed(2);
  return `M0 0 L${-x} ${y} A${r} ${r} 0 0 1 ${x} ${y} Z`;
}
function aim(tile, camera) {
  const m = markOf(camera), [x, y] = onEdge(m.at), holder = tile.querySelector('.cam');
  holder.style.left = `${x * 100}%`; holder.style.top = `${y * 100}%`; holder.firstChild.style.transform = `rotate(${m.aim}deg)`;
  holder.querySelector('.view').setAttribute('d', wedge(fovOf(camera)));
  tile.classList.toggle('mapped', onMap(camera.id));
  holder.style.color = onMap(camera.id) ? cameraColour(camera) : '';
  holder.title = `${capital(markWords(camera))}, seeing ${Math.round(fovOf(camera))}° across${onMap(camera.id) ? ' (from the room map)' : ''}`;
}

async function keep(id, entry) {
  const answer = await act('/api/stage', { layout: { [id]: entry } });
  if (answer) { state = answer; delete places[id]; delete sizes[id]; delete talls[id]; delete marks[id]; }
  return answer;
}

// On Stage layout, for the camera pressed: its size, where it stands and which way it points, set exactly.
function tools() {
  const panel = document.querySelector('#tools'), camera = arranging && state.cameras.find(c => c.id === selected);
  if (!panel) return;
  panel.hidden = !camera;
  if (!camera) { panel.dataset.key = ''; return; }
  const kind = kindOf(camera), own = saved(camera.id).w, fallback = state.widths?.[kind] ?? 0.18, m = markOf(camera);
  const suggested = fromRoom(camera.id)?.w, derivedMark = fromRoom(camera.id)?.cam;
  const key = JSON.stringify([camera.id, own, saved(camera.id).h, fallback, saved(camera.id).cam, shows(camera), suggested, derivedMark, state.room?.map?.[camera.id], fovOf(camera)]);
  if (panel.dataset.key === key) return;
  const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.k : null;
  panel.dataset.key = key; panel.replaceChildren();
  panel.append(node('h3', `${shows(camera)} (${camera.name})`));
  const kindWord = { single: 'a single shot', wide: 'a wide shot', crowd: `the ${words().crowd} camera` }[kind];
  // Width: a share of the stage, as the camera's framing is a share of it.
  const width = node('div', undefined, 'field'), label = node('label', 'Width '), slider = document.createElement('input'), value = node('output', `${Math.round(widthOf(camera) * 100)}%`);
  slider.type = 'range'; slider.min = '8'; slider.max = '100'; slider.step = '1'; slider.value = String(Math.round(widthOf(camera) * 100)); slider.dataset.k = 'width';
  slider.oninput = () => { sizes[camera.id] = Number(slider.value) / 100; value.textContent = `${slider.value}%`; size(tiles.get(camera.id), camera); };
  slider.onchange = () => keep(camera.id, { w: Number(slider.value) / 100 });
  label.append(slider, value); width.append(label);
  const high = node('label', 'Height '), lift = document.createElement('input'), times = node('output', `${heightOf(camera)}×`);
  lift.type = 'range'; lift.min = '1'; lift.max = '4'; lift.step = '0.25'; lift.value = String(heightOf(camera)); lift.dataset.k = 'height';
  lift.oninput = () => { talls[camera.id] = Number(lift.value); times.textContent = `${lift.value}×`; size(tiles.get(camera.id), camera); apart(); };
  lift.onchange = () => keep(camera.id, { h: Number(lift.value) });
  high.append(lift, times); width.append(high);
  const plainSize = own === undefined && saved(camera.id).h === undefined;
  const reset = node('button', plainSize ? `Default size for ${kindWord}: ${Math.round(fallback * 100)}% wide` : `Back to the default size for ${kindWord} (${Math.round(fallback * 100)}% wide)`);
  reset.dataset.k = 'size-reset'; reset.disabled = plainSize; reset.onclick = () => keep(camera.id, { w: null, h: null });
  width.append(reset);
  // The width the room map suggests: as much of the stage as the camera's view takes in where its subject stands.
  if (suggested && Math.round(suggested * 100) !== Math.round(widthOf(camera) * 100)) {
    const take = node('button', `Use the room map’s ${Math.round(suggested * 100)}% wide`); take.dataset.k = 'size-room'; take.onclick = () => keep(camera.id, { w: suggested }); width.append(take);
  }
  panel.append(width);
  // The camera mark: round the edge, and which way it points. On the room map, that is where it is set.
  const where = node('div', undefined, 'field');
  if (onMap(camera.id)) {
    where.append(node('p', `On the room map: its camera stands ${standsWord(m.at)}, pointing ${aimWord(m.aim)}, seeing ${Math.round(fovOf(camera))}° across. Its mark here follows the map.`));
    // The way it points can be turned from here as well; it is the room map's that changes. Where it stands is moved
    // on the map itself, and only at the manager's dashboard.
    if (window.concert) {
      const entry = state.room.map[camera.id], compass = node('div', undefined, 'compass'), turnTo = to => act('/api/stage', { room: { [camera.id]: { aim: ((Math.round(to) % 360) + 360) % 360 } } }).then(answer => { if (answer) { state = answer; draw(); } });
      for (const [text, by, says] of [['−15°', -15, 'Turn it 15 degrees anticlockwise'], ['−5°', -5, 'Turn it 5 degrees anticlockwise'], ['+5°', 5, 'Turn it 5 degrees clockwise'], ['+15°', 15, 'Turn it 15 degrees clockwise']]) {
        const b = node('button', text); b.dataset.k = `turn${by}`; b.setAttribute('aria-label', says); b.onclick = () => turnTo(entry.aim + by); compass.append(b);
      }
      where.append(compass);
      const open = node('button', 'Show it on the room map'); open.dataset.k = 'open-room'; open.onclick = () => window.roomChoose?.(camera.id); where.append(open);
    } else where.append(node('p', 'Where it stands and points is changed on the room map, at the manager’s dashboard.'));
    panel.append(where);
    const done = node('button', 'Close'); done.dataset.k = 'close'; done.onclick = () => { selected = null; draw(); }; panel.append(done);
    if (focused) panel.querySelector(`[data-k="${CSS.escape(focused)}"]`)?.focus();
    return;
  }
  where.append(node('p', `Its camera stands ${standsWord(m.at)}, pointing ${aimWord(m.aim)}, seeing about ${Math.round(fovOf(camera))}° across. Place it on the room map above to have this follow where it really is.`));
  const round = node('div', undefined, 'compass');
  for (const [text, step, says] of [['◀ Round', -1 / 16, 'Move the camera mark anticlockwise round the edge'], ['Round ▶', 1 / 16, 'Move the camera mark clockwise round the edge']]) {
    const b = node('button', text); b.dataset.k = text; b.setAttribute('aria-label', says);
    b.onclick = () => { const at = ((m.at + step) % 1 + 1) % 1, t = tiles.get(camera.id); keep(camera.id, { cam: { at: Math.round(at * 16) / 16, aim: inward(at, t.offsetWidth, t.offsetHeight) } }); };
    round.append(b);
  }
  where.append(round);
  const compass = node('div', undefined, 'compass');
  ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'].forEach((arrow, i) => {
    const b = node('button', arrow + '\uFE0E'); b.dataset.k = `aim-${i}`; b.setAttribute('aria-label', `Points ${aimWord(i * 45)}`); b.setAttribute('aria-pressed', String(m.aim === i * 45));
    b.onclick = () => keep(camera.id, { cam: { at: m.at, aim: i * 45 } }); compass.append(b);
  });
  where.append(compass);
  const angle = node('label', 'Exact angle '), turn = document.createElement('input'), degrees = node('output', `${m.aim}°`);
  turn.type = 'range'; turn.min = '0'; turn.max = '355'; turn.step = '5'; turn.value = String(m.aim); turn.dataset.k = 'angle';
  turn.oninput = () => { marks[camera.id] = { at: m.at, aim: Number(turn.value) }; degrees.textContent = `${turn.value}°`; aim(tiles.get(camera.id), camera); };
  turn.onchange = () => keep(camera.id, { cam: { at: m.at, aim: Number(turn.value) } });
  angle.append(turn, degrees); where.append(angle);
  const plain = node('button', 'Put the mark back in front'); plain.dataset.k = 'mark-reset'; plain.disabled = !saved(camera.id).cam; plain.onclick = () => keep(camera.id, { cam: null });
  where.append(plain); panel.append(where);
  const done = node('button', 'Close'); done.dataset.k = 'close'; done.onclick = () => { selected = null; draw(); }; panel.append(done);
  if (focused) panel.querySelector(`[data-k="${CSS.escape(focused)}"]`)?.focus();
}

// The administrator's, on the manager's own dashboard: how wide each kind of shot is when a camera has no width of its own.
function defaults() {
  const panel = document.querySelector('#defaults'), mine = arranging && state.remote && state.widths;
  if (!panel) return;
  panel.hidden = !mine;
  if (!mine) { panel.dataset.key = ''; return; }
  const key = JSON.stringify([state.widths, words().crowd]);
  if (panel.dataset.key === key || panel.contains(document.activeElement) && document.activeElement.type === 'range') return;
  panel.dataset.key = key; panel.replaceChildren(node('h3', 'Default widths'), node('p', 'For every camera of each kind that has no width of its own. A share of the stage’s width.'));
  for (const [kind, text] of [['single', 'One performer or instrument'], ['wide', 'Whole band or wide shot'], ['crowd', `${capital(words().crowd)} camera`]]) {
    const label = node('label', `${text} `), slider = document.createElement('input'), value = node('output', `${Math.round(state.widths[kind] * 100)}%`);
    slider.type = 'range'; slider.min = '8'; slider.max = '100'; slider.step = '1'; slider.value = String(Math.round(state.widths[kind] * 100));
    slider.oninput = () => { value.textContent = `${slider.value}%`; state.widths[kind] = Number(slider.value) / 100; state.cameras.forEach(c => { if (kindOf(c) === kind) size(tiles.get(c.id), c); }); };
    slider.onchange = async () => { const answer = await act('/api/stage', { widths: { [kind]: Number(slider.value) / 100 } }); if (answer) state = answer; };
    label.append(slider, value); panel.append(label);
  }
}

// Only on the manager's own dashboard: whether this page is also offered to a phone on the camera network.
function offer() {
  const panel = document.querySelector('#remote'), remote = panel && state.remote;
  if (!panel) return;
  panel.hidden = !remote; if (!remote || panel.contains(document.activeElement)) return;
  panel.replaceChildren();
  const label = node('label'), box = document.createElement('input'); box.type = 'checkbox'; box.checked = remote.wanted;
  box.onchange = async () => { const answer = await act('/api/stage', { remote: box.checked }); if (answer?.remote?.passcode_once) shown = answer.remote.passcode_once; draw(); };
  label.append(box, node('span', ' Offer this page to phones on the camera network, for choosing shots from the room')); panel.append(label);
  panel.append(node('small', remote.wanted !== remote.running ? `Restart the manager to ${remote.wanted ? 'start' : 'stop'} offering it.`
    : remote.running ? `Open ${remote.address} on a phone joined to the camera Wi-Fi. The phone will warn about the certificate the first time: it is the manager's own. It opens this page only: no settings, recordings or camera controls.`
    : 'Off: this page is only on this computer.'));
  if (remote.wanted) {
    const fresh = node('button', remote.passcode_set ? 'Make a new passcode' : 'Make a passcode');
    fresh.onclick = async () => { if (remote.passcode_set && !await concert.sure('Make a new passcode? The present one stops working and phones using this page are logged out.')) return; const answer = await act('/api/stage', { new_passcode: true }); if (answer?.remote?.passcode_once) shown = answer.remote.passcode_once; draw(); };
    panel.append(fresh);
    // Or one of the operator's own choosing. Shown as it is typed: it is being chosen here, not entered.
    const own = document.createElement('input'); own.type = 'text'; own.autocomplete = 'off'; own.spellcheck = false; own.minLength = 4; own.maxLength = 64; own.placeholder = 'or type your own (4 or more)'; own.setAttribute('aria-label', 'A passcode of your own');
    const use = node('button', 'Set this passcode');
    use.onclick = async () => {
      const chosen = own.value;
      if (chosen.length < 4) { result.textContent = 'A passcode is at least 4 characters.'; return; }
      if (remote.passcode_set && !await concert.sure('Set this passcode? The present one stops working and phones using this page are logged out.')) return;
      const answer = await act('/api/stage', { set_passcode: chosen });
      if (answer) { shown = ''; own.value = ''; result.textContent = 'Passcode set. It is not kept anywhere readable, so note it down.'; own.blur(); draw(); }
    };
    own.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); use.click(); } });
    panel.append(own, use);
    if (!remote.passcode_set && !shown) panel.append(node('small', 'No passcode has been made yet, so nobody can log in from a phone.'));
  }
  if (shown) { const once = node('p', `Passcode: ${shown}. Write it down now: it is not kept anywhere and cannot be shown again. If it is lost, make a new one.`); once.className = 'recording-warning'; panel.append(once); }
}

// On Stage layout: the button itself moves, a corner sizes it (the opposite corner staying put), its camera mark goes round its edge.
function wire(tile, id) {
  let start = null, moved = false, how = null;
  const camera = () => state.cameras.find(c => c.id === id);
  tile.addEventListener('pointerdown', event => {
    if (!arranging || !camera()) return;
    const corner = event.target.closest('.corner');
    // A mark taken from the room map is not dragged here: the button moves instead.
    how = corner ? 'size' : event.target.closest('.cam') && !onMap(id) ? 'mark' : 'move';
    start = { x: event.clientX, y: event.clientY, box: tile.getBoundingClientRect(), corner: corner?.dataset.corner }; moved = false; dragging = id; tile.classList.add('dragging'); tile.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  tile.addEventListener('pointermove', event => {
    if (dragging !== id) return;
    if (Math.abs(event.clientX - start.x) + Math.abs(event.clientY - start.y) > 4) moved = true;
    if (!moved) return;
    const c = camera(), kind = kindOf(c), zone = zones[kind].getBoundingClientRect();
    if (how === 'size') {
      // The corner opposite the one held stays where it was; the button spans from it to the pointer.
      const b = start.box, west = start.corner.includes('w'), north = start.corner.includes('n');
      const fixedX = west ? b.right : b.left, fixedY = north ? b.bottom : b.top, base = parseFloat(getComputedStyle(stage).getPropertyValue('--tall')) || 76;
      sizes[id] = Math.round(Math.min(1, Math.max(0.08, Math.abs(event.clientX - fixedX) / zone.width)) * 100) / 100;
      talls[id] = Math.round(Math.min(4, Math.max(1, Math.abs(event.clientY - fixedY) / base)) * 4) / 4;
      size(tile, c);
      if (kind === 'single') {
        // Placed by its middle: half its new size from the fixed corner, towards the pointer.
        const middleX = fixedX + (west ? -1 : 1) * tile.offsetWidth / 2, middleY = fixedY + (north ? -1 : 1) * tile.offsetHeight / 2;
        places[id] = { x: Math.min(1, Math.max(0, (middleX - zone.left) / zone.width)), y: Math.min(1, Math.max(0, (middleY - zone.top) / zone.height)) }; size(tile, c);
      }
    } else if (how === 'mark') {
      const box = tile.getBoundingClientRect(), at = nearestAt((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height, box.width, box.height);
      marks[id] = { at: Math.round(at * 1000) / 1000, aim: inward(at, box.width, box.height) }; aim(tile, c);
    } else if (kind === 'single') {
      places[id] = { x: Math.min(1, Math.max(0, (event.clientX - zone.left) / zone.width)), y: Math.min(1, Math.max(0, (event.clientY - zone.top) / zone.height)) }; size(tile, c);
    } else tile.style.transform = `translateX(${event.clientX - start.x}px)`;
  });
  const drop = async event => {
    if (dragging !== id) return;
    dragging = null; tile.classList.remove('dragging'); tile.style.transform = '';
    if (!moved) return;
    justMoved = true; setTimeout(() => { justMoved = false; }, 0);
    const c = camera();
    if (how === 'size' && sizes[id] !== undefined) {
      const whole = { w: sizes[id], h: talls[id] };
      if (places[id]) Object.assign(whole, { x: Math.round(places[id].x * 1000) / 1000, y: Math.round(places[id].y * 1000) / 1000 });
      await keep(id, whole);
    }
    else if (how === 'mark' && marks[id]) await keep(id, { cam: marks[id] });
    else if (how === 'move' && kindOf(c) === 'single' && places[id]) await keep(id, { x: Math.round(places[id].x * 1000) / 1000, y: Math.round(places[id].y * 1000) / 1000 });
    else if (how === 'move' && event.type === 'pointerup') {
      // Along a row: put it among the others by where it was let go, and keep the order of the whole row.
      const row = state.cameras.filter(o => kindOf(o) === kindOf(c) && o.id !== id).sort((a, b) => tiles.get(a.id).style.order - tiles.get(b.id).style.order);
      const index = row.filter(o => { const b = tiles.get(o.id).getBoundingClientRect(); return b.bottom <= event.clientY || b.top <= event.clientY && b.left + b.width / 2 < event.clientX; }).length;
      row.splice(index, 0, c);
      const layout = Object.fromEntries(row.map((o, i) => [o.id, { x: Math.round((i + 0.5) / row.length * 1000) / 1000, y: saved(o.id).y ?? 0.5 }]));
      const answer = await act('/api/stage', { layout }); if (answer) state = answer;
    }
    draw();
  };
  tile.addEventListener('pointerup', drop); tile.addEventListener('pointercancel', drop);
  tile.addEventListener('click', () => {
    if (arranging) {
      if (!justMoved) { selected = selected === id ? null : id; draw(); if (selected) document.querySelector('#tools').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      return;
    }
    if (!splitting) { act('/api/director', { take: id }); return; }
    // Picked in the order they are laid out; a second press takes one out. The most a split shows goes on air at once.
    picked = picked.includes(id) ? picked.filter(p => p !== id) : [...picked, id];
    if (picked.length >= MOST_SPLIT) showSplit(); else draw();
  });
}

// The cameras picked, on air together: the split scene of them in that order, made in OBS if it has none (two the
// other way round are shown as OBS has them).
function showSplit() {
  const members = picked; picked = []; splitting = false;
  if (members.length >= 2) act('/api/director', { split: members }); else draw();
}

if (!LAYOUT) {
  buttons.tracking.onclick = () => act('/api/auto', { kind: 'tracking', on: !state?.auto?.tracking.all });
  buttons.autozoom.onclick = () => act('/api/auto', { kind: 'zoom', on: !state?.auto?.zoom.all });
  buttons.whole.onclick = () => act('/api/auto', { kind: 'zoom', whole: true });
  buttons.split.onclick = () => { splitting = !splitting; picked = []; draw(); };
  buttons.splitgo.onclick = showSplit;
}
window.addEventListener('resize', () => { if (state) draw(); });
