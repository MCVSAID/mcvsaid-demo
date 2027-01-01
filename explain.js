'use strict';
// Explain the director (explain.py), on the Director page: a demonstration mode that lays the director's decisions over
// the programme as captions (why it cut, what it heard, whom a gimbal turned to), so a video made with it shows how it
// was made. The switch, how long each caption stays, how often a feature in use is spotlit, the corner, whether OBS
// has the overlay, and the last captions. Uses app.js's api(), node(), editing(), part and csrf.
(() => {
  const panel = document.querySelector('#explain');
  if (!panel) return;
  let state = null, said = '', drawnFrom = '';
  const clock = at => new Date(at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  // Saved as every setting of the Director page is (app.js saveSetting): said beside it.
  const send = (key, body) => saveSetting(`explain_${key}`, async () => { state = await api('/api/explain', { method: 'POST', body: JSON.stringify(body) }); paint(); }).then(taken => { if (!taken) drawnFrom = ''; paint(); });
  const choose = (key, label, options, now, act) => {
    const line = node('label', `${label}: `), pick = document.createElement('select'); pick.setAttribute('aria-label', label);
    for (const [value, text] of options) { const o = node('option', text); o.value = value; o.selected = String(value) === String(now); pick.append(o); }
    pick.onchange = () => send(key, act(pick.value));
    line.append(pick); return settingRow(line, `explain_${key}`);
  };

  function paint() {
    if (!state) return;
    foldSaid('#captions-fold', state.on ? state.overlay?.problem ? `on, but not in ${window.concert.obsOn() ? 'OBS' : 'the programme'}` : 'on' : 'off', !!(state.on && state.overlay?.problem));
    const now = JSON.stringify([state, said]);
    if (editing(panel) || now === drawnFrom) return;
    drawnFrom = now;
    const parts = [node('p', 'For demo videos: the director’s decisions laid over the programme as captions, so whoever watches sees what the AI did and why. Each cut and who made it, a solo heard, a gimbal turning to someone, a lens change, a voice call, and now and then a feature in use. ' + (window.concert.obsOn() ? 'OBS’s recording and stream' : 'The engine’s stream') + (window.concert.obsOn() ? ' carry' : ' carries') + ' them. Performers are never named, only their instrument or role.')];
    const label = node('label', ''), tick = document.createElement('input'); tick.type = 'checkbox'; tick.checked = state.on;
    tick.onchange = () => send('on', { on: tick.checked });
    label.append(tick, node('span', ' Lay the director’s decisions over the programme'));
    parts.push(settingRow(label, 'explain_on'));
    parts.push(choose('seconds', 'Each caption stays', [[4, '4 s'], [7, '7 s, the default'], [10, '10 s'], [15, '15 s']], state.seconds, v => ({ seconds: Number(v) })));
    parts.push(choose('spotlight', 'A feature in use spotlit', [[0, 'never'], [30, 'every 30 s'], [45, 'every 45 s, the default'], [90, 'every 90 s'], [180, 'every 3 minutes']], state.spotlight_seconds, v => ({ spotlight_seconds: Number(v) })));
    parts.push(choose('position', 'Corner', [['top-left', 'top left'], ['top-right', 'top right'], ['bottom-left', 'bottom left']], state.position, v => ({ position: v })));
    if (state.on && window.concert.obsOn()) {
      const o = state.overlay || {};
      const where = node('p', o.problem ? `Not in OBS: ${o.problem}` : o.quiet ? `OBS has not shown the captions for ${o.quiet} s: it is being asked to load them again.` : o.scenes ? `In OBS, on top of ${o.scenes} scene${o.scenes === 1 ? '' : 's'}.` : 'Putting the captions into OBS…');
      if (o.problem || o.quiet) where.className = 'recording-warning';
      parts.push(where);
    }
    const recent = node('div', ''); recent.className = 'recipe-heard'; recent.append(node('h3', 'Last captions'));
    if (!state.recent.length) recent.append(node('small', state.on ? 'None yet: the next cut makes one.' : 'Off.'));
    else {
      const list = document.createElement('ul');
      for (const card of [...state.recent].reverse()) { const li = document.createElement('li'); li.append(node('strong', card.title), node('small', ` ${clock(card.at)}`), node('br', ''), node('span', card.text)); list.append(li); }
      recent.append(list);
    }
    parts.push(recent);
    if (said) { const message = node('p', said); message.className = 'recording-warning'; parts.push(message); }
    panel.replaceChildren(...parts);
  }

  async function refresh() {
    const showing = typeof part !== 'undefined' && part === '/director' && csrf;
    panel.hidden = !showing;
    if (!showing) return;
    try { state = await api('/api/explain'); said = ''; paint(); } catch (error) { said = error.message; paint(); }
  }
  setInterval(refresh, 2000); refresh();
})();
