'use strict';
// The set layout (setlayout.py), under the room map: what is drawn under the cameras for this kind of event, and, on
// Stage layout, the panel (#set) that changes it. Stage Shots loads this too, for Room view to draw the set, and has
// no panel. Uses stage.js's state and helpers and room.js's map: loaded after both, on the manager's dashboard only.
//
// A map from photos. Ordinary photos of the set (from a phone, or what a camera here sees now) are straightened into
// a view from above through four points on the floor, each photo by a homography (a plane seen in perspective is the
// same plane seen from above, through one 3x3 matrix fixed by four points). The first photo's four points are the
// corners of something on the floor of known size (a rug, floor tiles, tape marks, the foot of a riser): that fixes the
// map's scale in metres as well. A further photo is joined on by marking four points in it and the same four on the map
// so far. Where photos overlap, each spot of the map is taken from the photo that sees it nearest (lowest in that
// photo). It is all done here in the browser: the photos are never sent anywhere, only the map made from them.
// Photos measured by a phone's AR (the camera app's Measure the set; setmeasure.py) come with where their pixels are on
// the floor already, in metres: they are taken from the manager, which holds them in memory for half an hour, and
// need no reference and no points marked. The four points marked round the set on the phone stand in for the reference.
// What is not on the floor's level leans away from where each photo was taken: a counter's foot is in the right place,
// its top stretched. Lens distortion is not corrected (the phones' main lenses correct their own; an ultrawide bends).
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  const panel = document.querySelector('#set');
  let layer = null, view = { W: 1000, H: 800 }, key = '', picking = null, held = null, chosenShape = null;
  const local = { shapes: null };                         // shapes being moved, before they are saved
  const set = () => state?.room?.set;
  const layout = () => set()?.layout;
  function svg(tag, attributes = {}, parent) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v); if (parent) parent.append(e); return e; }
  const round = v => Math.round(v * 10000) / 10000;
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
  const shapesNow = () => local.shapes || layout()?.shapes || [];

  // -- homographies ---------------------------------------------------------------------------------------------
  // The 3x3 matrix taking four points to four others (each [x, y]), from the eight equations they give.
  function homography(from, to) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = from[i], [u, v] = to[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    for (let c = 0; c < 8; c++) {                         // Gaussian elimination with partial pivoting
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;        // three of the points in a line
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
    }
    const h = b.map((v, i) => v / A[i][i]);
    return [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
  }
  const apply = (M, x, y) => { const w = M[2][0] * x + M[2][1] * y + M[2][2]; return [(M[0][0] * x + M[0][1] * y + M[0][2]) / w, (M[1][0] * x + M[1][1] * y + M[1][2]) / w, w]; };
  function invert(M) {
    const [[a, b, c], [d, e, f], [g, h, i]] = M, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-15) return null;
    return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, -(a * f - c * d) / det], [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
  }
  // A quadrilateral marked in order round its edge is not twisted (its corners all turn the same way).
  function plain(points) {
    const turns = points.map((p, n) => { const q = points[(n + 1) % 4], r = points[(n + 2) % 4]; return Math.sign((q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0])); });
    return turns.every(t => t === turns[0] && t !== 0);
  }

  // -- the map from photos --------------------------------------------------------------------------------------
  // A photo is read at most LONGEST_PHOTO wide and the map made MAP_PIXELS wide. The map reaches at most REACH times the
  // reference's size round it, and takes in only floor a photo sees clearly: where one of its pixels covers no more
  // than STRETCH times the floor one covers at the reference (towards the horizon a pixel covers more and more floor,
  // and the map would be smears).
  const LONGEST_PHOTO = 2000, MAP_PIXELS = 1600, REACH = 2, STRETCH = 9;
  const photos = { list: [], marking: null, mapping: [], reference: { w: '', d: '' }, made: null, why: '', bounds: null, trimming: [] };
  // How much floor (square metres) one pixel of a photo covers at a point of it.
  function cover(M, u, v) {
    const [x, y] = apply(M, u, v), [x1, y1] = apply(M, u + 1, v), [x2, y2] = apply(M, u, v + 1);
    return Math.abs((x1 - x) * (y2 - y) - (y1 - y) * (x2 - x));
  }
  // A photo, read here: turned as the phone held it, and at most LONGEST_PHOTO wide.
  async function read(blob, name) {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const scale = Math.min(1, LONGEST_PHOTO / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d'); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close?.();
    return { name, canvas, pixels: context.getImageData(0, 0, canvas.width, canvas.height), points: [], toWorld: null };
  }

  // The map: every photo's floor, from above, in metres, the first photo's reference's far left corner at 0, 0.
  function make() {
    const ready = photos.list.filter(p => p.toWorld);
    if (!ready.length) return null;
    const first = ready[0], quad = referenceQuad();
    const xs = quad.map(p => p[0]), ys = quad.map(p => p[1]);
    const middle = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    const reach = clamp(REACH * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), 6, 30);
    // How far the floor goes: each photo's grid of points carried onto the floor, in front of it and near the reference.
    let x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
    // How clearly the first photo sees the floor at the reference's middle: further floor is taken only as clear as STRETCH times that.
    const back0 = invert(first.toWorld), seen = back0 && apply(back0, ...middle);
    const centre = seen && seen[2] > 0 ? seen : first.points.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]), clear = STRETCH * cover(first.toWorld, centre[0], centre[1]);
    for (const photo of ready) for (let i = 0; i <= 32; i++) for (let j = 0; j <= 32; j++) {
      const u = (photo.canvas.width - 1) * i / 32, v = (photo.canvas.height - 1) * j / 32, [X, Y, w] = apply(photo.toWorld, u, v);
      if (w <= 0 || Math.hypot(X - middle[0], Y - middle[1]) > reach || cover(photo.toWorld, u, v) > clear) continue;
      x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
    }
    if (photos.bounds) ({ x0, y0, x1, y1 } = photos.bounds);          // trimmed by hand
    // Within the shapes a map may have (0.25 to 2 times as deep as wide), kept round the reference.
    let width = x1 - x0, depth = y1 - y0;
    if (depth > 2 * width) { const keep = 2 * width, centre = clamp(middle[1], y0 + keep / 2, y1 - keep / 2); y0 = centre - keep / 2; y1 = centre + keep / 2; depth = keep; }
    if (depth < 0.25 * width) { const keep = 4 * depth, centre = clamp(middle[0], x0 + keep / 2, x1 - keep / 2); x0 = centre - keep / 2; x1 = centre + keep / 2; width = keep; }
    const W = MAP_PIXELS, H = Math.round(W * depth / width), perMetre = W / width;
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const context = canvas.getContext('2d'), out = context.createImageData(W, H);
    const back = ready.map(p => invert(p.toWorld));
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const X = x0 + (px + 0.5) / perMetre, Y = y0 + (py + 0.5) / perMetre;
      let best = -1, sx = 0, sy = 0, from = null;
      ready.forEach((photo, n) => {
        if (!back[n]) return;
        const [u, v, w] = apply(back[n], X, Y);
        // Seen by this photo, in front of it, and nearer its bottom edge (nearer the camera) than any other photo has it.
        if (w <= 0 || u < 0 || v < 0 || u >= photo.canvas.width - 1 || v >= photo.canvas.height - 1 || cover(photo.toWorld, u, v) > clear) return;
        const near = v / photo.canvas.height;
        if (near > best) { best = near; sx = u; sy = v; from = photo; }
      });
      const o = (py * W + px) * 4;
      if (!from) { out.data[o] = 20; out.data[o + 1] = 29; out.data[o + 2] = 38; out.data[o + 3] = 255; continue; }
      const i = (Math.floor(sy) * from.canvas.width + Math.floor(sx)) * 4;
      out.data[o] = from.pixels.data[i]; out.data[o + 1] = from.pixels.data[i + 1]; out.data[o + 2] = from.pixels.data[i + 2]; out.data[o + 3] = 255;
    }
    context.putImageData(out, 0, 0);
    // The reference outlined, so it can be checked against what is on the floor.
    context.strokeStyle = '#ffd166'; context.lineWidth = 3; context.setLineDash([12, 8]);
    context.beginPath(); quad.forEach(([X, Y], n) => context[n ? 'lineTo' : 'moveTo']((X - x0) * perMetre, (Y - y0) * perMetre)); context.closePath(); context.stroke();
    return { canvas, x0, y0, perMetre, width, depth, photos: ready.length };
  }

  // The reference on the floor, in metres: the four points marked on a phone, or the rectangle of the size given.
  function referenceQuad() {
    if (photos.reference.quad) return photos.reference.quad;
    const w = Number(photos.reference.w), d = Number(photos.reference.d);
    return [[0, 0], [w, 0], [w, d], [0, d]];
  }
  // A phone's measured photos, in place of any being mapped: each read here as any photo is, with where its pixels are
  // on the floor from the phone (its to_floor, for the photo as the phone sent it, so scaled to the size it is read at).
  async function useMeasured(measured) {
    const list = [];
    for (let n = 0; n < measured.photos.length; n++) {
      const r = await fetch(`/api/stage/set/measured/${encodeURIComponent(measured.camera)}/${n}`);
      if (!r.ok) throw Error((await r.json()).detail);
      const photo = await read(await r.blob(), `${measured.name}, measured photo ${n + 1}`), k = measured.photos[n].w / photo.canvas.width;
      photo.toWorld = measured.photos[n].to_floor.map(row => [row[0] * k, row[1] * k, row[2]]);
      const back = invert(photo.toWorld);
      photo.points = back ? measured.reference.map(([X, Y]) => apply(back, X, Y)).filter(p => p[2] > 0).map(p => [p[0], p[1]]) : [];
      list.push(photo);
    }
    Object.assign(photos, { list, marking: null, mapping: [], reference: { w: '', d: '', quad: measured.reference }, why: '', bounds: null, trimming: [], cutting: false });
    photos.made = make();
    // Taken: the manager need hold them no longer.
    await fetch(`/api/stage/set/measured/${encodeURIComponent(measured.camera)}`, { method: 'DELETE', headers: { 'X-CSRF-Token': csrf } }).catch(() => {});
  }
  // The first photo: its four points are the reference's corners, far left first and round clockwise, so the far side
  // of the floor is at the top of the map, as the stage is on the room map.
  function straighten(photo) {
    const w = Number(photos.reference.w), d = Number(photos.reference.d);
    if (!(w >= 0.1 && w <= 100 && d >= 0.1 && d <= 100)) return 'Give the size of what the four points mark, in metres (0.1 to 100).';
    delete photos.reference.quad;
    if (!plain(photo.points)) return 'The four points cross over: mark them in order round the edge, far left, far right, near right, near left.';
    photo.toWorld = homography(photo.points, [[0, 0], [w, 0], [w, d], [0, d]]);
    return photo.toWorld ? '' : 'Three of those points are in a line: mark four corners.';
  }
  // A further photo: four points in it, and the same four on the map so far (in its pixels).
  function join(photo, onMap) {
    const made = photos.made;
    if (!plain(photo.points) || !plain(onMap)) return 'The four points cross over: mark them in the same order round the edge, in the photo and on the map.';
    photo.toWorld = homography(photo.points, onMap.map(([x, y]) => [made.x0 + x / made.perMetre, made.y0 + y / made.perMetre]));
    return photo.toWorld ? '' : 'Three of those points are in a line: mark four spread out.';
  }

  // -- drawn on the room map ------------------------------------------------------------------------------------
  // Under the cameras: the background, the shapes (the main area brighter), the saved gimbal targets and a scale bar.
  window.setLayer = (root, W, H, before) => {
    view = { W, H, root };
    layer = svg('g', { class: 'set' }); root.insertBefore(layer, before);
    drawnKey = ''; draw();
  };
  function point(event) {
    const m = view.root.getScreenCTM().inverse(), p = new DOMPoint(event.clientX, event.clientY).matrixTransform(m);
    return { x: clamp(p.x / view.W, 0, 1), y: clamp(p.y / view.H, 0, 1) };
  }
  let drawnKey = '';
  function draw() {
    if (!layer) return;
    const proposal = window.setProposal;
    if (!layout()) {
      const wanted = JSON.stringify([proposal, view.W, view.H, layer.isConnected]);
      if (wanted !== drawnKey) { drawnKey = wanted; layer.replaceChildren(); if (proposal) proposed(proposal); }
      return;
    }
    const L = layout(), { W, H } = view, editing = !!panel && !panel.hidden && picking === null && !proposal;
    // Drawn afresh only when something in it changed: the page refreshes every second.
    const wanted = JSON.stringify([{ ...L, cameras: undefined }, local.shapes, editing, chosenShape, picking && picking.marks, set().targets, W, H, layer.isConnected, proposal]);
    if (wanted === drawnKey) return;
    drawnKey = wanted;
    layer.replaceChildren(); layer.classList.toggle('over-plan', !!L.background || !!proposal);
    if (L.background) {
      // (The clickable demo shows a picture made in the visit from the visitor's own browser: concertDemo.setPicture.)
      const href = window.concertDemo?.setPicture?.(L.background.image) || `/api/stage/set/picture/${L.background.image}`;
      const image = svg('image', { href, x: 0, y: 0, width: W, height: H, preserveAspectRatio: 'none', class: 'backdrop' }, layer);
      image.addEventListener('error', () => { image.remove(); result.textContent = 'The set’s background picture is not on this computer (a settings file carries the layout but not its pictures; a location file carries both).'; }, { once: true });
    }
    shapesNow().forEach(shape => {
      const g = svg('g', { class: `shape ${shape.kind}${shape.main ? ' main' : ''}${chosenShape === shape.id ? ' chosen' : ''}${editing ? ' editable' : ''}`, 'data-id': shape.id }, layer);
      const box = { x: shape.x * W, y: shape.y * H, width: shape.w * W, height: shape.h * H };
      if (shape.round) svg('ellipse', { cx: box.x + box.width / 2, cy: box.y + box.height / 2, rx: box.width / 2, ry: box.height / 2 }, g);
      else svg('rect', { ...box, rx: 6 }, g);
      const label = svg('text', { x: box.x + box.width / 2, y: box.y + box.height / 2, 'text-anchor': 'middle' }, g);
      label.textContent = shape.label + (typeof shape.height === 'number' ? ` · ${+shape.height.toFixed(2)} m` : ''); label.style.fontSize = `${Math.max(12, Math.min(28, box.height * 0.35, box.width / Math.max(4, shape.label.length) * 1.6))}px`;
      if (editing) { const grip = svg('rect', { class: 'grip', x: box.x + box.width - 14, y: box.y + box.height - 14, width: 28, height: 28, rx: 4 }, g); wire(g, shape, grip); }
    });
    for (const [id, spot] of Object.entries(L.targets || {})) {
      const about = set().targets[id]; if (!about) continue;
      const g = svg('g', { class: 'target', transform: `translate(${spot.x * W} ${spot.y * H})` }, layer);
      svg('path', { d: 'M0 -11 L11 0 L0 11 L-11 0 Z' }, g);
      const t = svg('text', { y: -16, 'text-anchor': 'middle' }, g); t.textContent = about.name;
    }
    if (L.width_m) {                                          // a scale bar of a round number of metres
      const metres = [0.5, 1, 2, 5, 10, 20, 50].find(m => m / L.width_m * W >= 90) || 50, long = metres / L.width_m * W;
      const g = svg('g', { class: 'scalebar', transform: `translate(${W - long - 24} ${H - 24})` }, layer);
      svg('line', { x1: 0, y1: 0, x2: long, y2: 0 }, g);
      const t = svg('text', { x: long / 2, y: -10, 'text-anchor': 'middle' }, g); t.textContent = `${metres} m`;
    }
    if (proposal) proposed(proposal);
    if (picking) {
      const catcher = svg('rect', { x: 0, y: 0, width: W, height: H, class: 'catcher' }, layer);
      (picking.marks || []).forEach(m => svg('circle', { cx: m.x * W, cy: m.y * H, r: 9, class: 'picked' }, layer));
      catcher.addEventListener('click', event => picking.then(point(event)));
    }
  }

  // A scan's proposal, dashed over the map in the scan's own shares (setscan.py): its pieces, the walls it found as
  // lines, the room's corners where two walls met, and where the phone was carried.
  function proposed(p) {
    const { W, H } = view, g = svg('g', { class: 'proposed' }, layer);
    svg('rect', { x: 1, y: 1, width: W - 2, height: H - 2, class: 'room' }, g);
    for (const [[x1, y1], [x2, y2]] of p.lines || []) svg('line', { x1: x1 * W, y1: y1 * H, x2: x2 * W, y2: y2 * H, class: 'wall' }, g);
    if ((p.path || []).length > 1) svg('polyline', { points: p.path.map(([x, y]) => `${x * W},${y * H}`).join(' '), class: 'walk' }, g);
    for (const c of p.corners || []) svg('circle', { cx: c.x * W, cy: c.y * H, r: 7, class: 'corner' }, g);
    for (const shape of p.layout.shapes) {
      const box = { x: shape.x * W, y: shape.y * H, width: shape.w * W, height: shape.h * H };
      svg('rect', { ...box, rx: 6, class: `piece${shape.main ? ' main' : ''}` }, g);
      const label = svg('text', { x: box.x + box.width / 2, y: box.y + box.height / 2, 'text-anchor': 'middle' }, g);
      label.textContent = `${shape.label} · ${+shape.height.toFixed(2)} m`; label.style.fontSize = `${Math.max(12, Math.min(24, box.height * 0.35, box.width / Math.max(4, shape.label.length) * 1.6))}px`;
    }
  }

  // A shape is dragged to move it and by its corner to size it; saved when let go.
  function wire(g, shape, grip) {
    g.addEventListener('pointerdown', event => {
      const how = event.target === grip ? 'size' : 'move';
      held = { id: shape.id, how, from: point(event), start: { ...shape }, moved: false };
      local.shapes = shapesNow().map(s => ({ ...s })); chosenShape = shape.id;
      g.setPointerCapture(event.pointerId); event.preventDefault(); event.stopPropagation(); window.roomBusy = true;
    });
    g.addEventListener('pointermove', event => {
      if (!held || held.id !== shape.id) return;
      const at = point(event), s = local.shapes.find(o => o.id === shape.id), dx = at.x - held.from.x, dy = at.y - held.from.y;
      if (!held.moved && Math.hypot(dx * view.W, dy * view.H) < 3) return;
      held.moved = true;
      if (held.how === 'move') { s.x = round(clamp(held.start.x + dx, 0, 1 - s.w)); s.y = round(clamp(held.start.y + dy, 0, 1 - s.h)); }
      else { s.w = round(clamp(held.start.w + dx, 0.02, 1 - s.x)); s.h = round(clamp(held.start.h + dy, 0.02, 1 - s.y)); }
      draw();
    });
    const drop = async () => {
      if (!held || held.id !== shape.id) return;
      const was = held; held = null; window.roomBusy = false;
      if (!was.moved) { local.shapes = null; key = ''; panelDraw(); draw(); return; }
      await saveShapes(local.shapes);
    };
    g.addEventListener('pointerup', drop); g.addEventListener('pointercancel', drop);
  }

  async function change(body) {
    const answer = await act('/api/stage/set', body);
    if (answer) state = answer;
    local.shapes = null; key = ''; window.stageDraw();
    return answer;
  }
  const saveShapes = shapes => change({ shapes: shapes.map(({ id, kind, label, x, y, w, h, main, round: r, height, level, base }) => ({ id, kind, label, x, y, w, h, ...(main ? { main } : {}), ...(r ? { round: r } : {}),
    ...(typeof height === 'number' ? { height } : {}), ...(typeof level === 'number' ? { level } : {}), ...(typeof base === 'number' ? { base } : {}) })) });

  async function upload(body, query) {
    result.textContent = 'Sending…';
    try {
      const r = await fetch(`/api/stage/set/background?${new URLSearchParams(query)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': csrf }, body });
      const d = await r.json();
      if (!r.ok) throw Error(d.detail || `HTTP ${r.status}`);
      state = d; result.textContent = ''; key = ''; window.stageDraw(); return d;
    } catch (error) { concert.fail(error); return null; }
  }

  // -- the panel ------------------------------------------------------------------------------------------------
  const section = (title, intro) => { const box = node('div', undefined, 'part'); box.append(node('h3', title)); if (intro) box.append(node('p', intro, 'quiet')); return box; };
  const labelled = (text, input) => { const l = node('label', text); l.append(input); return l; };
  function input(type, value, attributes = {}) { const e = document.createElement('input'); e.type = type; if (value !== undefined) e.value = value; for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, v); return e; }
  function choice(options, value) { const s = document.createElement('select'); for (const [v, t] of options) { const o = node('option', t); o.value = v; s.append(o); } if (value !== undefined) s.value = value; return s; }
  // What is being asked for on the map, in the line above it (room.js leaves it there while it is being asked).
  function say(text) { window.setAsking = text; const line = document.querySelector('#roomhint'); if (line && text) line.textContent = text; }
  // Asks for points on the map, one press each; `done` is given them.
  function pick(count, asking, done) {
    const marks = [];
    picking = { marks, then: spot => { marks.push(spot); if (marks.length === count) { picking = null; say(''); done(marks); } else say(asking(marks.length)); draw(); } };
    say(asking(0)); draw(); document.querySelector('#room')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  function panelDraw() {
    const s = set(), L = layout();
    const wanted = JSON.stringify([s?.mode, L && { ...L, cameras: undefined }, Object.keys(s?.targets || {}), state.cameras.map(c => [c.id, c.name]), (s?.measured || []).map(m => [m.camera, m.at]), (s?.scanned || []).map(m => [m.camera, m.at, m.layout, m.scale, m.kept]), Object.values(scanChoices).map(({ tape, note, ...c }) => c), s?.photo?.why_not, s?.photo?.held?.version, one.marking, one.marks.length]);
    if (wanted === key && panel.childElementCount) return;
    key = wanted; panel.replaceChildren();
    panel.append(node('h2', `The set, for ${s.mode_name}`));
    panel.append(node('p', L ? `${L.background ? { photos: `A map made from ${L.background.photos || 1} photo${(L.background.photos || 1) > 1 ? 's' : ''} of the set`, pdf: `A floor plan (page ${L.background.page} of ${L.background.pages})`, image: 'A floor plan picture' }[L.background.from] : 'Shapes on a plain floor'}${L.width_m ? `, ${L.width_m < 10 ? L.width_m.toFixed(1) : Math.round(L.width_m)} m across` : ', not to scale yet'}. Cameras placed here are this kind of event’s own.`
      : 'The plain stage. Give this kind of event a set of its own: a map from photos, a floor plan, or a template to change.', 'quiet'));
    for (const scan of s.scanned || []) panel.append(scannedPart(scan));
    panel.append(onePhotoPart(), photosPart());
    panel.append(planPart(), templatePart());
    if (L) panel.append(shapesPart(), scalePart(), targetsPart(), removePart());
  }

  // A phone's walk round the set (Scan the set in the camera app; setscan.py), compiled by the manager into a set
  // layout: offered here with how sure each piece is, the pictures it took with each piece marked on them, and the
  // operator's own choices (the main area, each piece's kind and label, pieces left out) laid over it before Use this.
  // Nothing is saved until then. Show it puts it dashed on the room map and in the 3D view.
  const scanChoices = {};
  function scanChosen(scan) {
    const c = scanChoices[scan.camera] || (scanChoices[scan.camera] = { main: null, kinds: {}, labels: {}, dropped: [], tape: {}, note: '' });
    const main = c.main || scan.layout.shapes.find(s => s.main)?.id;
    // A piece in parts (an L-shaped counter) is chosen by its first part: the choice is its other parts' too.
    const of = s => s.part_of || s.id;
    return { c, layout: { ...scan.layout, shapes: scan.layout.shapes.filter(s => !c.dropped.includes(of(s))).map(s => ({ ...s, kind: c.kinds[of(s)] || s.kind, label: c.labels[of(s)] || s.label, main: s.id === main })) } };
  }
  // The room fused from the scan's depth pictures (setfuse.py), coloured from its pictures: fetched once for each size
  // it is shown at, and drawn as points in the 3D view under the proposal.
  const clouds = {};
  function scanShown(scan) {
    const shown = window.setProposal?.camera === scan.camera;
    const key = `${scan.camera} ${scan.at} ${scan.scale?.factor || 1}`;
    window.setProposal = shown ? { camera: scan.camera, layout: scanChosen(scan).layout, lines: scan.lines, corners: scan.corners, path: scan.path, cloud: clouds[key]?.points } : window.setProposal;
    draw(); window.roomDraw?.(); window.set3dDraw?.();
    if (shown && scan.points_from === 'fused' && !clouds[key]) {
      clouds[key] = { points: null };
      fetch(`/api/stage/set/scanned/${encodeURIComponent(scan.camera)}/cloud`).then(r => r.ok ? r.json() : null).then(d => {
        clouds[key] = { points: d?.points || null };
        if (window.setProposal?.camera === scan.camera) { window.setProposal.cloud = clouds[key].points; window.set3dDraw?.(); }
      }).catch(() => {});
    }
  }
  function scannedPart(scan) {
    const when = new Date(scan.at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), L = scan.layout;
    const walls = Object.values(scan.walls).filter(Boolean).length, { c } = scanChosen(scan);
    const box = section(`Scanned by ${scan.name}`, `Walked round at ${when}: a room ${L.width_m} by ${+(L.width_m * L.depth).toFixed(1)} m, ${walls} of 4 walls found${L.ceiling ? `, the ceiling ${L.ceiling} m up` : ''}, ${L.shapes.length} piece${L.shapes.length === 1 ? '' : 's'} of set, from ${scan.planes} planes and ${scan.points} points (${scan.points_from === 'fused' ? `${scan.depth_frames} depth pictures fused into one room: shown in the 3D view` : scan.points_from === 'depth' ? 'the phone’s depth' : 'ARCore’s own points: this phone gives no depth'}). ${scan.sure_words.replace(/^./, a => a.toUpperCase())}. Choose the main area and put the names right, then Use this: until then nothing is saved.`);
    box.dataset.scan = scan.camera;
    scan.notes.forEach(text => box.append(node('p', text, 'recording-warning')));
    const list = node('div', undefined, 'shapes');
    const kinds = Object.entries(set().kinds);
    for (const shape of L.shapes.filter(s => !s.part_of)) {
      const piece = scan.pieces.find(p => p.id === shape.id) || {}, row = node('div', undefined, 'row'), out = c.dropped.includes(shape.id);
      const main = input('radio', undefined, { name: `scan-main-${scan.camera}` }); main.checked = (c.main || L.shapes.find(s => s.main)?.id) === shape.id; main.disabled = out;
      main.onchange = () => { c.main = shape.id; key = ''; scanShown(scan); panelDraw(); };
      const kind = choice(kinds, c.kinds[shape.id] || shape.kind); kind.onchange = () => { c.kinds[shape.id] = kind.value; scanShown(scan); };
      const label = input('text', c.labels[shape.id] || shape.label, { maxlength: 40, 'aria-label': 'Its name' }); label.onchange = () => { c.labels[shape.id] = label.value; scanShown(scan); key = ''; panelDraw(); };
      const keep = input('checkbox'); keep.checked = !out;
      keep.onchange = () => { c.dropped = keep.checked ? c.dropped.filter(id => id !== shape.id) : [...c.dropped, shape.id]; key = ''; scanShown(scan); panelDraw(); };
      row.append(labelled('Main ', main), kind, label, node('span', `${+shape.height.toFixed(2)} m up, ${Math.round(shape.w * L.width_m * 10) / 10} by ${Math.round(shape.h * L.width_m * L.depth * 10) / 10} m${piece.parts > 1 ? ` and ${piece.parts - 1} more part${piece.parts > 2 ? 's' : ''} (an L or a cut-out)` : ''}: ${piece.sure_words || ''}${piece.from === 'points' ? ' (from points: no plane was found on it)' : ''}${piece.on ? ', standing on another' : ''}`, 'quiet'), labelled(' Keep ', keep));
      list.append(row);
    }
    box.append(list);
    box.append(scanTape(scan, c));
    // The pictures the phone kept, each piece's name where it is seen best.
    if (scan.keyframes_n) {
      const strip = node('div', undefined, 'scan-pictures');
      for (let n = 0; n < scan.keyframes_n; n++) {
        const figure = node('figure', undefined, 'scan-picture'), image = document.createElement('img');
        image.src = `/api/stage/set/scanned/${encodeURIComponent(scan.camera)}/${n}`; image.alt = `Picture ${n + 1} of the walk`; image.loading = 'lazy';
        figure.append(image);
        for (const [id, seen] of Object.entries(scan.seen || {})) {
          if (seen.keyframe !== n) continue;
          const shape = L.shapes.find(s => s.id === id); if (!shape) continue;
          const tag = node('span', c.labels[id] || shape.label, 'scan-tag'); tag.style.left = `${seen.at[0] * 100}%`; tag.style.top = `${seen.at[1] * 100}%`;
          figure.append(tag);
        }
        strip.append(figure);
      }
      box.append(strip);
    }
    const row = node('div', undefined, 'row');
    const shown = window.setProposal?.camera === scan.camera;
    const show = node('button', shown ? 'Hide it on the map' : 'Show it on the map');
    show.onclick = () => { window.setProposal = shown ? null : { camera: scan.camera }; scanShown(scan); key = ''; panelDraw(); if (!shown) document.querySelector('#room')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
    const take = node('button', layout() ? 'Use this in place of the set' : 'Use this'); take.className = 'primary'; take.dataset.k = 'scan-take';
    take.onclick = async () => {
      if (layout() && !await window.concert.sure('Put the scanned set in place of this one? Its shapes, map picture and saved gimbal targets’ places go (the cameras keep theirs; place them again on the new map).', { ok: 'Use the scan' })) return;
      const main = c.main || L.shapes.find(s => s.main)?.id;
      const answer = await act(`/api/stage/set/scanned/${encodeURIComponent(scan.camera)}/use`, { ...(main ? { main } : {}), kinds: c.kinds, labels: c.labels, dropped: c.dropped });
      if (answer) { state = answer; window.setProposal = null; delete scanChoices[scan.camera]; key = ''; window.stageDraw(); }
    };
    const leave = node('button', 'Not this');
    leave.onclick = async () => {
      const r = await fetch(`/api/stage/set/scanned/${encodeURIComponent(scan.camera)}`, { method: 'DELETE', headers: { 'X-CSRF-Token': csrf } }).catch(() => null);
      if (r?.ok) state = await r.json();
      if (window.setProposal?.camera === scan.camera) window.setProposal = null;
      key = ''; window.stageDraw();
    };
    row.append(show, take, leave);
    if (set().scan_names && scan.keyframes_n) {
      const name = node('button', 'Name them from the pictures'); name.title = 'Asks the vision model (Director AI) what each piece is: a stove, a sink, a counter, a drum riser. Not while ' + (window.concert.obsOn() ? 'OBS records.' : 'the programme is recorded.');
      name.onclick = async () => {
        name.disabled = true; name.textContent = 'Asking the vision model…';
        const answer = await act(`/api/stage/set/scanned/${encodeURIComponent(scan.camera)}/names`, {});
        if (answer) { state = answer; key = ''; window.stageDraw(); }
        else { name.disabled = false; name.textContent = 'Name them from the pictures'; }
      };
      row.append(name);
    }
    box.append(row);
    box.append(scanKeep(scan, c));
    return box;
  }

  // Lengths measured with a tape on the set: one sets the scan's size (ARCore's can be a few percent out); more say
  // how true to the room it is, each one's difference from the scale the others make.
  function scanTape(scan, c) {
    const part = node('details', undefined, 'scan-tape'), scale = scan.scale || { factor: 1 };
    part.open = Object.keys(c.tape).length > 0 || scale.factor !== 1;
    part.append(node('summary', scale.factor !== 1 ? `Measured with a tape: its size ×${scale.factor.toFixed(3)}` : 'Measured with a tape (optional): set its size exactly'));
    part.append(node('p', 'Measure one or more of these with a tape and give them in metres, or use a size it is built to (a counter is 36 in high, a range 30 in wide). One sets the scan’s size; more say how true to the room it is. A height is the surest: a piece’s sides come out a few centimetres short of its edges.', 'quiet'));
    const list = node('div', undefined, 'shapes');
    // The size a length is usually built to, by the kind the piece is now (the operator may have made a counter a stove).
    const standardOf = what => {
      const [piece, which] = what.split(':'), shape = scan.layout.shapes.find(s => s.id === piece);
      const kind = shape && (c.kinds[piece] || shape.kind), found = (scan.standards || []).find(([k, w]) => k === kind && w === which);
      return found ? [found[2], found[3]] : null;
    };
    for (const [what, words, metres] of scan.lengths || []) {
      const field = input('number', c.tape[what] ?? '', { min: '0.05', max: '100', step: '0.01', class: 'metres', 'aria-label': `${words}, measured, metres` });
      field.onchange = () => { if (field.value) c.tape[what] = field.value; else delete c.tape[what]; };
      const off = scale.by?.off?.[what];
      const line = node('div', undefined, 'row');
      line.append(labelled(`${words} `, field), node('span', ` m (the scan: ${metres} m${off !== undefined ? `, ${Math.abs(off * 100).toFixed(1)} cm ${off > 0 ? 'long' : 'short'} at this size` : ''})`, 'quiet'));
      const standard = standardOf(what);
      if (standard) {
        const use = node('button', `Use ${standard[0]} m`); use.dataset.k = 'scan-standard'; use.title = `${standard[1]}: if this one is built to it`;
        use.onclick = () => { field.value = standard[0]; c.tape[what] = String(standard[0]); };
        line.append(use, node('span', ` ${standard[1]}`, 'quiet'));
      }
      list.append(line);
    }
    part.append(list);
    const row = node('div', undefined, 'row'), result = node('span', '', 'quiet');
    const go = node('button', 'Set its size'); go.dataset.k = 'scan-measured';
    go.onclick = async () => {
      const tape = Object.fromEntries(Object.entries(c.tape).map(([k, v]) => [k, Number(v)]).filter(([, v]) => v > 0));
      if (!Object.keys(tape).length) { result.textContent = 'Give at least one length.'; return; }
      const answer = await act(`/api/stage/set/scanned/${encodeURIComponent(scan.camera)}/measured`, { tape });
      if (answer) { state = answer; key = ''; window.stageDraw(); if (window.setProposal?.camera === scan.camera) scanShown((answer.room?.set?.scanned || []).find(s => s.camera === scan.camera) || scan); }
    };
    row.append(go);
    if (scale.factor !== 1) {
      const back = node('button', 'ARCore’s own size');
      back.onclick = async () => { c.tape = {}; const answer = await act(`/api/stage/set/scanned/${encodeURIComponent(scan.camera)}/measured`, { tape: {} }); if (answer) { state = answer; key = ''; window.stageDraw(); } };
      row.append(back);
      if (scale.by?.worst !== undefined && Object.keys(scale.by.tape || {}).length > 1) result.textContent = ` Every length within ${(scale.by.worst * 100).toFixed(1)} cm of the tape at this size.`;
    }
    row.append(result);
    part.append(row);
    return part;
  }

  // A scan kept on this computer (the data folder's scans-kept, never sent anywhere), to tune the compiling against
  // real rooms: as the phone sent it, with the tape lengths above and a note of what is wrong with it.
  function scanKeep(scan, c) {
    const row = node('div', undefined, 'row scan-keep');
    if (scan.kept) { row.append(node('span', `Kept on this computer as ${scan.kept}, for tuning.`, 'quiet')); return row; }
    const note = input('text', c.note, { maxlength: 2000, placeholder: 'What is wrong with it (optional)', 'aria-label': 'A note kept with the scan' });
    note.oninput = () => { c.note = note.value; };
    const keep = node('button', 'Keep this scan for tuning'); keep.dataset.k = 'scan-keep';
    keep.title = 'Keeps the scan as the phone sent it, with its pictures, the tape lengths and your note, in this computer’s data folder: to make the scan more true to real rooms. Never sent anywhere.';
    keep.onclick = async () => { const answer = await act(`/api/stage/set/scanned/${encodeURIComponent(scan.camera)}/keep`, { note: c.note }); if (answer) { state = answer; key = ''; window.stageDraw(); } };
    row.append(note, keep);
    return row;
  }

  // The set from one photo (setphoto.py): a depth model on the manager finds the floor, the raised tops (a stage, a
  // riser, a counter, a table), the ceiling where it is seen and where the camera stood; offered here, saved only when
  // taken. One known size makes it sure of its size: the main area's width, two points on the photo, or a person.
  const one = { marking: null, marks: [], photo: null, version: null, metres: '', why: '' };
  function onePhotoPart() {
    const s = set(), photo = s.photo || {}, held = photo.held;
    const box = section('The set from one photo', 'One photo of the set, from where you can see its floor and what stands on it, and the manager works out the set in 3D: the floor, the stage or counter and their heights, the ceiling if it is in view, and where the camera stood. Give one size you know to be sure of its size. Nothing is kept until you use it.');
    if (photo.why_not) { box.append(node('p', `Not available here: ${photo.why_not}.`, 'quiet')); return box; }
    const row = node('div', undefined, 'row');
    const file = input('file', undefined, { accept: 'image/jpeg,image/png' }), fov = input('number', '', { min: '2', max: '170', step: '1', placeholder: 'auto', 'aria-label': 'Field of view across the photo, degrees', class: 'metres' });
    const make = async query => {
      result.textContent = 'Working out the set…'; one.why = '';
      try {
        const body = query.camera ? undefined : file.files[0];
        if (!query.camera && !body) { result.textContent = 'Choose a photo first.'; return; }
        const r = await fetch(`/api/stage/set/photo?${new URLSearchParams({ ...query, ...(fov.value ? { fov: fov.value } : {}) })}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-CSRF-Token': csrf }, body });
        const d = await r.json();
        if (!r.ok) throw Error(d.detail || `HTTP ${r.status}`);
        state = d; result.textContent = ''; Object.assign(one, { marking: null, marks: [], photo: null, version: null }); key = ''; window.stageDraw();
      } catch (error) { one.why = error.message; result.textContent = ''; key = ''; window.stageDraw(); }
    };
    const go = node('button', 'Make the set'); go.onclick = () => make({});
    row.append(labelled('Photo ', file), labelled(' Field of view ', fov), node('span', '°'), go);
    const online = state.cameras.filter(c => c.online);
    if (online.length) {
      const which = choice(online.map(c => [c.id, `${shows(c)} (${c.name})`])), grab = node('button', 'From what it sees');
      grab.onclick = () => make({ camera: which.value });
      row.append(labelled(' or a camera ', which), grab);
    }
    box.append(row);
    if (one.why) box.append(node('p', one.why, 'warn'));
    if (!held) return box;
    const p = held.proposal, L = p.layout, metres = v => `${v < 10 ? v.toFixed(2) : Math.round(v)} m`;
    const found = L.shapes.map(sh => `${sh.label}${sh.main ? ' (main)' : ''} ${metres(sh.w * L.width_m)} by ${metres(sh.h * L.width_m * L.depth)}${typeof sh.height === 'number' ? `, ${metres(sh.height)} high` : ''}`);
    const cam = p.camera, by = held.camera ? state.cameras.find(c => c.id === held.camera) : null;
    box.append(node('p', `Found: ${found.length ? found.join('; ') : 'the floor only'}. The set ${metres(L.width_m)} across${L.ceiling ? `, its ceiling ${metres(L.ceiling)} up` : ''}. ${by ? by.name : 'The photo'} was taken ${metres(cam.height)} up, tilted ${Math.abs(cam.tilt)}° ${cam.tilt < 0 ? 'down' : 'up'}, seeing ${cam.fov}° across (from ${held.fov_from}).`, 'step'));
    box.append(node('p', `Its size: ${p.scale.words}. How sure: ${p.sure_words} (${Math.round(p.sure * 100)}%).`, p.sure >= 0.6 ? 'quiet' : 'warn'));
    for (const note of p.notes) box.append(node('p', note, 'quiet'));
    // The photo, to mark a known size on, and the map it makes.
    const pictures = node('div', undefined, 'set-photo-pictures');
    if (one.version !== held.version || !one.photo) {
      one.version = held.version; one.photo = null;
      fetch(`/api/stage/set/photo/photo.jpg?v=${held.version}`).then(r => r.ok ? r.blob() : null).then(b => b && read(b, 'the photo')).then(ph => { if (ph && one.version === held.version) { one.photo = ph; key = ''; window.stageDraw(); } }).catch(() => {});
    }
    if (one.photo) {
      const asking = { points: ['the first of two points a known distance apart', 'the second point'], person: ['where the person’s feet are on the floor', 'the top of their head'] }[one.marking];
      if (asking) box.append(node('p', `On the photo, press ${asking[one.marks.length]}.`, 'step'));
      pictures.append(marker({ canvas: one.photo.canvas, points: one.marks }, one.marking && one.marks.length < 2 ? (x, y) => { one.marks.push([x, y]); key = ''; window.stageDraw(); } : null));
    }
    const map = document.createElement('img'); map.src = `/api/stage/set/photo/map.jpg?v=${held.version}`; map.alt = 'The photo straightened onto the floor'; map.className = 'set-photo-map';
    pictures.append(map); box.append(pictures);
    // One known size.
    const sizes = node('div', undefined, 'row'), kind = choice([['width', 'The main area’s width'], ['points', 'Two points on the photo'], ['person', 'A person in the photo']], one.marking || 'width');
    const value = input('number', one.metres || (kind.value === 'person' ? '1.7' : ''), { min: '0.05', max: '200', step: '0.01', 'aria-label': 'Metres', class: 'metres' });
    value.oninput = () => { one.metres = value.value; };
    kind.onchange = () => { one.marking = kind.value === 'width' ? null : kind.value; one.marks = []; one.metres = kind.value === 'person' ? '1.7' : ''; key = ''; window.stageDraw(); };
    const apply = node('button', 'Size it');
    apply.onclick = async () => {
      const m = Number(value.value), photoSize = one.photo ? [one.photo.canvas.width, one.photo.canvas.height] : null;
      const share = ([x, y]) => [Math.round(x / photoSize[0] * 10000) / 10000, Math.round(y / photoSize[1] * 10000) / 10000];
      let known = null;
      if (kind.value === 'width') known = { width_m: m };
      else if (one.marks.length < 2 || !photoSize) { result.textContent = 'Mark the two places on the photo first.'; return; }
      else if (kind.value === 'points') known = { points: { a: share(one.marks[0]), b: share(one.marks[1]), metres: m } };
      else known = { person: { feet: share(one.marks[0]), head: share(one.marks[1]), metres: m || 1.7 } };
      if (!(m > 0) && kind.value !== 'person') { result.textContent = 'Give the size in metres.'; return; }
      const answer = await act('/api/stage/set/photo/size', { known });
      if (answer) { state = answer; one.marks = []; key = ''; window.stageDraw(); }
    };
    const again = node('button', 'Mark again'); again.hidden = kind.value === 'width'; again.onclick = () => { one.marks = []; one.marking = kind.value; key = ''; window.stageDraw(); };
    if (kind.value !== 'width' && !one.marking) one.marking = kind.value;
    sizes.append(labelled('Known size: ', kind), value, node('span', 'm'), apply, again);
    if (p.scale.by !== 'model') { const off = node('button', 'The model’s own size'); off.onclick = async () => { const a = await act('/api/stage/set/photo/size', { known: null }); if (a) { state = a; key = ''; window.stageDraw(); } }; sizes.append(off); }
    box.append(sizes);
    const decide = node('div', undefined, 'row'), use = node('button', 'Use this set'), aside = node('button', 'Set it aside');
    use.className = 'primary';
    use.onclick = async () => {
      if (layout() && !await window.concert.sure(`Replace this set’s shapes and map with the one from the photo? ${by ? `${by.name} is placed where the photo was taken from. ` : ''}Other cameras keep their places on the page: move them to where they stand on the new map, or find each from its picture.`, { ok: 'Use it' })) return;
      const answer = await act('/api/stage/set/photo/accept', { version: held.version });
      if (answer) { state = answer; Object.assign(one, { marking: null, marks: [], photo: null, version: null }); key = ''; window.stageDraw(); result.textContent = 'The set from the photo is in use: drag a shape to correct it, and put the other cameras where they stand on it (Find it on the map matches a camera’s picture against this map).'; }
    };
    aside.onclick = async () => { const r = await fetch('/api/stage/set/photo', { method: 'DELETE', headers: { 'X-CSRF-Token': csrf } }); if (r.ok) { state = await r.json(); key = ''; window.stageDraw(); } };
    decide.append(use, aside); box.append(decide);
    return box;
  }

  // Photos: the way most sets will be mapped. Built once and kept, so marking points survives the page's refreshes.
  let photosBox = null;
  function photosPart() {
    if (photosBox) { photosDraw(); return photosBox; }
    photosBox = section('Map from photos', 'Take a photo or two of the set from where you can see its floor: a phone is fine, or use what a camera here sees now. Mark four points on the floor in each, and the photos are straightened into a map from above. The photos stay in this browser: only the map is kept.');
    photosBox.append(node('div', undefined, 'photo-work'));
    photosDraw(); return photosBox;
  }
  function photosDraw() {
    const work = photosBox.querySelector('.photo-work'); work.replaceChildren();
    const first = photos.list[0], current = photos.marking !== null ? photos.list[photos.marking] : null;
    // Where photos come from.
    const adding = node('div', undefined, 'row');
    const files = input('file', undefined, { accept: 'image/jpeg,image/png,image/heic,image/webp', multiple: '' });
    files.onchange = async () => {
      for (const file of files.files) {
        try { photos.list.push(await read(file, file.name)); } catch (error) { photos.why = `${file.name}: this browser cannot read that picture.`; }
      }
      if (photos.marking === null) photos.marking = photos.list.findIndex(p => !p.toWorld);
      if (photos.marking < 0) photos.marking = null;
      photosDraw();
    };
    adding.append(labelled(photos.list.length ? 'Add photos ' : 'Photos of the set ', files));
    const online = state.cameras.filter(c => c.online);
    if (online.length) {
      const which = choice(online.map(c => [c.id, `${shows(c)} (${c.name})`])), grab = node('button', 'Use what it sees');
      grab.onclick = async () => {
        grab.disabled = true;
        try {
          const r = await fetch(`/api/stage/set/grab/${encodeURIComponent(which.value)}`);
          if (!r.ok) throw Error((await r.json()).detail);
          photos.list.push(await read(await r.blob(), `${online.find(c => c.id === which.value).name} now`));
          if (photos.marking === null) photos.marking = photos.list.length - 1;
          photos.why = '';
        } catch (error) { photos.why = error.message; }
        photosDraw();
      };
      adding.append(labelled('or a camera ', which), grab);
    }
    work.append(adding);
    // Measured on a phone (Measure the set in the camera app): ready to use, no points to mark.
    for (const measured of set()?.measured || []) {
      const row = node('div', undefined, 'row'), take = node('button', `Use ${measured.photos.length === 1 ? 'it' : `these ${measured.photos.length}`}`);
      const when = new Date(measured.at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      take.className = 'primary';
      take.onclick = async () => {
        if (photos.list.length && !await concert.sure('Put the measured photos in place of the photos being mapped here?')) return;
        take.disabled = true;
        try { await useMeasured(measured); } catch (error) { photos.why = error.message; }
        photosDraw();
      };
      // Marked on a raised top (a counter's, with its floor corners hidden): the map is straightened at that height.
      // Measured while another kind of event was chosen: perhaps for that one's set.
      if (measured.mode && measured.mode !== set().mode) work.append(node('p', `${measured.name} measured these while the event was ${set().mode_names?.[measured.mode] || measured.mode}: this is the set for ${set().mode_name}. If they are of the other set, switch the event to it first.`, 'warn'));
      const up = measured.level >= 0.08 ? ` Its four points were marked ${measured.level.toFixed(2)} m above the floor (a counter’s or a stage’s top): the map is straightened at that height, and what stands on the floor leans in towards the camera.` : '';
      row.append(node('span', `${measured.name} measured the set at ${when}: ${measured.photos.length} photo${measured.photos.length > 1 ? 's' : ''}, already to scale.${up} `), take);
      work.append(row);
    }
    if (photos.why) work.append(node('p', photos.why, 'warn'));
    if (!photos.list.length) {
      work.append(node('p', 'Best: a photo from high up and well back, with the whole floor of the set in it. Four points on the floor of something whose size you know: the corners of a rug or a run of floor tiles, tape marks put down for it, the foot of a riser or counter. Not a table top: everything off the floor’s level leans away in the map.', 'quiet'));
      return;
    }
    if (current) {
      const isFirst = current === first;
      const steps = isFirst ? ['the far left corner', 'the far right corner', 'the near right corner', 'the near left corner'] : ['a first point', 'a second', 'a third', 'a fourth'];
      work.append(node('p', current.points.length < 4 ? `${current.name}: press ${steps[current.points.length]}${isFirst ? ' of what you know the size of, on the floor' : ', on the floor and on the map so far, going round in order'}.` : `${current.name}: four points marked.`, 'step'));
      work.append(marker(current, (x, y) => { if (current.points.length < 4) { current.points.push([x, y]); photosDraw(); } }));
      const row = node('div', undefined, 'row');
      const undo = node('button', 'Undo a point'); undo.disabled = !current.points.length; undo.onclick = () => { current.points.pop(); photos.mapping = []; photosDraw(); };
      const skip = node('button', 'Leave this photo out'); skip.onclick = () => { photos.list.splice(photos.marking, 1); next(); photosDraw(); };
      row.append(undo, skip); work.append(row);
      if (isFirst && current.points.length === 4) {
        const w = input('number', photos.reference.w, { min: '0.1', max: '100', step: '0.01', 'aria-label': 'Width in metres, far left to far right' });
        const d = input('number', photos.reference.d, { min: '0.1', max: '100', step: '0.01', 'aria-label': 'Depth in metres, far to near' });
        w.oninput = () => { photos.reference.w = w.value; }; d.oninput = () => { photos.reference.d = d.value; };
        const go = node('button', 'Straighten'); go.className = 'primary';
        go.onclick = () => { photos.why = straighten(current); if (!photos.why) { photos.made = make(); next(); } photosDraw(); };
        const size = node('div', undefined, 'row'); size.append(labelled('Its width ', w), node('span', 'm'), labelled(' by depth ', d), node('span', 'm'), go);
        work.append(size);
      }
      if (!isFirst && current.points.length === 4 && photos.made) {
        work.append(node('p', `Now the same four points on the map, in the same order (${photos.mapping.length} of 4).`, 'step'));
        if (photos.mapping.length === 4) {
          photos.why = join(current, photos.mapping); photos.mapping = [];
          if (!photos.why) { photos.made = make(); next(); }
          setTimeout(photosDraw); return;
        }
      }
    }
    if (photos.made) {
      const made = photos.made;
      work.append(node('p', `The map so far: ${made.width.toFixed(1)} by ${made.depth.toFixed(1)} m, from ${made.photos} photo${made.photos > 1 ? 's' : ''}. The yellow outline is ${photos.reference.quad ? 'the four points marked on the phone' : 'your reference: check it lies on what you marked'}.`, 'quiet'));
      const joining = current && current !== photos.list[0] && current.points.length === 4;
      // Trimming: two opposite corners of the part to keep, pressed on the map.
      const cutting = photos.cutting && !joining;
      if (cutting) work.append(node('p', `Press ${photos.trimming.length ? 'the opposite corner' : 'one corner'} of the part of the map to keep.`, 'step'));
      const pressed = joining ? (x, y) => { photos.mapping.push([x, y]); photosDraw(); }
        : cutting ? (x, y) => {
          photos.trimming.push([made.x0 + x / made.perMetre, made.y0 + y / made.perMetre]);
          if (photos.trimming.length === 2) {
            const [[a, b], [c, d]] = photos.trimming;
            if (Math.abs(c - a) > 0.5 && Math.abs(d - b) > 0.5) photos.bounds = { x0: Math.min(a, c), y0: Math.min(b, d), x1: Math.max(a, c), y1: Math.max(b, d) };
            photos.trimming = []; photos.cutting = false; photos.made = make();
          }
          photosDraw();
        } : null;
      work.append(marker({ canvas: made.canvas, points: joining ? photos.mapping : cutting ? photos.trimming.map(([X, Y]) => [(X - made.x0) * made.perMetre, (Y - made.y0) * made.perMetre]) : [] }, pressed));
      const row = node('div', undefined, 'row');
      const use = node('button', 'Use this map for the set'); use.className = 'primary';
      use.onclick = async () => {
        use.disabled = true;
        const blob = await new Promise(done => made.canvas.toBlob(done, 'image/jpeg', 0.9));
        const d = await upload(blob, { kind: 'photos', width_m: made.width.toFixed(3), photos: made.photos, depth: (made.canvas.height / made.canvas.width).toFixed(4) });
        if (d && !layout()?.shapes?.length) result.textContent = 'Map kept. Add shapes over it below (the counter, the stove, the table) to name what is where: the main one is where the shots are.';
        use.disabled = false;
      };
      const trim = node('button', photos.trimming.length ? `Trimming: ${photos.trimming.length} of 2 corners` : 'Trim to a box');
      trim.onclick = () => { photos.trimming = []; photos.cutting = true; photosDraw(); };
      const whole = node('button', 'Untrim'); whole.hidden = !photos.bounds; whole.onclick = () => { photos.bounds = null; photos.made = make(); photosDraw(); };
      const again = node('button', 'Start again'); again.onclick = () => { Object.assign(photos, { list: [], marking: null, mapping: [], made: null, why: '', bounds: null, trimming: [], cutting: false }); photosDraw(); };
      row.append(use, trim, whole, again); work.append(row);
    }
  }
  window.setPhotos = photos;                              // the photos being mapped, to look at from the browser's console
  function next() { const n = photos.list.findIndex(p => !p.toWorld); photos.marking = n < 0 ? null : n; }

  // A picture with its points drawn on it, pressed to add one.
  function marker(item, onPress) {
    const holder = node('div', undefined, 'marker'), canvas = document.createElement('canvas');
    canvas.width = item.canvas.width; canvas.height = item.canvas.height;
    const c = canvas.getContext('2d'); c.drawImage(item.canvas, 0, 0);
    const r = Math.max(6, canvas.width / 120);
    c.lineWidth = r / 2.5; c.strokeStyle = '#ffd166'; c.fillStyle = '#ffd166'; c.font = `bold ${r * 2.2}px system-ui`;
    if (item.points.length > 1) { c.beginPath(); item.points.forEach(([x, y], n) => n ? c.lineTo(x, y) : c.moveTo(x, y)); if (item.points.length === 4) c.closePath(); c.stroke(); }
    item.points.forEach(([x, y], n) => { c.beginPath(); c.arc(x, y, r, 0, 2 * Math.PI); c.fill(); c.fillText(String(n + 1), x + r * 1.4, y - r * 1.4); });
    if (onPress) { canvas.classList.add('pressable'); canvas.onclick = event => { const box = canvas.getBoundingClientRect(); onPress((event.clientX - box.left) * canvas.width / box.width, (event.clientY - box.top) * canvas.height / box.height); }; }
    holder.append(canvas); return holder;
  }

  function planPart() {
    const box = section('Floor plan', `A picture (PNG or JPEG, up to ${set().limits.picture_mb} MB) or a PDF (up to ${set().limits.pdf_mb} MB and ${set().limits.pages} pages; its page is drawn on the manager).`);
    const file = input('file', undefined, { accept: 'image/png,image/jpeg,application/pdf' }), page = input('number', '1', { min: '1', max: String(set().limits.pages), step: '1' });
    const go = node('button', 'Use it');
    go.onclick = async () => {
      const f = file.files[0]; if (!f) { result.textContent = 'Choose a file first.'; return; }
      go.disabled = true;
      const pdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
      // A picture is drawn afresh here first: turned as it was taken, and without what a photo carries besides itself.
      let body = f;
      if (!pdf) { try { const p = await read(f, f.name); body = await new Promise(done => p.canvas.toBlob(done, 'image/png')); } catch (error) { /* sent as it is: checked and cleaned there */ } }
      await upload(body, { kind: pdf ? 'pdf' : 'image', page: page.value || '1' });
      go.disabled = false;
    };
    const row = node('div', undefined, 'row'); row.append(file, labelled('PDF page ', page), go); box.append(row);
    return box;
  }

  function templatePart() {
    const s = set(), box = section('Start from a template', layout() ? 'Starts this set afresh: its shapes and map are replaced (cameras keep their places).' : 'Shapes to move and resize, for each kind of event.');
    const which = choice([...s.templates.map(t => [t.id, `${t.name} (${t.for})`]), ['blank', 'Nothing: a blank floor']], s.templates.some(t => t.id === s.mode) ? s.mode : 'blank');
    const go = node('button', layout() ? 'Start afresh' : 'Use it');
    go.onclick = async () => { if (!layout() || await window.concert.sure('Replace this set’s shapes and map with the template? Cameras keep their places.', { ok: 'Start afresh', danger: true })) change({ use: which.value }); };
    const row = node('div', undefined, 'row'); row.append(which, go); box.append(row);
    return box;
  }

  function shapesPart() {
    const s = set(), box = section('Shapes', 'Drag a shape on the room map to move it, its corner to size it. The main one is where the shots are: the Stage map’s buttons stand on it and a gimbal is set on its middle. '
      + 'Heights are in metres above the room’s floor: how high a shape’s top is (a lighting bar: where it hangs), and, where it is not its top, the level someone standing in it stands on. Performers on a stage or a riser stand at its height, and gimbals are tilted to them there. A phone’s Measure the set shows the height of a raised floor it is aimed at.');
    const list = node('div', undefined, 'shapes');
    shapesNow().forEach(shape => {
      const row = node('div', undefined, 'row'); row.classList.toggle('chosen', chosenShape === shape.id);
      const kind = choice(Object.entries(s.kinds), shape.kind), label = input('text', shape.label, { maxlength: '40', 'aria-label': 'Name' });
      const main = input('radio', undefined, { name: 'main-shape', 'aria-label': 'The main area' }); main.checked = !!shape.main;
      const roundIt = input('checkbox', undefined, { 'aria-label': 'Round' }); roundIt.checked = !!shape.round;
      const gone = node('button', '✕'); gone.setAttribute('aria-label', `Remove ${shape.label}`);
      const metresIn = (value, what, low) => { const e = input('number', value ?? '', { min: String(low), max: '30', step: '0.05', placeholder: '–', 'aria-label': `${what} of ${shape.label}, metres`, class: 'metres' }); return e; };
      const tall = metresIn(shape.height, shape.kind === 'truss' ? 'Hanging height' : 'Height', 0.01), stood = metresIn(shape.level, 'Level stood on', 0);
      const save = changed => saveShapes(shapesNow().map(o => o.id === shape.id ? { ...o, ...changed } : changed.main ? { ...o, main: false } : o));
      const metresSaved = (field, e, low) => () => {
        if (e.value === '') { const { [field]: _, ...rest } = shape; saveShapes(shapesNow().map(o => o.id === shape.id ? rest : o)); return; }
        const v = Number(e.value);
        if (v >= low && v <= 30) save({ [field]: Math.round(v * 100) / 100 }); else result.textContent = `A ${field} is ${low} to 30 metres above the room’s floor.`;
      };
      tall.onchange = metresSaved('height', tall, 0.01); stood.onchange = metresSaved('level', stood, 0);
      kind.onchange = () => save({ kind: kind.value }); label.onchange = () => save({ label: label.value || s.kinds[kind.value] });
      main.onchange = () => save({ main: true }); roundIt.onchange = () => save({ round: roundIt.checked });
      gone.onclick = () => saveShapes(shapesNow().filter(o => o.id !== shape.id));
      const m = node('label', 'Main'); m.prepend(main); const ro = node('label', 'Round'); ro.prepend(roundIt);
      row.append(kind, label, m, ro, labelled(shape.kind === 'truss' ? 'Hangs at ' : 'Height ', tall), ...(shape.kind === 'truss' ? [] : [labelled('Stood on at ', stood)]), gone); list.append(row);
    });
    box.append(list);
    const kind = choice(Object.entries(s.kinds), 'zone'), add = node('button', 'Add a shape');
    add.disabled = shapesNow().length >= s.limits.shapes;
    add.onclick = () => saveShapes([...shapesNow(), { id: Math.random().toString(36).slice(2, 8), kind: kind.value, label: s.kinds[kind.value], x: 0.4, y: 0.4, w: 0.2, h: 0.12 }]);
    const row = node('div', undefined, 'row'); row.append(kind, add); box.append(row);
    // The room's ceiling, for the 3D view and for what is above a camera.
    const ceiling = input('number', layout().ceiling ?? '', { min: '1.5', max: '60', step: '0.1', placeholder: '–', 'aria-label': 'Ceiling height, metres', class: 'metres' });
    ceiling.onchange = () => { const v = ceiling.value === '' ? null : Number(ceiling.value); if (v === null || (v >= 1.5 && v <= 60)) change({ ceiling: v }); else result.textContent = 'A ceiling is 1.5 to 60 metres above the floor.'; };
    const up = node('div', undefined, 'row'); up.append(labelled('Ceiling ', ceiling), node('span', 'm above the floor (optional)')); box.append(up);
    return box;
  }

  function scalePart() {
    const L = layout(), box = section('Scale', L.width_m ? `The map is ${L.width_m} m across.` : 'Mark two points on the map a known distance apart, to measure it by.');
    const go = node('button', 'Mark two points'), metres = input('number', '', { min: '0.05', max: '1000', step: '0.01', 'aria-label': 'Distance between them in metres' });
    go.onclick = () => pick(2, n => n ? 'Now the second point.' : 'Press the first of two points on the map a known distance apart.', ([a, b]) => {
      const d = Number(metres.value);
      if (!(d > 0)) { result.textContent = 'Give the distance between them in metres first, then mark them.'; return; }
      change({ scale: { a: [round(a.x), round(a.y)], b: [round(b.x), round(b.y)], metres: d } });
    });
    const row = node('div', undefined, 'row'); row.append(labelled('Distance ', metres), node('span', 'm'), go);
    if (L.width_m) { const off = node('button', 'Not to scale'); off.onclick = () => change({ width_m: null }); row.append(off); }
    box.append(row); return box;
  }

  function targetsPart() {
    const s = set(), box = section('Gimbal targets', 'Where each saved target (“show the pot”) is on the set.');
    const ids = Object.keys(s.targets);
    if (!ids.length) { box.append(node('p', 'None saved for this kind of event: save one from a gimbal camera’s card.', 'quiet')); return box; }
    ids.forEach(id => {
      const about = s.targets[id], camera = state.cameras.find(c => c.id === about.camera), placed = layout().targets?.[id];
      const row = node('div', undefined, 'row'); row.append(node('span', `${about.name} (${camera ? camera.name : 'camera'})`));
      const put = node('button', placed ? 'Move it' : 'Put it on the map');
      put.onclick = () => pick(1, () => `Press where ${about.name} is on the map.`, ([at]) => change({ targets: { [id]: { x: round(at.x), y: round(at.y) } } }));
      row.append(put);
      if (placed) { const off = node('button', 'Take it off'); off.onclick = () => change({ targets: { [id]: null } }); row.append(off); }
      box.append(row);
    });
    return box;
  }

  function removePart() {
    const box = section('Back to the plain stage', 'Takes this kind of event’s set away; the room map is the plain stage again, with the cameras where it had them.');
    const go = node('button', 'Remove this set'); go.onclick = async () => { if (await window.concert.sure('Remove this set? Its shapes and where its cameras stand go; its map picture stays on the manager, to use again.', { ok: 'Remove', danger: true })) change({ remove: true }); };
    box.append(go); return box;
  }

  window.setDraw = () => {
    const open = !!panel && !!set();
    if (panel) panel.hidden = !open;
    if (open) panelDraw(); else if (picking) { picking = null; say(''); }
    if (!held) draw();
  };
})();
