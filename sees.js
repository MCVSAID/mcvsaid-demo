'use strict';
// What each camera sees (camerasees.py, routes/sees.py), on the Cameras page in a fold below the cameras: a look started here (or
// by itself when channels are accepted at sound check), and for each camera what the vision model saw and what it would
// change in its "What it shows", accepted one at a time or every sure one at once. Also the instruments the mixing
// desk's confirmed channels carry that no camera shows. Nothing changes until a press. GET /api/cameras/sees every few
// seconds while the page shows (every second while a look is going on).
(() => {
  const panel = document.querySelector('#camera-sees');
  if (!panel) return;
  const fold = document.querySelector('#sees-fold');
  let state = null, said = '', busy = false, drawn = '', timer = null;
  const node = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
  const percent = v => `${Math.round(v * 100)}%`;
  const name = key => state?.names?.[key] || (key.startsWith('custom:') ? key.slice(7) : key.replace(/_/g, ' '));
  const list = keys => keys.length ? keys.map(name).join(' + ') : 'anyone';
  const ago = at => { const s = Date.now() / 1000 - at; return s < 90 ? `${Math.round(s)} s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`; };

  function paint() {
    if (!state) return;
    const key = JSON.stringify([state, said, busy]);
    if (key === drawn) return;
    drawn = key;
    const waiting = (state.cameras || []).filter(c => c.proposal).length;
    foldSaid('#sees-fold', [state.running ? 'looking…' : waiting ? `${waiting} suggestion${waiting === 1 ? '' : 's'} to accept or not` : 'suggests what each camera shows', 'not yet tried on concert pictures'].join(' · '));
    const parts = [];
    if (!state.supported) {
      parts.push(node('small', 'Suggesting what each camera shows is for live music and worship: elsewhere what a camera shows is a person’s part (a host, a guest), which a picture cannot tell.'));
      panel.replaceChildren(...parts); return;
    }
    const intro = node('p', 'The vision model looks at each camera’s picture a few times and suggests what it shows: a singer, the drums, the whole band, the audience. '
      + 'With channels confirmed at sound check it is told the band’s instruments, and a confirmed channel is linked to the camera that shows it once that camera’s suggestion is accepted. Nothing changes until you accept.');
    parts.push(intro);
    const look = node('button', state.running ? `Looking… (${state.look || 0} of ${state.looks || 0})` : state.finished ? 'Look again' : 'Ask the cameras what they see');
    look.type = 'button'; look.disabled = busy || !state.model;
    look.onclick = () => send('/api/cameras/sees', { run: !state.running }, state.running ? 'Stopped.' : 'Looking at every camera: about a minute.');
    if (state.running) look.textContent = `Stop looking (${state.look || 0} of ${state.looks || 0})`;
    const row = node('p', ''); row.append(look);
    if (!state.model) row.append(node('small', ' Needs the vision model that chooses shots: set it up on the Director page (AI).'));
    else if (state.finished && !state.running) row.append(node('small', ` Last looked ${ago(state.finished)}${state.by ? `, started by ${state.by}` : ''}.`));
    parts.push(row);
    if (state.problem) parts.push(node('p', `The look stopped: ${state.problem}`, 'recording-warning'));
    const cameras = state.cameras || [], proposed = cameras.filter(c => c.proposal), sure = proposed.filter(c => c.proposal.sure);
    if (cameras.some(c => c.seen)) {
      const table = node('div', undefined, 'sees-list');
      for (const camera of cameras) {
        const line = node('div', undefined, 'sees-row');
        line.append(node('strong', camera.name));
        const now = camera.crowd ? `the ${name('audience').toLowerCase()} (crowd camera)` : list(camera.shows);
        line.append(node('span', ` shows ${now}`));
        const seen = camera.seen;
        if (!seen) line.append(node('small', ' · not looked at'));
        else if (!seen.shows?.length) line.append(node('small', ` · ${seen.why || 'nothing seen'}`));
        else {
          line.append(node('span', ` · sees ${list(seen.shows)} (${percent(seen.certainty)}, ${seen.agreed} of ${seen.looks} looks)`));
          if (seen.notes?.length) line.append(node('small', ` · ${seen.notes.join('; ')}`));
        }
        if (camera.proposal) {
          const p = camera.proposal;
          const yes = node('button', p.crowd ? 'Make it the crowd camera' : `Show ${list(p.shows)}`); yes.type = 'button'; yes.disabled = busy;
          yes.title = p.sure ? 'Sure' : 'A guess: look at its picture first';
          yes.onclick = () => send('/api/cameras/sees/accept', { cameras: [camera.id] }, `${camera.name}: ${p.crowd ? 'the crowd camera' : list(p.shows)}.`);
          const no = node('button', 'No'); no.type = 'button'; no.disabled = busy;
          no.onclick = () => send('/api/cameras/sees/decline', { camera: camera.id }, `${camera.name}: left as it is.`);
          line.append(yes, no, node('small', p.sure ? ' sure' : ' a guess'));
        } else if (camera.declined) line.append(node('small', ' · you said no'));
        else if (seen?.shows?.includes('guitar_or_bass')) line.append(node('small', camera.shows.some(k => k === 'guitar' || k === 'bass') ? ' · agrees, as far as a picture can tell' : ' · say which on its card (What it shows)'));
        else if (seen?.shows?.length) line.append(node('small', ' · agrees'));
        table.append(line);
      }
      parts.push(table);
      const all = node('button', `Accept all that are sure (${percent(state.sure_at)} or more): ${sure.length}`); all.type = 'button';
      all.disabled = busy || !sure.length;
      all.onclick = () => send('/api/cameras/sees/accept', { sure: true }, `${sure.length} camera${sure.length === 1 ? '' : 's'} set.`);
      parts.push(all);
    }
    if (state.band?.length) parts.push(node('small', `Confirmed at sound check: ${state.band.map(b => `${b.name} (${b.channels})`).join(', ')}.`));
    for (const u of state.unseen || []) parts.push(node('p', `No camera shows the ${u.name.toLowerCase()}, heard on ${u.channels}: give one camera it in What it shows, or point one at them and look again.`, 'recording-warning'));
    if (said) { const line = node('p', said); line.setAttribute('role', 'status'); parts.push(line); }
    parts.push(node('small', 'Not yet tried on concert pictures: check each suggestion against the camera’s picture. The pictures go only to the vision model set up for choosing shots, and are not kept.'));
    panel.replaceChildren(...parts);
  }

  async function send(path, body, done) {
    busy = true; paint();
    try { state = await api(path, { method: 'POST', body: JSON.stringify(body) }); said = done; }
    catch (error) { said = error.message; }
    finally { busy = false; paint(); schedule(); }
  }

  async function refresh() {
    const showing = typeof part !== 'undefined' && part === '/cameras' && csrf && !document.hidden;
    const show = on => { panel.hidden = !on; if (fold) fold.hidden = !on; };
    show(showing && !(state && !state.supported && !state.band?.length));
    if (showing && !busy) {
      try { state = await api('/api/cameras/sees'); show(state.supported || !!state.band?.length); paint(); }
      catch (error) { said = error.message; }
    }
    schedule();
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(refresh, state?.running ? 1000 : 4000); }
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('popstate', refresh);
  document.addEventListener('concert-part', refresh);
  refresh();
})();
