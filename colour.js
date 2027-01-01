'use strict';
// The Colour page (colour.py): white balance and exposure on the phones, set alike, and a LUT per
// camera made from a colour chart. The administrator's only. Uses app.js's api(), node(), editing(), part and role.
(() => {
  const panel = document.querySelector('#colour');
  if (!panel) return;
  const PRESETS = { incandescent: 'incandescent (~2850 K)', warm_fluorescent: 'warm fluorescent (~3000 K)', fluorescent: 'fluorescent (~4150 K)', daylight: 'daylight (~5500 K)', cloudy: 'cloudy (~6500 K)', twilight: 'twilight (~7000 K)', shade: 'shade (~7500 K)' };
  const CORNERS = ['top left (brown patch)', 'top right (bluish green)', 'bottom right (black)', 'bottom left (white)'];
  let state = null, said = '', busy = false, drawn = false, fitReady = () => {};
  const chosen = new Set();            // cameras the settings go to; empty means all
  const corners = {};                  // camera id -> [[x, y], ...] as clicked, 0-1 of its picture
  const boxes = {};                    // camera id -> [x0, y0, x1, y1]: the view the cameras share, for matching without a chart
  const boxStart = {};                 // camera id -> the first corner of a box being drawn
  const form = { wb_mode: 'kelvin', wb_kelvin: 5600, wb_preset: 'daylight', ae_mode: 'lock', ae_compensation: 0, exposure_us: 16667, iso: 200, kind: 'scene', reference: 'chart' };
  const status = node('div', ''), settings = node('div', ''), calibration = node('div', ''), chart = node('div', ''), setups = node('div', ''), message = node('p', '');
  panel.append(node('h2', 'Colour'), setups, settings, status, chart, calibration, message);
  let newSetup = '';

  async function ask(path, body, done) {
    busy = true; said = 'Working…'; paint();
    try {
      const answer = await api(path, { method: 'POST', body: JSON.stringify(body) });
      if (answer.colour) state = answer.colour;
      said = done ? done(answer) : '';
    } catch (error) { said = error.message; }
    busy = false; paint(true);
  }
  const openPicture = new Set();              // the network cameras whose "Its picture" is unfolded
  const named = id => state?.cameras.find(c => c.id === id)?.name || id;
  const when = seconds => seconds ? new Date(seconds * 1000).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const outcomeLine = cameras => Object.entries(cameras).map(([id, r]) => `${named(id)}: ${typeof r === 'string' ? r : r.problem ? r.problem : r.state ? `${r.state === 'SUCCEEDED' ? 'set' : r.state.toLowerCase()}${r.error ? ` (${r.error})` : ''}${r.note ? ` — ${r.note}` : ''}` : r.delta_e ? `ΔE ${r.delta_e.before.mean} → ${r.delta_e.after.mean} (worst ${r.delta_e.after.max})${r.reference ? ', the reference' : ''}${r.warnings?.length ? ` — ${r.warnings.join('; ')}` : ''}` : r.ok ? `picture ${r.width}×${r.height}` : r.problem || 'done'}`).join(' · ');

  // What Match the cameras by themselves did, a camera a line.
  const matched = match => `Matched to ${match.reference}${match.checked ? ', each camera looked at by the AI first' : ' (no AI to look whether they show the same thing: check them yourself)'}. `
    + (match.left_out?.length ? `Left out of colour matching: ${match.left_out.join(', ')}. ` : '')
    + Object.values(match.cameras).map(c => `${c.name}: ${c.problem ? c.problem : c.own_only ? 'matched by its own settings, with no correction over them (a chart is what would tell one)' : `ΔE ${c.delta_e.before.mean} → ${c.delta_e.after.mean}, ${window.concert.obsOn() ? 'in OBS' : 'in use'}`}`
      + (c.camera ? `; its own settings ${c.camera.why || (c.camera.changed ? `set to ${c.camera.now}` : `left at ${c.camera.now}`)}${c.camera.left?.length ? ` (${c.camera.left.join('; ')})` : ''}` : '')).join('. ');

  function select(options, value, change, label) {
    const pick = document.createElement('select'); pick.setAttribute('aria-label', label);
    for (const [v, text] of options) { const option = node('option', text); option.value = v; option.selected = String(v) === String(value); pick.append(option); }
    pick.onchange = () => { change(pick.value); paint(true); };
    return pick;
  }
  function number(value, min, max, step, change, label) {
    const box = document.createElement('input'); box.type = 'number'; box.min = min; box.max = max; box.step = step; box.value = value; box.size = 6; box.setAttribute('aria-label', label);
    box.onchange = () => change(Number(box.value));
    return box;
  }

  // -- white balance and exposure, sent to the chosen cameras ------------------------------------------------
  function paintSettings() {
    settings.replaceChildren();
    const targets = node('p', 'Cameras: ');
    for (const camera of state.cameras) {
      const tick = document.createElement('input'); tick.type = 'checkbox'; tick.checked = !chosen.size || chosen.has(camera.id); tick.disabled = !camera.online;
      tick.onchange = () => { if (!chosen.size) state.cameras.forEach(c => chosen.add(c.id)); tick.checked ? chosen.add(camera.id) : chosen.delete(camera.id); if (chosen.size === state.cameras.length) chosen.clear(); };
      const label = node('label', ` ${camera.name} `); label.prepend(tick); targets.append(label);
    }
    settings.append(targets);
    const wb = node('p', 'White balance ');
    wb.append(select([['kelvin', 'set in kelvin'], ['preset', 'a preset'], ['lock', 'lock on what it sees now (a grey card)'], ['auto', 'automatic']], form.wb_mode, v => { form.wb_mode = v; }, 'White balance'));
    if (form.wb_mode === 'kelvin') wb.append(node('span', ' '), number(form.wb_kelvin, 2000, 10000, 50, v => { form.wb_kelvin = v; }, 'Kelvin'), node('span', ' K'));
    if (form.wb_mode === 'preset') wb.append(node('span', ' '), select(Object.entries(PRESETS), form.wb_preset, v => { form.wb_preset = v; }, 'Preset'));
    const sendWb = node('button', 'Set white balance'); sendWb.disabled = busy;
    sendWb.onclick = () => send({ wb_mode: form.wb_mode, ...(form.wb_mode === 'kelvin' ? { wb_kelvin: form.wb_kelvin } : {}), ...(form.wb_mode === 'preset' ? { wb_preset: form.wb_preset } : {}) },
      form.wb_mode === 'lock' ? 'Each camera settles on what it sees, then holds it: point them all at the same grey card first.' : '');
    wb.append(node('span', ' '), sendWb); settings.append(wb);
    const ae = node('p', 'Exposure ');
    ae.append(select([['lock', 'lock on what it sees now'], ['auto', 'automatic'], ['manual', 'shutter and ISO by hand']], form.ae_mode, v => { form.ae_mode = v; }, 'Exposure'));
    if (form.ae_mode !== 'manual') ae.append(node('span', ' compensation '), number(form.ae_compensation, -24, 24, 1, v => { form.ae_compensation = v; }, 'Exposure compensation steps'), node('span', ' steps'));
    else ae.append(node('span', ' shutter 1/'), number(Math.round(1e6 / form.exposure_us), 30, 8000, 1, v => { form.exposure_us = Math.round(1e6 / Math.max(30, v)); }, 'Shutter, 1/x second'),
      node('span', ' s, ISO '), number(form.iso, 25, 12800, 1, v => { form.iso = v; }, 'ISO'));
    const sendAe = node('button', 'Set exposure'); sendAe.disabled = busy;
    sendAe.onclick = () => send({ ae_mode: form.ae_mode, ...(form.ae_mode === 'manual' ? { exposure_us: form.exposure_us, iso: form.iso } : { ae_compensation: form.ae_compensation }) });
    ae.append(node('span', ' '), sendAe); settings.append(ae);
    settings.append(node('small', 'One kelvin for every camera is the usual choice (5600 K for daylight or LED stage light, 3200 K for tungsten). A phone that cannot be set in kelvin takes its nearest preset and says so. A lock is kept across stream restarts. A network camera is set too once “may set its picture” is ticked for it below: a kelvin or automatic, and automatic exposure with compensation; left on automatic white balance it moves with the lights, and no match with it lasts.'));
  }
  async function send(parameters, warning) {
    if (warning && !await concert.sure(warning)) return;
    const cameras = chosen.size ? [...chosen] : 'all';
    ask('/api/colour/settings', { cameras, settings: parameters, fallback: true }, answer => outcomeLine(answer.cameras));
  }

  // -- what each camera does now, and its calibration ------------------------------------------------------------
  function paintStatus() {
    status.replaceChildren();
    const table = document.createElement('table'); table.className = 'colour-table';
    const head = document.createElement('tr');
    for (const title of ['Camera', 'White balance', 'Exposure', 'Supports', 'Calibration', window.concert.obsOn() ? 'LUT in OBS' : 'LUT in use']) head.append(node('th', title));
    table.append(head);
    for (const camera of state.cameras) {
      const row = document.createElement('tr'), c = camera.colour, a = c?.actual, s = camera.support;
      row.append(node('td', `${camera.name} · ${camera.lens}${camera.online ? '' : ' (offline)'}`));
      const trim = c?.trim && (c.trim.red || c.trim.blue) ? ` (red ${c.trim.red > 0 ? '+' : ''}${c.trim.red}, blue ${c.trim.blue > 0 ? '+' : ''}${c.trim.blue})` : '';
      const wb = !c ? 'not reported' : `${c.wb_mode === 'kelvin' ? `${c.wb_kelvin} K` : c.wb_mode === 'preset' ? (c.wb_preset || '').replace('_', ' ') : c.network && c.wb_mode === 'lock' ? 'by hand' : c.wb_mode}${trim}${c.wb_state && c.wb_state !== 'set' ? ` (${c.wb_state})` : ''}${a?.kelvin_estimate ? ` · at about ${a.kelvin_estimate} K` : ''}`;
      const ex = !c ? 'not reported' : `${c.ae_mode}${c.ae_mode !== 'manual' && c.ae_compensation ? ` ${c.ae_compensation > 0 ? '+' : ''}${c.ae_compensation}` : ''}${c.ae_state && c.ae_state !== 'set' ? ` (${c.ae_state})` : ''}${a?.exposure_us ? ` · 1/${Math.round(1e6 / a.exposure_us)} s, ISO ${a.iso}` : ''}`;
      const wbCell = node('td', wb), exCell = node('td', ex);
      if (c?.error) { wbCell.className = 'recording-warning'; wbCell.title = c.error; wbCell.append(node('div', c.error)); }
      row.append(wbCell, exCell);
      if (s?.network) {
        // A network camera: set on the camera itself, and only once that is allowed for it (netcolour.py).
        const cell = node('td', !s.has_address ? 'no control address (its card on Cameras)' : !s.answers ? 'its settings not read yet' : `kelvin ${s.kelvin[0]}–${s.kelvin[1]}, exposure compensation`);
        if (s.has_address) {
          const tick = document.createElement('input'); tick.type = 'checkbox'; tick.checked = !!s.allowed; tick.disabled = busy;
          tick.onchange = () => ask('/api/colour/camera', { camera: camera.id, allow: tick.checked }, () => tick.checked ? `${camera.name}: its own white balance and exposure may be set from here, and are brought to the other cameras’ by Calibrate colour.` : `${camera.name}: read only; matched by its LUT alone.`);
          const label = node('label', ' may set its picture'); label.prepend(tick); label.title = 'Lets the manager set this camera’s own white balance and exposure: from Set white balance above, and to match the other cameras while Calibrate colour shows the chart.';
          cell.append(node('br', ''), label);
          // Its own picture, a setting at a time, as its own page has them (netcolour.PICTURE): only once allowed.
          if (s.allowed && s.picture?.length) {
            const fold = document.createElement('details'); fold.className = 'fold'; fold.open = openPicture.has(camera.id);
            fold.ontoggle = () => fold.open ? openPicture.add(camera.id) : openPicture.delete(camera.id);
            fold.append(node('summary', 'Its picture'));
            const wanted = {};
            for (const item of s.picture) {
              const line = node('div', `${item.label} `);
              if (item.options) line.append(select(item.options, item.value, v => { wanted[item.key] = Number(v); }, `${camera.name}: ${item.label}`));
              else if ('shown' in item) line.append(number(item.shown, item.least - 10, item.most - 10, 1, v => { wanted[item.key] = v + 10; }, `${camera.name}: ${item.label}`));
              else line.append(number(item.value, item.least, item.most, 1, v => { wanted[item.key] = v; }, `${camera.name}: ${item.label}`), node('small', ` ${item.least}–${item.most}`));
              fold.append(line);
            }
            const set = node('button', 'Set its picture'); set.disabled = busy;
            set.onclick = () => Object.keys(wanted).length ? ask('/api/colour/camera/picture', { camera: camera.id, settings: wanted }, answer => outcomeLine(answer.cameras)) : (said = 'Change a setting first.', paint());
            fold.append(set, node('small', ' Set on the camera itself and kept through a power cut. A match made before no longer stands: match again.'));
            cell.append(fold);
          }
        }
        row.append(cell);
      } else
      row.append(node('td', !s ? 'app too old' : [s.wb_kelvin ? 'kelvin' : 'no kelvin', s.wb_lock ? 'WB lock' : null, s.manual_exposure ? 'shutter/ISO' : s.ae_lock ? 'AE lock' : null].filter(Boolean).join(', ')));
      const cal = camera.calibration;
      const calCell = node('td', cal ? `${when(cal.when)} · ${cal.kind === 'chart' ? 'chart' : cal.kind === 'scene' ? 'scene' : 'grey card'} → ${cal.target_name} · ΔE ${cal.delta_e.before.mean} → ${cal.delta_e.after.mean} (worst ${cal.delta_e.after.max})${cal.reference ? ' · reference' : ''}` : camera.other_lenses.length ? `only on ${camera.other_lenses.map(r => r.lens).join(', ')}` : 'not calibrated');
      if (cal?.warnings?.length) { calCell.className = 'recording-warning'; calCell.append(node('div', cal.warnings.join('; '))); }
      // Left out of colour matching by the view (leftout.py): its view is its own, as Get ready proposed or as set here.
      const apart = camera.left_out;
      const leave = node('button', apart ? 'Put it back' : 'Leave it out of colour matching'); leave.disabled = busy;
      leave.title = apart ? 'Matched with the others by the view again, from the next match on' : 'For a camera whose view is its own (over the drums, facing the other way): the match by the view leaves it alone, and it keeps its own colours. The chart by the beacon may still match it.';
      leave.onclick = () => ask('/api/colour/left-out', { camera: camera.id, left_out: !apart }, () => apart ? `${camera.name}: back in colour matching.` : `${camera.name}: left out of colour matching; it keeps its own colours.`);
      const line = node('div', apart ? `Left out of colour matching: its view is its own (by ${apart.by}, ${when(apart.at)}). ` : '');
      line.append(leave); calCell.append(line);
      row.append(calCell);
      const obs = node('td', camera.in_obs ? (camera.in_obs.for_this_lens ? 'on' : 'on, but not this lens’s latest') : 'off');
      if (camera.in_obs && !camera.in_obs.for_this_lens) obs.className = 'recording-warning';
      const on = node('button', camera.in_obs?.for_this_lens ? 'Update' : 'On'); on.disabled = busy || !cal || cal.reference;
      on.onclick = () => ask('/api/colour/obs', { cameras: [camera.id], on: true }, answer => outcomeLine(answer.cameras));
      const off = node('button', 'Off'); off.disabled = busy || !camera.in_obs;
      off.onclick = () => ask('/api/colour/obs', { cameras: [camera.id], on: false }, answer => outcomeLine(answer.cameras));
      obs.append(node('span', ' '), on, off); row.append(obs);
      table.append(row);
    }
    status.append(table);
  }

  // -- calibrating from a chart or grey card ---------------------------------------------------------------------------
  function picture(camera) {
    const frame = node('div', ''); frame.className = 'colour-picture';
    const scene = form.kind === 'scene';
    const image = document.createElement('img'); image.alt = scene ? `${camera.name}: click two corners of a box round the view the cameras share` : `${camera.name}: click the ${form.kind === 'chart' ? 'chart’s patch area' : 'grey card’s'} corners`;
    image.src = `/api/colour/preview/${encodeURIComponent(camera.id)}?at=${camera.capture.when}`;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 1 1'); svg.setAttribute('preserveAspectRatio', 'none');
    const draw = () => {
      svg.replaceChildren();
      const box = boxes[camera.id], start = boxStart[camera.id];
      const points = !scene ? corners[camera.id] || [] : box ? [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]] : start ? [start] : [];
      if (points.length > 1) { const outline = document.createElementNS(svg.namespaceURI, 'polygon'); outline.setAttribute('points', points.map(p => p.join(',')).join(' ')); outline.setAttribute('class', 'colour-outline'); svg.append(outline); }
      points.forEach(([x, y]) => { const dot = document.createElementNS(svg.namespaceURI, 'circle'); dot.setAttribute('cx', x); dot.setAttribute('cy', y); dot.setAttribute('r', 0.008); dot.setAttribute('class', 'colour-corner'); svg.append(dot); });
    };
    image.onclick = event => {
      const at = [event.offsetX / image.clientWidth, event.offsetY / image.clientHeight].map(v => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000);
      if (scene) {
        // Two clicks make a box: the first starts it, the second finishes it; a third starts again.
        if (!boxStart[camera.id] || boxes[camera.id]) { boxStart[camera.id] = at; delete boxes[camera.id]; }
        else { const [x, y] = boxStart[camera.id]; boxes[camera.id] = [Math.min(x, at[0]), Math.min(y, at[1]), Math.max(x, at[0]), Math.max(y, at[1])]; delete boxStart[camera.id]; }
        draw(); hint.textContent = hintFor(camera); fitReady(); return;
      }
      const points = corners[camera.id] && corners[camera.id].length < 4 ? corners[camera.id] : (corners[camera.id] = []);
      points.push([event.offsetX / image.clientWidth, event.offsetY / image.clientHeight].map(v => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000));
      draw(); hint.textContent = hintFor(camera); fitReady();
    };
    const hint = node('small', hintFor(camera));
    draw(); frame.append(image, svg);
    const box = node('div', ''); box.className = 'colour-camera';
    const clear = node('button', scene ? 'Whole picture' : 'Clear corners'); clear.onclick = () => { if (scene) { delete boxes[camera.id]; delete boxStart[camera.id]; } else delete corners[camera.id]; draw(); hint.textContent = hintFor(camera); fitReady(); };
    box.append(node('h3', `${camera.name} · ${camera.lens}`), frame, hint, clear);
    return box;
  }
  function hintFor(camera) {
    if (form.kind === 'scene') return boxes[camera.id] ? 'Only what is inside the box is compared. Click again to draw another.' : boxStart[camera.id] ? 'Now click the opposite corner of the box.'
      : 'Only the view it shares with the camera it is matched to is compared: found in the two pictures by itself (a camera whose shared view cannot be found is not matched). To choose it yourself, click two corners of a box round the view they share.';
    const n = (corners[camera.id] || []).length;
    if (n === 4) return 'Corners set. Click again to start over.';
    return form.kind === 'chart' ? `Click the corners of the patch area, going round: next the ${CORNERS[n]}. (Any starting corner works: the greys are found.)` : `Click the four corners of the grey card (${4 - n} to go).`;
  }
  function paintCalibration() {
    calibration.replaceChildren(node('h3', 'Calibrate colour'));
    const scene = form.kind === 'scene';
    if (scene && (form.reference === 'chart' || !state.cameras.some(c => c.id === form.reference))) form.reference = (state.cameras.find(c => c.online && c.capture) || state.cameras.find(c => c.capture) || state.cameras[0])?.id;
    const choose = node('p', '');
    choose.append(node('span', 'From '), select([['scene', 'the scene in front of them (no chart)'], ['chart', 'an X-Rite ColorChecker (24 patches)'], ['grey', 'a plain grey card (white balance and exposure only)']], form.kind, v => { form.kind = v; }, 'Calibrate from'),
      node('span', ' make them '),
      select([...(scene ? [] : [['chart', form.kind === 'chart' ? 'accurate: the chart’s own colours' : 'neutral at 18% grey']]), ...state.cameras.map(c => [c.id, `match ${c.name}`])], form.reference, v => { form.reference = v; }, 'Target'));
    calibration.append(choose);
    const how = document.createElement('details'); how.className = 'fold'; how.append(node('summary', 'How this works'), node('small', scene
      ? 'Point every camera at the same thing (the stage, as lit for the show, with some grey and some colour in it), set white balance and exposure above first, then take pictures. Box the view they share on each picture if they frame it differently. The cameras are made to look like the one chosen; nothing is made "accurate" without a chart. Its ΔE scores are rougher than a chart’s: a drop by half or more is a good match. Run it again whenever the light changes.'
      : 'Light the chart as the stage will be, point every camera at it (filling a fair part of the picture, with no glare), set white balance and exposure above first, then take pictures. Run it again whenever the light changes.'));
    calibration.append(node('small', scene ? 'Point every camera at the same thing, set white balance and exposure above, then take pictures.' : 'Light the chart as the stage will be, point every camera at it, set white balance and exposure above, then take pictures.'), how);
    const take = node('button', window.concert.obsOn() ? 'Take pictures from OBS' : 'Take pictures'); take.disabled = busy;
    take.onclick = () => ask('/api/colour/capture', { cameras: chosen.size ? [...chosen] : 'all' }, answer => {
      for (const camera of state.cameras) {
        const before = camera.calibration?.corners; if (!before || !answer.cameras[camera.id]?.ok) continue;
        if (camera.calibration.kind === 'scene') { if (!boxes[camera.id]) boxes[camera.id] = before; } else if (!corners[camera.id]) corners[camera.id] = before;
      }
      return outcomeLine(answer.cameras) + (scene ? '. Box the shared view if needed, then Match.' : '. Click each chart’s corners, then Calibrate.');
    });
    // Matching on the scene uses the pictures taken together: those within ten minutes of the latest.
    const latest = Math.max(0, ...state.cameras.map(c => c.capture?.when || 0));
    const ready = () => state.cameras.filter(c => c.capture && (scene ? latest - c.capture.when < 600 : (corners[c.id] || []).length === 4));
    const fit = node('button', '');
    fitReady = () => { const n = ready(); const others = n.filter(c => c.id !== form.reference).length;
      fit.textContent = scene ? `Match ${others} camera${others === 1 ? '' : 's'} to ${named(form.reference)}` : `Calibrate ${n.length} camera${n.length === 1 ? '' : 's'}`;
      fit.disabled = busy || !n.length || (form.reference !== 'chart' && !n.some(c => c.id === form.reference)) || (scene && !others); };
    fitReady();
    fit.onclick = () => ask('/api/colour/calibrate', scene ? { kind: 'scene', reference: form.reference, cameras: ready().map(c => c.id), corners: Object.fromEntries(ready().filter(c => boxes[c.id]).map(c => [c.id, boxes[c.id]])) }
      : { kind: form.kind, reference: form.reference, corners: Object.fromEntries(ready().map(c => [c.id, corners[c.id]])) },
      answer => outcomeLine(answer.cameras) + (Object.values(answer.cameras).some(r => r.delta_e) ? `. Put the LUTs ${window.concert.obsOn() ? 'in OBS' : 'on the pictures'} when they look right.` : ''));
    const apply = node('button', window.concert.obsOn() ? 'Put every LUT in OBS' : 'Put every LUT on the pictures'); apply.disabled = busy || !state.cameras.some(c => c.calibration && !c.calibration.reference);
    apply.onclick = () => ask('/api/colour/obs', { cameras: state.cameras.filter(c => c.calibration && !c.calibration.reference).map(c => c.id), on: true }, answer => outcomeLine(answer.cameras));
    // Pictures from an earlier light: seen 2026-11-22, three evening matches fitted on 13:51's pictures, none the wiser.
    const oldest = Math.min(...ready().map(c => c.capture.when)), age = Date.now() / 1000 - oldest;
    const stale = ready().length && age > 15 * 60 ? node('p', `These pictures were taken ${age >= 5400 ? `${Math.round(age / 3600)} h` : `${Math.round(age / 60)} min`} ago, at ${when(oldest)}: a match fitted on them is of the light then. Take pictures${window.concert.obsOn() ? ' from OBS' : ''} again first, or use Match the cameras by themselves.`) : null;
    if (stale) stale.className = 'recording-warning';
    calibration.append(node('p', ''), take, fit, apply, ...(stale ? [stale] : []));
    // The whole match in one go, with nobody at a phone (Calibrate.match): what the steps above do by hand.
    const alone = node('p', '');
    const go = node('button', 'Match the cameras by themselves'); go.disabled = busy || state.cameras.filter(c => c.online).length < 2;
    go.onclick = () => ask('/api/colour/match', { cameras: chosen.size ? [...chosen] : 'all', ...(scene && form.reference !== 'chart' ? { reference: form.reference } : {}) }, answer => matched(answer.match));
    alone.append(go, node('small', ' Point the cameras at the same view first. It locks the camera the others are matched to afresh on the light now (a lock kept from earlier is taken again), takes new pictures, has the AI look whether each camera shows the same thing (when the AI is set up), sets a network camera’s own white balance and exposure where that is allowed, then fits each LUT and puts the good ones ' + (window.concert.obsOn() ? 'in OBS' : 'on the pictures') + '. About a minute.'));
    calibration.append(alone);
    const grid = node('div', ''); grid.className = 'colour-pictures';
    for (const camera of state.cameras) if (camera.capture) grid.append(picture(camera));
    calibration.append(grid);
    calibration.append(node('small', 'Each LUT is also put beside every recording’s camera files, for Resolve, Premiere or Final Cut.'));
  }

  // -- the colour chart standing by the stage beacon (chartwatch.py) -------------------------------------------------
  const stops = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`;
  const chartMatched = m => m.why ? m.why : `Matched to ${m.reference} on the chart${m.by && m.by.startsWith('by itself') ? ' by itself' : ''}. `
    + (m.released ? `${m.released.name}’s white balance was held where it gave the chart a cast: let go to automatic first. ` : '')
    + (m.reference_cast ? `${m.reference_cast}. ` : '') + Object.values(m.cameras).map(c => `${c.name}: ${c.problem ? c.problem : `ΔE ${c.delta_e.before.mean} → ${c.delta_e.after.mean}${c.in_obs ? (window.concert.obsOn() ? ', in OBS' : ', in use') : ''}`}`
    + (c.camera ? `; its own settings ${c.camera.why || (c.camera.changed ? `set to ${c.camera.now}` : `left at ${c.camera.now}`)}` : '')).join('. ');
  function paintChart() {
    chart.replaceChildren(node('h3', 'The colour chart by the beacon'));
    const c = state.chart;
    if (!c) return;
    const last = c.last, cams = last ? Object.values(last.cameras || {}) : [];
    chart.append(node('small', 'An X-Rite ColorChecker left standing beside the stage beacon, where the cameras see it. Each camera’s picture is looked over for it (no corners to click), and it is read ' + (window.concert.obsOn() ? 'as OBS shows it ' : '') + 'after every beacon run'
      + (c.minutes ? ` and every ${c.minutes} minutes` : '') + '. Each camera is set against the reference camera on it (not against the chart’s printed colours, which two cameras miss alike in the cyans). '
      + `A camera more than ${c.thresholds.drift_de} ΔE further off than its last match left it (and at least ${c.thresholds.floor_de}) is matched again${c.auto ? ' by itself' : ' when asked'}; never while it is on programme.`));
    const line = node('p', '');
    const on = document.createElement('input'); on.type = 'checkbox'; on.checked = c.on; on.disabled = busy;
    on.onchange = () => ask('/api/colour/chart/settings', { on: on.checked }, () => on.checked ? 'The chart by the beacon is read again.' : 'The chart by the beacon is no longer read.');
    const onLabel = node('label', ' Read it '); onLabel.prepend(on);
    const auto = document.createElement('input'); auto.type = 'checkbox'; auto.checked = c.auto; auto.disabled = busy;
    auto.onchange = () => ask('/api/colour/chart/settings', { auto: auto.checked }, () => auto.checked ? 'A camera that drifts is matched again by itself, off programme.' : 'A camera that drifts is said, and matched when asked.');
    const autoLabel = node('label', ' match a camera again by itself when it drifts '); autoLabel.prepend(auto);
    line.append(onLabel, autoLabel, node('span', ' every '),
      select([[0, 'only after a beacon run'], [5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, 'hour']], c.minutes, v => ask('/api/colour/chart/settings', { minutes: Number(v) }), 'How often the chart is read'),
      node('span', ' · reference '),
      select([['', 'the latest match’s, else the first phone'], ...state.cameras.map(k => [k.id, k.name])], c.reference || '', v => ask('/api/colour/chart/settings', { reference: v || null }), 'The camera the others are matched to on the chart'));
    chart.append(line);
    if (!last) chart.append(node('p', 'Not read yet.'));
    else {
      chart.append(node('p', `Read at ${when(last.at)} (${last.why})${last.reference ? `, against ${last.reference.name}` : ''}${last.reason ? `: ${last.reason}` : ''}.`));
      if (cams.length) {
        const table = document.createElement('table'); table.className = 'colour-table';
        const head = document.createElement('tr');
        for (const title of ['Camera', 'The chart in its picture', 'ΔE from the reference', 'Light and tint', '']) head.append(node('th', title));
        table.append(head);
        for (const e of cams.sort((a, b) => a.slot - b.slot)) {
          const row = document.createElement('tr');
          row.append(node('td', `${e.name}${e.reference ? ' · reference' : ''}${e.on_programme ? ' · on programme' : ''}`));
          const where = node('td', e.found ? `${e.how === 'where it was' ? 'where it was' : 'found'} (patches ${e.pitch_px} px)${e.lut_hides ? ', with its LUT off: through its LUT it does not look like the chart' : ''}` : e.problem || 'not found');
          if (e.trouble) { where.className = 'recording-warning'; where.append(node('div', e.trouble)); }
          row.append(where);
          const due = e.due && e.due[0];
          const off = node('td', e.delta_e ? `${e.delta_e.mean} (worst ${e.delta_e.max}, ${e.delta_e.worst})${e.matched_after != null ? ` · its match left ${e.matched_after}` : ''}` : e.reference ? '—' : e.against || '');
          if (due) { off.className = 'recording-warning'; off.append(node('div', `drifted: ${e.due[1]}`)); }
          row.append(off, node('td', e.delta_e ? `${e.words} (light ${stops(e.light)}, red ${stops(e.red)}, blue ${stops(e.blue)} stops)` : ''));
          const act = node('td', '');
          if (!e.reference && e.found && !e.trouble) { const go = node('button', 'Match now'); go.disabled = busy || e.on_programme; go.onclick = () => ask('/api/colour/chart/match', { cameras: [e.id] }, answer => chartMatched(answer.match)); act.append(go); }
          const again = node('button', 'Look for it again'); again.disabled = busy; again.title = 'Forget where its chart was found: its whole picture is looked over at the next reading';
          again.onclick = () => ask('/api/colour/chart/forget', { camera: e.id }, () => `${e.name}: looked for over its whole picture at the next reading.`);
          act.append(again); row.append(act); table.append(row);
        }
        chart.append(table);
      }
    }
    if (c.matched) chart.append(node('p', `Last matched ${when(c.matched.at)}: ${chartMatched(c.matched)}`));
    const read = node('button', c.busy && c.doing === 'check' ? 'Reading…' : 'Read the chart now'); read.disabled = busy || c.busy;
    read.onclick = () => ask('/api/colour/chart/check', { search: true }, () => 'Read.');
    // One press: the chart read afresh in every picture, the reference checked for a cast first, every camera matched.
    const all = node('button', c.busy && c.doing === 'match' ? 'Matching…' : `Fix colours: match every camera to ${last?.reference?.name || 'the reference'} on the chart`); all.disabled = busy || c.busy;
    all.onclick = () => ask('/api/colour/chart/match', { cameras: 'all' }, answer => chartMatched(answer.match));
    chart.append(read, all);
  }

  // -- lighting setups: a set of LUTs for each light, one press to put every camera on one (lightsetups.py) ----------
  const setupSaid = answer => {
    const lines = Object.entries(answer.cameras || {}).map(([id, r]) => `${named(id)}: ${r.lut ? `its LUT from ${when(r.when)}` : r.none}`);
    const obs = answer.obs?.problem && window.concert.obsOn() ? ` OBS: ${answer.obs.problem}.` : '';
    return `Every camera on “${answer.setup}”. ${lines.join(' · ')}.${obs}`;
  };
  function paintSetups() {
    setups.replaceChildren(node('h3', 'Lighting setups'));
    const list = state.setups || [], light = state.light || {}, warning = light.warning, latest = light.latest;
    setups.append(node('small', 'A colour match is of the light it was made in. Each match is kept in the setup in use; another setup keeps its own LUTs, made in its own light. Putting the cameras on a setup changes every camera’s LUT at once, in the programme engine within a second' + (window.concert.obsOn() ? ' and in OBS while it is open' : '') + '. A camera with no LUT in a setup shows its own colours.'));
    if (warning) { const w = node('p', `! ${warning.said}`); w.className = 'recording-warning'; setups.append(w); }
    if (!list.length) setups.append(node('p', 'None yet: the first colour match makes one, named from the light it was made in.'));
    for (const setup of list) {
      const box = node('div', ''); box.className = 'colour-setup';
      const fit = latest?.setups?.[setup.name];
      const title = node('p', ''); title.append(node('strong', setup.name), node('span', setup.in_use ? ' · in use' : ` · last used ${when(setup.used || setup.made)}`),
        node('span', fit ? ` · the light now ${fit.score < 1 ? 'fits it' : 'is not its'} (${fitWords(fit)})` : ''));
      box.append(title);
      if (setup.note) box.append(node('small', setup.note));
      box.append(node('p', setup.cameras.map(c => `${c.name}: ${c.lut ? `LUT from ${when(c.when)}${c.light ? '' : ', its light not kept'}` : c.reference ? 'the reference, no LUT needed' : c.none}`).join(' · ')));
      const actions = node('p', '');
      if (!setup.in_use) {
        const use = node('button', `Put every camera on “${setup.name}”`); use.disabled = busy;
        use.onclick = () => ask('/api/colour/setups/use', { name: setup.name }, setupSaid);
        const drop = node('button', 'Delete'); drop.disabled = busy;
        drop.onclick = async () => { if (await concert.sure(`Delete the setup “${setup.name}” and its colour matches? Its LUT files are removed a week from now.`)) ask('/api/colour/setups/delete', { name: setup.name }, () => `“${setup.name}” deleted.`); };
        actions.append(use, node('span', ' '), drop, node('span', ' '));
      } else {
        const noted = node('button', 'The light now is this setup’s'); noted.disabled = busy;
        noted.title = 'Keep the light the cameras see now as what this setup’s LUTs are for: for a setup made before its light was kept, or when the LUTs have been judged by eye to suit this light';
        noted.onclick = () => ask('/api/colour/setups/light', {}, answer => `The light now kept as “${setup.name}”’s, for ${answer.cameras.map(named).join(', ')}.`);
        actions.append(noted, node('span', ' '));
      }
      const rename = node('button', 'Rename'); rename.disabled = busy;
      rename.onclick = async () => {
        const got = await concert.ask({ title: `Rename “${setup.name}”`, fields: [{ name: 'to', label: 'New name', value: setup.name }], ok: 'Rename' });
        if (got && got.to.trim() && got.to.trim() !== setup.name) ask('/api/colour/setups/rename', { name: setup.name, to: got.to.trim() }, answer => `Renamed “${answer.setup}”.`);
      };
      actions.append(rename); box.append(actions); setups.append(box);
    }
    const make = node('p', 'A new setup, for another light: ');
    const name = document.createElement('input'); name.type = 'text'; name.maxLength = 60; name.size = 16; name.placeholder = 'day, lamp, stage wash'; name.value = newSetup; name.setAttribute('aria-label', 'The new setup’s name');
    name.oninput = () => { newSetup = name.value; };
    const go = node('button', 'Make it and put every camera on it'); go.disabled = busy;
    go.onclick = async () => {
      const wanted = name.value.trim(); if (!wanted) return;
      if (!await concert.sure(`Make “${wanted}” and put every camera on it? Until the cameras are matched in this light (Fix colours, or Calibrate colour), each shows its own colours, with no LUT. The setup in use now keeps its LUTs.`)) return;
      newSetup = ''; ask('/api/colour/setups', { name: wanted, use: true }, answer => `${setupSaid(answer)} Match the cameras now: the match is kept in “${answer.setup}”.`);
    };
    make.append(name, node('span', ' '), go); setups.append(make);
    if (light.limits) setups.append(node('small', `Said on this page and the Live page when the cameras’ light has moved more than ${light.limits.stops} stop${light.limits.stops === 1 ? "" : "s"} or ${light.limits.warmth} in warmth from the setup in use’s for ${Math.round(light.limits.seconds / 60)} min (the middle of the cameras, read from their telemetry and from a small picture from the relay; never switched by itself).`));
  }
  const fitWords = fit => [fit.warmth != null ? `warmth ${stops(fit.warmth)}` : '', fit.stops != null ? `${stops(fit.stops)} stops` : ''].filter(Boolean).join(', ') + `, ${fit.cameras} camera${fit.cameras === 1 ? '' : 's'}`;

  function paint(all) {
    if (!state) return;
    if (all || !drawn) { paintSettings(); paintCalibration(); drawn = true; }
    paintStatus(); paintChart(); if (!editing(setups)) paintSetups();
    message.textContent = said; message.className = /cannot|not |fail|refus|error|No /i.test(said) ? 'recording-warning' : '';
  }
  async function refresh() {
    if (typeof part === 'undefined' || part !== '/colour' || role !== 'admin' || !csrf) { panel.hidden = part !== '/colour' || role !== 'admin'; return; }
    if (busy || editing(panel)) return;
    try { state = await api('/api/colour'); paint(false); } catch (error) { message.textContent = error.message; }
  }
  setInterval(refresh, 3000); refresh();
})();
