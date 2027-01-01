'use strict';
// The add-ons (System › This computer): OBS and NDI, each a switch (addons.py, routes/addons.py). One that cannot be
// switched off now stays ticked and cannot be pressed, with the reason under it.
(() => {
  const panel = document.querySelector('#addons');
  if (!panel) return;
  let state = null, busy = false, said = '', failed = false, timer = null, drawn = '';
  const KEPT = 'mcvsaid-addons-said';
  const kept = () => { try { const words = sessionStorage.getItem(KEPT) || ''; sessionStorage.removeItem(KEPT); return words; } catch (error) { return ''; } };
  const el = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };

  async function change(body, question, done) {
    if (question && !await window.concert.sure(question)) { draw(); return; }
    busy = true; said = 'Saving…'; failed = false; draw();
    try { state = await api('/api/addons', { method: 'POST', body: JSON.stringify(body) }); said = done; }
    catch (error) { said = error.message; failed = true; }
    busy = false;
    // Every part of the page words itself by the switches (nav.js, obsOn), so it is loaded again, with what was done said once more.
    if (!failed) { try { sessionStorage.setItem(KEPT, said); } catch (error) { /* a private window */ } location.reload(); return; }
    await read(); draw();
  }
  function tick(checked, words, act, disabled) {
    const label = el('label'), input = document.createElement('input');
    input.type = 'checkbox'; input.checked = checked; input.disabled = busy || !!disabled; input.onchange = () => act(input.checked);
    label.append(input, el('strong', ` ${words}`)); return label;
  }
  function draw() {
    if (!state) return;
    const line = el('p', said, failed ? 'recording-warning' : 'activity done'); line.hidden = !said; line.setAttribute('role', 'status');
    const refused = state.refused || {};
    panel.replaceChildren(el('h2', 'Add-ons'), el('p', 'What this manager can work with and does not need. With OBS off, the programme engine makes, records and streams the show by itself.'), line);
    panel.append(tick(state.obs, 'OBS', on => change({ obs: on }, on ? null : 'Switch OBS off? The manager then neither opens nor uses it, and OBS can no longer stand in for the programme engine. An OBS that is open is left as it is.',
      on ? 'OBS is on.' : 'OBS is off: the programme comes from the programme engine alone.'), state.obs && refused.obs));
    panel.append(el('small', state.obs && refused.obs ? `Cannot be switched off now: ${refused.obs}.` : 'Shows, records and streams the programme, or stands by in case the programme engine fails.'));
    panel.append(tick(state.obs && state.ndi_set, 'NDI', on => change({ ndi: on }, null, on ? 'NDI is on.' : 'NDI is off.'), !state.obs || (state.ndi_set && refused.ndi)));
    panel.append(el('small', !state.obs ? 'Needs OBS: NDI reaches the programme only through it.' : state.ndi_set && refused.ndi ? `Cannot be switched off now: ${refused.ndi}.` : 'Takes network cameras that send NDI. One that sends SRT does not need it.'));
    drawn = JSON.stringify(state);
  }
  async function read() { try { state = await api('/api/addons'); } catch (error) { if (!state) panel.replaceChildren(el('h2', 'Add-ons'), el('p', error.message, 'recording-warning')); } }
  async function refresh() {
    clearTimeout(timer);
    if (!panel.hidden && csrf && !document.hidden && !busy && (window.concert?.session?.role || 'admin') === 'admin') {
      await read();
      if (state && !busy && JSON.stringify(state) !== drawn && !panel.contains(document.activeElement)) draw();
    }
    clearTimeout(timer); timer = setTimeout(refresh, 3000);
  }
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('concert-part', () => { said = kept(); if (said) drawn = ''; refresh(); });
  refresh();
})();
