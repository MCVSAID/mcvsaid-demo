'use strict';
// Programme sound from (programmesound.py), on the Sound page: which camera's microphone the programme carries, and
// whether the other cameras' join it, each only while it is lined up with the chosen one.
(() => {
  const panel = document.querySelector('#programme-sound');
  if (!panel) return;
  let state = null, drawnFrom = '', said = '', busy = false;
  // The OBS and NDI add-ons (nav.js): what names one of them, and what stands in its place with it switched off.
  const obsOn = () => globalThis.concert?.obsOn?.() !== false, ndiOn = () => globalThis.concert?.ndiOn?.() !== false;
  const withObs = (on, off = '') => obsOn() ? on : off, withNdi = (on, off = '') => ndiOn() ? on : off;

  async function send(body, where = '/api/programme-sound', saying = 'Saving…', done = 'Saved.') {
    busy = true; said = saying; paint(true);
    try { state = await api(where, { method: 'POST', body: JSON.stringify(body) }); said = done; }
    catch (error) { said = error.message; }
    finally { busy = false; paint(true); }
  }

  function paint(all) {
    if (!state) return;
    const now = JSON.stringify([state, said, busy]);
    if (!all && (now === drawnFrom || (panel.contains(document.activeElement) && ['SELECT', 'INPUT'].includes(document.activeElement.tagName) && document.activeElement.type !== 'checkbox'))) return;
    drawnFrom = now;
    const parts = [node('h2', 'Programme sound'),
      node('p', 'Every streaming camera’s microphone is in the programme. Mixed together, a camera whose picture (and so its sound) is a little off the others is heard as an echo. Choose the camera whose microphone leads: it is always heard, and the others either join it, each only while it is lined up with it, or stay out.')];
    const row = node('p', ''); row.className = 'recipe-load-row';
    const pick = document.createElement('select'); pick.setAttribute('aria-label', 'Programme sound from'); pick.disabled = busy;
    for (const [value, text] of [['', 'every camera, as they are'], ...state.cameras.map(c => [c.id, c.soundless ? `${c.name} (sends no sound)` : c.name])]) {
      const o = node('option', text); o.value = value; o.selected = (state.camera || '') === value; pick.append(o);
    }
    const others = document.createElement('select'); others.setAttribute('aria-label', 'The other cameras'); others.disabled = busy || !state.camera;
    // The mixing desk leading (deskmix.py): the chosen camera's picture gives the mix its timing, and its microphone
    // (with the others', when they join) is what the programme falls back to when the desk goes off air.
    const d = state.desk, deskLeads = !!d;
    // Stay out first: phone microphones in different places, mixed, sound hollow and phasey however closely they are lined
    // up (2026-10-24), so one microphone is the coherent sound; joining is for when the others add something wanted.
    const choices = deskLeads ? [['muted', 'stay out: the desk alone (recommended)'], ['mixed', 'join the desk, each kept in time with the leading camera and mixed with it']]
      : [['muted', 'stay out: one coherent sound (recommended)'], ['auto', 'follow the speaker: only the microphone that hears them best (automixer)'],
        ['aligned', 'join it, each while lined up with it (can sound hollow)'],
        ['mixed', 'join it, each kept in time with it and mixed as one sound (programme mix: new, try it before a show)']];
    const othersNow = deskLeads ? state.desk_others : state.others;
    for (const [value, text] of choices) { const o = node('option', text); o.value = value; o.selected = othersNow === value; others.append(o); }
    const leadBy = document.createElement('select'); leadBy.setAttribute('aria-label', 'What leads the programme’s sound'); leadBy.disabled = busy || !state.camera;
    for (const [value, text] of [['camera', 'its own microphone'], ['desk', 'the mixing desk, timed by its picture (new)']]) {
      const o = node('option', text); o.value = value; o.selected = (deskLeads ? 'desk' : 'camera') === value; leadBy.append(o);
    }
    pick.onchange = () => send({ camera: pick.value || null, others: state.camera ? (deskLeads && !pick.value ? 'muted' : others.value) : 'muted', ...(deskLeads && pick.value ? { desk: true } : {}) });
    others.onchange = () => send({ camera: state.camera, others: others.value, ...(deskLeads ? { desk: true } : {}) });
    leadBy.onchange = () => send({ camera: state.camera, others: leadBy.value === 'desk' ? (['muted', 'mixed'].includes(state.others) ? state.others : 'muted') : (state.desk_others || 'muted'), desk: leadBy.value === 'desk' });
    row.append(node('span', 'Programme sound from '), pick, node('span', ', led by '), leadBy, node('span', '; the other cameras '), others);
    parts.push(row);
    if (deskLeads) parts.push(...deskPart(d, state.cameras.find(c => c.id === state.camera)));
    // A network camera over SRT whose stream sends no sound (read from the relay's copy of it, not assumed): its source in
    // OBS is silent, so where its sound is heard is said. Amber when it is the camera Programme sound comes from: then
    // nothing is heard from that camera. It can still be chosen. In the mix, its line in the list below says it.
    const lead = state.cameras.find(c => c.id === state.camera);
    for (const c of state.cameras.filter(c => c.soundless)) {
      if (c.id === state.camera) {
        const line = node('p', `${c.name} sends no sound in its stream over SRT, so ${withObs('its source in OBS is silent and ')}nothing is heard from the camera Programme sound comes from. Choose a phone camera instead: with the others “mixed as one sound”, ${c.name}’s sound joins the mix, read from the camera itself.${withNdi(' Or take its picture over NDI, which carries its sound.')}`);
        line.className = 'recording-warning'; parts.push(line);
      } else if (!(state.camera && state.others === 'mixed')) {
        parts.push(node('p', `${c.name} sends no sound in its stream over SRT${withObs(': its source in OBS is silent')}. Its sound is heard only in the programme mix (a phone camera chosen, the others “mixed as one sound”), which reads it from the camera itself${withNdi('; or with its picture taken over NDI')}.`));
      }
    }
    // Another phone for the sound when its own stops in a show (soundbackup.py).
    if (state.backup && state.camera) {
      const line = node('p', ''); line.className = 'recipe-load-row';
      const on = document.createElement('input'); on.type = 'checkbox'; on.checked = state.backup.on; on.disabled = busy; on.id = 'sound-backup-on';
      on.onchange = () => send({ backup: on.checked });
      const label = document.createElement('label'); label.htmlFor = on.id; label.textContent = ' Move the sound to another phone if this one stops during a show';
      line.append(on, label, node('small', ` While ${withObs('OBS records or streams', 'the programme is recorded or streamed')}: a few seconds’ gap in place of silence for as long as the phone is away. It does not move back by itself until the show is over; `
        + 'the top of every page says so, with a button to go back. A measured lip sync decides which phone takes over first.'));
      parts.push(line);
    }
    // Loudness (mastering.py): the whole programme brought to a standard, last of all, in the programme engine.
    if (state.loudness) {
      const l = state.loudness, now = l.now, line = node('p', ''); line.className = 'recipe-load-row';
      const on = document.createElement('input'); on.type = 'checkbox'; on.checked = l.on; on.disabled = busy; on.id = 'loudness-on';
      on.onchange = () => send({ loudness: { on: on.checked } });
      const label = document.createElement('label'); label.htmlFor = on.id; label.textContent = ' Bring the programme to a standard loudness';
      const which = document.createElement('select'); which.setAttribute('aria-label', 'Loudness standard'); which.disabled = busy;
      for (const [key, s] of Object.entries(l.standards)) { const o = node('option', `${s.name}: ${s.lufs} LUFS, peaks under ${s.dbtp} dBTP`); o.value = key; o.selected = key === l.standard; which.append(o); }
      which.onchange = () => send({ loudness: { standard: which.value } });
      line.append(on, label, which, node('small', ' Slowly, so the music’s own dynamics stay, with a limiter for the peaks. It is in the stream and the programme recording, not in each camera’s own file.'));
      parts.push(line);
      if (!l.in_programme) { if (l.on && obsOn()) { const w = node('p', 'The programme comes from OBS now, which this does not reach: it works with the programme from the programme engine (System page).'); w.className = 'recording-warning'; parts.push(w); } }
      else if (now) parts.push(node('small', `Going out: ${now.integrated == null ? 'nothing heard yet' : `${now.integrated} LUFS over the last 3 minutes${now.short_term == null ? '' : `, ${now.short_term} now`}`}`
        + (l.on ? ` · turned ${now.gain_db < 0 ? 'down' : 'up'} ${Math.abs(now.gain_db)} dB${now.limited_db > 0 ? ` · limiter ${now.limited_db} dB` : ''} · ${now.state}` : '') + (now.problem ? ` · ${now.problem}` : '')));
    }
    // Levelling (level.py): each source heard in the programme turned up, or down, by its fader in OBS.
    if (state.level && obsOn()) {
      const line = node('p', ''); line.className = 'recipe-load-row';
      const on = document.createElement('input'); on.type = 'checkbox'; on.checked = state.level.on; on.disabled = busy; on.id = 'sound-level-on';
      on.onchange = () => send({ level: { on: on.checked } });
      const label = document.createElement('label'); label.htmlFor = on.id; label.textContent = ' Level the programme’s sound by itself';
      line.append(on, label, node('small', ' Turns each camera heard in the programme up (or down) in OBS until its loud moments peak near '
        + `${state.level.target_db} dB, slowly, and only for sound that is going on: a quiet room, and a noise that passes, are left as they are. A limiter in OBS catches the peaks. `
        + 'While the mixing desk is on air the programme mix is left to the desk’s own faders. Switched off, every fader it moved is put back.'));
      parts.push(line);
      const heard = Object.entries(state.level.sources || {});
      if (state.level.on && (heard.length || state.level.problem)) {
        parts.push(node('small', state.level.problem ? `Levelling is waiting for OBS: ${state.level.problem}.`
          : heard.map(([name, s]) => `${name}: ${s.gain_db == null ? '' : `${s.gain_db > 0 ? '+' : ''}${s.gain_db} dB, `}${s.level_db == null ? '' : `heard at ${s.level_db} dB, `}${s.room_db == null ? '' : `the room at ${s.room_db} dB, `}${s.state}`).join(' · ')));
      }
    }
    // OBS's audio monitoring (monitoring.py): switched off by the manager on the sources that are muted in OBS, where
    // only silence was being monitored, and put back when they are heard again. Nothing to say while it has nothing off.
    if (state.monitoring && obsOn()) {
      const m = state.monitoring, off = Object.keys(m.narrowed || {}), refused = Object.entries(m.refused || {});
      if (!m.on) parts.push(node('small', 'OBS’s audio monitoring is left as it is set in OBS: the manager’s keeping of it is switched off (obs_monitoring_keeper in config.json).'));
      else if (off.length) parts.push(node('small', `OBS’s audio monitoring is switched off on ${off.join(', ')} while muted in OBS: a muted source’s monitoring plays only silence, and every monitored source costs OBS time in each frame it draws. Each is put back when it is heard again.`));
      if (m.on && m.unheard) { const line = node('p', `${m.unheard}.`); line.className = 'recording-warning'; parts.push(line); }
      if (m.on && (m.problem || refused.length)) parts.push(node('small', m.problem ? `OBS’s audio monitoring is waiting for OBS: ${m.problem}.` : `OBS’s audio monitoring: ${refused.map(([name, why]) => `${name}: ${why}`).join(' · ')}.`));
    }
    if (state.camera && state.others === 'auto') {
      // The automixer: which microphone is open, and how clearly each hears someone now.
      const a = state.automix;
      const line = node('p', a ? `Open now: ${a.open || '—'}${a.heard && a.heard !== a.open ? ` (changing to ${a.heard} as the programme gets there)` : ''}. ` : 'The automixer is starting (it needs the camera relay on).');
      if (a) line.append(node('small', Object.entries(a.clarity_db).map(([name, db]) => `${name} ${db == null ? '—' : `${db > 0 ? '+' : ''}${db} dB`}`).join(' · ')));
      parts.push(line, node('small', `Only one microphone is open at a time: the one hearing whoever is talking most clearly, over its own background. ${state.cameras.find(c => c.id === state.camera)?.name || 'The chosen camera'}'s is open while nobody is heard. It changes with a 0.3 s crossfade, as the programme reaches the moment.`));
    }
    if (state.camera && state.others === 'mixed') {
      // The programme mix (mixer.py): every microphone kept in time with the chosen camera's, mixed here, one source in OBS.
      // With the desk leading alone, the cameras' part of it is the leading camera's microphone, for fail-over only.
      const m = state.mix || {}, deskAlone = deskLeads && state.desk_others === 'muted';
      const line = node('p', m.in_programme ? `The mix is in the programme (OBS source “${m.source}”, held ${m.offset_ms} ms by OBS, to be heard as ${lead?.name || 'the leading camera'}’s picture is shown); the cameras’ own microphones are muted.`
        : `The mix is not in the programme${m.why ? `: ${m.why}` : ''}.${lead?.soundless ? '' : ` ${lead?.name || 'The chosen camera'}’s own microphone is heard meanwhile.`}`);
      if (!m.in_programme) line.className = 'recording-warning';
      const list = node('ul', '');
      for (const c of deskAlone ? [] : state.cameras) {
        const e = (m.cameras || {})[c.name], db = (m.db || {})[c.id];
        // One that sends no sound in its stream is heard here or nowhere: said whether the mix reads it from the camera itself.
        // With nothing of it in the mix, the control address is named only when it is what is missing (has_control): with
        // it given, the mix is not going, or the camera's own sound is not read yet or cannot be.
        const quiet = c.soundless && c.id !== state.camera;
        const what = c.id === state.camera ? 'leads: the mix keeps its time'
          : !e ? (db === null ? 'left out' : !quiet ? 'not streaming, or its sound cannot be read'
            : c.has_control ? 'sends no sound in its stream over SRT, and the mix has none from the camera itself: the mix is not going, or its sound cannot be read from the camera'
            : 'sends no sound in its stream over SRT, and the mix is not reading it from the camera itself (that needs its control address, on its card)')
          : !e.placed ? 'not placed yet: it has to hear what the leading camera hears, for a few seconds'
          : `${e.in_mix ? 'in the mix' : e.late ? 'out: its sound is arriving too late' : 'coming in'} · ${Math.abs(e.behind_ms)} ms ${e.behind_ms >= 0 ? 'behind' : 'ahead'}`
            + `${e.drift_ppm ? `, drifting ${Math.abs(e.drift_ppm)} parts in a million` : ''}${e.unsteady_ms != null ? `, steady to ${e.unsteady_ms} ms` : ''}${e.flipped ? ' · turned the right way up' : ''}`;
        // Sound of its own that went missing on the way here, filled with silence of the same length so the mix keeps its
        // pace (camerasound.Recorder's fill): said, since each one is a hole in that microphone.
        const f = (m.filled || {})[c.name], lost = f && f.gaps ? ` · ${f.gaps} stretch${f.gaps === 1 ? '' : 'es'} of its sound lost on the way here (${f.ms} ms in all), filled with silence` : '';
        const item = node('li', `${c.name}: ${what}${quiet && e ? ' · read from the camera itself (it sends no sound in its stream over SRT)' : ''}${lost} · level `);
        const level = document.createElement('input'); level.type = 'number'; level.min = -30; level.max = 24; level.step = 1; level.disabled = busy;
        level.value = db === null ? '' : db || 0; level.placeholder = 'out'; level.setAttribute('aria-label', `${c.name}: level in the mix, decibels (empty: left out)`);
        level.onchange = () => send({ mix_db: { camera: c.id, db: level.value === '' ? null : Math.max(-30, Math.min(24, Number(level.value) || 0)) } });
        item.append(level, node('span', ' dB'));
        list.append(item);
      }
      if (deskAlone) parts.push(line, node('small', `With the desk leading alone, the mix carries ${lead?.name || 'the leading camera'}’s microphone only when the desk goes off air (bypassed, or failed over); its timing below is that sound’s.`));
      else parts.push(line, list, node('small', 'Each phone’s sound runs on its own clock, a few parts in a million from the next, so microphones lined up once slide apart and sound hollow. Here each is followed against the leading camera’s and played a very little faster or slower to stay with it, then all are mixed into one' + withObs(' source for OBS') + '. It needs the camera relay on. A level left empty leaves that microphone out. What the room does is still there: a microphone far from the others is its own echo however well it keeps time.'));
      // Whether the mix has gone late against its picture while it ran (mixlate.py): said, with one press to put it right,
      // and whether the manager does that by itself.
      const l = obsOn() ? m.late : null;
      if (l) {
        const clockOf = at => new Date(at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
        if (l.state === 'late' || l.state === 'may_be_late') {
          const warn = node('p', `${l.said} ${l.by_itself ? 'The manager is starting the mix afresh by itself, which clears it; time it again afterwards (Before the show).' : `${l.do}.`} `);
          warn.className = 'recording-warning';
          const again = document.createElement('button'); again.textContent = 'Start the mix afresh'; again.disabled = busy;
          again.onclick = () => send({}, '/api/programme-mix/restart', 'Starting the mix afresh…', 'The mix was started afresh: the cameras’ own microphones stand in for a few seconds. Time it again before trusting its lip sync (Before the show).');
          warn.append(again); parts.push(warn);
        } else if (l.state === 'checking') {
          parts.push(node('p', 'OBS restarted the mix’s sound a moment ago. Whether that left the programme’s sound late is being worked out from the pace the mix goes out at: about half a minute.'));
        } else if ((l.restarts || []).length) {
          const r = l.restarts[l.restarts.length - 1];
          parts.push(node('small', `OBS last restarted the mix’s sound at ${clockOf(r.at)}${r.over_ms != null ? ` (over by ${Math.round(r.over_ms)} ms)` : ''}; by the pace the mix went out at, that left it ${Math.abs(l.estimate_ms)} ms ${l.estimate_ms >= 0 ? 'late' : 'early'}, which is within what is let pass (${l.limit_ms} ms). `));
        }
        const policy = document.createElement('select'); policy.setAttribute('aria-label', 'When the programme’s sound is found late'); policy.disabled = busy;
        for (const [value, text] of [['idle', 'start the mix afresh by itself before the show; in a show, say so and wait for a press'], ['always', 'start the mix afresh by itself, in a show too (ten seconds of the cameras’ own microphones)'], ['never', 'only say so']]) {
          const o = node('option', text); o.value = value; o.selected = l.restart === value; policy.append(o);
        }
        policy.onchange = () => send({ mix_late_restart: policy.value });
        const row = node('p', 'When the programme’s sound is found late against its picture: '); row.append(policy);
        parts.push(row, node('small', 'OBS plays the mix by its stream’s own time. When the mix reaches it late for a moment, OBS starts its sound again on whatever arrives next; if the mix then makes the time up, all of it is played that much late until the mix is started afresh. The manager works this out from OBS’s own log and the pace the mix goes out at. It is an estimate, not yet held against a measurement on real cameras.'));
      }
      // The mix's own timing (how much sooner OBS plays it than a camera's stream) and what that rests on (Manager.mix_kept):
      // the flashes, the stage beacon, or nothing measured here; and whether it is still known to hold.
      const k = m.measured, moment = at => { const d = new Date(at * 1000), clock = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? `at ${clock}` : `on ${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} at ${clock}`; };
      if (m.trim_ms != null && k !== undefined && obsOn()) {
        const timing = node('p', !k ? `Its timing: its usual ${m.trim_ms} ms, not measured here. Voices can be off the mouths until it is: measure it on Set up › Calibrate (the stage beacon, or the flashes at ${state.cameras.find(c => c.id === state.camera)?.name || 'the leading camera'}).`
          : `Its timing: ${m.trim_ms} ms, ${k.by === 'beacon' ? 'set from the stage beacon' : 'measured with the flashes'}${k.at ? ` ${moment(k.at)}` : ''}`
            + `${k.by === 'beacon' && k.sure === false ? `, to within about ${k.unsure_ms} ms only` : ''}${k.checked_at > (k.at || 0) ? `, and checked by the stage beacon ${moment(k.checked_at)}` : ''}.`
            + `${k.by === 'beacon' && k.rests_on ? ` It rests on ${k.rests_on.join('; ')}.` : ''}${(k.stale || []).length ? ` No longer known to hold: ${k.stale.join('; ')}. Measure it again on Set up › Calibrate.` : ''}`);
        if (!k || (k.stale || []).length || (k.by === 'beacon' && k.sure === false)) timing.className = 'recording-warning';
        parts.push(timing);
      }
    }
    if (state.camera && state.others !== 'auto' && state.others !== 'mixed') {
      const list = node('ul', '');
      for (const c of state.cameras) {
        const trim = c.trim_ms ? ` · sound moved ${c.trim_ms > 0 ? 'later' : 'earlier'} by ${Math.abs(c.trim_ms)} ms to line up` : '';
        const silent = c.id === state.camera && c.soundless;
        const line = node('li', `${c.name}: ${silent ? 'leads, but sends no sound in its stream' + withObs(': its source in OBS is silent') : c.id === state.camera ? 'leads' : c.in_programme ? 'in the programme' : `out (${c.why})`}${trim}`);
        if (silent || (!c.in_programme && c.why !== 'not streaming' && state.others === 'aligned')) line.className = 'recording-warning';
        list.append(line);
      }
      parts.push(list);
      const m = state.measured;
      if (m && state.others === 'aligned') parts.push(node('small', m.error ? `Lining up: ${m.error}.` : `Lined up ${Math.max(0, Math.round(Date.now() / 1000 - m.at))} s ago against the chosen camera, from the cameras’ own streams; ${Object.keys(m.moved || {}).length ? 'moved: ' + Object.entries(m.moved).map(([k, v]) => `${k} ${v} ms`).join(', ') : 'nothing needed moving'}.`));
    }
    // A network camera's own input volume (tenveo.py), set on the camera itself: its line input has this one gain.
    for (const input of state.inputs || []) {
      const row = node('p', ''); row.className = 'recipe-load-row';
      const volume = document.createElement('input'); volume.type = 'number'; volume.min = 1; volume.max = input.most; volume.step = 1; volume.value = input.volume; volume.disabled = busy;
      volume.setAttribute('aria-label', `${input.name}: input volume, 1 to ${input.most}`);
      const set = document.createElement('button'); set.textContent = 'Set'; set.disabled = busy;
      set.onclick = () => send({ input_volume: { camera: input.id, value: Math.max(1, Math.min(input.most, Math.round(Number(volume.value)) || input.volume)) } }, '/api/programme-sound', `Setting ${input.name}…`, 'Set on the camera.');
      const guard = document.createElement('input'); guard.type = 'checkbox'; guard.checked = !!input.guard; guard.disabled = busy;
      guard.onchange = () => send({ input_guard: { camera: input.id, on: guard.checked } }, '/api/programme-sound', 'Saving…', guard.checked ? 'It will be turned down when it keeps getting near the top.' : 'Left as set.');
      const guarding = document.createElement('label'); guarding.append(guard, node('span', ' turn it down by itself when its sound keeps getting near the top'));
      const g = input.guarding;
      const heard = node('small', !input.guard ? '' : !g || !g.listening ? ' Not listening to it yet.' : ` Loudest in the last 10 s: ${g.peak_db == null ? '—' : `${g.peak_db} dB`}.${g.lowered ? ` Turned down from ${g.lowered.from} to ${g.lowered.to} at ${new Date(g.lowered.at * 1000).toLocaleTimeString()} (it reached ${g.lowered.peak_db} dB).` : ''}${g.stopped ? ` It has stopped at ${g.floor}, as far below where you set it as it goes: if it is still too loud, set it lower yourself.` : g.floor != null ? ` It goes no lower than ${g.floor}.` : ''} Never turned back up: do that here, between songs.`);
      row.append(node('span', `${input.name}: its own input volume `), volume, node('span', ` of ${input.most} `), set, node('span', ' '), guarding, heard,
        node('small', ` Set on the camera itself, for its sound ${state.cameras.find(c => c.id === input.id)?.soundless ? withObs('in the mix (its stream brings none to OBS)', 'in the mix (its stream brings none)') : withObs('in OBS and in the mix alike', 'wherever it is heard')}, at once. Turn it down until the loudest sound of the show stays clear of the top.`));
      parts.push(row);
    }
    // Lip sync: every camera's sound moved against its picture, for a voice that comes after the mouth.
    const lips = node('p', ''); lips.className = 'recipe-load-row';
    const ms = document.createElement('input'); ms.type = 'number'; ms.min = -1500; ms.max = 1500; ms.step = 10; ms.value = state.lip_sync_ms || 0; ms.setAttribute('aria-label', 'Lip sync, milliseconds');
    const setLips = document.createElement('button'); setLips.textContent = 'Set'; setLips.disabled = busy; setLips.onclick = () => send({ lip_sync_ms: Number(ms.value) || 0 });
    lips.append(node('span', 'Lip sync: every camera’s sound '), ms, node('span', ' ms '), setLips,
      node('small', ' Negative moves the sound earlier: try −100 if voices come after the mouths, and adjust by ear on the programme. A camera measured by Calibrate sync uses its own instead.'));
    parts.push(lips);
    // Calibrate sync (avsync.py): a phone or tablet flashes and beeps in front of the cameras; each one's sound is
    // measured against its own picture and set as its own lip sync.
    const calibrate = node('div', ''); calibrate.className = 'recipe-load-row';
    const page = state.flash_url || `${location.origin}${state.flash_page || '/sync-flash'}`;     // the easy address (calibrate.<name>) once it is up
    const open = node('a', page); open.href = page; open.target = '_blank'; open.rel = 'noopener';
    const measure = document.createElement('button'); measure.textContent = 'Measure'; measure.disabled = busy;
    measure.onclick = () => send({}, '/api/sync/calibrate', 'Recording the programme to measure: keep the sync page flashing…', 'Measured.');
    // The programme mix's timing is forgotten with them (and what it rested on), so one measured with no camera's lip sync is enough to forget.
    const clear = document.createElement('button'); clear.textContent = 'Forget measurements'; clear.disabled = busy || !(state.cameras.some(c => c.calibrated_ms != null) || state.mix?.measured);
    clear.onclick = () => send({ clear: true }, '/api/sync/calibrate', 'Forgetting…', `Every camera is back on the one lip sync${state.mix?.measured ? ', and the programme mix on its usual timing' : ''}.`);
    const how = node('p', 'Calibrate sync: open '); how.append(open, node('span', ' on a phone or tablet, turn its sound up, press Start flashing, and hold it where the cameras see it (all of them at once if you can). While it flashes, press '), measure, node('span', ' and keep it there until it says Measured (about 15 s: OBS records the programme with the camera your sound comes from on air and its microphone the only one open, then puts the shot and every microphone back as they were; about 30 s with the programme mix, whose own timing is measured after). '), clear);
    calibrate.append(how);
    const cal = state.calibration;
    const results = node('ul', '');
    for (const c of state.cameras) {
      const r = cal && cal.cameras ? cal.cameras[c.name] : null;
      const text = r?.stream ? `sound ${Math.abs(r.stream.ms)} ms ${r.stream.ms >= 0 ? 'after' : 'before'} the picture in its own stream, kept for the programme engine (${r.pairs} flashes, ±${r.spread_ms} ms)` : r ? (r.set_ms != null ? `sound ${Math.abs(r.offset_ms)} ms ${r.offset_ms >= 0 ? 'after' : 'before'} the picture in its own stream; lip sync set to ${r.set_ms} ms (${r.pairs} flashes, ±${r.spread_ms} ms)` : `not measured: ${r.why}`)
        : c.calibrated_ms != null ? `lip sync ${c.calibrated_ms} ms, as measured` : `lip sync ${c.lip_sync_ms} ms (every camera’s)`;
      const line = node('li', `${c.name}: ${text}`); if (r && r.set_ms == null && !r.stream) line.className = 'recording-warning';
      results.append(line);
    }
    if (cal && cal.programme) results.prepend(node('li', cal.programme.offset_ms != null
      ? `Programme (OBS's own recording, ${cal.programme.camera} on air): sound ${Math.abs(cal.programme.offset_ms)} ms ${cal.programme.offset_ms >= 0 ? 'after' : 'before'} the picture before this measurement${cal.programme.alone ? ', its microphone the only one open' : ''}${cal.programme.mix_trim_ms != null ? `. The programme mix was on air: its own timing was set (${cal.programme.mix_trim_ms} ms), and no camera’s lip sync was changed` : ''}${cal.programme.mix ? (cal.programme.mix.mix_trim_ms != null ? `. Then the programme mix, recorded as it is: its own timing was set (${cal.programme.mix.mix_trim_ms} ms)` : `. The programme mix’s own timing was not set: ${cal.programme.mix.why}`) : ''}${cal.programme.why ? `. ${cal.programme.why}.` : ''}`
      : `Programme not measured: ${cal.programme.why}`));
    calibrate.append(results);
    if (obsOn()) parts.push(calibrate);          // measured from OBS's own recording of the programme
    const message = node('p', said); message.setAttribute('aria-live', 'polite'); if (/not |need|fail|error|no such/i.test(said)) message.className = 'recording-warning';
    parts.push(message);
    panel.replaceChildren(...parts);
  }

  // The mixing desk leading the programme's sound (deskmix.py): on air or not and why, bypass, its health, its timing,
  // and where its mix by hand is (the Mixing desk tab).
  function deskPart(d, leader) {
    const out = [], o = d.on_air || {}, r = d.receiver, mix = d.mix, at = t => new Date(t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    const leaderName = leader?.name || 'the leading camera';
    const air = node('p', !d.listening ? 'The desk is not being listened for: switch it on on the Mixing desk tab (Connection). The cameras’ sound is on air meanwhile.'
      : o.on_air ? `The mixing desk is on air${o.stereo ? ', in stereo' : ''}${o.since ? ` since ${at(o.since)}` : ''}.`
        : `The desk is off air: ${o.why || 'the programme mix is not going'}. ${d.leads === 'alone' ? `${leaderName}’s microphone` : 'The cameras’ mix'} is on air meanwhile.`);
    air.className = o.on_air ? 'activity done' : 'recording-warning';
    const bypass = document.createElement('button'); bypass.disabled = busy;
    bypass.textContent = mix.bypass ? 'Put the desk back on air' : 'Bypass: the cameras’ sound';
    bypass.onclick = () => send({ desk_mix: { bypass: !mix.bypass } }, '/api/programme-sound', 'Saving…', mix.bypass ? 'The desk comes back in half a second.' : 'Bypassed: the cameras’ sound, crossfaded in half a second.');
    air.append(node('span', ' '), bypass);
    out.push(air);
    if (o.last_failover) out.push(node('small', `Last fell back to the cameras at ${at(o.last_failover.at)}: ${o.last_failover.why} (${o.failovers} time${o.failovers === 1 ? '' : 's'}). It goes off air by itself when its sound goes missing or quiet for half a second, crossfaded before the stream would hear the gap, and comes back once it has run clean for 10 s.`));
    if (r) {
      const health = node('p', `Desk: ${r.state === 'receiving' ? `receiving ${r.channels} channel${r.channels === 1 ? '' : 's'}` : r.state}`
        + ` · ${r.gaps_10min ? `${r.gaps_10min_more ? 'at least ' : ''}${r.gaps_10min} gap${r.gaps_10min === 1 ? '' : 's'} in the last 10 min (${r.gap_ms_10min} ms, the longest ${r.longest_gap_ms_10min} ms)` : 'no gaps in the last 10 min'}`
        + `${r.drift_ppm != null ? ` · the mixer’s clock ${r.drift_ppm > 0 ? '+' : ''}${r.drift_ppm} ppm` : ''}${o.drift_ppm != null ? ` (against ${leaderName}’s ${o.drift_ppm > 0 ? '+' : ''}${o.drift_ppm}, followed)` : ''}`
        + `${r.delay_ms != null ? ` · arrives ${r.delay_ms} ms after the node stamped it` : ''}${o.peak_db != null ? ` · its mix peaks ${o.peak_db} dB` : o.on_air || d.listening ? ' · its mix is silent' : ''}.`);
      if (r.state !== 'receiving') health.className = 'recording-warning';
      out.push(health);
      for (const problem of r.problems || []) { const line = node('small', problem); line.className = 'recording-warning'; out.push(line); }
    }
    const p = d.delay, k = d.measured;
    const timing = o.by_engine ? node('p', o.placed ? `Its timing: placed by the programme engine, by when ${leaderName}’s sound was taken${p.trim_ms ? `, and its own trim for the engine, ${p.trim_ms} ms` : ''}.`
      : `Its timing: the programme engine has not placed ${leaderName}’s sound yet, so the desk stays off air.`)
      : node('p', `Its timing: read ${p.ms} ms back on the wall clock from when ${leaderName}’s sound reaches the mix — its picture’s capture to arrival ${p.arrival_ms != null ? `${p.arrival_ms} ms (measured, and kept as it was taken${p.measured_ms != null && p.measured_ms !== p.arrival_ms ? `: it reads ${p.measured_ms} ms this moment, and the desk is not moved by each reading` : ''})` : `${p.usual_arrival_ms} ms (its usual: not measured yet)`}, its lip sync ${p.lip_sync_ms} ms, `
      + (!k ? 'and no trim: not measured with the desk on air. Measure it on Set up › Calibrate (the stage beacon heard by a desk microphone, or the flashes’ beeps) while the desk is on air.'
        : `and its trim ${k.trim_ms} ms, ${k.by === 'beacon' ? 'set from the stage beacon' : 'measured with the flashes'} at ${at(k.at)}.${(k.stale || []).length ? ` No longer known to hold: ${k.stale.join('; ')}. Measure it again.` : ''}`));
    if (o.by_engine ? !o.placed : !k || (k.stale || []).length) timing.className = 'recording-warning';
    out.push(timing);
    // The desk's own mix (faders, mutes, the master, the stereo pair) is on the Mixing desk tab, a strip a channel:
    // said here in a line, with the channels by name, not drawn again.
    const name = c => d.names?.[String(c)] ? `${d.names[String(c)]} (${c})` : `channel ${c}`;
    const muted = mix.muted || [], out_ = Object.entries(mix.gains_db || {}).filter(([, db]) => db === null).map(([c]) => Number(c));
    const where = node('p', mix.mode === 'pair'
      ? `The desk’s mix: the board’s stereo pair as it comes, ${name(mix.pair[0])} left and ${name(mix.pair[1])} right${muted.filter(c => mix.pair.includes(c)).length ? ` (${muted.filter(c => mix.pair.includes(c)).map(name).join(' and ')} muted)` : ''}, master ${mix.master_db > 0 ? '+' : ''}${mix.master_db} dB. `
      : `The desk’s mix: each channel at its fader, master ${mix.master_db > 0 ? '+' : ''}${mix.master_db} dB${muted.length ? `; muted: ${muted.map(name).join(', ')}` : ''}${out_.length ? `; left out: ${out_.map(name).join(', ')}` : ''}. `);
    const link = node('a', 'Its faders, mutes and names are on the Mixing desk tab');
    link.href = '/sound#desk'; link.onclick = event => { event.preventDefault(); history.pushState(null, '', '/sound#desk'); show('/sound'); };
    where.append(link, node('span', '.'));
    out.push(where);
    return out;
  }

  async function refresh() {
    // An operator's too.
    const showing = typeof part !== 'undefined' && part === '/sound' && soundTab === 'programme' && csrf;
    panel.hidden = !showing;
    if (!showing || busy) return;
    try { state = await api('/api/programme-sound'); paint(false); } catch (error) { said = error.message; }
  }
  document.addEventListener('sound-section', refresh);
  setInterval(refresh, 5000); refresh();
})();
