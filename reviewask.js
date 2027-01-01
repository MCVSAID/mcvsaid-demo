'use strict';
// The questions of a review (importedreview.js), one after another over the whole window, in the order of the show: every camera
// playing, a name on everybody where they stand, and a close picture of each to press. Several may be pressed, each as the camera
// they are pressed on has them: they are shown in one picture where they can be, side by side where one of them is seen much better
// elsewhere (showimport/group.py), or always when that is asked for. Before that it is asked who is who in a few pictures (showimport/who.py),
// so that everybody is known by their look on every camera. What is answered is a draft of the review's; answers about two who play the
// same settle later questions by themselves (showimport/show.py, learnt). A moment of one's own can be put among them, marked in the
// clip or on a strip of the whole show, for what it did not ask about: one shot or one split screen, set by hand. Uses app.js's api(), node(); nav.js's concert.
(() => {
  const PART = 25;                          // seconds of a stretch played at a time
  const make = (tag, name, text = '') => { const e = node(tag, text); if (name) e.className = name; return e; };
  const button = (text, act, name) => { const b = make('button', name, text); b.type = 'button'; b.onclick = act; return b; };

  /** given: { data, clock, fine, moments, rows(), media(kind, params), people(), groups(), answer(question, label, edits, choice), take(ids),
   *  learnt(examples), naming(question, done), fitted(a, b, hand), who(answers, asked), seen(from, to), person({name, across, plays}), leave(), put(make), close() }. */
  concert.askReview = given => {
    const { data, clock } = given, { names: tiles, columns, size } = data.grid, home = tiles[0];
    const order_ = (a, b) => (a.from ?? -1) - (b.from ?? -1), list = [...data.asked.questions, ...given.moments].sort(order_), root = make('section', 'review-ask'); root.setAttribute('aria-label', 'Questions, one after another');
    let index = 0, spot = 0, big = home, chosen = [], apart = false, how = null, added = [], raf = 0, gone = false, asking = 0, told = '', dirty = true, since = 0, where_ = {}, round = null;
    let strip = null, marked_ = null, origin = null;          // the whole show to mark a moment on; where one marked in the clip begins; the question left for it
    const mine = one => one?.ask === 'mine', fine = given.fine, OWN = 'A moment of your own: one picture, or one split screen, for all of it';
    const crops = new Map(), had = new Set();                 // had: the clips asked for ahead
    const q = () => list[index];
    const group = id => given.groups().find(g => g.question === id);
    const all = one => one.stretches || [[one.from, one.to]];
    // What is played of a question: each of its places, in parts.
    const spots = one => one.from === undefined ? [] : all(one).flatMap(([a, b], place) => { const count = Math.max(1, Math.ceil((b - a) / PART - 0.2)), long = (b - a) / count; return Array.from({ length: count }, (_, n) => [a + n * long, Math.min(a + (n + 1) * long, data.seconds), place]); });
    const people = () => [...given.people(), ...added.filter(p => !given.people().some(o => o.name === p.name))];
    // "Ann on Side Camera": Ann as that camera has her. "Ann": as whichever has her best.
    const cameraIn = text => tiles.find(c => text.endsWith(` on ${c}`)) || null, nameIn = text => { const c = cameraIn(text); return c && !people().some(p => p.name === text) ? text.slice(0, -c.length - 4) : text; };
    const clipOf = ([a, b]) => given.media('clip', { start: a.toFixed(2), end: b.toFixed(2) });

    const head = make('header', 'ask-head'), count = make('span', 'ask-count'), bar = make('div', 'ask-bar'), words = make('div', 'ask-words'), body = make('div', 'ask-body'), cards = make('div', 'ask-cards'), foot = make('footer', 'ask-foot');
    head.append(make('strong', '', data.name), bar, count, button('Add a moment  A', () => whole()), button('Who is who', () => faces(true)), button('Timeline', () => given.leave()), button('Close', () => given.close()));
    words.setAttribute('role', 'status'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Every question');
    const video = document.createElement('video'); video.playsInline = true; video.loop = true; video.preload = 'auto'; video.className = 'ask-source';
    const along = make('div', 'ask-strip'); along.hidden = true; root.append(head, words, body, cards, along, foot, video);
    video.addEventListener('loadeddata', () => { dirty = true; stage?.removeAttribute('data-empty'); video.play().catch(() => { stage?.setAttribute('data-paused', 'Press Space to play'); }); ahead(); });
    video.addEventListener('playing', () => stage?.removeAttribute('data-paused'));
    video.addEventListener('error', () => { if (video.getAttribute('src')) stage?.setAttribute('data-empty', 'The clip could not be made. You can still answer.'); });
    let stage = null, main = null, tags = [], side = [], closer = [];

    // -- the pictures: one video has every camera in a grid, and each is drawn from it where it is wanted -------------------
    const where = name => { const n = tiles.indexOf(name); return [n % columns * size[0], Math.floor(n / columns) * size[1]]; };
    function piece(canvas, name, box = [0, 0, 1, 1]) { const [x, y] = where(name), [l, t, r, b] = box; canvas.getContext('2d').drawImage(video, x + l * size[0], y + t * size[1], (r - l) * size[0], (b - t) * size[1], 0, 0, canvas.width, canvas.height); }
    const seen = camera => where_[camera] || [];
    // Where somebody is now: on the way from one look to the next; null when they were not seen for a while.
    function boxAt(one, t) {
      const at = one.at; let n = at.findIndex(a => a[0] > t); if (n < 0) n = at.length;
      const a = at[Math.max(0, n - 1)], b = at[Math.min(at.length - 1, n)];
      if (Math.min(Math.abs(a[0] - t), Math.abs(b[0] - t)) > 3) return null;
      const u = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0; return [1, 2, 3, 4].map(i => a[i] + (b[i] - a[i]) * u);
    }
    const middle = one => { const m = one.at.map(a => (a[1] + a[3]) / 2).sort((a, b) => a - b); return m[m.length >> 1]; };
    // Somebody named just now, where nobody can be told by their look, is whoever stands there.
    const seenAs = (person, camera) => seen(camera).find(s => s.name === person.name) || (camera === home && person.across !== null && person.across !== undefined ? seen(home).find(s => !s.name && Math.abs(middle(s) - person.across) < 0.08) : null);
    // The camera somebody is best seen on: the one chosen, the one that has them close, the stage's, or any that finds them.
    function bestOf(person) {
      const picked = chosen.find(c => nameIn(c) === person.name), on = picked && cameraIn(picked); if (on) return on;
      return [person.camera, home, ...tiles].find(c => tiles.includes(c) && seenAs(person, c)) || (tiles.includes(person.camera) ? person.camera : home);
    }
    function drawn() {
      if (gone) return; raf = requestAnimationFrame(drawn);
      if (!stage || video.readyState < 2 || (video.paused && !dirty)) return; dirty = false;
      const t = now_(); if (strip && !along.hidden) strip.at(t);
      piece(main, big); for (const s of side) piece(s.canvas, s.name);
      for (const tag of tags) { const box = boxAt(tag.one, t); tag.root.hidden = !box; if (box) Object.assign(tag.root.style, { left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${(box[2] - box[0]) * 100}%`, height: `${(box[3] - box[1]) * 100}%` }); }
      for (const c of closer) {
        const camera = bestOf(c.person), one = seenAs(c.person, camera), box = one && boxAt(one, t), key = `${c.name} ${camera}`;
        // The upper part of them, with their hands: it follows slowly.
        if (box) { const high = Math.min(1, (box[3] - box[1]) * 0.8), wide = Math.min(1, high * (size[1] / size[0]) * (c.canvas.width / c.canvas.height)), to = [(box[0] + box[2]) / 2, box[1] - high * 0.06, wide, high], was = crops.get(key); crops.set(key, was ? was.map((v, i) => v + (to[i] - v) * 0.06) : to); }
        c.root.classList.toggle('away', !box && camera !== c.person.camera);
        // Not found: a camera of their own shows them anyway; else where they usually stand.
        const crop = crops.get(key) || (camera === home ? c.usual : null); if (!crop) { piece(c.canvas, camera); continue; }
        const [x, top, wide, high] = crop, left = Math.min(1 - wide, Math.max(0, x - wide / 2)), up = Math.min(1 - high, Math.max(0, top)); piece(c.canvas, camera, [left, up, left + wide, up + high]);
      }
    }
    // The clips of the next questions are made while this one is watched, one after another, the nearest first: each takes some seconds.
    let making = false;
    async function ahead() {
      if (making) return; making = true;
      try {
        for (;;) {
          const near = [...list.slice(index + 1), ...list.slice(0, index)].filter(o => o.from !== undefined && !group(o.id)).slice(0, 6).map(o => clipOf(spots(o)[0])).find(url => !had.has(url)); if (!near || gone) return;
          had.add(near); await fetch(near, { headers: { Range: 'bytes=0-1' } });
        }
      } catch (error) { /* made when it is come to */ } finally { making = false; }
    }

    // -- a moment of one's own -----------------------------------------------------------------------------------------------
    const now_ = () => (spots(q())[spot]?.[0] ?? 0) + video.currentTime;
    // The whole show along the foot, to mark a moment anywhere on it: for what was not asked about.
    function whole(open_ = along.hidden) {
      if (round) return; along.hidden = !open_; if (!open_) return;
      if (!strip) {
        strip = window.concert.timeline({ pick: (row, item, t) => { if (item?.key) show(list.findIndex(o => o.id === item.key)); else if (strip) moment(t, t + 6); }, stretch: (a, b) => moment(a, b) });
        strip.tools.append(make('small', '', 'Drag across what you want to direct, or press for six seconds from there')); along.append(strip.root); laid();
        strip.zoom([1, 2, 4, 8, 16, 32, 64].find(z => data.seconds / z <= 300) || 128);
      }
      laid(); strip.at(q()?.from ?? 0, 'centre');
    }
    function laid() {
      if (!strip || along.hidden) return; const one = q(), asked = list.filter(o => o.from !== undefined).flatMap(o => all(o).map(([from, to]) => ({ from, to, key: o.id, colours: [group(o.id) ? '#5fb4ee' : '#f2c14e'], title: `${span(o)}: ${group(o.id)?.label || o.say}` })));
      const [shots, sound] = given.rows(); strip.draw({ seconds: data.seconds, rows: [shots, { key: 'ask', label: 'Questions', items: asked }, sound], chosen: one?.from === undefined ? null : { from: one.from, to: one.to } });
    }
    function moment(a, b) {
      [a, b] = [Math.max(0, a), Math.min(data.seconds, b)]; if (b - a < 1) { told = 'A moment is a second or longer.'; marks(); return; }
      const [from, to] = given.fitted(a, b, true), id = `mine ${from.toFixed(2)} ${Date.now()}`; let n = list.findIndex(o => mine(o) && Math.abs(o.from - from) < 0.05 && Math.abs(o.to - to) < 0.05);
      if (n < 0) {
        const one = { id, ask: 'mine', from, to, say: 'Who should be seen here?', why: OWN }; if (q() && !mine(q()) && !group(q().id)) origin = q().id;
        given.moments.push(one); n = list.findIndex(o => (o.from ?? -1) > from); if (n < 0) n = list.length; list.splice(n, 0, one);
      }
      show(n);
    }
    // One end put where the clip is now: of the moment shown, or of a new one within the question.
    function end(which) {
      const one = q(), t = one?.from === undefined ? null : now_(); if (t === null) return;
      if (mine(one)) { which === 'from' ? resized(one, t, one.to) : resized(one, one.from, t); return; }
      if (which === 'from') { marked_ = t; told = `From ${fine(t)}: press O where it ends`; marks(); return; }
      const a = marked_ ?? spots(one)[spot][0]; if (t - a < 1) { told = `It would end before it began, or at once: it begins at ${fine(a)}`; marks(); return; }
      marked_ = null; moment(a, t);
    }
    function resized(one, a, b) {
      [a, b] = [Math.max(0, a), Math.min(data.seconds, b)]; if (b - a < 1) { told = 'A moment is a second or longer.'; marks(); return; }
      const keep = chosen; [one.from, one.to] = given.fitted(a, b, true); if (group(one.id)) say_(one, group(one.id).choice.show, group(one.id).choice.people || [], !!group(one.id).choice.split);
      spot = 0; build(); chosen = keep; marks(); play(); whereabouts();
    }
    function removed(one) {
      given.take([one.id]); list.splice(list.indexOf(one), 1); const n = given.moments.indexOf(one); if (n >= 0) given.moments.splice(n, 1);
      const back = list.findIndex(o => o.id === origin && !group(o.id)); origin = null; if (back >= 0) show(back); else { index--; onward(); }
    }

    // -- one question ------------------------------------------------------------------------------------------------------
    function show(n, part = 0) {
      round = null; index = n; spot = part; marked_ = null; where_ = {}; since = performance.now(); big = home; added = []; crops.clear(); told = '';
      const before = q() && group(q().id)?.choice; chosen = before?.show ? [...before.show] : []; apart = !!before?.split; how = null; added = before?.people || [];
      build(); play(); whereabouts();
    }
    // Who is where on every camera while this is played: asked for beside the clip.
    async function whereabouts() {
      const now = q() && spots(q())[spot]; where_ = {}; if (!now || !given.seen) return;
      try { const got = await given.seen(now[0], now[1]); if (!gone && q() && spots(q())[spot]?.[0] === now[0]) { where_ = got; marked(); dirty = true; } } catch (error) { /* the clip can be answered without */ }
    }
    function play() {
      const now = q() && spots(q())[spot]; video.pause(); if (!now || !stage) { video.removeAttribute('src'); video.load(); return; }
      stage.dataset.empty = 'Getting every camera…'; video.src = clipOf(now);
    }
    function progress() {
      const done = list.filter(o => group(o.id)).length; count.textContent = round ? 'Who is who' : q() ? `${index + 1} of ${list.length}` : done === list.length ? 'All gone through' : `${done} of ${list.length} gone through`;
      bar.replaceChildren(...list.map((o, n) => { const g = group(o.id), b = button('', () => show(n), g ? g.choice?.learnt ? 'learnt' : g.choice?.skip ? 'skipped' : 'done' : ''); if (mine(o)) b.classList.add('mine'); const text = `${o.from === undefined ? '' : `${clock(o.from)}: `}${g ? g.label : o.say}`; b.title = text; b.setAttribute('aria-label', `Question ${n + 1}, ${text}`); if (n === index && !round) b.setAttribute('aria-current', 'step'); return b; }));
    }
    function build() {
      const one = q(); progress(); laid(); stage = null; tags = []; side = []; closer = []; dirty = true; cards.replaceChildren(); foot.replaceChildren(); root.classList.toggle('ended', !one);
      if (!one) { ended(); return; }
      const long = all(one).reduce((sum, [a, b]) => sum + b - a, 0), at = one.from === undefined ? '' : mine(one) ? `${fine(one.from)}–${fine(one.to)} · ${(one.to - one.from).toFixed(1)} s` : all(one).length > 1 ? `${all(one).length} places, the first at ${clock(one.from)}` : `${clock(one.from)}–${clock(one.to)} · ${Math.round(long)} s`;
      words.replaceChildren(make('h2', '', one.ask === 'who' ? `Who should be seen? ${one.say}` : one.say), make('p', '', [at, group(one.id)?.choice?.learnt ? 'I worked this out from your other answers. Change it if it is wrong.' : one.why].filter(Boolean).join(' · ')));
      if (one.ask === 'names') { body.className = 'ask-body names'; body.replaceChildren(given.naming(one, () => next())); return; }
      body.className = 'ask-body';
      const frame = make('div', 'ask-frame'), others = make('div', 'ask-others'); stage = make('div', 'ask-stage'); main = document.createElement('canvas'); [main.width, main.height] = size; stage.append(main); frame.append(stage);
      body.replaceChildren(frame, others);
      for (const name of tiles.length > 1 ? tiles : []) {
        const tile = make('div', 'ask-camera'), canvas = document.createElement('canvas'), large = button(name, () => { big = name; dirty = true; for (const s of side) s.large.setAttribute('aria-pressed', String(s.name === big)); marked(); }, 'ask-large'); canvas.width = 480; canvas.height = 270; large.title = `See ${name} large`; large.setAttribute('aria-pressed', String(name === big)); tile.append(canvas, large); others.append(tile); side.push({ root: tile, large, canvas, name });
      }
      const likely = one.likely || [], order = people().map(p => p.name).sort((a, b) => (likely.indexOf(a) + 1 || 99) - (likely.indexOf(b) + 1 || 99));
      if (one.ask === 'there') cards.append(word('Y', `Yes, ${one.who} is there`, () => settle('yes')), word('N', 'No, not in this one', () => settle('nobody')));
      else {
        for (const [n, name] of order.entries()) {
          const person = people().find(p => p.name === name), card = make('div', 'ask-person'), b = button('', () => press(name), 'ask-card'), canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 240;
          b.dataset.name = name; if (likely.slice(0, 2).includes(name)) b.classList.add('likely'); b.append(canvas, make('span', 'ask-name', name), make('small', '', person.plays || '')); if (n < 9) b.append(make('kbd', '', String(n + 1)));
          b.ondblclick = () => { if (!chosen.some(c => nameIn(c) === name)) press(name); next(); };
          const from = make('div', 'ask-from'); card.append(b, from); cards.append(card); closer.push({ root: b, canvas, name, person, from,
            // Not found in the picture: where they usually stand.
            usual: person.across === null || person.across === undefined ? null : [person.across, 0.32, 0.4 * size[1] / size[0] * 4 / 3, 0.4] });
        }
        cards.append(word('W', 'The whole stage', () => press('whole')));
        // A camera's whole picture, whoever is in it.
        if (mine(one) && tiles.length > 1) { const cameras = make('div', 'ask-whole-cameras'); cameras.append(make('small', '', 'or a camera')); for (const name of tiles) { const b = button(name, () => press(name)); b.dataset.camera = name; cameras.append(b); } cards.append(cameras); }
        if (one.ask === 'kind') cards.append(word('N', one.kind === 'voice' ? 'Nobody sings' : 'Nobody plays one', () => settle('nobody')));
      }
      const back = button('← Back', () => show(index - 1)); back.disabled = !index;
      const pause = button('Play / pause', toggle), more = button('', () => part(1)), said = make('span', 'ask-said'), split = button('Always side by side  X', besides, 'ask-apart'), way = make('small', 'ask-how'), skip = mine(one) ? button('Remove  S', () => removed(one)) : button('Skip  S', () => settle('skip')), on = button('Next  ⏎', () => next(), 'primary');
      const parts = spots(one); more.textContent = all(one).length > 1 ? `Place ${parts[spot][2] + 1} of ${all(one).length}: next  ]` : `Part ${spot + 1} of ${parts.length}: next  ]`; more.hidden = parts.length < 2;
      const ends = make('span', 'ask-ends'), nudge = (text, title, a, b) => { const n = button(text, () => resized(one, a, b)); n.title = title; n.setAttribute('aria-label', title); return n; };
      if (mine(one)) ends.append(make('small', '', 'Begins'), nudge('−', 'Begin a second sooner', one.from - 1, one.to), button('here  I', () => end('from')), make('small', '', 'Ends'), button('here  O', () => end('to')), nudge('+', 'End a second later', one.from, one.to + 1));
      else ends.append(make('small', '', 'Only part of it'), button('From here  I', () => end('from')), button('To here  O', () => end('to')));
      split.title = 'A picture for each of them, even where one shows them all'; split.hidden = true; foot.append(back, pause, more, ends, said, way, split, skip, on); marked();
    }
    // A name on everybody, in the large picture and in the small ones: pressing one takes them from that camera.
    function marked() {
      for (const t of tags) t.root.remove(); tags = []; if (!stage || !q() || q().ask === 'there' || q().ask === 'names') { marks(); return; }
      const on = (holder, camera) => {
        for (const s of seen(camera)) {
          const own = !s.name && people().find(p => added.some(a => a.name === p.name) && seenAs(p, camera) === s), name = s.name || own?.name || null, tag = make('div', 'ask-tag'), b = button('', () => name ? press(name, camera) : somebody(s, camera), 'ask-whom');
          b.append(make('span', '', name || '?')); b.setAttribute('aria-label', name ? `${name} on ${camera}` : `Who is this, on ${camera}?`); b.title = name ? `Show ${name} from ${camera}` : 'Who is this? Press to say';
          tag.append(b); if (name && holder === stage) { const wrong = button('✎', () => somebody(s, camera), 'ask-wrong'); wrong.title = `Not ${name}?`; wrong.setAttribute('aria-label', `This is not ${name}`); tag.append(wrong); }
          tag.hidden = true; holder.append(tag); tags.push({ root: tag, press: b, one: s, name, camera });
        }
      };
      on(stage, big); for (const s of side) if (s.name !== big) on(s.root, s.name);
      // The cameras each is seen on, to take them from.
      for (const c of closer) c.from.replaceChildren(...tiles.filter(camera => seenAs(c.person, camera)).map(camera => { const b = button(camera.replace(/ camera$/i, ''), () => press(c.name, camera)); b.dataset.camera = camera; b.title = `${c.name} from ${camera}`; b.setAttribute('aria-label', b.title); return b; }));
      marks();
    }
    const word = (key, text, act) => { const b = button(text, act, 'ask-card ask-word'); b.append(make('kbd', '', key)); b.dataset.key = key; return b; };
    function marks() {
      for (const c of closer) { const mine = chosen.find(n => nameIn(n) === c.name); c.root.setAttribute('aria-pressed', String(!!mine)); for (const b of c.from.children) b.setAttribute('aria-pressed', String(!!mine && cameraIn(mine) === b.dataset.camera)); }
      for (const t of tags) { const mine = t.name && chosen.find(n => nameIn(n) === t.name); t.root.classList.toggle('chosen', !!mine && [null, t.camera].includes(cameraIn(mine))); t.press.setAttribute('aria-pressed', String(!!mine && cameraIn(mine) === t.camera)); }
      for (const b of cards.querySelectorAll('.ask-whole-cameras button')) b.setAttribute('aria-pressed', String(chosen.includes(b.dataset.camera)));
      for (const b of cards.querySelectorAll('[data-key="W"]')) b.setAttribute('aria-pressed', String(chosen[0] === 'whole'));
      const said = foot.querySelector('.ask-said'), places = q() && all(q()).length; if (!said) return;
      said.textContent = told || (!chosen.length ? mine(q()) ? 'Press one, or two to four to have them together' : 'Press whoever is playing: one, or several to have them together' : `${chosen[0] === 'whole' ? 'The whole stage' : chosen.length > 1 ? `${sides() ? 'Split screen' : 'Together'}: ${chosen.join(' + ')}` : chosen[0]}${places > 1 ? `, in all ${places} places` : ''}`);
      said.classList.toggle('chosen', !!chosen.length); told = '';
      const both = foot.querySelector('.ask-apart'); if (both) { both.hidden = chosen.length < 2 || chosen.some(c => tiles.includes(c)); both.setAttribute('aria-pressed', String(apart)); }
      arrangement();
    }
    // A camera's whole picture is always beside the others; people only when it is asked for.
    const sides = () => apart || chosen.some(c => tiles.includes(c));
    // How several would be shown, asked for once no more are pressed: it takes some seconds to look at them.
    function arrangement() {
      const place = foot.querySelector('.ask-how'), now = q() && spots(q())[spot]; if (!place) return;
      const wanted = !now || chosen.length < 2 || !given.together || chosen.some(c => tiles.includes(c)) ? '' : JSON.stringify([q().id, spot, now[0], now[1], apart, chosen]);
      if (how?.for === wanted) { place.textContent = how.say; return; }
      clearTimeout(how?.timer); const mine = how = { for: wanted, say: wanted ? 'Looking for the best picture…' : '' }; place.textContent = mine.say; if (!wanted) return;
      mine.timer = setTimeout(async () => {
        try { const got = await given.together(now[0], now[1], chosen, apart); mine.say = got.pictures ? `${got.say[0].toUpperCase()}${got.say.slice(1)}${got.pictures === 1 ? `, from ${got.camera}` : ''}` : ''; } catch (error) { mine.say = ''; }
        const there = foot.querySelector('.ask-how'); if (!gone && how === mine && there) there.textContent = mine.say;
      }, 500);
    }
    function besides() { if (chosen.length < 2 || chosen.some(c => tiles.includes(c))) return; apart = !apart; marks(); }
    // Pressed again they are let go; pressed on another camera they are taken from that one.
    function press(name, camera) {
      const entry = camera ? `${name} on ${camera}` : name, at = chosen.findIndex(c => nameIn(c) === name);
      if (name === 'whole') chosen = chosen[0] === 'whole' ? [] : ['whole'];
      else { chosen = chosen.filter(c => c !== 'whole'); if (at >= 0 && (chosen[at] === entry || !camera)) chosen.splice(at, 1); else if (at >= 0) chosen[at] = entry; else if (chosen.length >= 4) told = 'At most four are shown at once.'; else chosen.push(entry); }
      dirty = true; marks();
    }
    function part(way) { const n = spots(q()).length; if (n < 2) return; const keep = chosen; spot = (spot + way + n) % n; build(); chosen = keep; marks(); play(); whereabouts(); }
    function toggle() { if (video.readyState < 1) return; video.paused ? video.play().catch(() => { /* not allowed yet */ }) : video.pause(); }
    // Who somebody pointed out is: one of those known, nobody of the band, or somebody new, given a name here. It is learnt from, on every camera.
    function somebody(s, camera) {
      stage.querySelector('.ask-who')?.remove(); const box = make('form', 'ask-who'), list = make('div', 'ask-names');
      const say = async (name, person) => {
        const middle_ = s.at[Math.floor(s.at.length / 2)], keep = chosen.filter(c => c !== 'whole' && (!s.name || c !== `${s.name} on ${camera}`)); box.remove();
        if (person) added = [...added.filter(p => p.name !== name), person];
        if (name) keep.push(...(keep.some(c => nameIn(c) === name) ? [] : [`${name} on ${camera}`]));
        told = 'Learning that…'; marks(); let problem = '';
        try { await given.who([{ camera, at: middle_[0], across: (middle_[1] + middle_[3]) / 2, top: middle_[2], name }], []); } catch (error) { problem = person && camera === home ? '' : error.message; }
        if (gone) return; build(); chosen = keep.slice(0, 4); await whereabouts(); told = problem; marks();
      };
      for (const p of people()) list.append(button(p.name, () => say(p.name)));
      list.append(button('Nobody in the band', () => say(''))); box.append(make('strong', '', 'Who is this?'), list, ...newcomer((name, plays) => say(name, { name, across: camera === home ? Math.round(middle(s) * 1000) / 1000 : null, plays })), button('Cancel', () => box.remove())); stage.append(box); list.querySelector('button')?.focus();
    }
    // The fields for somebody new: their name, and what they play.
    function newcomer(done) {
      const name = document.createElement('input'), plays = document.createElement('select'); name.placeholder = 'Someone else: their name'; name.maxLength = 60; name.setAttribute('aria-label', 'Name'); plays.setAttribute('aria-label', 'What they play');
      for (const p of given.plays) { const o = node('option', p); o.value = p; plays.append(o); } if (q()?.plays) plays.value = { voice: 'vocals', guitar: 'electric guitar' }[q().kind] || q().plays;
      const go = event => { event?.preventDefault(); const text = name.value.trim(); if (!text || /[=,&#+]/.test(text)) { name.setCustomValidity('A name, without = , & + or #.'); name.reportValidity(); name.setCustomValidity(''); return; } done(text, plays.value); };
      name.onkeydown = event => { if (event.key === 'Enter') go(event); }; return [name, plays, button('Add', () => go())];
    }

    // -- who is who: a picture at a time -----------------------------------------------------------------------------------
    async function faces(again) {
      video.pause(); along.hidden = true; stage = null; tags = []; side = []; closer = []; const mine = round = { list: [], n: 0, busy: Promise.resolve(), waiting: 1, stuck: false, sure: {}, given: new Map() };
      progress(); words.replaceChildren(make('h2', '', 'Who is who?'), make('p', '', 'Finding the pictures that tell most…')); body.className = 'ask-body end'; body.replaceChildren(); cards.replaceChildren(); foot.replaceChildren(button('To the questions', () => enough()));
      try { const got = await given.who([], []); if (gone || round !== mine) return; mine.list = got.ask; mine.sure = got.sure; mine.ready = got.ready; } catch (error) { mine.problem = error.message; }
      if (gone || round !== mine) return; mine.waiting = 0;
      if (!mine.list.length) { if (again) { words.replaceChildren(make('h2', '', mine.problem || mine.ready === false ? 'People cannot be told apart by their look' : 'I know everybody'), make('p', '', mine.problem || (mine.ready === false ? 'The model for it is not installed (People page), or this show was not gone through with it.' : known()))); return; } enough(); return; }
      face();
    }
    const known = () => Object.entries(round.sure).map(([c, share]) => `${c} ${Math.round(share * 100)}%`).join(' · ');
    const spotOf = f => ({ camera: f.camera, at: f.at, across: (f.box[0] + f.box[2]) / 2, top: f.box[1] });
    const closeOf = f => given.media('still', { camera: f.camera, at: f.at.toFixed(3), box: f.box.map(v => v.toFixed(4)).join(',') });
    function face() {
      const mine = round, f = mine.list[mine.n]; mine.stuck = !f && mine.waiting > 0; if (!f) { if (!mine.waiting) enough(true); else { words.replaceChildren(make('h2', '', 'Who is this?'), make('p', '', 'Learning from your answers…')); body.replaceChildren(); cards.replaceChildren(); } return; }
      for (const next_ of mine.list.slice(mine.n + 1, mine.n + 4)) new Image().src = closeOf(next_);
      const was = mine.given.get(f), guess = was !== undefined ? was : f.guess[0], stage_ = make('div', 'ask-frame'), whole = make('div', 'ask-stage'), img = document.createElement('img'), mark = make('div', 'ask-outline'), close = document.createElement('img');
      words.replaceChildren(make('h2', '', 'Who is this?'), make('p', '', `Picture ${mine.n + 1} · ${f.camera} at ${clock(f.at)} · so I know everybody on every camera. Known so far: ${known() || 'nobody yet'}`));
      close.src = closeOf(f); close.alt = 'The person asked about'; close.className = 'ask-close'; img.src = given.media('still', { camera: f.camera, at: f.at.toFixed(3) }); img.alt = `${f.camera}, with them marked`;
      Object.assign(mark.style, { left: `${f.box[0] * 100}%`, top: `${f.box[1] * 100}%`, width: `${(f.box[2] - f.box[0]) * 100}%`, height: `${(f.box[3] - f.box[1]) * 100}%` });
      whole.append(img, mark); stage_.append(whole); body.className = 'ask-body faces'; body.replaceChildren(close, stage_);
      const pick = (label, name, key) => { const b = word(key, label, () => say(name)); if (name !== null && name === guess) { b.classList.add('likely'); b.append(make('small', '', was !== undefined ? 'your answer' : 'my guess  ⏎')); } return b; };
      cards.replaceChildren(...people().map((p, n) => pick(p.name, p.name, n < 9 ? String(n + 1) : '')), pick('Nobody in the band', '', '0'), pick("Can't tell", null, 'S'));
      const back = button('← Back', () => { mine.n--; face(); }); back.disabled = !mine.n;
      const form = make('span', 'ask-new'); form.append(...newcomer((name, plays) => { given.person({ name, across: f.camera === home ? Math.round((f.box[0] + f.box[2]) * 500) / 1000 : null, plays }); say(name); }));
      foot.replaceChildren(back, form, make('span', 'ask-said'), button("That's enough", () => enough()));
    }
    function say(name) {
      const mine = round, f = mine?.list[mine.n]; if (!f) return;
      mine.given.set(f, name); mine.n++; mine.waiting++;
      // One after another, so that what is asked next knows of every answer before it.
      mine.busy = mine.busy.then(async () => {
        try { const got = await given.who([{ ...spotOf(f), name }], mine.list.map(spotOf)); mine.sure = got.sure; if (mine.list.length - mine.n < 3) mine.list.push(...got.ask); mine.problem = ''; } catch (error) { mine.problem = error.message; }
        mine.waiting--; if (!gone && round === mine && mine.stuck) face();
      });
      face();
    }
    // On to the questions; not begun with again of itself.
    function enough(all) { given.enough(true); const words_ = all && round?.given.size ? `I can tell people apart now: ${known()}.` : ''; round = null; const n = list.findIndex(o => !group(o.id)); show(n < 0 ? list.length : n); if (words_) { told = words_; marks(); } learn(); }

    // -- an answer ---------------------------------------------------------------------------------------------------------
    const span = one => mine(one) ? `${fine(one.from)}–${fine(one.to)}` : all(one).length > 1 ? `${all(one).length} places` : `${clock(one.from)}–${clock(one.to)}`;
    function shown(one, runs, names, learnt, split) { return runs.map(([a, b]) => { const [from, to] = given.fitted(a, b); return { do: 'show', from, to, show: names, leads: names[0] !== 'whole', ...(split ? { split } : {}), ...(learnt ? { learnt: true } : {}) }; }); }
    // What is said of a moment of one's own: it is one shot, and stays when a question about a longer stretch is answered.
    function say_(one, names, fresh, split = false) {
      given.answer(one, `${span(one)}: ${names[0] === 'whole' ? 'the whole stage' : names.join(' + ')}`, [...fresh.map(p => ({ do: 'person', ...p, across: p.across ?? 0.5 })), { do: 'show', from: one.from, to: one.to, show: names, leads: false, hand: true, ...(split ? { split } : {}) }], { show: names, people: fresh, split, mine: { from: one.from, to: one.to, say: one.say, why: one.why } });
    }
    function settle(how) {
      const one = q(); if (mine(one)) { if (how === 'skip') removed(one); return; } if (!one || one.ask === 'names' && how !== 'skip') return;
      if (how === 'skip') given.answer(one, `${one.from === undefined ? 'names' : span(one)}: not asked again`, [{ do: 'skip', id: one.id }], { skip: true });
      else if (how === 'yes') given.answer(one, `${one.who} is on stage`, [{ do: 'skip', id: one.id }], { yes: true });
      else given.answer(one, one.kind === 'voice' ? 'nobody sings' : `nobody plays ${one.plays}`, [{ do: 'nobody', kind: one.kind }], { nobody: true });
      onward();
    }
    function next() {
      const one = q(); if (!one) return;
      if (one.ask === 'names') { onward(); return; }
      if (!chosen.length) { if (group(one.id)) onward(); else { told = 'Press who is playing first, or skip it.'; marks(); } return; }
      const names = chosen.map(n => n), fresh = added.filter(p => names.some(n => nameIn(n) === p.name)), was = group(one.id)?.choice, split = names.length > 1 && apart;
      if (mine(one)) { say_(one, names, fresh, split); onward(); return; }
      // Agreed with as it was worked out: it stays that, and is no example.
      if (!(was?.learnt && JSON.stringify(was.show) === JSON.stringify(names))) given.answer(one, `${span(one)}: ${names[0] === 'whole' ? 'the whole stage' : names.join(' + ')}`, [...fresh.map(p => ({ do: 'person', ...p, across: p.across ?? 0.5 })), ...shown(one, all(one), names, false, split)], { show: names, people: fresh, split });
      onward(); learn();
    }
    // To the next that has no answer; then to those passed over; then to the end.
    function onward() {
      // Back to the question a moment was marked in.
      const left = mine(q()) || !q() ? list.findIndex(o => o.id === origin && !group(o.id)) : -1; if (left >= 0) { origin = null; show(left); return; }
      const open = (a, b) => list.findIndex((o, n) => n >= a && n < b && !group(o.id)); let n = open(index + 1, list.length); if (n < 0) n = open(0, index); show(n < 0 ? list.length : n);
    }
    async function learn() {
      if (!list.some(o => o.teaches)) return;
      const mine = ++asking, by = given.groups().filter(g => g.choice?.show?.length === 1 && !g.choice.learnt).map(g => [list.find(o => o.id === g.question), nameIn(g.choice.show[0])]).filter(([o]) => o?.teaches && o.likely.slice(0, 2).length === 2);
      let got; try { got = await given.learnt(by.map(([o, name]) => [o.from, o.to, name])); } catch (error) { return; }
      if (gone || mine !== asking) return;
      // Anew each time: what one more answer makes unclear is asked again.
      given.take(list.filter(o => group(o.id)?.choice?.learnt && (o !== q() || !got.settled[o.id])).map(o => o.id)); let some = 0;
      // The one just come to, not yet begun on: settled as well, and passed over.
      const come = q() && !chosen.length && performance.now() - since < 1500 && got.settled[q().id] ? q() : null;
      for (const o of list) { const runs = got.settled[o.id]; if (!runs || group(o.id) || o === q() && o !== come) continue; const names = [...new Set(runs.map(r => r[2]))]; given.answer(o, `${span(o)}: ${runs.map(r => r[2]).join(', then ')} (from your answers)`, runs.flatMap(([a, b, name]) => shown(o, [[a, b]], [name], true)), { show: names, learnt: true }); some++; }
      if (some && q()) { told = `I can tell ${by.length ? [...new Set(by.map(b => b[1]))].join(' from ') : 'the two'} now: ${some} later question${some > 1 ? 's are' : ' is'} answered.`; }
      if (come) { const words_ = told; onward(); if (q()) { told = words_; marks(); } } else if (q()) { progress(); marks(); } else build();
    }

    // -- when all are gone through -----------------------------------------------------------------------------------------
    function ended() {
      video.pause(); const groups = list.map(o => [o, group(o.id)]), answered = groups.filter(([, g]) => g && !g.choice?.skip).length, learnt = groups.filter(([, g]) => g?.choice?.learnt).length, open = groups.filter(([, g]) => !g).length;
      words.replaceChildren(make('h2', '', open ? `${open} still open` : answered ? 'That is all of them' : 'Nothing to ask'), make('p', '', answered ? `${answered} answered${learnt ? `, ${learnt} of them worked out from your answers` : ''}. Press one to change it.` : 'I can still be wrong where I did not ask: add a moment of your own, here or on the timeline.'));
      const rows = make('div', 'ask-list'); for (const [n, [o, g]] of groups.entries()) { const b = button('', () => show(n), g?.choice?.learnt ? 'learnt' : ''); b.append(make('span', '', g ? g.label : `${o.from === undefined ? '' : `${clock(o.from)}: `}${o.say}`)); rows.append(b); }
      body.className = 'ask-body end'; body.replaceChildren(rows);
      if (given.groups().length) foot.append(button('Put them into the cut only', () => given.put(false)), button('Put them in and make the video  ⏎', () => given.put(true), 'primary')); else foot.append(button('Open the timeline', () => given.leave(), 'primary'));
    }
    function keys(event) {
      const k = event.key.toLowerCase(), done = () => event.preventDefault();
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (round) {
        if (k === 'escape') { done(); enough(); }
        else if (k === 'enter') { if (event.target.closest?.('.ask-head, .ask-foot')) return; const b = cards.querySelector('.likely'); if (b) { done(); b.click(); } }
        else if (k === 'backspace') { done(); if (round.n) { round.n--; face(); } }
        else { const b = /^[0-9s]$/.test(k) && cards.querySelector(`[data-key="${k.toUpperCase()}"]`); if (b) { done(); b.click(); } }
        return;
      }
      if (k === 'a' && !q()) { done(); whole(); return; }
      if (k === 'escape' && !along.hidden) { done(); whole(false); return; }
      if (k === 'escape') { done(); const form = root.querySelector('.ask-who'); if (form) form.remove(); else given.leave(); return; }
      if (!q()) { if (k === 'enter' && !event.target.closest?.('button')) { done(); foot.querySelector('.primary')?.click(); } else if (k === 'backspace' && list.length) { done(); show(list.length - 1); } return; }
      if (k === 'enter') { if (event.target.closest?.('.ask-head, .ask-foot')) return; done(); if (q().ask !== 'names') next(); }
      else if (k === 'x') { done(); besides(); }
      else if (k === ' ') { done(); toggle(); }
      else if (/^[1-9]$/.test(k)) { const c = closer[Number(k) - 1]; if (c) { done(); press(c.name); } }
      else if (k === 'arrowleft' || k === 'arrowright') { done(); if (video.duration) { video.currentTime = Math.max(0, Math.min(video.duration - 0.1, video.currentTime + (k === 'arrowleft' ? -3 : 3))); dirty = true; } }
      else if (k === 'backspace') { done(); if (index) show(index - 1); }
      else if (k === ']' || k === '[') { done(); part(k === ']' ? 1 : -1); }
      else if (k === 's') { done(); settle('skip'); }
      else if (k === 'a') { done(); whole(); }
      else if (k === 'i' || k === 'o') { done(); end(k === 'i' ? 'from' : 'to'); }
      else { const b = cards.querySelector(`[data-key="${CSS.escape(k.toUpperCase())}"]`); if (b) { done(); b.click(); } }
    }
    video.addEventListener('seeked', () => { dirty = true; });
    function stop() { gone = true; cancelAnimationFrame(raf); video.pause(); video.removeAttribute('src'); video.load(); root.remove(); }
    function begin(id, own) { if (own) { drawn(); moment(own.from, own.to); learn(); return; } if (!id && given.who && !given.enough() && !list.some(o => o.ask === 'names')) { drawn(); faces(); return; } const n = id ? list.findIndex(o => o.id === id) : list.findIndex(o => !group(o.id)); show(n < 0 ? list.length : n); drawn(); learn(); }
    return { root, keys, stop, begin };
  };
})();
