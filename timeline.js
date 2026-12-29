'use strict';
// A timeline for any page that edits a show: rows of blocks (shots, clips, marks) and of sound, a ruler, a playhead, zoom. It
// knows nothing of where they come from: the page gives it what to draw and is told what was pressed or dragged. Used by the
// editor of social cuts (socialcut.js) and the review of imported shows (importedreview.js).
//
//   const line = concert.timeline({ seek(t), pick(row, item), move(row, at, to) });
//   line.draw({ seconds, begins?, chosen?, rows: [{ key, label, extra?, look?, title?, tall?, movable?, takes?, drop?, wave?, step?, items }] });
//   line.at(t, follow)         the playhead; follow: scrolled to when it leaves the view
//   item: { from, to, colours, text, title, state, key }
//
// begins is the first second drawn (0 where not said). In a row, extra is an element beside its name and look, classes for it.
// What can be dragged:
//   row.movable                the cut between two neighbouring blocks: move(row, at, to). `least` seconds are left of each.
//   item.edges                 either edge of the block by itself: edge(row, item, 'start' | 'end', to).
//   item.carry {least, first}  the block, to another place or another row that `takes` it, or an edge to trim it, no shorter
//                              than least, no earlier than first: carry(row, item, { row, from, to, edge }).
//   stretch(a, b) given        across the rows, to choose a stretch (drawn while model.chosen has it). A press is then told
//                              as pick(row, item or null, t), and only the ruler moves the playhead as it is dragged.
//   row.drop(event, t)         something dragged from elsewhere on the page and dropped on the row.
// rest(t, x) is told where the pointer rests, rest(null) when it leaves.
(() => {
  const ZOOMS = [1, 2, 4, 8, 16, 32, 64, 128], EDGE = 5, ROOM = 24, DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
  const el = (tag, name, text) => { const e = document.createElement(tag); if (name) e.className = name; if (text) e.textContent = text; return e; };
  const clock = s => { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
  function timeline({ seek = () => {}, pick = () => {}, move = () => {}, edge = () => {}, carry = () => {}, stretch = null, rest = null, least = 1 } = {}) {
    const root = el('div', 'tl'), tools = el('div', 'tl-tools'), frame = el('div', 'tl-frame'), names = el('div', 'tl-names'), scroll = el('div', 'tl-scroll'), body = el('div', 'tl-body');
    const head = el('div', 'tl-head'), marked = el('div', 'tl-marked'), where = el('span', 'tl-where');
    const out = el('button', '', '−'), closer = el('button', '', '+'), all = el('button', '', 'All');
    let model = { seconds: 1, rows: [] }, zoom = 1, now = 0, drag = null, resting = null;
    for (const [b, title] of [[out, 'Zoom out'], [closer, 'Zoom in'], [all, 'Show all of it']]) { b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); }
    out.onclick = () => zoomed(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)]); closer.onclick = () => zoomed(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)]); all.onclick = () => zoomed(1);
    tools.addEventListener('mousedown', event => { if (event.target.closest('button')) event.preventDefault(); });       // nor do its own take them
    tools.append(out, closer, all, where); scroll.append(body); frame.append(names, scroll); root.append(tools, frame);
    marked.hidden = true;
    const first = () => model.begins || 0, long = () => Math.max(0.1, model.seconds - first()), share = t => (t - first()) / long(), percent = t => `${(share(t) * 100).toFixed(5)}%`;
    const moment = event => { const r = body.getBoundingClientRect(); return Math.min(model.seconds, Math.max(first(), first() + (event.clientX - r.left) / r.width * long())); };
    const wide = seconds => `${(seconds / long() * 100).toFixed(5)}%`;
    function zoomed(value, about = now) {
      const r = scroll.getBoundingClientRect(), stands = share(about) * body.offsetWidth - scroll.scrollLeft, inside = stands >= 0 && stands <= r.width ? stands : r.width / 2;
      zoom = value; body.style.width = `${zoom * 100}%`; ruler(); scroll.scrollLeft = share(about) * body.offsetWidth - inside; waves();
      out.disabled = zoom === 1; closer.disabled = zoom === ZOOMS.at(-1);
    }
    function ruler() {
      const axis = body.querySelector('.tl-axis'); if (!axis) return;
      const across = Math.max(1, body.offsetWidth), every = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200].find(e => e / long() * across >= 62) || 3600, ticks = [];
      for (let t = Math.ceil(first() / every) * every; t <= model.seconds; t += every) { const tick = el('span', 'tl-tick', clock(t)); tick.style.left = percent(t); ticks.push(tick); }
      axis.replaceChildren(...ticks);
    }
    // The sound is drawn for the part in view only: at the closest zoom the whole would be wider than a canvas can be.
    function waves() {
      for (const [n, row] of model.rows.entries()) {
        if (!row.wave) continue;
        const canvas = body.querySelector(`canvas[data-row="${n}"]`); if (!canvas) continue;
        const wide = Math.max(1, scroll.clientWidth), high = canvas.parentElement.clientHeight || 34, dense = window.devicePixelRatio || 1;
        canvas.width = wide * dense; canvas.height = high * dense; canvas.style.width = `${wide}px`; canvas.style.height = `${high}px`; canvas.style.left = `${scroll.scrollLeft}px`;
        const pen = canvas.getContext('2d'); pen.scale(dense, dense); pen.fillStyle = '#4f9d72';
        for (let x = 0; x < wide; x++) {
          const a = Math.floor((first() + (scroll.scrollLeft + x) / body.offsetWidth * long()) / row.step), b = Math.max(a + 1, Math.floor((first() + (scroll.scrollLeft + x + 1) / body.offsetWidth * long()) / row.step));
          let peak = 0; for (let i = a; i < b; i++) peak = Math.max(peak, DIGITS.indexOf(row.wave[i] || '0'));
          const tall = Math.max(1, peak / 35 * (high - 2)); pen.fillRect(x, (high - tall) / 2, 1, tall);
        }
      }
    }
    function draw(next) {
      model = next; names.replaceChildren(el('div', 'tl-name tl-axis-name')); body.replaceChildren(el('div', 'tl-axis'));
      for (const [n, row] of model.rows.entries()) {
        const size = `${row.tall ? ' tall' : ''}${row.look ? ` ${row.look}` : ''}`, track = el('div', `tl-row${size}`), name = el('div', `tl-name${size}`, row.label);
        track.dataset.row = n; track.dataset.key = row.key; if (row.title) track.title = row.title; if (row.extra) name.append(row.extra); if (row.drop) dropped(track, row); names.append(name);
        if (row.wave) { const canvas = el('canvas', ''); canvas.dataset.row = n; track.append(canvas); }
        for (const [i, item] of (row.items || []).entries()) {
          const piece = el('div', `${item.from === item.to ? 'tl-point' : 'tl-item'} ${item.state || ''}`), colours = item.colours || [];
          piece.dataset.item = i; piece.title = item.title || ''; piece.style.left = percent(item.from); if (item.from !== item.to) piece.style.width = wide(item.to - item.from);
          if (colours.length) piece.style.background = colours.length === 1 ? colours[0] : `linear-gradient(${colours.map((c, k) => `${c} ${k / colours.length * 100}% ${(k + 1) / colours.length * 100}%`).join(', ')})`;
          if (item.text) piece.append(el('span', '', item.text));
          track.append(piece);
        }
        body.append(track);
      }
      body.append(marked, head); ruler(); at(now); unmark(); requestAnimationFrame(waves);
    }
    function at(t, follow) {
      now = t; head.style.left = percent(t); where.textContent = `${clock(t)} of ${clock(model.seconds)}`;
      if (!follow) return;
      const x = share(t) * body.offsetWidth;
      if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth - 8) scroll.scrollLeft = x - scroll.clientWidth * (follow === 'centre' ? 0.5 : 0.1);
    }
    // The cut under the pointer, when its row lets it be moved: between two blocks that touch.
    function edgeAt(event) {
      const track = event.target.closest?.('.tl-row'), row = track && model.rows[Number(track.dataset.row)]; if (!row?.movable) return null;
      const r = body.getBoundingClientRect(), x = event.clientX - r.left, near = EDGE / r.width * model.seconds, room = ROOM / r.width * model.seconds, t = x / r.width * model.seconds;
      let best = null;
      for (let i = 0; i + 1 < row.items.length; i++) {
        const cut = row.items[i].to; if (Math.abs(cut - row.items[i + 1].from) > 0.01 || row.items[i].fixed || row.items[i + 1].fixed) continue;
        // Blocks too narrow to press beside their edges are pressed, not moved: zoom in for that.
        if (row.items[i].to - row.items[i].from < room || row.items[i + 1].to - row.items[i + 1].from < room) continue;
        if (Math.abs(cut - t) <= near && (!best || Math.abs(cut - t) < Math.abs(best.at - t))) best = { row, at: cut, low: row.items[i].from + least, high: row.items[i + 1].to - least };
      }
      return best && best.high >= best.low ? best : null;
    }
    // A line where something is being moved to, or a stretch; then back to the one chosen, or none.
    function mark(a, b = a) { marked.hidden = false; marked.classList.toggle('stretch', b > a); marked.style.left = percent(a); marked.style.width = b > a ? wide(b - a) : ''; }
    function unmark() { if (model.chosen) mark(model.chosen.from, model.chosen.to); else marked.hidden = true; }
    const tenth = t => Math.round(t * 10) / 10;
    // What is under the pointer: its row, its block, and which edge of the block it is at, if that edge can be dragged.
    function under(event) {
      const track = event.target.closest?.('.tl-row'), piece = event.target.closest?.('.tl-item, .tl-point'), row = track && model.rows[Number(track.dataset.row)], item = (piece && row?.items[Number(piece.dataset.item)]) || null;
      if (!item || !(item.edges || item.carry)) return { row, item, piece, side: null };
      const r = piece.getBoundingClientRect(); return { row, item, piece, side: event.clientX - r.left < EDGE + 2 ? 'start' : r.right - event.clientX < EDGE + 2 ? 'end' : null };
    }
    function dropped(track, row) {
      track.addEventListener('dragover', event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; track.classList.add('over'); });
      track.addEventListener('dragleave', () => track.classList.remove('over'));
      track.addEventListener('drop', event => { event.preventDefault(); track.classList.remove('over'); row.drop(event, tenth(moment(event))); });
    }
    // A block being carried or trimmed: where it would stand now.
    function carried(event) {
      const t = moment(event), { item, side } = drag, { least: shortest = 0.2, first: earliest = -Infinity } = item.carry;
      if (Math.abs(t - drag.at) > long() / 2000) drag.moved = true;
      if (!side) { const from = Math.max(0, tenth(t - drag.at + item.from)); drag.to = { from, to: from + item.to - item.from }; }
      else if (side === 'start') drag.to = { from: item.from + Math.min(item.to - item.from - shortest, Math.max(earliest - item.from, tenth(t - item.from))), to: item.to };
      else drag.to = { from: item.from, to: item.from + Math.max(shortest, tenth(t - item.from)) };
      if (!side) { const over = document.elementFromPoint(event.clientX, event.clientY)?.closest('.tl-row'), row = over && body.contains(over) && model.rows[Number(over.dataset.row)]; if (row?.takes) drag.onto = row; }
      drag.piece.style.left = percent(drag.to.from); drag.piece.style.width = wide(drag.to.to - drag.to.from);
    }
    const rested = (t, x) => { clearTimeout(resting); if (!rest) return; if (t === null) rest(null); else resting = setTimeout(() => { if (!drag && root.isConnected) rest(t, x); }, 300); };
    body.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      // A button pressed before keeps the keys otherwise: Space would press it again, not play.
      if (document.activeElement?.matches('button')) document.activeElement.blur();
      event.preventDefault(); rested(null); try { body.setPointerCapture(event.pointerId); } catch (error) { /* a pointer the page did not see begin */ }
      const cut = edgeAt(event), t = moment(event), { row, item, piece, side } = under(event);
      if (cut) { drag = { ...cut, kind: 'cut', to: cut.at }; mark(cut.at); return; }
      if (item?.carry) { drag = { kind: 'carry', row, onto: row, item, piece, side, at: t, moved: false }; return; }
      if (side) { drag = { kind: 'edge', row, item, side, to: side === 'start' ? item.from : item.to }; mark(drag.to); return; }
      if (stretch && row) { drag = { kind: 'stretch', row, item, at: t, to: t }; return; }
      drag = { kind: 'seek' }; seek(t);
      if (item) pick(row, item, t);
    });
    body.addEventListener('pointermove', event => {
      if (!drag) {
        const { row, item, side } = under(event);
        body.style.cursor = edgeAt(event) || side ? 'ew-resize' : item?.carry ? 'grab' : '';
        if (row) rested(moment(event), event.clientX); else rested(null);
        return;
      }
      if (drag.kind === 'seek') { seek(moment(event)); return; }
      if (drag.kind === 'carry') { carried(event); return; }
      if (drag.kind === 'stretch') { drag.to = moment(event); mark(Math.min(drag.at, drag.to), Math.max(drag.at, drag.to)); return; }
      drag.to = drag.kind === 'edge' ? moment(event) : Math.min(drag.high, Math.max(drag.low, Math.round(moment(event) * 30) / 30));
      mark(drag.to); where.textContent = `Cut to ${clock(drag.to)}`;
    });
    // Let go of; or, not kept, everything as it was (the pointer was taken away).
    const over = keep => {
      const was = drag; drag = null; if (!was) return;
      unmark(); at(now);
      if (was.kind === 'carry' && !(keep && was.moved)) { was.piece.style.left = percent(was.item.from); was.piece.style.width = wide(was.item.to - was.item.from); }
      if (!keep) return;
      if (was.kind === 'cut') { if (Math.abs(was.to - was.at) >= 0.03) move(was.row, was.at, was.to); else seek(was.at + 0.001); }
      else if (was.kind === 'edge') edge(was.row, was.item, was.side, tenth(was.to));
      else if (was.kind === 'carry') { if (was.moved) carry(was.row, was.item, { row: was.onto, ...was.to, edge: was.side }); else pick(was.row, was.item, was.at); }
      else if (was.kind === 'stretch') {
        const a = Math.min(was.at, was.to), b = Math.max(was.at, was.to);
        if (b - a < long() / (300 * zoom)) pick(was.row, was.item, a); else stretch(tenth(a), tenth(b));
      }
    };
    body.addEventListener('pointerup', () => over(true)); body.addEventListener('pointercancel', () => over(false)); body.addEventListener('pointerleave', () => { if (!drag) rested(null); });
    if (stretch) body.classList.add('stretches');
    scroll.addEventListener('scroll', waves, { passive: true });
    scroll.addEventListener('wheel', event => { if (!event.ctrlKey && !event.metaKey) return; event.preventDefault(); const i = ZOOMS.indexOf(zoom) + (event.deltaY < 0 ? 1 : -1); if (ZOOMS[i]) zoomed(ZOOMS[i], moment(event)); }, { passive: false });
    new ResizeObserver(() => { ruler(); waves(); }).observe(scroll);
    zoomed(1);
    return { root, tools, draw, at, zoom: zoomed, clock };
  }
  (window.concert ||= {}).timeline = timeline;
})();
