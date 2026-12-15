'use strict';
// The set in 3D, on Stage layout: the room map's set as boxes at their heights (setlayout.py: a stage's top, a riser,
// a counter, where a lighting bar hangs, the ceiling), each camera on the map where it stands, as high as the map has it,
// with a frustum for what it sees from its aim, tilt, roll and field of view, and what that is on the floor the
// performers stand on (filled) and at head height (dashed). A gimbal camera's pose follows its phone live, as the map's
// wedge does (room.live). A camera without a height is drawn at EYE metres, level, and said to be a guess.
//
// Drawn on a plain 2D canvas, by this file alone: no library, nothing fetched. Boxes and frustums are projected through a
// pinhole and drawn back to front (the painter's way), which is enough for a set of a few dozen boxes. Drag to turn the
// view round the set, Shift-drag (or the right button, or two fingers) to move it, the wheel (or a pinch) to come
// nearer; on the keyboard, the arrows turn it, Shift and the arrows move it, + and - come nearer. Uses stage.js's state
// and helpers, and is drawn with the room map (room.js's roomDraw).
(() => {
  const box = document.querySelector('#set3d');
  if (!box || typeof LAYOUT === 'undefined' || !LAYOUT) return;
  const EYE = 1.5, PERSON = 1.7, HEAD = 1.6, ASPECT = 16 / 9, LENS = 50;   // metres; degrees the view itself sees
  const canvas = box.querySelector('canvas'), legend = box.querySelector('.legend'), context = canvas.getContext('2d');
  const view = { yaw: 0, pitch: 28, distance: null, target: null };
  const show = { floor: true, head: true };
  let key = '';

  // -- small vectors, in metres: x across the map, y down it (towards the house), z up ---------------------------
  const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), times = (a, k) => a.map(v => v * k);
  const dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = a => times(a, 1 / Math.max(1e-12, Math.hypot(...a)));
  const rad = d => d * Math.PI / 180;
  const inMetres = v => `${+v.toFixed(2)} m`;
  const room = () => state.room;
  // A scan's proposal being shown (setmap.js: window.setProposal) is drawn in its own size, dashed, without the cameras
  // (they are placed on the new map once it is taken).
  const proposal = () => window.setProposal?.layout || null;
  const metres = () => proposal()?.width_m || room().width_m || 12;
  const deep = () => (proposal()?.depth ?? room().depth) * metres();

  // A camera's rotation as roomfit.py and room.js have it (rows: picture right, picture down, ahead; z into the floor),
  // turned here to z up.
  function rotation(aim, tilt, roll = 0) {
    const a = rad(aim), t = rad(Math.max(-89.95, Math.min(89.95, tilt))), r = rad(roll);
    const ahead = [Math.sin(a) * Math.cos(t), -Math.cos(a) * Math.cos(t), -Math.sin(t)];
    const levelRight = unit(cross(ahead, [0, 0, -1])), levelDown = cross(ahead, levelRight);
    const right = add(times(levelRight, Math.cos(r)), times(levelDown, Math.sin(r)));
    return [right, cross(ahead, right), ahead].map(([x, y, z]) => [x, y, -z]);
  }

  // -- the view: orbiting a point, looking at it -------------------------------------------------------------------
  function home() {
    const m = metres(), d = deep();
    view.target = [m / 2, d * 0.4, (room().level || 0) + 1];
    view.distance = Math.max(m, d) * 1.25;
  }
  function eye() {
    const p = rad(view.pitch), y = rad(view.yaw);
    return add(view.target, times([Math.sin(y) * Math.cos(p), Math.cos(y) * Math.cos(p), Math.sin(p)], view.distance));
  }
  // The screen's right and up, in the world: the map's x is to the right seen from the house.
  function axes() {
    const from = eye(), ahead = unit(sub(view.target, from)), right = unit(cross([0, 0, 1], ahead));
    return { from, ahead, right, up: cross(ahead, right) };
  }
  let frame = null;
  function project(point) {
    const d = sub(point, frame.from), z = dot(d, frame.ahead);
    if (z < 0.05) return null;
    return [frame.w / 2 + frame.f * dot(d, frame.right) / z, frame.h / 2 - frame.f * dot(d, frame.up) / z, z];
  }

  // -- what is drawn -----------------------------------------------------------------------------------------------
  const FILL = { stage: '#3b556c', riser: '#4d6a82', counter: '#6b5a3e', prep: '#6b5a3e', stove: '#a2412c', table: '#5a6f86', mic: '#c9a74a', seating: '#2a3846', screen: '#20262c', zone: '#3b556c', truss: '#b89b4a', fixture: '#4a5058' };
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(Math.min(255, v * k))); return `rgb(${c.join(',')})`; };
  function outline(shape) {
    const m = metres(), d = deep(), x = shape.x * m, y = shape.y * d, w = shape.w * m, h = shape.h * d;
    if (!shape.round) return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    return Array.from({ length: 20 }, (_, i) => [x + w / 2 + Math.cos(i * Math.PI / 10) * w / 2, y + h / 2 + Math.sin(i * Math.PI / 10) * h / 2]);
  }
  // The level stood on at a place (shares), as setlayout.level_at: the highest of the shapes there that say.
  const standsAt = s => typeof s.level === 'number' ? s.level : ['stage', 'riser'].includes(s.kind) && typeof s.height === 'number' ? s.height : null;
  const within = (s, x, y) => s.round ? ((x - s.x - s.w / 2) / (s.w / 2)) ** 2 + ((y - s.y - s.h / 2) / (s.h / 2)) ** 2 <= 1 : x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h;
  const levelAt = (shapes, x, y) => Math.max(0, ...shapes.filter(s => standsAt(s) !== null && within(s, x, y)).map(standsAt));
  function shapes() {
    if (proposal()) return proposal().shapes;
    const set = room().set?.layout;
    if (set) return set.shapes;
    const s = room().stage;
    return [{ kind: 'stage', label: 'Stage', x: s.left, y: s.back, w: s.right - s.left, h: s.front - s.back, main: true, ...(room().level ? { height: room().level } : {}) }];
  }
  // Each shape as a solid: a box from what it stands on (the floor, or a stage under a riser) to its height, a lighting
  // bar a slim one where it hangs, or flat on the level it stands on when it has no height. Its sides go round it with
  // the map's x then y, so each side's outward way is (dy, -dx).
  function solids(list) {
    const out = [];
    for (const shape of list) {
      const ring = outline(shape), colour = FILL[shape.kind] || '#3b556c', others = list.filter(s => s !== shape);
      const under = levelAt(others, shape.x + shape.w / 2, shape.y + shape.h / 2);
      let low, high;
      if (shape.kind === 'truss') { if (typeof shape.height !== 'number') continue; high = shape.height; low = high - 0.3; }
      // A fixture hanging on a wall (wall cabinets, a microwave over the stove) from its base up.
      else if (typeof shape.base === 'number' && typeof shape.height === 'number') { low = shape.base; high = shape.height; }
      else if (typeof shape.height === 'number') { high = shape.height; low = high > under ? under : 0; }
      else { low = high = (standsAt(shape) ?? under) + 0.01; }
      const centre = [ring.reduce((t, p) => t + p[0], 0) / ring.length, ring.reduce((t, p) => t + p[1], 0) / ring.length];
      const sides = high > low ? ring.map((p, i) => {
        const q = ring[(i + 1) % ring.length], light = 0.6 + 0.35 * Math.abs(Math.sin(Math.atan2(q[1] - p[1], q[0] - p[0]) + rad(view.yaw)));
        return { points: [[...p, low], [...q, low], [...q, high], [...p, high]], out: [q[1] - p[1], -(q[0] - p[0]), 0], at: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (low + high) / 2], fill: shade(colour, light) };
      }) : [];
      out.push({ shape, low, high, centre, sides, top: ring.map(([x, y]) => [x, y, high]), fill: shade(colour, shape.main ? 1.35 : 1.1), stroke: shape.main ? '#cfe3f2' : '#8fb0c9', label: shape.label });
    }
    return out;
  }
  // Where each ray of a camera's picture edge meets the plane at `height`, or null when it never does nearby.
  function cut(C, R, f, height, reach) {
    const half = [ASPECT / 2, 0.5], steps = 8, edge = [];
    for (let i = 0; i < steps; i++) edge.push([-half[0] + 2 * half[0] * i / steps, -half[1]]);
    for (let i = 0; i < steps; i++) edge.push([half[0], -half[1] + 2 * half[1] * i / steps]);
    for (let i = 0; i < steps; i++) edge.push([half[0] - 2 * half[0] * i / steps, half[1]]);
    for (let i = 0; i < steps; i++) edge.push([-half[0], half[1] - 2 * half[1] * i / steps]);
    let met = 0;
    const points = edge.map(([a, b]) => {
      const ray = add(add(times(R[0], a), times(R[1], b)), times(R[2], f)), drop = height - C[2];
      let k = Math.abs(ray[2]) > 1e-9 && drop / ray[2] > 0 ? drop / ray[2] : Infinity;
      const along = Math.hypot(ray[0], ray[1]) * k;
      if (along > reach) k = reach / Math.max(1e-9, Math.hypot(ray[0], ray[1])); else met++;
      return add(C, times(ray, k));
    });
    return met ? points.map(p => [p[0], p[1], height]) : null;
  }
  function cameras() {
    const out = [];
    if (proposal()) return out;
    for (const c of state.cameras) {
      const entry = room().map[c.id];
      if (!entry || c.beacon) continue;
      const live = room().live?.[c.id], guessed = typeof entry.height !== 'number';
      const aim = live ? live.aim : entry.aim, tilt = live && typeof live.tilt === 'number' && !guessed ? live.tilt : entry.tilt ?? 0;
      const fov = entry.fov ?? room().views?.[c.id]?.fov ?? 70;
      const C = [entry.x * metres(), entry.y * deep(), guessed ? EYE : entry.height];
      out.push({ c, entry, live, guessed, C, R: rotation(aim, tilt, entry.roll || 0), f: ASPECT / (2 * Math.tan(rad(fov) / 2)), fov, aim, tilt, colour: cameraColour(c), knocked: ['turned', 'lost'].includes(room().knocked?.[c.id]?.state) });
    }
    return out;
  }

  // -- drawing -----------------------------------------------------------------------------------------------------
  function path(points, close = true) {
    const seen = points.map(project);
    if (seen.some(p => !p)) return false;
    context.beginPath(); seen.forEach(([x, y], i) => context[i ? 'lineTo' : 'moveTo'](x, y)); if (close) context.closePath();
    return true;
  }
  function draw() {
    if (!room() || box.hidden) return;
    if (!view.target) home();
    const width = Math.max(280, box.clientWidth), height = Math.round(Math.min(window.innerHeight * 0.7, Math.max(260, width * 0.58))), ratio = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); canvas.style.height = `${height}px`; }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    frame = { ...axes(), w: width, h: height, f: height / (2 * Math.tan(rad(LENS) / 2)) };
    context.fillStyle = '#0d151c'; context.fillRect(0, 0, width, height);
    const m = metres(), d = deep(), level = room().level || 0, list = shapes();
    // The floor, with a grid a metre apart (five on a big room).
    context.fillStyle = '#141d26'; context.strokeStyle = '#2c3e4f'; context.lineWidth = 1;
    if (path([[0, 0, 0], [m, 0, 0], [m, d, 0], [0, d, 0]])) { context.fill(); context.stroke(); }
    const step = m > 40 ? 5 : 1;
    context.strokeStyle = '#1f2c38';
    for (let x = step; x < m; x += step) if (path([[x, 0, 0], [x, d, 0]], false)) context.stroke();
    for (let y = step; y < d; y += step) if (path([[0, y, 0], [m, y, 0]], false)) context.stroke();
    // The ceiling's outline and the room's corners up to it.
    const ceiling = proposal() ? proposal().ceiling : room().ceiling;
    if (ceiling) {
      const top = ceiling; context.strokeStyle = '#4d6a8288'; context.setLineDash([6, 6]);
      if (path([[0, 0, top], [m, 0, top], [m, d, top], [0, d, top]])) context.stroke();
      for (const [x, y] of [[0, 0], [m, 0], [m, d], [0, d]]) if (path([[x, y, 0], [x, y, top]], false)) context.stroke();
      context.setLineDash([]);
    }
    // The room fused from a scan's depth pictures (setfuse.py), coloured from its pictures: a dot for each of its points,
    // the furthest first, under the proposal's dashed shapes.
    const cloud = proposal() && window.setProposal?.cloud;
    if (cloud) {
      const dots = [];
      for (const [x, y, h, colour] of cloud) { const at = project([x * m, y * d, h]); if (at) dots.push([at, colour]); }
      dots.sort((a, b) => b[0][2] - a[0][2]);
      for (const [[sx, sy, z], colour] of dots) { const r = Math.max(1, Math.min(4, 0.03 * frame.f / z)); context.fillStyle = colour; context.fillRect(sx - r / 2, sy - r / 2, r, r); }
    }
    const cams = cameras(), reach = Math.max(m, d) * 1.2;
    // What each camera sees on the floor the performers stand on, under everything else.
    const within_ = (height, paint) => { context.save(); if (path([[0, 0, height], [m, 0, height], [m, d, height], [0, d, height]])) context.clip(); paint(); context.restore(); };
    if (show.floor) within_(level, () => { for (const cam of cams) {
      const patch = cut(cam.C, cam.R, cam.f, level, reach);
      if (patch && path(patch)) { context.globalAlpha = 0.16; context.fillStyle = cam.colour; context.fill(); context.globalAlpha = 0.7; context.strokeStyle = cam.colour; context.stroke(); context.globalAlpha = 1; }
    } });
    // The solids and the performer: what stands on something after it, then the furthest first; of each box, the sides
    // that face this way, then its top when it is seen from above.
    const items = solids(list).map(solid => ({ ...solid, base: solid.low, depth: dot(sub([...solid.centre, (solid.low + solid.high) / 2], frame.from), frame.ahead) }));
    const main = list.find(s => s.main) || list[0];
    if (main) {
      const at = [(main.x + main.w / 2) * m, (main.y + main.h / 2) * d];
      items.push({ person: [[...at, level], [...at, level + PERSON]], base: level + 0.001, depth: dot(sub([...at, level + 1], frame.from), frame.ahead) });
    }
    items.sort((a, b) => a.base - b.base || b.depth - a.depth);
    for (const item of items) {
      if (item.person) {
        const [foot, head] = item.person.map(project);
        if (!foot || !head) continue;
        context.strokeStyle = '#ffd166'; context.lineWidth = Math.max(2, 0.35 * frame.f / foot[2]); context.lineCap = 'round';
        context.beginPath(); context.moveTo(foot[0], foot[1]); context.lineTo(head[0], head[1]); context.stroke(); context.lineWidth = 1;
        continue;
      }
      const dashed = !!proposal();
      if (dashed) { context.setLineDash([6, 5]); context.globalAlpha = 0.75; }
      for (const side of item.sides) {
        if (dot(side.out, sub(frame.from, side.at)) <= 0 || !path(side.points)) continue;
        context.fillStyle = side.fill; context.fill(); context.strokeStyle = dashed ? '#ffd166' : '#0d151c'; context.stroke();
      }
      if (frame.from[2] > item.high - 0.001 && path(item.top)) {
        context.globalAlpha = (item.high > item.low ? 1 : 0.7) * (dashed ? 0.75 : 1); context.fillStyle = item.fill; context.fill(); context.globalAlpha = dashed ? 0.75 : 1;
        context.strokeStyle = dashed ? '#ffd166' : item.stroke; context.stroke();
      }
      context.setLineDash([]); context.globalAlpha = 1;
    }
    // At head height, dashed: where each camera's picture is as tall as a standing person's head.
    if (show.head) within_(level + HEAD, () => { for (const cam of cams) {
      const patch = cut(cam.C, cam.R, cam.f, level + HEAD, reach);
      if (patch && path(patch)) { context.setLineDash([5, 4]); context.strokeStyle = cam.colour; context.lineWidth = 1.5; context.stroke(); context.setLineDash([]); context.lineWidth = 1; }
    } });
    // Each camera: its frustum to where its corners meet the floor (or a little way out), a dot and its name.
    for (const cam of cams) {
      const corners = [[-ASPECT / 2, -0.5], [ASPECT / 2, -0.5], [ASPECT / 2, 0.5], [-ASPECT / 2, 0.5]].map(([a, b]) => {
        const ray = add(add(times(cam.R[0], a), times(cam.R[1], b)), times(cam.R[2], cam.f)), drop = level - cam.C[2];
        let k = ray[2] < -1e-9 && drop / ray[2] > 0 ? drop / ray[2] : Infinity;
        k = Math.min(k, (Math.max(m, d) * 0.35) / Math.hypot(...ray));
        return add(cam.C, times(ray, k));
      });
      context.strokeStyle = cam.colour; context.globalAlpha = 0.85; context.setLineDash(cam.guessed ? [3, 4] : []);
      for (const corner of corners) if (path([cam.C, corner], false)) context.stroke();
      if (path(corners)) { context.stroke(); context.globalAlpha = 0.08; context.fillStyle = cam.colour; context.fill(); }
      context.globalAlpha = 1; context.setLineDash([]);
      const dot_ = project(cam.C);
      if (!dot_) continue;
      context.beginPath(); context.arc(dot_[0], dot_[1], 6, 0, 2 * Math.PI); context.fillStyle = '#0d151c'; context.fill();
      context.lineWidth = cam.knocked ? 4 : 2.5; context.strokeStyle = cam.knocked ? '#ff6b5a' : cam.colour; context.stroke(); context.lineWidth = 1;
      context.font = '600 12px system-ui, sans-serif'; context.textAlign = 'center'; context.lineWidth = 4; context.strokeStyle = '#0d151c'; context.fillStyle = '#eef4f8';
      const name = shows(cam.c) + (cam.live ? ' ●' : '');
      context.strokeText(name, dot_[0], dot_[1] - 12); context.fillText(name, dot_[0], dot_[1] - 12); context.lineWidth = 1;
    }
    // The shapes' names on their tops.
    context.font = '12px system-ui, sans-serif'; context.textAlign = 'center';
    for (const face of items) {
      if (!face.label) continue;
      const at = project([...face.centre, face.high]);
      if (!at) continue;
      context.lineWidth = 3; context.strokeStyle = '#0d151c'; context.fillStyle = '#cfe3f2';
      context.strokeText(face.label, at[0], at[1]); context.fillText(face.label, at[0], at[1]); context.lineWidth = 1;
    }
    describe(cams);
  }

  // In words, for a screen reader and for reading exact figures: each camera's height and pose, and the set's heights.
  function describe(cams) {
    const wanted = JSON.stringify([cams.map(c => [c.c.id, Math.round(c.aim), Math.round(c.tilt), c.C[2], c.guessed, !!c.live, c.knocked]), shapes().map(s => [s.label, s.height, s.level]), room().ceiling, room().level]);
    if (wanted === key) return;
    key = wanted;
    const lines = cams.map(cam => {
      const li = document.createElement('li'); li.style.setProperty('--swatch', cam.colour);
      li.textContent = `${shows(cam.c)} (${cam.c.name}): ${cam.guessed ? `no height on the room map (drawn at ${EYE} m, level)` : `${cam.C[2].toFixed(1)} m up, ${Math.round(cam.tilt) === 0 ? 'level' : `${Math.abs(Math.round(cam.tilt))}° ${cam.tilt < 0 ? 'down' : 'up'}`}`}, pointing ${Math.round(cam.aim)}°, ${Math.round(cam.fov)}° across${cam.live ? ', following its gimbal live' : ''}${cam.knocked ? ', may have been knocked' : ''}.`;
      return li;
    });
    const heights = shapes().filter(s => typeof s.height === 'number').map(s => `${s.label} ${inMetres(s.height)}`);
    const about = document.createElement('p');
    about.textContent = `${heights.length ? `Heights: ${heights.join(', ')}.` : 'No heights given yet: the set is drawn flat (give them under The set, below).'}${room().level ? ` The performers stand ${inMetres(room().level)} up.` : ''}${room().ceiling ? ` Ceiling ${room().ceiling} m.` : ''}`;
    const list = document.createElement('ul'); list.append(...lines);
    legend.replaceChildren(about, list);
    canvas.setAttribute('aria-label', `The set in 3D: ${about.textContent} ${cams.length} camera${cams.length === 1 ? '' : 's'}, listed below.`);
  }

  // -- moving the view ---------------------------------------------------------------------------------------------
  const redraw = () => requestAnimationFrame(draw);
  const turnBy = (dx, dy) => { view.yaw = (view.yaw - dx * 0.4) % 360; view.pitch = Math.max(3, Math.min(89, view.pitch + dy * 0.3)); redraw(); };
  function moveBy(dx, dy) {
    const k = view.distance / (frame?.f || 500), { right } = axes(), flat = unit([-Math.sin(rad(view.yaw)), -Math.cos(rad(view.yaw)), 0]);
    view.target = add(view.target, add(times(right, -dx * k), times(flat, dy * k))); redraw();
  }
  const nearer = by => { view.distance = Math.max(1, Math.min(400, view.distance * by)); redraw(); };
  const pointers = new Map();
  canvas.addEventListener('pointerdown', event => { canvas.setPointerCapture(event.pointerId); pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, button: event.button, shift: event.shiftKey }); event.preventDefault(); });
  canvas.addEventListener('pointermove', event => {
    const was = pointers.get(event.pointerId);
    if (!was) return;
    const dx = event.clientX - was.x, dy = event.clientY - was.y;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], other = a === was ? b : a, before = Math.hypot(was.x - other.x, was.y - other.y), after = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      if (before > 10 && after > 10) nearer(before / after);
      moveBy(dx / 2, dy / 2);
    } else if (was.button === 2 || was.button === 1 || event.shiftKey) moveBy(dx, dy);
    else turnBy(dx, dy);
    Object.assign(was, { x: event.clientX, y: event.clientY });
  });
  const lift = event => pointers.delete(event.pointerId);
  canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('wheel', event => { event.preventDefault(); nearer(Math.exp(event.deltaY * 0.0012)); }, { passive: false });
  canvas.addEventListener('keydown', event => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (step) { event.preventDefault(); if (event.shiftKey) moveBy(step[0] * 30, step[1] * 30); else turnBy(step[0] * 20, step[1] * 20); }
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); nearer(0.85); }
    else if (event.key === '-' || event.key === '_') { event.preventDefault(); nearer(1 / 0.85); }
  });
  const views = { audience: [0, 28], above: [0, 89], side: [90, 22], back: [180, 30] };
  box.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => { home(); [view.yaw, view.pitch] = views[button.dataset.view]; redraw(); }));
  box.querySelectorAll('[data-show]').forEach(input => { input.checked = show[input.dataset.show]; input.addEventListener('change', () => { show[input.dataset.show] = input.checked; redraw(); }); });
  window.addEventListener('resize', redraw);

  // Drawn with the room map, each time the page reads /api/stage.
  const before = window.roomDraw;
  window.roomDraw = () => { if (before) before(); box.hidden = !room(); if (!view.target && room()) home(); draw(); };
  window.set3dView = view;
  window.set3dDraw = () => { home(); redraw(); };                // for the screenshots and the tests: where the view is
})();
