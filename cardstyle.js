'use strict';
// The controls of a band's own style (cardstyle.py), a part of its brand kit: what it starts from, its fonts and colours, what is behind the type, and
// where each line goes, with its cards drawn in every shape beside them. The Brand kits page and a marketing pack both show these.
//   cardStyle.editor({ from: what /api/brands answers, draft: a kit's settings, changed in place, id: the kit's or null, files: row(slot) beside a font,
//                      details(): the show's, or null for the kit's own, changed(): after each change }) -> { element, look() }
window.cardStyle = (() => {
  const make = (tag, text, className) => { const e = node(tag, text ?? ''); if (className) e.className = className; return e; };
  const SLOTS = [['heading', 'Font for titles and headings'], ['name', 'Font for names'], ['role', 'Font for roles and details']];
  const copy = value => JSON.parse(JSON.stringify(value));
  function select(label, all, value, set, className) {
    const l = make('label', '', className), s = document.createElement('select'); l.append(make('span', label), s);
    for (const [v, t] of all) { const o = make('option', t); o.value = v; s.append(o); } s.value = value; s.onchange = () => set(s.value); return l;
  }
  function group(title, ...what) { const box = make('fieldset', '', 'credit-section'); box.append(make('legend', title), ...what); return box; }
  function colour(label, now, start, empty, set) {
    const row = make('p', '', 'brand-colour'), text = document.createElement('input'), well = document.createElement('input');
    well.type = 'color'; well.value = now || start; well.setAttribute('aria-label', `${label} colour`);
    text.type = 'text'; text.value = now || ''; text.placeholder = empty; text.maxLength = 7; text.autocomplete = 'off'; text.setAttribute('aria-label', `${label} colour, as #rrggbb`);
    well.oninput = () => { text.value = well.value; text.setAttribute('aria-invalid', 'false'); set(well.value); };
    text.oninput = () => {
      const said = text.value.trim(), right = !said || /^#?[0-9a-f]{6}$/i.test(said); text.setAttribute('aria-invalid', String(!right)); if (!right) return;
      const hex = said ? `#${said.replace('#', '').toLowerCase()}` : null; if (hex) well.value = hex; set(hex);
    };
    row.append(make('span', label), well, text); return row;
  }
  // The page shows pictures from blob: addresses, not data: ones.
  function picture(data, alt) {
    const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), c => c.charCodeAt(0)), url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    const img = document.createElement('img'); img.onload = img.onerror = () => URL.revokeObjectURL(url); img.src = url; img.alt = alt; return img;
  }

  function editor({ from, draft, id = null, files = null, details = () => null, changed = () => {} }) {
    const offered = from.cards, element = make('div', '', 'card-style'), controls = make('div', '', 'card-controls'), side = make('div', '', 'card-looks');
    let kind = 'announce', got = null, timer = null, asking = 0, linesOpen = false;
    draft.fonts ||= {}; draft.colours ||= {};
    const touched = () => { changed(); soon(); };

    // -- its cards
    function soon(wait = 450) { clearTimeout(timer); timer = setTimeout(look, wait); }
    async function look() {
      clearTimeout(timer); if (!draft.cards) { got = null; paintLooks(); return; }
      const mine = ++asking; side.setAttribute('aria-busy', 'true'); let answer;
      try { answer = await api('/api/brands/cards', { method: 'POST', body: JSON.stringify({ id, kit: draft, kind, details: details() }) }); } catch (error) { answer = { problem: error.message }; }
      if (mine === asking) { got = answer; side.setAttribute('aria-busy', 'false'); paintLooks(); }
    }
    const shown = make('div'), pick = select('Show', Object.entries(offered.shown), kind, v => { kind = v; soon(0); });
    side.append(make('h4', 'How the cards look'), pick, shown);
    function paintLooks() {
      side.hidden = !draft.cards; if (!got) { shown.replaceChildren(make('p', 'Drawing the cards…', 'pack-note')); return; }
      if (got.problem) { shown.replaceChildren(make('p', got.problem, 'recording-warning')); return; }
      const row = make('div', '', 'card-shapes'); for (const p of got.pictures) { const f = make('figure', '', p.shape); f.append(picture(p.image, `${offered.shown[kind]}, ${p.name}`), make('figcaption', p.name)); row.append(f); }
      shown.replaceChildren(...got.advice.map(a => make('p', a, 'recording-warning')), row, make('p', `${got.with} The picture behind is a stand-in.`, 'pack-note'));
    }

    // -- the controls
    function begin(value) {
      const [what, key] = value.split(' ');
      if (what === 'none') draft.cards = null;
      else if (what === 'look') draft.cards = copy(offered.starts.find(s => s.key === key).cards);
      else { const p = offered.presets.find(x => x.key === key); Object.assign(draft, { cards: copy(p.cards), fonts: copy(p.fonts), colours: copy(p.colours) }); }
      got = null; paint(); paintLooks(); changed(); soon(0);
    }
    /** The preset or the look this is, as far as it is still one. */
    function startedFrom() {
      if (!draft.cards) return 'none';
      const p = offered.presets.find(x => ['cards', 'fonts', 'colours'].every(k => JSON.stringify(sorted(x[k])) === JSON.stringify(sorted(draft[k])))); return p ? `preset ${p.key}` : `look ${draft.cards.start}`;
    }
    const sorted = value => value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, sorted(v)])) : value;
    function start() {
      const s = document.createElement('select'), l = make('label'), none = make('option', 'None: a pack’s cards are in the look chosen for it'); none.value = 'none'; s.append(none);
      for (const [title, all, what] of [['A genre: fonts, colours and all', offered.presets, 'preset'], ['One of the four looks', offered.starts, 'look']]) {
        const g = document.createElement('optgroup'); g.label = title; for (const one of all) { const o = make('option', `${one.name}: ${one.about[0].toLowerCase()}${one.about.slice(1).replace(/\.$/, '')}`); o.value = `${what} ${one.key}`; g.append(o); } s.append(g);
      }
      s.value = startedFrom(); s.dataset.card = 'start'; s.onchange = () => begin(s.value); l.append(make('span', 'Start from'), s);
      return group('A style for the band’s cards', make('small', 'For the cards and names in a marketing pack. A genre changes the fonts and the colours too; everything can be changed after.'), l);
    }
    function fontRow(slot, name) {
      const own = files?.(slot), row = make('div', '', 'brand-file');
      const l = select(`${name}: `, [['', own?.has ? `Your file: ${own.has}` : 'The style’s own'], ...from.fonts.map(f => [f.key, `${f.name}: ${f.about[0].toLowerCase()}${f.about.slice(1)}`])], draft.fonts[slot] || '', v => { draft.fonts = { ...draft.fonts, [slot]: v || null }; touched(); });
      l.querySelector('select').dataset.font = slot; row.append(l); if (own) row.append(...own.buttons); return row;
    }
    function fontSheet() {
      const box = make('details'), img = document.createElement('img'); img.alt = 'Each font’s name, set in it'; img.className = 'brand-fonts'; box.append(make('summary', 'See the fonts that come with the manager'), img);
      box.ontoggle = () => { if (box.open && !img.src) img.src = '/api/brands/fonts.jpg'; }; return box;
    }
    function arrangement() {
      const c = draft.cards, set = (key, repaint) => v => { c[key] = v; if (repaint) paint(); touched(); };
      const ground = group('Behind the text, and the effect', select('Background', Object.entries(offered.grounds), c.ground.kind, v => { c.ground.kind = v; paint(); touched(); }));
      ground.querySelector('select').dataset.card = 'ground';
      if (c.ground.kind === 'gradient') ground.append(colour('Second background', c.ground.to, draft.colours.background || '#101820', 'towards the accent', v => { c.ground.to = v; touched(); }));
      const effect = select('Text effect', Object.entries(offered.effects), c.effect, set('effect')); effect.querySelector('select').dataset.card = 'effect'; ground.append(effect);
      const at = select('Text at the', Object.entries(offered.places), c.at, set('at')), to = select('Lined up', Object.entries(offered.sides), c.side, set('side')); at.querySelector('select').dataset.card = 'at'; to.querySelector('select').dataset.card = 'side';
      const lines = make('details'), rows = make('div', '', 'card-lines'); lines.append(make('summary', 'Each line: larger, smaller or left out'), rows); lines.open = linesOpen; lines.ontoggle = () => { linesOpen = lines.open; };
      for (const { key, name, hides } of offered.lines) {
        const one = c.lines[key], row = make('div', '', 'card-line'), size = document.createElement('input'), said = make('output', `${one.size}%`), tick = document.createElement('input'), l = make('label');
        tick.type = 'checkbox'; tick.checked = one.shown; tick.disabled = !hides; tick.onchange = () => { one.shown = tick.checked; size.disabled = !one.shown; touched(); }; tick.setAttribute('aria-label', `Show: ${name}`); l.append(tick, ` ${name}`);
        size.type = 'range'; size.min = offered.least; size.max = offered.most; size.step = 5; size.value = one.size; size.disabled = !one.shown; size.dataset.line = key; size.setAttribute('aria-label', `Size of: ${name}`);
        size.oninput = () => { one.size = Number(size.value); said.textContent = `${one.size}%`; touched(); }; row.append(l, size, said); rows.append(row);
      }
      return [ground, group('Where the text goes', make('small', 'The same arrangement is used in every shape, inside the part of the picture that the apps leave clear. A line is never drawn too small to read on a phone, and a long one is broken or made smaller. A name over a clip stays at the bottom, and a title over one at the top or the bottom, off the faces.'), at, to, lines)];
    }
    function paint() {
      controls.replaceChildren(start(),
        group('Fonts', make('small', 'Choose one that comes with the manager, which may be used in any video, or a file of your own: .ttf or .otf, one weight each, whose licence covers video. One alone is used for everything.'), ...SLOTS.map(([slot, name]) => fontRow(slot, name)), fontSheet()),
        group('Colours', make('small', 'As #rrggbb. The background and the text go together. A show cannot change a brand’s colours.'), ...[['background', 'Background', '#101820'], ['text', 'Text', '#ffffff'], ['accent', 'Headings', '#d8b26a']].map(([key, name, first]) => colour(name, draft.colours[key], first, 'the style’s own', v => { draft.colours[key] = v; touched(); }))),
        ...(draft.cards ? arrangement() : []));
    }
    paint(); paintLooks(); element.append(controls, side); return { element, look: () => soon(0) };
  }
  return { editor, copy };
})();
