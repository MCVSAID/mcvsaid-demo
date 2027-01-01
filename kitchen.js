// The host's recipe page (kitchen.html). Asks the manager for the recipe being cooked and where the cooking is
// (/api/kitchen) every couple of seconds, so the operator's moves and the director's own show here too; Next and Back
// (buttons, a swipe, or the arrow keys) move that place for everyone (/api/kitchen/step), and its On screen buttons show or put away the recipe card and pop the step's name up on the
// programme (/api/kitchen/screen). The Step view is the host's teleprompter: the step and every ingredient on the
// screen at once, never scrolled, its words made smaller only as far as they must be to fit (fit). Prompter (its
// button, or P) is that with nothing else, as large as it goes, asked for every second, so a step the host calls
// ("step two", "next step", "on to the next one": speech.py; reading the step out moves nothing) is on this screen
// at once, flashed, with who moved it. What is this device's alone is kept in it: the ingredients ticked, the timers
// running, the text size and Prompter. Once a recording starts, and until a step begins, the Step view is the
// ingredients for the host to go over (ingredients_first): each ticked as the manager hears it named, and when all
// are, the first step (the preparation's, if any) comes up by itself; "prep step one", "next step" or Next does it too. REC in the header says the programme is being recorded and for how long, and
// Record and Stop at the foot start and stop it (/api/kitchen/record), as the Director page's do: they want an
// operator's login, asked for here the first time. Next, Back and the On screen buttons want the page's key instead,
// which this device is given once and keeps: from the link on the dashboard's Recipe page (its QR code; the key is
// the address's #key=…, taken out of the address bar at once), or by an operator logging in here once
// (/api/kitchen/key). Reading the recipe wants neither.
(() => {
  const $ = id => document.getElementById(id);
  const store = {
    get(key, fallback) { try { const v = localStorage.getItem('kitchen.' + key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; } },
    set(key, value) { try { localStorage.setItem('kitchen.' + key, JSON.stringify(value)); } catch (e) { /* kept for this visit only */ } },
  };
  let state = null, view = 'step', busy = false, lastOk = Date.now(), wasFirst = false;
  // The page's key: from the link that set this device up (then taken out of the address, so it is not left in the
  // history or shared with the page's address), or kept from before.
  const linked = /^#key=([A-Za-z0-9_-]{16,128})$/.exec(location.hash);
  if (linked) { store.set('key', linked[1]); try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; } }
  let key = store.get('key', '');
  let scale = store.get('scale', 1), prompter = store.get('prompter', false), shownAt = undefined, poller = null;
  let timers = store.get('timers', []);          // [{id, label, ends, seconds, rang}]

  // -- text size --------------------------------------------------------------------------------------------------
  const setScale = value => { scale = Math.min(prompter ? 2.4 : 1.8, Math.max(0.8, Math.round(value * 10) / 10)); document.documentElement.style.setProperty('--scale', scale); store.set('scale', scale); fit(); };

  // -- the Step view fits the screen ------------------------------------------------------------------------------------
  // The host reads it like a teleprompter, so the step and every ingredient are on the screen at once, never scrolled
  // (2026-12-05). The recipe's words keep the size A+ and A− chose where they fit, and are made smaller (--fit) only as
  // far as they must be: the largest that fits, found in a few tries. A recipe too long for the screen even at a third
  // of the size is shown at that, the rest cut off rather than scrolled.
  const FIT_LEAST = 0.33;
  function fit() {
    const box = document.getElementById('view-step');
    if (!box) return;
    document.body.classList.toggle('stepping', !box.hidden);
    if (box.hidden) return;
    // Whether all of it is inside the view: measured by what is last in each part as well, which a cut-off column hides
    // from scrollHeight.
    const inside = () => {
      const room = box.getBoundingClientRect();
      return [...box.querySelectorAll('.prompt > :not([hidden]), #pantry-list li')].every(el => { const at = el.getBoundingClientRect(); return at.bottom <= room.bottom + 0.5 && at.right <= room.right + 0.5; });
    };
    const fits = size => { box.style.setProperty('--fit', size); return box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth && inside(); };
    if (fits(1)) return;
    let low = FIT_LEAST, high = 1;
    for (let n = 0; n < 8; n++) { const mid = (low + high) / 2; if (fits(mid)) low = mid; else high = mid; }
    box.style.setProperty('--fit', low);
  }
  new ResizeObserver(() => fit()).observe(document.querySelector('main'));
  document.fonts?.ready?.then(() => fit());
  setScale(scale);
  $('smaller').onclick = () => setScale(scale - 0.1);
  $('larger').onclick = () => setScale(scale + 0.1);
  // The text goes up to 2.4x in Prompter, where the step is all there is.
  const setPrompter = on => {
    prompter = !!on; store.set('prompter', prompter); setScale(scale);
    document.body.classList.toggle('prompter', prompter);
    $('prompt').setAttribute('aria-pressed', String(prompter));
    if (prompter) show('step');
    clearInterval(poller); poller = setInterval(load, prompter ? 1000 : 2000);
    if (state) draw();
  };
  $('prompt').onclick = () => setPrompter(!prompter);
  // The foot's height, as laid out, so the page ends above it whatever the buttons wrap to.
  new ResizeObserver(() => {
    const foot = !$('controls').hidden ? $('controls') : !$('follow').hidden ? $('follow') : null;
    document.body.style.setProperty('--foot', (foot ? foot.offsetHeight : 0) + 'px');
  }).observe(document.body);

  // -- views ------------------------------------------------------------------------------------------------------
  const show = name => {
    view = name;
    for (const tab of document.querySelectorAll('#views [role=tab]')) tab.setAttribute('aria-selected', String(tab.dataset.view === name));
    for (const v of ['step', 'ingredients', 'all']) $('view-' + v).hidden = v !== name || !state?.recipe;
    fit();
  };
  for (const tab of document.querySelectorAll('#views [role=tab]')) tab.onclick = () => show(tab.dataset.view);

  // -- times named in a step ("boil for 3 minutes", "at least 30 minutes", "two hours") ------------------------------
  const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    fifteen: 15, twenty: 20, 'twenty-five': 25, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90, half: 0.5 };
  const UNIT = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600 };
  const NUMBER = `(\\d+(?:[.,]\\d+)?|${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})`;
  const TIME = new RegExp(`\\b${NUMBER}(?:\\s*(?:-|–|to|or)\\s*${NUMBER})?(?:\\s+an?)?\\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\\b`, 'gi');
  const value = word => WORDS[word.toLowerCase()] ?? parseFloat(word.replace(',', '.'));
  const times = text => {
    const found = [], seen = new Set();
    for (const match of String(text || '').matchAll(TIME)) {
      const low = value(match[1]), high = match[2] ? value(match[2]) : null, unit = UNIT[match[3].toLowerCase()];
      if (!(low > 0) || !unit) continue;
      const seconds = Math.round(low * unit);
      if (seen.has(seconds) || seconds > 6 * 3600) continue;
      seen.add(seconds);
      const short = match[3].toLowerCase().startsWith('h') ? 'hr' : match[3].toLowerCase().startsWith('s') ? 'sec' : 'min';
      const say = n => String(Math.round(n * 10) / 10);
      found.push({ seconds, label: `${say(low)}${high ? '–' + say(high) : ''} ${short}` });
    }
    return found;
  };
  const clock = seconds => {
    seconds = Math.max(0, Math.ceil(seconds));
    const h = Math.floor(seconds / 3600), m = Math.floor(seconds % 3600 / 60), s = seconds % 60;
    return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(s).padStart(2, '0')}`;
  };

  // -- timers -------------------------------------------------------------------------------------------------------
  let audio = null;
  const beep = () => {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      for (let i = 0; i < 3; i++) {
        const tone = audio.createOscillator(), gain = audio.createGain(), at = audio.currentTime + i * 0.35;
        tone.frequency.value = 880; gain.gain.setValueAtTime(0.0001, at); gain.gain.exponentialRampToValueAtTime(0.4, at + 0.02); gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
        tone.connect(gain).connect(audio.destination); tone.start(at); tone.stop(at + 0.3);
      }
    } catch (e) { /* no sound here: the timer still flashes */ }
    try { navigator.vibrate?.([300, 150, 300]); } catch (e) { /* no vibration */ }
  };
  const saveTimers = () => store.set('timers', timers);
  const startTimer = (seconds, label) => {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch (e) { /* sound starts on a tap, where allowed */ }
    timers.push({ id: Date.now() + Math.random(), label, seconds, ends: Date.now() + seconds * 1000, rang: false });
    saveTimers(); drawTimers();
  };
  const drawTimers = () => {
    const box = $('timers'); box.replaceChildren();
    for (const timer of timers) {
      const left = (timer.ends - Date.now()) / 1000;
      if (left <= 0 && !timer.rang) { timer.rang = true; saveTimers(); beep(); }
      const pill = document.createElement('span');
      pill.className = 'timer' + (timer.rang ? ' rang' : '');
      const words = document.createElement('span');
      words.textContent = timer.rang ? `${timer.label}: done` : `${timer.label} · ${clock(left)}`;
      const more = document.createElement('button');
      more.textContent = '+1'; more.setAttribute('aria-label', 'One more minute');
      more.onclick = () => { timer.ends = Math.max(timer.ends, Date.now()) + 60000; timer.rang = false; saveTimers(); drawTimers(); };
      const stop = document.createElement('button');
      stop.textContent = '✕'; stop.setAttribute('aria-label', timer.rang ? 'Dismiss timer' : 'Stop timer');
      stop.onclick = () => { timers = timers.filter(t => t !== timer); saveTimers(); drawTimers(); };
      pill.append(words, more, stop);
      box.append(pill);
    }
  };
  setInterval(() => { if (timers.length) drawTimers(); }, 500);

  // -- ingredients ticked, by recipe ----------------------------------------------------------------------------------
  const tickKey = () => 'ticked.' + (state?.recipe?.title || '');
  const checklist = (list, items, prefix) => {
    const ticked = new Set(store.get(tickKey(), []));
    list.replaceChildren(...items.map((item, n) => {
      const li = document.createElement('li'), label = document.createElement('label'), box = document.createElement('input'), words = document.createElement('span');
      box.type = 'checkbox'; box.checked = ticked.has(prefix + n + ':' + item);
      box.onchange = () => {
        const now = new Set(store.get(tickKey(), []));
        box.checked ? now.add(prefix + n + ':' + item) : now.delete(prefix + n + ':' + item);
        store.set(tickKey(), [...now]); counted();
      };
      words.textContent = item; label.append(box, words); li.append(label); return li;
    }));
  };
  const counted = () => {
    const all = state?.recipe?.ingredients?.length || 0;
    const have = [...$('ingredients').querySelectorAll('input')].filter(b => b.checked).length;
    $('have').textContent = all ? `${have}/${all}` : '';
    drawPantry();
  };
  // Every ingredient beside the step, those ticked off on the Ingredients tab struck through. Not while the ingredients
  // are gone over first, when they are the step itself (#listing).
  const drawPantry = () => {
    const lines = state?.recipe?.ingredients || [], ticked = new Set(store.get(tickKey(), []));
    const first = !(state?.current) && !!state?.ingredients_first?.on;
    $('pantry').hidden = !lines.length || first;
    $('pantry-list').replaceChildren(...lines.map((line, n) => {
      const li = document.createElement('li'); li.textContent = line; li.className = ticked.has('i' + n + ':' + line) ? 'ticked' : ''; return li;
    }));
    fit();
  };
  $('untick').onclick = () => { store.set(tickKey(), []); drawIngredients(); };
  let drawnIngredients = '';
  const drawIngredients = () => {
    const recipe = state.recipe;
    checklist($('ingredients'), recipe.ingredients, 'i');
    checklist($('equipment'), recipe.equipment, 'e');
    $('equipment-title').hidden = !recipe.equipment.length;
    drawnIngredients = JSON.stringify([recipe.title, recipe.ingredients, recipe.equipment]);
    counted();
  };

  // -- drawing the recipe ---------------------------------------------------------------------------------------------
  // -- recording ----------------------------------------------------------------------------------------------------
  // The manager says how long it has been recording at each answer (every second or two); the clock counts between.
  let recordSince = null;
  const drawRecording = () => {
    const rec = state?.recording || {}, badge = $('rec');
    if (rec.on) recordSince = recordSince && Math.abs((Date.now() - recordSince) / 1000 - rec.seconds) < 3 ? recordSince : Date.now() - rec.seconds * 1000;
    else recordSince = null;
    badge.hidden = !state;
    badge.className = 'rec' + (rec.on ? ' on-air' : state?.current ? ' late' : '');
    // On a phone, the words go and the time stays: "● 7:12", "○" (.wide, as Back's word goes).
    const word = (wide, rest) => { const w = document.createElement('span'); w.className = 'wide'; w.textContent = wide; return [w, rest]; };
    badge.replaceChildren(...(rec.on ? word('REC ', clock((Date.now() - recordSince) / 1000)) : word('Not recording', '')));
    badge.title = rec.on ? 'The programme is being recorded' : state?.current ? 'Cooking has begun and the programme is not being recorded' : 'The programme is not being recorded';
    $('recorder').hidden = !rec.allowed;
    $('record').replaceChildren(rec.on ? '■' : '●', ...word(rec.on ? ' Stop' : ' Record', ''));
    $('record').classList.toggle('stop', !!rec.on);
    $('record').setAttribute('aria-label', rec.on ? 'Stop recording the programme' : 'Record the programme to file');
    $('record').disabled = busy;
  };
  setInterval(() => { if (recordSince) drawRecording(); }, 1000);

  const draw = () => {
    drawRecording();
    const recipe = state?.recipe;
    $('empty').hidden = !!recipe;
    $('views').hidden = !recipe;
    if (!recipe) {
      $('title').textContent = 'Recipe'; $('where').textContent = state?.cooking === false ? 'The manager is not in Cooking mode' : '';
      $('screen').hidden = true; $('moves').hidden = true;
      $('controls').hidden = !state?.recording?.allowed; $('follow').hidden = true; show(view); return;
    }
    const steps = state.steps, at = state.current ? steps[state.current - 1] : null, first = state.ingredients_first || {};
    $('title').textContent = recipe.title; document.title = recipe.title;
    $('where').textContent = state.finished ? 'All done' : at ? `${at.label} of ${steps.filter(s => s.section === at.section).length}` + (at.section === 'prep' ? ' (prep)' : '') : `${steps.length} steps`;
    if (JSON.stringify([recipe.title, recipe.ingredients, recipe.equipment]) !== drawnIngredients) drawIngredients();

    $('view-step').classList.toggle('before', !at);
    if (at) {
      $('label').textContent = at.label + (state.finished ? ' · done' : '');
      $('short').hidden = !at.short; $('short').textContent = at.short || '';
      $('text').textContent = at.text;
      const by = state.moved?.number === state.current ? state.moved.by : null;
      $('moved').textContent = by === 'voice' ? '· called out' : by === 'operator' ? '· by the operator' : by === 'ingredients' ? '· ingredients all named' : by && by !== 'host' ? '· by the director' : '';
    } else if (first.on) {
      const start = steps.find(s => s.status === 'to come'), named = new Set(first.named || []), left = recipe.ingredients.length - named.size;
      $('moved').textContent = '';
      $('label').textContent = `Ingredients · ${named.size} of ${recipe.ingredients.length}`;
      $('short').hidden = false; $('short').textContent = 'Tell everyone what goes in';
      const call = start ? (start.section === 'prep' ? `“prep step ${start.number === 1 ? 'one' : start.number}”` : `“step ${start.number === 1 ? 'one' : start.number}”`) : '';
      $('text').textContent = !start ? '' : prompter ? `Then ${start.label}: say ${call}.` : first.hearing ? `Each is ticked as you say it. After the last, ${start.label} comes up; or say ${call} or “next step”, or tap ${start.label}.`
        : `Then tap ${start.label}, or say ${call} or “next step”.`;
    } else {
      $('moved').textContent = '';
      $('label').textContent = 'Ready when you are';
      $('short').hidden = false; $('short').textContent = recipe.title;
      $('text').textContent = `${recipe.ingredients.length} ingredients, ${steps.length} steps. Check the ingredients, then press Start.`
        + (!state.recording?.on && recipe.ingredients.length ? ' When recording starts, the ingredients come up here to go over first.' : '');
    }
    // The ingredients to go over, in the Step view, and brought to the front as the recording starts.
    $('listing').hidden = !!at || !first.on;
    if (!at && first.on) {
      const named = new Set(first.named || []);
      $('listing').replaceChildren(...recipe.ingredients.map((line, n) => { const li = document.createElement('li'); li.textContent = line; li.className = named.has(n) ? 'named' : ''; return li; }));
      if (!wasFirst) { view = 'step'; document.querySelector('main').scrollTo({ top: 0 }); }
    }
    wasFirst = !at && !!first.on;
    // A new step: flashed and scrolled to its top, so a glance finds it.
    if (shownAt !== undefined && shownAt !== state.current) {
      const view = $('view-step'); view.classList.remove('arrived'); void view.offsetWidth; view.classList.add('arrived');
      document.querySelector('main').scrollTo({ top: 0 });
    }
    shownAt = state.current;
    // In Prompter, what the host may say to move the steps, and when words do not move them.
    const voice = state.voice || {};
    $('voice').hidden = !prompter || !voice.listening || !voice.steps;
    $('voice').textContent = !voice.live ? '🎙 Calling out a step moves it once recording starts; till then, Next or a swipe'
      : '🎙 Listening: “step 2”, “next step”, “on to the next one”. Reading the step out does not move it';
    const chips = $('step-timers'); chips.replaceChildren();
    for (const t of at ? times(at.text) : []) {
      const chip = document.createElement('button'); chip.className = 'chip';
      chip.textContent = `⏱ Start ${t.label}`;
      chip.onclick = () => startTimer(t.seconds, `${at.label} · ${t.label}`);
      chips.append(chip);
    }
    const index = state.current ? state.current - 1 : -1;
    const coming = steps.slice(index + 1).find(s => s.status === 'to come');
    $('upnext').hidden = !coming || !at;
    if (coming) { $('upnext-label').textContent = coming.label + ':'; $('upnext-text').textContent = coming.short || coming.text; }

    $('all').replaceChildren(...steps.map((step, n) => {
      const li = document.createElement('li'), button = document.createElement('button');
      button.className = step.status === 'current' || n === index ? 'current' : step.status;
      const number = document.createElement('span'); number.className = 'n'; number.textContent = step.label;
      const words = document.createElement('span'); words.className = 't'; words.textContent = step.short || step.text;
      button.append(number, words);
      button.disabled = !state.can_move;
      button.onclick = () => { move(n + 1); show('step'); };
      li.append(button); return li;
    }));

    const screen = state.screen || {};
    $('screen').hidden = !screen.allowed;
    $('screen').title = $('screen-note').textContent = !state.cooking ? '(the manager is not in Cooking mode)' : screen.in_obs ? '' : '(the overlay is not in OBS yet)';
    $('card').textContent = screen.card_up ? 'Hide recipe' : 'Show recipe';
    $('card').setAttribute('aria-pressed', String(!!screen.card_up));
    $('card').disabled = busy || !state.cooking;
    $('pop').disabled = busy || !at || !state.cooking;
    $('moves').hidden = !state.can_move;
    const recordable = !!state.recording?.allowed;
    $('controls').hidden = !state.can_move && !screen.allowed && !recordable; $('follow').hidden = state.can_move || !!screen.allowed || recordable;
    $('back').disabled = busy || !at || index === 0;
    $('next').disabled = busy || state.finished;
    $('next').textContent = !at ? (first.on && coming ? `${coming.label} ›` : 'Start ›') : coming ? 'Next ›' : 'Finish ✓';
    drawPantry();
    show(prompter ? 'step' : view);
  };

  // -- the manager ---------------------------------------------------------------------------------------------------
  const said = text => { $('said').textContent = text || ''; };
  const load = async () => {
    try {
      const reply = await fetch('/api/kitchen', { cache: 'no-store' });
      if (!reply.ok) throw new Error(reply.status);
      const fresh = await reply.json();
      lastOk = Date.now(); $('link').classList.remove('lost'); $('link').title = 'Connected to the manager';
      if (!busy) { state = fresh; draw(); }
    } catch (e) {
      if (Date.now() - lastOk > 5000) { $('link').classList.add('lost'); $('link').title = 'Not reaching the manager'; }
    }
  };
  // A button that changes the show, sent with the page's key. Refused for want of it (a device not yet set up, or set
  // up before "New link"): the key is fetched for an operator logged in here, who is asked to log in if nobody is,
  // and the button is sent again. The device keeps the key, so this happens once.
  const withKey = async (path, data) => {
    const send = () => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'x-kitchen-key': key } : {}) }, body: JSON.stringify(data) });
    let reply = await send();
    if (reply.status !== 403) return reply;
    const refused = await reply.clone().json().catch(() => ({}));
    if (!refused.detail?.key_needed || !(await fetchKey())) return reply;
    return send();
  };
  const fetchKey = async () => {
    const handed = async () => {
      const reply = await fetch('/api/kitchen/key', { cache: 'no-store' });
      if (!reply.ok) return false;
      key = (await reply.json()).key || ''; store.set('key', key);
      return !!key;
    };
    try {
      // Whoever is logged in here already (the easy addresses share one login); a setup tech's login is not handed it.
      if ((await knownSession()) && (await handed())) return true;
      const asked = await askLogin('setup');
      if (!asked) return false;
      const got = await handed();
      // That login was made only to hand this tablet its key, so it is ended again: a tablet left on the counter is
      // not an operator's for the next eight hours. Record and Stop ask for a login of their own when they are pressed.
      try { await fetch('/api/logout', { method: 'POST', headers: { 'x-csrf-token': asked.csrf || '' } }); } catch (e) { /* it runs out by itself */ }
      session = null;
      return got;
    } catch (e) { return false; }
  };
  const move = async go => {
    if (busy || !state?.can_move) return;
    busy = true; said(''); draw();
    try {
      const reply = await withKey('/api/kitchen/step', { go });
      const body = await reply.json().catch(() => ({}));
      if (!reply.ok) throw new Error(body.detail?.message || body.detail || `The manager said no (${reply.status})`);
      state = body;
    } catch (e) { said(e.message === 'Failed to fetch' ? 'Not reaching the manager: try again' : e.message); }
    busy = false; draw();
  };
  const onScreen = async what => {
    if (busy || !state?.screen?.allowed) return;
    busy = true; said(''); draw();
    try {
      const reply = await withKey('/api/kitchen/screen', what);
      const body = await reply.json().catch(() => ({}));
      if (!reply.ok) throw new Error(body.detail?.message || body.detail || `The manager said no (${reply.status})`);
      state = body;
      if (what.pop) said('');
    } catch (e) { said(e.message === 'Failed to fetch' ? 'Not reaching the manager: try again' : e.message); }
    busy = false; draw();
  };
  // Record and Stop: the one login of the easy addresses (operate., remote., calibrate. and this one), asked for when
  // there is none; Stop asks first, so a stray tap with floury hands does not end the file.
  let session = null, loggedIn = null;
  const knownSession = async () => {
    try { const reply = await fetch('/api/session', { cache: 'no-store' }); session = reply.ok ? await reply.json() : null; } catch (e) { session = null; }
    return session;
  };
  const WHY = { record: ['Log in to record', 'Starting and stopping the recording wants an operator’s login. The rest of this page does not.'],
                setup: ['Set this tablet up as the host’s', 'Next, Back and the On screen buttons work on a tablet the operator has set up. An operator logs in here once (no login is asked for after that), or opens the link on the dashboard’s Recipe page: Host’s tablet.'] };
  const askLogin = (why = 'record') => new Promise(resolve => {
    loggedIn = resolve;
    $('login-title').textContent = WHY[why][0]; $('login-why').textContent = WHY[why][1];
    $('login-said').textContent = ''; $('code-line').hidden = true; $('password').value = ''; $('code').value = '';
    $('login').showModal(); $('username').focus();
  });
  $('login-cancel').onclick = () => { $('login').close(); loggedIn?.(null); loggedIn = null; };
  $('login').addEventListener('cancel', () => { loggedIn?.(null); loggedIn = null; });
  $('login-form').onsubmit = async event => {
    event.preventDefault();
    const login = { name: $('username').value, password: $('password').value, ...($('code-line').hidden ? {} : { code: $('code').value }) };
    try {
      const reply = await fetch('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(login) });
      const body = await reply.json().catch(() => ({}));
      if (!reply.ok) {
        // An administrator from the camera network gives the authenticator code too (twofactor.py).
        if (body.detail?.code_needed) { $('code-line').hidden = false; $('code').value = ''; $('code').focus(); }
        throw new Error(body.detail?.message || body.detail || `The manager said no (${reply.status})`);
      }
      session = body; $('password').value = ''; $('login').close(); loggedIn?.(session); loggedIn = null;
    } catch (e) { $('login-said').textContent = e.message === 'Failed to fetch' ? 'Not reaching the manager: try again' : e.message; }
  };
  // Stop asks in a dialog of the page's own, never the browser's own confirm box, which a browser can stop showing and then
  // answer Cancel by itself (test_dialogs.py).
  const stopAsked = () => new Promise(resolve => {
    const box = $('sure');
    box.returnValue = '';
    box.addEventListener('close', () => resolve(box.returnValue === 'yes'), { once: true });
    box.showModal(); $('sure-yes').focus();
  });
  const record = async start => {
    const send = () => fetch('/api/kitchen/record', { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': session?.csrf || '' }, body: JSON.stringify({ record: start }) });
    let reply = await send();
    // No login yet, or one made on another page since: asked who this is, and then for a login if there is none.
    if (reply.status === 401 || reply.status === 403) {
      if (!(await knownSession()) && !(await askLogin())) return null;
      reply = await send();
    }
    const body = await reply.json().catch(() => ({}));
    if (!reply.ok) throw new Error(body.detail?.message || body.detail || `The manager said no (${reply.status})`);
    return body;
  };
  $('record').onclick = async () => {
    const on = !!state?.recording?.on;
    if (busy || !state?.recording?.allowed) return;
    if (on && !(await stopAsked())) return;
    busy = true; draw();
    // OBS starts and stops as far behind as the cameras run (up to 10 s, Director.record_lag), and a stopped file is
    // read back and checked before the answer comes: said meanwhile, so dimmed buttons are not taken for a fault.
    said(on ? `Stopping: ${session?.addons?.obs === false ? 'the engine' : 'OBS'} is finishing the file…` : 'Starting the recording…');
    try {
      const fresh = await record(!on);
      if (fresh) state = fresh;
      else said('');
      if (fresh) { said(on ? 'Recording stopped' : 'Recording'); setTimeout(() => { if ($('said').textContent.startsWith('Recording')) said(''); }, 4000); }
    } catch (e) { said(e.message === 'Failed to fetch' ? 'Not reaching the manager: try again' : e.message); }
    busy = false; draw();
  };
  knownSession();

  $('card').onclick = () => onScreen({ card: state?.screen?.card_up ? 'hide' : 'show' });
  $('pop').onclick = () => onScreen({ pop: true });
  $('next').onclick = () => move('next');
  $('back').onclick = () => move('back');
  document.addEventListener('keydown', e => {
    if (e.target.closest('input')) return;
    if (e.key === 'p' || e.key === 'P') { setPrompter(!prompter); return; }
    if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); move('next'); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); move('back'); }
  });
  // A swipe across the step: left for Next, right for Back.
  let touch = null;
  $('view-step').addEventListener('touchstart', e => { touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now() } : null; }, { passive: true });
  $('view-step').addEventListener('touchend', e => {
    if (!touch) return;
    const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy) && Date.now() - touch.at < 800) move(dx < 0 ? 'next' : 'back');
    touch = null;
  });

  // -- the screen kept awake on the counter --------------------------------------------------------------------------
  const awake = async () => { try { if (document.visibilityState === 'visible') await navigator.wakeLock?.request('screen'); } catch (e) { /* the screen may dim */ } };
  document.addEventListener('visibilitychange', () => { awake(); if (document.visibilityState === 'visible') load(); });
  awake();

  drawTimers(); setPrompter(prompter); load();
})();
