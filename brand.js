'use strict';
// Brand kits (brand.py), a section of Credits in the Library: an organisation's fonts, colours, logo and wording for its
// credits, loaded from the file its marketing department filled in or set here by hand, with every style drawn in it.
// Uses app.js's api(), node(), part and csrf.
(() => {
  const panel = document.querySelector('#brand'); if (!panel) return;
  const SLOTS = [['heading', 'Font for titles and headings'], ['name', 'Font for names'], ['role', 'Font for roles']];
  const WHERE = [['end', 'On a picture of its own, at the end'], ['start', 'On a picture of its own, at the start'], ['corner', 'Small, in a corner'], ['none', 'Not shown']];
  let state = null, chosen = null, draft = null, kept = '', looks = null, shape = 'wide', timer = null, asking = 0, busy = false;
  const make = (tag, text, className) => { const e = node(tag, text ?? ''); if (className) e.className = className; return e; };
  const button = (text, act, className) => { const b = make('button', text, className); b.type = 'button'; b.onclick = act; return b; };
  const kit = () => state.kits.find(k => k.id === chosen);
  const changed = () => draft !== null && JSON.stringify(draft) !== kept;
  const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });

  function open(id) {
    chosen = state.kits.some(k => k.id === id) ? id : state.kits[0]?.id ?? null; looks = null;
    const { id: _, files, advice, ...settings } = kit() || {}; draft = chosen ? JSON.parse(JSON.stringify(settings)) : null; kept = JSON.stringify(draft);
    paint(); lookSoon(0);
  }
  async function leaving() { return !changed() || await concert.sure('Leave this brand kit without saving your changes?', { ok: 'Leave it' }); }
  /** One change at the manager, then the page as it now is. true when it was made. */
  async function change(work, keep) {
    if (busy) return false; busy = true; sayState('Working…', 'activity running');
    const mine = draft, was = chosen;
    try { state = await work(); } catch (error) { busy = false; sayState(error.message, 'recording-warning'); return false; }
    busy = false;
    if (keep && was === chosen && kit()) { draft = mine; paint(); lookSoon(0); } else open(state.opened || chosen);
    return true;
  }
  async function send(path, file) {
    return api(path, { method: 'POST', body: file, headers: { 'Content-Type': 'application/octet-stream' } });
  }
  /** A button that asks for a file. */
  function chooser(text, accept, take, className) {
    const input = document.createElement('input'); input.type = 'file'; input.accept = accept; input.hidden = true; input.setAttribute('aria-label', text);
    input.onchange = () => { const file = input.files[0]; input.value = ''; if (file) take(file); };
    const box = make('span'); box.append(input, button(text, () => input.click(), className)); return box;
  }
  const mb = n => Math.round(n / 1048576);
  async function load(file) {
    if (file.size > state.most.kit) { sayState(`That file is over ${mb(state.most.kit)} MB.`, 'recording-warning'); return; }
    if (!await leaving()) return;
    busy = true; sayState('Reading the brand kit…', 'activity running');
    let got = null;
    try { got = await send('/api/brands/load', file); } catch (error) {
      if (/^There is a brand kit called/.test(error.message) && await concert.sure(`${error.message} Put this one in its place? Credits that wear it change with it.`, { ok: 'Replace it' })) {
        try { got = await send('/api/brands/load?replace=1', file); } catch (again) { sayState(again.message, 'recording-warning'); }
      } else sayState(error.message, 'recording-warning');
    }
    busy = false; if (got) { state = got; open(got.opened); sayState('Loaded. Look at it below before you use it.', 'activity done'); }
  }
  function touched() { sayState(); lookSoon(); }

  // -- what it looks like
  function lookSoon(wait = 700) { clearTimeout(timer); timer = setTimeout(look, wait); }
  async function look() {
    if (!draft || part !== '/brand') return;
    const mine = ++asking;
    try { const got = await post('/api/brands/preview', { id: chosen, kit: draft, shape }); if (mine === asking) { looks = got; paintLooks(); } }
    catch (error) { if (mine === asking) { looks = { problem: error.message }; paintLooks(); } }
  }
  // As in credits.js: data: addresses are kept off the page by the security policy, a blob: made here is not.
  function picture(src, alt) {
    const bytes = Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), c => c.charCodeAt(0)), url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    const img = document.createElement('img'); img.onload = img.onerror = () => URL.revokeObjectURL(url); img.src = url; img.alt = alt; return img;
  }
  function paintLooks() {
    const box = panel.querySelector('#brand-looks'); if (!box) return;
    const list = make('div', '', 'credit-styles'), out = [];
    if (looks?.problem) out.push(make('p', looks.problem, 'recording-warning'));
    for (const said of looks?.advice || []) out.push(make('p', said, 'recording-warning'));
    for (const s of state.styles) {
      const drawn = looks?.styles?.[s.key]; if (looks?.styles && !drawn) continue;
      const card = make('div', '', 'credit-style'); card.append(drawn?.pictures[0] ? picture(drawn.pictures[0], `${s.name} in this brand`) : make('span', '', 'credit-blank'), make('strong', s.name)); list.append(card);
    }
    box.replaceChildren(...out, list);
  }

  // -- its settings
  const labelled = (text, input) => { const l = make('label', `${text} `); l.append(input); return l; };
  function field(label, value, set, most, placeholder = '') {
    const input = document.createElement('input'); input.type = 'text'; input.value = value || ''; input.maxLength = most; input.placeholder = placeholder; input.autocomplete = 'off'; input.oninput = () => { set(input.value); touched(); }; return labelled(label, input);
  }
  function number(label, group, key, least, most) {
    const input = document.createElement('input'); input.type = 'number'; input.min = least; input.max = most; input.value = draft[group][key];
    input.oninput = () => { const n = Number(input.value), right = input.value !== '' && n >= least && n <= most; input.setAttribute('aria-invalid', String(!right)); if (right) { draft[group][key] = n; touched(); } }; return labelled(label, input);
  }
  function colour(key, name, start) {
    const row = make('p', '', 'brand-colour'), text = document.createElement('input'), well = document.createElement('input'), now = draft.colours[key];
    well.type = 'color'; well.value = now || start; well.setAttribute('aria-label', `${name} colour`);
    text.type = 'text'; text.value = now || ''; text.placeholder = 'the style’s own'; text.maxLength = 7; text.autocomplete = 'off'; text.setAttribute('aria-label', `${name} colour, as #rrggbb`);
    well.oninput = () => { text.value = draft.colours[key] = well.value; text.setAttribute('aria-invalid', 'false'); touched(); };
    text.oninput = () => {
      const said = text.value.trim(), right = !said || /^#?[0-9a-f]{6}$/i.test(said); text.setAttribute('aria-invalid', String(!right)); if (!right) return;
      draft.colours[key] = said ? `#${said.replace('#', '').toLowerCase()}` : null; if (said) well.value = draft.colours[key]; touched();
    };
    row.append(make('span', name), well, text); return row;
  }
  function group(title, ...what) { const box = make('fieldset', '', 'credit-section'); box.append(make('legend', title), ...what); return box; }
  function fileRow(slot, name) {
    const row = make('p', '', 'brand-file'), there = kit().files[slot], logo = slot === 'logo';
    row.append(make('span', `${name}: `), make('strong', there || (logo ? 'none' : 'the style’s own')), ' ',
      chooser(there ? 'Change' : 'Choose a file', logo ? '.png,.jpg,.jpeg,image/png,image/jpeg' : '.ttf,.otf', file => {
        if (file.size > state.most[logo ? 'logo' : 'font']) { sayState(`That file is over ${mb(state.most[logo ? 'logo' : 'font'])} MB.`, 'recording-warning'); return; }
        change(() => send(`/api/brands/file?id=${encodeURIComponent(chosen)}&slot=${slot}&name=${encodeURIComponent(file.name)}`, file), true);
      }));
    if (there) { const b = button('Remove', () => change(() => post(`/api/brands/file?id=${encodeURIComponent(chosen)}&slot=${slot}&remove=1`, {}), true)); b.setAttribute('aria-label', `Remove ${there}`); row.append(' ', b); }
    return row;
  }
  function styles() {
    const box = make('div'), usual = document.createElement('select'); usual.setAttribute('aria-label', 'The style to start from');
    const options = () => { usual.replaceChildren(...[['', 'As the kind of event suggests'], ...state.styles.filter(s => !draft.styles.allowed.length || draft.styles.allowed.includes(s.key)).map(s => [s.key, s.name])].map(([v, t]) => { const o = make('option', t); o.value = v; return o; })); usual.value = draft.styles.usual || ''; };
    for (const s of state.styles) {
      const tick = document.createElement('input'); tick.type = 'checkbox'; tick.checked = !draft.styles.allowed.length || draft.styles.allowed.includes(s.key);
      tick.onchange = () => {
        const on = state.styles.filter((_, n) => box.querySelectorAll('input')[n].checked).map(x => x.key); if (!on.length) { tick.checked = true; return; }     // one at least
        draft.styles.allowed = on.length === state.styles.length ? [] : on; if (draft.styles.usual && !on.includes(draft.styles.usual)) draft.styles.usual = null; options(); touched();
      };
      const l = make('label'); l.append(tick, s.name); box.append(l, ' ');
    }
    options(); usual.onchange = () => { draft.styles.usual = usual.value || null; touched(); };
    return [box, labelled('Start from', usual)];
  }
  function sayState(text, kind) {
    const line = panel.querySelector('#brand-state'); if (!line) return;
    [line.textContent, line.className] = text ? [text, kind] : changed() ? ['Changes not saved yet.', 'recording-warning'] : draft ? ['Saved.', 'activity done'] : ['', ''];
    const save = panel.querySelector('#brand-save'); if (save) save.disabled = busy || !changed();
  }

  // -- the page
  function paint() {
    const line = make('p'); line.id = 'brand-state'; line.setAttribute('role', 'status');
    const template = document.createElement('a'); template.href = '/api/brands/template'; template.className = 'button'; template.textContent = 'Download the template'; template.download = '';
    if (window.concertDemo) template.onclick = event => { event.preventDefault(); concert.tell('In the demo there is nothing to download.'); };
    const get = make('p'); get.append(template, ' ', chooser('Load a brand kit', '.zip,.json,application/zip', load, 'primary'), ' ', button('Set one up by hand', async () => {
      if (!await leaving()) return;
      const said = await concert.ask({ title: 'New brand kit', text: 'The organisation it is for:', fields: [{ name: 'name', label: 'Name' }], ok: 'Start' }); if (said) change(() => post('/api/brands', { id: null, kit: { name: said.name } }));
    }));
    const out = [make('p', 'An organisation’s own fonts, colours, logo and wording for its credits. Send its marketing department the template; it comes back as one .zip to load here. Or set it up by hand.'), get, line];
    if (state.kits.length) {
      const usual = document.createElement('select'); for (const [v, t] of [['', 'No brand: the styles’ own look'], ...state.kits.map(k => [k.id, k.name])]) { const o = make('option', t); o.value = v; usual.append(o); }
      usual.value = state.usual || ''; usual.onchange = () => change(() => post('/api/brands/usual', { id: usual.value || null }), true);
      out.push(labelled('Shows wear, unless their credits say otherwise', usual));
      const pick = document.createElement('select'); for (const k of state.kits) { const o = make('option', k.name); o.value = k.id; pick.append(o); } pick.value = chosen;
      pick.onchange = async () => { if (await leaving()) open(pick.value); else pick.value = chosen; };
      const choose = labelled('Brand kit', pick); choose.className = 'brand-pick'; out.push(choose);
    }
    if (draft) {
      const save = button('Save the brand kit', () => change(() => post('/api/brands', { id: chosen, kit: draft })), 'primary'); save.id = 'brand-save';
      const where = document.createElement('select'); for (const [v, t] of WHERE) { const o = make('option', t); o.value = v; where.append(o); } where.value = draft.logo.where; where.onchange = () => { draft.logo.where = where.value; touched(); };
      const capitals = document.createElement('input'); capitals.type = 'checkbox'; capitals.checked = draft.wording.capitals; capitals.onchange = () => { draft.wording.capitals = capitals.checked; touched(); };
      const capitalsLabel = make('label'); capitalsLabel.append(capitals, 'Capitals where a style has them');
      const actions = make('p'), take = document.createElement('a'); take.href = `/api/brands/export?id=${encodeURIComponent(chosen)}`; take.className = 'button'; take.textContent = 'Download as a file'; take.download = '';
      if (window.concertDemo) take.onclick = template.onclick;
      actions.append(save, ' ', take, ' ', button('Remove this kit', async () => { if (await concert.sure(`Remove ${kit().name}? Its fonts and logo are deleted from this computer. Credits that wear it go back to the styles’ own look; videos already made stay as they are.`, { ok: 'Remove', danger: true })) change(() => post('/api/brands/remove', { id: chosen })); }, 'danger'));
      const shapes = make('p', '', 'credit-shapes'); for (const [key, text] of [['wide', 'Wide 16:9'], ['tall', 'Tall 9:16']]) { const b = button(text, () => { shape = key; looks = null; for (const each of shapes.children) each.setAttribute('aria-pressed', String(each === b)); paintLooks(); lookSoon(0); }); b.setAttribute('aria-pressed', String(shape === key)); shapes.append(b); }
      const looksBox = make('div'); looksBox.id = 'brand-looks';
      out.push(field('Name', draft.name, v => { draft.name = v; }, 60),
        group('Fonts', make('small', '.ttf or .otf, one weight each. One alone is used for everything. Check that each font’s licence covers video.'), ...SLOTS.map(([slot, name]) => fileRow(slot, name))),
        group('Colours', make('small', 'As #rrggbb. The background and the text go together. A show cannot change a brand’s colours.'), colour('background', 'Background', '#101820'), colour('text', 'Text', '#ffffff'), colour('accent', 'Headings', '#d8b26a')),
        group('Logo', make('small', 'A PNG with a clear background, in the version made for your background colour. Where a corner cannot hold it, it goes at the end.'), fileRow('logo', 'Logo'), labelled('Where', where),
          number('Width on its own picture, % of the picture', 'logo', 'width', 5, 90), number('Clear space round it, % of its width', 'logo', 'clear', 0, 50), number('Never narrower than, pixels at 1920 × 1080', 'logo', 'smallest', 0, 1600)),
        group('Wording', ...state.sections.map(s => field(s.heading, draft.wording[s.key], v => { draft.wording[s.key] = v; }, 40, s.heading)), field('A last line on every video', draft.wording.closing, v => { draft.wording.closing = v; }, 200, '© …'), capitalsLabel),
        group('Styles allowed', ...styles()), actions, make('h3', 'How it looks'), make('small', 'With made-up names. Everyone in a section is shown at the same size, whatever the kit.'), shapes, looksBox);
    }
    panel.replaceChildren(...out); if (draft) paintLooks(); sayState();
  }
  async function shown() {
    if (part !== '/brand' || !csrf || busy || changed()) return;
    let got; try { got = await api('/api/brands'); } catch (error) { if (!state) panel.replaceChildren(make('p', error.message, 'recording-warning')); return; }
    if (part === '/brand' && !changed()) { state = got; open(decodeURIComponent(location.hash.slice(1)) || chosen || got.usual); }
  }
  document.addEventListener('brand-shown', shown);
  window.addEventListener('beforeunload', event => { if (changed()) event.preventDefault(); });
})();
