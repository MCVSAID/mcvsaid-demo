'use strict';
// The mixing desk (deskaudio.py), on the Sound page: the audio node's channels as they arrive here, whether the node is
// heard, what was lost on the way, how its clock drifts, and each channel's level. Nothing here is mixed or put on air.
(() => {
  const panel = document.querySelector('#desk-audio');
  if (!panel) return;
  let state = null, said = '', busy = false, editing = false, timer = null;
  const head = node('h2', 'Mixing desk');
  const intro = node('p', 'The audio node by the mixer sends every channel of the desk here, live (RTP, 24-bit, 48 kHz). This is where it arrives: whether it is heard, what is lost on the way, how far the mixer’s clock drifts, and how loud each channel is. To put the desk on air, have it lead the programme’s sound under Programme sound.');
  const form = document.createElement('form'); form.className = 'recipe-load-row';
  const status = node('div', ''); status.setAttribute('aria-live', 'polite');
  const meters = node('div', ''); meters.className = 'desk-meters';
  const legend = node('small', 'Each channel: its loudness (RMS, the bar) and its peak (the mark), in dB below full scale; red when it clipped.');
  const message = node('p', ''); message.setAttribute('aria-live', 'polite');
  panel.append(head, intro, form, status, meters, legend, message);

  // The settings: drawn again only when they change and nobody is typing in them.
  const on = document.createElement('input'); on.type = 'checkbox'; on.id = 'desk-on';
  const host = document.createElement('input'); host.placeholder = 'any'; host.size = 18; host.setAttribute('aria-label', 'The audio node’s name or address (empty: take it from any sender)');
  const port = document.createElement('input'); port.type = 'number'; port.min = 1024; port.max = 65534; port.setAttribute('aria-label', 'Port the node sends to');
  const channels = document.createElement('input'); channels.type = 'number'; channels.min = 1; channels.max = 64; channels.setAttribute('aria-label', 'Channels the node should send');
  const save = document.createElement('button'); save.textContent = 'Save'; save.type = 'submit';
  const onLabel = document.createElement('label'); onLabel.htmlFor = on.id; onLabel.textContent = ' Listen for the audio node ';
  form.append(on, onLabel, node('span', ' from '), host, node('span', ' on port '), port, node('span', ' (its sender reports on the next) · channels '), channels, save,
    node('small', ' Set the node to send to this computer’s address and port (its relay target); 18 channels for an MR18. With a name or address given, sound from anyone else is left out.'));
  for (const input of [host, port, channels]) input.oninput = () => { editing = true; };
  on.onchange = () => send({ on: on.checked });
  form.onsubmit = event => {
    event.preventDefault();
    send({ on: on.checked, host: host.value.trim(), port: Math.round(Number(port.value)) || 5004, channels: Math.round(Number(channels.value)) || 18 });
  };

  async function send(body) {
    busy = true; said = 'Saving…'; paint();
    try { state = await api('/api/desk', { method: 'POST', body: JSON.stringify(body) }); said = 'Saved.'; editing = false; }
    catch (error) { said = error.message; }
    finally { busy = false; paint(); }
  }

  const ago = seconds => seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${Math.round(seconds / 60)} min` : `${Math.round(seconds / 3600)} h`;
  const clock = at => new Date(at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });

  function paint() {
    if (!state) return;
    const admin = window.concert.session?.role === 'admin', s = state.settings;
    for (const input of [on, host, port, channels, save]) input.disabled = busy || !admin;
    if (!editing && !form.contains(document.activeElement)) { on.checked = s.on; host.value = s.host; port.value = s.port; channels.value = s.channels; }
    const lines = [];
    const words = { off: 'Not listening for the node.', waiting: 'Listening; nothing has arrived yet.', receiving: 'Receiving', stale: 'Not heard just now', ended: 'The node stopped sending' };
    const first = node('p', state.state === 'receiving'
      ? `Receiving ${state.channels} channel${state.channels === 1 ? '' : 's'} from ${state.sender}, ${state.packets_per_s ?? '—'} packets a second · ${state.held_s} s held for the mix.`
      : state.state === 'stale' || state.state === 'ended' ? `${words[state.state]}: last heard ${ago(state.heard_ago_s)} ago.` : words[state.state] || state.state);
    first.className = state.state === 'receiving' ? 'activity done' : state.state === 'off' ? 'activity' : 'activity failed';
    lines.push(first);
    if (state.totals) {
      const t = state.totals, gap = (state.gaps || []).at(-1), restart = (state.restarts || []).at(-1);
      lines.push(node('p', `Lost on the way: ${t.lost} packet${t.lost === 1 ? '' : 's'} (${state.loss_percent}%) in ${t.gaps} gap${t.gaps === 1 ? '' : 's'}, ${Math.round(t.lost_frames / 48)} ms of silence put in their place`
        + `${gap ? `, the last at ${clock(gap.at)} (${gap.ms} ms)` : ''} · ${t.late} late · jitter ${state.jitter_ms} ms`
        + `${t.restarts ? ` · the node began again ${t.restarts} time${t.restarts === 1 ? '' : 's'}${restart ? `, last at ${clock(restart.at)} after ${restart.away_ms} ms away` : ''}` : ''}.`));
      lines.push(node('p', `The mixer’s clock: ${state.drift_ppm == null ? (state.reports ? `measured once its sender reports span 30 s (${state.reports_span_s ?? 0} s so far)` : 'no sender report yet')
        : `${state.drift_ppm > 0 ? '+' : ''}${state.drift_ppm} parts in a million against true time${state.drift_sure_ppm != null ? ` (±${state.drift_sure_ppm})` : ''}, from ${state.reports} sender reports`}`
        + `${state.drift_here_ppm != null ? `; ${state.drift_here_ppm > 0 ? '+' : ''}${state.drift_here_ppm} against this computer’s` : ''}`
        + `${state.delay_ms != null ? ` · arrives ${state.delay_ms} ms after the node stamped it` : ''}${state.cpu_percent != null ? ` · receiving takes ${state.cpu_percent}% of a core` : ''}.`));
    }
    for (const problem of [state.problem, ...(state.problems || [])].filter(Boolean)) { const line = node('p', problem); line.className = 'recording-warning'; lines.push(line); }
    status.replaceChildren(...lines);
    // One bar a channel: its loudness (RMS) filled, its peak a mark, -60 to 0 dBFS; red when it clipped.
    const bars = (state.meters || []).map(m => {
      const row = node('div', ''); row.className = 'desk-meter' + (m.clipped ? ' clipped' : '');
      const width = db => db == null ? 0 : Math.max(0, Math.min(100, (db + 60) / 60 * 100));
      const bar = node('span', ''); bar.className = 'desk-bar';
      const fill = node('span', ''); fill.className = 'desk-rms'; fill.style.width = `${width(m.rms_db)}%`;
      const peak = node('span', ''); peak.className = 'desk-peak'; peak.style.left = `${width(m.peak_db)}%`;
      bar.append(fill, peak);
      bar.setAttribute('role', 'meter'); bar.setAttribute('aria-valuemin', '-60'); bar.setAttribute('aria-valuemax', '0');
      bar.setAttribute('aria-valuenow', String(m.rms_db ?? -60)); bar.setAttribute('aria-label', `Channel ${m.channel}`);
      row.append(node('span', `${m.channel}`), bar, node('small', m.peak_db == null ? 'silent' : `${m.rms_db ?? '—'} / ${m.peak_db} dB${m.clipped ? ' · clipped' : ''}`));
      return row;
    });
    meters.replaceChildren(...bars);
    legend.hidden = !bars.length;
    message.textContent = said; message.className = said && !['Saved.', 'Saving…'].includes(said) ? 'recording-warning' : '';
  }

  async function refresh() {
    const showing = typeof part !== 'undefined' && part === '/sound' && soundTab === 'desk' && csrf;
    panel.hidden = !showing;
    clearTimeout(timer); timer = null;
    if (!showing) return;
    if (!busy) { try { state = await api('/api/desk'); paint(); } catch (error) { said = error.message; } }
    // Quicker while it is open and the node is heard, for the meters; the page's own refresh brings it back otherwise.
    if (!document.hidden && state && state.state === 'receiving') timer = setTimeout(refresh, 400);
  }
  document.addEventListener('sound-section', refresh);
  setInterval(() => { if (!timer || !state || state.state !== 'receiving') refresh(); }, 3000);
  refresh();
})();
