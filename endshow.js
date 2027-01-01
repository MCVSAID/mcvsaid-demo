'use strict';
// End show (endshow.py), on the Live page: one press that stops the live stream, then the recording, checks its file, stops
// every camera and waits for the camera files. Asked before anything is stopped, naming what will be, and once more while
// something goes out or is recorded. What the person was shown goes with the press: the manager stops nothing when a stream or
// a recording has begun since. What is left (OBS, the plugs, this computer) is said at the end, for a person.
(() => {
  const panel = document.querySelector('#end-show');
  if (!panel) return;
  let state = null, said = '', busy = false, drawn = '', timer = null, asking = 0;
  const node = (tag, text, className) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (className) e.className = className; return e; };
  const button = (text, act, className) => { const b = node('button', text, className); b.type = 'button'; b.disabled = busy; b.onclick = act; return b; };
  const MARK = { pending: ['○', 'to come'], running: ['…', 'going on'], done: ['✓', 'done'], attention: ['!', 'needs you'], skipped: ['–', 'not done'] };

  async function begin() {
    await refresh();                                            // what is on now, not a few seconds ago
    const { streaming, recording, cameras } = state.offer, stops = [];
    if (streaming) stops.push('the live stream: viewers lose the programme');
    if (recording) stops.push('the recording: its file is finished and checked');
    if (cameras.length) stops.push(`${cameras.length} camera${cameras.length === 1 ? '' : 's'}: ${cameras.join(', ')}`);
    const what = stops.length ? `This stops, in this order:\n${stops.map((line, index) => `${index + 1}. ${line}`).join('\n')}` : 'Nothing seems to be running. Any camera still sending is stopped.';
    if (!await window.concert.sure(`End the show?\n${what}\n\nNothing is deleted. ${window.concert.obsOn() ? 'OBS and this computer stay' : 'This computer stays'} on.`, { ok: streaming || recording ? 'End show…' : 'End show', danger: true })) return;
    const now = streaming && recording ? 'live and recording' : streaming ? 'live' : recording ? 'recording' : '';
    if (now && !await window.concert.sure(`You are ${now} now. Is the show over?\n${streaming ? 'The audience is cut off at once. ' : ''}${recording ? 'The recording ends here and cannot be continued.' : ''}`, { ok: 'Yes, end it now', danger: true })) return;
    send({ do: 'start', streaming, recording });
  }

  function paint() {
    if (!state) return;
    const { run, offer } = state, going = run?.state === 'running';
    panel.hidden = part !== '/' || !(run || offer.streaming || offer.recording || offer.cameras.length);     // nothing running: nothing to end
    const key = JSON.stringify([state, said, busy]);
    if (key === drawn) return;
    drawn = key;
    const focused = panel.contains(document.activeElement) ? document.activeElement.textContent : null;
    const parts = [node('h2', 'End show')], row = node('p', undefined, 'get-ready-row');
    if (!run) parts.push(node('p', 'When the show is over: stops the live stream, then the recording, checks the file, then stops every camera. It asks first.'));
    else {
      const at = run.ended && new Date(run.ended * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const line = node('p', going ? run.stopped_by ? 'Stopping after this step.' : 'Ending the show. You can leave this page: it carries on.' : run.state === 'done' ? `The show was ended at ${at}.` : `${run.state === 'failed' ? 'Could not finish' : 'Stopped'}. ${run.problem || ''}`, run.state === 'failed' ? 'recording-warning' : '');
      line.setAttribute('role', 'status'); parts.push(line);
      const list = node('ol', undefined, 'get-ready-steps');
      for (const step of run.steps) {
        const [mark, words] = MARK[step.state], item = node('li', undefined, step.state), sign = node('span', mark, 'mark'), body = node('div');
        sign.setAttribute('role', 'img'); sign.setAttribute('aria-label', words);
        body.append(node('strong', step.label));
        if (step.said) body.append(node('span', ` ${step.said}`));
        if (step.notes.length) { const notes = node('ul'); for (const note of step.notes) notes.append(node('li', note)); body.append(notes); }
        item.append(sign, body); list.append(item);
      }
      parts.push(list);
      if (run.state === 'done') {
        const left = node('ul'), item = (words, text, href) => { const li = node('li', words), link = node('a', text); link.href = window.concert.at(href); li.append(link); left.append(li); };
        if (run.recording) item('Play a little of the recording: ', 'PC recordings', '/recordings');
        item('Switch coolers and gimbals off: ', 'Health › Power', '/power');
        left.append(node('li', window.concert.obsOn() ? 'Quit OBS if it is open, then shut this computer down as usual.' : 'Shut this computer down as usual.'));
        parts.push(node('p', 'Left for you:'), left);
      }
    }
    if (going) { if (!run.stopped_by) row.append(button('Stop after this step', () => send({ do: 'stop' }))); }
    else {
      row.append(button(run && run.state !== 'done' ? 'End show again' : 'End show', begin, 'danger'));
      if (run) row.append(button('Put this away', () => send({ do: 'clear' })));
      if (run && !(offer.streaming || offer.recording || offer.cameras.length)) row.firstChild.remove();
    }
    parts.push(row);
    if (said) { const line = node('p', said, 'recording-warning'); line.setAttribute('role', 'status'); parts.push(line); }
    panel.replaceChildren(...parts);
    if (focused) [...panel.querySelectorAll('button, a')].find(e => e.textContent === focused)?.focus({ preventScroll: true });
  }

  async function send(body) {
    busy = true; asking++; paint();
    try { state = await api('/api/end-show', { method: 'POST', body: JSON.stringify(body) }); said = ''; }
    catch (error) { said = error.message; }
    busy = false; paint(); schedule();
  }
  async function refresh() {
    const showing = typeof part !== 'undefined' && part === '/' && csrf && !document.hidden;
    if (showing && !busy) {
      const mine = ++asking;                                   // an answer that a press has overtaken is not drawn
      try { const got = await api('/api/end-show'); if (mine === asking) { state = got; paint(); } } catch (error) { /* the page says when the manager does not answer */ }
    }
    schedule();
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(refresh, state?.run?.state === 'running' ? 1000 : 5000); }
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener('concert-part', refresh);
  refresh();
})();
