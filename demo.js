'use strict';
// The public demo's stand-in for the manager. Loaded first on every page, it answers the dashboard's requests from a
// recording of the demonstration manager (demo-data.json, made by demo-site/build.py) and keeps a small live state in
// this browser tab, so that what is pressed does what it would: a cut, automatic shots, recording and streaming,
// arming and streaming cameras, the kind of event. Nothing is sent anywhere; there is no server. A banner on every page
// says so, and a small programme monitor shows the picture of the camera on air (a still the demo drew, not video).
(() => {
  const realFetch = window.fetch.bind(window);
  // build.py loads this as /demo.js?v=<its own digest>, so that a new one is never taken from the browser's cache (GitHub
  // Pages lets it keep files ten minutes); what an earlier one kept in this tab, in a shape it may no longer read, is
  // left behind with it.
  const VERSION = new URL(document.currentScript.src).searchParams.get('v') || 'dev';
  const KEY = `mcvsaid-demo-state-${VERSION}`;
  const now = () => Date.now() / 1000;
  const copy = value => JSON.parse(JSON.stringify(value));
  let S = null;
  const ready = realFetch(`/demo-data.json?v=${VERSION}`).then(r => r.json()).then(recorded => {
    try { const kept = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (kept && kept.recordedOn === recorded['/api/cameras'].manager_version) S = kept; } catch (error) { /* a private window */ }
    if (!S) {
      S = { answers: copy(recorded), recordedOn: recorded['/api/cameras'].manager_version, recStart: null, streamStart: null, nextCut: now() + 9 };
      const d = S.answers['/api/cameras'].director; d.recording = null; d.streaming = null; d.since = now();
      // Scene Chat as recorded, brought forward so that its last line is a minute and a half old.
      const c = S.answers['/api/scene-chat'];
      if (c) {
        const shift = now() - 90 - Math.max(c.show.started, ...c.messages.map(m => m.at));
        c.show.started += shift; c.messages.forEach(m => { m.at += shift; }); c.wishes.forEach(w => { w.at += shift; w.until += shift; });
      }
    }
    S.kinds = recorded.__kinds__ || {};
    // Search (helpdesk.py): the places and the guide, as recorded. Half a megabyte that never changes, so it is kept out
    // of what this tab saves; and no model runs behind the demo, so the assistant shows the guide's own words.
    S.help = recorded['/api/help'] ? { ...recorded['/api/help'], assistant: { ready: false, why: 'This is a demo, with no model behind it: on an installation with Standard or Plus AI the assistant answers in words. Here the guide itself is shown.' } } : null;
    delete S.answers['/api/help'];
    S.recordedFocus = recorded['/api/cameras'].director.camera_focus || {};
    delete S.answers.__kinds__;
    return S;
  });
  const save = () => { try { const { kinds, help, ...rest } = S; sessionStorage.setItem(KEY, JSON.stringify(rest)); } catch (error) { /* full or private */ } };
  const cams = () => S.answers['/api/cameras'];
  const director = () => cams().director;
  const named = id => (cams().cameras.find(c => c.id === id) || {}).name;

  // ---- what the director does by itself ------------------------------------------------------------
  function cutTo(target, byHand = false) {
    const d = director(), now_ = now();
    if (d.splits && d.splits[target]) { d.pair = d.splits[target]; d.on_air = null; d.scene = target; }
    else if (named(target)) { d.pair = null; d.on_air = target; d.scene = `${d.prefix || 'Cam '}${named(target)}`; }
    else return;
    d.since = now_; S.nextCut = now_ + 8 + Math.random() * 10;
    if (d.recording) { d.cuts = (d.cuts || 0) + 1; }
    if (!byHand) chatCut(d.pair ? d.pair.map(named).join(' + ') : named(target));
    explainCut(d.pair ? d.pair.map(named).join(' + ') : named(target), byHand);
  }
  // A split of two to nine cameras (director.py take_split): the scene of them in that order, made when there is none.
  function takeSplit(members) {
    const d = director(), splits = Object.entries(d.splits || {});
    let scene = (splits.find(([, m]) => m.length === members.length && m.every((x, i) => x === members[i]))
      || (members.length === 2 ? splits.find(([, m]) => m.length === 2 && members.every(x => m.includes(x))) : null) || [])[0];
    if (!scene) { scene = `Split ${members.map(named).join(' + ')}`; d.splits = { ...(d.splits || {}), [scene]: [...members] }; }
    cutTo(scene, true); d.hold_until = d.enabled ? now() + 10 : null;
    return scene;
  }
  // Explain the director (explain.py): in the demo, each cut becomes a caption, as the manager makes them.
  function explainState() {
    const recorded = S.answers['/api/explain'] || { on: false, seconds: 7, spotlight_seconds: 45, position: 'top-left', recent: [] };
    return S.explain = S.explain || { ...copy(recorded), overlay: { problem: null, scenes: 6, quiet: null } };
  }
  function explainCut(where, byHand) {
    const e = explainState(); if (!e.on || !where) return;
    const reasons = ['the performer it is given is playing and well framed', 'the guitarist is to the fore in the sound', 'a wider look after a long close shot', 'the singer turned towards this camera'];
    e.recent = [...e.recent, { at: now(), kind: 'cut', title: `Cut to ${where}`, text: byHand ? 'Operator: chosen by hand' : `AI director: ${reasons[Math.floor(Math.random() * reasons.length)]}` }].slice(-8);
  }
  // A gimbal camera's tracking, as its phone would report it: a caption when the demo's follow is switched on.
  function explainTracking(id, on) {
    const e = explainState(); if (!e.on || !on) return;
    const camera = cams().cameras.find(c => c.id === id), title = `${camera?.name || 'A camera'} is tracking`;
    if (e.recent.some(c => c.title === title && now() - c.at < 2)) return;            // the same switch seen twice
    e.recent = [...e.recent, { at: now(), kind: 'gimbal', title, text: 'its phone keeps them in frame, steering the gimbal itself' }].slice(-8);
  }
  function explainPost(body) {
    const e = explainState();
    if ('on' in body) { e.on = !!body.on; if (e.on) { e.recent = []; note('In the demo the captions are listed here; in a real show they are laid over the programme in OBS, and recorded with it.'); } }
    if (typeof body.seconds === 'number') e.seconds = body.seconds;
    if (typeof body.spotlight_seconds === 'number') e.spotlight_seconds = body.spotlight_seconds;
    if (body.position) e.position = body.position;
    save(); return answer(e);
  }
  function tick() {
    if (!S) return;
    const d = director(), t = now();
    for (const plug of cams().power?.plugs || []) plug.checked = t;
    for (const c of cams().cameras) { const spot = c.gimbal?.targets?.spot; if (spot) spot.ago_seconds = Math.max(0, Math.round(t - spot.at)); }   // a spot remembered live, how long ago
    d.usable = cams().cameras.filter(c => c.online && (c.telemetry || {}).streaming).map(c => c.id);
    d.kept_out = {};   // cameras with a picture in OBS but out of the choosing (gimbal lost its person, changing lens): none in the demo, where no gimbal loses anyone
    if (d.on_air && !d.usable.includes(d.on_air) && d.usable.length) cutTo(d.usable[0]);
    if (d.enabled && !(d.hold_until && d.hold_until > t) && t >= S.nextCut && d.usable.length > 1) {
      const choices = d.usable.filter(id => id !== d.on_air);
      cutTo(choices[Math.floor(Math.random() * choices.length)]); d.hold_until = null;
      save();
    }
    if (d.hold_until && d.hold_until <= t) d.hold_until = null;
    if (d.recording) d.recording.seconds = Math.round(t - S.recStart);
    if (d.streaming) d.streaming.seconds = Math.round(t - S.streamStart);
    d.next_cut_at = d.enabled ? S.nextCut : null;
    // The shot switch (ai.shots): by hand, the rules, or the AI, which the demo's drawn model "chooses" as the rules do.
    const aiOn = S.aiChoosing ?? (d.shots ? d.shots === 'ai' : !!d.ai?.enabled);
    d.shots = !d.enabled ? 'hand' : aiOn && !d.ai_why_not ? 'ai' : 'rules';
    if (d.ai) d.ai.enabled = aiOn && !d.ai_why_not;
    // While the programme goes out and the AI could be choosing but is not, the badge on every page flashes (Director.nudge).
    const goingOut = [d.recording && 'OBS is recording', d.streaming && 'OBS is streaming'].filter(Boolean);
    if (!goingOut.length) d.nudge_quiet = false;
    d.nudge = goingOut.length && d.shots !== 'ai' && d.ai_tier && d.ai_tier !== 'none' && !d.ai_why_not && d.usable.length > 1 ? goingOut : [];
    if (S.answers['/api/recipe']) { recipeStart(); d.recipe = cooking() ? progress() : null; }
    monitor();
  }
  setInterval(tick, 1000);


  // ---- Scene Chat (scenechat.py): the director's canned replies, chosen as the manager chooses them ------------------
  const chat = () => S.answers['/api/scene-chat'];
  const CHAT = { most: 4, lasts: 15 * 60 };
  const SAME = { keyboards: ['keys', 'keyboard', 'synth', 'organ'], drums: ['drum', 'drummer', 'kit'], vocals: ['singer', 'singing', 'vocal', 'vocalist', 'voice'],
    guitar: ['guitarist'], bass: ['bassist'], band: ['whole band', 'wide', 'wide shot', 'everyone'], host: ['host'], board: ['cutting board', 'board', 'knife', 'chopping'],
    stovetop: ['stove', 'pan', 'pot', 'hob'], cook_host: ['host', 'chef'], kitchen_wide: ['wide', 'whole kitchen'], wide: ['wide', 'wide shot', 'everyone'] };
  const said = (who, text, more = {}) => { const m = { id: Math.random().toString(16).slice(2, 10), at: now(), who, text, ...more }; chat().messages.push(m); chat().messages = chat().messages.slice(-200); return m; };
  const has = (text, word) => new RegExp(`(^|[^\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`, 'i').test(text);
  function chatTopic(text) {
    const words = S.answers['/api/event-mode']?.words || {};
    const found = [];
    for (const [key, name] of director().instruments || []) {
      const short = name.split(/ \/ | \(/)[0].toLowerCase();
      for (const word of [name.toLowerCase(), short, ...(SAME[key] || [])]) found.push([word, key, short]);
    }
    for (const word of ['crowd', 'audience', 'congregation', words.crowd || 'crowd']) found.push([word, 'crowd', words.crowd || 'crowd']);
    for (const c of cams().cameras) found.push([c.name.toLowerCase(), `camera:${c.id}`, c.name]);
    found.sort((a, b) => b[0].length - a[0].length);
    return found.find(([word]) => has(text, word)) || null;
  }
  function chatActive() { const c = chat(); c.wishes = c.wishes.filter(w => w.until > now() || (said('director', `Wish expired: “${w.text}”`, { system: true }), false)); chatAsk(); return c.wishes.sort((a, b) => b.at - a.at); }
  // "Is this better?": a minute after a wish first moved a shot, once, one question at a time (SceneChat.asking).
  function chatAsk() {
    const c = chat(); if (c.messages.some(m => m.ask && !m.answered && c.wishes.some(w => w.id === m.ask))) return;
    const w = [...c.wishes].sort((a, b) => b.at - a.at).find(x => x.moved_at && !x.asked && now() - x.moved_at >= 60);
    if (!w || w.until - now() < 60) return;
    w.asked = now(); said('director', `Is this better? “${w.text}”`, { ask: w.id, choices: w.topic === 'cycle' ? ['better', 'undo'] : ['better', 'too_much', 'undo'] });
  }
  // The split command (chatsplit.py): "split Keys and Drum Cam" puts the two on air side by side ("split keys, drums and
  // bass" those three, up to nine), and is no wish.
  function chatCamera(words) {
    const topic = chatTopic(words.trim()); if (!topic) return [];
    if (topic[1].startsWith('camera:')) return [topic[1].slice(7)];
    return cams().cameras.filter(c => ((director().camera_focus || {})[c.id] || []).includes(topic[1])).map(c => c.id);
  }
  function chatSplit(text) {
    const lead = text.match(/^(?:(?:a|go|do|show|give me|put up)\s+(?:a\s+)?)?(?:split(?:[ -]?screen)?|side[ -]by[ -]side)\b[\s:,]*(?:(?:of|with|between|on|for)\s+)?(.*?)(?:[\s,]+(?:side[ -]by[ -]side|together))?[\s.!]*$/i);
    const tail = text.match(/^(?:show\s+|put\s+|give me\s+)?(.+?)[\s,]+(?:side[ -]by[ -]side|(?:in|as|on)\s+(?:a\s+)?split(?:[ -]?screen)?|split(?:[ -]?screen)?)[\s.!]*$/i);
    if (!lead && !tail) return null;
    const rest = (lead || tail)[1], names = cams().cameras.map(c => c.name);
    const joins = [...rest.matchAll(/\s*,\s*(?:and|with|plus)\s+|\s+(?:and|with|beside|next to|plus|alongside|vs|versus)\s+|\s*[,+&/|]\s*/gi)];
    let problem = null, unknown = null;
    // Every way of dividing the words is tried, the most cameras first: a camera may be named "Bass and Drums".
    const read = (start, taken) => {
      const ends = [...joins.filter(j => j.index > start).map(j => [j.index, j.index + j[0].length]), [rest.length, null]];
      for (const [end, after] of ends) {
        const side = rest.slice(start, end).trim(), hit = chatCamera(rest.slice(start, end));
        if (hit.length > 1) problem = problem || `“${side}” is said for more than one camera (${hit.map(named).join(', ')}): name one of them.`;
        if (side && !hit.length) unknown = unknown || side;
        if (hit.length !== 1) continue;
        if (taken.includes(hit[0])) { problem = problem || (taken.length === 1 ? `A split needs two different cameras: both of those are ${named(hit[0])}.` : `A split needs different cameras: ${named(hit[0])} is named twice.`); continue; }
        if (after === null) { if (taken.length) return [hit[0]]; continue; }
        if (taken.length + 1 >= 9) { problem = problem || 'A split shows 9 cameras at most.'; continue; }
        const more = read(after, [...taken, hit[0]]);
        if (more) return [hit[0], ...more];
      }
      return null;
    };
    const found = joins.length ? read(0, []) : null;
    if (found) {
      const d = director(); takeSplit(found);
      const shown = d.pair || found;
      return shown.length === 2 ? `Split screen: ${named(shown[0])} on the left, ${named(shown[1])} on the right.`
        : `Split screen of ${shown.length}, ${shown.length === 3 ? 'left to right' : 'left to right, then down'}: ${shown.slice(0, -1).map(named).join(', ')} and ${named(shown[shown.length - 1])}.`;
    }
    if (!lead || /\b(?:less|fewer|more|often|longer|shorter|never|don'?t|do not|stop|no more|too (?:much|many|long|often))\b/i.test(text)) return null;
    if (problem) return problem;
    if (names.length < 2) return 'A split needs two cameras.';
    return unknown ? `No camera answers to “${unknown}”. The cameras: ${names.join(', ')}.` : `Name two or more cameras, the left one first: “split ${names[0]} and ${names[1]}”.`;
  }
  function chatSay(text) {
    if (chat().ai_tier === 'none') return answer({ detail: 'Wishes need AI assistance (Standard or Plus): at No AI there is no model to tell.' }, 409);
    text = text.split(/\s+/).join(' ').trim().slice(0, 160);
    if (!text) return answer({ detail: 'Type a wish first' }, 400);
    const split = chatSplit(text);
    if (split) { const mine = said('you', text), r = said('director', split, { to: mine.id }); save(); return answer({ ...chat(), reply: r }); }
    const mine = said('you', text), active = chatActive();
    const clearing = text.match(/^\s*(?:clear|reset|cancel|forget|drop|undo|never ?mind|back to (?:the )?(?:brief|normal))\b(?:\s+(?:it|that|all|everything|them))*\s*(.*?)[.!]*\s*$/i);
    const way = /\b(less|fewer|not so much|too much|stop|avoid|no more|never|don'?t|away from|skip|enough)\b/i.test(text) ? 'less' : /\b(only|just|stay on|stay with|stick to|keep on)\b/i.test(text) ? 'only' : /\b(more|focus|favou?r|feature|show|go to|cut to|watch|follow|get)\b/i.test(text) ? 'more' : null;
    let reply;
    if (clearing && !/\bmore\b/i.test(clearing[1] || '')) {
      const topic = clearing[1] ? chatTopic(clearing[1]) : null;
      const hit = active.filter(w => !topic || w.topic === topic[1]);
      chat().wishes = active.filter(w => !hit.includes(w));
      reply = topic ? (hit.length ? `Cleared: ${topic[2]}.` : `Nothing to clear about the ${topic[2]}.`) : hit.length ? 'Cleared. Back to the brief.' : 'Nothing to clear: only the brief is in force.';
    } else {
      const topic = chatTopic(text), name = topic && topic[2], on = topic && (topic[1].startsWith('camera:') || /\d$/.test(name)) ? name : `the ${name}`;
      const replaced = active.filter(w => (topic && w.topic === topic[1]) || w.text.toLowerCase() === text.toLowerCase());
      let wishes = [{ id: mine.id, text, at: mine.at, until: mine.at + CHAT.lasts, topic: topic && topic[1], toward: way, about: name }, ...active.filter(w => !replaced.includes(w))];
      const dropped = wishes.slice(CHAT.most); wishes = wishes.slice(0, CHAT.most); chat().wishes = wishes;
      reply = !topic ? (way === 'less' ? 'Noted: less of that.' : 'On it.')
        : replaced.length && replaced[0].toward !== way ? (way === 'less' || way === 'more' ? `Changing focus: ${way} on ${on}.` : `Changing focus: ${on}.`)
        : way === 'less' ? `Less on ${on}.` : way === 'only' ? `Staying with ${on}.` : way === 'more' ? `More on ${on}.` : `On it: ${on}.`;
      if (dropped.length) reply += ` Dropped the oldest wish (“${dropped[0].text}”): ${CHAT.most} at a time.`;
      S.chatNoted = null;
    }
    const r = said('director', reply, { to: mine.id }); save();
    return answer({ ...chat(), reply: r });
  }
  function chatCut(where) {
    const c = chat(); if (!c || !where) return;
    const latest = [...c.wishes].sort((a, b) => b.at - a.at)[0];
    if (!latest || S.chatNoted === latest.id || now() - latest.at > 180) return;
    S.chatNoted = latest.id; latest.moved_at = latest.moved_at || now(); said('director', `Cut to ${where}: rated best by the model.`, { system: true });
  }
  function chatPost(body) {
    const c = chat(); if (!c) return answer({ detail: 'Not in the demo' }, 404);
    if ('say' in body) return chatSay(String(body.say || ''));
    let reply = null;
    if ('answer' in body) {
      const a = body.answer || {}, w = chatActive().find(x => x.id === a.wish), labels = { better: 'Better', too_much: 'Too much', undo: 'Undo' };
      if (!labels[a.said]) return answer({ detail: 'The answer is better, too_much or undo' }, 400);
      if (!w) return answer({ detail: 'That wish is no longer in force' }, 404);
      c.messages.forEach(m => { if (m.ask === w.id && !m.answered) m.answered = a.said; });
      const mine = said('you', labels[a.said], { feedback: true, to: w.id });
      let text;
      if (a.said === 'better') text = `Good: keeping “${w.text}”.`;
      else if (a.said === 'too_much') { w.scale = (w.scale || 1) / 2; text = `Halved: “${w.text}” now moves its cameras’ ratings by ${3 * w.scale}.`; }
      else { c.wishes = c.wishes.filter(x => x !== w); text = `Undone: “${w.text}”.` + (c.wishes.length ? '' : ' Back to the brief.'); }
      reply = said('director', text, { to: mine.id });
    } else if ('clear' in body) {
      const active = chatActive(), hit = active.filter(w => body.clear === 'all' || w.id === body.clear);
      c.wishes = active.filter(w => !hit.includes(w));
      reply = said('director', body.clear === 'all' ? (hit.length ? 'Cleared. Back to the brief.' : 'Nothing to clear.') : `Cleared: “${hit[0]?.text || ''}”`);
    } else if ('brief' in body) {
      const text = String(body.brief).split(/\s+/).join(' ').trim();
      if (text !== c.brief) { c.brief = text; said('you', text ? `Brief: ${text}` : 'Brief cleared', { brief: true }); reply = said('director', text ? 'Brief updated.' : 'Brief cleared: the rolling wishes only.'); }
    } else if (body.new_show) {
      Object.assign(c, { show: { id: Math.random().toString(16).slice(2, 10), started: now() }, wishes: [], messages: [] });
      said('director', 'New show. The brief stays; no wishes yet.');
    }
    save(); return answer({ ...c, reply });
  }

  // ---- Cooking's recipe (recipe.py, speech.py): its steps followed, edited and moved through here, and what the cook
  // says simulated with the Recipe page's "Try a phrase". As the manager does it, in a smaller way: the shots each step
  // has had are made up from its time (a station counts as shown after 15 s), and a pasted recipe is read by its headings.
  const R = () => S.answers['/api/recipe'];
  const cooking = () => S.answers['/api/event-mode']?.mode === 'cooking';
  function recipeStart() {
    // The recipe as recorded, its times brought forward so that the step being cooked began a minute ago.
    const r = R(); if (!r || S.cook) return;
    const p = r.progress || { steps: [] }, began = p.steps.filter(s => s.began != null).map(s => s.began), shift = began.length ? now() - 60 - Math.max(...began) : 0;
    S.cook = { current: p.current_id || null, since: p.current_id ? now() - 60 : null, status: {}, began: {}, ran: {}, undos: [], history: [], flash: {} };
    for (const s of p.steps) { if (['done', 'skipped'].includes(s.status)) S.cook.status[s.id] = s.status; if (s.began != null) S.cook.began[s.id] = s.began + shift; if (s.seconds != null && s.status !== 'current') S.cook.ran[s.id] = s.seconds; }
    const v = r.voice; if (v) { const last = Math.max(0, ...v.heard.map(e => e.at)); v.heard.forEach(e => { e.at += now() - 75 - last; }); }
  }
  function run() {
    const r = R(); if (!r || !r.recipe) return [];
    const out = [];
    for (const [section, key, word] of [['prep', 'prep', 'Prep'], ['method', 'steps', 'Step']]) (r.recipe[key] || []).forEach((s, n) => out.push({ ...s, section, number: n + 1, label: `${word} ${n + 1}` }));
    return out;
  }
  const at = id => run().findIndex(s => s.id === id);
  function pendingFrom(start) { const steps = run(), c = S.cook; for (let n = Math.max(0, start); n < steps.length; n++) if (steps[n].id !== c.current && !c.status[steps[n].id]) return n; return null; }
  const upcoming = () => pendingFrom(S.cook.current == null ? 0 : at(S.cook.current) + 1);
  function remember(what, recipe) { const c = S.cook; c.undos.push({ what, state: copy({ current: c.current, status: c.status, began: c.began, ran: c.ran, since: c.since }), recipe: recipe ? copy(recipe) : null }); c.undos = c.undos.slice(-30); }
  function begin(index, by, keep = true) {
    const steps = run(), c = S.cook; if (!steps.length) return null;
    index = Math.max(0, Math.min(index, steps.length - 1));
    const target = steps[index], here = c.current == null ? null : at(c.current);
    if (index === here) return target;
    if (keep) remember(`${target.label} begun (${by})`);
    if (c.current != null) { c.ran[c.current] = (c.ran[c.current] || 0) + (now() - c.since); if (here == null || index > here) c.status[c.current] = c.status[c.current] || 'done'; else delete c.status[c.current]; }
    delete c.status[target.id]; c.current = target.id; c.since = now(); c.began[target.id] = c.began[target.id] || now();
    c.part = 0; c.partSince = now();                                                  // a step begins at its first part
    return target;
  }
  // The parts of a step (recipe.parts_of), as the manager recorded them for each step, followed within the step called:
  // here one part on every PART_S, standing in for the model seeing it, or at once when its own verb is said ("Try a
  // phrase"); only forward, never past the step, and not at all with the director's following of parts switched off.
  const PART_S = 50, PART_MIN_S = 15;
  const WEAK_STEMS = ['add', 'put', 'let', 'set', 'mak', 'us', 'start', 'turn', 'check', 'continu', 'finish', 'plac', 'get', 'top', 'leav', 'rest', 'return', 'cook', 'prepar', 'tak', 'keep'];
  const partsFollowed = () => R()?.progress?.parts_follow !== false;
  function partsOf(id) { const p = (R()?.progress?.steps || []).find(s => s.id === id)?.parts; return partsFollowed() && Array.isArray(p) && p.length > 1 ? p : null; }
  function partNow() {
    const c = S.cook, parts = c?.current != null ? partsOf(c.current) : null; if (!parts) return null;
    if (c.part == null) {
      // As recorded: the part the manager was at, for as long as it had been at it.
      const kept = R().progress?.current_id === c.current ? R().progress?.part : null;
      c.part = Math.max(0, Math.min(parts.length - 1, (kept?.number || 1) - 1)); c.partSince = Math.max(c.since, now() - (kept?.seconds ?? 0));
    }
    while (c.part + 1 < parts.length && now() - c.partSince >= PART_S) { c.partSince += PART_S; c.part += 1; }
    return { number: c.part + 1, of: parts.length, caption: parts[c.part], captions: parts, seconds: Math.round(now() - c.partSince) };
  }
  function verbStem(caption) { const first = String(caption || '').split(' ')[0].toLowerCase(); let stem = first.endsWith('ing') ? first.slice(0, -3) : first; if (/([^aeiou])\1$/.test(stem)) stem = stem.slice(0, -1); return stem; }
  function partHeard(words) {
    const c = S.cook, part = partNow(); if (!part || part.number >= part.of || now() - c.partSince < PART_MIN_S) return null;
    const stem = verbStem(part.captions[part.number]);
    if (stem.length < 3 || WEAK_STEMS.includes(stem) || stem === verbStem(part.caption) || !words.some(w => w.startsWith(stem))) return null;
    c.part += 1; c.partSince = now();
    return partNow();
  }
  function progress() {
    const r = R(), c = S.cook, steps = run(); if (!r?.recipe) return null;
    const t = now(), index = c.current == null ? -1 : at(c.current), next = upcoming();
    const shown = id => { const ran = (c.ran[id] || 0) + (id === c.current ? t - c.since : 0); return ran; };
    const listed = steps.map((s, n) => ({ id: s.id, label: s.label, section: s.section, number: s.number, caption: s.caption, text: s.text, stations: s.stations, short: s.short || null, details: s.details || null, details_on_screen: s.details_on_screen ?? null,
      status: s.id === c.current && !c.status[s.id] ? 'current' : c.status[s.id] || 'to come', parts: partsOf(s.id), began: c.began[s.id] ?? null, seconds: c.began[s.id] != null ? Math.round(shown(s.id)) : null,
      shots: c.began[s.id] != null && (c.status[s.id] === 'done' || shown(s.id) >= 15) ? s.stations : [], next: n === next }));
    const step = index >= 0 ? steps[index] : null;
    return { title: r.recipe.title, url: r.recipe.url, count: steps.length, current: index >= 0 ? index + 1 : null, current_id: c.current, step, next: next != null ? steps[next] : null,
      seconds: step ? Math.round(t - c.since) : null, needs: step && t - c.since < 15 ? Object.fromEntries(step.stations.map(k => [k, 1])) : {}, follow: r.progress?.follow || 'manual',
      parts_follow: partsFollowed(), part: partNow(),
      covered: {}, missed: [], caption: null, history: [], steps: listed, prep: { count: steps.filter(s => s.section === 'prep').length, shown: r.overlay.prep !== false },
      finished: listed.length > 0 && listed.every(s => ['done', 'skipped'].includes(s.status)), undo: c.undos.length ? c.undos[c.undos.length - 1].what : null };
  }
  // The show's own words told to Whisper (speechwords.py), as the manager gathers them, a little simplified: the words
  // typed, and in Cooking the recipe's title and each ingredient's name with its amount, units and preparation left off.
  const WORD_UNITS = /\b(?:cups?|tablespoons?|tbsp|teaspoons?|tsp|grams?|g|kg|ml|l|oz|ounces?|lbs?|pounds?|pinch(?:es)?|cloves?|cans?|sticks?|sleeves?|packages?|bags?|large|medium|small|whole|of|chopped|diced|minced|sliced|softened|melted|salted|unsalted|fresh|freshly)\b/gi;
  function speechWordsRead() {
    const w = S.speechWords = S.speechWords || { words: '', on: true };
    if (!w.on) return { words: w.words, word_list: false, words_told: null };
    const r = R(), recipe = cooking() && r && r.recipe, found = w.words.split(/[,\n;]/).map(x => x.trim()).filter(Boolean);
    if (recipe && recipe.title) found.push(recipe.title);
    for (const line of (recipe && recipe.ingredients) || []) {
      const name = String(line).toLowerCase().replace(/\([^)]*\)/g, ' ').split(/,|\bto taste\b/)[0].replace(/[\d./½¼¾⅓⅔]+/g, ' ').replace(WORD_UNITS, ' ').split(/\s+/).filter(Boolean).slice(-4).join(' ');
      if (name) found.push(name);
    }
    const seen = new Set(), kept = [];
    for (const word of found) { const k = word.toLowerCase(); if (word.length < 3 || seen.has(k)) continue; seen.add(k); kept.push(word); }
    let told = '';
    for (const word of kept) { const more = told ? `${told}, ${word}` : word; if (more.length + 1 > 400) break; told = more; }
    return { words: w.words, word_list: true, words_told: told ? `${told}.` : null };
  }
  function speechWordsPost(body) {
    const w = S.speechWords = S.speechWords || { words: '', on: true };
    if ('words' in body) {
      if (typeof body.words !== 'string' || body.words.length > 600) return 'words is 600 characters at most';
      w.words = body.words.split(/[,\n;]/).map(x => x.trim()).filter(Boolean).join('\n');
    }
    if (typeof body.word_list === 'boolean') w.on = body.word_list;
    return null;
  }
  function recipeRead() {
    recipeStart();
    const r = R(), v = r.voice;
    v.listening = v.enabled && cooking(); v.problem = null; v.runtime = v.installed = true;
    return { ...r, recipe: r.recipe && { ...r.recipe, equipment: r.recipe.equipment || [], text: recipeText(r.recipe) }, cooking: cooking(), progress: progress(), prep: { model: null, check: prepCheck(r.recipe) }, overlay: { ...r.overlay, ...whenShown(r.overlay), up: !!r.recipe && cooking() && cardUp(), hidden: S.cook?.hidden != null, page: null, showing: { on: !!r.recipe, side: 'right' } }, voice: { ...v, ...speechWordsRead(), heard: v.heard.map(e => ({ ...e, ago: Math.round(now() - e.at) })) } };
  }
  const refused = (detail, status = 400) => answer({ detail }, status);
  function stepPost(body) {
    recipeStart();
    const c = S.cook, steps = run(); if (!steps.length) return refused('No recipe is loaded', 409);
    const known = Object.fromEntries(steps.map(s => [s.id, s]));
    if ('go' in body) {
      if (body.go === 'next') { const n = upcoming(); if (n != null) begin(n, 'operator'); else if (c.current && !c.status[c.current]) { remember(`${known[c.current].label} done (operator)`); c.status[c.current] = 'done'; } }
      else if (body.go === 'back') begin(c.current == null ? 0 : at(c.current) - 1, 'operator');
      else if (Number.isInteger(body.go) && body.go >= 1 && body.go <= steps.length) begin(body.go - 1, 'operator');
      else return refused('go must be "next", "back" or a step number');
    } else if ('mark' in body) {
      const s = known[body.id]; if (!s || !['done', 'skipped', 'pending'].includes(body.mark)) return refused('mark a step of the recipe "done", "skipped" or "pending"');
      remember(`${s.label} ${body.mark === 'pending' ? 'to come again' : body.mark} (operator)`);
      if (body.id === c.current && body.mark !== 'pending') { const n = upcoming(); if (n != null) begin(n, 'operator', false); c.status[body.id] = body.mark; }
      else if (body.mark === 'pending') delete c.status[body.id]; else c.status[body.id] = body.mark;
    } else if (body.undo) {
      const last = c.undos.pop(); if (!last) return refused('Nothing to undo', 409);
      Object.assign(c, last.state); if (last.recipe) R().recipe = last.recipe;
    } else if (body.skip_prep) {
      const prep = steps.filter(s => s.section === 'prep'); if (!prep.length) return refused('The recipe has no preparation', 409);
      remember('preparation skipped (operator)'); const onPrep = c.current && known[c.current].section === 'prep';
      prep.forEach(s => { if (!c.status[s.id] && s.id !== c.current) c.status[s.id] = 'skipped'; });
      if (onPrep) { const left = c.current, n = pendingFrom(prep.length); if (n != null) { begin(n, 'operator', false); c.status[left] = 'skipped'; } }
    } else if ('pop' in body) { if (!known[body.pop]) return refused('pop up a step of the recipe'); popUp(known[body.pop]); }
    else if ('id' in body) { if (!known[body.id]) return refused('that step is no longer in the recipe'); begin(at(body.id), 'operator'); }
    save(); return answer(recipeRead());
  }
  const shortCaption = text => { const t = text.replace(/\.$/, '').split(/[,;.]/)[0].trim(); return t.length <= 80 ? t : `${t.slice(0, 79).replace(/\s+\S*$/, '')}…`; };
  function freshId(prefix, taken) { for (let n = 1; ; n++) if (!taken.has(`${prefix}${n}`)) return `${prefix}${n}`; }
  function editPost(body) {
    const r = R(); if (!r.recipe) return refused('No recipe is loaded', 409);
    const before = copy(r.recipe), recipe = copy(r.recipe), parts = { prep: recipe.prep = recipe.prep || [], method: recipe.steps };
    const find = id => { for (const [name, list] of Object.entries(parts)) { const n = list.findIndex(s => s.id === id); if (n >= 0) return [name, n]; } return null; };
    const fill = (s, given) => {
      if ('text' in given) { const text = String(given.text || '').trim().slice(0, 400); if (!text) throw new Error('a step needs some words'); if (text !== s.text) { s.text = text; if (!('caption' in given)) s.caption = shortCaption(text); if (!('stations' in given)) s.stations = s.stations || []; } }
      if ('caption' in given) s.caption = String(given.caption || '').trim().slice(0, 80) || shortCaption(s.text);
      if (Array.isArray(given.stations)) s.stations = given.stations.filter(k => r.stations.some(([key]) => key === k)).slice(0, 2);
      if ('details_on_screen' in given) { if (![true, false, null].includes(given.details_on_screen)) throw new Error('details_on_screen is true, false or null (as set for every step)'); if (given.details_on_screen === null) delete s.details_on_screen; else s.details_on_screen = given.details_on_screen; }
      return s;
    };
    try {
      if (body.action === 'update') { const f = find(body.id); if (!f) throw new Error('that step is no longer in the recipe'); fill(parts[f[0]][f[1]], body); }
      else if (body.action === 'add') {
        const list = parts[body.section || 'method']; if (!list) throw new Error('a step is in the preparation ("prep") or the method ("method")');
        const taken = new Set([...parts.prep, ...parts.method].map(s => s.id));
        const s = fill({ id: freshId(body.section === 'prep' ? 'p' : 's', taken), stations: [] }, body); if (!s.caption) s.caption = shortCaption(s.text);
        list.splice(Number.isInteger(body.at) ? Math.max(0, Math.min(body.at, list.length)) : list.length, 0, s);
      } else if (body.action === 'delete') { const f = find(body.id); if (!f) throw new Error('that step is no longer in the recipe'); parts[f[0]].splice(f[1], 1); }
      else if (body.action === 'move') {
        const f = find(body.id); if (!f || !Number.isInteger(body.to)) throw new Error('say where the step goes');
        const [s] = parts[f[0]].splice(f[1], 1), target = parts[body.section || f[0]]; target.splice(Math.max(0, Math.min(body.to, target.length)), 0, s);
      } else if (body.action === 'details') {
        if ('title' in body) recipe.title = String(body.title || '').trim() || recipe.title;
        if ('url' in body) recipe.url = String(body.url || '').trim();
        for (const key of ['ingredients', 'equipment']) if (key in body) recipe[key] = (Array.isArray(body[key]) ? body[key] : String(body[key]).split('\n')).map(l => l.trim().replace(/^[-*•]\s*/, '')).filter(Boolean);
      } else if (body.action === 'text') {
        // The whole recipe edited as text: a step whose words are unchanged keeps its id (and what it has had); others are new.
        const found = readText(body.text || ''); if (!found.steps.length) throw new Error('a recipe needs at least one step');
        const left = [...parts.prep, ...parts.method], taken = new Set(left.map(s => s.id));
        const keep = (text, prefix) => { const n = left.findIndex(s => s.text === text); if (n >= 0) return left.splice(n, 1)[0]; const id = freshId(prefix, taken); taken.add(id); return { id, text, caption: shortCaption(text), stations: [] }; };
        Object.assign(recipe, { title: found.title, ingredients: found.ingredients, equipment: found.equipment });
        parts.prep.splice(0, parts.prep.length, ...found.prep.map(t => keep(t, 'p'))); parts.method.splice(0, parts.method.length, ...found.steps.map(t => keep(t, 's')));
      } else throw new Error('the change is "update", "add", "delete", "move", "details" or "text"');
      if (!parts.method.length) throw new Error('the method needs at least one step: add another before deleting this one');
    } catch (error) { return refused(error.message); }
    remember({ update: 'step edited', add: 'step added', delete: 'step deleted', move: 'step moved', details: 'recipe details changed', text: 'recipe text edited' }[body.action], before);
    r.recipe = recipe;
    const ids = new Set(run().map(s => s.id)), c = S.cook;
    for (const table of [c.status, c.began, c.ran]) for (const id of Object.keys(table)) if (!ids.has(id)) delete table[id];
    if (c.current && !ids.has(c.current)) { c.current = null; const n = pendingFrom(0); if (n != null) begin(n, 'operator', false); }
    save(); return answer(recipeRead());
  }
  function readText(text) {
    // Read as recipe.from_text does, by its headings: a title, the ingredients, the equipment, any preparation, the method.
    const HEAD = { ingredients: 'ingredients', ingredient: 'ingredients', equipment: 'equipment', tools: 'equipment', utensils: 'equipment', 'you will need': 'equipment', "you'll need": 'equipment',
      method: 'steps', directions: 'steps', instructions: 'steps', steps: 'steps', preparation: 'prep', prep: 'prep', 'before you start': 'prep', 'mise en place': 'prep', 'before you begin': 'prep' };
    const found = { ingredients: [], equipment: [], prep: [], steps: [], none: [] }; let title = '', part = null;
    for (const raw of String(text).split('\n')) {
      const line = raw.trim(); if (!line) continue;
      const head = HEAD[line.toLowerCase().replace(/:$/, '').trim()]; if (head) { part = head; continue; }
      if (!title && !part && !/^(\d+[.)]|[-*•])\s/.test(line)) { title = line; continue; }
      found[part || 'none'].push(line.replace(/^(step\s*\d+\s*[.):-]?|\d+\s*[.):-]|[-*•])\s*/i, ''));
    }
    if (!found.steps.length) { found.steps = found.none.length ? found.none : found.prep; if (!found.none.length) found.prep = []; }
    return { ...found, title: title || 'Recipe' };
  }
  const recipeText = recipe => [recipe.title, ...(recipe.ingredients?.length ? ['', 'Ingredients', ...recipe.ingredients] : []), ...(recipe.equipment?.length ? ['', 'Equipment', ...recipe.equipment] : []),
    ...(recipe.prep?.length ? ['', 'Preparation', ...recipe.prep.map((s, n) => `${n + 1}. ${s.text}`)] : []), '', 'Method', ...recipe.steps.map((s, n) => `${n + 1}. ${s.text}`)].join('\n');
  // Prep for the show (recipe.concise): the steps made concise for the host to call out. There is no AI model in the
  // demo, so it is always the manager's rules: each step split at its sentences, its short wording from its first
  // clause, the words it came from kept as its details. Check the room and Rehearse are worked out as the manager does.
  const PREP_VERBS = new Set(["add", "arrange", "assemble", "bake", "barbecue", "barbeque", "baste", "beat", "blanch", "blend", "boil", "braise", "brew", "bring", "broil", "brown", "brush", "butter",
    "caramelise", "caramelize", "carve", "char", "check", "chill", "chop", "coat", "combine", "continue", "cook", "cool", "core", "cover", "crack", "cream", "crush", "cut", "debone", "deglaze", "dice",
    "divide", "drain", "drizzle", "dust", "emulsify", "fill", "fillet", "finish", "flip", "fold", "freeze", "fry", "garnish", "grate", "grease", "grill", "grind", "halve", "heat", "julienne", "knead",
    "layer", "leave", "let", "line", "make", "marinate", "measure", "melt", "mince", "mix", "oil", "pat", "peel", "place", "plate", "poach", "portion", "pour", "preheat", "prepare", "press", "process",
    "pulse", "puree", "purée", "put", "quarter", "reduce", "refrigerate", "remove", "render", "repeat", "rest", "return", "rinse", "roast", "roll", "saute", "sauté", "scatter", "score", "scramble", "sear",
    "season", "serve", "set", "shape", "shred", "sift", "simmer", "slice", "smoke", "soak", "spread", "sprinkle", "squeeze", "start", "steam", "stew", "stir", "stir-fry", "strain", "stuff", "sweat",
    "taste", "tip", "toast", "top", "toss", "transfer", "trim", "turn", "use", "wash", "weigh", "whip", "whisk", "wipe", "wrap", "zest"]);
  const NOT_DOING = new Set(["a", "about", "an", "as", "be", "by", "if", "it", "it's", "its", "makes", "note", "note:", "once", "or", "serves", "should", "that", "the", "there", "these", "they", "this",
    "those", "tip:", "we", "when", "which", "yield", "yields", "you", "your"]);
  const LEADS = new Set(["in", "on", "at", "into", "with", "using", "for", "after", "before", "meanwhile", "while", "over", "under", "to", "from", "gently", "carefully",
    "slowly", "quickly", "now", "then", "next", "finally", "first", "again", "still", "also", "just", "lightly", "immediately", "once", "when", "if"]);
  const CAUTION = /^(?:take care|be careful|careful|make sure|be sure|don't|do not|try not|avoid|watch)\b/i;
  const DANGLING = new Set(["a", "an", "and", "at", "by", "for", "from", "in", "into", "its", "of", "on", "or", "over", "some", "the", "then", "to", "until", "with", "your"]);
  const squash = text => String(text || '').split(/\s+/).filter(Boolean).join(' ');
  function firstAction(text) {
    for (const clause of squash(text).split(/(?<=[.;:!?])\s+|,\s+/)) {
      const tokens = clause.split(' ');
      for (let n = 0; n < tokens.length; n++) {
        const bare = tokens[n].toLowerCase().replace(/[^a-zà-ÿ-]/g, '');
        if (PREP_VERBS.has(bare)) return [bare, clauseRest(tokens.slice(n + 1))];
      }
    }
    return null;
  }
  function clauseRest(tokens) {
    const rest = tokens.join(' ').split(/\s+(?:for|until|about|over|in|on|with|into|to|at|while|and|then)\s+\d|\s+(?:until|while|then)\b|[(]/)[0];
    return rest.split(/\s+(?:until|for about|for)\s+/)[0].replace(/^[\s.;:,]+|[\s.;:,]+$/g, '');
  }
  function gerund(verb) {
    if (verb.endsWith('ie')) return `${verb.slice(0, -2)}ying`;
    if (verb.endsWith('e') && !/(ee|ye|oe)$/.test(verb) && verb.length > 2) return `${verb.slice(0, -1)}ing`;
    if ((verb.match(/[aeiou]+/g) || []).length === 1 && /[^aeiou][aeiou][^aeiouwxy]$/.test(verb)) return `${verb}${verb.slice(-1)}ing`;
    return `${verb}ing`;
  }
  const capital = text => text.slice(0, 1).toUpperCase() + text.slice(1);
  function shortFor(text) {
    let found = firstAction(text);
    const tokens = squash(text).split(/(?<=[.;:!?])\s+|,\s+/)[0].split(' '), first = (tokens[0] || '').toLowerCase().replace(/[^a-zà-ÿ-]/g, '');
    if (first && !PREP_VERBS.has(first) && !LEADS.has(first) && !NOT_DOING.has(first) && (!found || found[0] !== first)) found = [first, clauseRest(tokens.slice(1))];
    const said = (found ? `${found[0]} ${found[1]}` : squash(text)).split(' ').slice(0, 8);
    while (said.length > 1 && DANGLING.has(said[said.length - 1].toLowerCase().replace(/[,;:.]+$/, ''))) said.pop();
    return capital(said.join(' ').replace(/^[\s,;:.]+|[\s,;:.]+$/g, '').slice(0, 60));
  }
  function conciseCaption(short) { const found = firstAction(short); return found ? capital(`${gerund(found[0])}${found[1] ? ` ${found[1]}` : ''}`) : shortCaption(short); }
  const doing = part => { const first = (part.split(' ')[0] || '').toLowerCase(); return !CAUTION.test(part) && (!!firstAction(part) || (/^[a-z]/.test(first) && !NOT_DOING.has(first))); };
  function piecesOf(text) {
    const found = []; let waiting = '';
    for (let part of squash(text).split(/(?<=[.!?;])\s+(?=[^\s\d])|,?\s+and then\s+|[,;]\s+then\s+/)) {
      part = part.trim().replace(/^(?:then|now|next|finally|afterwards|after that|and)\b,?\s*/i, '').trim().replace(/[\s;,]+$/, '');
      if (!part) continue;
      part = capital(part) + (/[.!?)]$/.test(part) ? '' : '.');
      if (!doing(part)) { if (found.length) found[found.length - 1] += ` ${part}`; else waiting = `${waiting} ${part}`.trim(); continue; }
      found.push(`${waiting} ${part}`.trim()); waiting = '';
    }
    return found.length ? found : [squash(text)];
  }
  const sameWords = (a, b) => normal(a) === normal(b);
  function conciseRecipe(recipe) {
    const taken = new Set([...(recipe.prep || []), ...recipe.steps].map(s => s.id)), out = { ...copy(recipe) };
    for (const [key, prefix] of [['prep', 'p'], ['steps', 's']]) {
      out[key] = [];
      for (const s of recipe[key] || []) {
        const split = piecesOf(s.text);
        if (split.length === 1 && s.short) { out[key].push(copy(s)); continue; }
        split.forEach((words, n) => {
          const short = shortFor(words), whole = split.length === 1;
          const short_ = whole ? shortFor(s.text) : short;
          const made = { id: n ? freshId(prefix, taken) : s.id, text: whole ? s.text : words, short: short_, caption: conciseCaption(short_), stations: s.stations || [] };
          taken.add(made.id);
          if (!sameWords(short_, made.text)) made.details = made.text;
          if (typeof s.details_on_screen === 'boolean') made.details_on_screen = s.details_on_screen;
          out[key].push(made);
        });
      }
    }
    return out;
  }
  function prepCheck(recipe) {
    // Check the room: the cameras each station has, as the manager recorded them; Rehearse: each step's number (speech.rehearsal).
    if (!recipe) return null;
    const recorded = R().prep?.check?.room || [], cameras = {};
    for (const r of recorded) if (r.cameras.length) for (const k of r.stations) cameras[k] = [...new Set([...(cameras[k] || []), ...r.cameras])];
    // The demonstration's cameras are set up for a band; in Cooking they stand in for a kitchen's, as below. The counter
    // has none, so the room check has a step to flag.
    if (!Object.keys(cameras).length) Object.assign(cameras, { cook_host: ['Centre Wide'], board: ['Stage Left'], stovetop: ['Stage Right'], oven: ['Drums'], mixer: ['Keys'] });
    const steps = [];
    for (const [section, key, word] of [['prep', 'prep', 'Prep'], ['method', 'steps', 'Step']]) (recipe[key] || []).forEach((s, n) => steps.push({ ...s, section, number: n + 1, label: `${word} ${n + 1}` }));
    const spokenNumber = n => Object.keys(NUM).find(k => NUM[k] === n && !/(st|nd|rd|th)$/.test(k)) || String(n);
    return {
      room: steps.map(s => { const found = [...new Set((s.stations || []).flatMap(k => cameras[k] || []))]; return { id: s.id, label: s.label, short: s.short || s.caption, stations: s.stations || [], cameras: found, covered: found.length > 0 }; }),
      calls: steps.map(s => ({ id: s.id, label: s.label, short: s.short || s.caption || s.text, number: `${s.section === 'prep' ? 'prep step' : 'step'} ${spokenNumber(s.number)}` })),
    };
  }
  function prepPost(body) {
    const r = R(); if (!r.recipe) return refused('No recipe is loaded', 409);
    if (body.use_model) note('In the demo there is no AI model: the steps are made concise by the manager’s rules.');
    const proposal = conciseRecipe(r.recipe);
    return answer({ proposal, how: 'rules', why: null, model: null, check: prepCheck(proposal) });
  }
  function loadPost(body) {
    const r = R();
    if (body.clear) { r.recipe = null; S.cook = { current: null, since: null, status: {}, began: {}, ran: {}, undos: [], history: [], flash: {} }; r.voice.heard = []; save(); return answer(recipeRead()); }
    if (body.recipe && r.recipe && Array.isArray(body.recipe.steps) && body.recipe.steps.length) {
      // Prep for the show's concise steps used: an edit of the recipe loaded, which Undo takes back.
      const before = copy(r.recipe), taken = new Set();
      const fix = (list, prefix) => (list || []).filter(s => String(s.text || '').trim()).map(s => {
        const id = s.id && !taken.has(s.id) ? s.id : freshId(prefix, taken); taken.add(id);
        const short = String(s.short || '').trim().slice(0, 60);
        return { ...s, id, text: String(s.text).trim().slice(0, 400), short: short || undefined, details: String(s.details || '').trim().slice(0, 600) || undefined, caption: s.caption || (short ? conciseCaption(short) : shortCaption(s.text)), stations: s.stations || [] };
      });
      remember(body.prepared ? 'concise steps used' : 'recipe saved', before);
      r.recipe = { ...r.recipe, prep: fix(body.recipe.prep, 'p'), steps: fix(body.recipe.steps, 's') };
      const ids = new Set(run().map(s => s.id)), c = S.cook;
      for (const table of [c.status, c.began, c.ran]) for (const id of Object.keys(table)) if (!ids.has(id)) delete table[id];
      if (c.current && !ids.has(c.current)) { c.current = null; const n = pendingFrom(0); if (n != null) begin(n, 'operator', false); }
      save(); return answer(recipeRead());
    }
    if (typeof body.text !== 'string' || !body.text.trim()) { note('In the demo a recipe is not read from the web: paste one instead.'); return refused('In this demo nothing is fetched from the web: paste the recipe as text instead'); }
    // Read as recipe.from_text does, by its headings: a title, the ingredients, any preparation, the method.
    const found = readText(body.text);
    if (!found.steps.length) return refused('a recipe needs at least one step');
    const step = (text, id) => ({ id, text, caption: shortCaption(text), stations: [] });
    r.recipe = { title: found.title, url: String(body.url || '').trim(), ingredients: found.ingredients, equipment: found.equipment, prep: found.prep.map((t, n) => step(t, `p${n + 1}`)), steps: found.steps.map((t, n) => step(t, `s${n + 1}`)) };
    S.cook = { current: null, since: null, status: {}, began: {}, ran: {}, undos: [], history: [], flash: {} };
    save(); return answer(recipeRead());
  }
  // When the recipe card is up (overlay.py: when, moments, card_up): always unless put away, at moments, or only when asked.
  const WHEN = ['always', 'moments', 'asked'], MOMENTS = ['record', 'step', 'end'];
  function whenShown(o) {
    const given = o.moments || {};
    return { when: WHEN.includes(o.when) ? o.when : o.recipe ? 'always' : 'asked', moments: Object.fromEntries(MOMENTS.map(k => [k, given[k] !== false])),
      moment_seconds: o.moment_seconds || 20, step_details: !!o.step_details, step_list: o.step_list !== false, card_seconds: o.card_seconds || 30 };
  }
  // Which card is up (overlay.py card_kind): 'full', the whole recipe; 'steps', the list of steps, as a step begins or is
  // popped up (step_list, on unless switched off); or null.
  function cardKind() {
    const r = R(), c = S.cook, t = now(), f = c.flash || {}, o = whenShown(r.overlay);
    const steps = run(), done = steps.length > 0 && steps.every(s => c.status[s.id]);
    if (!done) c.finished = null; else if (c.finished == null) c.finished = t;
    if (o.step_list && f.popup && f.popup.until > t) return 'steps';
    if (f.recipe && f.recipe.until > t) return 'full';
    if (o.when === 'always') return c.hidden == null ? 'full' : null;
    if (o.when !== 'moments') return null;
    const recording = S.answers['/api/cameras']?.director?.recording;
    const began = [[o.moments.record && recording ? recording.started : null, 'record'], [o.moments.step && c.current ? c.since : null, 'step'], [o.moments.end ? c.finished : null, 'end']];
    const live = began.filter(([b]) => b != null && b <= t && t < b + o.moment_seconds && (c.hidden == null || b > c.hidden)).sort((a, b) => b[0] - a[0])[0];
    return !live ? null : o.step_list && live[1] === 'step' ? 'steps' : 'full';
  }
  const cardUp = () => cardKind() !== null;
  const showCard = () => { S.cook.flash.recipe = { until: now() + whenShown(R().overlay).card_seconds }; S.cook.hidden = null; };
  const hideCard = () => { delete S.cook.flash.recipe; S.cook.hidden = now(); };
  function overlayPost(body) {
    recipeStart();
    const r = R(), o = r.overlay;
    if (body.when !== undefined && !WHEN.includes(body.when)) return refused('when must be "always", "moments" or "asked"');
    if (body.moments !== undefined && (typeof body.moments !== 'object' || Object.entries(body.moments).some(([k, v]) => !MOMENTS.includes(k) || typeof v !== 'boolean'))) return refused('moments are record, step and end, each true or false');
    if (body.moment_seconds !== undefined && !(typeof body.moment_seconds === 'number' && body.moment_seconds >= 5 && body.moment_seconds <= 120)) return refused('moment_seconds must be 5 to 120');
    if (body.card !== undefined && !['show', 'hide'].includes(body.card)) return refused('card must be "show" or "hide"');
    const before = whenShown(o).when;
    for (const k of ['recipe', 'qr', 'captions', 'obs', 'step_details', 'step_list']) if (typeof body[k] === 'boolean') o[k] = body[k];
    if (typeof body.recipe === 'boolean') o.when = body.recipe ? 'always' : 'asked';
    if (body.when) { o.when = body.when; o.recipe = body.when === 'always'; }
    if (body.moments) o.moments = { ...whenShown(o).moments, ...body.moments };
    if (body.moment_seconds) o.moment_seconds = body.moment_seconds;
    if (whenShown(o).when !== before) S.cook.hidden = null;
    if (body.card === 'show') showCard(); else if (body.card === 'hide') hideCard();
    if (typeof body.prep === 'boolean') o.prep = body.prep;
    if (body.follow && r.progress) r.progress.follow = body.follow;
    if (body.parts !== undefined && typeof body.parts !== 'boolean') return refused('parts must be true or false');
    if (typeof body.parts === 'boolean' && r.progress) r.progress.parts_follow = body.parts;
    if (body.obs) { o.scenes = 7; o.problem = null; note('In the demo there is no OBS: the overlay is shown on the programme monitor.'); }
    save(); return answer(recipeRead());
  }

  // What the cook says (speech.py's match, the same phrases and the same refusals, a little simplified).
  const NUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12 };
  const normal = text => String(text).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9'\s-]/g, ' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean)
    .map(w => (w in NUM ? String(NUM[w]) : /^\d+(st|nd|rd|th)$/.test(w) ? w.replace(/\D/g, '') : w)).join(' ');
  const singular = w => (w.length <= 3 || /(ss|us|is)$/.test(w) ? w : /ies$/.test(w) ? `${w.slice(0, -3)}y` : /(oes|ches|shes|xes)$/.test(w) ? w.slice(0, -2) : w.endsWith('s') ? w.slice(0, -1) : w);
  const UNITS = new Set('cup cups tbsp tsp tablespoon tablespoons teaspoon teaspoons g gram grams kg ml l litre litres oz ounce ounces lb lbs pound pounds pinch dash clove cloves can cans tin tins jar jars package packet stick sticks handful bunch sprig sprigs slice slices piece pieces of a an large medium small whole some few little plus optional or to'.split(' '));
  const PREPARED = new Set('chopped diced minced sliced grated softened melted beaten sifted peeled crushed finely roughly thinly freshly fresh cubed halved trimmed crumbled ground packed ripe divided'.split(' '));
  const names = line => String(line).toLowerCase().replace(/\([^)]*\)/g, ' ').split(/,|;|\bto (?:taste|serve)\b|\bfor (?:the )?(?:garnish|serving)\b/)[0].split(/\band\b|\bor\b|\//)
    .map(part => normal(part).split(' ').filter(w => !/^[\d.½¼¾⅓⅔]+$/.test(w) && !UNITS.has(w) && !PREPARED.has(w) && w.length > 1).map(singular).slice(-4)).filter(n => n.length);
  const NEG = /\b(not|don't|dont|didn't|won't|never|isn't|aren't|wasn't|no|can't)\b/;
  const negated = (text, start) => NEG.test(text.slice(0, start).split(' ').slice(-4).join(' '));
  const LED = "(?:on|onto|to|at|for|into|now|start|starting|begin|beginning|it's|its|this is|here's|that's|we're|were|time for|revisit|revisiting|redo|redoing)";
  const STEPS = [[new RegExp(`\\b${LED}\\s+(?:the\\s+|our\\s+)?(?:(prep|preparation)\\s+)?step\\s+(?:number\\s+)?(\\d{1,2})\\b`), 1], [new RegExp(`\\b${LED}\\s+(?:the|our)\\s+(\\d{1,2})\\s+(?:(prep|preparation)\\s+)?step\\b`), 1, true],
    [/\b(?:(prep|preparation)\s+)?step\s+(?:number\s+)?(\d{1,2})\s+(?:now|next|again)\b/, 1], [/^(?:\S+\s+){0,2}?(?:(prep|preparation)\s+)?step\s+(?:number\s+)?(\d{1,2})\b(?!\s+(?:is|was|will|would|can|could|should|where|when|that|of|in)\b)/, 0.85]];
  const ELSEWHERE = /\b(?:in|after|before|from|since|during|like|skip|skipping|until|till)\s+(?:the\s+)?(?:(?:prep|preparation)\s+)?step\s+(?:number\s+)?\d/;
  // As speech.NEXT, "on to the next one" with it ("one" is 1 once normalised).
  const NEXT = /\b(?:on|onto|to|for)\s+(?:the|our)\s+next\s+step\b|^(?:\S+\s+){0,2}?(?:the\s+)?next\s+step\b|\bnext\s+step\s*(?:now|then|please)?$|\b(?:moving|move|let's move|lets move|we'll move|carry|carrying|time to move)\s+on\b(?!\s+to\b)|\b(?:on\s+to|onto)\s+(?:the|our)\s+next\s+(?:one|1)\b|\b(?:go|going|move|moving|head|heading|get|getting)\s+(?:on\s+)?to\s+(?:the|our)\s+next\s+(?:one|1)\b/;
  const BACK = /\b(?:go|going|let's go|lets go|we'll go|jump|jumping|step|stepping|head|heading|come|coming)\s+back\s+(?:a|one)\s+step\b|\bback\s+a\s+step\b|\b(?:to|on|onto)\s+(?:the|our)\s+(?:previous|step before)\b|^(?:\S+\s+){0,2}?(?:the\s+)?previous\s+step\b|\bback\s+to\s+(?:the|our)\s+last\s+step\b/;
  const BACK_ELSEWHERE = /\b(?:in|after|before|during|like|from)\s+(?:the|our)\s+(?:previous|last)\s+step\b/;
  const FINAL = /\b(?:on|onto|to|for|at|now)\s+(?:the|our)\s+(?:final|very last|last)\s+step\b|^(?:\S+\s+){0,2}?(?:the\s+)?final\s+step\b/;
  const BACK_TO = /\b(?:go|going|let's go|lets go|we'll go|jump|jumping|head|heading|come|coming|get|getting)?\s*back\s+to\s+(?:the\s+|our\s+)?(.+)$/;
  const JUMP_TO = /\b(?:jump|jumping|skip|skipping|fast forward)\s+(?:ahead\s+|forward\s+|back\s+)?to\s+(?:the\s+|our\s+)?(.+)$/;
  const CALLED = /\b(?:now to|on to|onto|back to|time for|next up|here's|here is|here are|here comes|in goes|in go|let's add|lets add|add our|grab our|our)\b/;
  const MOVING = /\b(?:moving|move|let's move|lets move|we'll move|carry|carrying|going|let's go)\s+on\s+to\s+(?:the\s+|our\s+)?(.+)$/;
  const RECIPE = /\b(?:see|show|look at|have a look at|take a look at|pull up|put up|bring up|check out|pop up)\s+(?:you\s+|us\s+|me\s+|everyone\s+|you guys\s+)?(?:the|that|this|our|my|a)\s+(?:full\s+|whole\s+)?recipe\b(?!\s+(?:calls|says|uses|needs|asks|wants|has|is|was|said|will|book|card)\b)|\bhere's\s+(?:the|that|our|my)\s+(?:full\s+)?recipe\b|\brecipe\s+(?:on|up on)\s+(?:the\s+)?screen\b/;
  const OUR = '(?:the|that|this|our|my)\\s+(?:full\\s+|whole\\s+)?recipe';
  const HIDE = new RegExp(`\\b(?:hide|close|put away|take away|take down|take off|get rid of|clear away|lose)\\s+${OUR}\\b(?!\\s+book\\b)|\\b(?:put|take|get)\\s+${OUR}(?:\\s+card)?\\s+(?:away|down|off)\\b|\\brecipe\\s+off\\s+(?:the\\s+)?screen\\b`);
  const STOP = new Set('the a an to on onto and then our my some of in into with for it its this that now we let\'s go next bit part so okay ok right is are'.split(' '));
  function cues(text) {
    const steps = run(), found = [], elsewhere = ELSEWHERE.test(text);
    for (const [pattern, score, swapped] of STEPS) {
      const m = text.match(pattern); if (!m || negated(text, m.index) || (elsewhere && score === 1)) continue;
      const prep = swapped ? m[2] : m[1], n = Number(swapped ? m[1] : m[2]), section = prep ? 'prep' : 'method';
      const target = steps.find(s => s.section === section && s.number === n);
      found.push({ kind: 'step', score, id: target?.id || null, label: target?.label || `${prep ? 'Prep' : 'Step'} ${n}` }); break;
    }
    if (!found.length) {
      const m = text.match(NEXT), back = text.match(BACK), final = text.match(FINAL), method = steps.filter(s => s.section === 'method');
      if (back && !negated(text, back.index) && !BACK_ELSEWHERE.test(text)) found.push({ kind: 'back', score: 1 });
      else if (final && !negated(text, final.index) && !BACK_ELSEWHERE.test(text) && method.length) found.push({ kind: 'step', score: 1, id: method[method.length - 1].id, label: method[method.length - 1].label });
      else if (m && !negated(text, m.index) && !/\b(?:in|after|before|until|during)\s+(?:the|our)\s+next\s+step\b/.test(text)) found.push({ kind: 'next', score: 1 });
      else {
        // A step by its words: ahead ("moving on to the sauce"), behind ("back to the sauce"), or anywhere ("jump to the eggs").
        const here = S.cook.current == null ? -1 : at(S.cook.current);
        for (const [pattern, keep] of [[MOVING, n => n > here], [BACK_TO, n => n < here], [JUMP_TO, n => n !== here]]) {
          const moving = text.match(pattern);
          if (!moving || negated(text, moving.index)) continue;
          const wanted = moving[1].split(' ').filter(w => !STOP.has(w)).map(singular).slice(0, 6);
          // Equally good matches go to the nearest: "back to the garlic" is the last garlic step, not the first.
          let best = 0, chosen = null;
          steps.map((s, n) => [s, n]).filter(([, n]) => keep(n) && wanted.length).sort((a, b) => Math.abs(a[1] - here) - Math.abs(b[1] - here)).forEach(([s]) => {
            const have = new Set(normal(`${s.caption} ${s.text} ${s.short || ''}`).split(' ').map(singular)); const share = wanted.filter(w => have.has(w)).length / wanted.length;
            if (share > best) { best = share; chosen = s; } });
          if (chosen && best >= 0.5) { found.push({ kind: 'step', score: 0.6 + 0.4 * best, id: chosen.id, label: chosen.label }); break; }
        }
        // A step read out or narrated in its own words moves nothing (speech.py, On the host's call).
      }
    }
    const hide = text.match(HIDE), r = text.match(RECIPE);
    if (hide && !negated(text, hide.index)) found.push({ kind: 'hide', score: 1 });
    else if (r && !negated(text, r.index)) found.push({ kind: 'recipe', score: 1 });
    const words = text.split(' ').map(singular), heard = new Set(words), lines = R().recipe?.ingredients || [], seen = [];
    lines.forEach((line, index) => {
      let best = null, where = 0;
      for (const name of names(line)) { const head = name[name.length - 1]; if (!heard.has(head)) continue; const told = name.slice(0, -1).filter(w => heard.has(w)).length;
        if (!best || told > best[0]) best = [told, name.length > 1 ? told / (name.length - 1) : 1]; where = words.indexOf(head); }
      if (best) seen.push({ index, best, where, heads: new Set(names(line).map(n => n[n.length - 1])) });
    });
    for (const one of seen) {
      const rivals = seen.filter(o => o.index !== one.index && [...o.heads].some(h => one.heads.has(h))).map(o => o.best[0]);
      if (rivals.length && one.best[0] <= Math.max(...rivals)) continue;
      const called = CALLED.test(text.split(' ').slice(Math.max(0, one.where - 4), one.where).join(' '));
      found.push({ kind: 'ingredient', score: 0.85 + 0.15 * one.best[1], line: lines[one.index], index: one.index, where: one.where, called });
    }
    return found.sort((a, b) => (a.kind === 'ingredient' && b.kind === 'ingredient' ? a.where - b.where : 0));
  }
  function popUp(s) { S.cook.flash.popup = { label: s.label, of: run().filter(x => x.section === s.section).length, caption: s.caption, until: now() + 8 }; }
  function voicePost(body) {
    recipeStart();
    const r = R(), v = r.voice;
    if (!('say' in body)) {
      if (typeof body.enabled === 'boolean') v.enabled = body.enabled;
      for (const [k, on] of Object.entries(body.cues || {})) if (k in v.cues) v.cues[k] = !!on;
      if (typeof body.device === 'string') { v.device = body.device.trim(); v.source = v.device || 'BlackHole 2ch'; }
      if (body.model) v.model = body.model;
      const wrong = speechWordsPost(body); if (wrong) return refused(wrong);
      save(); return answer(recipeRead());
    }
    if (!r.recipe) return refused('No recipe is loaded', 409);
    const t = now(), entry = { at: t, text: String(body.say).slice(0, 240), sure: 1, typed: true, did: null, why: null }, reasons = [];
    const aimed = targetCall(entry.text, entry);
    const shot = entry.did ? '' : shotCall(entry.text, entry);
    if (aimed) reasons.push(aimed);
    if (entry.did) { v.heard.unshift(entry); v.heard = v.heard.slice(0, 10); save(); return answer({ ...recipeRead(), said: entry }); }
    if (shot) reasons.push(shot);
    S.lastCue = S.lastCue || {};
    const rest = { recipe: 20, hide: 5, step: 4, next: 8, back: 8, ingredient: 5 };
    for (const cue of cues(normal(body.say))) {
      const kind = ['next', 'back'].includes(cue.kind) ? 'step' : cue.kind === 'hide' ? 'recipe' : cue.kind;
      if (!v.cues[kind]) { reasons.push(`${kind} cues are off`); continue; }
      if (cue.score < v.min_confidence) { reasons.push(`not sure enough (${cue.score.toFixed(2)} of ${v.min_confidence.toFixed(2)} needed)`); continue; }
      const key = cue.kind === 'ingredient' ? `ingredient:${cue.index}` : cue.kind;
      // An ingredient called out ("now to our butter") is shown again even if it just was; named in passing, it rests.
      const resting = cue.kind === 'ingredient' ? (cue.called ? t - (S.lastCue.ingredient || -1e9) < 2 : t - (S.lastCue[key] || -1e9) < 45) : t - (S.lastCue[key] || -1e9) < rest[cue.kind];
      if (resting) { reasons.push('said again too soon'); continue; }
      if (cue.kind === 'recipe') { showCard(); delete S.lastCue.hide; entry.did = `showed the recipe${r.recipe.url ? ' and its QR code' : ''} for 30 s`; }
      else if (cue.kind === 'hide') { hideCard(); delete S.lastCue.recipe; entry.did = 'put the recipe away'; }
      else if (['step', 'next', 'back'].includes(cue.kind)) {
        if (cue.kind === 'step' && !cue.id) { reasons.push(`heard ${cue.label}, but the recipe has no ${cue.label}`); continue; }
        if (cue.kind === 'step' && cue.id === S.cook.current) { reasons.push(`already on ${cue.label}`); continue; }
        const here = S.cook.current == null ? -1 : at(S.cook.current);
        if (cue.kind === 'back' && here <= 0) { reasons.push('heard “back a step”, but there is no step before this one'); continue; }
        const n = cue.kind === 'next' ? upcoming() : cue.kind === 'back' ? here - 1 : at(cue.id); if (n == null) { reasons.push('heard “next step”, but there is no step after this one'); continue; }
        const s = begin(n, 'voice'); popUp(s); entry.did = `moved to ${s.label} and showed it on screen`;
      } else { S.cook.flash.lower = { text: cue.line, until: t + 6 }; entry.did = `showed “${cue.line}” at the foot of the screen${cue.called ? ' (called out)' : ''}`; S.lastCue.ingredient = t; }
      S.lastCue[key] = t; break;
    }
    if (!entry.did) entry.why = [...new Set(reasons)].join('; ') || 'no cue in it';
    // The next part's own verb said: the part moves on, never the step (speech.py).
    const moved = partHeard(normal(body.say).split(' '));
    if (moved) { const s = run()[at(S.cook.current)]; entry.part = `${s.label}, part ${moved.number} of ${moved.of}: ${moved.caption}`; }
    v.heard.unshift(entry); v.heard = v.heard.slice(0, 10);
    save(); return answer({ ...recipeRead(), said: entry });
  }
  // ---- voice shot calls (voicecalls.py): a camera's shot said aloud puts it on air; "Try a phrase" stands in for the host --
  // The phrases each camera answers to are the manager's own, as recorded for each kind of event; the matching is
  // voicecalls.match's, a little simplified: a call word before the phrase, or the phrase said alone; not denied, not a question.
  const mode = () => S.answers['/api/event-mode']?.mode;
  function voiceRead() {
    const recorded = (S.kinds[mode()] || {})['/api/voice'] || S.answers['/api/voice'];
    if (!recorded) return null;
    const v = S.voice = S.voice || { on: {}, phrases: {}, min: null }, shots = copy(recorded.shots), m = shots.mode;
    if (m in v.on) { shots.on = v.on[m] === null ? shots.default : v.on[m]; shots.set = v.on[m] !== null; }
    if (v.min) shots.min_confidence = v.min;
    shots.cameras.forEach(c => {
      if (!(c.id in v.phrases)) return;
      c.phrases = [...v.phrases[c.id].map(p => ({ phrase: p, source: 'own', shared: false })), ...c.phrases.filter(p => p.source !== 'own' && !v.phrases[c.id].some(o => o.toLowerCase() === p.phrase.toLowerCase()))];
    });
    // The built-in words of what a camera shows that it does not answer to (voicecalls.skipped): ["*"] for all of them.
    shots.cameras.forEach(c => {
      if (!(c.id in (v.skip || {}))) return;
      const skip = v.skip[c.id], all = skip.includes('*'), key = w => plainWords(w).map(one).join(' ');
      const role = c.phrases.filter(p => p.source === 'shows' || p.source === 'skipped').map(p => ({ ...p, source: all || skip.some(w => key(w) === key(p.phrase)) ? 'skipped' : 'shows', shared: false }));
      c.phrases = [...c.phrases.filter(p => p.source !== 'shows' && p.source !== 'skipped'), ...role.filter(p => p.source === 'shows'), ...role.filter(p => p.source === 'skipped')];
      c.skip_all = all;
    });
    if (shots.call_words) shots.call_words = { ...shots.call_words, own: ownCallWords() };
    const cue = R()?.voice;
    const named = [...shots.cameras, ...((targetsRead()?.cameras || []).flatMap(c => c.targets))];
    const heard = (cue ? cue.heard : S.voiceHeard || []).map(e => {
      const word = !e.did && /in passing/.test(e.why || '') ? leadIn(e.text, named) : null;
      return { ...e, ago: Math.round(now() - e.at), ...(word ? { call_word: word } : {}) };
    });
    // Zoom calls (voicezoom.py): switched and given phrases of their own for each kind of event, as the manager keeps them.
    const zooms = recorded.zooms ? copy(recorded.zooms) : null;
    if (zooms) {
      const zm = zooms.mode, zon = (v.zoomOn || {})[zm], own = (v.zoomPhrases || {})[zm];
      if (zon !== undefined) { zooms.on = zon === null ? zooms.default : zon; zooms.set = zon !== null; }
      if (own) { zooms.own = own; zooms.phrases = [...own.map(p => ({ ...p, source: 'own' })), ...zooms.phrases.filter(p => p.source !== 'own')]; }
    }
    const spotter = recorded.spotter ? { ...recorded.spotter, ...(typeof v.spotter === 'boolean' ? { enabled: v.spotter } : {}) } : null;
    return { ...recorded, ...(cue ? { enabled: cue.enabled, device: cue.device, source: cue.source, model: cue.model } : {}), spotter, listening: !!(cue ? cue.enabled : recorded.enabled) && (shots.on || mode() === 'cooking'), shots, zooms, targets: targetsRead(), heard, ...speechWordsRead() };
  }
  const LEAD = /\b(?:(?:cut|cutting|switch|switching|go|going|jump|change|move|take|let's go|lets go|let's cut|let's switch)\s+(?:back\s+|over\s+|across\s+)?to|over\s+to|back\s+to|show(?:ing)?(?:\s+(?:me|us|them|you|everyone))?|let's\s+see|lets\s+see|let's\s+look\s+at|(?:let's\s+|lets\s+)?(?:take|have)\s+a\s+(?:quick\s+|closer\s+|little\s+)?look\s+at|(?:let's\s+|lets\s+)?check\s+(?:out|on)|give\s+(?:me|us)|camera\s+on|bring\s+up)\s+(?:the\s+|that\s+|our\s+|my\s+|this\s+)?$/;
  // Call words of this kind of event's own (voicecalls.call_words), heard beside LEAD; kept as tidy_call_words keeps them.
  const ARTICLES = ['the', 'a', 'an', 'that', 'our', 'my', 'your', 'this'];
  const WEAK = new Set([...ARTICLES, 'to', 'at', 'on', 'in', 'of', 'it', 'is', 'we', 'i', 'you', 'me', 'us', 'and', 'so', 'now', 'ok', 'okay', 'um', 'uh', 'there', 'here', 'go', 'over', 'right', 'well', 'just', "let's", 'lets', 'for', 'with', 'up', 'out']);
  const ownCallWords = () => { const own = (S.voice?.callWords || {})[mode()]; return own !== undefined ? own : (((S.kinds[mode()] || {})['/api/voice'] || S.answers['/api/voice'])?.shots?.call_words?.own || []); };
  const callWordsOf = text => { const w = String(text).split(/\s+/).filter(Boolean); while (w.length && ARTICLES.includes(plainWords(w[w.length - 1])[0])) w.pop(); return w.join(' '); };
  function tidyCallWords(list) {
    if (!Array.isArray(list) || list.length > 12) throw new Error('At most 12 call words for a kind of event');
    const kept = [], seen = new Set();
    for (const given of list) {
      const raw = String(given).split(/\s+/).join(' ').trim().replace(/[ ,.!:;]+$/, '');
      if (!raw || raw.length > 40) throw new Error('A call word is 1 to 40 characters');
      const text = callWordsOf(raw), said = plainWords(text);
      if (said.length < 2) throw new Error(`“${raw}” is too short: a call word needs two words or more besides “the” (“pop across to”), so ordinary talk is not taken for a call`);
      if (said.every(w => WEAK.has(w))) throw new Error(`“${text}” is only small words: ordinary talk would call cameras by it`);
      if (said.some(w => ['not', "don't", 'dont', 'never', "won't", 'wont', "can't", 'cannot'].includes(w))) throw new Error(`“${text}” says not to: a call word cannot`);
      const key = said.join(' '); if (seen.has(key)) continue; seen.add(key); kept.push(text);
    }
    return kept;
  }
  const ownLead = () => { const own = ownCallWords().map(p => plainWords(callWordsOf(p)).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')).filter(Boolean); return own.length ? new RegExp(`\\b(?:${own.join('|')})\\s+(?:the\\s+|that\\s+|our\\s+|my\\s+|your\\s+|this\\s+)?$`) : null; };
  // The words before a phrase named in passing, offered as a call word (voicecalls.lead_in).
  function leadIn(text, cameras) {
    const plain = plainWords(text), heard = plain.map(one);
    for (const camera of cameras) for (const p of camera.phrases) {
      const wanted = plainWords(p.phrase).filter(w => !['the', 'a', 'an'].includes(w)).map(one); if (!wanted.length) continue;
      for (let start = 0; start + wanted.length <= heard.length; start++) {
        if (wanted.some((w, i) => heard[start + i] !== w)) continue;
        const before = plain.slice(Math.max(0, start - 5), start);
        while (before.length && ARTICLES.includes(before[before.length - 1])) before.pop();
        while (before.length && ['and', 'so', 'okay', 'ok', 'now', 'right', 'well', 'um', 'uh'].includes(before[0])) before.shift();
        if (before.length < 2) continue;
        try { return tidyCallWords([before.join(' ')])[0]; } catch { continue; }
      }
    }
    return null;
  }
  const FILLER = new Set(['the', 'a', 'shot', 'camera', 'cam', 'angle', 'view', 'please', 'now', 'okay', 'ok', 'and', 'so', 'right', 'go', 'on', 'over', 'there', 'thanks']);
  const TAIL = new Set(['shot', 'camera', 'cam', 'angle', 'view', 'please', 'now', 'for', 'a', 'sec', 'second', 'moment', 'bit', 'again', 'here', 'there', 'thanks']);
  const NUMBERS = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };
  const plainWords = text => String(text).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9'\s-]/g, ' ').replace(/-/g, ' ').split(/\s+/).filter(Boolean).map(w => NUMBERS[w] || w);
  const one = w => (w.length > 3 && !/(ss|us|is)$/.test(w) && w.endsWith('s') ? w.slice(0, -1) : w);
  function shotMatch(text, shots) {
    const plain = plainWords(text), heard = plain.map(one), calls = [];
    for (const camera of shots.cameras) for (const p of camera.phrases) {
      if (p.shared || p.source === 'skipped') continue;
      const wanted = plainWords(p.phrase).filter(w => !['the', 'a', 'an'].includes(w)).map(one); if (!wanted.length) continue;
      for (let start = 0; start + wanted.length <= heard.length; start++) {
        if (wanted.some((w, i) => heard[start + i] !== w)) continue;
        const before = plain.slice(0, start).join(' '), end = start + wanted.length, own = ownLead(), lead = before ? (`${before} `.match(LEAD) || (own && `${before} `.match(own))) : null;
        const bare = !lead && plain.slice(0, start).every(w => FILLER.has(w)) && plain.slice(end).every(w => TAIL.has(w));
        if (!lead && !bare) continue;
        if (lead && /\b(?:not|don't|dont|never|won't|wont|can't|cannot|shouldn't|didn't)\s*$/.test(before.slice(0, lead.index).trim().split(' ').slice(-2).join(' '))) continue;
        calls.push({ id: camera.id, name: camera.name, phrase: p.phrase, score: lead ? 1 : 0.85, length: wanted.length, own: p.source === 'own' });
      }
    }
    if (!calls.length) return { why: shots.cameras.some(c => c.phrases.some(p => p.source !== 'skipped' && plainWords(p.phrase).every(w => heard.includes(one(w))))) ? 'a camera named in passing, not called' : null };
    if (/\?\s*$|^(?:should|shall|could|can|would|will|do|does|is|are|what|why|how|when|where|which|who)\b/i.test(text.trim())) return { why: 'a question, not a call' };
    calls.sort((a, b) => b.length - a.length || b.own - a.own); return calls[0];
  }
  // A phrase as the manager's Speech.hear takes it: a camera called first; null when it called none (the recipe's cues then).
  function shotCall(text, entry) {
    const state = voiceRead(); if (!state || !state.shots.on) return null;
    const call = shotMatch(text, state.shots), t = now(), d = director();
    if (!call.id) return call.why;
    if (call.score < state.shots.min_confidence) return `not sure enough of “${call.phrase}” for ${call.name} (${call.score.toFixed(2)} of ${state.shots.min_confidence.toFixed(2)} needed)`;
    if (!d.usable.includes(call.id)) return `heard ${call.name}, but it has no picture to show (not streaming)`;
    const hold = Number(d.hold_seconds || state.shots.hold_seconds || 30);
    if (d.on_air === call.id && !d.pair) entry.did = `kept ${call.name} on air for another ${Math.round(hold)} s`;
    else { cutTo(call.id, true); entry.did = `cut to ${call.name}; the director holds it ${Math.round(hold)} s`; }
    d.hold_until = t + hold; entry.kind = 'shot';
    if (chat()) said('director', `Heard “${text.slice(0, 120)}”: ${entry.did}.`, { system: true, voice: true });
    return '';
  }
  function voiceShotPost(body) {
    const cue = R()?.voice, v = S.voice = S.voice || { on: {}, phrases: {}, min: null };
    if ('say' in body) {
      const text = String(body.say || '').split(/\s+/).join(' ').trim().slice(0, 240); if (!text) return refused('say a phrase, 240 characters at most');
      const entry = { at: now(), text, sure: 1, typed: true, did: null, why: null };
      const aimed = targetCall(text, entry);
      const why = entry.did ? '' : shotCall(text, entry);
      if (!entry.did) entry.why = [aimed, why].filter(Boolean).join('; ') || 'no camera called';
      const list = cue ? cue.heard : (S.voiceHeard = S.voiceHeard || []); list.unshift(entry); list.splice(10);
      save(); return answer({ ...voiceRead(), said: entry });
    }
    if ('call_words' in body) { try { (v.callWords = v.callWords || {})[mode()] = tidyCallWords(body.call_words ?? []); } catch (error) { return refused(error.message); } }
    if (typeof body.listen === 'boolean' && cue) cue.enabled = body.listen;
    if ('on' in body) v.on[mode()] = body.on;
    for (const [id, list] of Object.entries(body.phrases || {})) v.phrases[id] = [...new Set((list || []).map(p => String(p).split(/\s+/).join(' ').trim()).filter(Boolean))].slice(0, 8);
    if (typeof body.min_confidence === 'number') v.min = body.min_confidence;
    { const wrong = speechWordsPost(body); if (wrong) return refused(wrong); }
    for (const [id, list] of Object.entries(body.skip_words || {})) {
      if (!Array.isArray(list) || list.length > 60) return refused('a camera skips at most 60 words, each 40 characters at most');
      const kept = list.includes('*') ? ['*'] : [...new Set(list.map(w => String(w).toLowerCase().split(/\s+/).join(' ').trim()).filter(Boolean))];
      (v.skip = v.skip || {})[id] = kept;
    }
    if ('zoom_on' in body) (v.zoomOn = v.zoomOn || {})[mode()] = body.zoom_on;
    if (typeof body.spotter === 'boolean') v.spotter = body.spotter;
    if (typeof body.targets_on === 'boolean') (v.targetsOn = v.targetsOn || {})[mode()] = body.targets_on;
    if (Array.isArray(body.back_phrases)) { const kept = body.back_phrases.map(p => String(p).split(/\s+/).join(' ').trim().slice(0, 40)).filter(Boolean).slice(0, 6); (v.back = v.back || {})[mode()] = kept.length ? kept : undefined; }
    if (Array.isArray(body.zoom_phrases)) (v.zoomPhrases = v.zoomPhrases || {})[mode()] = body.zoom_phrases.slice(0, 12).map(p => ({ phrase: String(p.phrase || '').split(/\s+/).join(' ').trim().slice(0, 40), action: p.action, camera: p.camera || 'on_air' })).filter(p => p.phrase);
    if (cue && typeof body.device === 'string') { cue.device = body.device.trim(); cue.source = cue.device || 'BlackHole 2ch'; }
    if (cue && body.model) cue.model = body.model;
    save(); return answer(voiceRead());
  }
  // On the programme monitor, what the overlay would lay over the programme now.
  function overlayNow() {
    const c = S.cook, r = R(); if (!c || !r?.recipe || !cooking()) return [];
    const t = now(), shown = [], f = c.flash || {};
    const kind = cardKind(), here = c.current ? run()[at(c.current)] : null;
    if (kind === 'steps') shown.push(['card', `${r.recipe.title} · the steps`, here ? `▶ ${here.label} of ${run().filter(x => x.section === here.section).length}` : '']);
    else if (f.popup && f.popup.until > t) shown.push(['popup', `${f.popup.label} of ${f.popup.of}`, f.popup.caption]);
    else if (kind) shown.push(['card', r.recipe.title, here?.label || '']);
    if (f.lower && f.lower.until > t) shown.push(['lower', f.lower.text, '']);
    return shown;
  }

  // ---- the teleprompter (prompter.py), as the manager answers. The demo hears no voice: following shows a reading
  // at a steady pace, as a speaker heard by the manager would move it. -----------------------------------------
  const PROMPT_KIND = { concert: 'lyrics', karaoke: 'lyrics' }, PROMPT_FOLLOW = { concert: false }, READ_PACE = 2.3;
  function promptParse(text) {
    const sections = []; let current = null;
    for (const row of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
      const heading = row.trimStart().startsWith('##') && row.match(/^##\s*(.*?)\s*(?:\[(read|lyrics|notes)\])?\s*$/i);
      if (heading) { current = { title: heading[1].slice(0, 120), kind: (heading[2] || PROMPT_KIND[mode()] || 'read').toLowerCase(), lines: [] }; sections.push(current); }
      else { if (!current) { if (!row.trim()) continue; current = { title: '', kind: PROMPT_KIND[mode()] || 'read', lines: [] }; sections.push(current); } current.lines.push(row.trimEnd()); }
    }
    return sections.map(x => ({ title: x.title, kind: x.kind, text: x.lines.join('\n').replace(/^\n+|\n+$/g, '') }));
  }
  const promptUnparse = sections => sections.map(x => `## ${x.title}${x.kind === (PROMPT_KIND[mode()] || 'read') ? '' : ` [${x.kind}]`}\n${x.text}\n`).join('\n');
  const promptWords = text => String(text || '').split('\n').flatMap((row, line) => row.split(/\s+/).filter(Boolean).map(w => ({ w, line })));
  function prompter() {
    if (!S.prompter) {
      const scripts = (S.answers['/api/teleprompter']?.scripts || []).filter(x => !x.own)
        .map(x => ({ id: x.id, name: x.name, sections: promptParse(S.answers[`/api/teleprompter/scripts/${x.id}`]?.text || '') }));
      S.prompter = { scripts, script: scripts[0]?.id || null, section: 0, word: 0, playing: false, speed: 4, follow: null, from: 0, at: now(), version: 1 };
    }
    return S.prompter;
  }
  const promptCooking = () => mode() === 'cooking' && !!R()?.recipe;
  function promptAll() {
    const p = prompter(), all = [...p.scripts];
    if (promptCooking()) all.unshift({ id: 'recipe', name: `The recipe: ${R().recipe.title || 'untitled'}`, own: true, sections: run().map(x => {
      const say = String(x.short || x.caption || '').trim(), text = String(x.text || '').trim();
      return { title: `${x.label} · ${x.caption || ''}`.replace(/ · $/, ''), kind: 'read', text: !say || say.toLowerCase() === text.toLowerCase() ? text : `${say}\n${text}` };
    }) });
    return all;
  }
  const promptScript = () => { const all = promptAll(); return all.find(x => x.id === prompter().script) || all[0] || null; };
  const promptFollowing = () => prompter().follow ?? (PROMPT_FOLLOW[mode()] ?? true);
  function promptMoved(section, word = 0) { const p = prompter(), count = promptScript()?.sections.length || 0; if (section != null) p.section = Math.max(0, Math.min(section, count - 1)); p.word = word; p.from = word; p.at = now(); p.version++; }
  function promptTick() {
    // The recipe's script keeps to the recipe's step; a followed section is read on at a speaker's pace.
    const p = prompter(), script = promptScript(); if (!script) return;
    if (script.id === 'recipe' && S.cook?.current != null && at(S.cook.current) !== p.section && p.followed !== S.cook.current) { p.followed = S.cook.current; promptMoved(at(S.cook.current)); }
    const section = script.sections[p.section]; if (!section) return;
    const count = promptWords(section.text).length;
    if (promptFollowing() && !p.playing && section.kind !== 'notes') {
      p.word = Math.min(count, p.from + Math.floor(READ_PACE * Math.max(0, now() - p.at)));
      if (p.word >= count && script.id !== 'recipe' && p.section + 1 < script.sections.length && now() - p.at > count / READ_PACE + 1.5) promptMoved(p.section + 1);
    }
  }
  function promptRead() {
    const p = prompter(); promptTick();
    const script = promptScript(), sections = script ? script.sections : [], section = sections[p.section], d = director();
    return { version: p.version, words: String(p.version), mode: mode(), mode_name: S.answers['/api/event-mode']?.modes?.find(m => m.id === mode())?.short || mode(),
      script: script?.id || null, section: p.section, word: p.word, kind: section?.kind || 'read', playing: p.playing, speed: p.speed, follow: promptFollowing(),
      listening: true, behind: false, pace: promptFollowing() && !p.playing ? READ_PACE : 0, heard_ago: promptFollowing() && !p.playing ? 0.2 : null,
      on_air: d.on_air ? named(d.on_air) : null, recording: !!d.recording, count: sections.length,
      scripts: promptAll().map(x => ({ id: x.id, name: x.name, own: !!x.own })), sections: sections.map(x => ({ title: x.title, kind: x.kind, words: promptWords(x.text) })),
      access: { wanted: false, running: false, address: 'https://teleprompter.mcvsaid.local/', pin_set: false, tablets: 0 },
      ...(mode() === 'karaoke' ? { karaoke: karaokeScreen() } : {}) };
  }
  function promptPost(body) {
    const p = prompter();
    if ('enabled' in body || 'new_pin' in body || 'set_pin' in body) return refused('In this demo there is no camera network to offer the teleprompter on: open it full screen instead.', 409);
    if (body.do === 'next_singer') { karaokePost({ do: 'next' }); return answer(promptRead()); }
    const script = () => promptScript(), recipe = () => script()?.id === 'recipe';
    if ('script' in body) { p.script = body.script; p.playing = false; promptMoved(recipe() && S.cook?.current != null ? at(S.cook.current) : 0); }
    if ('word' in body) { p.word = body.word; p.from = body.word; p.at = now(); }
    if ('section' in body) { if (recipe()) { begin(body.section, 'operator'); p.followed = S.cook.current; } promptMoved(body.section); }
    const lines = () => { const out = []; promptWords(script()?.sections[p.section]?.text).forEach((w, n) => { (out[w.line] = out[w.line] || [n, n + 1])[1] = n + 1; }); return out.filter(Boolean); };
    const sectionStep = delta => { if (recipe()) { recipeStart(); const c = S.cook; if (delta > 0) { const n = upcoming(); if (n != null) begin(n, 'operator'); } else begin(c.current == null ? 0 : at(c.current) - 1, 'operator'); p.followed = c.current; promptMoved(at(c.current)); } else promptMoved(p.section + delta); };
    if (body.do === 'next') sectionStep(1);
    else if (body.do === 'back') sectionStep(-1);
    else if (body.do === 'line_next' || body.do === 'line_back') {
      const all = lines(), here = all.findIndex(([a, b]) => a <= p.word && p.word < b), i = here < 0 ? all.length : here;
      if (body.do === 'line_next' && i + 1 >= all.length) sectionStep(1);
      else promptMoved(null, all.length ? all[Math.max(0, Math.min(i + (body.do === 'line_next' ? 1 : -1), all.length - 1))][0] : 0);
    } else if (body.do === 'top') promptMoved(null, 0);
    else if (body.do === 'play' || body.do === 'pause') { p.playing = body.do === 'play'; p.from = p.word; p.at = now(); p.version++; }
    if ('speed' in body) p.speed = Math.max(1, Math.min(10, body.speed));
    if ('follow' in body) { p.follow = !!body.follow; p.from = p.word; p.at = now(); }
    p.version++; save(); return answer(promptRead());
  }
  // ---- karaoke night (karaoke.py): the line of singers, as recorded, moved here; each song a teleprompter script ----
  function karaoke() {
    if (!S.karaoke) { const k = S.answers['/api/karaoke'] || {}; S.karaoke = { code: k.code || 'LUNA', approve: k.approve ?? true, signup: k.signup ?? true, line: (k.line || []).map(e => ({ ...e })) }; }
    return S.karaoke;
  }
  const songName = id => prompter().scripts.find(x => x.id === id)?.name || 'a song no longer on the list';
  function karaokeScreen() {
    const k = karaoke(), up = k.line.find(e => e.state === 'up'), next = k.line.filter(e => e.state === 'waiting').slice(0, 3), show = e => ({ name: e.name, song: songName(e.song) });
    return { up: up ? show(up) : null, next: next.map(show), code: k.signup ? k.code : null };
  }
  // Social cuts (socialcut.py): what the demonstration manager listed, its made-up cut of the cooking show among them.
  // A cut started here goes through the real one's stages in about half a minute, then shows that cut's report: the
  // demo has nothing to listen to or decode, and makes no video.
  const SOCIAL_STAGES = [['listening', 0.25], ['editing', 0.10], ['lining up', 0.05], ['looking at the cameras', 0.10], ['pictures', 0.35], ['sound', 0.03], ['finishing', 0.12]];
  function socialRead() {
    const state = S.answers['/api/social-cuts'], job = state.job;
    if (job?.state === 'making') {
      const share = Math.min(1, (now() - job.since) / 30);
      let before = 0;
      for (const [stage, weight] of SOCIAL_STAGES) { if (share < before + weight || stage === 'finishing') { job.stage = stage; break; } before += weight; }
      job.share = Math.round(share * 1000) / 1000;
      job.detail = 'in the demo nothing is listened to or decoded';
      if (share >= 1) {
        const made = state.recordings.find(r => r.recording === job.recording)?.cut || state.recordings.find(r => r.cut)?.cut || { seconds: 0, programme_seconds: 0 };
        Object.assign(job, { state: 'made', share: 1, result: { ...made, took_seconds: 30 }, at: now() });
      }
      save();
    }
    return { ...state, live: false, ready: { ...state.ready, speech: true, pillow: true } };
  }
  // Credits (credits.py): the made-up shows' credits, kept as they are changed; putting them on a recording walks through
  // in ten seconds and makes nothing, there being no video here. The pictures are of the recorded credits, drawn once.
  const CREDIT_PARTS = ['performers', 'music', 'production', 'thanks'];
  const creditState = c => c.none ? 'none' : !CREDIT_PARTS.some(key => (c[key] || []).length) ? 'empty' : c.carried ? 'carried' : 'ready';
  function creditsRead() {
    const state = S.answers['/api/credits'], job = state.job, on = !!(director()?.recording || director()?.streaming);
    if (job?.state === 'making') {
      job.share = Math.min(1, (now() - job.since) / 10); job.stage = 'in the demo nothing is drawn or joined';
      if (job.share >= 1) Object.assign(job, { state: 'made', at: now(), result: {} });
      save();
    }
    const shows = state.recordings.filter(r => ['empty', 'carried'].includes(r.state)).map(({ recording, title, modified, state: stands }) => ({ recording, title, modified, state: stands }));
    return { ...state, live: on, reminder: { on_air: on, next: state.next.state, shows } };
  }
  // The shows ahead (showbook.py), planned and loaded in this tab. Their dates move with the day the demo is opened on.
  const dayNumber = date => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000), dateOf = n => new Date(n * 86400000).toISOString().slice(0, 10);
  const minutesOf = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const lastsFor = minutes => [Math.floor(minutes / 60) && `${Math.floor(minutes / 60)} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ');
  function showsRead() {
    const state = S.answers['/api/shows'], clock = new Date(), today = dayNumber(`${clock.getFullYear()}-${String(clock.getMonth() + 1).padStart(2, '0')}-${String(clock.getDate()).padStart(2, '0')}`), at = today * 1440 + clock.getHours() * 60 + clock.getMinutes();
    if (!state.moved) { for (const s of state.shows) s.date = dateOf(today + s.days); state.moved = true; }
    const event = S.answers['/api/event-mode'], short = id => state.modes.find(m => m.id === id)?.name || id, length = cams().show_minutes || 120, here = state.locations.find(l => l.active);
    for (const s of state.shows) {
      const day = dayNumber(s.date), first = s.load_in || s.doors || s.start; s.minutes = (minutesOf(s.end) - minutesOf(s.start) + 1440) % 1440; s.length = lastsFor(s.minutes);
      const end = day * 1440 + minutesOf(s.start) + s.minutes, people = CREDIT_PARTS.reduce((n, key) => n + s.credits[key].split('\n').filter(line => line.trim()).length, 0);
      Object.assign(s, { days: day - today, past: end <= at, today: day <= today && at < end, when: first, loaded: state.loaded?.id === s.id, refused: null });
      const band = state.locations.find(l => l.id === s.location)?.bands.find(b => b.id === s.band);
      s.changed = s.loaded && s.edited > state.loaded.at;
      s.missing = s.past ? [] : [...(band ? [] : [{ words: 'No band profile: what each camera shows stays as it is', href: '/cameras' }]), ...(people || s.credits.none ? [] : [{ words: 'Nobody is in its credits', href: null }])];
      s.changes = s.past ? [] : [...(s.mode !== event?.mode ? [{ what: 'Kind of event', from: short(event?.mode), to: short(s.mode) }] : []), ...(s.minutes !== length ? [{ what: 'Show length', from: lastsFor(length), to: s.length }] : []),
        ...(band && (!s.loaded || s.changed) ? [{ what: 'Who is where on stage', from: 'as set by hand', to: band.name }] : []), ...(people && (!s.loaded || s.changed) ? [{ what: 'Credits', from: 'the last show’s', to: `${people} name${people === 1 ? '' : 's'}` }] : [])];
    }
    state.shows.sort((a, b) => a.past - b.past || (a.past ? -1 : 1) * (a.date + a.start).localeCompare(b.date + b.start));
    const first = s => dayNumber(s.date) * 1440 + minutesOf(s.load_in || s.doors || s.start), held = state.shows.find(s => !s.past && first(s) - state.hold_hours * 60 <= at);
    return { ...state, mode: event?.mode || state.mode, live: !!(director()?.recording || director()?.streaming), today: state.shows.find(s => s.today)?.id || null, updates_held: held?.name || null, locations: here ? state.locations : [] };
  }
  function showsPost(body) {
    const state = S.answers['/api/shows']; showsRead();
    const found = id => state.shows.find(s => s.id === id), length = minutes => { cams().show_minutes = minutes; };
    if (body?.save) {
      const given = body.save, was = found(given.id);
      if (!given.name?.trim() || !given.date || !given.start || !given.end) return answer({ detail: 'Give the show a name, a date, and the times it starts and ends' }, 400);
      const minutes = (minutesOf(given.end) - minutesOf(given.start) + 1440) % 1440;
      if (minutes < 5 || minutes > 720) return answer({ detail: 'A show lasts 5 minutes to 12 hours: look at its start and end' }, 400);
      const kept = { ...was, ...given, id: was?.id || Math.random().toString(16).slice(2, 10), name: given.name.trim(), edited: now() };
      state.shows = was ? state.shows.map(s => s === was ? kept : s) : [...state.shows, kept];
      save(); return answer({ saved: kept.id, ...showsRead() });
    }
    if (body?.remove) { state.shows = state.shows.filter(s => s.id !== body.remove); save(); return answer(showsRead()); }
    if (director()?.recording || director()?.streaming) return answer({ detail: 'A show is being recorded or streamed: nothing is loaded under it' }, 409);
    const credits = S.answers['/api/credits'];
    if (body?.load) {
      const show = found(body.load); if (!show) return answer({ detail: 'There is no such show' }, 409);
      const set = show.changes, before = state.loaded?.id === show.id ? state.loaded.before : { mode: mode(), minutes: cams().show_minutes, credits: copy(credits?.next) };
      if (show.mode !== mode()) kindPost({ mode: show.mode });
      length(show.minutes);
      if (credits && (CREDIT_PARTS.some(key => show.credits[key].trim()) || show.credits.none)) {
        const people = text => text.split('\n').map(line => line.trim()).filter(Boolean).map(line => { const cut = line.lastIndexOf(':'); return { role: cut < 0 ? '' : line.slice(0, cut).trim(), name: line.slice(cut + 1).trim() }; });
        const { carried, ...next } = credits.next.credits;
        credits.next.credits = { ...next, title: show.credits.title || show.name, none: show.credits.none, ...Object.fromEntries(CREDIT_PARTS.map(key => [key, people(show.credits[key])])) }; credits.next.state = creditState(credits.next.credits);
      }
      state.loaded = { id: show.id, name: show.name, at: now(), by: 'Morgan', before };
      save(); return answer({ set, ...showsRead() });
    }
    if (!state.loaded) return answer({ detail: 'No show is loaded' }, 409);
    const { before } = state.loaded; if (before.mode !== mode()) kindPost({ mode: before.mode });
    length(before.minutes); if (credits && before.credits) credits.next = before.credits;
    state.loaded = null; save(); return answer({ left: null, ...showsRead() });
  }
  // Brand kits (brand.py): settings are kept as they are changed; no file is read or made here, and the pictures are of the
  // made-up kit as it was recorded.
  const creditLooks = name => realFetch(`/demo-credits-${encodeURIComponent(name)}.json?v=${VERSION}`).then(r => r.ok ? r.json() : null).catch(() => null);
  async function brandsPost(path, body, query) {
    const state = S.answers['/api/brands'], refused = (detail, status = 400) => answer({ detail }, status);
    if (path === '/api/brands/preview') {
      const shape = body?.shape || 'wide', drawn = await creditLooks(`kit-${body?.id}-${shape}`) || (S.answers['/api/credits']?.styles ? await creditLooks(`plain-${shape}`) : null);
      return drawn ? answer({ styles: drawn.styles, advice: ['In the demo these pictures stay as they were recorded: your changes are kept, not drawn.'] }) : refused('In the demo these pictures could not be fetched.', 409);
    }
    if (!state) return refused('Not in the demo', 404);
    const kit = state.kits.find(k => k.id === (body?.id ?? query.get('id'))); state.opened = null;
    // The cards in a kit's own style, as they were drawn: a genre's and a look's announcement, and every card of a kit as it came.
    if (path === '/api/brands/cards') {
      const given = body?.kit || kit || {}, same = one => ['fonts', 'colours', 'cards'].every(k => JSON.stringify(Object.entries(one[k] || {}).sort()) === JSON.stringify(Object.entries(given[k] || {}).sort())), preset = state.cards.presets.find(same);
      const names = [kit && same(kit) && `kit-${kit.id}-${body.kind}`, preset && `preset-${preset.key}`, kit?.cards && kit.cards.start === given.cards?.start && `kit-${kit.id}-${body.kind}`, `look-${given.cards?.start || 'beat'}`].filter(Boolean);
      for (const name of names) { const drawn = await creditLooks(`style-${name}`); if (drawn) return answer({ ...drawn, advice: ['In the demo these pictures stay as they were drawn: a genre and a look show their announcement, and your other changes are kept, not drawn.'] }); }
      return refused('In the demo these pictures could not be fetched.', 409);
    }
    if (path === '/api/brands/load' || (path === '/api/brands/file' && !query.get('remove'))) return refused('In the demo no file is read: on your own manager, the kit is loaded here.', 409);
    if (path === '/api/brands/usual') state.usual = kit?.id || null;
    else if (path === '/api/brands/file') { if (kit) delete kit.files[query.get('slot')]; }
    else if (path === '/api/brands/remove') { state.kits = state.kits.filter(k => k !== kit); if (state.usual === kit?.id) state.usual = null; }
    else if (path === '/api/brands/copy') {
      const name = String(body?.name || '').trim(); if (!kit || !name) return refused('Give the brand kit a name: the organisation it is for'); if (state.kits.some(k => k.name.toLowerCase() === name.toLowerCase())) return refused(`There is a brand kit called ${name} already`);
      const made = JSON.parse(JSON.stringify({ ...kit, ...body.kit, id: `kit-${Date.now()}`, name, files: kit.files, advice: [] })); state.kits.push(made); state.opened = made.id;
    }
    else {
      const given = body?.kit; if (!given?.name?.trim()) return refused('Give the brand kit a name: the organisation it is for');
      if (state.kits.some(k => k !== kit && k.name.toLowerCase() === given.name.trim().toLowerCase())) return refused(`There is a brand kit called ${given.name.trim()} already`);
      if (kit) Object.assign(kit, given, { name: given.name.trim() });
      else {
        const made = { id: `kit-${Date.now()}`, name: given.name.trim(), fonts: { heading: null, name: null, role: null }, cards: null, colours: { background: null, text: null, accent: null }, logo: { where: 'end', width: 40, clear: 10, smallest: 120 },
          wording: { performers: '', music: '', production: '', thanks: '', capitals: true, closing: '' }, styles: { allowed: [], usual: null }, files: {}, advice: [], ...(given.colours ? given : {}) }; made.name = given.name.trim();
        state.kits.push(made); state.opened = made.id;
      }
    }
    const credits = S.answers['/api/credits'];
    if (credits) credits.brands = { usual: state.usual, kits: state.kits.map(k => ({ id: k.id, name: k.name, colours: Object.values(k.colours).some(Boolean), styles: k.styles })) };
    if (S.answers['/api/packs']) S.answers['/api/packs'].kits = state.kits.map(k => ({ id: k.id, name: k.name, own: !!k.cards }));
    save(); return answer(state);
  }
  async function creditsPost(path, body) {
    const state = S.answers['/api/credits'];
    if (path === '/api/credits/preview') {
      const worn = body?.credits?.brand || state?.brands?.usual || 'plain', shape = body?.shape || 'wide', drawn = await creditLooks(`${worn}-${shape}`) || await creditLooks(`plain-${shape}`);
      return drawn ? answer(body.style ? drawn.along[body.style] : { styles: drawn.styles, cannot_draw: [] }) : answer({ detail: 'In the demo these pictures could not be fetched.' }, 409);
    }
    if (!state) return answer({ detail: 'Not in the demo' }, 404);
    if (path === '/api/credits/stop') { if (state.job?.state === 'making') Object.assign(state.job, { state: 'stopped', problem: 'stopped from the dashboard', at: now() }); save(); return answer(state.job || { state: null }); }
    const held = body?.recording ? state.recordings.find(r => r.recording === body.recording) : state.next;
    if (!held) return answer({ detail: 'that recording is not in the recordings folder' }, 400);
    if (path === '/api/credits/make') {
      if (creditState(held.credits) === 'empty' || held.credits.none) return answer({ detail: 'nobody is in its credits yet: fill them in first' }, 409);
      state.job = { state: 'making', recording: body.recording, what: body.what || [], stage: 'starting', share: 0, since: now() }; save(); return answer(state.job);
    }
    const given = body?.credits;
    if (!given || typeof given !== 'object') return answer({ detail: 'credits are an object' }, 400);
    for (const key of CREDIT_PARTS) for (const p of given[key] || []) if (!p.name?.trim() && p.role?.trim()) return answer({ detail: `Who was “${p.role}”? Give a name, or remove the line` }, 400);
    const { carried, ...rest } = given;
    held.credits = { ...rest, ...Object.fromEntries(CREDIT_PARTS.map(key => [key, (given[key] || []).filter(p => p.name?.trim())])) };
    held.state = creditState(held.credits);
    const inWords = platform => [held.credits.title, ...CREDIT_PARTS.filter(key => held.credits[key].length).map(key => [state.sections.find(s => s.key === key).heading.toUpperCase(), ...held.credits[key].map(p => { const l = p.links || {}, at = platform && platform !== 'web' && l[platform] ? ` @${l[platform].replace(/^@/, '')}` : platform && l.web ? ` https://${l.web}` : ''; return (p.role && key !== 'thanks' ? `${p.role}: ${p.name}` : p.name) + at; })].join('\n')), held.credits.closing].filter(Boolean).join('\n\n');
    held.text = inWords(null); held.texts = Object.fromEntries(state.platforms.map(p => p.key).filter(k => CREDIT_PARTS.some(part => held.credits[part].some(p => p.links?.[k]))).map(k => [k, inWords(k)]));
    save(); return answer(creditsRead());
  }
  function socialReview(query) {
    const view = S.answers['/api/social-cuts/review'];
    if (!view) throw new Error('the social cut’s review was not recorded for the demo');
    const asked = new URLSearchParams(query).get('recording');
    if (asked !== view.recording) return null;
    return { ...view, review: S.socialReview || view.review };
  }
  // A camera's picture at a moment of the show: in the demo, the camera's recorded picture, whatever the moment.
  window.concertDemo = Object.assign(window.concertDemo || {}, {
    still: name => { const camera = (cams()?.cameras || []).find(c => c.name === name); return camera ? `/api/colour/preview/${encodeURIComponent(camera.id)}` : null; } });
  // A marketing pack (bandpack.py): the one the demonstration manager planned. Its picks are approved and changed here as there; what is made of them
  // is said to be made, after half a minute, and there is no video of it: there is no footage in the demo.
  const packJob = () => { const state = S.answers['/api/social-cuts'], job = (state || S.answers['/api/packs']).job; return String(job?.task).startsWith('pack') ? job : null; };
  const packStart = (task, name, show) => { const job = { state: 'making', task, recording: name, show, stage: 'starting', share: 0, detail: 'in the demo there is no footage', since: now(), model: null, tall: true }; (S.answers['/api/social-cuts'] || S.answers['/api/packs']).job = job; save(); return job; };
  function packCount(pack) {
    pack.waiting = pack.items.filter(i => i.on && !i.approved).length; pack.unmade = pack.items.filter(i => i.on && !i.made).length;
    if (pack.cleared && (pack.unmade || pack.items.filter(i => i.on).length !== pack.cleared.count)) { pack.cleared = null; pack.was_cleared = true; } if (pack.kit) pack.kit.stands = !!pack.cleared; save(); return pack;
  }
  function packsRead(query) {
    const all = S.answers['/api/packs'], pack = S.answers['/api/packs#pack'], job = packJob();
    if (job?.state === 'making') {
      const share = Math.min(1, (now() - job.since) / (job.task === 'pack' ? 30 : 8)), todo = pack.items.filter(i => i.on && !i.made); job.share = Math.round(share * 1000) / 1000;
      job.stage = job.task === 'pack' ? `${(todo[Math.min(todo.length - 1, Math.floor(share * todo.length))] || pack.items[0]).name}: making the pictures` : job.task === 'pack-kit' ? 'making the kit' : 'listening to the music';
      if (share >= 1) {
        if (job.task === 'pack') for (const item of todo) item.made = { files: [], pictures: {}, notes: ['In the demo there is no footage, so there is no video of it to watch'], at: now() };
        if (job.task === 'pack-kit') { const on = pack.items.filter(i => i.on), places = {}; for (const i of on) for (const p of i.places) places[p.name] = (places[p.name] || 0) + 1; pack.kit = { zip: null, posts: Object.values(places).reduce((a, b) => a + b, 0), places, left_out: [], unread: on.length, folder: `Packs/${pack.name}`, stands: true }; }
        Object.assign(job, { state: 'made', share: 1, at: now(), result: { task: job.task, name: pack.name, made: todo.length, there: 0, failed: [], took_seconds: 30 } }); packCount(pack);
      }
      save();
    }
    return { ...all, live: false, job, pack: query.get('name') === pack?.name ? pack : null };
  }
  const packWords = query => ({ item: query.get('item'), words: (S.answers['/api/packs/words'] || {})[query.get('item')] || [] });
  function packsPost(path, body) {
    const pack = S.answers['/api/packs#pack']; if (!pack) return answer({ detail: 'In the demo there is no such pack.' }, 409);
    if (path === '/api/packs/plan') return answer({ detail: 'In the demo there is no footage to look through: on your own computer the finder picks the moments of your show here.' }, 409);
    if (path === '/api/packs/preview') {
      const worn = body.brand || S.answers['/api/packs'].usual || 'plain';
      // A kit made in the demo with a style of its own: another's that was drawn stands in.
      const kits = S.answers['/api/packs'].kits, mine = kits.find(k => k.id === worn);
      const standIn = async () => { if (body.look === 'own' && mine?.own) for (const k of kits) { const found = k.own && k !== mine && await creditLooks(`cards-${k.id}-own`); if (found) return { ...found, kit: mine.name, advice: [] }; } return creditLooks(`cards-plain-${body.look}`); };
      return creditLooks(`cards-${worn}-${body.look}`).then(async drawn => drawn || await standIn()).then(drawn => drawn ? answer({ ...drawn, advice: [...drawn.advice, 'In the demo these cards stay as they were drawn: the looks and the kits are real, the words are not yours.'] }) : answer({ detail: 'In the demo these pictures could not be fetched.' }, 409));
    }
    if (packJob()?.state === 'making') return answer({ detail: 'the pack is being made: wait for it, or stop it' }, 409);
    if (path === '/api/packs/make') return pack.waiting ? answer({ detail: `approve the picks first: ${pack.waiting} are not` }, 409) : answer(packStart('pack', pack.name, body.show));
    if (path === '/api/packs/kit') return pack.cleared ? answer(packStart('pack-kit', pack.name, body.show)) : answer({ detail: 'somebody in the band has to say first that these clips may be public' }, 409);
    if (path === '/api/packs/clear') {
      if (!String(body.by || '').trim()) return answer({ detail: 'write who in the band said that these clips may be public' }, 400);
      if (pack.unmade) return answer({ detail: 'make the clips first' }, 400);
      pack.cleared = { by: body.by.trim(), at: now(), count: pack.items.filter(i => i.on).length }; return answer(packCount(pack));
    }
    const change = body.change || {}, item = pack.items.find(i => i.id === change.item), untitled = i => i.kind === 'song' && !(i.title || '').trim();
    if (change.do === 'approve' && change.all) { for (const i of pack.items) if (i.on && !untitled(i)) i.approved = true; return answer(packCount(pack)); }
    if (change.do === 'style') { Object.assign(pack.options, { look: change.look || pack.options.look, brand: change.brand || null, credits: change.credits || 'usual', named: change.named || {} }); for (const i of pack.items) if (i.made) { i.made = null; i.was = true; } return answer(packCount(pack)); }
    if (!item) return answer({ detail: 'that clip is not in the pack' }, 400);
    if (change.do === 'approve') { if (change.approved !== false && untitled(item)) return answer({ detail: `${item.name} needs the song’s title first` }, 400); item.approved = change.approved !== false; }
    else if (change.do === 'on') item.on = !!change.on;
    else if (change.do === 'title') { item.title = String(change.title || '').trim(); item.problem = item.title ? null : `${item.name} needs the song’s title first`; item.made = null; }
    else if (change.do === 'day') item.post_on = change.post_on || null;
    else if (change.do === 'words') { const w = ((S.answers['/api/packs/words'] || {})[item.id] || []).find(x => x.place === change.place); if (w) Object.assign(w, { text: change.text ?? w.text, title: change.title ?? w.title, read: !!change.read }); }
    else if (change.do === 'put') { const s = item.stretches[change.stretch]; if (!s || change.to - change.from < 1) return answer({ detail: 'a stretch is a second or longer' }, 400); item.long += (change.to - change.from) - (s.to - s.from); Object.assign(s, { from: change.from, to: change.to, why: 'chosen by hand', clean: null }); item.approved = false; item.made = null; }
    else if (change.do === 'drop') { if (item.stretches.length < 2) return answer({ detail: 'a clip has at least one stretch: leave the whole clip out instead' }, 400); const [s] = item.stretches.splice(change.stretch, 1); item.long -= s.to - s.from; item.approved = false; item.made = null; }
    else if (change.do === 'swap') return answer({ detail: 'In the demo there is no footage to take another moment from.' }, 409);
    else return answer({ detail: 'that is no change to a pack' }, 400);
    return answer(packCount(pack));
  }
  function socialPost(path, body) {
    const state = S.answers['/api/social-cuts'];
    if (path === '/api/social-cuts/review') {
      const view = S.answers['/api/social-cuts/review'];
      if (!view || body.recording !== view.recording) return answer({ detail: 'that recording has no social cut to review yet' }, 404);
      const r = body.review || {};
      if (!Array.isArray(r.cameras || []) || !Array.isArray(r.labels || []) || typeof (r.short || {}) !== 'object') return answer({ detail: 'the review is an object' }, 400);
      S.socialReview = { form: 1, cameras: r.cameras || [], short: { keep: (r.short || {}).keep || [], drop: (r.short || {}).drop || [] }, labels: r.labels || [], captions: r.captions ?? null, pace: r.pace || [],
        must_say: (r.must_say || []).filter(m => typeof m === 'string' && m.trim()).slice(0, 20), clips: (r.clips || []).filter(c => c && [2, 3].includes(c.track) && typeof c.camera === 'string' && c.to > c.from), audio: r.audio || { programme: { gain_db: 0, mute: false }, clips: { gain_db: 0, mute: false } } };
      const listed = state.recordings.find(x => x.recording === body.recording); if (listed) listed.review_saved = true;
      save(); return answer(S.socialReview);
    }
    if (!state) return answer({ detail: 'Not in the demo' }, 404);
    // A correction the reviews taught (socialcorrections.py), removed: the list no longer has it.
    if (path === '/api/social-cuts/corrections/remove') {
      const kept = state.corrections || [];
      if (!body || typeof body.id !== 'string') return answer({ detail: 'give the id of the correction' }, 400);
      if (!kept.some(c => c.id === body.id)) return answer({ detail: 'no correction with that id is kept' }, 404);
      state.corrections = kept.filter(c => c.id !== body.id); save(); return answer({ removed: body.id });
    }
    if (path === '/api/social-cuts/songs/find') return answer({ detail: 'In the demo there is no footage to look for songs in.' }, 409);
    if (path === '/api/social-cuts/songs') return answer({ detail: 'In the demo there is no footage to make a song from.' }, 409);
    if (path === '/api/social-cuts/previews') return answer({ detail: 'In the demo there are no recordings to make previews of: the monitors show still pictures.' }, 409);
    if (path === '/api/social-cuts/stop') {
      if (state.job?.state === 'making') Object.assign(state.job, { state: 'stopped', problem: 'stopped from the dashboard', at: now() });
      save(); return answer(state.job || { state: null });
    }
    if (path === '/api/social-cuts/settings') {
      const keys = Object.keys(state.settings);
      if (!body || typeof body !== 'object' || !Object.keys(body).length || Object.entries(body).some(([k, v]) => !keys.includes(k) || typeof v !== 'boolean')) return answer({ detail: `give any of ${keys.join(', ')}, each true or false` }, 400);
      Object.assign(state.settings, body); save(); return answer(state.settings);
    }
    const recording = state.recordings.find(r => r.recording === body.recording);
    if (!recording) return answer({ detail: 'the recording is not there' }, 409);
    if (recording.why_not) return answer({ detail: recording.why_not }, 409);
    if (!recording.camera_files) return answer({ detail: 'its camera files have not been made (yet): the social cut is made from them' }, 409);
    if (state.job?.state === 'making') return answer({ detail: `a social cut of ${state.job.recording} is being made: wait for it, or stop it` }, 409);
    state.job = { state: 'making', recording: recording.recording, stage: 'starting', share: 0, detail: '', since: now(), model: 'qwen3-vl-8b', tall: state.settings.tall };
    save(); return answer(state.job);
  }
  function karaokeRead() {
    const k = karaoke(), rows = k.line.map(e => ({ ...e, song_name: songName(e.song) }));
    return { line: rows, songs: prompter().scripts.map(x => ({ id: x.id, name: x.name })), code: k.code, approve: k.approve, signup: k.signup,
      up: rows.find(e => e.state === 'up') || null, waiting: rows.filter(e => e.state === 'waiting').length, asked: rows.filter(e => e.state === 'asked').length,
      join: `https://karaoke.mcvsaid.local/join?code=${k.code}`, screen: 'https://karaoke.mcvsaid.local', mode: mode(), offered: false, version: 1 };
  }
  function karaokePost(body) {
    const k = karaoke(), find = id => k.line.find(e => e.id === id), open = e => e.state === 'asked' || e.state === 'waiting';
    if (body.do === 'next') {
      const up = k.line.find(e => e.state === 'up'); if (up) up.state = 'done';
      const coming = k.line.find(e => e.state === 'waiting');
      if (coming) { coming.state = 'up'; const p = prompter(); p.script = coming.song; p.playing = false; promptMoved(0); }
    } else if (body.do === 'new_night') { k.line = []; k.code = 'NOVA'; }
    if (body.add) {
      const name = String(body.add.name || '').replace(/[^\p{L}\p{N} '\-.&]/gu, '').trim().slice(0, 24);
      if (!name) return refused('Give a name');
      if (!prompter().scripts.some(x => x.id === body.add.song)) return refused('Choose a song from the list');
      k.line.push({ id: Math.random().toString(16).slice(2, 10), name, song: body.add.song, state: 'waiting', by: 'host', at: now() });
    }
    if (body.approve && find(body.approve)?.state === 'asked') find(body.approve).state = 'waiting';
    if (body.skip && find(body.skip)) find(body.skip).state = 'skipped';
    if (body.remove) k.line = k.line.filter(e => e.id !== body.remove);
    if (body.move && find(body.move)) {
      const entry = find(body.move), rest = k.line.filter(e => open(e) && e !== entry);
      rest.splice(Math.max(0, Math.min(body.to, rest.length)), 0, entry);
      k.line = [...k.line.filter(e => !open(e)), ...rest];
    }
    if ('signup' in body) k.signup = !!body.signup;
    if ('approve_asks' in body) k.approve = !!body.approve_asks;
    save(); return answer(karaokeRead());
  }
  function promptScriptPost(body) {
    const p = prompter();
    if ('remove' in body) { p.scripts = p.scripts.filter(x => x.id !== body.remove); if (p.script === body.remove) { p.script = promptAll()[0]?.id || null; promptMoved(0); } save(); return answer(promptRead()); }
    const sections = promptParse(body.text); if (!sections.length) return refused('A script needs some words');
    let kept = p.scripts.find(x => x.id === body.id);
    if (!kept) { kept = { id: Math.random().toString(16).slice(2, 10) }; p.scripts.push(kept); }
    Object.assign(kept, { name: String(body.name || 'Script').trim().slice(0, 80) || 'Script', sections });
    p.version++; save(); return answer({ ...promptRead(), saved: kept.id });
  }
  function promptText(id) {
    if (id === 'new') return S.answers['/api/teleprompter/scripts/new'] || { id: null, name: '', text: '## Intro\n' };
    const kept = prompter().scripts.find(x => x.id === id);
    return kept ? { id: kept.id, name: kept.name, text: promptUnparse(kept.sections) } : null;
  }

  // ---- answers -----------------------------------------------------------------------------------------
  const answer = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
  // The Operate page's Monitor (monitor.js): the engine's state as the demonstration manager made it up, with what is
  // on air now; its pictures are the cameras' drawn stills (concertDemo.feed), the programme's the on-air camera's.
  function monitorRead(recorded) {
    const d = director() || {}, air = new Set([...(d.pair || []), ...(d.on_air ? [d.on_air] : [])]);
    return { ...recorded, on_air: d.on_air || null, cameras: (recorded.cameras || []).map(c => ({ ...c, on_air: air.has(c.id) })) };
  }
  function read(path, query) {
    const a = S.answers;
    if (path === '/api/stage') return ptzLive({ ...a['/api/stage'], director: director(), ...(cams().auto ? { auto: cams().auto } : {}), ...(a['/api/stage'].room ? { room: stageRoomNow(a['/api/stage'].room) } : {}) });
    if (path === '/api/stage/place') return placing();
    if (path === '/api/coolers/job') return S.coolerJob || {};
    if (path === '/api/explain') return explainState();
    if (path === '/api/help') return S.help;
    if (path === '/api/temperatures') {
      const exact = a[`${path}?${query}`]; if (exact) return exact;
      const key = Object.keys(a).find(k => k.startsWith('/api/temperatures?')); return key ? a[key] : { cameras: [] };
    }
    // The Computer page's runs: the one asked for, as the demonstration manager made it up.
    if (path.startsWith('/api/host-load/')) { const key = a[path] ? path : Object.keys(a).find(k => k.startsWith('/api/host-load/')); return key ? a[key] : { name: path.slice(15), samples: [] }; }
    if (path === '/api/scene-chat' && a[path]) { chatActive(); return a[path]; }
    if (path === '/api/recipe' && a[path]) return recipeRead();
    // The Recipe page's Host's tablet: the link that sets a tablet up as the host's. A made-up key: there is no tablet here.
    if (path === '/api/kitchen/key') return { key: 'demonstration-only', address: 'https://recipe.mcvsaid.local/', link: 'https://recipe.mcvsaid.local/#key=demonstration-only' };
    if (path === '/api/voice') return voiceRead();
    if (path === '/api/remote') return remoteRead();
    if (path === '/api/programme-sound') return programmeSound();
    if (path === '/api/start-check') return startCheck(new URLSearchParams(query || '').get('what') === 'stream' ? 'stream' : 'record');
    if (path === '/api/desk') return deskRead();
    if (path === '/api/monitor' && a[path]) return monitorRead(a[path]);
    if (path === '/api/cameras/sees') return seesRead();
    if (path === '/api/cameras') directorSound();
    if (path === '/api/calibrate') return calibrateRead();
    if (path === '/api/get-ready') return getReadyRead();
    if (path === '/api/end-show') return endShowRead();
    if (path === '/api/preshow') return preshowRead();
    if (path === '/api/beacon') return beaconRead();
    if (path === '/api/colour') return colourRead();
    if (path === '/api/teleprompter') return promptRead();
    if (path === '/api/karaoke') return karaokeRead();
    if (path === '/api/social-cuts' && a[path]) return socialRead();
    if (path === '/api/social-cuts/review') return socialReview(query);
    if (path === '/api/packs' && a[path]) return packsRead(new URLSearchParams(query));
    if (path === '/api/packs/words') return packWords(new URLSearchParams(query));
    if (path === '/api/credits' && a[path]) return creditsRead();
    if (path === '/api/shows' && a[path]) return showsRead();
    if (path === '/api/credits/reminder' && a['/api/credits']) return creditsRead().reminder;
    if (path.startsWith('/api/teleprompter/scripts/')) return promptText(decodeURIComponent(path.slice('/api/teleprompter/scripts/'.length)));
    if (path in a) return a[path];
    if (path.startsWith('/api/commands/')) return { state: 'SUCCEEDED', result: { type: 'ack', ok: true } };
    return null;
  }
  // Calibrate (calibrate.py), as the manager drives it: a colour run asks the page for black, the patch area lit,
  // black, lit, then the chart, each once the page has said it shows the one before; then fits. A sound run measures
  // while the page flashes. What it finds is what the demonstration manager's own run found, when it recorded one.
  const CAL_STEPS = [['black', 'Finding the phone: hold it still where every camera sees it'], ['locate', 'Finding the phone'],
    ['chart', 'Taking each camera’s picture of the chart: hold still']];
  // The stage beacon (stagebeacon.py), as the manager answers: a run of about 20 seconds, then each camera as the
  // demonstration manager's own run found it (its network camera hears nothing of the beacon), each set against the
  // mark taken at that run: unchanged, give or take a few milliseconds. And its network camera timed against the phones
  // by the beacon's light as OBS shows it (beaconsync.py): where it was, give or take, so left as it is. A run for
  // that alone (purpose 'network', light_only) reads no camera's sound.
  // "Set lip sync from the beacon" (beacon.from_reading): each reading less its distance from the beacon on the room map
  // (the snapshot's own) and OBS's own part, Centre Wide's as its flash reading had it (demo_data.WIDE_OBS_MS); "Measure
  // the beacon's own part" (beacon.own_from): against Centre Wide's flash reading. With no run in the snapshot, each
  // camera as the demonstration manager hears it (demo_data.BEACON_HEARD, the beacon's own 14 ms off).
  const BEACON_HEARD = { 'Stage Left': 17, 'Stage Right': 104, Drums: 30, Keys: 95, 'Centre Wide': 38, Crowd: 126 };
  const OBS_PART = 45, WIDE_STREAM = 17, MS_PER_M = 1000 / 343;
  function beaconMetres(name) {
    const stage = S.answers['/api/stage'], beaconId = (S.answers['/api/beacon']?.beacons || [])[0]?.id;
    const camera = (stage?.cameras || []).find(c => c.name === name), map = stage?.room?.map || {};
    const a = camera && map[camera.id], b = beaconId && map[beaconId];
    if (!a || !b) return null;
    const w = stage.room.width_m || 12, across = (a.x - b.x) * w, down = (a.y - b.y) * (stage.room.depth || 0.8) * w;
    const up = a.height != null && b.height != null ? a.height - b.height : 0;
    return Math.round(Math.hypot(across, down, up) * 100) / 100;
  }
  // The programme mix's own timing (programme_mix_trim_ms), as the manager keeps and says it (Manager.mix_kept and
  // mix_measurable, StageBeacon.mix_facts and mixed): on its usual 860 ms until it is measured here, by the flashes (the
  // check's last step, or Calibrate sync with the mix on air) or by the stage beacon ("Set the mix's timing from the
  // beacon", and "Set lip sync from the beacon" with the mix on air), for which the camera that leads the mix is put on
  // air and OBS records, before the show only. S.mixTrim is what the timing rests on; S.mixBegan when the demo's mix
  // began (Programme sound set to it, or another camera made to lead it), before which a timing kept says nothing of
  // now, and from which it has to have run MIX_STEADY seconds to be timed. What the beacon reads is made up: the mix
  // 71 ms after the leading camera's picture until it has been measured here, and within a few milliseconds after.
  const MIX_USUAL = 860, MIX_RIGHT = 788.7, MIX_STEADY = 20, MIX_WAIT_MS = 600, SURE_MS = 25;
  function mixLeader() {
    const chosen = S.programmeSound, leads = chosen?.others === 'mixed' && chosen.camera ? chosen.camera : null;
    if (leads !== (S.mixOf ?? null)) { S.mixOf = leads; S.mixBegan = leads ? now() : null; }      // a mix begun, or begun anew for another leading camera (mixer.Mixer.track)
    return leads ? (cams()?.cameras || []).find(c => c.id === leads) || null : null;
  }
  function mixKept() {
    const kept = S.mixTrim, leader = mixLeader();
    if (!kept) return null;
    const chosen = S.programmeSound?.camera, since = Math.max(kept.at || 0, kept.checked_at || 0), stale = [];
    if (kept.leader && chosen && chosen !== kept.leader) stale.push(`${named(chosen) || chosen} leads the mix now, and it was measured with ${named(kept.leader) || 'a camera no longer paired'} leading`);
    if (leader && (S.mixBegan || 0) > since) stale.push('the mix has begun anew since');
    return { ...kept, stale };
  }
  // Why the mix is not steady enough to be timed just yet (Manager.mix_settling), which passes by itself.
  function mixSettling() {
    const ran = Math.max(0, Math.round(now() - (S.mixBegan || 0)));
    return mixLeader() && ran < MIX_STEADY ? `the mix began ${ran} s ago: it is timed once it has run ${MIX_STEADY} s` : null;
  }
  // Why the beacon could not time the mix just now (Manager.mix_measurable), or null; within: asked by the check's own run.
  function mixCannot(within, steady) {
    const leader = mixLeader(), d = cams()?.director || {};
    if (!leader) return 'Programme sound is not the programme mix';
    if (leader.kind === 'network') return 'the camera that leads the mix is not a phone';
    if (d.recording) return 'OBS is recording: the mix is timed before the show, with the leading camera put on air';
    if (d.streaming) return 'OBS is streaming: the mix is timed before the show, with the leading camera put on air';
    if (S.calRun?.state === 'running' && !within) return 'a calibration is going on from the calibrate page';
    return steady ? null : mixSettling();
  }
  // What a reading of the mix from this beacon rests on and how sure it is, before any is made (beacon.mix_from).
  function mixFrom(lit, leader) {
    const metres = beaconMetres(leader.name), own = lit?.own_known !== false, unsure = (own ? 0 : 60) + (metres == null ? 15 : 0);
    return { distance_m: metres, unsure_ms: unsure, sure: unsure < SURE_MS, rests_on: [own ? 'the beacon’s own part as measured' : 'the beacon’s own part taken as nothing (never measured)',
      metres != null ? `${metres} m from the beacon to ${leader.name}, by the room map (${Math.round(metres * MS_PER_M)} ms of sound)` : `the distance taken as nothing (${leader.name} or the beacon is not on the room map)`,
      `the programme as OBS recorded it, ${leader.name} on air, its microphone alone in the mix`] };
  }
  function mixFacts(beacons) {
    const leader = mixLeader(), lit = beacons.find(b => b.online && b.open), run = S.beaconRun;
    return { chosen: !!leader, leader: named(S.programmeSound?.camera) || null, trim_ms: S.mixTrim?.trim_ms ?? MIX_USUAL, kept: mixKept(), beacon: lit?.name || null,
      cannot: mixCannot() || (lit ? null : 'no stage beacon is connected with its beacon screen up'), last: run?.mix ? { ...run.mix, at: run.at } : null };
  }
  // The camera that leads the mix put on air and held there while OBS records (Manager.measure_programme), and the shot put back after.
  function mixOnAir(run, leader) {
    const d = cams()?.director; if (!d) return;
    run.shot = { on_air: d.on_air ?? null, pair: d.pair ?? null, scene: d.scene ?? null, hold_until: d.hold_until ?? null };
    Object.assign(d, { on_air: leader.id, pair: null, scene: `${d.prefix || 'Cam '}${leader.name}`, since: now(), hold_until: now() + 60 });
  }
  function mixOffAir(run) {
    if (!run.shot) return;
    Object.assign(cams().director, run.shot, { since: now() }); run.shot = null;
  }
  // What a run made of the mix (StageBeacon.mixed): how far it was heard from the leading camera's picture in OBS's
  // recording, and whether its timing is set, checked (as good as right: left, and stamped) or left, a guess never set
  // over a better measurement (stagebeacon.mix_outcome). `stream`: the leading camera's own reading in the same run.
  function mixRead(lit, stream, t) {
    const leader = mixLeader(), kept = mixKept(), made = mixFrom(lit, leader), was = S.mixTrim?.trim_ms ?? MIX_USUAL;
    const gap = Math.round((was - (S.mixTrim ? was : MIX_RIGHT) + (Math.random() - 0.5) * 6) * 10) / 10, ppm = Math.round((6 + Math.random() * 10) * 10) / 10;
    const said = { leader: leader.name, gap_ms: gap, off_ms: gap, from_ms: was, trim_ms: was, ...made, likeness: 0.87, clear_db: Math.round((24 + Math.random() * 5) * 10) / 10, ppm, spread_ms: 0.06,
      pieces: [0, 1, 2].map(i => [Math.round(i * ppm * 2 / 3) / 100, Math.round((19 + Math.random() * 5) * 10) / 10]),      // a third of a 20 s run apart, the clocks ppm apart
      leader_stream_ms: stream == null ? null : Math.round((stream - (made.distance_m || 0) * MS_PER_M) * 10) / 10 };
    const within = `this reading is only to within about ${made.unsure_ms} ms`, byBeacon = kept?.by === 'beacon';
    let state = Math.abs(gap) > 5 ? 'set' : 'checked', why = null;
    if (!kept || kept.stale.length) state = 'set';
    // The beacon's, and no surer than this reading: set from 5 ms off, else checked. The flashes', or the beacon's and surer:
    // only a sure reading further off than it can be out itself, its distance from the room map, sets.
    else if (!(byBeacon && made.unsure_ms <= (kept.unsure_ms || 0) && (made.distance_m != null || kept.distance_m == null))) {
      const how = !byBeacon ? 'measured with the flashes' : kept.sure && !made.sure ? 'set from the beacon when it could be sure' : `set from the beacon to within about ${kept.unsure_ms || 0} ms`;
      if (!made.sure) [state, why] = ['left', `${within}, and the timing kept was ${how}`];
      else if (Math.abs(gap) <= SURE_MS + made.unsure_ms) state = 'checked';
      else if (made.distance_m == null) [state, why] = ['left', `the beacon or the leading camera is not on the room map, and the timing kept was ${how}: place both on Stage layout`];
      else state = 'set';
    }
    const sureness = { unsure_ms: made.unsure_ms, sure: made.sure, rests_on: made.rests_on, distance_m: made.distance_m };
    if (state === 'set') {
      said.trim_ms = Math.round(was - gap);
      S.mixTrim = { at: t, by: 'beacon', leader: leader.id, off_ms: gap, wait_ms: MIX_WAIT_MS, leader_stream_ms: said.leader_stream_ms, ...sureness, trim_ms: said.trim_ms };
    // Checked by a reading surer than the beacon's one it was kept from: kept from then on as surely as this one (StageBeacon.mixed).
    } else if (state === 'checked') S.mixTrim = { ...S.mixTrim, ...(byBeacon && made.unsure_ms < (kept.unsure_ms || 0) ? sureness : {}), checked_at: t };
    else said.why = why;
    // Set or checked, it counts as a measure of the programme too (the run's lip_sync_calibrated entry, preshow.programme).
    if (state !== 'left') S.mixMeasured = { at: t, offset_ms: gap, ...(state === 'set' ? { mix_trim_ms: said.trim_ms } : { checked: true }) };
    return { ...said, state };
  }
  function beaconFinish(run, base, lit) {
    const before = Object.keys(base.last?.cameras || {}).length ? base.last.cameras
      : Object.fromEntries(Object.entries(BEACON_HEARD).map(([name, ms]) => [name, { own_ms: ms, likeness: 0.86, cells: 9, clear_db: 27.5 }]));
    const own = base.beacons?.[0]?.own_ms ?? 14, leads = mixLeader()?.name;
    // A run for the mix's timing alone reads the leading camera's own stream beside it, and no other (StageBeacon.run).
    run.cameras = Object.fromEntries(Object.entries(before).filter(([name]) => run.purpose !== 'mix' || name === leads).map(([name, c]) => {
      if (c.why) return [name, c];
      const delta = Math.round((Math.random() - 0.5) * 8), reading = Math.round((c.own_ms + delta) * 10) / 10;
      if (run.purpose === 'mix') return [name, { ...c, own_ms: reading, state: undefined, delta_ms: undefined }];
      if (run.purpose === 'own') return [name, { ...c, own_ms: Math.round((reading + own) * 10) / 10, state: undefined, delta_ms: undefined }];
      // A reading changes nothing (StageBeacon.read_only): each said beside its mark.
      if (run.purpose === 'reading') return [name, { ...c, own_ms: reading, state: undefined, mark_ms: c.own_ms, delta_ms: delta }];
      if (run.purpose !== 'set') return [name, { ...c, own_ms: reading, state: 'checked', delta_ms: delta }];
      const metres = beaconMetres(name), stream = reading - (metres || 0) * MS_PER_M, wide = name === 'Centre Wide';
      const lip = Math.round(-stream - OBS_PART);
      const rests = ['the beacon’s own part as measured', metres != null ? `${metres} m from the beacon, by the room map (${Math.round(metres * MS_PER_M)} ms of sound)` : 'the distance taken as nothing (the camera or the beacon is not on the room map)',
        `OBS’s own part ${OBS_PART} ms, ${wide ? 'its own' : 'another camera’s'}`];
      const unsure = (metres == null ? 15 : 0) + (wide ? 0 : 20);
      return [name, { ...c, own_ms: reading, state: 'marked', delta_ms: undefined, from_beacon: { lip_ms: lip, set_ms: lip, stream_ms: Math.round(stream * 10) / 10, distance_m: metres, obs_ms: OBS_PART, unsure_ms: unsure, sure: unsure < 25, rests_on: rests } }];
    }));
    if (run.purpose === 'own') {
      const wide = run.cameras['Centre Wide'], metres = beaconMetres('Centre Wide');
      run.own = wide && !wide.why && metres != null ? { own_ms: Math.round((wide.own_ms - WIDE_STREAM - metres * MS_PER_M) * 10) / 10, cameras: { 'Centre Wide': 0 }, spread_ms: 0, how: run.camera ? 'held 0.3 m from Centre Wide' : 'where it stands, by the room map' }
        : { why: 'no camera read the beacon whose sound against its picture a flash reading gave (Calibrate sync one camera with the flash page first), at a distance known', how: 'where it stands, by the room map', cameras: {} };
      if (run.own.own_ms != null) { run.own.cameras['Centre Wide'] = run.own.own_ms; S.beaconOwn = { own_ms: run.own.own_ms, at: now(), how: run.own.how }; }
    }
    // Each phone's clock as a reading finds it, beside the one kept (made up: within a frame or so of it).
    if (run.purpose === 'reading') run.clocks_read = Object.fromEntries(Object.entries(run.cameras).filter(([name, c]) => !c.why && !c.soundless && !(base.network_cameras || []).includes(name)).map(([name], i) => {
      // Followed since by the phone's own reports (clockfollow.py), so the engine's figure is within a few ms of the reading.
      const kept = [2.4, 17.2, -21.7, -2.4, -81.8, 7.2][i % 6], moved = Math.round(([3, -2, -64, 5, -71, 8][i % 6] + (Math.random() - 0.5) * 8) * 10) / 10;
      const followed = Math.round(([3, -2, -64, 5, -71, 8][i % 6]) * 10) / 10, out = Math.round((moved - followed) * 10) / 10;
      return [name, { found_ms: Math.round((kept + moved) * 10) / 10, kept_ms: kept, moved_ms: moved, followed_ms: followed, engine_ms: Math.round(kept + followed), out_ms: out }];
    }));
    if (run.purpose === 'set') S.beaconSet = Object.fromEntries(Object.entries(run.cameras).filter(([, c]) => c.from_beacon).map(([name, c]) => [name, c.from_beacon.set_ms]));
    if (run.purpose === 'set') { S.beaconSetAt = now(); S.beaconRests = Object.fromEntries(Object.entries(run.cameras).filter(([, c]) => c.from_beacon).map(([name, c]) => [name, c.from_beacon])); }
    // The programme mix's timing, from OBS's recording of the programme around the same run; and the shot put back.
    if (run.records) { run.mix = mixLeader()?.id === run.records ? mixRead(lit, run.cameras[leads]?.own_ms, now()) : { why: 'the camera that leads the mix changed while OBS recorded, so nothing is taken from it' }; mixOffAir(run); }
  }
  function beaconRead() {
    const base = S.answers['/api/beacon'] || { beacons: [], running: false, last: null, relay: true, corrects: false, auto: false, marks: {} };
    const run = S.beaconRun;
    // Made a beacon, or a camera again, from the card (S.beaconMode, {phone id: on}); a short test (S.beaconTest).
    const mode = S.beaconMode || {};
    const asBeacon = c => ({ id: c.id, name: c.name, online: c.online, open: true, running: false, route: 'speaker', other_outputs: [], battery_percent: 100, charging: true,
      temperature_c: 29.5, app_version: c.app_version, switchable: true, own_ms: 0 });
    const asPhone = b => ({ id: b.id, name: b.name, online: b.online, armed: false, streaming: false, switchable: true, app_version: b.app_version });
    const everyone = [...(base.beacons || []).map(b => [b, true]), ...(base.candidates || []).map(c => [c, false])];
    const beacons = [], candidates = [];
    for (const [phone, was] of everyone) {
      const on = mode[phone.id] ?? was;
      if (on) beacons.push(was ? phone : asBeacon(phone)); else candidates.push(was ? asPhone(phone) : phone);
    }
    // Its own part as the demo's own-part run measured it (beaconFinish).
    if (S.beaconOwn && beacons[0]) beacons[0] = { ...beacons[0], own_ms: S.beaconOwn.own_ms, own_known: true };
    // A run that has OBS record the programme (the mix's timing) takes as long as the recording: about ten seconds more.
    if (run && run.state === 'running' && now() - run.at > (run.records ? 31 : 21)) {
      const before = base.last?.cameras || {};
      if (run.light_only) run.cameras = {}; else beaconFinish(run, base, beacons[0]);
      if (run.purpose !== 'own' && run.purpose !== 'mix' && run.purpose !== 'reading' && ((S.beaconNetwork ?? base.network ?? true) || run.light_only) && (base.network_cameras || []).length) {
        const was = base.last?.network?.cameras || {};
        const phones = base.last?.network?.phones || Object.keys(before).filter(name => !before[name].why).slice(0, 3);
        run.network = { phones: phones.length ? phones : ['Stage Left', 'Keys'], cameras: Object.fromEntries(base.network_cameras.map(name => {
          const c = was[name]?.own_ms != null ? was[name] : { own_ms: 150, held_ms: 5350, against: (phones.length ? phones : ['Stage Left', 'Keys']).slice(0, 2), likeness: 0.82 };
          return [name, { ...c, own_ms: c.own_ms + Math.round((Math.random() - 0.5) * 10), from_ms: c.held_ms }];
        })) };
      }
      Object.assign(run, { state: 'done', ended: now(), beacon_said: base.last?.beacon_said || null });
      save();
    }
    const test = S.beaconTest;
    if (test && test.state === 'running' && now() - test.at > (base.test_seconds || 8) + 1) {
      Object.assign(test, { state: 'done', ended: now(), said: { route: 'speaker', frames: 476, late_frames: 1, refresh_hz: 60, start_delay_ms: 38.5, lead_ms: 33.3, sound: 2 } });
      save();
    }
    const running = run?.state === 'running' || test?.state === 'running';
    for (const b of beacons) b.running = running && (test?.state === 'running' ? test.id === b.id : b === beacons[0]);
    // Its stopwatch (StageBeacon.clock), started from the card (S.beaconClock, {phone id: {at, tick}}): the demonstration's
    // beacon never stalls nor is hidden; its tick counts one every ten seconds.
    for (const b of beacons) {
      const c = (S.beaconClock || {})[b.id];
      b.clockable = true;
      b.clock = c ? { running_ms: Math.round((now() - c.at) * 1000), running_s: Math.floor(now() - c.at), stalls: 0, hidden: 0, started_at_ms: Math.round(c.at * 1000), events_total: 0,
        tick: c.tick ? { every_s: 10, level_db: -30, played: Math.floor((now() - c.tick) / 10), stopped: null } : null, missed: 0, readings: 0 } : null;
    }
    const ownMeasured = S.beaconOwn && beacons[0] ? { ...(base.own_measured || {}), [beacons[0].id]: { at: S.beaconOwn.at, how: S.beaconOwn.how } } : base.own_measured;
    return { ...base, beacons, own_measured: ownMeasured, candidates, test_seconds: base.test_seconds || 8, tested: test || base.tested || null,
      corrects: S.beaconCorrects ?? base.corrects, auto: S.beaconAuto ?? base.auto, level_db: S.beaconLevel ?? base.level_db, running, last: run || base.last,
      // Its hiss played louder by itself when a run did not hear it clearly (stagebeacon.StageBeacon.run): the demonstration's
      // cameras all hear it as it comes, so no run is made once more, and the level it is played at is the one chosen.
      level_auto: S.beaconLevelAuto ?? base.level_auto ?? true, level_now_db: S.beaconLevel ?? base.level_db, level_found: null,
      network: S.beaconNetwork ?? base.network ?? true, network_minutes: S.beaconNetworkMinutes ?? base.network_minutes ?? 0, mix: mixFacts(beacons),
      clock_running: beacons.find(b => b.clock)?.name || null, reading_minutes: S.beaconReadingMinutes ?? base.reading_minutes ?? 15, reading_choices: base.reading_choices || [0, 5, 10, 15, 30] };
  }
  function stopBeacon() {
    if (S.beaconRun?.state === 'running') { mixOffAir(S.beaconRun); Object.assign(S.beaconRun, { state: 'stopped', ended: now() }); }
    if (S.beaconTest?.state === 'running') Object.assign(S.beaconTest, { state: 'stopped', ended: now() });
  }
  function calibrateRead() {
    const base = S.answers['/api/calibrate'] || { cameras: [], relay: true, lip_sync_by_camera: {} };
    const run = S.calRun;
    if (run && run.state === 'running') {
      const t = now();
      if (run.kind === 'sync' && t - run.started > 13) {
        run.result = { calibration: calibrateSync(), cameras: [] }; Object.assign(run, { state: 'done', said: 'Done', show: null, ended: t });
      } else if (run.kind === 'timing' && t - run.started > 18) {
        // The timing run (flashsync.py), as the manager answers: each network camera timed by the flashes it and two
        // phones saw, and held by what brings it to the phones (lined up 900 ms behind real life in the demo).
        const phones = base.cameras.filter(c => !c.network && c.streaming).slice(0, 2).map(c => c.name);
        run.result = { phones, cameras: Object.fromEntries(base.cameras.filter(c => c.network).map(c => [c.id, phones.length
          ? { name: c.name, own_ms: 310, held_ms: 590, from_ms: 600, against: phones, pairs: 13, spread_ms: 8.5 }
          : { name: c.name, why: 'no phone camera saw the page flashing with it' }])) };
        Object.assign(run, { state: 'done', said: 'Done', show: null, ended: t });
        S.netTimed = { at: t, cameras: run.result.cameras };
      } else if (run.kind === 'walk' || run.kind === 'beacon') { walkOn(run, t);
      } else if (run.kind === 'colour') {
        if (run.step < CAL_STEPS.length && run.answered >= run.step && t >= run.nextAt) {
          const [show, said] = CAL_STEPS[run.step]; Object.assign(run, { step: run.step + 1, show, said, nextAt: t + 1.5 });
        } else if (run.step === CAL_STEPS.length && run.answered >= run.step && t >= run.nextAt && run.show) {
          Object.assign(run, { show: null, said: 'Fitting each camera’s colours: you can put the phone down', nextAt: t + 2.5 });
        } else if (run.step === CAL_STEPS.length && !run.show && t >= run.nextAt) {
          const found = base.run?.kind === 'colour' && base.run.result ? base.run.result : { cameras: {}, reference: 'the chart' };
          run.result = { ...found, in_obs: run.obs }; Object.assign(run, { state: 'done', said: 'Done', ended: t }); S.colourAt = t;
        }
      }
      save();
    }
    // waiting: only waiting for an answer, so it can be picked up or ended (the demo's one visitor's own: never abandoned).
    return { ...base, phone: 'https://calibrate.mcvsaid.local/calibrate', run: run ? { ...run, waiting: run.state === 'running' && !!run.ask, abandoned: false } : (base.run ? { ...base.run, yours: false, waiting: false, abandoned: false } : null) };
  }
  // End show (endshow.py), as the manager runs it: the stream, the recording, then the cameras, and the camera files made.
  function endShowRead() {
    const d = S.answers['/api/director'] || {}, run = S.endShow, phones = (cams()?.cameras || []).filter(c => c.id && !c.telemetry?.beacon?.on && c.kind !== 'network');
    const offer = { streaming: !!d.streaming, recording: !!d.recording, cameras: (cams()?.cameras || []).filter(c => c.id && c.online && (c.kind === 'network' ? !c.telemetry?.stream_stopped : !c.telemetry?.beacon?.on && (c.telemetry?.armed || c.telemetry?.streaming))).map(c => c.name) };
    const step = run?.steps.find(s => s.state === 'running');
    if (run?.state === 'running' && step && now() - run.at > 1.5) {
      const turn = (state, text) => { Object.assign(step, { state, said: text }); run.at = now(); };
      if (step.id === 'stream') { if (offer.streaming) { directorPost({ stream: false }); turn('done', 'Viewers no longer get the programme'); } else turn('skipped', 'Nothing was going out live'); }
      else if (step.id === 'recording') {
        if (offer.recording) { run.recording = { file: 'demo-programme.mkv', ok: true }; directorPost({ record: false }); turn('done', 'demo-programme.mkv: finished, with picture and sound'); } else turn('skipped', 'Nothing was being recorded');
      } else if (step.id === 'cameras') {
        for (const c of cams()?.cameras || []) if (c.id && c.online && c.kind === 'network' && !c.telemetry?.stream_stopped) command(c.id, { command: 'stream.stop' });
        for (const c of phones) if (offer.cameras.includes(c.name)) command(c.id, { command: 'camera.disarm' });
        turn(offer.cameras.length ? 'done' : 'skipped', offer.cameras.length ? `${offer.cameras.length} of ${offer.cameras.length} cameras stopped` : 'No camera was running');
        offer.cameras = [];
      } else turn(run.recording ? 'done' : 'skipped', run.recording ? `${(cams()?.cameras || []).filter(c => c.id && !c.telemetry?.beacon?.on).length} camera files beside the recording` : 'None to make');
      const next = run.steps.find(s => s.state === 'pending');
      if (run.stopped_by || !next) {
        Object.assign(run, { state: run.stopped_by ? 'stopped' : 'done', problem: run.stopped_by ? 'Stopped. What was still going goes on' : null, ended: now() });
        for (const s of run.steps) if (s.state === 'pending') Object.assign(s, { state: 'skipped', said: 'Not reached' });
      } else next.state = 'running';
      save();
    }
    return { offer, run: run || null };
  }
  function endShowPost(body) {
    const refuse = detail => answer({ detail }, 409), run = S.endShow, going = run?.state === 'running', { offer } = endShowRead();
    if (!['start', 'stop', 'clear'].includes(body?.do)) return answer({ detail: 'do is start (with streaming and recording, true or false), stop or clear' }, 400);
    if (body.do === 'start') {
      if (going) return refuse(`The show is already being ended, by ${run.by}`);
      if (S.getReady?.state === 'running') return refuse('Get ready is going on: stop it first');
      if (offer.streaming && !body.streaming || offer.recording && !body.recording) return refuse('Something began since you were asked, so nothing was stopped. Press End show again');
      S.endShow = { id: Math.random().toString(16).slice(2, 14), state: 'running', by: S.answers['/api/session']?.name || 'Morgan', started: now(), ended: null, problem: null, at: now(),
        steps: [['stream', 'Live stream stopped'], ['recording', 'Recording stopped and checked'], ['cameras', 'Cameras stopped'], ['files', 'Camera files made']].map(([id, label], index) => ({ id, label, state: index ? 'pending' : 'running', said: '', notes: [] })) };
    } else if (body.do === 'stop') { if (going) run.stopped_by = 'Morgan'; }
    else { if (going) return refuse('The show is still being ended'); S.endShow = null; }
    save(); return answer(endShowRead());
  }
  // Get ready (getready.py), as the manager runs it: OBS, the scenes, this computer, every phone armed and started, the
  // stage beacon's run (the same one the Calibrate page starts, without its question about the colours), the colours
  // matched unasked when a match is due, then what is left. Each step takes a second or two here,
  // and the wait before the beacon sounds is ten seconds in place of the manager's three minutes.
  // Cameras left out of colour matching by the view (leftout.py): {camera id: {at, by, why}}.
  const LEFT_OUT = 'left out of colour matching (its view is its own): it keeps its own colours';
  function leaveOut(id, why) { (S.leftOut ||= {})[id] = { at: now(), by: `${S.answers['/api/session']?.name || 'Morgan'} (administrator)`, why }; }
  const READY_STEPS = [['obs', 'OBS'], ['scenes', 'Scenes in OBS'], ['awake', 'This computer stays awake'], ['tests', 'No test run on this computer'], ['cameras', 'Cameras armed and streaming'], ['timing', 'Sound and timing lined up'], ['colours', 'Colours matched'], ['check', 'Last check']];
  function getReadyRead() {
    const run = S.getReady, t = now(), lit = standing();
    if (run?.state === 'running') {
      const step = id => run.steps.find(s => s.id === id), turn = (id, state, said, notes = []) => {
        Object.assign(step(id), { state, said, notes });
        const next = run.steps[run.steps.findIndex(s => s.id === id) + 1];
        if (next) Object.assign(next, { state: 'running' });
        run.at = t;
      };
      const on = run.steps.find(s => s.state === 'running'), past = t - run.at;
      const cameras = (cams()?.cameras || []).filter(c => c.id && !c.telemetry?.beacon?.on), phones = cameras.filter(c => c.kind !== 'network');
      const by_hand = 'On a phone, the Pre-show calibration check walks you through them';
      const todo = () => preshowRead().groups.flatMap(g => g.items).filter(i => i.state === 'todo');
      const due = () => todo().filter(i => /^(lip-sync:|timed:|mix-trim$|desk-timing$)/.test(i.id)).map(i => i.label);
      if (on.id === 'obs' && past > 1.5) turn('obs', 'done', 'Open, and answering');
      else if (on.id === 'scenes' && past > 1) turn('scenes', 'done', 'Every camera in use has its source and scene');
      else if (on.id === 'awake' && past > 0.5) turn('awake', 'done', 'Kept awake while the cameras stream and OBS records or streams');
      else if (on.id === 'tests' && past > 0.5) turn('tests', 'done', 'None is going');
      else if (on.id === 'cameras') {
        on.said = 'Arming and starting the cameras';
        if (past > 2.5) {
          const before = phones.filter(c => c.telemetry?.streaming).length;
          for (const c of phones) if (c.online && !c.telemetry?.streaming) command(c.id, { command: 'stream.start' });
          for (const c of cameras) if (c.kind === 'network' && c.telemetry?.stream_stopped) command(c.id, { command: 'stream.start' });
          const off = cameras.filter(c => !c.online).map(c => `${c.name}: not connected: switch it on, and see that it is on the camera network`), there = cameras.length - off.length;
          turn('cameras', off.length ? 'attention' : 'done', `${there} of ${cameras.length} cameras ${there === 1 ? 'has' : 'have'} a picture in OBS${before ? `, ${before} already streaming before` : ''}`, off);
          run.sounds_at = null;
        }
      } else if (on.id === 'timing') {
        if (run.calibration) {
          const made = calibrateRead().run;
          if (made?.id === run.calibration && made.state === 'running') on.said = made.ask ? 'Waiting for an answer to its question' : made.said;
          else {
            const left = Object.entries(made?.result?.left || {}).map(([what, why]) => `${what}: ${why}`), done = made?.id === run.calibration && made.state === 'done';
            const still = due(), got = (on.notes || []).filter(label => !still.includes(label));
            run.calibration = null;
            turn('timing', done && !left.length ? 'done' : 'attention', !done ? made?.problem || 'The stage beacon did not finish' : left.length ? got.length ? `Measured: ${got.join(', ')}. Not the rest` : 'Nothing was measured' : 'Measured from the stage beacon', left);
          }
        } else if (!due().length) turn('timing', 'done', 'Nothing is due: what was measured before still holds');
        else if (!run.beacon || !lit) { run.sounds_at = null; turn('timing', 'attention', `${run.beacon ? 'No stage beacon stands ready' : 'The stage beacon was left out'}, so this is still to be measured. ${by_hand}`, due()); }
        else if (!run.sounds_at) Object.assign(run, { sounds_at: t + 10 });
        else if (t < run.sounds_at) Object.assign(on, { said: `Waiting for the timing to settle (a stream began anew). Then the stage beacon (${lit.name}) sounds, for about half a minute at a time`, notes: due() });
        else { run.sounds_at = null; S.calRun = walkStart(false, true); S.calRun.queue = S.calRun.queue.filter(q => q.kind !== 'colour'); run.calibration = S.calRun.id; }
      } else if (on.id === 'colours') {
        // getready.py's do_colours: nothing when no match is due; else every camera matched to the first phone, here by
        // the view they share (the demo's chart by the beacon is not read by every camera).
        const colours = todo().filter(i => /^colour(-chart)?(:|$)/.test(i.id)), lead = phones[0];
        if (!colours.length) turn('colours', 'done', 'Nothing is due: the match made before still holds');
        else if (!lead || cameras.length < 2) turn('colours', 'attention', 'Fewer than two cameras are streaming with a picture, so there is nothing to match', colours.map(i => i.label));
        else if (past < 2.5) Object.assign(on, { said: `Matching each camera to ${lead.name} by the view they share`, notes: colours.map(i => i.label) });
        else {
          S.colourAt = t;
          // The Crowd camera faces the audience, the others the stage: the match finds it shows something else, and Get
          // ready proposes leaving it out of colour matching (leftout.py), as the manager does for a view of its own.
          const apart = S.leftOut || {}, odd = cameras.filter(c => c !== lead && c.name === 'Crowd' && !apart[c.id]);
          const names = cameras.filter(c => c !== lead && !odd.includes(c) && !apart[c.id]).map((c, i) => `${c.name} (ΔE ${[2.4, 3.1, 2.8, 3.3][i % 4]})`);
          const problems = Object.fromEntries(odd.map(c => [c.name, `it does not show what ${lead.name} shows (the audience, seen from the stage): turn it to the same view, or box the view on the Colour page`]));
          const out = cameras.filter(c => apart[c.id]).map(c => `${c.name}: ${LEFT_OUT}`);
          const still = todo().filter(i => /^colour(-chart)?(:|$)/.test(i.id)).map(i => i.label).filter(label => !(label.split(':')[0] in problems));
          turn('colours', odd.length || still.length ? 'attention' : 'done', `Matched to ${lead.name} by the view they share: ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}${odd.length ? '. Not the rest' : ''}`,
            [...Object.entries(problems).map(([name, why]) => `${name}: ${why}`), ...out, ...still]);
          Object.assign(step('colours'), { proposals: odd.map(c => ({ id: c.id, name: c.name, reference: lead.name, seen: 'the audience, seen from the stage' })), matched: true,
            left_out_cameras: cameras.filter(c => apart[c.id]).map(c => ({ id: c.id, name: c.name })) });
        }
      } else if (on.id === 'check' && past > 1) {
        const count = todo().length + startCheck('record').problems.length;
        Object.assign(on, { state: count ? 'attention' : 'done', said: count ? `${count} thing${count === 1 ? '' : 's'} left for you` : 'Nothing found to do' });
        Object.assign(run, { state: 'done', ended: t });
      }
      save();
    }
    const going = run?.state === 'running', asked = going && run.calibration ? calibrateRead().run : null;
    const items = going || !run ? [] : preshowRead().groups.flatMap(g => g.items.map(i => ({ ...i, group: g.id })));
    return { offer: { beacon: lit && { name: lit.name, cannot: lit.cannot }, cannot: null },
      run: run ? { ...run, sounds_in: run.sounds_at ? Math.max(0, Math.round(run.sounds_at - t)) : null } : null,
      calibration: asked ? { id: asked.id, said: asked.said, ask: asked.ask || null, yours: true, waiting: !!asked.ask } : null,
      left: run && !going ? { problems: startCheck('record').problems, cannot_check: null, todo: items.filter(i => i.state === 'todo'), unknown: items.filter(i => i.state === 'unknown'),
        measured: items.filter(i => i.state === 'ready' && ['lip-sync', 'programme', 'network', 'colour'].includes(i.group)) } : null };
  }
  function getReadyPost(body) {
    const run = S.getReady, going = run?.state === 'running', refuse = detail => answer({ detail }, 409);
    if (body?.do === 'leave_out') {
      // The colours step's proposal accepted (getready.GetReady.accept): kept, and the step says the camera is left out.
      const step = run?.steps.find(s => s.id === 'colours'), offer = (step?.proposals || []).find(p => p.id === body.camera);
      if (!offer) return refuse('Get ready proposed no such camera to be left out of colour matching');
      leaveOut(offer.id, `shows something else than ${offer.reference} (${offer.seen})`);
      step.proposals = step.proposals.filter(p => p !== offer);
      step.left_out_cameras = [...(step.left_out_cameras || []), { id: offer.id, name: offer.name }];
      step.notes = step.notes.map(n => n.startsWith(`${offer.name}: `) ? `${offer.name}: ${LEFT_OUT}` : n);
      if (!step.proposals.length) step.said = step.said.replace('. Not the rest', '');
      if (step.state === 'attention' && step.matched && step.notes.every(n => n.endsWith(LEFT_OUT))) step.state = 'done';
      save(); return answer(getReadyRead());
    }
    if (!['start', 'stop', 'skip', 'clear'].includes(body?.do)) return answer({ detail: 'do is start (with beacon, true or false), stop, skip, clear or leave_out' }, 400);
    if (body.do === 'start') {
      if (going) return refuse(`Get ready is already going on, started by ${run.by}`);
      if (S.calRun?.state === 'running') return refuse(`A calibration is going on (${S.calRun.said}): start this when it has finished`);
      S.getReady = { id: Math.random().toString(16).slice(2, 14), state: 'running', by: S.answers['/api/session']?.name || 'Morgan', started: now(), ended: null, problem: null, beacon: body.beacon === true, sounds_at: null, at: now(),
        steps: READY_STEPS.map(([id, label], index) => ({ id, label, state: index ? 'pending' : 'running', said: index ? '' : 'Looking whether OBS is open', notes: [] })) };
    } else if (body.do === 'stop' && going) {
      if (run.calibration && S.calRun?.state === 'running') Object.assign(S.calRun, { state: 'stopped', problem: 'Stopped', show: null, ask: null, ended: now() });
      Object.assign(run, { state: 'stopped', problem: 'Stopped. What was started is left as it is', ended: now(), sounds_at: null, calibration: null });
      for (const s of run.steps) if (s.state === 'running') Object.assign(s, { state: 'attention', said: run.problem }); else if (s.state === 'pending') Object.assign(s, { state: 'skipped', said: 'Not reached' });
    } else if (body.do === 'skip') {
      if (!going || run.calibration) return refuse(going ? 'The stage beacon has begun already: Stop ends it' : 'Get ready is not going on');
      Object.assign(run, { beacon: false, sounds_at: null });
    } else if (body.do === 'clear') { if (going) return refuse('Get ready is still going on'); S.getReady = null; }
    save(); return answer(getReadyRead());
  }
  // The camera-by-camera run (calibrate.py's walk), as the manager drives it: a question at each camera, a few seconds
  // of flashing while it "measures" that camera alone and then, at the same stop, the chart for that camera's colours
  // (the colour run's steps, shown by the page that drives the walk); then the network cameras, timed and their chart
  // read from one spot; the colours fitted; then where the sound comes from. In
  // the demo the fourth camera sees no flashes the first time and is measured when tried again.
  function walkAsk(run) {
    const next = run.queue[0];
    if (!next) { Object.assign(run, { state: 'done', said: 'Done', show: null, ask: null, ended: now() }); return; }
    // From the stage beacon alone (calibrate.py, kind 'beacon'): pressing its button was the asking, so its run begins at once.
    if (next.kind === 'beacon' && run.kind === 'beacon') {
      Object.assign(run, { ask: null, show: null, until: now() + 5, said: `The stage beacon (${next.name}) is measuring every camera from where it stands: about 30 seconds. Nothing to hold up` });
      return;
    }
    // From the stage beacon alone, with Programme sound chosen already: left as it is and not asked about; with the mix, its timing next.
    if (next.kind === 'sound' && run.kind === 'beacon' && next.cameras.some(c => c.id === S.programmeSound?.camera)) {
      run.queue.shift(); run.result.sound = { kept: true, others: S.programmeSound.others };
      if (S.programmeSound.others === 'mixed') queueMix(run, next.cameras.find(c => c.id === S.programmeSound.camera).name);
      walkAsk(run); return;
    }
    const ask = next.kind === 'camera' ? { kind: 'camera', camera: next.name, said: next.again ? `${next.again}. Still in front of it? Try again, or go on.`
        : `Go to ${next.name} (camera ${next.n} of ${next.of}). Hold this phone an arm’s length in front of it, ${next.sound ? 'screen and speaker towards the camera, sound turned up.' : 'its screen towards the camera.'}${next.with ? ` ${next.with} is beside it: hold the phone where both see it, and ${next.with} is done from this stop too.` : ''}`,
        options: next.again ? [['go', 'Try again'], ['skip', 'Go on']] : [['go', 'Measure this camera'], ['skip', 'Skip it']] }
      : next.kind === 'network' ? { kind: 'network', said: `Now the network camera: hold the phone still where ${next.names} and at least one phone camera both see it.`, options: [['go', 'Time it'], ['skip', 'Skip']] }
      : next.kind === 'colour' ? { kind: 'colour', said: 'Now the cameras’ colours, matched by what they see. Turn the cameras that should look alike towards the same view (you can be in it), then tap. Each camera is then shown beside the one it is matched to, for you to keep or leave.',
          options: [['go', 'Match the colours'], ['skip', 'Skip']] }
      : next.kind === 'keep' ? { kind: 'keep', camera: next.name, reference: next.reference, pictures: [[next.reference, 'reference'], [`${next.name}, matched`, 'camera']],
          said: `${next.name}, matched to ${next.reference} by what both see. Do they look alike now? If they were not looking at the same thing it will look wrong: leave it.`, options: [['keep', 'Keep it'], ['leave', 'Leave it as it was']] }
      : next.kind === 'beacon' ? { kind: 'beacon', said: next.again || `The stage beacon (${next.name}) can do the cameras’ lip sync from where it stands, before you walk anywhere: about 20 seconds of a soft hiss, with two orbs glowing softly on its screen. A camera it settles is not walked to; the rest are, as before.`,
          options: [['go', next.again ? 'Try again' : 'Measure from the beacon'], ['skip', 'Walk to each camera']] }
      : next.kind === 'beacon-done' ? { kind: 'beacon-done', said: next.said, options: [['go', 'Go on']] }
      : next.kind === 'mix' ? walkMix(run, next)
      : { kind: 'sound', said: 'Where should the programme’s sound come from?', cameras: next.cameras, now: { camera: S.programmeSound?.camera || null, others: S.programmeSound?.others || 'aligned' }, mix: true,
          options: [['muted', 'One camera’s microphone alone'], ['aligned', 'Every microphone joined, lined up in time with that camera’s'], ['mixed', 'The programme mix: every microphone kept in time and mixed as one'], ['keep', 'Leave it as it is']] };
    if (!ask) return;                                    // the mix waited for first (walkMix): asked once it is steady
    run.step++; Object.assign(run, { ask: { ...ask, step: run.step }, show: null, said: ask.said });
  }
  // The check's last step with the programme mix (calibrate.Calibrate.mix_timing): the mix's own timing from the stage
  // beacon when one stands ready and could be sure of it, with nobody going back on stage, else with the flashes at the
  // leading camera as before; never the beacon when every camera is asked for again. The mix has only just been chosen,
  // and is not timed by the beacon until it has run steadily a while: that is waited out first (null: nothing asked yet).
  function walkMix(run, next) {
    const lit = run.all ? null : standing(), flashes = `go back to ${next.leader} and hold the phone in front of it`;
    if (lit && !lit.mix?.cannot && !next.waited && mixSettling() && !mixCannot(true, true)) {
      next.waited = true;
      Object.assign(run, { ask: null, show: null, until: Math.min(S.mixBegan + MIX_STEADY, now() + 30), said: 'Waiting a moment for the programme mix to be steady, so that the stage beacon can time it' });
      return null;
    }
    if (run.kind === 'beacon') {
      // From the stage beacon alone: the beacon or nothing, and what it cannot do left for the check on a phone.
      const cannot = !lit ? 'no stage beacon stands ready' : lit.mix?.cannot || mixCannot(true);
      if (cannot) { run.result.mix = { by: 'beacon', why: `the stage beacon is not asked for it: ${cannot}` }; run.result.left['Programme mix: timing'] = run.result.mix.why; run.queue.shift(); walkAsk(run); return null; }
      // Nothing asked: the button was the asking. Measured at once, and once more by itself if that set nothing (walkOn).
      next.beacon = lit.name; next.byBeacon = true; next.tries = (next.tries || 0) + 1;
      Object.assign(run, { ask: null, show: null, until: now() + 5, said: `${next.tries > 1 ? 'The stage beacon set nothing: trying once more. ' : ''}The stage beacon (${lit.name}) is timing the programme mix from where it stands: ${next.leader} is on air and OBS is recording, about 40 seconds. Nothing to hold up` });
      return null;
    }
    if (!lit) return { kind: 'mix', said: `Last, the programme mix’s own timing: ${flashes}.`, options: [['go', 'Measure the mix'], ['skip', 'Skip']] };
    const cannot = lit.mix?.cannot || mixCannot(true);
    next.beacon = cannot ? null : lit.name;
    if (cannot) return { kind: 'mix', said: `Last, the programme mix’s own timing. The stage beacon (${lit.name}) is not asked for it: ${cannot}. So with the flashes: ${flashes}.`, options: [['go', 'Measure the mix'], ['skip', 'Skip']] };
    return { kind: 'mix', said: next.again || `Last, the programme mix’s own timing. The stage beacon (${lit.name}) can measure it from where it stands, with nobody on stage: ${next.leader} is put on air and OBS records the programme `
        + `for about 40 seconds, ${next.leader}’s microphone alone in the mix and every other sound in OBS muted meanwhile, and all of it put back after. Or with the flashes: ${flashes}.`,
      options: [['beacon', next.tried ? 'Try again' : 'Measure from the beacon'], ['go', `Use the flashes at ${next.leader}`], ['skip', next.tried ? 'Go on' : 'Skip']] };
  }
  function walkFitted() {
    const base = S.answers['/api/calibrate'] || {}, found = base.run?.kind === 'colour' && base.run.result ? base.run.result : { cameras: {}, reference: 'the chart' };
    S.colourAt = now();
    return { ...found, in_obs: true };
  }
  // The stage beacon the check would offer first (calibrate.Calibrate.standing): in the demo its own part is measured
  // and a camera has been measured through OBS, so it sets lip sync.
  function standing() {
    const lit = beaconRead().beacons.find(b => b.online && b.open);
    const cannot = lit?.own_known === false ? 'its own part (what the beacon phone puts between its screen and its speaker) has not been measured. Measure it once, on the Stage beacon card, against a camera measured here with the flashes' : null;
    // With the programme mix, whether the check's last step would ask it for the mix's own timing: as lip sync, not with its own part never measured.
    return lit ? { name: lit.name, cannot, timing: S.beaconNetwork ?? S.answers['/api/beacon']?.network ?? true, ...(mixLeader() ? { mix: { cannot } } : {}) } : null;
  }
  // The mix's timing, after the programme's sound: before the colours when they are still to come (from the beacon alone).
  function queueMix(run, leader) {
    const at = run.queue.findIndex(q => q.kind === 'colour');
    run.queue.splice(at < 0 ? run.queue.length : at, 0, { kind: 'mix', leader });
  }
  function walkStart(all, alone) {
    // A stage beacon phone is no camera of the show (Manager.cameras_in_use): never a stop, a lip sync or a colour match.
    const list = (cams()?.cameras || []).filter(c => c.id && !c.telemetry?.beacon?.on), phones = list.filter(c => c.kind !== 'network'), network = list.filter(c => c.kind === 'network');
    // A stop a phone camera whose lip sync is due (or that has a network camera beside it to time); the colours are
    // matched afterwards, once, by what the cameras see.
    // A network camera with a phone mounted beside it (its card's Following) is timed by that phone's flashes and reads
    // that phone's chart, at the one stop, which comes last.
    const besideOf = c => network.filter(n => n.netfollow?.beside?.camera === c.id), apart = network.filter(n => !phones.some(c => n.netfollow?.beside?.camera === c.id));
    // A camera the stage beacon set, and is sure of, is as good as measured (preshow.lip_sync). From the stage beacon
    // alone, with Programme sound chosen, a phone whose own microphone is not heard (in the programme mix, or staying
    // out) is not due: its lip sync does not matter now (calibrate.py's `unheard`).
    const sound = S.programmeSound, chosen = sound && phones.some(c => c.id === sound.camera);
    const unheard = c => alone && chosen && (sound.others === 'mixed' || (sound.others === 'muted' && c.id !== sound.camera));
    const unmeasured = c => all || (!unheard(c) && S.calibration?.cameras?.[c.name]?.set_ms == null && !S.beaconRests?.[c.name]?.sure), timing = c => besideOf(c).length > 0 && (all || !S.netTimed);
    const due = phones.filter(c => unmeasured(c) || timing(c)).sort((a, b) => besideOf(a).length - besideOf(b).length);
    const lit = standing(), beaconName = lit && !lit.cannot ? lit.name : null;
    const run = { id: Math.random().toString(16).slice(2, 14), kind: alone ? 'beacon' : 'walk', state: 'running', step: 0, show: null, ask: null, said: 'Starting', started: now(), ended: null,
      by_name: S.answers['/api/session']?.name || 'Morgan', answered: 0, problem: null, yours: true, until: null, all: !!all,
      result: { cameras: {}, timing: null, colour: null, sound: null, mix: null, visited: alone ? [] : due.map(c => c.name), beacon: null, ...(alone ? { left: {} } : {}) },
      // The stage beacon first, when the demo has one and a phone's lip sync is due (calibrate.py's beacon_first):
      // it settles every camera but the fourth, which does not see it and is walked to.
      queue: [...(!all && beaconName && due.some(unmeasured) ? [{ kind: 'beacon', name: beaconName }] : []), ...due.map((c, i) => ({ kind: 'camera', id: c.id, name: c.name, n: i + 1, of: due.length, sound: unmeasured(c), chart: false, partners: besideOf(c), with: besideOf(c).map(n => n.name).join(' and '), timing: timing(c), late: [15, 60, 25, 40, 30, 20][phones.indexOf(c) % 6], fails: phones.indexOf(c) === 3 })),
        ...(apart.length && (all || !S.netTimed) ? [{ kind: 'network', names: apart.map(c => c.name).join(' and '), cameras: apart }] : []),
        // From the stage beacon alone the colours, the one step that needs somebody there, come last (calibrate.py's walk).
        ...(alone ? [{ kind: 'sound', cameras: phones.map(c => ({ id: c.id, name: c.name })) }, ...(list.length > 1 ? [{ kind: 'colour' }] : [])]
          : [...(list.length > 1 ? [{ kind: 'colour' }] : []), { kind: 'sound', cameras: phones.map(c => ({ id: c.id, name: c.name })) }])] };
    if (alone && !run.queue.some(q => q.kind === 'beacon')) {
      // Nothing for the beacon to set (only a network camera beside a phone to time): left for the check on a phone, unwalked.
      for (const q of run.queue) {
        if (q.kind === 'camera') for (const c of q.partners) run.result.left[`${c.name}: timing`] = 'the stage beacon’s runs do not time the network cameras';
        if (q.kind === 'network') for (const c of q.cameras) run.result.left[`${c.name}: timing`] = 'the stage beacon’s runs do not time the network cameras';
      }
      run.queue = run.queue.filter(q => !['camera', 'network'].includes(q.kind));
    }
    walkAsk(run);
    return run;
  }
  function walkOn(run, t) {
    // A chart: black, lit, the chart, each once the page has said it shows the one before. At a camera's
    // stop that is all (the next question follows); the network camera's, from one spot, ends with the fit.
    if (run.chart) {
      const c = run.chart, at = run.queue[0];
      if (run.answered < c.asked || t < c.nextAt) return;
      if (c.i < CAL_STEPS.length) { const [show, said] = CAL_STEPS[c.i++]; run.step++; c.asked = run.step; c.nextAt = t + 1.5; Object.assign(run, { show, said }); return; }
      run.chart = null; run.show = null; run.charted = true;
      if (at.kind === 'camera') { at.chart = false; if (at.sound && at.again) walkAsk(run); else { run.queue.shift(); walkAsk(run); } return; }
      run.result.colour = walkFitted(); run.queue.shift(); walkAsk(run);
      return;
    }
    // What was being measured has been: its result, and the next question.
    if (!run.until || t < run.until) return;
    const done = run.queue[0]; run.until = null;
    if (done.kind === 'beacon') {
      // The beacon's run is over: each camera due that saw it has its lip sync set from it, surely, and is not walked
      // to (one with a network camera beside it is still gone to, for that camera's timing).
      const stops = run.queue.filter(q => q.kind === 'camera'), settled = stops.filter(q => q.sound && !q.fails), left = stops.filter(q => q.sound && q.fails);
      S.beaconSetAt = t; S.beaconRests = { ...(S.beaconRests || {}) };
      for (const q of settled) {
        const set = -q.late - 70;
        S.beaconRests[q.name] = { set_ms: set, lip_ms: set, unsure_ms: 20, sure: true, rests_on: ['the beacon’s own part as measured', 'its distance from the beacon, by the room map', 'OBS’s own part 70 ms, another camera’s'] };
        S.calibrated = { ...(S.calibrated || {}), [q.id]: set }; q.sound = false;
      }
      const keep = run.queue.filter(q => q.kind !== 'camera' || q.sound || q.timing), walked = keep.filter(q => q.kind === 'camera');
      walked.forEach((q, i) => { q.n = i + 1; q.of = walked.length; });
      run.result.visited = walked.map(q => q.name);
      // The network cameras with no phone beside them, timed by its light in the same run: not timed again by the flashes.
      const apart = standing()?.timing ? run.queue.find(q => q.kind === 'network') : null;
      if (apart) {
        const against = (cams()?.cameras || []).filter(c => c.kind !== 'network').slice(0, 2).map(c => c.name);
        S.netTimed = { at: t, by: 'beacon', cameras: Object.fromEntries(apart.cameras.map(c => [c.id, { name: c.name, own_ms: 310, held_ms: 590, from_ms: 600, against, likeness: 0.84 }])) };
      }
      run.result.beacon = { beacon: done.name, settled: settled.map(q => q.name), left: Object.fromEntries(left.map(q => [q.name, 'the beacon did not read it (it saw too little of the beacon’s screen)'])),
        timed: apart ? apart.cameras.map(c => c.name) : [], untimed: {}, cannot: null, again: false };
      const said = (settled.length ? `The beacon settled ${settled.map(q => q.name).join(' and ')}: not walked to. ` : 'The beacon settled no camera. ')
        + (left.length ? `Still to walk to: ${left.map(q => `${q.name}, ${run.result.beacon.left[q.name]}`).join('; ')}.` : 'No camera’s lip sync is left to walk to.')
        + (apart ? ` It timed ${apart.cameras.map(c => c.name).join(' and ')} against the phones by its light, too.` : '');
      run.queue = [{ kind: 'beacon-done', said }, ...keep.slice(1).filter(q => q !== apart)];
      if (run.kind === 'beacon') {
        // From the stage beacon alone: nobody is walked anywhere; what it could not do is left for the check on a phone.
        for (const q of run.queue) {
          if (q.kind === 'camera' && q.sound) run.result.left[`${q.name}: lip sync`] = run.result.beacon.left[q.name] || 'the stage beacon did not settle it';
          if (q.kind === 'network') for (const c of q.cameras) run.result.left[`${c.name}: timing`] = 'the stage beacon’s runs do not time the network cameras';
        }
        run.result.visited = [];
        run.queue = run.queue.filter(q => !['beacon-done', 'camera', 'network'].includes(q.kind));
      }
    } else if (done.kind === 'camera') {
      if (done.timing) {
        // The camera beside it, timed by the same flashes.
        const against = [done.name];
        run.result.timing = { phones: against, cameras: Object.fromEntries(done.partners.map(c => [c.id, { name: c.name, own_ms: 310, held_ms: 590, from_ms: 600, against, pairs: 13, spread_ms: 8.5 }])) };
        S.netTimed = { at: t, cameras: run.result.timing.cameras }; done.timing = false;
      }
      if (!done.sound) { /* timed alone: its lip sync is as measured */ }
      else if (done.fails && !done.tried) {
        const why = 'saw 0 flashes (hold the sync page where the camera sees it)';
        run.result.cameras[done.id] = { name: done.name, why }; done.again = `${done.name} was not measured: ${why}`; done.tried = true;
        S.calibration = { at: t, mixed: false, programme: { why, camera: done.name }, cameras: { ...(S.calibration?.cameras || {}), [done.name]: { why, flashes: 0, beeps: 9 } } };
      } else {
        const found = { offset_ms: done.late + 70, pairs: 9, spread_ms: 6.5, set_ms: -done.late - 70 };
        run.result.cameras[done.id] = { name: done.name, ...found }; done.sound = false; done.again = null;
        S.calibrated = { ...(S.calibrated || {}), [done.id]: found.set_ms };
        S.calibration = { at: t, mixed: false, programme: { offset_ms: found.offset_ms, pairs: 9, spread_ms: 6.5, camera: done.name }, cameras: { ...(S.calibration?.cameras || {}), [done.name]: found } };
      }
      // The chart next, at the same stop, whether or not the flashes were measured; then the next question.
      if (done.chart) { run.chart = { i: 0, asked: 0, nextAt: t + 0.5 }; run.said = 'Finding the phone'; return; }
      if (!done.again) run.queue.shift();
    } else if (done.kind === 'network') {
      const phones = (cams()?.cameras || []).filter(c => c.kind !== 'network').slice(0, 2).map(c => c.name);
      run.result.timing = { phones, cameras: Object.fromEntries(done.cameras.map(c => [c.id, { name: c.name, own_ms: 310, held_ms: 590, from_ms: 600, against: phones, pairs: 13, spread_ms: 8.5 }])) };
      S.netTimed = { at: t, cameras: run.result.timing.cameras }; run.queue.shift();
    } else if (done.kind === 'mix' && done.byBeacon) {
      // The beacon's run for the mix alone is over (a 'mix' run, as the Stage beacon card's): set or checked ends the
      // check; read and not set over what is kept, or not to be made after all, is said and asked again.
      const lit = beaconRead().beacons.find(b => b.online && b.open), leader = mixLeader(), cannot = !lit ? 'the stage beacon went away' : mixCannot(true);
      const flashes = `go back to ${done.leader} and hold the phone in front of it`;
      done.byBeacon = false; done.tried = true;
      if (cannot) {
        done.found = { by: 'beacon', why: cannot };
        done.again = `The stage beacon did not time the mix: ${cannot}. ` + (run.kind === 'beacon' ? 'Try again, or go on: the check on a phone has the flashes for it.' : `Try again, use the flashes (${flashes}), or go on.`);
      } else {
        const stream = Math.round(((S.answers['/api/beacon']?.last?.cameras?.[leader.name]?.own_ms ?? BEACON_HEARD[leader.name] ?? 40) + (Math.random() - 0.5) * 8) * 10) / 10;
        const made = mixRead(lit, stream, t);
        S.beaconRun = { at: t - 5, by: `${run.by_name} (${run.kind === 'beacon' ? 'Do what is due from the stage beacon' : 'Pre-show calibration check'})`, beacon: lit.name, state: 'done', purpose: 'mix', camera: null, ended: t, beacon_said: null,
          cameras: { [leader.name]: { own_ms: stream, likeness: 0.86, cells: 9, clear_db: 27.5 } }, mix: made };
        if (made.state !== 'left') { run.result.mix = { trim_ms: made.trim_ms, by: 'beacon', off_ms: made.off_ms, state: made.state }; run.queue.shift(); }
        else {
          done.found = { by: 'beacon', state: 'left', trim_ms: made.trim_ms, off_ms: made.off_ms, why: made.why };
          done.again = `The stage beacon read the mix ${Math.abs(made.off_ms)} ms ${made.off_ms >= 0 ? 'late' : 'early'} against ${done.leader}’s picture, and set nothing: ${made.why}. `
            + (run.kind === 'beacon' ? 'Try again, or go on: the check on a phone has the flashes for it.' : `Use the flashes (${flashes}), or go on.`);
        }
      }
      // From the stage beacon alone nothing is asked again: tried twice, then left for the check on a phone.
      if (run.kind === 'beacon' && done.again && done.tries >= 2) { run.result.mix = done.found; run.result.left['Programme mix: timing'] = done.found.why; run.queue.shift(); }
    } else if (done.kind === 'mix' && !done.flashed) { /* the mix waited for, and steady now: asked next */
    } else if (done.kind === 'mix') {
      // With the flashes at the leading camera (Manager.calibrate_sync, mix_only): 81 ms early on its usual timing in the
      // demo, and where it was already measured here, a couple of milliseconds from that.
      const was = S.mixTrim?.trim_ms ?? MIX_USUAL, offset = S.mixTrim ? -2 : -81, trim = was - offset;
      run.result.mix = { trim_ms: trim }; run.queue.shift();
      S.mixTrim = { at: t, by: 'flash', leader: S.programmeSound?.camera || null, off_ms: offset, wait_ms: MIX_WAIT_MS, leader_stream_ms: null, trim_ms: trim };
      S.calibration = { ...(S.calibration || { cameras: {} }), at: t, mixed: true, programme: { offset_ms: offset, pairs: 8, spread_ms: 3, mix_trim_ms: trim } };
    }
    walkAsk(run);
  }
  function walkChoose(body) {
    const run = S.calRun;
    if (!run || run.id !== body.run) return answer({ detail: 'Not your calibration' }, 409);
    if (run.state !== 'running' || !run.ask || run.ask.step !== body.step) return answer({ detail: 'That question is no longer being asked' }, 409);
    const asked = run.queue[0], choice = body.choice; run.answered = body.step; run.ask = null;
    if (asked.kind === 'sound') {
      run.queue.shift();
      const camera = choice && asked.cameras.find(c => c.id === choice.camera);
      if (camera && ['muted', 'aligned', 'mixed'].includes(choice.others)) {
        S.programmeSound = { camera: camera.id, others: choice.others }; run.result.sound = { camera: camera.name, others: choice.others };
        if (choice.others === 'mixed') queueMix(run, camera.name);
      } else run.result.sound = { kept: true, others: S.programmeSound?.others || 'aligned' };
      walkAsk(run);
    } else if (asked.kind === 'colour') {
      // Matched by the scene: each camera but the first phone is shown beside it, to keep or leave.
      run.queue.shift();
      const list = (cams()?.cameras || []).filter(c => c.id && !c.telemetry?.beacon?.on), reference = list.find(c => c.kind !== 'network') || list[0];
      if (choice === 'go') {
        run.result.colour = { by: 'scene', reference: reference.name, in_obs: false, cameras: { [reference.id]: { name: reference.name } } };
        run.queue.unshift(...list.filter(c => c !== reference).map(c => ({ kind: 'keep', id: c.id, name: c.name, reference: reference.name })));
      } else run.result.colour = { skipped: true };
      walkAsk(run);
    } else if (asked.kind === 'keep') {
      run.queue.shift();
      const fit = { before: { mean: 11.2, max: 17.5 }, after: { mean: 3.4, max: 6.9 } };
      run.result.colour.cameras[asked.id] = choice === 'keep' ? { name: asked.name, delta_e: fit, kept: true } : { name: asked.name, delta_e: fit, problem: 'left as it was' };
      if (choice === 'keep') { run.result.colour.in_obs = true; S.colourAt = now(); }
      walkAsk(run);
    } else if (asked.kind === 'beacon') {
      if (choice === 'go') Object.assign(run, { show: null, until: now() + 5, said: `The stage beacon (${asked.name}) is measuring every camera from where it stands: about 30 seconds. Nothing to hold up` });
      else { run.result.beacon = { skipped: true }; run.queue.shift(); walkAsk(run); }
    } else if (asked.kind === 'beacon-done') {
      run.queue.shift(); walkAsk(run);
    } else if (asked.kind === 'mix' && choice === 'beacon' && asked.beacon) {
      // The mix's timing from the stage beacon (a 'mix' run of it): about 40 seconds on an installation, five here.
      asked.byBeacon = true;
      Object.assign(run, { show: null, until: now() + 5, said: `The stage beacon (${asked.beacon}) is timing the programme mix from where it stands: ${asked.leader} is on air and OBS is recording, about 40 seconds. Nothing to hold up` });
    } else if (choice === 'go' && asked.kind === 'camera' && !asked.sound && !asked.timing) {
      run.chart = { i: 0, asked: 0, nextAt: now() + 0.5 }; run.said = 'Finding the phone';            // its lip sync is as measured: the chart alone
    } else if (choice === 'go') {
      if (asked.kind === 'mix') asked.flashed = true;
      Object.assign(run, { show: asked.kind === 'network' || (asked.kind === 'camera' && !asked.sound) ? 'flash-silent' : 'flash', until: now() + 5,
        said: asked.kind === 'camera' && !asked.sound ? `Timing ${asked.with} against the phones by the flashes both see. No beeps for this one. Hold still, about 20 seconds`
        : asked.kind === 'camera' ? `Measuring ${asked.name}: its picture is on air and its own microphone is the only one open. Hold still, about 15 seconds${asked.timing ? `; ${asked.with} is timed by the same flashes` : ''}`
        : asked.kind === 'network' ? `Timing ${asked.names} against the phones by the flashes both see. No beeps for this one. Hold still, about 20 seconds` : 'Measuring the programme mix against the picture. Hold still, about 15 seconds' });
    } else {
      if (asked.kind === 'camera') run.result.cameras[asked.id] = run.result.cameras[asked.id] || { name: asked.name, skipped: true };
      else if (asked.kind === 'network') run.result.timing = { skipped: true }; else run.result.mix = asked.found || { skipped: true };      // what the beacon made of the mix, when it was tried and set nothing
      run.queue.shift(); walkAsk(run);
    }
    save(); return answer(calibrateRead());
  }
  function calibrateSync() {
    // Calibrate sync (avsync.py), as the manager answers: in the demo the first three cameras saw the flashes.
    const list = (cams()?.cameras || []).filter(c => c.id), found = {}, set = {};
    list.forEach((c, i) => {
      // Each camera's stream, plus OBS's own 70 ms on the way to the programme (avsync.settings).
      const late = [15, 60, 25][i];
      if (late == null) found[c.name] = { why: 'saw 0 flashes (hold the sync page where the camera sees it)', flashes: 0, beeps: 9 };
      else { found[c.name] = { offset_ms: late, pairs: 9, spread_ms: 6.5, set_ms: -late - 70 }; set[c.id] = -late - 70; }
    });
    S.calibrated = set; S.calibration = { at: Date.now() / 1000, cameras: found, programme: { offset_ms: 85, pairs: 8, spread_ms: 9, alone: true, camera: list[0]?.name }, mixed: S.programmeSound?.others === 'mixed' };
    // With the programme mix on air it is recorded once more as it is, and the mix's own timing set from that (Manager.mix_timed).
    // With the mixing desk wholly on air it is the desk's own timing that is set (Manager.desk_timed), the mix's kept for fail-over.
    if (deskOnAir()) { const was = S.deskTrim?.trim_ms ?? 0, offset = S.deskTrim ? 1 : 23; S.deskTrim = { at: now(), by: 'flash', leader: S.programmeSound.camera, off_ms: offset, clock_ms: 0.8, lip_sync_ms: S.calibrated?.[S.programmeSound.camera] ?? (S.lipSync || 0), arrival_ms: null, trim_ms: was - offset, stale: [] }; S.calibration.programme.desk_trim_ms = was - offset; }
    else if (mixLeader()) { const was = S.mixTrim?.trim_ms ?? MIX_USUAL, offset = S.mixTrim ? -2 : -81; S.mixTrim = { at: now(), by: 'flash', leader: S.programmeSound.camera, off_ms: offset, wait_ms: MIX_WAIT_MS, leader_stream_ms: null, trim_ms: was - offset }; }
    return S.calibration;
  }
  // Before the show (preshow.py), as the manager reports it, from what the demo has been asked to do: lip sync as
  // Calibrate sound last left each camera, the programme measured since Programme sound was changed, the mix's
  // timing, each network camera timed (the calibrate page's timing run) and its input volume, the relay, and the
  // connections (in the demo the last phone dropped once, a quarter of an hour ago).
  // The colour chart standing by the beacon (chartwatch.py), as the demonstration manager read it when the demo was
  // recorded (every camera but the crowd's sees it, drawn into its pictures), with what has been done here since: read
  // again, matched again (each camera near its reference after), its settings changed.
  function chartState() { return S.chart || (S.chart = { settings: {}, after: {}, forgotten: {}, matched: null, lastAt: null, why: null }); }
  function chartRead() {
    const base = S.answers['/api/colour']?.chart || { on: true, auto: true, minutes: 10, reference: null, busy: false, doing: null, last: null, matched: null, target: 'camera', thresholds: { drift_de: 2, floor_de: 3 } };
    const c = chartState(), set = c.settings;
    let last = base.last ? { ...base.last, cameras: { ...base.last.cameras } } : null;
    if (last) {
      if (c.lastAt) Object.assign(last, { at: c.lastAt, why: c.why || last.why });
      for (const [id, e] of Object.entries(last.cameras)) {
        const after = c.after[id], gone = c.forgotten[id];
        if (after) last.cameras[id] = { ...e, delta_e: { ...e.delta_e, mean: after.mean, max: after.max }, matched_after: after.mean, words: 'alike in light and tint', light: 0.02, red: 0.01, blue: -0.02, due: [false, `ΔE ${after.mean} from the reference, within ${Math.max(3, after.mean + 2).toFixed(1)}`] };
        if (gone && c.lastAt && e.found) last.cameras[id] = { ...last.cameras[id], how: 'looked for' };
      }
    }
    return { ...base, on: set.on ?? base.on, auto: set.auto ?? base.auto, minutes: set.minutes ?? base.minutes, reference: 'reference' in set ? set.reference : base.reference, busy: false, doing: null,
      last, matched: c.matched || base.matched };
  }
  function colourRead() {
    const kept = S.answers['/api/colour'] || { cameras: [], job: null, filter: 'Camera colour match' };
    return { ...kept, cameras: kept.cameras.map(c => ({ ...c, left_out: (S.leftOut || {})[c.id] || null })), chart: chartRead(), ...setupsRead(kept) };
  }
  // Lighting setups (lightsetups.py): as recorded, with what has been made, switched, renamed and deleted here since.
  // The demonstration's light never changes, so nothing warns.
  function setupsState(kept) {
    if (!S.setups) {
      const recorded = (kept || S.answers['/api/colour'] || {}).setups || [];
      S.setups = { list: recorded.map(s => ({ ...s, cameras: s.cameras.map(c => ({ ...c })) })), limits: (kept?.light || S.answers['/api/colour']?.light || {}).limits || { stops: 1, warmth: 0.3, seconds: 180 } };
    }
    return S.setups;
  }
  function setupsRead(kept) {
    const s = setupsState(kept);
    return { setups: [...s.list].sort((a, b) => (b.in_use - a.in_use) || ((b.used || 0) - (a.used || 0))), light: { latest: null, warning: null, limits: s.limits } };
  }
  function setupUse(name) {
    const s = setupsState(), setup = s.list.find(x => x.name === name);
    if (!setup) return null;
    for (const x of s.list) x.in_use = x === setup;
    setup.used = now();
    return Object.fromEntries(setup.cameras.map(c => [c.id, c.lut ? { lut: c.lut, lens: c.lens, when: c.when } : { none: c.reference ? 'the camera the others were matched to: no LUT needed' : 'no LUT in this setup: it shows its own colours' }]));
  }
  // What Before the show makes of it (preshow.chart).
  function chartItems(item, clock) {
    const chart = chartRead(), last = chart.last;
    if (!chart.on || !last || !Object.values(last.cameras).some(e => e.found)) return [];
    const when = clock(last.at), ref = last.reference?.name;
    return Object.values(last.cameras).sort((a, b) => a.slot - b.slot).map(e => {
      const id = `colour-chart:${e.id}`, label = `${e.name}: on the chart by the beacon`;
      if (!e.found) return item(id, label, 'idle', `Does not see the chart by the beacon (${e.problem || 'not found'}), read at ${when}.`);
      if (e.trouble) return item(id, label, 'todo', `Its picture of the chart cannot be read, at ${when}: ${e.trouble}. Nothing is compared or matched on it until it can.`, 'Clear what is in front of the chart by the beacon (a cable, glare on it), then Read the chart now on the Colour page', '/colour');
      if (e.reference) return item(id, label, 'ready', `The camera the others are matched to on the chart, read at ${when}.`);
      if (!e.delta_e) return item(id, label, 'unknown', `Not compared at ${when}: ${e.against || 'the reference camera’s chart was not read'}.`, 'Clear what is in front of the chart by the beacon (a cable, glare on it), then Read the chart now on the Colour page', '/colour');
      const said = `ΔE ${e.delta_e.mean} from ${ref} on the chart at ${when} (worst ${e.delta_e.max}, ${e.delta_e.worst}); ${e.words}`;
      return e.due?.[0] ? item(id, label, 'todo', `${said}: drifted (${e.due[1]}).${chart.auto ? ' It is matched again by itself while it is off programme.' : ''}`, 'Match it again on the chart, on the Colour page (it is never changed while on programme)', '/colour')
        : item(id, label, 'ready', `${said}.${e.matched_after != null ? ` Its match left it at ${e.matched_after}.` : ''}`);
    });
  }
  // How OBS stands (obsapp.ObsApp.state), as the demonstration manager recorded it: open, answering and drawing, here
  // always (never 'frozen': the stand-in OBS's count of frames drawn goes on rising).
  function obsRead() {
    return { state: 'answering', said: 'OBS is open and answering the manager', why: null, since: null, version: null, starting: false, can_start: false, cannot_start: null, last: null, frozen: null,
      ...(cams()?.obs || {}), looked: now() };
  }
  function preshowRead() {
    calibrateRead();                                    // a run that has just finished counts at once
    const t = now(), clock = at => new Date(at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    const all = (cams()?.cameras || []).filter(c => c.id), phones = all.filter(c => c.kind !== 'network'), network = all.filter(c => c.kind === 'network');
    const sound = programmeSound(), mixed = sound.others === 'mixed', cal = S.calibration, began = S.preshowBegan || (S.preshowBegan = t - 2400);
    const item = (id, label, state, detail, action, href) => ({ id, label, state, detail, action: state === 'todo' || state === 'unknown' ? action || null : null, href: (state === 'todo' || state === 'unknown') && action ? href || null : null, measure: null, start: false });
    const flash = 'Calibrate sound from the calibrate page on a phone, held where this camera sees it', flashAll = 'Calibrate sound from the calibrate page on a phone, held where the cameras see it';
    const byFlash = 'Time the network cameras from the calibrate page on a phone, held where this camera and a phone camera both see it', lit = standing();
    const timeIt = lit?.timing ? `Time the network cameras now, on the Stage beacon card here (${lit.name}): by its light as OBS shows it from this camera and from a phone, with nobody on stage (the Pre-show calibration check on a phone offers the same first). Where this camera does not see the beacon: t${byFlash.slice(1)}` : byFlash;
    const itself = 'Talk or play something near this camera while OBS is neither recording nor streaming: the manager measures it by itself, from the room’s sound, within a few minutes. '
      + 'Or measure it now with the button here, or with the flashes: calibrate sound from the calibrate page on a phone, held where this camera sees it';
    const lips = phones.map(c => {
      const mine = sound.cameras.find(x => x.id === c.id) || {}, read = cal?.cameras?.[c.name];
      if (!mine.in_programme) return item(`lip-sync:${c.id}`, `${c.name}: lip sync`, 'idle', `Not heard as Programme sound is set (${mine.why}), so its lip sync does not matter now.`);
      // Measured from the room's sound (lipsync.py: the page's button, or the manager by itself): said so, and ready.
      const heard = S.soundMeasured?.[c.id];
      // Set from the stage beacon since (Set lip sync from the beacon): said as that, ready when the beacon is sure of
      // it, and due with what it rests on when it is not (preshow.lip_sync, Manager.lip_sync_facts).
      const made = S.beaconRests?.[c.name], madeAt = S.beaconSetAt || 0;
      if (made && (read?.set_ms == null || madeAt >= cal.at) && !(heard && heard.at > madeAt)) {
        if (made.sure) return item(`lip-sync:${c.id}`, `${c.name}: lip sync`, 'ready', `${made.set_ms} ms, set from the stage beacon at ${clock(madeAt)} (to within about ${made.unsure_ms} ms), and its stream has run since ${clock(began)}.`);
        return { ...item(`lip-sync:${c.id}`, `${c.name}: lip sync`, 'todo', `${made.set_ms} ms, set from the stage beacon at ${clock(madeAt)}, and its stream has run since ${clock(began)}. But it needs measuring again: set from the stage beacon, to within about ${made.unsure_ms} ms: ${made.rests_on.join('; ')}.`, itself), measure: c.id };
      }
      if (heard && (!cal || heard.at >= cal.at || read?.set_ms == null)) return item(`lip-sync:${c.id}`, `${c.name}: lip sync`, 'ready', `${heard.set_ms} ms, measured at ${clock(heard.at)} from the room’s sound (sure ${heard.certainty}), and its stream has run since ${clock(began)}.`);
      if (read?.set_ms != null) return item(`lip-sync:${c.id}`, `${c.name}: lip sync`, 'ready', `${read.set_ms} ms, measured at ${clock(cal.at)} (${read.pairs} flashes, ±${read.spread_ms} ms), and its stream has run since ${clock(began)}.`);
      return { ...item(`lip-sync:${c.id}`, `${c.name}: lip sync`, 'todo', `${read?.why ? `Not measured: the last reading, at ${clock(cal.at)}, failed: ${read.why}. ` : 'Not measured. '}It is on every camera's lip sync (${S.lipSync || 0} ms).`, itself), measure: c.id };
    });
    const what = !sound.camera ? 'every camera, each with its own picture' : mixed ? `the programme mix, led by ${all.find(c => c.id === sound.camera)?.name}` : all.find(c => c.id === sound.camera)?.name;
    // The programme as last measured: by the flashes (S.calibration), or by the stage beacon's reading of the mix since
    // (S.mixMeasured: set from it, or left as it was, the timing kept being as good as right).
    const byBeacon = S.mixMeasured && S.mixMeasured.at > (cal?.at || 0) ? S.mixMeasured : null, measuredAt = byBeacon ? byBeacon.at : cal?.at;
    const programme = [measuredAt == null ? item('programme', 'Programme sound against the picture', 'todo', `Programme sound is ${what}. It has not been measured against the picture in the last day (or since measurements were forgotten).`, flashAll)
      : S.soundChangedAt >= measuredAt ? item('programme', 'Programme sound against the picture', 'todo', `Programme sound was changed at ${clock(S.soundChangedAt)} (now ${what}), after the programme was last measured, at ${clock(measuredAt)}: what was measured was the sound as it was then.`, flashAll)
      : byBeacon ? item('programme', 'Programme sound against the picture', 'ready', `Programme sound is ${what}. Measured at ${clock(measuredAt)} from the stage beacon: it was ${byBeacon.offset_ms} ms off the picture, ${byBeacon.checked ? "within what that reading can tell, and the mix's timing was left as it was" : 'and the mix’s timing was set from that'}. Programme sound has not been changed since.`)
      : item('programme', 'Programme sound against the picture', 'ready', `Programme sound is ${what}. Measured at ${clock(cal.at)}: it was ${cal.programme.offset_ms} ms off the picture, and ${cal.mixed ? 'the mix’s timing' : 'each camera’s lip sync'} was set from that. Programme sound has not been changed since.`)];
    if (mixed) {
      programme.push(item('mix-on-air', 'Programme mix: in the programme', 'ready', 'OBS is playing the mix, and it is in the programme.'));
      // The mix's own timing, from what it rests on (preshow.mix_trim and mix_action): ready when measured here, by the
      // flashes or surely by the beacon, and nothing begun anew since; else what to do, the beacon's card first when
      // one stands ready and a reading from it would be sure.
      const facts = beaconRead().mix, kept = facts.kept, trim = facts.trim_ms, read = facts.last || {}, at = kept?.at || 0, checked = kept?.checked_at || 0, later = (read.at || 0) > Math.max(at, checked);
      const mixByFlash = `${flashAll}, with the mix on air: it sets the mix’s timing`, unsure = lit?.name === facts.beacon ? lit.mix?.cannot : null;
      const mixAction = !facts.beacon ? mixByFlash : facts.cannot ? `${mixByFlash} (the stage beacon, ${facts.beacon}, cannot time it just now: ${facts.cannot})`
        : unsure ? `${mixByFlash}. Set the mix’s timing from the beacon, on the Stage beacon card here (${facts.beacon}), gives it one too, but not a sure one: ${unsure}`
        : `Set the mix’s timing from the beacon, on the Stage beacon card here (${facts.beacon}): ${facts.leader} is put on air and OBS records the programme for about half a minute, with nobody on stage (the Pre-show calibration check on a phone offers the same as its last step). Or c${mixByFlash.slice(1)}`;
      const tried = later && read.why && !read.state ? ` The stage beacon’s last run, at ${clock(read.at)}, did not time it: ${read.why}.` : '';
      const how = !kept ? '' : (kept.by === 'beacon' ? `set from the stage beacon at ${clock(at)}${kept.unsure_ms && kept.sure !== false ? ` (to within about ${kept.unsure_ms} ms)` : ''}` : `as Calibrate sound measured it here with the flashes at ${clock(at)}`)
        + (checked > at ? `, and checked by the stage beacon at ${clock(checked)}` : '');
      const heard = later && read.state === 'left' ? `the stage beacon’s reading at ${clock(read.at)} had the mix ${Math.abs(read.gap_ms)} ms ${read.gap_ms >= 0 ? 'late' : 'early'} against ${facts.leader}’s picture, to within about ${read.unsure_ms} ms, and set nothing: ${read.why}.` : null;
      programme.push(!kept ? item('mix-trim', 'Programme mix: its timing', 'todo', `On its usual timing (${trim} ms), not measured here: as it was measured once, on other cameras. Voices can be off the mouths by a few hundred milliseconds.${tried}`, mixAction)
        : kept.stale.length ? item('mix-trim', 'Programme mix: its timing', 'todo', `Stale: ${trim} ms, ${how}, but ${kept.stale.join('; ')}. Nothing measured says it still holds.${tried}`, mixAction)
        : kept.by === 'beacon' && kept.sure === false ? item('mix-trim', 'Programme mix: its timing', 'todo', `${trim} ms, ${how}, but only to within about ${kept.unsure_ms} ms: it rests on ${kept.rests_on.join('; ')}.${tried}`, mixAction)
        : heard && Math.abs(read.gap_ms) > read.unsure_ms + SURE_MS ? item('mix-trim', 'Programme mix: its timing', 'todo', `${trim} ms, ${how}. But ${heard}`, mixAction)
        : item('mix-trim', 'Programme mix: its timing', 'ready', `${trim} ms, ${how}. Nothing it rests on has begun anew since.${heard ? ` ${heard[0].toUpperCase()}${heard.slice(1)}` : ''}`));
    }
    // The mixing desk leading (preshow.desk): on air, and its own timing measured with it on air.
    const desk = sound.desk;
    if (desk) {
      const on = desk.on_air || {};
      programme.push(on.on_air ? item('desk-on-air', 'Mixing desk: on air', 'ready', 'The desk leads the programme’s sound and is on air.')
        : item('desk-on-air', 'Mixing desk: on air', 'todo', `The desk leads the programme’s sound but is off air: ${on.why}. The cameras’ sound is on air meanwhile.`, 'See Programme sound on the Sound page, which says why', '/sound#programme'));
      programme.push(desk.measured ? item('desk-timing', 'Mixing desk: its timing', 'ready', `Measured with the desk on air (the flashes, at ${clock(desk.measured.at)}): trim ${desk.measured.trim_ms} ms.`)
        : item('desk-timing', 'Mixing desk: its timing', 'todo', 'The desk’s timing is never measured with the desk on air: it is placed by the clocks alone, and the audio node’s clock may be tens of milliseconds from this computer’s.',
          `${flashAll}, with the desk on air and a desk microphone hearing the beeps (or the stage beacon heard by one)`));
    }
    const timed = S.netTimed ? { ended: S.netTimed.at, result: S.netTimed } : null;
    const net = network.flatMap(c => {
      const found = timed?.result?.cameras?.[c.id], input = sound.inputs.find(x => x.id === c.id), rows = [];
      rows.push(found && !found.why ? item(`timed:${c.id}`, `${c.name}: timed against a phone`, 'ready', `Timed at ${clock(timed.ended)} by ${S.netTimed.by === 'beacon' ? "the stage beacon's light" : "the calibrate page's flashes"} against ${found.against[0]}: ${found.own_ms} ms late by itself, and held to match.`)
        : item(`timed:${c.id}`, `${c.name}: timed against a phone`, 'todo', found?.why ? `Not timed: ${found.why}.` : 'Not timed: too little happening in both pictures. It is held by 600 ms, as last set.', timeIt));
      if (soundless(c) && c.id === sound.camera) rows.push(item(`sound:${c.id}`, `${c.name}: its sound`, 'todo', 'Programme sound is set to come from it, and it sends no sound in its stream over SRT: its source in OBS is silent.', 'Choose a phone camera for Programme sound', '/sound#programme'));
      if (input) rows.push(input.volume <= 15 ? item(`input:${c.id}`, `${c.name}: input volume`, 'todo', `${input.volume} of ${input.most}: low enough to be close to silent.`, 'Set its input volume (Sound › Programme sound)', '/sound#programme')
        : item(`input:${c.id}`, `${c.name}: input volume`, 'ready', `${input.volume} of ${input.most}${input.guard ? ', guarded (loudest lately -11.4 dB).' : ', not guarded.'}`));
      if (mixed) {
        const heard = sound.mix.cameras[c.name];
        rows.push(c.id === sound.camera ? item(`mix:${c.id}`, `${c.name}: in the programme mix`, 'ready', 'It is the camera Programme sound comes from.')
          : heard && !heard.in_mix ? item(`mix:${c.id}`, `${c.name}: in the programme mix`, 'idle', 'Left out of the mix, as set on the Sound page.')
          : item(`mix:${c.id}`, `${c.name}: in the programme mix`, 'ready', `In the mix, ${Math.abs(heard?.behind_ms ?? 0)} ms ${(heard?.behind_ms ?? 0) >= 0 ? 'behind' : 'ahead of'} the leading camera and kept there.`));
      }
      return rows;
    });
    // Colour match (preshow.colour, netcolour.py): the cameras as the demonstration manager matched them to the first,
    // or as a colour run from the calibrate page here last did; the network camera with its own white balance held and
    // trimmed; the crowd camera, which faces the other way and never sees the chart, not matched.
    const matchedAt = S.colourAt || began - 600, lead = phones[0];
    const apart = S.leftOut || {}, day = at => new Date(at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    const colour = all.length < 2 || !lead ? [] : all.map(c => apart[c.id] ? item(`colour:${c.id}`, `${c.name}: colour`, 'idle', `Left out of colour matching: its view is its own (by ${apart[c.id].by}, ${day(apart[c.id].at)}). It keeps its own colours. Put it back on the Colour page.`)
      : c === lead ? item(`colour:${c.id}`, `${c.name}: colour`, 'ready', `The camera the others are matched to, since ${clock(matchedAt)}. Its white balance and exposure are as they were then.`)
      : c.name === 'Crowd' ? item(`colour:${c.id}`, `${c.name}: colour`, 'todo', 'Not matched on the lens it uses now.', 'Calibrate colour from the calibrate page on a phone, held still where every camera sees it')
      : item(`colour:${c.id}`, `${c.name}: colour`, 'ready', `Matched to ${lead.name} at ${clock(matchedAt)} (ΔE ${[2.4, 3.1, 2.8, 3.6][c.slot % 4]} after, worst ${[5.2, 6.4, 5.9, 7.1][c.slot % 4]}), and its LUT is in OBS.${c.kind === 'network' ? ' Its own settings: 5600 K (red −2, blue +2), exposure automatic +1.' : ''} Its white balance and exposure are as they were then.`));
    const version = cams()?.manager_version || 'this release', dropped = phones.length > 2 ? phones[phones.length - 1] : null;
    const links = all.map(c => c === dropped ? item(`connection:${c.id}`, `${c.name}: connection`, 'todo', `Dropped its connection 1 time in the last hour, last at ${clock(began + 1500)}. The reason reported: the camera Wi-Fi was lost for 6 s.`, 'See its card on Cameras: its Wi-Fi, its heat and its battery', '/cameras')
      : item(`connection:${c.id}`, `${c.name}: connection`, 'ready', c.kind === 'network' ? 'Showing a picture, without a break in the last hour.' : 'Connected, with no drop in the last hour.'));
    // OBS itself, first (preshow.obs_app, obsapp.py): the demonstration's OBS is always open and answering.
    const obs = obsRead();
    const groups = [{ id: 'obs', title: 'OBS', items: [item('obs', 'OBS on this computer', 'ready', `Open, and answering the manager${obs.version ? ` (OBS ${obs.version})` : ''}.`)], empty: null },
      // What else this computer is doing (preshow.computer, otherload.py): the demonstration's computer runs the show and
      // little else, and nobody else is logged in on it.
      { id: 'computer', title: 'This computer', items: [item('other-programs', 'Programs that are not the show’s', 'ready',
        'Using 0.5 of this computer’s 18 processor cores. The show’s own programs (OBS, the manager, the camera relay, the model) are using 3.4, the system 0.6.')], empty: null },
      { id: 'lip-sync', title: 'Lip sync, camera by camera', items: lips, empty: null }, { id: 'programme', title: 'Programme sound', items: programme, empty: null },
      ...(net.length ? [{ id: 'network', title: 'Network cameras', items: net, empty: null }] : []),
      ...(colour.length || chartItems(item, clock).length ? [{ id: 'colour', title: 'Colour match', items: [...colour, ...chartItems(item, clock)], empty: null }] : []),
      { id: 'relay', title: 'Camera relay', items: [item('relay', 'Camera relay: same release as the manager', 'ready', `Both are on ${version}.`)], empty: null },
      // Each phone's battery (preshow.power, rundown.py): the demonstration's phones sit on chargers that keep up, and
      // say what those offer (charger.py).
      ...(phones.some(c => c.online && c.telemetry?.battery_percent != null) ? [{ id: 'power', title: 'Power: each phone’s battery', empty: null, items: phones.filter(c => c.online && c.telemetry?.battery_percent != null).map(c =>
        c.telemetry.battery_charging === false ? item(`power:${c.id}`, `${c.name}: power`, 'todo', `On battery at ${c.telemetry.battery_percent}%: not on power.`, 'Plug it into its charger', '/cameras')
          : item(`power:${c.id}`, `${c.name}: power`, 'ready', c.telemetry.streaming ? `On its charger at ${c.telemetry.battery_percent}%, and keeping its level while it streams.`
            : c.telemetry.charger_max_w != null ? `On its charger at ${c.telemetry.battery_percent}%; its charger offers ${c.telemetry.charger_max_w} W${c.telemetry.video_height >= 2160 ? ' (streaming 4K takes about 7 W)' : ''}. Whether it keeps up with streaming shows once it has streamed for a few minutes.`
            : `On its charger at ${c.telemetry.battery_percent}%. Whether the charger keeps up with streaming shows once it has streamed for a few minutes.`)) }] : []),
      { id: 'connections', title: 'Connections in the last hour', items: links, empty: null }];
    const counts = { ready: 0, todo: 0, unknown: 0, idle: 0 };
    groups.forEach(g => g.items.forEach(i => counts[i.state]++));
    const said = counts.todo ? `${counts.todo} thing${counts.todo === 1 ? '' : 's'} to do before the show` : 'Sound and cameras are lined up';
    return { at: t, counts, said, groups, beacon: standing() };
  }
  // ---- the mixing desk (deskaudio.py): the audio node's channels as the demonstration manager received them from its
  // stand-in node, kept going here: each channel's meter moves about where it was recorded, the counts and the time
  // since the node began run on, and the settings are kept as set (switched off, nothing is heard). Its names, colours
  // and where it is tapped (deskaudio.change), its strips' faders and mutes (deskmix.change) and its held clips are
  // kept in this tab, as the manager keeps them.
  const DESK_TAPS = {
    unsaid: 'not said: an MR18 as it comes sends its channels to USB straight after the preamps, so most likely the desk\'s EQ, compression and effects are not in these channels',
    preamp: 'straight after each channel\'s preamp: the desk\'s EQ, compression and effects are not in these channels',
    pre_fader: 'before each channel\'s fader: its EQ and compression are in these channels; its fader, its mute and the desk\'s effects are not',
    post_fader: 'after each channel\'s fader: its EQ, compression, fader and mute are in these channels (a fader the engineer moves moves the stream too); the desk\'s effects are not' };
  const DESK_COLOURS = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink', 'grey'];
  const DESK_CLIPS = 4;                   // the channel the stand-in node drives into clipping: its rack tom's fill, once every 4 s
  // The desk's mix as set: what was recorded, with what was changed here over it (a fader back at 0 has no gain kept).
  function deskMix(base) {
    const m = S.deskMix || {}, gains = { ...((base || {}).gains_db || {}), ...(m.gains_db || {}) };
    for (const [c, db] of Object.entries(gains)) if (db === 0) delete gains[c];
    return { mode: 'channels', pair: [17, 18], muted: [], master_db: 0, bypass: false, meter_point: 'desk', ...(base || {}), ...m, gains_db: gains };
  }
  function deskSettings(base) {
    const strips = copy((base || {}).strips || {});
    for (const [c, given] of Object.entries(S.deskStrips || {})) {
      const kept = { ...(strips[c] || {}) };
      if ('name' in given) { if (given.name) kept.name = given.name; else delete kept.name; }
      if ('colour' in given) { if (given.colour) kept.colour = given.colour; else delete kept.colour; }
      if ('role' in given) { if (given.role) kept.role = given.role; else delete kept.role; }
      for (const part of ['cameras', 'declined']) if (part in given) { if (given[part].length) kept[part] = given[part]; else delete kept[part]; }
      if (Object.keys(kept).length) strips[c] = kept; else delete strips[c];
    }
    return { ...(base || {}), ...(S.desk || {}), strips, tap: S.deskTap || (base || {}).tap || 'unsaid' };
  }
  // The rack tom's last clipped fill, held until cleared (deskaudio.Meters): one at 3 s into every 4.
  function deskClips(t) {
    const fill = Math.floor((t - 3) / 4) * 4 + 3, cleared = (S.deskClipsCleared || {})[DESK_CLIPS] ?? 0;
    if (fill <= cleared) return {};
    return { [DESK_CLIPS]: { at: fill, count: Math.min(40, 2 * Math.max(1, Math.floor((fill - Math.max(cleared, fill - 60)) / 4))) } };
  }
  // Each channel's level now, about where it was recorded, moving as music does (the meters' frame, 25 a second).
  function deskLevels(recorded, t) {
    const beat = Math.sin(t * Math.PI * 2) * 0.5 + 0.5, fill = ((t - 3) % 4 + 4) % 4;
    return (recorded || []).map((m, i) => {
      if (m.peak_db == null) return [null, null];
      const move = (Math.sin(t * 1.7 + i * 1.3) * 3 + beat * (i < 7 ? 6 : 2)) - 3;
      let rms = Math.min(-1, Math.round((m.rms_db + move) * 10) / 10), peak = Math.min(-0.2, Math.round((Math.max(m.peak_db + move, rms + 3)) * 10) / 10);
      if (i + 1 === DESK_CLIPS) { const hit = Math.exp(-fill * 3); rms = Math.round((-40 + 30 * hit) * 10) / 10; peak = fill < 0.05 ? 0 : Math.round(Math.max(-60, 20 * Math.log10(hit + 0.003)) * 10) / 10; }
      return [rms, peak];
    });
  }
  function deskRead() {
    const recorded = S.answers['/api/desk'];
    if (!recorded) return null;
    const d = copy(recorded), t = now();
    d.settings = deskSettings(d.settings);
    d.mix = deskMix(d.mix);
    d.leads = S.programmeSound?.desk ? (S.programmeSound.desk === 'mixed' ? 'joined' : 'alone') : null;
    d.taps = d.taps || Object.fromEntries(Object.entries(DESK_TAPS).map(([k, v]) => [k, v.split(':')[0]]));
    d.tap_says = DESK_TAPS[d.settings.tap]; d.colours = d.colours || DESK_COLOURS;
    // The feed labels' proposals as the manager made them (deskfeeds.proposals), less what was linked or said no to here.
    d.proposals = Object.fromEntries(Object.entries(d.proposals || {}).map(([c, ids]) => [c, ids.filter(id => !(d.settings.strips[c]?.cameras || []).includes(id) && !(d.settings.strips[c]?.declined || []).includes(id))]).filter(([, ids]) => ids.length));
    d.auto = deskAuto(d);
    const kept = { auto: d.auto, settings: d.settings, mix: d.mix, leads: d.leads, taps: d.taps, tap_says: d.tap_says, colours: d.colours, cameras: d.cameras || [], proposals: d.proposals,
      identify: identifyRead(d.settings, d.cameras || [], d.mix), roles: d.roles || DESK_ROLES, sees: seesBrief(), pairing: pairRead() };
    if (!d.settings.on) return { ...kept, listening: false, problem: null, problems: [], state: 'off' };
    const began = S.deskBegan || (S.deskBegan = t), ran = t - began;
    d.heard_ago_s = 0; d.reported_ago_s = Math.round(ran % 5 * 10) / 10;
    if (d.totals) {
      const packets = Math.round(ran * (d.packets_per_s || 1920)), lost = Math.floor(ran / 1.8);
      d.totals = { ...d.totals, packets: d.totals.packets + packets, lost: d.totals.lost + lost, gaps: d.totals.gaps + lost, lost_frames: d.totals.lost_frames + 25 * lost };
      d.loss_percent = Math.round(1e5 * d.totals.lost / (d.totals.packets + d.totals.lost)) / 1000;
      if (lost) d.gaps = [...(d.gaps || []), { at: began + lost * 1.8, ms: 0.5, packets: 1 }].slice(-20);
    }
    const levels = deskLevels(d.meters, t), clips = deskClips(t);
    d.meters = (d.meters || []).map((m, i) => ({ ...m, rms_db: levels[i][0], peak_db: levels[i][1], clipped: levels[i][1] != null && levels[i][1] >= -0.1,
      clip_at: clips[m.channel]?.at ?? null, clips: clips[m.channel]?.count ?? 0 }));
    return { ...d, ...kept };
  }
  // ---- sound-check identification (deskident.py): the demonstration manager's own run, recorded once its stand-in
  // node's line check was over (demo-site/build.py), played back here as it happened: each channel listened to in
  // its turn of the line check (DESK_CHECK, 3 s each), then what was heard on it. Accepting puts the role (and the
  // name, colour and cameras proposed) on the strip, kept in this tab; saying no is for this run. ----
  const DESK_ROLES = { lead_vocal: 'lead vocal', vocal: 'vocal', speech: 'speech', kick: 'kick', snare: 'snare', toms: 'toms', overheads: 'overheads', drums_other: 'drums (other)',
    bass: 'bass', guitar: 'guitar', keys: 'keys', playback: 'playback', audience: 'audience', talkback: 'talkback', unused: 'unused' };
  const DESK_CHECK = [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18], DESK_CHECK_S = 3;
  function identifyRead(settings, cameras, mix) {
    const recorded = S.answers['/api/desk#identified']?.identify, run = S.identify, t = now();
    const idle = { running: false, run: null, channels: [], sure_at: 0.75, guess_at: 0.5, minutes: 20, model: true, model_problem: null, alone_weight: 4 };
    if (!recorded || !run) return idle;
    const running = !run.ended && t < run.started + 20 * 60;
    const ended = run.ended || (running ? null : { at: run.started + 20 * 60, why: 'stopped by itself after 20 minutes' });
    const since = (ended ? ended.at : t) - run.started, strips = settings.strips || {};
    const channels = recorded.channels.map(heard => {
      const c = heard.channel, turn = DESK_CHECK.indexOf(c), strip = strips[String(c)] || {};
      if (turn >= 0 && since < turn * DESK_CHECK_S) return { channel: c, state: 'nothing', why: 'No signal yet.', proposal: null, alone: false, alone_s: 0, certainty: 0 };
      if (turn >= 0 && since < (turn + 1) * DESK_CHECK_S) return { channel: c, state: 'listening', why: 'Listening: heard alone, as its line check goes on.', proposal: null, alone: false, alone_s: 0, certainty: 0 };
      const f = copy(heard);
      f.role_now = strip.role || null;
      if (!f.proposal) return f;
      const role = f.proposal.role;
      if (strip.role === role || (strip.role === 'lead_vocal' && role === 'vocal')) { f.state = 'agrees'; f.proposal = null; return f; }
      if ((run.declined || {})[c] === role) { f.state = 'declined'; f.proposal = null; return f; }
      // Against the strips as they are in this tab: never a name over a typed one, a colour only where none, cameras not linked or said no to.
      if (strip.name) delete f.proposal.name;
      if (strip.colour) delete f.proposal.colour;
      f.proposal.cameras = (f.proposal.cameras || []).filter(id => !(strip.cameras || []).includes(id) && !(strip.declined || []).includes(id) && cameras.some(cam => cam.id === id));
      return f;
    });
    return { ...recorded, running, channels, on_air: false, run: { by: run.by, started_at: run.started, ends_at: run.started + 20 * 60, ended, seconds: Math.round(since) } };
  }

  // ---- the desk's confirmed channels steering the director (deskfore.py), and what the cameras see (camerasees.py) ----
  // A role accepted at sound check (in this tab) stands for what a camera can be given, one each, as deskfore.keys_of
  // makes it; the Director page then hears each instrument from its own channel. The cameras' look is the demonstration
  // manager's own (demo-site/build.py: its stand-in model asked of each camera's picture three times), played back here
  // over nine seconds, its suggestions measured against what each camera shows in this tab.
  const SEES_SURE = 0.7, SEES_LOOK_S = 9, SEES_AGAIN_S = 600;
  const deskWords = name => String(name || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  function deskCarried() {
    const strips = deskSettings(S.answers['/api/desk']?.settings).strips, focus = director().camera_focus || {};
    const shown = new Set(Object.values(focus).flat()), said = Object.entries(strips).filter(([, st]) => st.role);
    const lead = said.some(([, st]) => st.role === 'lead_vocal'), out = {};
    const either = (named, plain, special) => named || (shown.has(special) && !shown.has(plain)) ? special : plain;
    for (const [c, st] of said.sort((a, b) => a[0] - b[0])) {
      const w = deskWords(st.name);
      if (w.some(x => ['talk', 'talkback', 'tb', 'cue', 'comms'].includes(x))) continue;
      const key = st.role === 'lead_vocal' ? 'vocals' : st.role === 'vocal' ? (lead || w.some(x => ['bv', 'bvs', 'bgv', 'backing', 'harmony', 'choir'].includes(x)) ? 'backing_vocals' : 'vocals')
        : ['kick', 'snare', 'toms', 'overheads', 'drums_other'].includes(st.role) ? 'drums' : st.role === 'bass' ? 'bass'
        : st.role === 'guitar' ? either(w.some(x => ['acoustic', 'ac', 'acc', 'acou', 'nylon'].includes(x)), 'guitar', 'acoustic_guitar')
        : st.role === 'keys' ? either(w.some(x => ['piano', 'pno', 'grand', 'upright'].includes(x)), 'keyboards', 'piano') : null;
      if (key) (out[key] = out[key] || []).push(Number(c));
    }
    return out;
  }
  function deskCueNames(carried) {
    const strips = deskSettings(S.answers['/api/desk']?.settings).strips;
    return Object.fromEntries(Object.entries(carried).map(([key, cs]) => [key, cs.map(c => strips[String(c)]?.name ? `${strips[String(c)].name} (${c})` : `channel ${c}`).join(', ')]));
  }
  function deskCues() {
    const carried = deskCarried(), on = !S.deskCuesOff, heard = deskSettings(S.answers['/api/desk']?.settings).on && Object.keys(carried).length > 0, t = now();
    const levels = Object.fromEntries(Object.keys(carried).map((key, i) => [key, Math.round(Math.max(0, 0.55 + 0.45 * Math.sin(t / 6 + i * 1.9)) * 1000) / 1000]));
    const strips = deskSettings(S.answers['/api/desk']?.settings).strips, own = {};
    for (const [key, cs] of Object.entries(carried)) for (const c of cs) for (const id of strips[String(c)]?.cameras || []) ((own[id] = own[id] || {})[key] = own[id][key] || []).push(c);
    for (const [id, keys] of Object.entries(own)) { for (const key of Object.keys(keys)) if (keys[key].length >= carried[key].length) delete keys[key]; if (!Object.keys(keys).length) delete own[id]; }
    return { on, leads: on && heard, carried, levels: on && heard ? levels : {}, waiting: [], own, names: deskCueNames(carried), own_names: Object.fromEntries(Object.entries(own).map(([id, keys]) => [id, deskCueNames(keys)])) };
  }
  function directorSound() {
    const d = director(), desk = deskCues();
    if (!d.sound) return;
    d.sound.desk = desk;
    if (desk.leads) d.sound.heard = Object.fromEntries(Object.entries(desk.levels).filter(([, v]) => v >= 0.15).map(([k, v]) => [k, v]));
  }
  // Two of one instrument (deskpair.py): which camera shows whose channel, worked out by watching. The demonstration
  // manager's pictures never move, so it cannot watch anyone play; this plays back how a pairing goes, from when roles
  // are accepted: the guitars (Gtr L and Gtr 2, one camera on them) heard apart for long enough, then paired with the
  // camera that shows the first, and put on the strips by itself as the manager does when sure; the two keys channels
  // rise and fall together, one player. Accepting a guess ("Pair them so") is answered as the manager answers it.
  const PAIR_NEEDED_S = 45;
  function pairCandidates() {
    const focus = director().camera_focus || {}, crowd = director().crowd_camera || null, out = {};
    for (const [key, channels] of Object.entries(deskCarried())) {
      if (key === 'drums' || channels.length < 2) continue;
      const cameras = Object.entries(focus).filter(([id, keys]) => keys.includes(key) && keys.length <= 2 && !keys.includes('band') && id !== crowd).map(([id]) => id).sort();
      if (cameras.length) out[key] = [channels, cameras];
    }
    return out;
  }
  function toldApart(strips, channels, cameras) {
    return channels.some(c => { const st = strips[String(c)] || {}, linked = (st.cameras || []).filter(id => cameras.includes(id));
      return (linked.length && linked.length !== cameras.length) || (st.declined || []).some(id => cameras.includes(id)); });
  }
  function pairPut(key, channels, cameras, pairs) {
    const strips = deskSettings(S.answers['/api/desk']?.settings).strips, kept = { ...(S.deskStrips || {}) };
    for (const c of channels) {
      const st = strips[String(c)] || {}, mine = Object.entries(pairs).filter(([, cs]) => cs.includes(c)).map(([id]) => id);
      kept[String(c)] = { ...(kept[String(c)] || {}), cameras: [...(st.cameras || []).filter(id => !cameras.includes(id)), ...mine],
        declined: [...(st.declined || []).filter(id => !cameras.includes(id)), ...cameras.filter(id => !mine.includes(id))] };
    }
    S.deskStrips = kept; S.paired = { ...(S.paired || {}), [key]: { pairs, channels, cameras } };
  }
  function pairRead() {
    const t = now(), strips = deskSettings(S.answers['/api/desk']?.settings).strips, mode_ = mode() || 'concert';
    const label = c => strips[String(c)]?.name ? `${strips[String(c)].name} (${c})` : `channel ${c}`, cam = id => named(id) || id;
    const names = S.answers['/api/cameras/sees#looked']?.names || {}, out = [];
    for (const [key, [channels, cameras]] of Object.entries(pairCandidates())) {
      const done = S.paired?.[key], since = S.pairStart ? t - S.pairStart : 0;
      const base = { instrument: key, name: names[key] || key, channels: channels.map(label), needed_s: PAIR_NEEDED_S, sure: false, certainty: 0, pairs: [], applied: false };
      if (done) { out.push({ ...base, state: 'paired', applied: true, sure: true, certainty: 0.86, apart_s: PAIR_NEEDED_S, players: channels.map(label),
        pairs: Object.entries(done.pairs).map(([id, cs]) => ({ camera: id, name: cam(id), channels: cs.map(label).join(', ') })) }); continue; }
      if (toldApart(strips, channels, cameras)) continue;
      if (key === 'keyboards' || key === 'piano') { out.push({ ...base, state: 'one player', apart_s: 0, players: [channels.map(label).join(', ')] }); continue; }
      const apart = Math.min(PAIR_NEEDED_S, Math.round(since * 0.75));
      if (apart < PAIR_NEEDED_S || mode_ !== 'concert') { out.push({ ...base, state: 'watching', apart_s: apart, players: channels.map(label) }); continue; }
      pairPut(key, channels, cameras, Object.fromEntries(cameras.map(id => [id, [channels[0]]]))); save();
      return pairRead();
    }
    return out;
  }
  function pairPost(body) {
    if (!body || typeof body.instrument !== 'string') return answer({ detail: 'Send {"instrument": key}' }, 400);
    const found = pairRead().find(p => p.instrument === body.instrument);
    if (!found || found.state !== 'paired' || found.applied) return answer({ detail: 'nothing is paired for that instrument now' }, 409);
    return answer(deskRead());
  }
  function seesRead() {
    const recorded = S.answers['/api/cameras/sees#looked'], t = now(), d = director(), look = S.sees;
    const names = recorded?.names || {};
    const focus = d.camera_focus || {}, crowd = d.crowd_camera || null;
    const running = !!look && !look.ended && t - look.started < SEES_LOOK_S;
    const finished = look ? (look.ended || look.started + SEES_LOOK_S) : null;
    const carried = deskCarried(), band = deskCueNames(carried), proposed = {};
    const cameras = cams().cameras.filter(c => c.in_use !== false && !c.beacon).map(c => {
      const entry = { id: c.id, name: c.name, slot: c.slot, shows: focus[c.id] || [], crowd: c.id === crowd };
      const seen = (recorded?.cameras || []).find(r => r.id === c.id)?.seen;
      if (!look || running || look.ended && t - look.started < SEES_LOOK_S || !seen) return entry;
      entry.seen = seen;
      if ((look.declined || []).includes(c.id)) { entry.declined = true; return entry; }
      const shows = seen.shows || [];
      if (!shows.length || shows.includes('guitar_or_bass')) return entry;
      const sure = seen.certainty >= SEES_SURE;
      if (shows.length === 1 && shows[0] === 'audience') { if (crowd !== c.id) entry.proposal = { crowd: true, sure: sure && !crowd, certainty: seen.certainty }; }
      else if ([...shows].sort().join() !== [...entry.shows].sort().join()) entry.proposal = { shows, sure, certainty: seen.certainty };
      if (entry.proposal) proposed[c.id] = entry.proposal;
      return entry;
    });
    const shownKeys = new Set([...Object.values(focus).flat(), ...Object.values(proposed).flatMap(p => p.shows || [])]);
    const named = key => names[key] || key;
    return { running, look: running ? Math.min(3, Math.floor((t - look.started) / 3) + 1) : look ? 3 : null, looks: 3, started: look?.started || null, finished: running ? null : finished,
      problem: null, by: look?.by || null, supported: ['concert', 'worship'].includes(mode() || 'concert'), model: true, sure_at: SEES_SURE,
      band: Object.entries(band).map(([key, channels]) => ({ key, name: named(key), channels })),
      unseen: Object.entries(band).filter(([key]) => !shownKeys.has(key)).map(([key, channels]) => ({ key, name: named(key), channels })),
      cameras, names };
  }
  function seesBrief() {
    const r = seesRead();
    return { running: r.running, supported: r.supported, model: r.model, problem: null, waiting: r.cameras.filter(c => c.proposal).length, unseen: r.unseen, finished: r.finished };
  }
  function seesStart() { S.sees = { started: now(), by: `${S.answers['/api/session']?.name || 'Morgan'}`, declined: [] }; }
  function seesPost(path, body) {
    if (path === '/api/cameras/sees') {
      if (!body || typeof body.run !== 'boolean') return answer({ detail: 'Send {"run": true} or {"run": false}' }, 400);
      if (body.run) seesStart(); else if (S.sees && !S.sees.ended) S.sees.ended = now();
      save(); return answer(seesRead());
    }
    const report = seesRead(), found = Object.fromEntries(report.cameras.filter(c => c.proposal).map(c => [c.id, c.proposal]));
    if (path === '/api/cameras/sees/decline') {
      if (!body || typeof body.camera !== 'string') return answer({ detail: 'Send {"camera": id}' }, 400);
      if (!found[body.camera]) return answer({ detail: 'Nothing is proposed for that camera now' }, 409);
      S.sees.declined = [...(S.sees.declined || []), body.camera]; save(); return answer(seesRead());
    }
    const chosen = body?.sure === true ? Object.keys(found).filter(id => found[id].sure) : body?.cameras;
    if (!Array.isArray(chosen)) return answer({ detail: 'Send {"cameras": [ids]} or {"sure": true}' }, 400);
    if (!chosen.length) return answer({ detail: 'No suggestion is sure (70% or more)' }, 409);
    if (chosen.some(id => !found[id])) return answer({ detail: 'Nothing is proposed for that camera now: the page will show what is' }, 409);
    const d = director(), given = {};
    for (const id of chosen) { if (found[id].crowd) { d.crowd_camera = id; given[id] = []; } else { given[id] = found[id].shows; if (d.crowd_camera === id) d.crowd_camera = null; } }
    focusPost(given);
    // Each channel confirmed at sound check linked to the cameras that now show its instrument (deskfeeds.proposals).
    const focus = d.camera_focus || {}, strips = deskSettings(S.answers['/api/desk']?.settings).strips, kept = { ...(S.deskStrips || {}) };
    for (const [key, channels] of Object.entries(deskCarried())) {
      const showing = Object.entries(focus).filter(([, keys]) => keys.includes(key) && keys.length <= 2 && !keys.includes('band')).map(([id]) => id);
      for (const c of channels) {
        const st = strips[String(c)] || {}, have = [...(st.cameras || []), ...(st.declined || [])], add = showing.filter(id => !have.includes(id));
        if (add.length) kept[String(c)] = { ...(kept[String(c)] || {}), cameras: [...(st.cameras || []), ...add] };
      }
    }
    S.deskStrips = kept; save(); return answer(seesRead());
  }
  function identifyPost(path, body) {
    const by = `${S.answers['/api/session']?.name || 'Morgan'} (administrator)`;
    if (path === '/api/desk/identify') {
      if (!body || typeof body.run !== 'boolean' || Object.keys(body).length !== 1) return answer({ detail: 'Send {"run": true} or {"run": false}' }, 400);
      const reading = deskRead();
      if (body.run && !(reading?.identify?.running)) {
        if (reading?.state !== 'receiving') return answer({ detail: 'the desk is not heard: switch on the audio node under Connection, and check it is sending' }, 409);
        S.identify = { started: now(), by, ended: null, declined: {} };
      } else if (!body.run && S.identify && !S.identify.ended) S.identify.ended = { at: now(), why: `stopped by ${by}` };
      save(); return answer(deskRead());
    }
    const found = Object.fromEntries((deskRead()?.identify?.channels || []).filter(f => f.proposal).map(f => [f.channel, f.proposal]));
    if (path === '/api/desk/identify/decline') {
      if (!body || !Number.isInteger(body.channel)) return answer({ detail: 'Send {"channel": 1 to 64}' }, 400);
      if (!found[body.channel]) return answer({ detail: 'Nothing is proposed for that channel now' }, 409);
      S.identify.declined = { ...(S.identify.declined || {}), [body.channel]: found[body.channel].role };
      save(); return answer(deskRead());
    }
    // Accept: {"channels": [...]} or {"sure": true}, as the manager takes them.
    const chosen = body?.sure === true ? Object.keys(found).map(Number).filter(c => found[c].sure) : body?.channels;
    if (!Array.isArray(chosen) || chosen.some(c => !Number.isInteger(c))) return answer({ detail: 'Send {"channels": [1 to 64, ...]} or {"sure": true}' }, 400);
    if (!chosen.length) return answer({ detail: 'No proposal is sure (75% or more) yet' }, 409);
    if (chosen.some(c => !found[c])) return answer({ detail: 'Nothing is proposed for that channel now: the page will show what is' }, 409);
    const strips = deskSettings(S.answers['/api/desk']?.settings).strips, kept = { ...(S.deskStrips || {}) };
    for (const c of chosen) {
      const p = found[c], strip = strips[String(c)] || {};
      kept[String(c)] = { ...(kept[String(c)] || {}), role: p.role, ...(p.name && !strip.name ? { name: p.name } : {}), ...(p.colour && !strip.colour ? { colour: p.colour } : {}),
        ...(p.cameras?.length ? { cameras: [...(strip.cameras || []), ...p.cameras] } : {}) };
    }
    S.deskStrips = kept;
    // The instruments are known now: the cameras are looked at too, unless they were lately (routes/sees.after_sound_check).
    if (!S.sees || now() - S.sees.started > SEES_AGAIN_S) seesStart();
    S.pairStart = S.pairStart || now();                // two of one instrument: watched from now (pairRead)
    save(); return answer(deskRead());
  }
  // The meters' frame, as /api/desk/meters sends it: the channels' levels, the held clips, and the stream's own mix of
  // the desk (its faders, mutes and master over the channels' loudness) while the desk leads the programme.
  function deskMeters() {
    const recorded = S.answers['/api/desk'], t = now(), settings = deskSettings(recorded?.settings);
    if (!recorded || !settings.on) return { state: 'off', at: t, levels: [], clips: {}, mix: null };
    const levels = deskLevels(recorded.meters, t), m = deskMix(recorded.mix);
    let mix = null;
    if (deskOnAir()) {
      let power = 0, peak = null;
      levels.forEach(([rms, pk], i) => {
        const c = i + 1, gain = m.mode === 'pair' ? (m.pair.includes(c) ? 0 : null) : (m.gains_db[String(c)] === undefined ? 0 : m.gains_db[String(c)]);
        if (rms == null || gain === null || m.muted.includes(c)) return;
        power += 10 ** ((rms + gain + m.master_db) / 10); peak = Math.max(peak ?? -96, pk + gain + m.master_db);
      });
      mix = power ? [Math.round(10 * 10 * Math.log10(power)) / 10, Math.round(10 * Math.min(0, peak)) / 10] : [null, null];
    }
    return { state: 'receiving', at: t, levels, clips: deskClips(t), mix };
  }
  window.concertDemo = Object.assign(window.concertDemo || {}, { deskMeters });
  // The desk's mix changed by hand (deskmix.change), checked as the manager checks it and kept in this tab: from the
  // Mixing desk tab's strips (POST /api/desk/mix) and Programme sound ({"desk_mix": ...}). The error's words, or null.
  function deskMixChange(m) {
    const mix = { ...(S.deskMix || {}) };
    if (m && m.auto_again === true && Object.keys(m).length === 1) { S.deskAutoAt = now(); save(); return null; }
    const allowed = ['mode', 'pair', 'gain', 'mute', 'master_db', 'bypass', 'meter_point', 'auto', 'auto_hold', 'room'];
    if (!m || typeof m !== 'object' || !Object.keys(m).length || Object.keys(m).some(k => !allowed.includes(k))) return 'give mode, pair, gain, mute, master_db, bypass, meter_point, auto, auto_hold or room';
    for (const key of ['auto', 'auto_hold', 'room']) if (key in m) { if (typeof m[key] !== 'boolean') return `${key} is true or false`; }
    const before = deskMix(S.answers['/api/desk']?.mix);
    if ('auto' in m && m.auto !== !!before.auto) {
      // The hand's faders put by while the channels mix themselves, and back after; a channel left out stays out (deskmix.change).
      const kept = m.auto ? {} : S.deskByHand?.gains_db || {}, gains = {};
      for (const c of Object.keys({ ...before.gains_db, ...kept })) gains[c] = before.gains_db[c] === null ? null : kept[c] ?? 0;
      if (m.auto) { S.deskByHand = { gains_db: before.gains_db, master_db: before.master_db }; S.deskAutoAt = now(); S.loudness = { ...(S.loudness || {}), on: true }; }
      mix.gains_db = gains; mix.master_db = m.auto ? 0 : S.deskByHand?.master_db ?? 0; mix.auto = m.auto; mix.auto_hold = false;
    }
    for (const key of ['auto_hold', 'room']) if (key in m) mix[key] = m[key];
    if ('mode' in m) { if (!['channels', 'pair'].includes(m.mode)) return 'mode is channels (each at its gain) or pair (two channels as left and right)'; mix.mode = m.mode; }
    if ('pair' in m) { if (!Array.isArray(m.pair) || m.pair.length !== 2 || !m.pair.every(c => Number.isInteger(c) && c >= 1 && c <= 64)) return 'pair is two channels, 1 to 64: [left, right]'; mix.pair = m.pair; }
    if ('master_db' in m) { if (typeof m.master_db !== 'number' || m.master_db < -30 || m.master_db > 12) return 'master_db is -30 to 12'; mix.master_db = m.master_db; }
    if ('meter_point' in m) { if (!['desk', 'fader'].includes(m.meter_point)) return 'meter_point is desk (as it comes) or fader (after the strip)'; mix.meter_point = m.meter_point; }
    if (m.gain) {
      const { channel, db } = m.gain;
      if (!Number.isInteger(channel) || channel < 1 || channel > 64) return 'channel is 1 to 64';
      if (db !== null && (typeof db !== 'number' || db < -60 || db > 12)) return 'db is -60 to 12, or null to leave the channel out';
      mix.gains_db = { ...(mix.gains_db || {}), [String(channel)]: db };
    }
    if (m.mute) {
      const { channel, on } = m.mute;
      if (!Number.isInteger(channel) || channel < 1 || channel > 64) return 'channel is 1 to 64';
      if (typeof on !== 'boolean') return 'on is true (muted) or false';
      const muted = new Set(mix.muted || deskMix(S.answers['/api/desk']?.mix).muted);
      if (on) muted.add(channel); else muted.delete(channel);
      mix.muted = [...muted].sort((a, b) => a - b);
    }
    if ('bypass' in m) { if (typeof m.bypass !== 'boolean') return 'bypass is true or false'; mix.bypass = m.bypass; if (m.bypass) S.deskBypassedAt = now(); else S.deskOnAt = now(); }
    S.deskMix = mix; save(); return null;
  }
  // The channels balanced by themselves (deskauto.py), simplified: each brought from its recorded level to its role's
  // place over a few seconds.
  const DESK_PLACES = { lead_vocal: 0, speech: 0, vocal: -4, kick: -4, snare: -4, toms: -8, overheads: -13, drums_other: -10, bass: -5, guitar: -7, keys: -10, playback: -8, audience: -14 };
  function deskAuto(d) {
    if (!d.mix.auto || d.mix.mode === 'pair') return null;
    const share = d.leads ? Math.min(1, Math.max(0, (now() - (S.deskAutoAt || 0)) / 8)) : 0, strips = {}, none = [];
    for (const m of S.answers['/api/desk']?.meters || []) {
      const strip = d.settings.strips[m.channel] || {}, role = strip.role || (/\b(talk|talkback|tb)\b/i.test(strip.name || '') ? 'talkback' : null);
      if (!role) none.push(m.channel);
      const out = ['talkback', 'unused'].includes(role), want = m.rms_db == null ? 0 : Math.max(-24, Math.min(15, -26 + (DESK_PLACES[role] ?? -8) - m.rms_db));
      strips[m.channel] = { gain_db: out ? null : Math.round(want * share * 10) / 10, role, state: out ? `kept out: ${role}` : m.rms_db == null || !share ? 'not heard playing yet' : share < 1 ? 'finding its level' : 'playing' };
    }
    return { on: !!d.leads, going: !!d.leads, frozen: !!d.mix.auto_hold, strips, no_role: none, heard: share ? Object.values(strips).filter(s => s.state === 'playing' || s.state === 'finding its level').length : 0, problem: null, room: { gain_db: 6, in_mix: d.mix.room !== false } };
  }
  // The mixing desk leading the programme's sound (deskmix.py), as the demonstration manager reported it with the desk
  // leading (demo-site/build.py records its block): its health kept going as deskRead keeps the Mixing desk tab, its
  // hand-set mix and bypass kept as set here, and its timing as Calibrate sync sets it while it is on air.
  function deskOnAir() { return !!S.programmeSound?.desk && !(S.deskMix || {}).bypass && !(S.deskOnAt > now()) && !!S.answers['/api/programme-sound#desk'] && deskRead()?.state === 'receiving'; }
  function deskBlock(chosen) {
    const recorded = S.answers['/api/programme-sound#desk'];
    if (!recorded) return null;
    const d = JSON.parse(JSON.stringify(recorded)), heard = deskRead(), t = now();
    d.leads = chosen.desk === 'mixed' ? 'joined' : 'alone';
    d.mix = deskMix(d.mix);
    d.names = Object.fromEntries(Object.entries(deskSettings(S.answers['/api/desk']?.settings).strips).filter(([, n]) => n.name).map(([c, n]) => [c, n.name]));
    d.listening = !!heard && heard.state !== 'off';
    if (d.receiver && heard) d.receiver = { ...d.receiver, state: heard.state, meters: heard.meters || [], heard_ago_s: 0 };
    if (!d.listening) d.receiver = null;
    const lips = S.calibrated?.[chosen.camera] ?? (S.lipSync || 0), trim = S.deskTrim?.trim_ms ?? 0;
    d.delay = { ...d.delay, lip_sync_ms: lips, trim_ms: trim, ms: (d.delay.arrival_ms ?? d.delay.usual_arrival_ms) - lips + trim };
    d.measured = S.deskTrim || null;
    const o = d.on_air || {};
    if (!d.listening) d.on_air = { ...o, on_air: false, level: 0, why: 'the desk is not being listened for: switch it on under Mixing desk' };
    else if (d.mix.bypass) d.on_air = { ...o, on_air: false, level: 0, why: 'bypassed', since: S.deskBypassedAt || t };
    else if (S.deskOnAt && t < S.deskOnAt) d.on_air = { ...o, on_air: false, level: 0, why: 'coming back once it has run clean for 10 s' };
    else d.on_air = { ...o, on_air: true, level: 1, why: null, since: S.deskOnAt || (S.deskOnAt = t), stereo: d.mix.mode === 'pair',
      peak_db: Math.round((-11 + Math.sin(t * 2.1) * 3) * 10) / 10, rms_db: Math.round((-21 + Math.sin(t * 1.3) * 2) * 10) / 10 };
    return d;
  }
  const LOUDNESS = { online: { lufs: -14, dbtp: -1, name: 'Online video (YouTube, Twitch, Facebook)' }, audio: { lufs: -16, dbtp: -1, name: 'Podcasts and audio streaming' },
    ebu: { lufs: -23, dbtp: -1, name: 'European broadcast (EBU R 128)' }, atsc: { lufs: -24, dbtp: -2, name: 'US broadcast (ATSC A/85)' } };
  function programmeSound() {
    // The chosen camera leads; in the demo every other camera is lined up with it, the third a few milliseconds moved.
    const chosen = S.programmeSound || null, list = (cams()?.cameras || []).filter(c => c.id);
    const auto = chosen?.others === 'auto', open = list.find(c => c.id === chosen?.camera)?.name, mixed = chosen?.others === 'mixed';
    // The programme mix (mixer.py), as the manager reports it: every other camera placed, followed and in the mix.
    // Whether the mix has gone late against its picture while it ran (mixlate.py): in the demo it never has, so the page
    // shows what would be done if it did, which can be chosen, and nothing to put right.
    const late = { state: 'in_time', late_ms: null, sure: null, by: null, since: null, said: null, do: null, estimate_ms: 0, obs_ms: 0, pace_ms: 0, restarts: [],
      pace: { ms: 391.4, level: true, spread_ms: 31.2, seconds: 20, for_s: 600 }, restart: S.mixLateRestart || 'idle', by_itself: false, limit_ms: 150 };
    const mix = mixed ? { going: true, in_programme: true, source: 'Programme mix', offset_ms: 1240, trim_ms: S.mixTrim?.trim_ms ?? MIX_USUAL, measured: mixKept(), db: S.mixDb || {}, late,
      cameras: Object.fromEntries(list.filter(c => c.id !== chosen.camera).map((c, i) => [c.name, { placed: true, in_mix: (S.mixDb || {})[c.id] !== null, late: false, readings: 90,
        behind_ms: [4.31, -11.87, 7.02, 2.4, -3.3][i % 5], drift_ppm: [22.1, -8.4, 3.9, 14.2, -17.6][i % 5], unsteady_ms: [0.0036, 0.0051, 0.0044, 0.0029, 0.0062][i % 5], read_ago: 2, flipped: false }])) } : null;
    // A network camera's own input volume (tenveo.py), as the manager reads it from the camera.
    const inputs = (cams()?.cameras || []).filter(c => c.kind === 'network').map(c => ({ id: c.id, name: c.name, volume: (S.inputVolume || {})[c.id] ?? 40, most: 60, guard: !!(S.inputGuard || {})[c.id],
      guarding: (S.inputGuard || {})[c.id] ? { listening: true, peak_db: -11.4, lowered: null, floor: Math.max(1, ((S.inputVolume || {})[c.id] ?? 40) - 12), stopped: false } : null }));
    // Levelling (level.py), as the manager reports it: each source heard brought up to level; the automixer's left alone,
    // and so is the programme mix while the mixing desk is on air (its mix is set by hand on the Mixing desk tab).
    const desk = chosen?.desk ? deskBlock(chosen) : null;
    const mixLevelled = desk?.on_air?.on_air ? { gain_db: 0, state: 'left alone: the mixing desk is on air, its mix set by hand on the Mixing desk tab' } : { level_db: -24, room_db: -47.5, gain_db: 15, state: 'levelled' };
    const levelled = { on: !!S.soundLevel, target_db: -9, problem: null, sources: S.soundLevel ? Object.fromEntries(list.filter(c => !chosen || mixed === false && (chosen.others !== 'muted' || c.id === chosen.camera)).slice(0, mixed ? 0 : 6)
      .map((c, i) => [c.name, auto ? { state: 'left alone: the automixer is working the faders' } : { level_db: -28 - i * 2, room_db: -46 - i * 3, gain_db: 16 + i * 2, state: i === 2 ? 'as far up as the room’s own sound allows' : 'levelled' }]).concat(mixed ? [['Programme mix', mixLevelled]] : [])) : {} };
    // OBS's audio monitoring (monitoring.py), as the manager keeps it: off on the sources it has muted in OBS, which are
    // every camera's while the mix carries the programme, and every one but the chosen camera's when that one is heard alone.
    const quiet = mixed ? list : chosen && chosen.others === 'muted' ? list.filter(c => c.id !== chosen.camera) : [];
    const monitoring = { on: true, narrowed: Object.fromEntries(quiet.map(c => [c.name, 'Monitor and Output'])), problem: null, refused: {}, unheard: null };
    // The programme's loudness (mastering.py): in the demo OBS carries the programme, as its manager says, so it is set and not measured.
    const loudness = { on: false, standard: 'online', ...(S.answers['/api/programme-sound']?.loudness || {}), ...(S.loudness || {}), standards: LOUDNESS, now: null, in_programme: false };
    return { loudness, lip_sync_ms: S.lipSync || 0, level: levelled, monitoring, camera: chosen?.camera || null, others: chosen?.others || 'muted', inputs,
      desk, desk_others: chosen?.desk || null,
      automix: auto ? { open, heard: open, clarity_db: Object.fromEntries(list.slice(0, 3).map((c, i) => [c.name, [14.5, 4.2, 1.8][i]])), changes: 3 } : null, mix, measured: chosen ? { at: Date.now() / 1000 - 40, readings: {}, moved: list[2] ? { [list[2].name]: -6 } : {} } : null,
      calibration: S.calibration || null, flash_page: '/sync-flash',
      cameras: list.map((c, i) => ({ id: c.id, name: c.name, in_programme: !chosen || (!mixed && (c.id === chosen.camera || chosen.others === 'aligned')),
        why: !chosen || (!mixed && (c.id === chosen.camera || chosen.others === 'aligned')) ? null : mixed ? 'its microphone is in the programme mix' : 'programme sound comes from the chosen camera alone', trim_ms: chosen && i === 2 ? -6 : null,
        lip_sync_ms: S.calibrated?.[c.id] ?? (S.lipSync || 0), calibrated_ms: S.calibrated?.[c.id] ?? null,
        // A network camera over SRT whose stream sends no sound (Manager.soundless): in the demo, the one sent to the relay.
        // has_control: its control address is kept, which the mix needs to read its sound from the camera itself.
        soundless: soundless(c), has_control: c.kind === 'network' && !!c.has_control })) };
  }
  // Whether this is a network camera whose stream is read as sending no sound (watch.Watch.stream_sound): the demo's
  // network camera once it comes over SRT and calls the relay, as the real one did (2026-11-22).
  function soundless(c) { return c.kind === 'network' && c.route === 'srt' && !!c.srt_sent; }
  // The Sound line of such a camera's readiness (readiness.evaluate_relayed), before its Camera file line: amber when
  // Programme sound is set to come from it, else where its sound is heard. Gone again when its stream is not that.
  function netSound() {
    for (const c of cams()?.cameras || []) {
      if (c.kind !== 'network' || !c.readiness) continue;
      const checks = c.readiness.checks.filter(x => x.id !== 'sound'), none = 'it sends no sound in its stream over SRT';
      if (soundless(c)) {
        const lead = S.programmeSound?.camera === c.id, mix = !lead && S.programmeSound?.others === 'mixed' && c.has_control && (S.mixDb || {})[c.id] !== null;
        const at = checks.findIndex(x => x.id === 'capture');
        checks.splice(at < 0 ? checks.length : at, 0, { id: 'sound', label: 'Sound', status: lead ? 'warn' : 'ok',
          detail: lead ? `${none}, and Programme sound is set to come from it: its source in OBS is silent. Choose a phone camera for Programme sound (Sound page)`
            : mix ? `${none}; the programme mix reads its sound from the camera itself`
            : `${none}, so its source in OBS is silent. Its sound is heard only in the programme mix, which reads it from the camera itself (Sound page: a phone camera to lead, the others mixed as one sound)` });
      }
      c.readiness.checks = checks; c.readiness.overall = checks.some(x => x.status === 'fail') ? 'fail' : checks.some(x => x.status === 'warn') ? 'warn' : 'ok';
    }
  }
  function operatePost(main) {
    // The Operate page's Main stage and Previous shot: as the manager does, a person's choice, held.
    const d = director();
    const target = main ? d.default_shot : (d.previous || null);
    if (!target) return answer({ detail: main ? 'No stage shot is set: choose a default shot on the Director page' : 'No earlier shot to go back to' }, 409);
    const camera = cams().cameras.find(c => c.id === target || `Cam ${c.name}` === target);
    d.previous = d.on_air; d.on_air = camera ? camera.id : null; d.scene = camera ? `Cam ${camera.name}` : target;
    save(); note('In the demo the gimbals are drawn, so nothing turns; the shot changes on the programme monitor.');
    return answer(d);
  }
  function coolersPost(kind) {
    // Forget all, or Re-pair all: the simulated phones are already right, so re-pairing gives each its own cooler back,
    // as the manager would from what the phones heard; forgetting clears them.
    const done = [];
    for (const camera of cams().cameras) {
      const c = camera.telemetry?.cooler;
      if (!camera.telemetry?.capabilities?.cooler || !c) continue;
      if (kind === 'forget') { if (c.address) { done.push({ camera: camera.name, cooler: null }); for (const x of [c, camera.cooler]) if (x) x.address = null; camera.cooler = null; } }
      else done.push(c.address ? { camera: camera.name, cooler: c.address, name: c.name, rssi: -42, how: 'heard it loudest, -42 dBm' } : { camera: camera.name, cooler: null });
    }
    S.coolerJob = { kind, state: 'done', step: '', done, skipped: [], failed: [], unclaimed: [] };
    save(); note(kind === 'repair' ? 'In the demo each phone hears its own cooler loudest, so each keeps it.' : 'In the demo the coolers are let go at once.');
    return answer(S.coolerJob);
  }
  function accessoryPost(id, body) {
    // Move here: the cooler or gimbal goes from one simulated camera's report to the other's, as the phones would say.
    const all = cams().cameras, to = all.find(c => c.id === id), from = all.find(c => c.id === body.from), kind = body.kind;
    if (!to || !from || !['cooler', 'gimbal'].includes(kind) || !from[kind]?.address) return answer({ detail: 'Nothing to move' }, 409);
    for (const key of ['telemetry', null]) {
      const a = key ? from.telemetry : from, b = key ? to.telemetry : to;
      if (!a || !b) continue;
      b[kind] = JSON.parse(JSON.stringify(a[kind]));
      a[kind] = kind === 'gimbal' && key ? { ...a[kind], address: null, name: '', state: 'none', connected: false } : null;
    }
    save(); note(`In the demo the ${kind} moves at once; a real one connects to its new phone within a few seconds.`);
    return answer({ request_id: 'demo', state: 'SUCCEEDED', result: { type: 'ack', ok: true, demo: true } });
  }
  // What a network camera's NDI frame times do for it, at the end of its Timing line (ndiclock.word_line): over NDI,
  // as the demonstration manager said it when the demo was made (held by them, the drift seen, its last anchor); over
  // SRT, why they are not read.
  const NDI_SRT = 'its picture comes over SRT through the camera relay: its NDI frame times say nothing of that way, so it is held by its timings alone';
  function framesSaid(camera) {
    const line = (camera.readiness?.checks || []).find(c => c.id === 'delay');
    if (camera.ndi_said === undefined && line) { const said = line.detail.split('; ')[1] || null; camera.ndi_said = said === NDI_SRT ? null : said; }
    return camera.route === 'srt' ? NDI_SRT : camera.ndi_said;
  }
  function withFrames(camera, detail) { const said = framesSaid(camera); return said ? `${detail}; ${said}` : detail; }
  // A network camera's delay or NDI source name changed on its card (routes/cameras.py network_change): kept on the
  // camera, with the words of its readiness and sync lines that say them.
  function networkPost(id, body) {
    const camera = cams().cameras.find(c => c.id === id && c.kind === 'network'); if (!camera) return answer({ detail: 'No such network camera' }, 404);
    const done = { camera_id: id }, checks = camera.readiness?.checks || [];
    framesSaid(camera);               // what its Timing line said of its frame times, kept before anything here changes it
    if ('delay_ms' in body) {
      const delay = Number(body.delay_ms);
      if (!(delay >= 0 && delay <= 8000)) return answer({ detail: 'A delay is from 0 to 8000 ms' }, 400);
      camera.delay_ms = done.delay_ms = Math.round(delay);
      // Set while the phones are being lined up, it follows them from then on (sync.py hold_network).
      const follows = camera.delay_follows = done.follows = !!(cams().sync?.enabled && cams().sync?.target_ms);
      const said = follows ? `held by ${camera.delay_ms} ms, following the phones` : camera.delay_ms ? `held by ${camera.delay_ms} ms, set by hand` : 'not held back (no delay set)';
      const line = checks.find(c => c.id === 'delay'); if (line) line.detail = withFrames(camera, follows || !camera.delay_ms ? (camera.delay_ms || follows ? said : 'not held back: not timed against the phones yet (it is, once its picture and a phone’s show the same movement)') : `${said}: not timed against the phones yet`);
      const aligned = cams().sync?.cameras?.[id]; if (aligned) { aligned.delay_ms = camera.delay_ms; aligned.follows = follows; aligned.status = said; }
    }
    if ('ndi_name' in body) {
      const name = String(body.ndi_name || '').split(/\s+/).filter(Boolean).join(' ');
      if (name.length < 1 || name.length > 255) return answer({ detail: 'Give the NDI source name as OBS lists it' }, 400);
      camera.ndi_name = done.ndi_name = name; done.obs_source = camera.telemetry?.obs_source || null; done.obs_problem = null;
      const line = checks.find(c => c.id === 'source'); if (line) line.detail = `“${done.obs_source}”, taking “${name}”`;
      const listed = (S.answers['/api/network-cameras']?.cameras || []).find(c => c.id === id); if (listed) listed.ndi_name = name;
    }
    if ('stream_address' in body) {
      // The address of the camera's own stream, which the camera relay fetches and keeps for its camera file
      // (relay.Pulled): kept, never shown; here it only says whether its stream is kept, on its card and readiness.
      const typed = String(body.stream_address || '').trim();
      if (typed && !/^rtsps?:\/\/[^\s\/]+\S*$/i.test(typed)) return answer({ detail: 'Give the address of the camera’s own stream, as its settings page shows it, for example rtsp://192.0.2.10:554/live/av0' }, 400);
      camera.has_stream = done.has_stream = !!typed; done.camera_files = camera.camera_files !== false;
      const line = checks.find(c => c.id === 'capture');
      if (line) Object.assign(line, typed ? { status: 'ok', detail: 'its own stream is kept for its file, 62 Mb/s' }
        : { status: 'warn', detail: 'no file of its own is kept of a recording: give the address of its own stream (Picture & stream) for the camera relay to keep it' });
    }
    if ('keep_stream' in body) {
      // Stop keeping its stream / Keep its stream on its card: the relay stops or starts fetching it; its address stays.
      if (typeof body.keep_stream !== 'boolean') return answer({ detail: 'keep_stream is true or false' }, 400);
      camera.keeps_stream = done.keeps_stream = body.keep_stream; done.camera_files = camera.camera_files !== false; done.recording = !!cams().director?.recording;
      const line = checks.find(c => c.id === 'capture');
      if (line && camera.has_stream) Object.assign(line, body.keep_stream ? { status: 'ok', detail: 'its own stream is kept for its file, 62 Mb/s' }
        : { status: 'warn', detail: 'its own stream is not being kept, so a recording has no file of its own from it: stopped on its card (Keep its stream starts it again)' });
    }
    if ('route' in body) {
      // How its picture reaches OBS (netcams.py): over NDI, or over SRT through the camera relay as a phone's does. Its
      // card, its readiness and its OBS source say which, as the manager's would once OBS's sources were swapped.
      if (!['ndi', 'srt'].includes(body.route)) return answer({ detail: 'route is ndi or srt' }, 400);
      if (cams().director?.on_air === id) return answer({ detail: `${camera.name} is on air: cut away from it first` }, 409);
      if (cams().director?.recording) return answer({ detail: 'Not while the programme is being recorded: its picture and its file of this recording come the way it is set now' }, 409);
      const was = camera.route || 'ndi', relayed = body.route === 'srt', source = camera.telemetry?.obs_source || camera.name;
      camera.route = done.route = body.route; camera.srt_port = done.srt_port = relayed ? 8999 + camera.slot : null; camera.relay = camera.relay !== false;
      if (was !== body.route) done.obs = { swapped: [{ camera: camera.name, from: `${source} (${relayed ? 'NDI' : 'SRT'})`, to: source, scenes: 4 }], left_out: [] };
      if (camera.telemetry) { if (relayed) camera.telemetry.route = 'srt'; else delete camera.telemetry.route; }
      const kept = checks.filter(c => ['delay', 'capture'].includes(c.id) || !['ndi', 'relay', 'encryption', 'source', 'picture'].includes(c.id));
      const lines = relayed
        ? [{ id: 'relay', label: 'Stream', status: camera.srt_sent ? 'ok' : 'fail', detail: camera.srt_sent ? 'calling the camera relay, 31 Mb/s' : `the camera is not calling the camera relay: set its SRT to call this computer on port ${camera.srt_port} (Send it to the relay, on its card; or on the camera’s own page: SRT on, caller, port ${camera.srt_port})` },
           ...(camera.srt_sent ? [{ id: 'encryption', label: 'Encryption', status: camera.srt_keyed ? 'ok' : 'warn', detail: camera.srt_keyed ? 'its stream is encrypted (AES-128), with the passphrase the manager gave it' : 'its stream is not encrypted: anyone on the camera network could watch it, or call in its place while it is away. Send it to the relay from its card to give it a passphrase' }] : []),
           { id: 'source', label: 'OBS source', status: 'ok', detail: `“${source}”, taking it from the camera relay` }]
        : [{ id: 'ndi', label: 'NDI in OBS', status: 'ok', detail: 'OBS has the NDI plugin' }, { id: 'source', label: 'OBS source', status: 'ok', detail: `“${source}”, taking “${camera.ndi_name}”` },
           { id: 'picture', label: 'Picture in OBS', status: 'ok', detail: 'OBS shows its picture' }];
      const timing = kept.find(c => c.id === 'delay'); if (timing) timing.detail = withFrames(camera, timing.detail.split('; ')[0]);
      if (camera.readiness) { camera.readiness.checks = [...lines, ...kept]; camera.readiness.overall = camera.readiness.checks.some(c => c.status === 'fail') ? 'fail' : camera.readiness.checks.some(c => c.status === 'warn') ? 'warn' : 'ok'; }
      if (camera.telemetry) camera.telemetry.streaming = !relayed || !!camera.srt_sent;
    }
    if ('srt' in body) {
      // Send it to the relay / Stop its SRT (tenveo.Tenveo.send_to_relay): the camera's own SRT set over its control
      // address. No camera is told anything here: its card and readiness say what the real one would then show.
      if (!['send', 'stop'].includes(body.srt) || ('encrypt' in body && typeof body.encrypt !== 'boolean')) return answer({ detail: 'srt is send or stop; encrypt is true or false' }, 400);
      if (!camera.has_control) return answer({ detail: 'Give the camera’s control address first, so the manager can reach it' }, 409);
      if (body.srt === 'send' && camera.route !== 'srt') return answer({ detail: 'Choose SRT through the camera relay for it first' }, 409);
      camera.srt_sent = body.srt === 'send'; camera.srt_keyed = camera.srt_sent && body.encrypt !== false;
      done.srt = camera.srt_sent ? 'sent' : 'stopped'; if (camera.srt_sent) { done.encrypted = camera.srt_keyed; done.srt_port = 8999 + camera.slot; }
      if (camera.route === 'srt') {
        const stream = checks.find(c => c.id === 'relay'), rest = (camera.readiness?.checks || []).filter(c => c.id !== 'encryption');
        if (stream) Object.assign(stream, camera.srt_sent ? { status: 'ok', detail: 'calling the camera relay, 31 Mb/s' } : { status: 'fail', detail: `the camera is not calling the camera relay: set its SRT to call this computer on port ${8999 + camera.slot} (Send it to the relay, on its card; or on the camera’s own page: SRT on, caller, port ${8999 + camera.slot})` });
        if (camera.readiness) {
          camera.readiness.checks = camera.srt_sent ? [...rest.slice(0, 1), { id: 'encryption', label: 'Encryption', status: camera.srt_keyed ? 'ok' : 'warn', detail: camera.srt_keyed ? 'its stream is encrypted (AES-128), with the passphrase the manager gave it' : 'its stream is not encrypted: anyone on the camera network could watch it, or call in its place while it is away. Send it to the relay from its card to give it a passphrase' }, ...rest.slice(1)] : rest;
          camera.readiness.overall = camera.readiness.checks.some(c => c.status === 'fail') ? 'fail' : camera.readiness.checks.some(c => c.status === 'warn') ? 'warn' : 'ok';
        }
        if (camera.telemetry) camera.telemetry.streaming = camera.srt_sent;
      }
    }
    if ('clock' in body) {
      // Keep its clock here / Let it keep its own (tenveo.Tenveo.keep_time): its NTP pointed at this computer's time
      // server. No camera is told anything here: its card and readiness say what the real one would then show.
      if (!['keep', 'own'].includes(body.clock)) return answer({ detail: 'clock is keep or own' }, 400);
      if (!camera.has_control) return answer({ detail: 'Give the camera’s control address first, so the manager can reach it' }, 409);
      const kept = body.clock === 'keep';
      camera.clock = { on: true, serving: true, problem: null, kept, asked_ago_s: kept ? 21 : null };
      done.clock = kept ? 'kept' : 'own';
      if (camera.readiness) {
        const line = { id: 'clock', label: 'Clock', status: kept ? 'ok' : 'warn', detail: kept ? 'kept by this computer’s clock (it asked 21 s ago)' : 'its clock is not kept by this computer, so the times it writes into its frames cannot be set beside the phones’: Keep its clock here, on its card' };
        const at = camera.readiness.checks.findIndex(c => c.id === 'clock');
        if (at >= 0) camera.readiness.checks[at] = line; else camera.readiness.checks.push(line);
        camera.readiness.overall = camera.readiness.checks.some(c => c.status === 'fail') ? 'fail' : camera.readiness.checks.some(c => c.status === 'warn') ? 'warn' : 'ok';
      }
    }
    if ('control_address' in body) {
      // The camera's control API address (netcontrol.py): kept, never shown; here it only turns the controls on or off.
      const set = !!String(body.control_address || '').trim();
      camera.has_control = done.has_control = set;
      if (camera.netfollow) { camera.netfollow.controllable = set; camera.netfollow.has_address = set; if (!set) camera.netfollow.armed = false; }
    }
    if ('route' in body || 'srt' in body || 'control_address' in body) netSound();     // whether its stream sends sound, and where its sound is heard, follow these
    save(); return answer(done);
  }
  // Arming the manager's following of a network PTZ camera, and its onboard tracker's mode and framing (netcontrol.py).
  function networkFollowPost(id, body) {
    const camera = cams().cameras.find(c => c.id === id && c.kind === 'network'); if (!camera) return answer({ detail: 'No such network camera' }, 404);
    const nf = camera.netfollow || (camera.netfollow = { modes: ['single', 'autoframe', 'zone', 'stage', 'hybrid'], framings: ['close', 'half', 'full', 'custom'] });
    if ('follow' in body) {
      if (typeof body.follow !== 'boolean') return answer({ detail: 'follow is true or false' }, 400);
      if (body.follow && !camera.has_control) return answer({ detail: 'Give the camera’s control address first, so the manager can reach it' }, 409);
      nf.armed = body.follow; nf.state = body.follow ? 'following' : null; nf.why = body.follow ? 'aimed at the stage area; the camera frames its own subject there' : null;
    }
    // The phone mounted beside it, and lining the two up (Set): as the manager checks them.
    const beside = nf.beside || (nf.beside = { camera: null, name: null, set: false, lined: null, tilt_known: false, choices: cams().cameras.filter(c => c.kind !== 'network').map(c => ({ id: c.id, name: c.name })) });
    if ('beside' in body) {
      const phone = cams().cameras.find(c => c.id === body.beside && c.kind !== 'network');
      if (body.beside !== null && !phone) return answer({ detail: 'beside is a phone camera here, or null for none' }, 400);
      Object.assign(beside, { camera: phone ? phone.id : null, name: phone ? phone.name : null, set: false, lined: phone ? 'map' : null, tilt_known: false });
    }
    if ('beside_set' in body) {
      if (typeof body.beside_set !== 'boolean') return answer({ detail: 'beside_set is true or false' }, 400);
      if (!beside.camera) return answer({ detail: 'Choose its Director View camera (the phone mounted beside it) first' }, 409);
      Object.assign(beside, { set: body.beside_set, lined: body.beside_set ? 'set' : 'map', tilt_known: body.beside_set });
    }
    if (nf.armed && beside.camera && ('beside' in body || 'beside_set' in body)) nf.why = `aimed at where ${beside.name}, beside it, sees them; the camera frames its own subject there`;
    for (const key of ['mode', 'framing']) if (key in body) {
      const allowed = key === 'mode' ? nf.modes : nf.framings;
      if (!allowed.includes(body[key])) return answer({ detail: `the ${key === 'mode' ? 'tracker’s mode' : 'framing'} is ${allowed.join(', ')}` }, 400);
      nf[key] = body[key];
    }
    save(); return answer({ camera_id: id, follow: nf.armed, mode: nf.mode, framing: nf.framing });
  }
  function renamePost(id, body) {
    // As the manager does: 1 to 80 characters, no two cameras alike. Other pages keep the recorded name until Start over.
    const camera = cams().cameras.find(c => c.id === id); if (!camera) return answer({ detail: 'No such camera' }, 404);
    const name = String(body.name || '').split(/\s+/).filter(Boolean).join(' ');
    if (name.length < 1 || name.length > 80) return answer({ detail: 'Give the camera a name of 1 to 80 characters' }, 400);
    if (cams().cameras.some(c => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) return answer({ detail: `There is already a camera called ${name}` }, 409);
    const was = camera.name; camera.name = name;
    // OBS takes the new name too (scenes.rename): its source, its scene and its split screens, and a default shot naming one.
    const scenes = {};
    if (was !== name) {
      scenes[`Cam ${was}`] = `Cam ${name}`;
      for (const other of cams().cameras.filter(c => c.id !== id)) {
        scenes[`Split ${was} + ${other.name}`] = `Split ${name} + ${other.name}`; scenes[`Split ${other.name} + ${was}`] = `Split ${other.name} + ${name}`;
      }
      const d = director(); for (const key of ['default_shot', 'scene']) if (d[key] in scenes) d[key] = scenes[d[key]];
    }
    save();
    return answer({ camera_id: id, name, was, obs: was === name ? { sources: {}, scenes: {}, skipped: [] } : { sources: { [was]: name }, scenes: { [`Cam ${was}`]: `Cam ${name}` }, skipped: [] } });
  }
  function gimbalStagePost(id, body) {
    // Aiming from the stage (stageaim.py): Set keeps the angles it reports now as the middle of the stage; Centre stage
    // turns it back to them; Forget drops them. As the manager answers, from the simulated phone's report.
    const camera = cams().cameras.find(c => c.id === id); if (!camera) return answer({ detail: 'No such camera' }, 404);
    const g = camera.gimbal, a = camera.telemetry?.gimbal?.attitude;
    if (!g?.stage) return answer({ detail: 'This camera’s gimbal cannot be aimed from the stage' }, 409);
    if (!['calibrate', 'centre', 'forget'].includes(body.action)) return answer({ detail: 'action is calibrate, centre or forget' }, 400);
    if (body.action === 'forget') { Object.assign(g.stage, { calibrated: false, at: null, state: null, why: null }); S.gimbalCentre = null; }
    else if (body.action === 'calibrate') {
      if (!a) return answer({ detail: 'Gimbal: the gimbal is not reporting its angles' }, 409);
      S.gimbalCentre = { pan: a.pan, tilt: a.tilt };
      Object.assign(g.stage, { calibrated: true, at: now() });
      note('Calibrated: the manager now turns this gimbal towards whoever the wide shot sees, when it loses them. In the demo the pictures are drawn, so nobody is found in them.');
    } else {
      if (!g.stage.calibrated) return answer({ detail: 'Calibrate it first: aim it at the middle of the stage and press Set' }, 409);
      const centre = S.gimbalCentre || { pan: 0, tilt: -6 };
      for (const x of [a, g.attitude].filter(Boolean)) { x.pan = centre.pan; x.tilt = centre.tilt; }
    }
    save();
    return answer(g.stage);
  }
  function gimbalPlanPost(id, body) {
    // A gimbal camera's follow plan (gimbalpick.py), from its card or the Operate page: what takes over, whom it follows in
    // what order, and following by the plan on or off. As the manager answers; nothing turns, the pictures are drawn.
    const camera = cams().cameras.find(c => c.id === id); if (!camera) return answer({ detail: 'No such camera' }, 404);
    const g = camera.gimbal; if (!g?.plan) return answer({ detail: 'This camera’s gimbal cannot follow performers' }, 409);
    for (const k of ['solos', 'prominent', 'anyone', 'zoom']) if (k in body) { if (typeof body[k] !== 'boolean') return answer({ detail: 'solos, prominent, anyone and start are true or false' }, 400); g.plan[k] = body[k]; }
    if (Array.isArray(body.order)) {
      const names = Object.fromEntries((g.choices || []).map(c => [c.id, c.name]));
      if (body.order.some(o => !names[o])) return answer({ detail: 'order is a list of enrolled, consenting performers, while recognition is on' }, 400);
      g.plan.order = body.order.map(o => ({ id: o, name: names[o] })); g.plan.count = body.order.length;
      for (const c of g.choices || []) c.chosen = body.order.includes(c.id);
    }
    if ('start' in body) {
      for (const x of [g, camera.telemetry?.gimbal].filter(Boolean)) x.follow = body.start ? { state: 'following', hands_on: false, by: 'face', pace: x.follow?.pace || 'normal' } : null;
      if (body.start) note('In the demo the camera says it follows by its plan, but the pictures are drawn, so nobody is recognised and nothing turns.');
    }
    const first = g.plan.order?.[0];
    g.performer = g.follow && (g.plan.count || g.plan.anyone) ? (first ? { name: first.name, seen_seconds: 0.6, why: null, reason: 'first in its order', anyone: false } : { name: null, seen_seconds: null, why: null, reason: 'anyone in view (none of its performers is)', anyone: true }) : null;
    save();
    return answer({ plan: g.plan, outcome: null });
  }
  function gimbalHomePost(id, body) {
    // A gimbal camera's home position: Set keeps the angles it reports now, Home turns it back (and stops following).
    const camera = cams().cameras.find(c => c.id === id); if (!camera) return answer({ detail: 'No such camera' }, 404);
    // A network PTZ camera's home is one of its own presets (netcontrol.py): set where it points, and gone back to.
    if (camera.kind === 'network' && camera.netfollow) {
      if (!camera.has_control) return answer({ detail: `${camera.name} has no control address: give it on its card (Cameras) first` }, 409);
      if (body.action === 'forget') camera.netfollow.home = { set: false, preset: null };
      if (body.action === 'set') camera.netfollow.home = { set: true, preset: 60 };
      save();
      return answer({ home: camera.netfollow.home, did: body.action === 'set' ? `${camera.name}: home set where it points now (kept on the camera as preset 60)` : body.action === 'go' ? `${camera.name}: turning to its home position` : undefined });
    }
    const g = camera.gimbal, a = camera.telemetry?.gimbal?.attitude || g?.attitude;
    if (!g?.home) return answer({ detail: 'Gimbal: the camera app cannot turn to a position' }, 409);
    if (!['set', 'go', 'forget', 'find'].includes(body.action)) return answer({ detail: 'action is set, go, forget or find' }, 400);
    if (body.action === 'find') {
      // Find home (matchhome.py): the demonstration manager kept the room as its home was set, before its phone last
      // restarted; the drawn picture matches it, so home is where it points now, and it lines up again.
      if (!g.home.findable) return answer({ detail: `${camera.name}: its home and positions already line up (nothing was kept before the phone restarted)` }, 409);
      const pan = a?.pan ?? 0;
      g.home = { ...g.home, pan, stale: false, findable: false };
      for (const x of [camera.telemetry?.gimbal, g].filter(Boolean)) { x.follow = null; if (x.attitude) { x.attitude.pan = pan; x.attitude.tilt = g.home.tilt; } }
      g.performer = null; save();
      note('In the demo the pictures are drawn, so the camera does not move; on a real gimbal it stops, zooms out, turns to check and ends at home.');
      return answer({ did: `${camera.name}: found from its home (294 features matched, checked close up); its home lines up again; it is at home, not following`, home: g.home });
    }
    if (body.action === 'forget') g.home = { set: false };
    else if (body.action === 'set') { if (!a) return answer({ detail: 'Gimbal: the phone is not reporting where it points' }, 409); g.home = { set: true, pan: a.pan, tilt: a.tilt, zoom_percent: camera.telemetry?.zoom_live_percent || camera.telemetry?.zoom_percent || null, stale: false, findable: false }; }
    else {
      if (!g.home.set) return answer({ detail: 'No home position yet: aim it, then Set home' }, 409);
      for (const x of [camera.telemetry?.gimbal, g].filter(Boolean)) { x.follow = null; if (x.attitude) { x.attitude.pan = g.home.pan; x.attitude.tilt = g.home.tilt; } }
      g.performer = null; pictureChecked(camera, 'its home');
      note('In the demo the gimbal says it is back home, but the pictures are drawn, so nothing moves. On a real gimbal, once it is there its picture is matched against the room kept at Set home, and what is left is turned off.');
    }
    save();
    return body.action === 'go' ? answer({ state: 'SUCCEEDED', demo: true }) : answer({ home: g.home });
  }
  // ---- saved gimbal targets (gimbaltargets.py): kept for each kind of event, as the manager keeps them; "Go" and a
  // target called aloud set the simulated phone's angles there, "Back" puts back what it was doing. --------------------
  function targetState(camera, kind = mode()) {
    const every = S.targets = S.targets || {}, here = every[kind] = every[kind] || {};
    if (!(camera.id in here)) here[camera.id] = copy(camera.gimbal?.targets || null);
    return here[camera.id];
  }
  function targetGo(camera, target, by) {
    const t = targetState(camera), g = camera.gimbal, a = camera.telemetry?.gimbal?.attitude || g.attitude;
    S.targetWas = S.targetWas || {};
    if (!t.away) S.targetWas[camera.id] = { pan: a?.pan, tilt: a?.tilt, follow: g.follow, performer: g.performer, zoom: camera.telemetry?.zoom_percent };
    for (const x of [camera.telemetry?.gimbal, g].filter(Boolean)) { x.follow = null; if (x.attitude) { x.attitude.pan = target.pan; x.attitude.tilt = target.tilt; } }
    g.performer = null;
    if (target.zoom_percent && camera.telemetry) camera.telemetry.zoom_percent = target.zoom_percent;
    t.away = { id: target.id, name: target.name, since: now(), by };
    camera.gimbal.targets = copy(t); pictureChecked(camera, `“${target.name}”`);
    return `${camera.name}: turning to ${target.name}${target.zoom_percent ? `, zooming to ${(target.zoom_percent / 100).toFixed(1)}x` : ''}, then checking it by what it sees`;
  }
  // The picture check after Home or Go here (Manager.picture_check): as a real one would say of a sensor drifted a little.
  function pictureChecked(camera, name) {
    camera.gimbal.checked = { key: 'demo', name, checked: true, turned: true, off_pan: -1.4, off_tilt: 0.6, left_pan: 0.1, left_tilt: -0.2, matches: 312, busy: false, ago_seconds: 0, at: now() };
  }
  // The way back: to the spot remembered live ("remember where we are") when there is one, else as before the first target.
  function targetBack(camera) {
    const t = targetState(camera), g = camera.gimbal, spot = t?.spot, was = spot ? { pan: spot.pan, tilt: spot.tilt, zoom: spot.zoom_percent, follow: spot.followWas, performer: spot.performerWas } : (S.targetWas || {})[camera.id] || {};
    if (!t?.away && !spot) return null;
    for (const x of [camera.telemetry?.gimbal, g].filter(Boolean)) { x.follow = was.follow || null; if (x.attitude && was.pan != null) { x.attitude.pan = was.pan; x.attitude.tilt = was.tilt; } }
    g.performer = was.performer || null;
    if (was.zoom && camera.telemetry) camera.telemetry.zoom_percent = was.zoom;
    t.away = null; camera.gimbal.targets = copy(t);
    return `${camera.name}: ${spot ? 'to the spot remembered, ' : ''}${was.follow ? 'following again' : 'back where it was'}`;
  }
  function targetRemember(camera, by) {
    const t = targetState(camera), g = camera.gimbal, a = camera.telemetry?.gimbal?.attitude || g.attitude, was = t.away ? (S.targetWas || {})[camera.id] || {} : { follow: g.follow, performer: g.performer };
    if (!a) return null;
    const zoom = camera.telemetry?.zoom_percent || null;
    t.spot = { pan: a.pan, tilt: a.tilt, zoom_percent: zoom, following: !!(was.follow || was.performer), at: now(), ago_seconds: 0, by, stale: false, followWas: was.follow || null, performerWas: was.performer || null };
    camera.gimbal.targets = copy(t);
    return `${camera.name}: remembered where it is (pan ${a.pan}°${zoom ? `, ${(zoom / 100).toFixed(1)}x` : ''}${t.spot.following ? ', following' : ''}): the way back comes here`;
  }
  // Tracking and the zoom switched off and on live (autoswitch.py), as the manager answers POST /api/auto: per camera,
  // or for every camera, which overrides each camera's own while off. Off, a following gimbal stops following (and
  // follows again when switched on); the zoom holds. Nothing moves in the demo: the pictures are drawn.
  const autoOn = (kind, id) => { const a = cams().auto?.[kind]; return !a || (a.all && !a.off.includes(id)); };
  const autoWhy = (kind, id) => { const a = cams().auto[kind], word = kind === 'tracking' ? 'Tracking' : 'Auto zoom'; return !a.all ? `${word} is switched off for every camera` : `${word} is switched off for this camera`; };
  const autoHeld = () => { const a = cams().auto.tracking; a.held = a.held || {}; return a.held; };
  function autoPost(body) {
    const auto = cams().auto; if (!auto) return answer({ detail: 'Not in this demo' }, 404);
    const whole = body.whole === true;
    if (whole && (body.kind !== 'zoom' || body.on === true)) return answer({ detail: 'whole is for the zoom' }, 400);
    if (whole) body = { ...body, on: false };
    if (!['tracking', 'zoom'].includes(body.kind) || typeof body.on !== 'boolean') return answer({ detail: 'Give kind (tracking or zoom) and on (true or false), and camera_id for one camera' }, 400);
    const ids = cams().cameras.filter(c => c.in_use !== false).map(c => c.id), id = body.camera_id;
    if (id !== undefined && !ids.includes(id)) return answer({ detail: 'no such camera in use here' }, 404);
    const mine = auto[body.kind], before = Object.fromEntries(ids.map(c => [c, autoOn(body.kind, c)]));
    if (id === undefined) mine.all = body.on;
    else mine.off = body.on ? mine.off.filter(c => c !== id) : [...new Set([...mine.off, id])];
    for (const c of ids) mine.cameras[c] = { on: mine.all && !mine.off.includes(c), own: !mine.off.includes(c) };
    if (body.kind === 'tracking') for (const c of ids) {
      if (before[c] === mine.cameras[c].on) continue;
      const camera = cams().cameras.find(x => x.id === c), g = camera.gimbal;
      // A network PTZ camera's onboard tracker (netcontrol.py): on or off, no phone to follow a face.
      if (camera.kind === 'network') { if (camera.netfollow) { camera.netfollow.tracking_on = mine.cameras[c].on; camera.netfollow.tracking = mine.cameras[c].on; camera.netfollow.state = mine.cameras[c].on ? (camera.netfollow.armed ? 'following' : null) : 'waiting'; if (!mine.cameras[c].on) camera.netfollow.why = 'its tracker is off'; } continue; }
      if (!g) continue;
      if (!mine.cameras[c].on) { if (g.follow) { autoHeld()[c] = { following: true, performer: false }; g.follow = null; if (camera.telemetry?.gimbal) camera.telemetry.gimbal.follow = null; } }
      else if (!g.follow) { delete autoHeld()[c]; g.follow = { state: 'following', hands_on: false, by: 'face', pace: 'normal' }; if (camera.telemetry?.gimbal) camera.telemetry.gimbal.follow = { ...g.follow }; }
    }
    const word = body.kind === 'tracking' ? 'Tracking' : 'Auto zoom', whom = id === undefined ? 'every camera' : named(id);
    const still = id !== undefined && body.on && !mine.all ? ` (still off: ${autoWhy(body.kind, id).toLowerCase()})` : '';
    note(body.kind === 'tracking' ? 'In the demo nothing turns: the pictures are drawn. With a real gimbal it stops where it points, and follows again from there.'
      : whole ? 'In the demo the pictures are drawn. Live, the picture glides out to the whole of it and stays there until Auto zoom is on again.'
      : 'In the demo the pictures are drawn. Live, the crop in OBS holds where it is (or as you frame it by hand in OBS), and frames from there once switched on.');
    save(); return answer({ did: whole ? `${id === undefined ? 'Every camera' : named(id)}: whole picture; ${word} off for ${whom}` : `${word} ${body.on ? 'on' : 'off'} for ${whom}${still}`, auto });
  }
  // ---- remote keys (remotekeys.py): the keys set out are kept for the visit; pressing one does its steps here as the
  // manager would, with the cameras and gimbal targets of the demo (a wait is not waited for). ---------------------------
  function remoteRead() {
    const base = S.answers['/api/remote']; if (!base) return null;
    const cameras = cams().cameras.map(c => {
      const t = c.gimbal?.targets ? targetState(c) : null;
      return { id: c.id, name: c.name, slot: c.slot, online: c.online !== false, point: !!t, targets: t ? t.list.map(x => ({ id: x.id, name: x.name, stale: !!x.stale })) : [],
               on_target: t?.away?.id || null, home: !!c.gimbal?.home?.set };
    });
    const d = director();
    return { ...base, layout: S.remoteLayout || base.layout, cameras, on_air: d.pair ? null : d.on_air, auto: !!d.enabled,
             mode_name: S.answers['/api/event-mode']?.modes?.find(m => m.id === mode())?.short || base.mode_name, address: null };
  }
  function remotePost(body) {
    const l = body.layout, base = remoteRead();
    if (!l || !base || !Array.isArray(l.keys) || l.keys.length > base.most_keys) return answer({ detail: `There are at most ${base?.most_keys} keys` }, 400);
    for (const k of l.keys) {
      if (!Array.isArray(k.steps) || !k.steps.length || k.steps.length > base.most_steps) return answer({ detail: `A key has 1 to ${base.most_steps} steps` }, 400);
      k.id = k.id || Math.random().toString(16).slice(2, 10); k.label = String(k.label || '').trim().slice(0, 24);
    }
    S.remoteLayout = copy(l); save();
    return answer(remoteRead());
  }
  function remotePress(body) {
    const key = remoteRead()?.layout.keys.find(k => k.id === body.key);
    if (!key) return answer({ detail: 'No such key: the keys were changed, so reload the page' }, 404);
    const did = []; let failed = null;
    for (const step of key.steps) {
      const camera = step.camera ? cams().cameras.find(c => c.id === step.camera) : null;
      if (step.camera && !camera) { failed = 'that camera is no longer paired'; break; }
      if (step.do === 'take') { cutTo(step.camera, true); const d = director(); d.hold_until = d.enabled ? now() + 10 : null; did.push(`${camera.name} on air`); }
      else if (step.do === 'target') {
        const target = camera.gimbal?.targets ? targetState(camera).list.find(x => x.id === step.target) : null;
        if (!target) { failed = `${camera.name} has no such target`; break; }
        did.push(targetGo(camera, target, 'operator'));
      } else if (step.do === 'back') { const back = camera.gimbal?.targets ? targetBack(camera) : null; if (!back) { failed = 'no camera is on a saved target or has a spot remembered'; break; } did.push(back); }
      else if (step.do === 'home') {
        if (!camera.gimbal?.home?.set) { failed = `${camera.name} to its home position: No home position yet: aim it, then Set home`; break; }
        const g = camera.gimbal, h = g.home; for (const x of [camera.telemetry?.gimbal, g].filter(Boolean)) { x.follow = null; if (x.attitude) { x.attitude.pan = h.pan; x.attitude.tilt = h.tilt; } }
        if (g.targets) { targetState(camera).away = null; g.targets = copy(targetState(camera)); }
        did.push(`${camera.name} turning home`);
      } else if (step.do === 'auto') { const d = director(); d.enabled = step.on === 'toggle' ? !d.enabled : !!step.on; S.nextCut = now() + 6; did.push(`automatic choosing ${d.enabled ? 'on' : 'off'}`); }
    }
    if (key.steps.some(s => s.do === 'target')) note('In the demo the gimbal says it has turned, but the pictures are drawn, so nothing moves.');
    save();
    return answer({ did, failed, remote: remoteRead() });
  }
  // A network PTZ camera's named shots are its own presets (netcontrol.py): no pan/tilt, never stale, recalled by name.
  function networkTargetPost(camera, body) {
    const t = camera.netfollow?.targets; if (!t) return answer({ detail: 'No such network camera' }, 404);
    if (!['save', 'go', 'delete', 'back', 'change'].includes(body.action)) return answer({ detail: 'action is save, go, delete, back or change' }, 400);
    if (!camera.has_control) return answer({ detail: 'Give the camera’s control address first, so its presets can be saved on the camera' }, 409);
    const tidy = text => String(text || '').split(/\s+/).join(' ').trim().slice(0, 40);
    const target = t.list.find(x => x.id === body.id);
    if (['go', 'delete', 'change'].includes(body.action) && !target) return answer({ detail: 'No such target' }, 404);
    if (body.action === 'go') { t.away = { id: target.id, name: target.name, since: now(), by: 'operator' }; save(); note('In the demo the camera says it is showing the preset; the pictures are drawn, so nothing moves.'); return answer({ did: `${camera.name}: showing ${target.name}`, targets: t }); }
    if (body.action === 'back') { if (!t.away) return answer({ detail: 'no camera is on a saved target or has a spot remembered' }, 409); t.away = null; save(); return answer({ did: `${camera.name}: following again`, targets: t }); }
    if (body.action === 'delete') { t.list = t.list.filter(x => x.id !== target.id); if (t.away?.id === target.id) t.away = null; save(); return answer({ targets: t }); }
    if (body.action === 'change') { const name = 'name' in body ? tidy(body.name) : null; if (name) target.name = name; save(); return answer({ targets: t }); }
    const name = tidy(body.name); if (!name) return answer({ detail: 'Give the target a name: what it shows, as you will say it ("the pot")' }, 400);
    if (t.list.some(x => x.name.toLowerCase() === name.toLowerCase())) return answer({ detail: `${camera.name} already has a target called ${name}` }, 409);
    if (t.list.length >= (t.most || 12)) return answer({ detail: `${camera.name} has ${t.most || 12} targets already: delete one first` }, 409);
    const used = new Set(t.list.map(x => x.preset)); let preset = 1; while (used.has(preset)) preset++;
    t.list.push({ id: 't' + Math.random().toString(36).slice(2, 8), name, phrases: [], preset, stale: false });
    save(); note('In the demo the camera says the preset is saved; the pictures are drawn, so nothing moves.');
    return answer({ did: `${camera.name}: ${name} saved as preset ${preset}`, targets: t });
  }
  function gimbalTargetPost(id, body) {
    const camera = cams().cameras.find(c => c.id === id); if (!camera) return answer({ detail: 'No such camera' }, 404);
    if (camera.kind === 'network') return networkTargetPost(camera, body);
    const t = camera.gimbal?.targets ? targetState(camera) : null;
    if (!t) return answer({ detail: 'Gimbal: the camera app cannot turn to a position' }, 409);
    if (!['save', 'update', 'change', 'delete', 'go', 'back', 'remember', 'clear'].includes(body.action)) return answer({ detail: 'action is save, update, change, delete, go, back, remember or clear' }, 400);
    const tidy = text => String(text || '').split(/\s+/).join(' ').trim().slice(0, 40);
    const lead = /^(?:show(?:\s+(?:me|us))?|let's\s+see|lets\s+see|cut\s+to|go\s+to|give\s+me)\s+(?:the\s+)?/i;
    const phrases = list => [...new Set((list || []).map(p => tidy(p).replace(lead, '')).filter(Boolean))].slice(0, 6);
    const target = t.list.find(x => x.id === body.id);
    if (['update', 'change', 'delete', 'go'].includes(body.action) && !target) return answer({ detail: 'No such target' }, 404);
    const name = 'name' in body ? (tidy(body.name).replace(lead, '') || tidy(body.name)) : null;
    if (name !== null && !name) return answer({ detail: 'A name is 1 to 40 characters' }, 400);
    if (name && t.list.some(x => x.name.toLowerCase() === name.toLowerCase() && x.id !== body.id)) return answer({ detail: `${camera.name} already has a target called ${name}` }, 409);
    let did = null;
    if (body.action === 'back') { did = targetBack(camera); if (!did) return answer({ detail: 'no camera is on a saved target or has a spot remembered' }, 409); }
    else if (body.action === 'remember') { did = targetRemember(camera, 'operator'); if (!did) return answer({ detail: `${camera.name}: its phone is not reporting where it points` }, 409); }
    else if (body.action === 'clear') t.spot = null;
    else if (body.action === 'go') { did = targetGo(camera, target, 'operator'); note('In the demo the gimbal says it has turned, but the pictures are drawn, so nothing moves.'); }
    else if (body.action === 'delete') t.list = t.list.filter(x => x.id !== target.id);
    else if (body.action === 'change') Object.assign(target, name ? { name } : {}, 'phrases' in body ? { phrases: phrases(body.phrases) } : {});
    else if (body.action === 'update') {
      // Update to here (the Operate page): where it points now and its zoom, under its own name.
      const a = camera.telemetry?.gimbal?.attitude || camera.gimbal.attitude; if (!a) return answer({ detail: 'Gimbal: the phone is not reporting where it points' }, 409);
      Object.assign(target, { pan: a.pan, tilt: a.tilt, zoom_percent: camera.telemetry?.zoom_percent || null, stale: false }, name ? { name } : {});
      did = `${camera.name}: ${target.name} updated to where it points now`;
    }
    else {
      if (!name) return answer({ detail: 'Give the target a name: what it shows, as you will say it ("the pot")' }, 400);
      if (t.list.length >= t.most) return answer({ detail: `${camera.name} has ${t.most} targets already: delete one first` }, 409);
      const a = camera.telemetry?.gimbal?.attitude || camera.gimbal.attitude; if (!a) return answer({ detail: 'Gimbal: the phone is not reporting where it points' }, 409);
      t.list.push({ id: Math.random().toString(16).slice(2, 10), name, phrases: phrases(body.phrases), pan: a.pan, tilt: a.tilt, zoom_percent: camera.telemetry?.zoom_percent || null, stale: false });
      did = `${camera.name}: ${name} saved at where it points now`;
    }
    camera.gimbal.targets = copy(t);
    save();
    return answer({ ...(did ? { did } : {}), targets: camera.gimbal.targets });
  }
  // A phrase as the manager hears it: a saved target called first ("show the pot"), or the way back; matched as shots are.
  function targetsRead() {
    const recorded = ((S.kinds[mode()] || {})['/api/voice'] || S.answers['/api/voice'])?.targets; if (!recorded) return null;
    const on = (S.voice?.targetsOn || {})[mode()], back = (S.voice?.back || {})[mode()];
    const cameras = cams().cameras.filter(c => c.gimbal?.targets).map(c => ({ id: c.id, name: c.name, targets: targetState(c).list.map(x => ({ id: x.id, name: x.name, phrases: [x.name, ...x.phrases].map(p => ({ phrase: p, shared: false })) })) })).filter(c => c.targets.length);
    const gimballed = cams().cameras.filter(c => c.gimbal?.targets && c.online !== false);
    const onTarget = gimballed.filter(c => targetState(c).away).map(c => c.id);
    const away = onTarget.length ? onTarget : gimballed.filter(c => targetState(c).spot).map(c => c.id);
    const switched = on === undefined ? recorded.switched_on : on;
    return { ...recorded, switched_on: switched, on: switched && (cameras.length > 0 || gimballed.length > 0), cameras, away, gimballed: gimballed.map(c => c.id), ...(back ? { back, back_own: true } : {}) };
  }
  function targetCall(text, entry) {
    const t = targetsRead(); if (!t?.on) return null;
    const table = { cameras: [...t.cameras.flatMap(c => c.targets.map(x => ({ id: `${c.id}/${x.id}`, name: x.name, phrases: x.phrases.map(p => ({ ...p, source: 'own' })) }))),
      { id: 'back', name: 'the way back', phrases: t.back.map(p => ({ phrase: p, source: 'own', shared: false })) },
      { id: 'remember', name: 'a spot to come back to', phrases: (t.remember || []).map(p => ({ phrase: p, source: 'own', shared: false })) },
      { id: 'home', name: 'the home position', phrases: (t.home || []).map(p => ({ phrase: p, source: 'own', shared: false })) }] };
    const call = shotMatch(text, table);
    if (!call.id) return call.why;
    if (call.id === 'back') {
      const done = t.away.map(id => targetBack(cams().cameras.find(c => c.id === id))).filter(Boolean);
      if (!done.length) return `heard “${call.phrase}”, but no camera is on a saved target or has a spot remembered`;
      entry.did = done.join('; ');
    } else if (call.id === 'home') {
      // As the manager's target_home: the gimbal camera on air with a home position, else the only one with one.
      const homed = t.gimballed.filter(id => cams().cameras.find(c => c.id === id)?.gimbal?.home?.set);
      const chosen = homed.filter(id => id === director().on_air).length ? [director().on_air] : homed;
      if (chosen.length !== 1) return `heard “${call.phrase}”, but ${chosen.length ? 'which camera? put the one to send home on air' : 'no connected gimbal camera has a home position (Set home on its card)'}`;
      const camera = cams().cameras.find(c => c.id === chosen[0]), home = camera.gimbal.home;
      if (home.stale) return `heard “${call.phrase}”, but the phone has restarted since Set home`;
      for (const x of [camera.telemetry?.gimbal, camera.gimbal].filter(Boolean)) { x.follow = null; if (x.attitude) { x.attitude.pan = home.pan; x.attitude.tilt = home.tilt; } }
      camera.gimbal.performer = null;
      const st = targetState(camera); if (st) { st.away = null; camera.gimbal.targets = copy(st); }
      entry.did = `${camera.name}: back home (pan ${home.pan}°, tilt ${home.tilt}°), not following`;
    } else if (call.id === 'remember') {
      // The gimbal camera on air, else the only one that can turn: as the manager's target_remember chooses.
      const onAir = t.gimballed.filter(id => id === director().on_air), chosen = onAir.length ? onAir : t.gimballed;
      if (chosen.length !== 1) return `heard “${call.phrase}”, but ${chosen.length ? 'which camera? put the one to remember on air' : 'no gimbal camera can turn to a position'}`;
      entry.did = targetRemember(cams().cameras.find(c => c.id === chosen[0]), 'voice');
      if (!entry.did) return `heard “${call.phrase}”, but its phone is not reporting where it points`;
    } else {
      const [cid, tid] = call.id.split('/'), camera = cams().cameras.find(c => c.id === cid);
      entry.did = targetGo(camera, targetState(camera).list.find(x => x.id === tid), 'voice');
      const state = voiceRead();
      if (state?.shots.on && director().usable.includes(cid) && director().on_air !== cid) { cutTo(cid, true); entry.did += `; on air once ${camera.name} is there`; }
    }
    entry.kind = 'target'; save();
    return '';
  }
  function gimbalPerformerPost(id, body) {
    // One performer by name: the plan's order becomes just them, and it follows by the plan.
    return gimbalPlanPost(id, body.performer ? { order: [body.performer], start: true } : { order: [], start: false });
  }
  // The Operate page's live feeds: the demo's drawn stills (operate.js asks for these when it is here).
  window.concertDemo = Object.assign(window.concertDemo || {}, { feed: id => `/api/colour/preview/${encodeURIComponent(id)}` });
  let gimbalNoted = false;
  function command(id, body) {
    const camera = cams().cameras.find(c => c.id === id); if (!camera) return answer({ detail: 'No such camera' }, 404);
    if (body.command === 'gimbal.follow' && body.parameters?.on && !autoOn('tracking', id)) {
      autoHeld()[id] = { following: true, performer: false }; save();
      return answer({ detail: `${autoWhy('tracking', id)}: it follows once tracking is switched on again` }, 409);
    }
    const t = camera.telemetry = camera.telemetry || {}, capture = t.capture = t.capture || {};
    const what = body.command;
    if (camera.kind === 'network' && ['stream.start', 'stream.stop'].includes(what)) {
      // A network camera takes no command: the manager starts or stops its stream itself (Manager.network_stream).
      // Stopped, nothing of it reaches the computer: its readiness says so in place of its checks, kept for Start.
      const stop = what === 'stream.stop';
      t.stream_stopped = stop; t.streaming = !stop;
      if (stop && camera.readiness && !camera.readinessBeforeStop) {
        camera.readinessBeforeStop = camera.readiness;
        camera.readiness = { overall: 'warn', checks: [{ id: 'stream', label: 'Stream', status: 'warn', detail: 'stopped (Stop stream): nothing of it reaches this computer, and the director does not choose it. Start stream brings it back; its timing is then measured again' }] };
      } else if (!stop && camera.readinessBeforeStop) { camera.readiness = camera.readinessBeforeStop; delete camera.readinessBeforeStop; }
      save();
      return answer({ id: body.request_id || 'demo', camera_id: id, state: 'SUCCEEDED', result: { accepted: true, state: 'SUCCEEDED', stream_stopped: stop, demo: true }, created: now() });
    }
    if (what === 'stream.start') { t.streaming = true; capture.streamRequested = true; t.armed = true; }
    else if (what === 'stream.stop') { t.streaming = false; capture.streamRequested = false; }
    else if (what === 'camera.arm') t.armed = true;
    else if (what === 'camera.disarm') { t.armed = false; t.streaming = false; t.recording = false; capture.streamRequested = false; }
    else if (what === 'recording.start') { t.recording = true; t.armed = true; }
    else if (what === 'recording.stop') t.recording = false;
    else if (what === 'cooler.settings') {
      // As the simulated phone does: the fan choice, a manual level, a shutdown timer; the lights are always kept off.
      const p = body.parameters || {};
      for (const c of [t.cooler, camera.cooler].filter(x => x && typeof x === 'object')) {
        if (p.fan) { c.fan = p.fan; c.fan_mode = p.fan === 'overclock_streaming' ? 'smart' : p.fan; c.fan_speed = p.fan === 'manual' ? (p.level || c.fan_level || 3) : null; }
        if (p.level) { c.fan_level = p.level; if (c.fan === 'manual') c.fan_speed = p.level; }
        if ('shutdown' in p) c.shutdown = p.shutdown || null;
        if (p.look) note('In the demo no other cooler is near: Move here takes one from another camera.');
        // Its fan speed as measured on a real one in each mode, and the line the card shows, as the manager writes it.
        const level = c.fan_level || 3;
        c.fan_rpm = { silent: 3050, smart: 3560, overclock: 5800, overclock_streaming: 5800, manual: 3930 + (level - 1) * 470 }[c.fan] || c.fan_rpm;
        const mode = { overclock_streaming: 'overclock while streaming', manual: `fixed speed ${level}` }[c.fan] || c.fan;
        if (typeof c.summary === 'string') c.summary = c.summary.replace(/^Cooler: [^,]*, [\d,]+ rpm/, `Cooler: ${mode}, ${c.fan_rpm.toLocaleString('en')} rpm`);
      }
    }
    else if (what === 'settings.update' && 'rotation' in (body.parameters || {})) {
      // The picture turned round; in the demo the pictures are drawn, so they stay as they are.
      t.rotation = body.parameters.rotation; note('In the demo the pictures are drawn, so they are not turned round.');
    }
    else if (what === 'settings.update' && ['h264', 'hevc'].includes((body.parameters || {}).video_codec)) {
      // The stream's codec (docs/HEVC_CAMERAS.md), at that codec's usual rate for the size; kept, as the phone keeps it.
      t.video_codec = body.parameters.video_codec;
      t.video_bitrate_mbps = t.video_codec === 'hevc' ? (t.video_height >= 2160 ? 15 : t.video_height >= 1440 ? 8 : 4) : (t.video_height >= 2160 ? 25 : t.video_height >= 1440 ? 12 : 7);
    }
    else if (what === 'settings.update' && 'latency_ms' in (body.parameters || {})) {
      // The SRT latency the phone asks for: kept, as the phone keeps it; in the demo nothing is sent over Wi-Fi.
      capture.srtLatencyMs = t.srt_latency_ms = Number(body.parameters.latency_ms);
    }
    else if (what.startsWith('gimbal.')) {
      // As the simulated phone does: it says it is turning while an arrow is held, and keeps which way its axes go.
      // Nothing turns: the pictures are drawn.
      const p = body.parameters || {};
      for (const g of [t.gimbal, camera.gimbal].filter(x => x && typeof x === 'object')) {
        if (what === 'gimbal.settings') for (const k of ['swap', 'invert_pan', 'invert_tilt', 'upside_down']) if (k in p) g[k] = !!p[k];
        if (what === 'gimbal.move' || what === 'gimbal.stop') g.moving = what === 'gimbal.move' && !!(p.pan || p.tilt);
        if (what === 'gimbal.follow') { if (p.on && !g.follow) explainTracking(id, true); g.follow = p.on ? { state: 'following', hands_on: false } : null; }
        // Its angles, as the simulated phone reports them: the arrows turn them, a point takes them there.
        if (g.attitude && what === 'gimbal.move') { g.attitude.pan = Math.round(((g.attitude.pan + (p.pan || 0) * 0.27 + 540) % 360 - 180) * 10) / 10; g.attitude.tilt = Math.round(Math.max(-90, Math.min(90, g.attitude.tilt + (p.tilt || 0) * 0.27)) * 10) / 10; }
        if (g.attitude && what === 'gimbal.point') { g.attitude.pan = p.pan_deg; if ('tilt_deg' in p) g.attitude.tilt = p.tilt_deg; g.point = { state: 'arrived', pan_deg: p.pan_deg, tilt_deg: p.tilt_deg ?? null, pan_left: 0 }; }
        // An X3: rolled there at once, its picture turned to match; recentred; its mode as chosen.
        if (g.orientation && what === 'gimbal.orient') {
          const rotation = { portrait: 90, landscape_left: 0, landscape_right: 180 }[p.to];
          Object.assign(g.orientation, { now: p.to, roll_deg: { portrait: 0.4, landscape_left: 89.6, landscape_right: -89.7 }[p.to], rotation, roll: { state: 'arrived', to: p.to, left: 0, by: 'phone' }, recentre: null });
          if ('picture_right' in g.orientation) g.orientation.picture_right = true;
          t.rotation = rotation;
        }
        if (g.orientation && what === 'gimbal.recentre') g.orientation.recentre = 'done';
        if (what === 'gimbal.mode' && 'work_mode' in g) g.work_mode = p.mode;
        if ('summary' in g) g.summary = (g.moving ? 'Gimbal: connected, moving' : 'Gimbal: connected') + (g.follow ? '; following' : '')
          + (g.orientation?.now ? `; ${{ portrait: 'portrait', landscape_left: 'landscape (top to the left)', landscape_right: 'landscape (top to the right)' }[g.orientation.now] || g.orientation.now}` : '')
          + (g.battery?.volts ? `; battery ${g.battery.volts.toFixed(2)} V (about ${g.battery.percent}%)` : '');
      }
      if (what === 'gimbal.orient') note('In the demo the pictures are drawn, so they do not turn with the phone.');
      if (what === 'gimbal.move' && !gimbalNoted) { gimbalNoted = true; note('In the demo the gimbal says it turns, but the pictures are drawn, so nothing moves.'); }
      if (p.look) note('In the demo no other gimbal is near: Move here takes one from another camera.');
      if (what === 'gimbal.follow' && p.on) note('In the demo the camera says it follows the most prominent face, but the pictures are drawn, so nothing moves.');
    }
    tick(); save();
    return answer({ id: body.request_id || 'demo', camera_id: id, state: 'SUCCEEDED', result: { type: 'ack', ok: true, demo: true }, created: now() });
  }
  function directorPost(body) {
    const d = director(), t = now();
    if ('take' in body) { cutTo(body.take, true); d.hold_until = d.enabled ? t + 10 : null; }
    if ('split' in body) {
      const given = body.split;
      if (!Array.isArray(given) || given.length < 2 || given.length > 9 || new Set(given).size !== given.length) return answer({ detail: 'split must be 2 to 9 different camera ids, in their order on screen' }, 400);
      if (!given.every(id => named(id))) return answer({ detail: 'OBS has no source or scene for one of those cameras: press Refresh OBS scenes on the Live page' }, 409);
      takeSplit(given);
    }
    if ('enabled' in body) { d.enabled = !!body.enabled; S.nextCut = t + 6; }
    if ('mode' in body) {
      // The shot switch: by hand, the rules, or the AI (routes/director.py choose_shots).
      if (!['hand', 'rules', 'ai'].includes(body.mode)) return answer({ detail: 'mode must be "hand", "rules" or "ai"' }, 400);
      if (body.mode === 'ai' && d.ai_why_not) return answer({ detail: `The AI cannot choose the shots yet: ${d.ai_why_not}` }, 409);
      d.enabled = body.mode !== 'hand'; if (body.mode !== 'hand') S.aiChoosing = body.mode === 'ai'; S.nextCut = t + 6;
    }
    if (body.nudge === 'quiet') d.nudge_quiet = true;       // "Not this show"
    if (typeof body.ease_for_obs === 'boolean' && d.pace) d.pace.easing = body.ease_for_obs;     // rest the model while OBS draws late (modelpace.py)
    // An empty room's pace (director.py stage_quiet): how long every camera is rated 0 first, and how often the model is then asked.
    if (d.pace && d.pace.empty_room && typeof body.ai_empty_after_seconds === 'number') { d.pace.empty_room.after_seconds = body.ai_empty_after_seconds; d.pace.empty_room.on = body.ai_empty_after_seconds > 0; }
    if (d.pace && d.pace.empty_room && typeof body.ai_empty_every_seconds === 'number') d.pace.empty_room.every_seconds = body.ai_empty_every_seconds;
    if (body.camera_focus && typeof body.camera_focus === 'object') focusPost(body.camera_focus);
    if (typeof body.audio_cues_from_desk === 'boolean') { S.deskCuesOff = !body.audio_cues_from_desk; directorSound(); }
    if (Array.isArray(body.favoured_splits)) d.favoured_splits = body.favoured_splits.filter(p => Array.isArray(p) && p.length === 2).map(p => [...p].sort());
    // What it is set to be made of is there (startCheck below), or whoever pressed says "anyway" (Manager.start_gate).
    for (const what of ['record', 'stream']) {
      const check = body[what] === true && !body.anyway ? startCheck(what) : null;
      if (check && !check.ok) return answer({ detail: startRefusal(check) }, 409);
    }
    if ('record' in body) {
      if (body.record) { S.recStart = t; d.recording = { started: t, seconds: 0, file: 'demo-programme.mkv' }; d.cuts = 0; }
      else d.recording = null;
    }
    if ('stream' in body) {
      if (body.stream) { S.streamStart = t; d.streaming = { seconds: 0, reconnecting: false }; } else d.streaming = null;
    }
    for (const [k, v] of Object.entries(body)) if (!['take', 'enabled', 'mode', 'nudge', 'record', 'stream'].includes(k) && k in d && typeof v !== 'object') d[k] = v;
    tick(); save(); return answer(d);
  }
  // ---- as Record or Start stream is pressed (startcheck.py), from this tab's own state ------------------------------
  // What the programme is set to be made of and is not there, each with the ways to put it right, in the manager's
  // words: stop a camera's stream on its card while it is on air, or while Programme sound comes from it, and press
  // Record programme to file. The demo's relay is always on, so the mix never wants for it.
  const START = { record: 'Record programme to file', stream: 'Start OBS stream' }, START_THING = { record: 'recording', stream: 'stream' };
  function startCheck(what) {
    const d = director(), thing = START_THING[what], fix = (id, label, href = null) => ({ id, label, href });
    const all = cams().cameras.filter(c => c.id && !c.telemetry?.beacon?.on), by = Object.fromEntries(all.map(c => [c.id, c]));
    const network = c => c.kind === 'network', sending = c => !!(c.telemetry || {}).streaming;
    const away = c => !c ? 'it is no longer paired'
      : network(c) ? (!c.online ? `OBS has no ${c.route === 'srt' ? 'media' : 'NDI'} source for it` : !sending(c) ? (c.route === 'srt' ? 'nothing is arriving from it at the camera relay' : 'OBS shows no picture from it') : null)
        : !c.online ? 'no contact with the phone' : !sending(c) ? 'the phone says it is not streaming' : null;
    const asked = c => sending(c) || !!c.telemetry?.capture?.streamRequested;
    const starts = c => !c || network(c) ? [] : c.online && c.telemetry?.armed && !asked(c) ? [fix(`stream|${c.id}`, `Start ${c.name}’s stream`)]
      : c.online && !asked(c) ? [fix(`cameras|${c.id}`, `Arm ${c.name} and start its stream (Cameras)`, '/cameras')] : [];
    const members = d.on_air ? [d.on_air] : (d.pair || []), first = id => (members.includes(id) ? 0 : 1);
    const ordered = list => [...list].sort((a, b) => first(a.id) - first(b.id) || (a.slot || 0) - (b.slot || 0));
    const said = list => list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
    const problems = [];
    const dark = members.map(id => [by[id], away(by[id])]).filter(([, why]) => why);
    if (dark.length) {
      const name = c => c ? c.name : 'a camera no longer paired';
      const others = ordered(all.filter(c => !members.includes(c.id) && !away(c))).slice(0, 3).map(c => fix(`take|${c.id}`, `Put ${c.name} on air`));
      const fixes = [...dark.flatMap(([c]) => starts(c)), ...others];
      problems.push({ id: 'picture-away', about: 'picture', fixes: fixes.length ? fixes : [fix('cameras-page', 'Arm the cameras and start their streams (Cameras)', '/cameras')],
        said: members.length === 1 ? `${name(dark[0][0])} is on air and has no picture (${dark[0][1]}): the ${thing} would show nothing.`
          : `The split screen on air shows ${said(members.map(id => name(by[id])))}, and ${said(dark.map(([c, why]) => `${name(c)} has no picture (${why})`))}: the ${thing} would show ${dark.length === members.length ? 'nothing' : 'an empty part'}.` });
    }
    const sound = S.programmeSound;
    if (sound?.camera) {
      const lead = by[sound.camera], name = lead ? lead.name : 'a camera', desk = !!sound.desk, others = sound.others, kept = desk ? sound.desk : others;
      const code = (id, how, leads) => `sound|${id}|${how}|${leads ? 1 : 0}`;
      const word = desk ? 'Time the desk by {}' : others === 'mixed' ? 'Let {} lead the mix' : 'Take the sound from {}';
      const instead = ordered(all.filter(c => c.id !== sound.camera && !away(c) && !soundless(c) && !(others === 'mixed' && network(c)))).slice(0, 3)
        .map(c => fix(code(c.id, kept, desk), `${word.replace('{}', c.name)} instead`));
      const setAs = (desk ? 'The mixing desk leads the programme’s sound, timed by {}’s picture' : others === 'mixed' ? 'Programme sound is the programme mix, led by {}'
        : others === 'auto' ? 'Programme sound is the automixer, resting on {}' : others === 'aligned' ? 'Programme sound comes from {}, the other cameras lined up with it' : 'Programme sound comes from {} alone').replace('{}', name);
      const why = away(lead) || (soundless(lead) ? 'its stream carries no sound' : null), heard = deskRead();
      if (why) {
        const loss = desk ? `neither the desk nor the cameras’ sound can go into the ${thing}` : others === 'mixed' ? `the mix cannot go without it, and the ${thing} would have no sound from the cameras`
          : others === 'auto' ? `the ${thing} would be without the microphone that is open while nobody is heard` : others === 'aligned' ? `the ${thing} would be without the microphone the others are lined up with` : `the ${thing} would have no sound`;
        const fixes = [...starts(lead), ...instead];
        problems.push({ id: 'sound-camera-away', about: 'sound', said: `${setAs}, and ${name} is not there (${why}): ${loss}.`, fixes: fixes.length ? fixes : [fix('sound-page', 'Choose the programme’s sound (Sound)', '/sound#programme')] });
      } else if (others === 'mixed' && network(lead)) {
        problems.push({ id: 'sound-mix-network-lead', about: 'sound', said: `${setAs}, and a network camera cannot lead the mix: only ${name}’s own sound would be in the ${thing}.`,
          fixes: [...instead, fix(code(lead.id, 'muted', false), `Take the sound from ${name} alone`)] });
      } else if (desk && !(S.deskMix || {}).bypass && heard?.state !== 'receiving') {
        const absent = !heard || heard.state === 'off' ? 'the manager is not listening for it' : heard.state === 'waiting' ? 'nothing has come from the audio node by the desk yet' : 'nothing is coming from the audio node by the desk';
        problems.push({ id: 'sound-desk-away', about: 'sound', said: `${setAs}, and ${absent}: the ${thing} would have the cameras’ sound in its place.`,
          fixes: [fix('desk-bypass', 'Bypass the desk: the cameras’ sound'), fix('desk-page', 'See the desk’s connection (Sound › Mixing desk)', '/sound#desk')] });
      }
    }
    return { what, ok: !problems.length, start: START[what], problems, unknown: null };
  }
  function startRefusal(check) {
    const more = check.problems.length > 1 ? ` (and ${check.problems.length - 1} more)` : '';
    return `Not started. ${check.problems[0].said}${more} Press ${check.start} on the Live page for the ways to put it right.`;
  }
  // One of the ways the check offers, done (Manager.start_fix): only one it offers now.
  function startFixPost(body) {
    if (!START[body.what] || typeof body.fix !== 'string') return answer({ detail: 'Say what (record or stream) and fix (one of the ids the check offers)' }, 400);
    const offered = startCheck(body.what).problems.flatMap(p => p.fixes).filter(f => !f.href).map(f => f.id);
    if (!offered.includes(body.fix)) return answer({ detail: 'That is no longer one of the ways to put it right: look again' }, 409);
    const [kind, ...rest] = body.fix.split('|');
    let did;
    if (kind === 'sound') {
      const leads = rest.pop() === '1', others = rest.pop(), id = rest.join('|');
      S.programmeSound = { camera: id, others: leads ? 'mixed' : others, ...(leads ? { desk: others } : {}) }; S.soundChangedAt = now(); netSound();
      did = leads ? `The desk is timed by ${named(id)} now.` : others === 'mixed' ? `${named(id)} leads the programme mix now.` : `Programme sound comes from ${named(id)}${others === 'muted' ? ' alone' : ''} now.`;
    } else if (kind === 'stream') {
      const camera = cams().cameras.find(c => c.id === rest.join('|')), t = camera.telemetry = camera.telemetry || {};
      t.streaming = true; t.capture = { ...(t.capture || {}), streamRequested: true };
      did = `${camera.name}’s stream is starting: its picture takes a few seconds to reach OBS.`;
    } else if (kind === 'take') { cutTo(rest.join('|'), true); did = `${named(rest.join('|'))} is on air.`; }
    else { deskMixChange({ bypass: true }); did = 'The desk is bypassed: the cameras’ sound is on air. Put it back on Sound › Programme sound.'; }
    tick(); save();
    return answer({ did, check: startCheck(body.what) });
  }
  function kindPost(body) {
    const kind = S.kinds[body.mode]; if (!kind) return answer({ detail: 'Unknown kind of event' }, 400);
    const live = director(), liveCams = cams().cameras, before = mode();
    S.answers['/api/event-mode'] = copy(kind['/api/event-mode']);
    // The room map is the location's, whatever the kind of event, but for a kind with a set of its own (setlayout.py):
    // that has its own map, cameras and all, kept as the visitor changes it.
    const leaving = S.answers['/api/stage'].room, recorded = copy(kind['/api/stage']);
    S.rooms = S.rooms || {};
    if (leaving?.set?.layout) S.rooms[before] = leaving; else S.plainRoom = leaving;
    const room = S.rooms[body.mode] || (recorded.room?.set?.layout ? recorded.room : { ...(S.plainRoom || recorded.room), ...geometry(recorded.room), set: recorded.room?.set });
    S.answers['/api/stage'] = { ...recorded, layout: S.answers['/api/stage'].layout, widths: S.answers['/api/stage'].widths, room };
    const fresh = copy(kind['/api/cameras']);
    for (const k of ['on_air', 'pair', 'scene', 'since', 'enabled', 'shots', 'nudge_quiet', 'recording', 'streaming', 'hold_until', 'cuts']) fresh.director[k] = live[k];
    fresh.cameras.forEach(c => { const was = liveCams.find(x => x.id === c.id); if (was) c.telemetry = was.telemetry; });
    fresh.cameras.forEach(c => { const kept = S.targets?.[body.mode]?.[c.id]; if (c.gimbal?.targets && kept) c.gimbal.targets = copy(kept); });
    fresh.power = cams().power; fresh.phone_recording = !!cams().phone_recording;
    if (cams().keep_awake) fresh.keep_awake = cams().keep_awake;
    if (cams().auto) fresh.auto = cams().auto;               // tracking and the zoom stay as switched, whatever the kind of event
    S.answers['/api/cameras'] = fresh;
    const said = kind['/api/scene-chat'];
    if (said && chat()) Object.assign(chat(), { examples: said.examples, mode: said.mode });
    tick(); save(); return answer(S.answers['/api/event-mode']);
  }
  // Stage layout (and Stage Shots, which reads it): the layout and room map, a camera at a time and field by field, a field set to null going back to its
  // default (or, for x and y on the room map, taking the camera off it), as stageplot.arranged and roommap.arranged do.
  function stagePost(body) {
    const st = S.answers['/api/stage'];
    for (const [id, entry] of Object.entries(body.layout || {})) {
      const changed = { ...(st.layout[id] || {}) };
      for (const [field, value] of Object.entries(entry || {})) {
        if (field === 'y') continue;
        if (value === null) { delete changed[field]; if (field === 'x') delete changed.y; }
        else if (field === 'x') { changed.x = value; changed.y = entry.y; } else changed[field] = value;
      }
      if (Object.keys(changed).length) st.layout[id] = changed; else delete st.layout[id];
    }
    if (body.widths) st.widths = { ...(st.widths || {}), ...body.widths };
    const room = st.room;
    if (room && 'room_width_m' in body) {
      const v = body.room_width_m;
      if (v !== null && !(v >= 0.5 && v <= 200)) return answer({ detail: 'room_width_m is 0.5 to 200 metres' }, 400);
      S.roomWidth = v; widthOf(room);
    }
    for (const [id, entry] of Object.entries((room && body.room) || {})) {
      if ('x' in entry && entry.x === null) { delete room.map[id]; delete room.derived[id]; continue; }
      if (entry.tilt !== undefined && entry.tilt !== null && !(entry.tilt >= -90 && entry.tilt <= 90)) return answer({ detail: 'a tilt is -90 (straight down) to 90 (straight up) degrees' }, 400);
      if (entry.height !== undefined && entry.height !== null && !(entry.height >= 0 && entry.height <= 30)) return answer({ detail: 'a height is 0 to 30 metres above the floor' }, 400);
      const changed = { ...(room.map[id] || {}), ...entry };
      for (const field of ['fov', 'height', 'tilt', 'roll']) if (entry[field] === null) delete changed[field];
      room.map[id] = changed;
      // What Stage Shots takes from it: the mark's aim follows; where it stands round the edge stays as recorded.
      if (room.derived[id]?.cam && 'aim' in entry) room.derived[id].cam.aim = entry.aim;
    }
    save(); return answer(read('/api/stage'));
  }
  // The room as it is now: a gimbal camera's aim and tilt following its phone as it follows someone (stageaim.live; the
  // recorded pose swung gently each second, as the demonstration manager's phone does), and a fixed camera knocked
  // (knocked.py) until its reference is taken again.
  function stageRoomNow(room) {
    const t = Date.now() / 1000, live = {};
    for (const [id, was] of Object.entries(room.live || {})) {
      const swing = 14 * Math.sin(t / 6) + 4 * Math.sin(t / 2.3);
      live[id] = { ...was, aim: +(((was.aim + swing) % 360 + 360) % 360).toFixed(1), ...(typeof was.tilt === 'number' ? { tilt: +(was.tilt + 3 * Math.sin(t / 5)).toFixed(1) } : {}) };
    }
    const knocked = { ...(room.knocked || {}) };
    for (const id of S.referenced || []) if (knocked[id]) knocked[id] = { reference_at: S.referencedAt[id], state: 'steady', checked: true, why: 'as it was placed', at: t };
    return { ...room, live, knocked };
  }
  function referencePost(body) {
    const room = S.answers['/api/stage'].room, id = body?.camera;
    if (!S.answers['/api/stage'].cameras.some(c => c.id === id)) return answer({ detail: 'No such camera' }, 404);
    if (!room.map[id]) return answer({ detail: 'No reference taken: it is not on the room map' }, 409);
    if (room.live?.[id]) return answer({ detail: 'No reference taken: it turns on its gimbal or by the manager: only a fixed camera is watched for knocks' }, 409);
    S.referenced = [...new Set([...(S.referenced || []), id])]; S.referencedAt = { ...(S.referencedAt || {}), [id]: Date.now() / 1000 };
    room.knocked = { ...(room.knocked || {}), [id]: { reference_at: Date.now() / 1000, state: 'steady', checked: false } };
    save(); return answer(read('/api/stage'));
  }
  // The set layout (setlayout.py): the map under the room map's cameras for this kind of event. Changed as the manager
  // changes it, roughly: the templates are the recorded ones, and a picture is shown for the visit but not kept.
  const geometry = room => ({ depth: room?.depth ?? 0.8, stage: room?.stage || { left: 0.12, right: 0.88, back: 0, front: 0.36 } });
  // The level someone stands at (setlayout.standing, level_at, main_level): a stage's or riser's top, else what is under.
  const standsAt = s => typeof s.level === 'number' ? s.level : ['stage', 'riser'].includes(s.kind) && typeof s.height === 'number' ? s.height : null;
  const inside = (s, x, y) => s.round ? ((x - s.x - s.w / 2) / (s.w / 2)) ** 2 + ((y - s.y - s.h / 2) / (s.h / 2)) ** 2 <= 1 : x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h;
  const levelAt = (layout, x, y) => Math.max(0, ...layout.shapes.filter(s => standsAt(s) !== null && inside(s, x, y)).map(standsAt));
  function frameOf(layout) {
    const main = layout && (layout.shapes.find(s => s.main) || ['stage', 'counter', 'table'].map(k => layout.shapes.find(s => s.kind === k)).find(Boolean));
    if (!layout) return { depth: 0.8, stage: { left: 0.12, right: 0.88, back: 0, front: 0.36 }, level: 0, ceiling: undefined };
    const level = main ? (standsAt(main) ?? levelAt(layout, main.x + main.w / 2, main.y + main.h / 2)) : 0;
    return { depth: layout.depth, stage: main ? { left: main.x, right: +(main.x + main.w).toFixed(4), back: main.y, front: +(main.y + main.h).toFixed(4) } : { left: 0.12, right: 0.88, back: 0, front: 0.36 },
      level, ceiling: layout.ceiling };
  }
  // A scan taken as the set (setscan.chosen, routes/stage.py's set_scanned_use): its layout with the visitor's main
  // area, kinds and labels, the cameras where the room map has them, and the scan no longer offered.
  function scannedGone(camera) {
    for (const stage of [S.answers['/api/stage'], ...Object.values(S.kinds || {}).map(k => k['/api/stage'])]) {
      const set = stage?.room?.set; if (set?.scanned) set.scanned = set.scanned.filter(m => m.camera !== camera);
    }
  }
  function scanUsePost(camera, body) {
    const scan = (S.answers['/api/stage'].room?.set?.scanned || []).find(m => m.camera === camera);
    if (!scan) return answer({ detail: 'No scan from that camera: it is kept for 30 minutes' }, 404);
    const ids = scan.layout.shapes.filter(s => !s.part_of).map(s => s.id), kinds = body.kinds || {}, labels = body.labels || {}, dropped = body.dropped || [];
    if ([...Object.keys(kinds), ...Object.keys(labels), ...dropped, ...(body.main ? [body.main] : [])].some(id => !ids.includes(id))) return answer({ detail: 'choose among the scan’s pieces' }, 400);
    // A piece in parts (an L-shaped counter) is chosen by its first part: the choice is its other parts' too.
    const of = s => s.part_of || s.id;
    const shapes = scan.layout.shapes.filter(s => !dropped.includes(of(s))).map(({ part_of: _, ...s }) => {
      const piece = _ || s.id;
      const shape = { ...s, kind: kinds[piece] || s.kind, label: (labels[piece] || s.label).trim().slice(0, 40) || s.label };
      if (body.main) { delete shape.main; if (s.id === body.main) shape.main = true; }
      return shape;
    });
    const room = S.answers['/api/stage'].room;
    const layout = { depth: scan.layout.depth, width_m: scan.layout.width_m, shapes, ...(scan.layout.ceiling ? { ceiling: scan.layout.ceiling } : {}), cameras: copy(room.set.layout?.cameras || room.map), template: 'scan' };
    scannedGone(camera);
    room.set.layout = null;
    return setLaid(layout);
  }
  // Tape lengths setting a scan's size (setscan.Scanned.measured): the factor between them and the scan's own, weighted
  // by length, and how far each is from it at that size.
  function scanMeasuredPost(camera, body) {
    const scan = (S.answers['/api/stage'].room?.set?.scanned || []).find(m => m.camera === camera);
    if (!scan) return answer({ detail: 'No scan from that camera: it is kept for 30 minutes' }, 404);
    const tape = body.tape || {}, was = scan.scale?.factor || 1, known = Object.fromEntries((scan.lengths || []).map(([k, w, m]) => [k, [w, m / was]]));
    if (Object.keys(tape).some(k => !known[k]) || Object.values(tape).some(v => !(v >= 0.05 && v <= 100))) return answer({ detail: 'measure the lengths offered, in metres' }, 400);
    const own = Object.keys(tape).reduce((t, k) => t + known[k][1], 0), factor = Object.keys(tape).length ? Object.values(tape).reduce((t, v) => t + v, 0) / own : 1;
    if (Math.abs(factor - 1) > 0.2) return answer({ detail: `that would make the scan ${Math.round(Math.abs(factor - 1) * 100)}% ${factor > 1 ? 'bigger' : 'smaller'} than ARCore measured: check the lengths, and which ones you measured` }, 400);
    const off = Object.fromEntries(Object.entries(tape).map(([k, v]) => [k, +(known[k][1] * factor - v).toFixed(3)]));
    scan.layout.width_m = +(scan.layout.width_m / was * factor).toFixed(2);
    scan.lengths = (scan.lengths || []).map(([k, w, m, ...rest]) => [k, w, +(m / was * factor).toFixed(3), ...rest]);
    scan.scale = { factor: +factor.toFixed(4), by: Object.keys(tape).length ? { tape, off, worst: Math.max(...Object.values(off).map(Math.abs)) } : null };
    save();
    return answer({ ...read('/api/stage'), scale: scan.scale });
  }
  function setLaid(layout) {
    const room = S.answers['/api/stage'].room;
    if (!layout && room.set.layout) { S.rooms = S.rooms || {}; delete S.rooms[mode()]; Object.assign(room, { map: copy((S.plainRoom || room).map) }); }
    if (layout && !room.set.layout) layout.cameras = copy(room.map);
    room.set.layout = layout;
    Object.assign(room, frameOf(layout));
    if (layout) room.map = layout.cameras;
    widthOf(room);
    save(); return answer(read('/api/stage'));
  }
  // The set from one photo (setphoto.py). The demonstration manager made one from Centre Wide's picture (its made-up
  // concert drawn from where that camera stands, a depth model's errors put in, solved by the manager itself): recorded,
  // it is what any photo makes here. Sized by the main area's width as the manager sizes it; marks on a photo need the
  // depth the manager holds, so the demo asks for the width instead.
  function photoRecorded() {
    if (S.photoRecorded === undefined) S.photoRecorded = copy(S.answers['/api/stage'].room?.set?.photo?.held || S.kinds?.concert?.['/api/stage']?.room?.set?.photo?.held || null);
    return S.photoRecorded;
  }
  function setPhotoPost() {
    const set = S.answers['/api/stage'].room?.set, recorded = photoRecorded();
    if (!set || !recorded) return answer({ detail: 'In the demo a set from one photo is made for the concert: choose Concert as the kind of event.' }, 409);
    set.photo = { why_not: null, held: { ...copy(recorded), version: Math.random().toString(16).slice(2, 10), at: Date.now() / 1000 } };
    note('In the demo, the set is made from the made-up concert as Centre Wide sees it, whatever photo is given.');
    save(); return answer(read('/api/stage'));
  }
  function setPhotoSize(body) {
    const held = S.answers['/api/stage'].room?.set?.photo?.held, recorded = photoRecorded();
    if (!held || !recorded) return answer({ detail: 'No set from a photo is held lately: make one first' }, 409);
    const known = body?.known;
    if (known && !('width_m' in known)) return answer({ detail: 'In the demo, size it by the main area’s width: marks on the photo are measured against the depth the manager holds.' }, 409);
    const p = copy(recorded.proposal), main = p.layout.shapes.find(s => s.main);
    if (known) {
      if (!(known.width_m >= 0.3 && known.width_m <= 200)) return answer({ detail: 'the main area’s width is 0.3 to 200 metres' }, 400);
      if (!main) return answer({ detail: 'no stage, counter or table was found to measure by: mark two points instead' }, 400);
      const k = known.width_m / (main.w * p.layout.width_m), m = v => Math.round(v * k * 100) / 100;
      p.layout.width_m = Math.round(p.layout.width_m * k * 1000) / 1000;
      for (const s of p.layout.shapes) { if (typeof s.height === 'number') s.height = m(s.height); if (typeof s.level === 'number') s.level = m(s.level); }
      if (p.layout.ceiling) p.layout.ceiling = m(p.layout.ceiling);
      p.camera.height = m(p.camera.height);
      p.scale = { by: 'width', factor: Math.round(k * 10000) / 10000, words: 'the main area’s width as given' };
      p.sure = Math.min(1, Math.round(p.sure / 0.6 * 100) / 100); p.sure_words = p.sure >= 0.6 ? 'sure' : p.sure >= 0.35 ? 'fairly sure: check the shapes against the photo' : 'not sure: check it well before taking it';
      p.notes = p.notes.filter(n => !n.startsWith('Its size is the depth model'));
      p.known = known;
    }
    held.proposal = p; held.version = Math.random().toString(16).slice(2, 10);
    save(); return answer(read('/api/stage'));
  }
  function setPhotoAccept(body) {
    const room = S.answers['/api/stage'].room, held = room?.set?.photo?.held, map = S.answers.__set_photo_map__;
    if (!held || !map) return answer({ detail: 'No set from a photo is held lately: make one first' }, 409);
    if (body?.version !== held.version) return answer({ detail: 'The proposal has changed since: look at it again' }, 409);
    const p = held.proposal, cameras = copy(room.set.layout?.cameras || room.map);
    if (held.camera) cameras[held.camera] = { ...p.camera };
    room.set.photo.held = null;
    return setLaid({ ...copy(p.layout), background: { ...map, from: 'photos', photos: 1 }, cameras, targets: room.set.layout?.targets || {} });
  }
  // The map's width in metres, as roommap.width: the set layout's, else the one set on the room map, else as recorded.
  function widthOf(room) {
    if (S.recordedWidth === undefined) S.recordedWidth = [room.width_m ?? 12, room.width_from || 'default'];
    const set = room.set?.layout?.width_m;
    [room.width_m, room.width_from] = set ? [set, 'set'] : S.roomWidth ? [S.roomWidth, 'room'] : S.roomWidth === null ? [12, 'default'] : S.recordedWidth;
  }

  // Fitting a camera from corners marked on its picture: roomfit.py, as the manager works it out, so the demo's
  // Room view proposes what the manager would. Nothing is saved until the proposal is taken (stagePost).
  const fit = (() => {
    const CORNERS = ['front_left', 'front_right', 'back_left', 'back_right'], UP = [0, 0, -1], NARROW = 2, WIDE = 170;
    const dot = (a, b) => a.reduce((t, v, i) => t + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const sc = (a, k) => a.map(v => v * k), plus = (a, b) => a.map((v, i) => v + b[i]), len = a => Math.hypot(...a), unit = a => sc(a, 1 / Math.max(len(a), 1e-12));
    const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
    const focal = (fov, aspect) => aspect / (2 * Math.tan(rad(fov) / 2));
    function solve(rows, values) {
      const n = rows.length, m = rows.map((r, i) => [...r, values[i]]);
      for (let c = 0; c < n; c++) {
        let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
        if (Math.abs(m[p][c]) < 1e-12) throw Error('three of the points are in a line in the picture or on the map: mark the corners again');
        [m[c], m[p]] = [m[p], m[c]];
        for (let r = c + 1; r < n; r++) { const k = m[r][c] / m[c][c]; for (let q = c; q <= n; q++) m[r][q] -= k * m[c][q]; }
      }
      const x = Array(n).fill(0);
      for (let r = n - 1; r >= 0; r--) { let t = m[r][n]; for (let q = r + 1; q < n; q++) t -= m[r][q] * x[q]; x[r] = t / m[r][r]; }
      return x;
    }
    function homography(world, image) {
      const rows = [], values = [];
      world.forEach(([X, Y], i) => { const [u, v] = image[i]; rows.push([X, Y, 1, 0, 0, 0, -u * X, -u * Y], [0, 0, 0, X, Y, 1, -v * X, -v * Y]); values.push(u, v); });
      const h = solve(rows, values); return [h.slice(0, 3), h.slice(3, 6), [h[6], h[7], 1]];
    }
    const columns = (H, f) => [0, 1, 2].map(c => [H[0][c] / f, H[1][c] / f, H[2][c]]);
    const misfit = (H, f) => { const [a, b] = columns(H, f), na = dot(a, a), nb = dot(b, b), ab = dot(a, b); return ((na - nb) ** 2 + 4 * ab * ab) / Math.max((na + nb) ** 2, 1e-24); };
    function bestFocal(H, aspect) {
      let best = NARROW, cost = Infinity;
      for (let i = 0; i <= 400; i++) { const fov = NARROW + (WIDE - NARROW) * i / 400, c = misfit(H, focal(fov, aspect)); if (c < cost) [best, cost] = [fov, c]; }
      let a = Math.max(NARROW, best - 0.42), b = Math.min(WIDE, best + 0.42); const g = (Math.sqrt(5) - 1) / 2;
      for (let i = 0; i < 60; i++) { const c = b - g * (b - a), d = a + g * (b - a); if (misfit(H, focal(c, aspect)) < misfit(H, focal(d, aspect))) b = d; else a = c; }
      const fov = (a + b) / 2, at = misfit(H, focal(fov, aspect)), near = Math.min(...[fov / 1.2, fov * 1.2].map(o => misfit(H, focal(Math.min(WIDE, Math.max(NARROW, o)), aspect))));
      return [fov, near - at > 1e-5];
    }
    function rotation(aim, tilt, roll = 0) {
      const a = rad(aim), t = rad(Math.max(-89.95, Math.min(89.95, tilt))), r = rad(roll);
      const ahead = [Math.sin(a) * Math.cos(t), -Math.cos(a) * Math.cos(t), -Math.sin(t)], lr = unit(cross(ahead, UP)), ld = cross(ahead, lr);
      const right = plus(sc(lr, Math.cos(r)), sc(ld, Math.sin(r))); return [right, cross(ahead, right), ahead];
    }
    function angles(R) {
      const ahead = R[2], right = R[0], down = R[1], tilt = deg(Math.asin(Math.max(-1, Math.min(1, dot(ahead, UP)))));
      if (Math.hypot(ahead[0], ahead[1]) > 0.1) {
        const lr = unit(cross(ahead, UP)), ld = cross(ahead, lr);
        return [((deg(Math.atan2(ahead[0], -ahead[1])) % 360) + 360) % 360, tilt, deg(Math.atan2(dot(right, ld), dot(right, lr)))];
      }
      const top = ahead[2] > 0 ? sc(down, -1) : down; return [((deg(Math.atan2(top[0], -top[1])) % 360) + 360) % 360, tilt, 0];
    }
    function start(H, fov, aspect, world) {
      const f = focal(fov, aspect), [a, b, c] = columns(H, f); let s = (len(a) + len(b)) / 2;
      if ((H[2][0] * world[0][0] + H[2][1] * world[0][1] + H[2][2]) / s < 0) s = -s;
      let r1 = unit(sc(a, 1 / s)), r2 = unit(sc(b, 1 / s)); const p = unit(plus(r1, r2)), q = unit(plus(r1, sc(r2, -1)));
      r1 = unit(plus(p, q)); r2 = unit(plus(p, sc(q, -1))); const r3 = cross(r1, r2), t = sc(c, 1 / s);
      const R = [0, 1, 2].map(i => [r1[i], r2[i], r3[i]]);
      return [...[0, 1, 2].map(k => -dot([R[0][k], R[1][k], R[2][k]], t)), ...angles(R)];
    }
    function residuals(p, world, image, aspect, fov) {
      const R = rotation(p[3], p[4], p[5]), f = focal(Math.min(WIDE, Math.max(NARROW, fov ?? p[6])), aspect), out = [];
      world.forEach(([X, Y], i) => { const d = [X - p[0], Y - p[1], -p[2]], c = R.map(row => dot(row, d)); if (c[2] <= 1e-6) out.push(10, 10); else out.push(f * c[0] / c[2] - image[i][0], f * c[1] / c[2] - image[i][1]); });
      return out;
    }
    function refine(p, world, image, aspect, fov) {
      let damping = 1e-3; const cost = q => residuals(q, world, image, aspect, fov).reduce((t, r) => t + r * r, 0); let now = cost(p);
      for (let round = 0; round < 40 && now > 1e-18; round++) {
        const base = residuals(p, world, image, aspect, fov), n = p.length;
        const J = p.map((_, k) => { const step = k < 3 ? 1e-6 : 1e-4, moved = [...p]; moved[k] += step; return residuals(moved, world, image, aspect, fov).map((r, m) => (r - base[m]) / step); });
        const A = J.map(a => J.map(b => dot(a, b))), g = J.map(a => -dot(a, base));
        let moved = false;
        while (damping < 1e6) {
          let delta; try { delta = solve(A.map((row, i) => row.map((v, j) => v + (i === j ? damping * (A[i][i] + 1e-9) : 0))), g); } catch (error) { damping *= 10; continue; }
          const tried = p.map((v, i) => v + delta[i]), after = cost(tried);
          if (after < now) { p = tried; now = after; damping = Math.max(1e-7, damping / 10); moved = true; break; }
          damping *= 10;
        }
        if (!moved) break;
      }
      return p;
    }
    function corners(room) { const s = room.stage, d = room.depth; return { front_left: [s.left, s.front * d], front_right: [s.right, s.front * d], back_left: [s.left, s.back * d], back_right: [s.right, s.back * d] }; }
    function pose(points, aspect, lens, metres, room) {
      const where = corners(room), world = CORNERS.map(k => where[k]), image = CORNERS.map(k => [(points[k][0] - 0.5) * aspect, points[k][1] - 0.5]);
      const H = homography(world, image), [cornerFov, clear] = bestFocal(H, aspect);
      const rms = (p, fov) => Math.sqrt(residuals(p, world, image, aspect, fov).reduce((t, r) => t + r * r, 0) / 4) / aspect;
      let p = refine(start(H, lens, aspect, world), world, image, aspect, lens), fov = lens, error = rms(p, lens), from = 'the lens';
      const notes = [];
      if (clear && Math.abs(angles(rotation(p[3], p[4], p[5]))[1]) < 70) {
        const free = refine([...start(H, cornerFov, aspect, world), cornerFov], world, image, aspect), freeError = rms(free, undefined);
        if (error > 0.006 && freeError < error / 2 && free[6] >= NARROW && free[6] <= WIDE) {
          [p, fov, error, from] = [free.slice(0, 6), free[6], freeError, 'the corners'];
          notes.push(`The corners fit a camera seeing about ${Math.round(fov)}° across much better than the ${lens}° its lens gives: a zoom, or the lens set wrongly? Check the wedge against the picture.`);
        }
      } else if (!clear && error > 0.006) notes.push(`Looking square on at the floor, the corners cannot tell the field of view: the lens’s ${lens}° is used. If the camera is zoomed, set its field of view first.`);
      if (error > 0.2) throw Error('no camera sees those corners where they are marked: check that each is the corner it says');
      const height = -p[2] * metres;
      if (height <= 0) throw Error('those corners put the camera under the floor: check that each is the corner it says');
      const [aim, tilt, roll] = angles(rotation(p[3], p[4], p[5])), x = p[0], y = p[1] / room.depth;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) notes.push('The corners put the camera off the map: it is shown at the map’s edge. Check the corners, or the map’s width and depth.');
      const found = { x: +Math.min(1, Math.max(0, x)).toFixed(4), y: +Math.min(1, Math.max(0, y)).toFixed(4), aim: Math.round(aim) % 360, fov: +Math.min(WIDE, Math.max(NARROW, fov)).toFixed(1),
        height: +Math.min(30, height).toFixed(2), tilt: Math.round(Math.max(-90, Math.min(90, tilt))) };
      if (error < 0.01 && Math.abs(tilt) < 80 && Math.abs(roll) >= 1) found.roll = Math.round(roll);
      if (error > 0.02) notes.push(`The corners do not quite agree with any one camera (about ${Math.round(error * 100)}% of the picture out): check each is marked where it is.`);
      return { method: 'corners', proposal: found, error: +error.toFixed(4), fov_from: from, notes };
    }
    function bearings(entry, points, aspect, fov, room) {
      const where = corners(room), cx = entry.x, cy = entry.y * room.depth, tilt = rad(entry.tilt || 0), span = Math.tan(rad(fov) / 2);
      const offset = (q, half) => deg(Math.atan2((2 * q[0] - 1) * half, Math.cos(tilt) + (2 * q[1] - 1) * half / aspect * Math.sin(tilt)));
      const bearing = k => deg(Math.atan2(where[k][0] - cx, -(where[k][1] - cy)));
      const names = CORNERS.filter(k => points[k]), aims = names.map(k => bearing(k) - offset(points[k], span));
      const mean = deg(Math.atan2(aims.reduce((t, a) => t + Math.sin(rad(a)), 0), aims.reduce((t, a) => t + Math.cos(rad(a)), 0)));
      const spread = Math.max(...aims.map(a => Math.abs(((a - mean + 540) % 360) - 180)));
      const out = { method: 'bearings', proposal: { aim: ((Math.round(mean) % 360) + 360) % 360 }, error: +spread.toFixed(1), notes: [] };
      const first = names.reduce((a, b) => points[a][0] <= points[b][0] ? a : b), last = names.reduce((a, b) => points[a][0] >= points[b][0] ? a : b), turned = ((bearing(last) - bearing(first)) % 360 + 360) % 360;
      if (points[last][0] - points[first][0] > 0.05 && turned > 0 && turned < 180) {
        let lo = Math.tan(rad(0.5)), hi = Math.tan(rad(89));
        for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (offset(points[last], mid) - offset(points[first], mid) < turned) lo = mid; else hi = mid; }
        const seen = deg(2 * Math.atan((lo + hi) / 2));
        if (seen >= NARROW && seen <= WIDE) {
          out.fov_seen = +seen.toFixed(1);
          if (Math.abs(seen - fov) > Math.max(5, fov * 0.15)) out.notes.push(`From where the map has the camera, those corners are as far apart as a ${Math.round(seen)}° view would put them, not the ${fov}° it is taken to see: it may stand nearer or further than the map has it. Four corners work out where it stands.`);
        }
      }
      if (spread > 3) out.notes.push(`The corners disagree about the aim by up to ${Math.round(spread)}°: the camera may not stand where the map has it.`);
      return out;
    }
    return body => {
      const room = S.answers['/api/stage'].room, id = body?.camera, points = body?.points, aspect = body?.aspect ?? 16 / 9;
      if (!S.answers['/api/stage'].cameras.some(c => c.id === id)) return answer({ detail: 'No such camera' }, 404);
      const entry = room.map[id] || null, lens = entry?.fov || room.views[id]?.fov || 70;
      try {
        if (!points || typeof points !== 'object' || !Object.keys(points).length || Object.keys(points).some(k => !CORNERS.includes(k))) throw Error(`points are {corner: [across, down]}, the corners being ${CORNERS.join(', ')}`);
        for (const [k, q] of Object.entries(points)) if (!Array.isArray(q) || q.length !== 2 || q.some(v => !(v >= 0 && v <= 1))) throw Error(`the ${k.replace('_', ' ')} corner is [across, down], each 0 to 1 of the picture`);
        const n = Object.keys(points).length;
        let found;
        if (n === 4) found = pose(points, aspect, lens, room.width_m || 12, room);
        else if (n < 2) throw Error('mark at least the two front corners');
        else if (!entry) throw Error('with fewer than four corners the camera must be on the map first: put it where it stands, or mark all four corners');
        else found = bearings(entry, points, aspect, lens, room);
        return answer({ camera: id, current: entry, lens_fov: lens, width_m: room.width_m || 12, ...found });
      } catch (error) { return answer({ detail: error.message }, 400); }
    };
  })();
  // A PTZ camera calibrated from its picture (ptzpose.py) is drawn where it says it points, live: here its pan swings
  // slowly 20 degrees either way of its saved aim, as the demonstration manager's stand-in camera's does.
  function ptzLive(stage) {
    const room = stage.room, ptz = room?.ptz;
    if (!ptz || !Object.keys(ptz).length) return stage;
    const map = { ...room.map }, said = {};
    for (const [id, kept] of Object.entries(ptz)) {
      if (!map[id] || !kept.calibration?.usable) { said[id] = kept; continue; }
      const saved = kept.saved || { aim: map[id].aim, tilt: map[id].tilt, fov: map[id].fov }, turn = 20 * Math.sin(now() / 15);
      const pose = { aim: +(((saved.aim + turn) % 360 + 360) % 360).toFixed(1), tilt: saved.tilt ?? -8, fov: saved.fov ?? null, fov_how: saved.fov ? 'between' : 'not measured' };
      said[id] = { ...kept, live: true, saved, pose, reading: { pan: Math.round(turn * 14.4), tilt: -115, zoom: 2048 }, at: now() };
      delete said[id].why;
      map[id] = { ...map[id], aim: Math.round(pose.aim) % 360, ...(pose.tilt !== null ? { tilt: Math.round(pose.tilt) } : {}) };
    }
    return { ...stage, room: { ...room, map, ptz: said } };
  }
  // Find it on the map (floorfit.py): no pictures are matched here; what the manager would find is stood in for, as the
  // demonstration manager does: the camera's own entry, a little out, as sure as a good match. A PTZ camera's reading
  // is taken with it, and taking it adds a fit to its calibration.
  function roomFindPost(body) {
    const stage = ptzLive(read('/api/stage')), room = stage.room, id = body?.camera;
    if (!stage.cameras.some(c => c.id === id)) return answer({ detail: 'No such camera' }, 404);
    const entry = room.map[id] || { x: 0.5, y: 0.85, aim: 0 }, ptz = cams().cameras.find(c => c.id === id)?.has_control;
    const proposal = { x: Math.min(1, +(entry.x + 0.004).toFixed(4)), y: +(entry.y - 0.003).toFixed(4), aim: Math.round(entry.aim) % 360, fov: entry.fov || 62, height: entry.height || 2.4, tilt: entry.tilt ?? -10 };
    const photos = room.set?.layout?.background?.from === 'photos';
    const found = { camera: id, current: room.map[id] || null, lens_fov: entry.fov || room.views[id]?.fov || 70, width_m: room.width_m || 12, method: photos ? 'photos' : 'wide', proposal, error: 0.0041,
      fov_from: 'the matched points', notes: [], matches: 212, cover: 0.38, sure: 0.66, sure_words: 'sure', tried: [], against: photos ? 'the map from photos' : 'Centre Wide’s picture' };
    if (ptz) {
      const kept = room.ptz?.[id], samples = (kept?.calibration?.samples || 0) + 1;
      found.ptz = { reading: kept?.reading || { pan: 0, tilt: -115, zoom: 2048 }, why: null, calibration: { ...(kept?.calibration || { usable: true, astray: 0.4, notes: [], pan_fitted: false, tilt_fitted: false, zooms: 1, degrees_per_100_units: 6.94 }), samples } };
    }
    S.found = S.found || {}; S.found[id] = found;
    return answer(found);
  }
  function roomFindAccept(body) {
    const found = S.found?.[body?.camera];
    if (!found) return answer({ detail: 'Nothing found for this camera lately: Find it on the map first' }, 409);
    const room = S.answers['/api/stage'].room, id = body.camera, admin = !!S.answers['/api/stage'].remote;
    const taken = { ...found.proposal }; if (!admin) delete taken.fov;
    room.map[id] = { ...(room.map[id] || {}), ...taken };
    let calibration = null;
    if (found.ptz?.calibration) {
      calibration = found.ptz.calibration;
      room.ptz = { ...(room.ptz || {}), [id]: { ...(room.ptz?.[id] || {}), calibration, live: false, saved: { aim: taken.aim, tilt: taken.tilt, fov: taken.fov ?? room.map[id].fov } } };
    }
    delete S.found[id]; save();
    return answer({ ...read('/api/stage'), calibration });
  }
  function ptzPost(body) {
    const room = S.answers['/api/stage'].room;
    if (body?.forget !== true || !room.ptz?.[body.camera]) return answer({ detail: 'That camera has no calibration' }, 404);
    delete room.ptz[body.camera]; save();
    return answer(read('/api/stage'));
  }
  function setPost(body) {
    const room = S.answers['/api/stage'].room, layout = room?.set?.layout ? copy(room.set.layout) : null;
    if (!room?.set) return answer({ detail: 'Not in the demo' }, 404);
    if (body.mode && body.mode !== room.set.mode) { note('In the demo, a set is changed for the kind of event in use.'); return answer(read('/api/stage')); }
    if (body.remove) return setLaid(null);
    if (body.use) {
      // A template: the recorded set where this kind of event has one, else a blank floor with one main area to move.
      const recorded = S.kinds[body.use]?.['/api/stage']?.room?.set?.layout;
      const made = recorded ? { ...copy(recorded), background: null } : { depth: 0.8, template: body.use === 'blank' ? undefined : body.use, background: null, targets: {},
        shapes: body.use === 'blank' ? [] : [{ id: 'main01', kind: body.use === 'podcast' || body.use === 'creator' ? 'table' : 'stage', label: body.use === 'podcast' ? 'Table' : 'Stage', x: 0.12, y: 0, w: 0.76, h: 0.36, main: true }] };
      made.cameras = layout?.cameras || copy(room.map);
      return setLaid(made);
    }
    if (!layout) return answer({ detail: 'This kind of event has no set layout yet: start one from a template first' }, 409);
    if (body.shapes) {
      if (!Array.isArray(body.shapes) || body.shapes.length > 40 || body.shapes.filter(s => s.main).length > 1) return answer({ detail: 'shapes are a list of at most 40, with one main area' }, 400);
      layout.shapes = body.shapes;
    }
    if ('width_m' in body) { if (body.width_m === null) delete layout.width_m; else layout.width_m = body.width_m; }
    if ('ceiling' in body) {
      if (body.ceiling !== null && !(body.ceiling >= 1.5 && body.ceiling <= 60)) return answer({ detail: 'a ceiling is 1.5 to 60 m above the floor' }, 400);
      if (body.ceiling === null) delete layout.ceiling; else layout.ceiling = body.ceiling;
    }
    if (body.scale) {
      const { a, b, metres } = body.scale, across = Math.hypot(b[0] - a[0], (b[1] - a[1]) * layout.depth);
      if (!(across >= 0.02) || !(metres > 0)) return answer({ detail: 'the two points are too close together to measure by: mark two far apart' }, 400);
      layout.width_m = +(metres / across).toFixed(3);
    }
    if ('background' in body) layout.background = null;
    if (body.targets) { layout.targets = { ...(layout.targets || {}) }; for (const [k, v] of Object.entries(body.targets)) { if (v === null) delete layout.targets[k]; else layout.targets[k] = v; } }
    return setLaid(layout);
  }
  async function setBackgroundPost(blob, query) {
    const room = S.answers['/api/stage'].room;
    if (query.get('kind') === 'pdf') return answer({ detail: 'In the demo, PDF plans are not drawn (the manager draws them, in a process of its own): give a picture of the plan, or make a map from photos.' }, 400);
    let bitmap; try { bitmap = await createImageBitmap(blob); } catch (error) { return answer({ detail: 'a picture is a PNG or a JPEG (or give a PDF floor plan)' }, 400); }
    const id = `demo${String(Date.now()).padStart(60, '0')}`;
    S.setPictures = S.setPictures || {}; S.setPictures[id] = URL.createObjectURL(blob);
    const layout = room.set.layout ? copy(room.set.layout) : { depth: 0.8, shapes: [], targets: {}, cameras: copy(room.map) };
    layout.background = { image: id, from: query.get('kind') || 'image', w: bitmap.width, h: bitmap.height, ...(query.get('photos') ? { photos: Number(query.get('photos')) } : {}) };
    layout.depth = Number(query.get('depth')) || Math.min(2, Math.max(0.25, bitmap.height / bitmap.width));
    if (query.get('width_m')) layout.width_m = Number(query.get('width_m'));
    note('In the demo the picture is shown while you are here, but not kept: nothing leaves your browser.');
    return setLaid(layout);
  }
  // A picture made in this visit, by its stand-in name, for setmap.js; a recorded one is a file of the site.
  window.concertDemo = Object.assign(window.concertDemo || {}, { setPicture: id => S.setPictures?.[id] || null });

  // What each camera is there to show, as the director page and Stage Shots' who-is-who buttons set it.
  function focusPost(given) {
    const d = director(), focus = { ...(d.camera_focus || {}), ...given };
    for (const [id, keys] of Object.entries(focus)) if (!keys.length) delete focus[id];
    d.camera_focus = focus;
    const names = { ...(S.answers['/api/stage/place'] || {}).names };
    for (const c of S.answers['/api/stage'].cameras) (S.recordedFocus[c.id] || []).forEach((key, i) => { names[key] = names[key] || c.instruments[i]; });
    for (const c of S.answers['/api/stage'].cameras) if (c.id in given) c.instruments = (focus[c.id] || []).map(key => names[key] || key.replace(/^custom:/, ''));
  }

  // Stage layout's "Place cameras from the wide shot" (experimental): a few seconds of looking, then what the demonstration
  // manager found from its wide camera (Centre Wide). Its answers change from one look to the next, as its director
  // zooms, so these are copied from its looks (2026-10-18), the picture they are drawn over is the one build.py's look
  // recorded, and anything else is the recording's. From another camera nothing was recorded.
  const LOOK = { rounds: 5, round: 1.2, naming: 2 };
  const FOUND = {
    'a76e3060-1ffb-5873-895c-3151261352ac': { found: true, left: 0.0788, right: 0.4406, outline: [[0.0796, 0.3196], [0.4398, 0.3194], [0.4406, 0.6788], [0.0788, 0.6791]], turn: -15, matches: 45, rounds: 5, agreeing: 5, layout: { x: 0.214, y: 0.55, w: 0.43 }, aim: 345, plays: { plays: 'vocals', sure: 0.86 } },
    '1ce523cc-1cb8-5712-bcbd-0f8f16bc8498': { found: true, left: 0.3582, right: 0.6598, outline: [[0.3599, 0.349], [0.6596, 0.3508], [0.6598, 0.6507], [0.3582, 0.6513]], turn: 0, matches: 36, rounds: 5, agreeing: 5, layout: { x: 0.511, y: 0.55, w: 0.37 }, aim: 0, plays: { plays: 'guitar_or_bass', sure: 0.52 } },
    '91e097bb-25db-5054-bcf4-462fa19129b9': { found: true, left: 0.5995, right: 0.9396, outline: [[0.5995, 0.3299], [0.9396, 0.3305], [0.9396, 0.6706], [0.5996, 0.6709]], turn: 15, matches: 35, rounds: 5, agreeing: 5, layout: { x: 0.811, y: 0.25, w: 0.38 }, aim: 15, plays: { plays: 'drums', sure: 0.93 } },
    '649b0963-0a5f-5140-a2e9-4bf3a9f526df': { found: false, why: 'nothing in common with the wide picture', rounds: 5, agreeing: 0, plays: { plays: 'keyboards', sure: 0.71 } },
    '79454bd5-6007-5276-9143-903d0cf2fcc4': { found: false, why: 'nothing in common with the wide picture', rounds: 5, agreeing: 0 },
  };
  function placing() {
    const found = S.answers['/api/stage/place'] || { running: false, available: false, why: 'it is not in this demo' };
    const { wide, round, rounds, started, finished, cameras, people, step, problem, ...always } = found;
    const report = { ...copy(always), running: false, showing: {} };
    for (const c of S.answers['/api/stage'].cameras) report.showing[c.id] = (director().camera_focus || {})[c.id] || [];
    const look = S.look; if (!look) return report;
    const t = now() - look.started, looking = LOOK.rounds * LOOK.round;
    Object.assign(report, { wide: look.wide, rounds: LOOK.rounds, started: look.started, round: Math.min(LOOK.rounds, Math.floor(t / LOOK.round)) });
    if (t < looking + LOOK.naming) return { ...report, running: true, step: t >= looking && found.naming ? 'naming' : null, cameras: {} };
    report.finished = look.started + looking + LOOK.naming;
    const fixed = Object.keys(FOUND).every(id => named(id) && id !== wide) && named(wide) === 'Centre Wide';
    if (look.wide === wide) return { ...report, cameras: copy(fixed ? FOUND : cameras || {}), ...(people ? { people: copy(people) } : {}) };
    report.cameras = {};
    for (const c of S.answers['/api/stage'].cameras) if (c.id !== look.wide) report.cameras[c.id] = { found: false, why: `in this demo only a look from the ${named(wide) || 'wide'} camera was recorded`, rounds: LOOK.rounds, agreeing: 0 };
    return report;
  }
  function placePost(body) {
    if (!named(body.wide)) return answer({ detail: 'No such camera' }, 404);
    if (placing().running) return answer({ detail: 'A look is already being taken' }, 409);
    S.look = { wide: body.wide, started: now() }; save(); return answer(placing());
  }
  // The Users page: accounts added, renamed, given another role or a new password, or removed, as the manager answers.
  function usersPost(path, body) {
    const state = S.answers['/api/users'] || (S.answers['/api/users'] = { users: [], roles: { admin: 'administrator', operator: 'operator', tester: 'tester', stage: 'Stage Shots' } });
    const list = state.users, roles = Object.keys(state.roles), made = () => `demo-${Math.random().toString(36).slice(2, 10)}`;
    const admins = list.filter(u => u.role === 'admin').length;
    // An administrator's authenticator code, for administering from the camera network: nothing to scan in a demo.
    if (path.endsWith('/second-step')) return answer({ detail: 'In the demo there is no authenticator code to set up: on a real manager, an administrator scans a QR code here with an authenticator app.' }, 409);
    if (path === '/api/users') {
      const name = String(body.name || '').trim().replace(/\s+/g, ' ');
      if (!name || name.length > 40) return answer({ detail: 'A name is 1 to 40 characters' }, 400);
      if (list.some(u => u.name.toLowerCase() === name.toLowerCase())) return answer({ detail: `There is already an account called ${name}` }, 400);
      if (!roles.includes(body.role)) return answer({ detail: `role must be one of ${roles.join(', ')}` }, 400);
      list.push({ id: Math.random().toString(16).slice(2, 14), name, role: body.role, since: now(), you: false, logged_in: 0, second_step: { code: false, backups_left: 0, devices: [] } }); save();
      return answer({ ...state, ...(body.password ? {} : { password_once: made() }) });
    }
    const user = list.find(u => u.id === path.split('/').pop());
    if (!user) return answer({ detail: 'No such account' }, 404);
    const last = user.role === 'admin' && admins === 1;
    if (body.remove) { if (last) return answer({ detail: 'This is the only administrator: make another administrator first' }, 400); list.splice(list.indexOf(user), 1); save(); return answer(state); }
    if (body.role && body.role !== user.role) { if (last) return answer({ detail: 'This is the only administrator: make another administrator first' }, 400); user.role = body.role; }
    if (body.name) user.name = String(body.name).trim();
    save();
    return answer({ ...state, ...(body.password === 'new' ? { password_once: made() } : {}) });
  }
  // Testing allowed for a time, or ended, as POST /api/testing answers.
  function testingPost(body) {
    const state = S.answers['/api/users'] || { users: [], roles: {} };
    if ('stream_url' in body) {
      if (typeof body.stream_url !== 'string' || (body.stream_url.trim() && !/^rtmps?:\/\//i.test(body.stream_url.trim()))) return answer({ detail: 'stream_url is an rtmp:// or rtmps:// address, or "" for none' }, 400);
      state.testing = { ...state.testing, stream_set: !!body.stream_url.trim(), stream_live: false }; save();
      return answer(state);
    }
    const open = body.hours === 'open';
    if (!open && (typeof body.hours !== 'number' || body.hours < 0 || body.hours > 12)) return answer({ detail: 'hours is 0 to 12, or "open"' }, 400);
    state.testing = { ...state.testing, until: open || !body.hours ? null : now() + body.hours * 3600, open, run: !!(body.hours && body.run) }; save();
    if (S.answers['/api/cameras']) { S.answers['/api/cameras'].testing = body.hours ? { until: state.testing.until, open, run: state.testing.run } : null; save(); }
    return answer(state);
  }
  // What the demo cannot do, answered as the manager refuses a request, in words the page shows: each needs real
  // cameras, phones, files or OBS. (A setting it can show is merged below instead, and "shown but not kept".)
  const REFUSED = [
    [/^\/api\/cameras\/[^/]+$/, 'In the demo the simulated cameras stay: on a real manager this frees the camera’s slot.'],
    [/^\/api\/network-cameras$/, 'In the demo the simulated cameras stay as they are: on a real manager this adds the network camera, over SRT through the camera relay or over NDI.'],
    [/^\/api\/colour\/(capture|calibrate|obs|settings|camera|camera\/picture|match)$/, 'In the demo the colour stays as the demonstration manager matched it: its pictures are drawn stills, with no camera to take, fit, match or set again, and the network camera’s own picture stays as Calibrate colour left it.'],
    [/^\/api\/desk\/capture$/, 'In the demo no interface is plugged into this computer: on a real manager the mixer’s USB is captured here and sent to the desk as the audio node’s stream, every channel kept while OBS records.'],
    [/^\/api\/creator\/preview$/, 'In the demo there is no live picture to look for people in: on a real manager the camera’s picture is looked at now.'],
    [/^\/api\/face-blur\/(experimental|remove)$/, 'In the demo face blur stays as it is shown: on a real manager this changes OBS’s scenes.'],
    [/^\/api\/kitchen\/key$/, 'In the demo there is no host’s tablet to set up again: on a real manager this makes a new link, and tablets set up before need it.'],
    [/^\/api\/locations\/(export|import)$/, 'In the demo there are no location files to save or bring in: on a real manager a location is kept in a file with its passphrase.'],
    [/^\/api\/network\/move$/, 'In the demo the cameras are on no network to move: on a real manager each phone is told to join the new one.'],
    [/^\/api\/support\/file$/, 'In the demo there is no computer to make a support file of: on a real manager this saves one file with the logs, the checks and the settings, without passwords or names.'],
    [/^\/api\/offload\//, 'In the demo there are no recordings on the cameras to copy, move or delete: on a real manager they come over Wi-Fi to the library folder.'],
    [/^\/api\/people\/picture$/, 'In the demo there is no live picture to take a performer’s from: the pictures shown were drawn by the demonstration manager.'],
    [/^\/api\/stage\/room\/(place|placing\/[^/]+\/corners)$/, 'In the demo the phones are made up and have no AR: on a real manager the phone finds the floor and sends one picture to mark the set’s corners on. The Crowd camera shows what comes of it: a placement to use or leave.'],
    [/^\/api\/stage\/set\/scanned\/[^/]+\/keep$/, 'In the demo nothing is kept: on a real manager this keeps the scan, its pictures and your tape lengths in that computer’s own data folder, to tune the scan against real rooms. It is never sent anywhere.'],
    [/^\/api\/stage\/set\/scanned\/[^/]+\/names$/, 'In the demo there is no vision model to ask: on a real manager it looks at the scan’s pictures and names each piece (a stove, a sink, a drum riser). Put the names right by hand here.'],
    [/^\/api\/phones\/(code|[^/]+\/setup)$/, 'In the demo no phones are plugged into this computer: on a real manager a new phone is set up from here, or by the code it scans.'],
  ];
  function merge(path, body) {
    const target = S.answers[path];
    if (target && typeof target === 'object' && body && typeof body === 'object' && !Array.isArray(body)) {
      for (const [k, v] of Object.entries(body)) if (k in target && typeof target[k] === typeof v) target[k] = v;
      save(); return answer(target);
    }
    note('In the demo this setting is shown but not kept.');
    return answer(target || { ok: true, demo: true });
  }
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    await ready;
    const method = (init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
    const path = url.pathname, query = url.search.slice(1);
    // What a camera sees now, for a map from photos: its recorded picture.
    const grabbed = method === 'GET' && path.match(/^\/api\/stage\/set\/grab\/([^/]+)$/); if (grabbed) return realFetch(`/api/colour/preview/${grabbed[1]}`);
    // Photos a phone measured with its AR (setmeasure.py): recorded with the demonstration manager's made-up measuring.
    if (method === 'GET' && /^\/api\/stage\/set\/measured\/[^/]+\/\d+$/.test(path)) return realFetch(path);
    // A phone's walk round the set (setscan.py), set aside: not wanted. Gone from every kind of event's answer.
    const unscanning = method === 'DELETE' && path.match(/^\/api\/stage\/set\/scanned\/([^/]+)$/);
    if (unscanning) {
      const camera = decodeURIComponent(unscanning[1]);
      if (!(S.answers['/api/stage'].room?.set?.scanned || []).some(m => m.camera === camera)) return answer({ detail: 'No scan from that camera' }, 404);
      scannedGone(camera); save(); return answer(read('/api/stage'));
    }
    // The set from one photo (setphoto.py): the photo and its map as the demonstration manager made them, recorded.
    if (method === 'GET' && /^\/api\/stage\/set\/photo\/(photo|map)\.jpg$/.test(path)) return realFetch(path);
    if (method === 'DELETE' && path === '/api/stage/set/photo') { const set = S.answers['/api/stage'].room?.set; if (set?.photo) set.photo.held = null; save(); return answer(read('/api/stage')); }
    const forgetting = method === 'DELETE' && path.match(/^\/api\/stage\/set\/measured\/([^/]+)$/);
    if (forgetting) {
      // Taken into the map: the manager holds them no longer, in every kind of event's answer.
      const camera = decodeURIComponent(forgetting[1]);
      for (const stage of [S.answers['/api/stage'], ...Object.values(S.kinds || {}).map(k => k['/api/stage'])]) {
        const set = stage?.room?.set; if (set?.measured) set.measured = set.measured.filter(m => m.camera !== camera);
      }
      save(); return answer(read('/api/stage'));
    }
    // A phone's own placement from its AR (setplace.py), set aside: taken onto the map (through /api/stage), or not
    // wanted. The demonstration manager's made-up phone placed itself; the manager holds it no longer, in any kind of event.
    const unplacing = method === 'DELETE' && path.match(/^\/api\/stage\/room\/placed\/([^/]+)$/);
    if (unplacing) {
      const camera = decodeURIComponent(unplacing[1]);
      if (!(S.answers['/api/stage'].room?.placed || []).some(p => p.camera === camera)) return answer({ detail: 'No placement from that camera: it is kept for 30 minutes' }, 404);
      for (const stage of [S.answers['/api/stage'], ...Object.values(S.kinds || {}).map(k => k['/api/stage']), ...Object.values(S.rooms || {}).map(room => ({ room })), { room: S.plainRoom }]) {
        if (stage?.room?.placed) stage.room.placed = stage.room.placed.filter(p => p.camera !== camera);
      }
      save(); return answer(read('/api/stage'));
    }
    // The Show page's programme picture: the recorded picture of the camera on air (of a split's first camera).
    if (method === 'GET' && path === '/api/programme/picture') {
      const d = cams().director, shown = d.on_air || (d.pair || [])[0];
      return shown ? realFetch(`/api/colour/preview/${encodeURIComponent(shown)}`) : answer({ detail: 'No picture: nothing is on air' }, 409);
    }
    // The folder window (folders.js): a made-up drive with one show on it.
    if (method === 'GET' && path === '/api/folders') {
      const drive = '/Volumes/Footage', tree = { [drive]: ['Autumn session'], [`${drive}/Autumn session`]: ['Balcony', 'Drums', 'Stage left'] }, at = url.searchParams.get('path') || null, inside = tree[at] || [], show = at === `${drive}/Autumn session`;
      return answer({ path: at, name: at ? at.split('/').at(-1) : 'This computer', way: at ? at.slice(9).split('/').map((name, n, all) => ({ name, path: `/Volumes/${all.slice(0, n + 1).join('/')}` })) : [], folders: inside.map(name => ({ name, path: `${at}/${name}` })), files: [],
        holds: at ? { cameras: show ? inside : [], shows: at === drive ? inside : [], videos: 93, sounds: show || at === drive ? 2 : 0 } : null, places: [{ name: 'Footage', path: drive, kind: 'drive', free: 6e11 }] });
    }
    // The sound recordings of the made-up show (importedshows.js): its two sets, and the same music song by song.
    if (method === 'GET' && path === '/api/imported-shows/recordings') {
      const one = (sound, seconds, ticked) => ({ sound, name: sound.split('/').at(-1), folder: sound.split('/').slice(0, -1).join('/'), seconds, why: null, ticked });
      return answer({ recordings: [one('Audio/Set 1.wav', 3127, true), one('Audio/Set 2.wav', 2264, true), ...[287, 341, 236, 412].map((seconds, n) => one(`Audio/Songs/Song ${n + 1}.m4a`, seconds, false))],
        why: url.searchParams.get('show') ? '' : '2 recordings are much longer than the rest. The other 4, 4 to 7 minutes each, look like single songs of the same show, so they are not ticked. Tick any you want as a part of its own.' });
    }
    if (method === 'GET') { const data = read(path, query); return data === null ? answer({ detail: 'Not in the demo' }, 404) : answer(data); }
    if (path === '/api/stage/set/background') return setBackgroundPost(init.body, url.searchParams);
    let body = {}; try { body = init.body ? JSON.parse(init.body) : {}; } catch (error) { body = {}; }
    if (path === '/api/login') return answer(S.answers['/api/session']);
    if (path.startsWith('/api/users')) return usersPost(path, body);
    if (path === '/api/testing') return testingPost(body);
    if (path === '/api/testing/key') return answer({ detail: 'In the demo there is no computer to keep a key on: on a real manager this writes one to a private file there.' }, 409);
    if (path === '/api/logout') { note('This is a demo: there is nobody to log out.'); return answer({ logged_out: false }); }
    if (path === '/api/power/switch') {
      // A charger plug (plug.py), switched as the manager would: there are no plugs here.
      const plug = (cams().power?.plugs || []).find(p => p.id === body.id);
      if (!plug) return answer({ detail: 'There is no such plug' }, 404);
      if (typeof body.on !== 'boolean') return answer({ detail: 'on must be true or false' }, 400);
      Object.assign(plug, { on: body.on, checked: now() }); save(); return answer(cams().power);
    }
    if (path === '/api/power/plug' || path === '/api/power/login') { note('This is a demo: the plugs’ settings stay as they are, and no login is kept.'); return answer(cams().power); }
    if (path === '/api/addons') {
      // OBS and NDI (addons.js): what the recording's manager would refuse is refused in its words.
      const s = S.answers['/api/addons'], name = Object.keys(body)[0], why = body[name] === false && s?.refused?.[name];
      if (!s) return answer({ detail: 'In the demo the add-ons stay as they are.' }, 409);
      if (why) return answer({ detail: `${name.toUpperCase()} cannot be switched off: ${why}` }, 409);
      if (name === 'ndi') { s.ndi_set = body.ndi; s.ndi = s.obs && s.ndi_set; }
      if (name === 'obs') { s.obs = body.obs; s.ndi = s.obs && s.ndi_set; }
      save(); return answer(s);
    }
    if (path === '/api/engine' && S.answers['/api/stream'] && Object.keys(body).some(k => k === 'stream' || k.startsWith('stream_'))) {
      // The Live stream page (livestream.js): the choices are kept as a manager keeps them, but never a stream key
      // somebody types here, only that there is one; nothing is streamed.
      const s = S.answers['/api/stream'], out = s.out;
      if ('stream_server' in body) {
        const known = s.services.find(one => one.servers.some(at => at.url === body.stream_server));
        const next = !body.stream_server ? null : known ? known.id : 'other';
        if (next !== s.service || next === 'other') out.key_set = false;
        let host = null; try { host = body.stream_server ? new URL(body.stream_server).host : null; } catch (error) { /* said as unknown */ }
        Object.assign(s, { service: next, server: host, server_url: known ? body.stream_server : null }); out.server_set = !!next;
      }
      if ('stream_key' in body) out.key_set = !!body.stream_key;
      if ('stream' in body) out.switched_on = !!body.stream;
      if ('stream_width' in body) s.width = body.stream_width || 1920;
      if ('stream_kbps' in body) s.kbps = body.stream_kbps;
      if ('stream_overlay' in body) s.overlay = body.stream_overlay;
      if ('stream_adapt' in body) out.adapts = body.stream_adapt;
      if ('stream_single' in body) { s.single = body.stream_single; out.adapts = !s.single; }
      save(); note('This is a demo: nothing is streamed, and a stream key typed here is not kept.'); return answer({ stream_out: out });
    }
    if (path === '/api/keep-awake') { note('This is a demo: keeping the Mac awake is only shown, and the schedule stays as it is.'); return answer(cams().keep_awake || {}); }
    if (path === '/api/ai' && (typeof body.model === 'string' || String(body.run || '').startsWith('model:'))) {
      // The model this computer runs for the director (ai.py MODELS, AI assistance on the Director page): chosen as on a
      // manager, which downloads one that is not there yet and restarts a running model as the one chosen. None runs here.
      const report = S.answers['/api/ai'] || {}, models = report.models || [];
      const wanted = models.find(m => m.id === (typeof body.model === 'string' ? body.model : String(body.run).slice(6)));
      if (!wanted) return answer({ detail: `the model must be one of ${models.map(m => m.id).join(', ')}` }, 400);
      if (typeof body.model === 'string') {
        for (const model of models) model.chosen = model === wanted;
        note(`In the demo no model runs: on a real manager a running model restarts as ${wanted.name}, and the director asks it by that name.`);
      } else { wanted.here = true; note(`In the demo nothing is downloaded: on a real manager ${wanted.name} (about ${wanted.gigabytes} GB) comes from its publisher’s page.`); }
      save(); return answer(report);
    }
    if (path === '/api/settings/recordings-folder') {
      // Where the programme is recorded (routes/director.py): kept in the tab. There is no drive here to try.
      const folder = typeof body.path === 'string' ? body.path.trim() : '';
      if (!/^[/~]/.test(folder)) return answer({ detail: 'Use a full path such as /Volumes/My SSD/Programme or ~/Videos/Program' }, 400);
      if (director().recording) return answer({ detail: 'Not now: the programme is being recorded' }, 409);
      director().folder = folder; if (S.answers[path]) S.answers[path].folder = folder; save();
      return answer({ folder, note: 'This is a demo: nothing is recorded. On a real manager new recordings go here.' });
    }
    if (path === '/api/settings/phone-recording') {
      // Whether the pages offer to start recording on the phones (routes/power.py): kept in the tab, and told to every page.
      if (typeof body.enabled !== 'boolean') return answer({ detail: 'enabled must be true or false' }, 400);
      cams().phone_recording = body.enabled; save(); return answer({ phone_recording: body.enabled });
    }
    if (path === '/api/director') return directorPost(body);
    if (path === '/api/start-check') return startFixPost(body);
    if (path === '/api/get-ready') return getReadyPost(body);
    if (path === '/api/end-show') return endShowPost(body);
    if (path === '/api/remote') return remotePost(body);
    if (path === '/api/remote/press') return remotePress(body);
    if (path === '/api/event-mode') return kindPost(body);
    if (path === '/api/scene-chat') return chatPost(body);
    // Search's assistant (helpdesk.py): no model runs behind the demo, so it answers as a manager at No AI does, with
    // the guide's own words (the search itself is the page's, and finds the same places and pieces as on an installation).
    if (path === '/api/help/ask') {
      if (typeof body.question !== 'string' || !body.question.trim()) return answer({ detail: 'Type a question first' }, 400);
      const pieces = (S.help || { sections: [] }).sections;
      const sources = (body.sections || []).map(id => pieces.find(piece => piece.id === id)).filter(Boolean).slice(0, 4).map(piece => ({ id: piece.id, doc: piece.doc, title: piece.title }));
      return answer({ answer: null, how: 'guide', why: S.help ? S.help.assistant.why : null, sources, places: (body.places || []).slice(0, 6), ms: null });
    }
    if (path.startsWith('/api/social-cuts')) return socialPost(path, body);
    if (path.startsWith('/api/packs/')) return packsPost(path, body || {});
    if (path.startsWith('/api/credits')) return creditsPost(path, body);
    if (path === '/api/shows' && S.answers[path]) return showsPost(body);
    if (path.startsWith('/api/brands')) return brandsPost(path, body || {}, url.searchParams);
    // Imported shows (showimport/): one made-up show to look at; there is no footage behind it.
    if (path === '/api/imported-shows') return answer({ detail: 'In the demo there is no footage to work on: on your own computer this looks through a folder of it, cuts it and makes the programme.' }, 409);
    if (path === '/api/voice') return voiceShotPost(body);
    if (path === '/api/desk') {
      // The mixing desk's settings (deskaudio.change), checked as the manager checks them and kept in this tab.
      const allowed = ['on', 'host', 'port', 'channels', 'strips', 'tap'];
      if (!body || typeof body !== 'object' || Object.keys(body).some(k => !allowed.includes(k))) return answer({ detail: 'give on, host, port, channels, strips or tap' }, 400);
      if ('on' in body && typeof body.on !== 'boolean') return answer({ detail: 'on is true or false' }, 400);
      if ('port' in body && (!Number.isInteger(body.port) || body.port < 1024 || body.port > 65534)) return answer({ detail: 'port is 1024 to 65534 (the sender reports come to the next one)' }, 400);
      if ('port' in body && body.port + 1 >= 9990 && body.port <= 10063) return answer({ detail: 'ports 9990 to 10063 are the programme mix’s and the cameras’' }, 400);
      if ('channels' in body && (!Number.isInteger(body.channels) || body.channels < 1 || body.channels > 64)) return answer({ detail: 'channels is 1 to 64' }, 400);
      if ('host' in body && (typeof body.host !== 'string' || (body.host.trim() && !/^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/.test(body.host.trim())))) return answer({ detail: 'host is the node’s name or address, or empty for any' }, 400);
      if ('tap' in body && !(body.tap in DESK_TAPS)) return answer({ detail: `tap is one of ${Object.keys(DESK_TAPS).join(', ')}` }, 400);
      if ('strips' in body) {
        if (!body.strips || typeof body.strips !== 'object' || Array.isArray(body.strips)) return answer({ detail: 'strips is {channel: {name, colour}}' }, 400);
        for (const [c, strip] of Object.entries(body.strips)) {
          if (!/^\d+$/.test(c) || Number(c) < 1 || Number(c) > 64) return answer({ detail: 'a channel is 1 to 64' }, 400);
          if (!strip || typeof strip !== 'object' || !Object.keys(strip).length || Object.keys(strip).some(k => !['name', 'colour', 'role', 'cameras', 'declined'].includes(k))) return answer({ detail: 'each channel has a name, a colour, a role, its cameras or what was declined' }, 400);
          if ('role' in strip && strip.role !== null && !(strip.role in DESK_ROLES)) return answer({ detail: `a role is one of ${Object.keys(DESK_ROLES).join(', ')}, or null for none` }, 400);
          const paired = new Set((cams()?.cameras || []).map(c => c.id));
          for (const part of ['cameras', 'declined']) {
            if (!(part in strip)) continue;
            if (!Array.isArray(strip[part]) || strip[part].length > 8 || strip[part].some(id => typeof id !== 'string')) return answer({ detail: `${part} is a list of at most 8 camera ids` }, 400);
            if (strip[part].some(id => !paired.has(id))) return answer({ detail: 'No such camera' }, 404);
          }
          if ('name' in strip && (typeof strip.name !== 'string' || strip.name.trim().length > 16 || /[\x00-\x1f\x7f]/.test(strip.name))) return answer({ detail: 'a name is up to 16 characters, on one line' }, 400);
          if ('colour' in strip && strip.colour !== null && !DESK_COLOURS.includes(strip.colour)) return answer({ detail: `a colour is one of ${DESK_COLOURS.join(', ')}, or null for none` }, 400);
        }
        const kept = { ...(S.deskStrips || {}) };
        for (const [c, strip] of Object.entries(body.strips)) kept[String(Number(c))] = { ...(kept[String(Number(c))] || {}), ...('name' in strip ? { name: strip.name.trim().split(/\s+/).join(' ') } : {}), ...('colour' in strip ? { colour: strip.colour } : {}), ...('role' in strip ? { role: strip.role } : {}), ...('cameras' in strip ? { cameras: [...new Set(strip.cameras)] } : {}), ...('declined' in strip ? { declined: [...new Set(strip.declined)] } : {}) };
        S.deskStrips = kept;
      }
      if ('tap' in body) S.deskTap = body.tap;
      const { strips, tap, ...rest } = body;
      S.desk = { ...(S.desk || {}), ...rest, ...('host' in rest ? { host: rest.host.trim() } : {}) };
      save(); return answer(deskRead());
    }
    if (path === '/api/desk/mix') {
      // The strips' faders, mutes, the master, the pair and the meters' choice: as {"desk_mix"} to Programme sound.
      const wrong = deskMixChange(body);
      return wrong ? answer({ detail: wrong }, 400) : answer(deskRead());
    }
    if (path.startsWith('/api/desk/identify')) return identifyPost(path, body);
    if (path.startsWith('/api/cameras/sees')) return seesPost(path, body);
    if (path === '/api/desk/pair') return pairPost(body);
    if (path === '/api/desk/clips') {
      // A held clip let go ({"channel": n}), or every one ({}).
      if (!body || typeof body !== 'object' || Object.keys(body).some(k => k !== 'channel') || ('channel' in body && (!Number.isInteger(body.channel) || body.channel < 1 || body.channel > 64))) return answer({ detail: 'Send {} for every channel, or {"channel": 1 to 64}' }, 400);
      const cleared = { ...(S.deskClipsCleared || {}) };
      if ('channel' in body) cleared[body.channel] = now(); else cleared[DESK_CLIPS] = now();
      S.deskClipsCleared = cleared; save(); return answer(deskRead());
    }
    if (path === '/api/programme-sound') {
      // Programme sound from one camera (programmesound.py), as the manager answers; and lip sync on its own.
      if ('lip_sync_ms' in body) { S.lipSync = Math.max(-400, Math.min(400, Number(body.lip_sync_ms) || 0)); save(); return answer(programmeSound()); }
      if (body.input_guard) { S.inputGuard = { ...(S.inputGuard || {}), [body.input_guard.camera]: !!body.input_guard.on }; save(); return answer(programmeSound()); }
      if (body.input_volume) { S.inputVolume = { ...(S.inputVolume || {}), [body.input_volume.camera]: body.input_volume.value }; save(); return answer(programmeSound()); }
      if (body.loudness) {
        if ('on' in body.loudness && typeof body.loudness.on !== 'boolean') return answer({ detail: 'on is true or false' }, 400);
        if ('standard' in body.loudness && !LOUDNESS[body.loudness.standard]) return answer({ detail: 'standard is one of online, audio, ebu, atsc' }, 400);
        S.loudness = { ...(S.loudness || {}), ...body.loudness }; save(); return answer(programmeSound());
      }
      if (body.level) { if (typeof body.level.on !== 'boolean') return answer({ detail: 'on is true or false' }, 400); S.soundLevel = body.level.on; save(); return answer(programmeSound()); }
      if (body.mix_db) { S.mixDb = { ...(S.mixDb || {}), [body.mix_db.camera]: body.mix_db.db }; netSound(); save(); return answer(programmeSound()); }
      if ('mix_late_restart' in body) {
        // What is done when the programme mix is found late (mixlate.py): kept in the tab, as the manager keeps it in its settings.
        if (!['idle', 'always', 'never'].includes(body.mix_late_restart)) return answer({ detail: 'mix_late_restart is idle (by itself before the show only), always or never' }, 400);
        S.mixLateRestart = body.mix_late_restart; save(); return answer(programmeSound());
      }
      if (body.desk_mix) {
        // The desk's mix by hand (deskmix.change), and bypass: kept in the tab, as the manager keeps them in its settings.
        const wrong = deskMixChange(body.desk_mix);
        return wrong ? answer({ detail: wrong }, 400) : answer(programmeSound());
      }
      if (body.others && !['aligned', 'muted', 'auto', 'mixed'].includes(body.others)) return answer({ detail: 'others is aligned, muted, auto or mixed' }, 400);
      if ('desk' in body && typeof body.desk !== 'boolean') return answer({ detail: 'desk is true (the mixing desk leads) or false' }, 400);
      if (body.desk && !body.camera) return answer({ detail: 'With the desk leading, name the camera whose picture gives the mix its timing' }, 400);
      if (body.desk && !['muted', 'mixed'].includes(body.others || 'muted')) return answer({ detail: 'With the desk leading, the other cameras stay out (muted) or join it in the mix (mixed)' }, 400);
      if (body.desk && (cams()?.cameras || []).find(c => c.id === body.camera)?.kind === 'network') return answer({ detail: 'a network camera cannot lead the mix: choose a phone to lead, and the network camera joins it' }, 400);
      // With the desk leading it is the programme mix (programmesound.setting): the desk one of its sources, the camera its timing.
      if (body.desk && !S.programmeSound?.desk) S.deskOnAt = now() + 10;          // on air once it has run clean for 10 s
      S.programmeSound = body.camera ? { camera: body.camera, others: body.desk ? 'mixed' : (body.others || 'muted'), ...(body.desk ? { desk: body.others || 'muted' } : {}) } : null;
      S.soundChangedAt = now();
      netSound();                           // a camera that sends no sound in its stream says on its card where its sound is heard now
      save(); return answer(programmeSound());
    }
    if (path === '/api/programme-mix/restart') {
      // "Start the mix afresh" (Manager.mix_restart_by_hand), as the manager answers: refused with no mix running. In
      // the demo nothing is heard, so nothing changes but that it was pressed.
      if (S.programmeSound?.others !== 'mixed') return answer({ detail: 'The programme mix is not running: Programme sound is not the mix, or its leading camera is not streaming' }, 409);
      return answer(programmeSound());
    }
    if (path === '/api/sync/measure') {
      // One camera's lip sync from the room's sound, no flashes (lipsync.py), as the manager answers: in the demo the
      // room always has something to hear, and the camera comes out a few tens of milliseconds from where it was.
      const camera = (cams()?.cameras || []).find(c => c.id === body.camera);
      if (!camera) return answer({ detail: 'No such camera' }, 409);
      const was = S.calibrated?.[camera.id] ?? (S.lipSync || 0), offset = [34, -41, 58, 12, -27][camera.slot % 5], changed = Math.abs(offset) >= 25;
      const set = changed ? was - offset : was;
      S.calibrated = { ...(S.calibrated || {}), [camera.id]: set };
      S.soundMeasured = { ...(S.soundMeasured || {}), [camera.id]: { at: now(), set_ms: set, certainty: 0.8 } };
      save(); return answer({ measured: { name: camera.name, offset_ms: offset, set_ms: set, changed, certainty: 0.8, agreement: 0.9, frames: 176, spread_ms: 9.5 }, preshow: preshowRead() });
    }
    if (path === '/api/sync/calibrate') {
      // Calibrate sync (avsync.py), as the manager answers: in the demo the first three cameras saw the flashes.
      if (body.clear) { S.calibrated = null; S.calibration = null; S.soundMeasured = null; S.beaconRests = null; S.mixTrim = null; S.mixMeasured = null; save(); return answer(programmeSound()); }      // the mix back on its usual timing, too
      calibrateSync(); save(); return answer(programmeSound());
    }
    // Start OBS (obsapp.py): the demonstration's OBS is open, so nothing is started, as the manager answers then.
    if (path === '/api/obs/start') return answer({ started: false, answered: true, seconds: 0, said: 'OBS is already open and answering: nothing was started', obs: obsRead() });
    if (path === '/api/calibrate/start') {
      if (!['sync', 'colour', 'timing', 'walk', 'beacon'].includes(body.kind)) return answer({ detail: 'Send kind (sync, colour, timing, walk or beacon), for colour reference and obs, and for walk all (true: every camera, not only those due)' }, 400);
      if (body.kind === 'beacon' && !standing()) return answer({ detail: 'No stage beacon stands ready: make a spare phone a stage beacon (Stage beacon, below), its beacon screen up' }, 409);
      // As calibrate.py: a run that is measuring is not cut into; one only waiting at a question (here always the
      // visitor's own) is ended for the new one.
      if (S.calRun?.state === 'running' && !S.calRun.ask) return answer({ detail: `A ${S.calRun.kind} calibration is already going on, started by ${S.calRun.by_name}, and it is measuring just now (${S.calRun.said}). It ends by itself within seconds: start again then` }, 409);
      if (S.calRun?.state === 'running') Object.assign(S.calRun, { state: 'stopped', problem: `Ended where it was waiting, for a new run started by ${S.calRun.by_name}. What was measured until then is kept`, show: null, ask: null, ended: now() });
      S.calRun = { id: Math.random().toString(16).slice(2, 14), kind: body.kind, state: 'running', step: 0, show: body.kind === 'colour' ? null : 'flash', said: body.kind === 'sync' ? 'Measuring: keep the phone flashing where every camera sees it (about 15 seconds)' : body.kind === 'timing' ? 'Timing: keep the phone flashing where a network camera and a phone camera both see it (about 20 seconds)' : 'Starting',
        started: now(), ended: null, by_name: S.answers['/api/session']?.name || 'Morgan', answered: 0, result: null, problem: null, yours: true, obs: body.obs !== false, nextAt: now() + 0.5 };
      if (body.kind === 'walk') S.calRun = walkStart(body.all === true);
      // From the stage beacon alone (calibrate.py): the check's steps from the PC or a tablet, nobody walked anywhere.
      // In the demo OBS is never really recording, so it is not refused for that as the manager refuses it.
      if (body.kind === 'beacon') S.calRun = walkStart(false, true);
      save(); return answer(calibrateRead());
    }
    // The colour chart by the beacon (chartwatch.py): read again, matched again, its settings, a camera's spot forgotten.
    if (path === '/api/colour/left-out') {
      // routes/colour.py's colour_left_out: left out of colour matching by the view, or put back.
      const camera = (cams()?.cameras || []).find(c => c.id === body?.camera);
      if (!camera || typeof body.left_out !== 'boolean') return answer({ detail: 'Expected camera (a paired camera) and left_out, true or false' }, 400);
      if (body.left_out) { if (!(S.leftOut || {})[camera.id]) leaveOut(camera.id, 'left out on the Colour page'); }
      else if (S.leftOut?.[camera.id]) {
        delete S.leftOut[camera.id];
        // Get ready's colours step no longer says it is left out (getready.GetReady.put_back).
        const step = S.getReady?.steps.find(s => s.id === 'colours');
        if (step?.left_out_cameras) { step.left_out_cameras = step.left_out_cameras.filter(c => c.id !== camera.id); step.notes = step.notes.filter(n => n !== `${camera.name}: ${LEFT_OUT}`); }
      }
      save(); return answer({ colour: colourRead() });
    }
    if (path === '/api/colour/setups') {
      // routes/colour.py's colour_setup_make: a new setup, empty, and every camera put on it when asked.
      const name = typeof body?.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
      if (!name || name.length > 60) return answer({ detail: 'Give the setup a name: “day”, “lamp”, “stage wash”' }, 400);
      const s = setupsState();
      if (s.list.some(x => x.name.toLowerCase() === name.toLowerCase())) return answer({ detail: `There is already a setup called ${name}` }, 400);
      s.list.push({ name, note: '', made: now(), used: null, in_use: false, cameras: (cams()?.cameras || []).map(c => ({ id: c.id, name: c.name, lut: null, lens: null, when: null, reference: false, light: false, none: 'no LUT in this setup' })) });
      const said = body.use ? setupUse(name) : null; save();
      return answer({ setup: name, ...(said ? { cameras: said, obs: null } : {}), colour: colourRead() });
    }
    if (path === '/api/colour/setups/use') {
      const said = setupUse(body?.name);
      if (!said) return answer({ detail: `No setup called ${body?.name}` }, 409);
      save(); return answer({ setup: body.name, cameras: said, obs: null, colour: colourRead() });
    }
    if (path === '/api/colour/setups/rename') {
      const s = setupsState(), setup = s.list.find(x => x.name === body?.name), to = typeof body?.to === 'string' ? body.to.trim() : '';
      if (!setup || !to) return answer({ detail: setup ? 'Give the setup a name' : `No setup called ${body?.name}` }, 400);
      setup.name = to; save(); return answer({ setup: to, colour: colourRead() });
    }
    if (path === '/api/colour/setups/delete') {
      const s = setupsState(), setup = s.list.find(x => x.name === body?.name);
      if (!setup || setup.in_use) return answer({ detail: setup ? 'The setup in use cannot be deleted: put the cameras on another first' : `No setup called ${body?.name}` }, 400);
      s.list = s.list.filter(x => x !== setup); save(); return answer({ colour: colourRead() });
    }
    if (path === '/api/colour/setups/light') {
      const setup = setupsState().list.find(x => x.in_use);
      if (!setup) return answer({ detail: 'No lighting setup yet: match the cameras first' }, 409);
      const done = setup.cameras.filter(c => c.lut || c.reference).map(c => c.id);
      for (const c of setup.cameras) if (done.includes(c.id)) c.light = true;
      save(); return answer({ cameras: done, colour: colourRead() });
    }
    if (path === '/api/colour/setups/settings') {
      const ranges = { stops: [0.2, 5], warmth: [0.05, 2], seconds: [0, 3600] };
      if (!body || !Object.keys(body).length || Object.keys(body).some(k => !(k in ranges) || typeof body[k] !== 'number' || body[k] < ranges[k][0] || body[k] > ranges[k][1])) return answer({ detail: 'Settings are stops, warmth and seconds' }, 400);
      Object.assign(setupsState().limits, body); save(); return answer({ colour: colourRead() });
    }
    if (path === '/api/colour/chart/check') { const c = chartState(); c.lastAt = now(); c.why = 'asked for on the Colour page'; save(); return answer({ colour: colourRead() }); }
    if (path === '/api/colour/chart/match') {
      const chart = chartRead(), last = chart.last, ids = body?.cameras === 'all' || body?.cameras === undefined ? null : body.cameras;
      if (ids !== null && (!Array.isArray(ids) || !ids.length)) return answer({ detail: 'cameras is "all" or a list of paired cameras' }, 400);
      if (!last || !last.reference) return answer({ detail: 'No camera is streaming with a picture in OBS' }, 409);
      const live = new Set([director().on_air, ...(director().pair || [])].filter(Boolean)), c = chartState();
      const cameras = {};
      for (const e of Object.values(last.cameras)) {
        if (e.reference || (ids && !ids.includes(e.id))) continue;
        if (live.has(e.id)) { cameras[e.id] = { name: e.name, problem: 'on programme: nothing is changed while it is' }; continue; }
        if (!e.found) { cameras[e.id] = { name: e.name, problem: e.problem || 'no colour chart found in its picture' }; continue; }
        if (e.trouble) { cameras[e.id] = { name: e.name, problem: `its chart: ${e.trouble}` }; continue; }
        const after = { mean: [1.9, 2.3, 2.1, 2.6][e.slot % 4], max: [4.4, 5.1, 4.8, 5.6][e.slot % 4] };
        cameras[e.id] = { name: e.name, delta_e: { before: { mean: e.delta_e.mean, max: e.delta_e.max }, after }, in_obs: true,
          ...(e.network ? { camera: { held: 5600, changed: true, now: '5600 K (red −1, blue +3), exposure automatic +1', set: {}, left: [] } } : {}) };
        c.after[e.id] = after;
      }
      c.matched = { at: now(), by: 'asked for on the Colour page', reference: last.reference.name, cameras, ended: now() };
      c.lastAt = now(); c.why = 'after the match'; save();
      return answer({ match: c.matched, colour: colourRead() });
    }
    if (path === '/api/colour/chart/settings') {
      const keys = ['on', 'auto', 'minutes', 'reference'];
      if (!body || typeof body !== 'object' || !Object.keys(body).length || Object.keys(body).some(k => !keys.includes(k))) return answer({ detail: 'Settings are on, auto, minutes and reference' }, 400);
      if (('on' in body && typeof body.on !== 'boolean') || ('auto' in body && typeof body.auto !== 'boolean')) return answer({ detail: 'on and auto are true or false' }, 400);
      if ('minutes' in body && !(typeof body.minutes === 'number' && body.minutes >= 0 && body.minutes <= 120)) return answer({ detail: 'minutes is 0 to 120' }, 400);
      if ('reference' in body && body.reference !== null && !(cams()?.cameras || []).some(k => k.id === body.reference)) return answer({ detail: 'reference is a paired camera, or null' }, 400);
      Object.assign(chartState().settings, body); save();
      return answer({ colour: colourRead() });
    }
    if (path === '/api/colour/chart/forget') {
      if (!(cams()?.cameras || []).some(k => k.id === body?.camera)) return answer({ detail: 'Expected camera' }, 400);
      chartState().forgotten[body.camera] = true; save(); return answer({ colour: colourRead() });
    }
    if (path === '/api/beacon/measure') {
      const state = beaconRead();
      if (state.running) return answer({ detail: 'The stage beacon is measuring already' }, 409);
      if (!state.beacons.some(b => b.online && b.open)) return answer({ detail: 'No stage beacon is connected with its beacon screen up: open the camera app on the beacon phone and choose Stage beacon' }, 409);
      const purpose = ['set', 'own', 'network', 'mix', 'reading'].includes(body?.purpose) ? body.purpose : 'check';
      if (state.clock_running && purpose !== 'reading') return answer({ detail: `${state.clock_running} is showing its stopwatch, and nothing is set or timed while it runs: measure every camera without changing anything, or stop the stopwatch first` }, 409);
      if (purpose === 'network' && !(state.network_cameras || []).length) return answer({ detail: 'No network camera is showing a picture in OBS' }, 409);
      // The programme mix's timing (StageBeacon.start): a 'mix' run's whole purpose, refused with why it cannot be; a
      // 'set' run's by the way while Programme sound is the mix, and said with the run when it could not. For it the
      // camera that leads the mix is put on air and OBS records (the demo's monitor shows it; the shot is put back after).
      const mixed = purpose === 'mix' || (purpose === 'set' && mixLeader()), cannot = mixed ? mixCannot() : null;
      if (purpose === 'mix' && cannot) return answer({ detail: `The programme mix cannot be timed from the stage beacon now: ${cannot}` }, 409);
      S.beaconRun = { at: now(), by: S.answers['/api/session']?.name || 'Morgan', beacon: state.beacons[0].name, state: 'running', cameras: {}, purpose, camera: body?.camera || null,
        ...(purpose === 'network' ? { light_only: true } : {}), ...(mixed && cannot ? { mix: { why: cannot } } : mixed ? { records: mixLeader().id, on_air: mixLeader().name } : {}) };
      if (S.beaconRun.records) mixOnAir(S.beaconRun, mixLeader());
      save(); return answer(beaconRead());
    }
    // Managing the beacon phones (stagebeacon.py): made a beacon or a camera again, tested, a run stopped.
    if (path === '/api/beacon/mode' || path === '/api/beacon/test') {
      const state = beaconRead();
      const phone = [...state.beacons, ...state.candidates].find(p => p.id === body.camera_id);
      if (!phone) return answer({ detail: 'No such phone' }, 404);
      if (path === '/api/beacon/test') {
        if (!state.beacons.includes(phone)) return answer({ detail: `${phone.name} is not a stage beacon` }, 409);
        if (state.running) return answer({ detail: 'The stage beacon is running already: wait for it, or stop it' }, 409);
        S.beaconTest = { at: now(), by: S.answers['/api/session']?.name || 'Morgan', beacon: phone.name, id: phone.id, state: 'running' };
        save(); return answer(beaconRead());
      }
      if (typeof body.on !== 'boolean') return answer({ detail: 'Send on, true or false' }, 400);
      if (body.on && phone.armed) return answer({ detail: `${phone.name} is armed as a camera${phone.streaming ? ' and streaming' : ''}: disarm it first` }, 409);
      if (!body.on && state.running && (S.beaconTest?.state === 'running' ? S.beaconTest.id === phone.id : state.beacons[0]?.id === phone.id)) stopBeacon();
      S.beaconMode = { ...(S.beaconMode || {}), [phone.id]: body.on };
      save();
      return answer({ ...beaconRead(), switched: { name: phone.name, on: body.on, open: body.on, screen: body.on ? 'the beacon screen is up' : 'back to the camera app’s own screen' } });
    }
    if (path === '/api/beacon/stop') { stopBeacon(); save(); return answer(beaconRead()); }
    // The beacon's stopwatch (StageBeacon.clock): started or stopped, its tick on or off while it runs.
    if (path === '/api/beacon/clock') {
      const state = beaconRead(), phone = state.beacons.find(b => b.id === body?.camera_id);
      if (!phone) return answer({ detail: 'No such phone' }, 404);
      if (typeof body.on !== 'boolean') return answer({ detail: 'Send on, true or false, and tick, true or false' }, 400);
      const clocks = { ...(S.beaconClock || {}) }, was = clocks[phone.id];
      if (!body.on) delete clocks[phone.id];
      else clocks[phone.id] = { at: was?.at ?? now(), tick: body.tick ? (was?.tick ?? now()) : null };
      S.beaconClock = clocks; save();
      return answer({ ...beaconRead(), clock_said: { name: phone.name, on: body.on, open: true } });
    }
    if (path === '/api/beacon/settings') {
      if (typeof body.corrects === 'boolean') S.beaconCorrects = body.corrects;
      if (typeof body.auto === 'boolean') S.beaconAuto = body.auto;
      if (typeof body.network === 'boolean') S.beaconNetwork = body.network;
      if (typeof body.level_auto === 'boolean') S.beaconLevelAuto = body.level_auto;
      if ((beaconRead().network_choices || []).includes(body.network_minutes)) S.beaconNetworkMinutes = body.network_minutes;
      if ((beaconRead().reading_choices || []).includes(body.reading_minutes)) S.beaconReadingMinutes = body.reading_minutes;
      if ((beaconRead().levels || []).includes(body.level_db)) S.beaconLevel = body.level_db;
      save(); return answer(beaconRead());
    }
    if (path === '/api/calibrate/choose') return walkChoose(body);
    if (path === '/api/calibrate/take') {
      // A run left waiting, picked up by the page opened again: in the demo it is the visitor's own already.
      if (S.calRun?.state !== 'running' || S.calRun.id !== body.run) return answer({ detail: 'That calibration has ended' }, 409);
      return answer(calibrateRead());
    }
    if (path === '/api/calibrate/shown') {
      if (!S.calRun || S.calRun.id !== body.run) return answer({ detail: 'Not your calibration' }, 409);
      S.calRun.answered = Math.max(S.calRun.answered, Number(body.step) || 0); save(); return answer({ ok: true });
    }
    if (path === '/api/calibrate/moved') {
      // The phone's screen changed size under the chart: a colour run ends there (the page starts it again), and the
      // camera-by-camera run gives up its colour step and asks whether to try again.
      const run = S.calRun;
      if (!run || run.id !== body.run) return answer({ detail: 'Not your calibration' }, 409);
      if (run.state === 'running' && ['black', 'locate', 'chart'].includes(run.show)) {
        const why = 'The phone’s screen changed size, or the phone was turned, while the chart was being read';
        if (run.kind === 'colour') Object.assign(run, { state: 'failed', problem: why, moved: true, show: null, ended: now() });
        else if (run.chart) {
          const at = run.queue[0], said = `${at.kind === 'camera' ? at.name : at.names}’s colours were not read: ${why[0].toLowerCase() + why.slice(1)}`;
          run.chart = null; run.show = null; at.again = at.kind === 'camera' ? said : `${said}. Try again, or go on.`; walkAsk(run);
        }
      }
      save(); return answer(calibrateRead());
    }
    if (path === '/api/calibrate/stop') {
      if (S.calRun?.state === 'running') Object.assign(S.calRun, { state: 'stopped', problem: 'Stopped', show: null, ask: null, ended: now() });
      save(); return answer(calibrateRead());
    }
    if (path === '/api/explain') return explainPost(body);
    if (path === '/api/auto') return autoPost(body);
    const m = path.match(/^\/api\/cameras\/([^/]+)\/commands$/); if (m) return command(decodeURIComponent(m[1]), body);
    const fleet = path.match(/^\/api\/coolers\/(forget|repair)$/); if (fleet) return coolersPost(fleet[1]);
    if (path === '/api/operate/control') return answer({ camera_id: body.camera_id, sent: body.do || (body.pan || body.tilt ? 'gimbal.move' : null), zoom_percent: null, said: null });   // do: a network camera's stop or home
    if (path === '/api/operate/main' || path === '/api/operate/previous') return operatePost(path.endsWith('main'));
    if (path === '/api/operate/settings') { if (![12, 24].includes(body.rate)) return answer({ detail: 'rate is 12 or 24' }, 400); S.answers['/api/operate/settings'] = { rate: body.rate }; save(); return answer({ rate: body.rate }); }
    const moved = path.match(/^\/api\/cameras\/([^/]+)\/accessory$/); if (moved) return accessoryPost(decodeURIComponent(moved[1]), body);
    const staged = path.match(/^\/api\/cameras\/([^/]+)\/gimbal-stage$/); if (staged) return gimbalStagePost(decodeURIComponent(staged[1]), body);
    const framed = path.match(/^\/api\/cameras\/([^/]+)\/framing$/);
    if (framed) {
      // Creator Studio: the framing a camera shows alone (creator.favour), as the manager answers.
      const c = cams(), id = decodeURIComponent(framed[1]);
      if (!c.creator) return answer({ detail: 'Framings are Creator Studio’s: choose it as the kind of event' }, 409);
      if (body.framing !== null && !c.creator.framings.some(f => f.id === body.framing)) return answer({ detail: 'no such framing' }, 400);
      const mine = c.creator.cameras[id] || [];
      c.creator.cameras[id] = body.framing === null ? [] : [body.framing, ...mine.filter(f => f !== body.framing)];
      c.creator.only = { ...(c.creator.only || {}) };
      if (body.framing === null) delete c.creator.only[id]; else c.creator.only[id] = body.framing;
      save(); return answer(c.creator);
    }
    const homed = path.match(/^\/api\/cameras\/([^/]+)\/gimbal-home$/); if (homed) return gimbalHomePost(decodeURIComponent(homed[1]), body);
    const aimed = path.match(/^\/api\/cameras\/([^/]+)\/gimbal-targets$/); if (aimed) return gimbalTargetPost(decodeURIComponent(aimed[1]), body);
    const planned = path.match(/^\/api\/cameras\/([^/]+)\/gimbal-(plan|performer)$/); if (planned) return (planned[2] === 'plan' ? gimbalPlanPost : gimbalPerformerPost)(decodeURIComponent(planned[1]), body);
    const named = path.match(/^\/api\/cameras\/([^/]+)\/name$/); if (named) return renamePost(decodeURIComponent(named[1]), body);
    const networked = path.match(/^\/api\/cameras\/([^/]+)\/network$/); if (networked) return networkPost(decodeURIComponent(networked[1]), body);
    const netfollowed = path.match(/^\/api\/cameras\/([^/]+)\/network-follow$/); if (netfollowed) return networkFollowPost(decodeURIComponent(netfollowed[1]), body);
    if (path === '/api/obs/names') return answer({ sources: {}, scenes: {}, skipped: [] });     // renaming in the demo already carried through
    if (path === '/api/stage' && (body.layout || body.widths || body.room || 'room_width_m' in body)) return stagePost(body);
    if (path === '/api/stage/room/fit') return fit(body);
    if (path === '/api/stage/room/auto') return roomFindPost(body);
    if (path === '/api/stage/room/auto/accept') return roomFindAccept(body);
    if (path === '/api/stage/room/ptz') return ptzPost(body);
    if (path === '/api/stage/place') return placePost(body);
    if (path === '/api/stage/set') return setPost(body);
    const scanUse = path.match(/^\/api\/stage\/set\/scanned\/([^/]+)\/use$/); if (scanUse) return scanUsePost(decodeURIComponent(scanUse[1]), body);
    const scanTape = path.match(/^\/api\/stage\/set\/scanned\/([^/]+)\/measured$/); if (scanTape) return scanMeasuredPost(decodeURIComponent(scanTape[1]), body);
    if (path === '/api/stage/set/photo') return setPhotoPost();
    if (path === '/api/stage/set/photo/size') return setPhotoSize(body);
    if (path === '/api/stage/set/photo/accept') return setPhotoAccept(body);
    if (path === '/api/stage/room/reference') return referencePost(body);
    if (path === '/api/teleprompter') return promptPost(body);
    if (path === '/api/karaoke') return karaokePost(body);
    if (path === '/api/teleprompter/scripts') return promptScriptPost(body);
    if (S.answers['/api/recipe']) {
      const recipeAnswer = { '/api/recipe': loadPost, '/api/recipe/step': stepPost, '/api/recipe/edit': editPost, '/api/recipe/voice': voicePost, '/api/overlay': overlayPost, '/api/recipe/prep': prepPost }[path];
      if (recipeAnswer) return recipeAnswer(body);
    }
    // OBS's scenes looked over (obs.py), as the manager answers: the demo's stand-in OBS already has one for each camera.
    if (path === '/api/obs/scenes') return answer({ sources_made: [], scenes_made: [], cameras: cams().cameras.length, unused: [], left_out: [] });
    // A larger stream's cost to this computer (capacity.py): the demo's made-up answer, well within what it can decode.
    if (path === '/api/capacity/estimate') return answer({ warnings: [], decoder_percent: 20 });
    const refused = REFUSED.find(([pattern]) => pattern.test(path)); if (refused) return answer({ detail: refused[1] }, 409);
    return merge(path, body);
  };

  // ---- the banner and the programme monitor --------------------------------------------------------------
  let noteTimer = null;
  function note(text) {
    const el = document.querySelector('#demo-note'); if (!el) return;
    el.textContent = text; el.hidden = false; clearTimeout(noteTimer); noteTimer = setTimeout(() => { el.hidden = true; }, 4000);
  }
  function monitor() {
    const box = document.querySelector('#demo-monitor'); if (!box || !S) return;
    const d = director(), ids = d.pair || (d.on_air ? [d.on_air] : []);
    const pics = box.querySelector('.pics'), want = ids.join(',');
    if (pics.dataset.ids !== want) {
      pics.dataset.ids = want; pics.replaceChildren(...ids.map(id => { const i = document.createElement('img'); i.src = `/api/colour/preview/${id}`; i.alt = named(id) || ''; return i; }));
    }
    box.querySelector('.what').textContent = ids.length ? (d.pair ? `Split: ${ids.map(named).join(' + ')}` : named(ids[0])) : 'nothing on air';
    // What the overlay lays over the programme in Cooking: a step popped up, the recipe, an ingredient named.
    const layer = box.querySelector('.ovl'), over = overlayNow(), key = JSON.stringify(over);
    if (layer.dataset.key !== key) { layer.dataset.key = key; layer.replaceChildren(...over.map(([kind, top, line]) => { const el = document.createElement('div'); el.className = `o-${kind}`; const b = document.createElement('b'); b.textContent = top; el.append(b); if (line) { const s = document.createElement('span'); s.textContent = line; el.append(s); } return el; })); }
    box.querySelector('.rec').hidden = !d.recording; box.querySelector('.live').hidden = !d.streaming;
  }
  const css = `
    #demo-bar{position:fixed;right:12px;bottom:12px;z-index:9999;background:#2a1f05;color:#ffe2a6;border:1px solid #8a6a1c;border-radius:999px;padding:5px 8px 5px 14px;font:13px/1.3 system-ui,sans-serif;max-width:calc(100vw - 24px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 6px 24px rgba(0,0,0,.45)}
    #demo-bar b{color:#fff} #demo-bar a{color:#ffd27a} #demo-bar button{margin:0 0 0 8px;padding:2px 8px;font-size:12px;background:transparent;color:#ffe2a6;border:1px solid #8a6a1c;border-radius:6px;cursor:pointer}
    #demo-monitor{position:fixed;right:12px;top:76px;z-index:9998;width:240px;background:#0b1117;border:1px solid #547087;border-radius:10px;overflow:hidden;font:12px system-ui,sans-serif;color:#cfe0ee;box-shadow:0 6px 24px rgba(0,0,0,.45)}
    #demo-monitor .pics{display:flex;aspect-ratio:16/9;background:#000} #demo-monitor .pics img{flex:1;min-width:0;object-fit:cover}
    #demo-monitor .row{display:flex;gap:6px;align-items:center;padding:5px 8px} #demo-monitor .what{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #demo-monitor .tag{background:#1d3a50;color:#fff;border-radius:4px;padding:1px 5px;font-weight:600} #demo-monitor .rec{background:#a3261c} #demo-monitor .live{background:#a3261c}
    #demo-monitor{position:fixed} #demo-monitor .ovl{position:absolute;inset:0 0 auto 0;aspect-ratio:16/9;pointer-events:none;font:9px/1.25 system-ui,sans-serif}
    #demo-monitor .ovl div{position:absolute;background:rgba(14,18,24,.86);color:#fff;border-radius:3px;padding:3px 5px;max-width:55%;overflow:hidden}
    #demo-monitor .ovl b,#demo-monitor .ovl span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #demo-monitor .o-popup,#demo-monitor .o-card{top:6px;right:6px;border-left:2px solid #f6c35b} #demo-monitor .o-popup b,#demo-monitor .o-card b{color:#f6c35b}
    #demo-monitor .o-lower{bottom:8px;left:6px;border-left:2px solid #7fc8a9}
    #demo-monitor.small .pics,#demo-monitor.small .ovl{display:none}
    #demo-note{position:fixed;left:50%;transform:translateX(-50%);bottom:70px;z-index:9999;background:#1e2c39;color:#eef4f8;border:1px solid #547087;border-radius:8px;padding:6px 12px;font:13px system-ui,sans-serif}
    body.live-page #demo-monitor{top:auto;bottom:64px}
    @media (max-width:700px){#demo-monitor, body.live-page #demo-monitor{width:132px;top:auto;bottom:108px;right:8px}#demo-bar{right:8px;left:8px;bottom:70px;font-size:12px;white-space:normal;border-radius:12px}}`;
  function decorate() {
    const style = document.createElement('style'); style.textContent = css; document.head.append(style);
    const bar = document.createElement('div'); bar.id = 'demo-bar'; bar.setAttribute('role', 'note');
    bar.innerHTML = '<b>Demo</b> · simulated cameras, nothing connected · <a href="https://github.com/MCVSAID/mcvsaid-app">About</a> · <a href="mailto:beta@mcvsaid.com?subject=MCVSAID%20beta">Join the beta</a><button type="button" id="demo-reset" title="Put everything back as it was">Start over</button><button type="button" id="demo-hide" aria-label="Hide this note">×</button>';
    bar.title = 'The real MCVSAID dashboard, running in your browser with simulated cameras. Nothing is connected and nothing you press leaves your browser; the pictures are drawn stills, not video. Visits are counted by Cloudflare Web Analytics, without cookies.';
    const mon = document.createElement('div'); mon.id = 'demo-monitor'; mon.setAttribute('aria-label', 'Programme monitor (simulated)');
    mon.innerHTML = '<div class="pics"></div><div class="ovl" aria-live="polite"></div><div class="row"><span class="tag">PGM</span><span class="what"></span><span class="tag rec" hidden>REC</span><span class="tag live" hidden>LIVE</span></div>';
    mon.title = 'What the programme shows: a still drawn by the demo for the camera on air'; mon.onclick = () => mon.classList.toggle('small'); 
    // Live's views show the programme themselves, or have camera buttons this would cover: folded there, at the foot.
    if (innerWidth < 700 || ['/', '/show', '/stage', '/remote', '/operate'].includes(location.pathname.replace(/\/+$/, '') || '/')) mon.classList.add('small');
    const toast = document.createElement('div'); toast.id = 'demo-note'; toast.hidden = true; toast.setAttribute('aria-live', 'polite');
    document.body.append(bar, mon, toast);
    bar.querySelector('#demo-hide').onclick = () => { bar.hidden = true; };
    bar.querySelector('#demo-reset').onclick = () => { try { sessionStorage.removeItem(KEY); } catch (error) { /* */ } location.reload(); };
    ready.then(() => { tick(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', decorate); else decorate();
})();
