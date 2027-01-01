'use strict';
// Shared by every page of the dashboard: the way between the pages, and picking up a login made on another page, so
// that the password is asked for once and not again on each page.
window.concert = {
  // Where things are, by what they are for: what is watched while live, what is set up for a show, the recordings (the
  // files and how they are made), and the administration. Each is [path, name, what it is for, who may see it, group, icon].
  // Who: null for everyone who opens the dashboard, 'admin' for the administrator alone, 'tech' for a setup tech too (Calibrate, and of the Live page the Steer view, for positions; nothing else is theirs).
  pages: [['/', 'Live', 'The show as it goes out, in four views: the pictures, the stage map, the keys, and steering a camera', 'tech', 'Show', 'show'],
          ['/recipe', 'Recipe', 'The recipe being cooked: its preparation and steps, what is on screen, spoken cues', null, 'Show', 'recipe'],
          ['/cameras', 'Cameras', 'Each phone: its state, its controls, what it shows', null, 'Show', 'camera'],
          ['/karaoke', 'Karaoke', 'Karaoke night: the line of singers, guests signing up from their phones, calling up the next', null, 'Show', 'karaoke'],
          ['/teleprompter', 'Teleprompter', 'Scripts for whoever speaks to camera, followed word by word as they are read, on a tablet', null, 'Show', 'prompter'],
          ['/temperatures', 'Health', 'What the show runs on: the phones’ temperatures, this computer’s load, and the power the chargers are on', null, 'Show', 'heat'],
          ['/shows', 'Shows', 'The shows ahead: times, band profile and credits filled in before the day, and loaded in one press', null, 'Set up', 'calendar'],
          ['/stage-layout', 'Stage layout', 'Where the cameras and performers stand: placed from the wide shot or by hand, the room map, the set', null, 'Set up', 'layout'],
          ['/director', 'Director', 'How shots are chosen, timing', null, 'Set up', 'director'],
          ['/sound', 'Sound', 'Voice shot calls and what is listened to; programme sound, lip sync and Calibrate sync; the mixing desk’s channels', null, 'Set up', 'sound'],
          ['/calibration', 'Calibrate', 'Sound and colour measured from a phone held up on stage: lip sync, a colour chart, the LUTs', 'tech', 'Set up', 'calibrate'],
          ['/live-stream', 'Live stream', 'Where the show is streamed: YouTube, Twitch and others, the stream key, 1080p or 4K, the internet connection', 'admin', 'Set up', 'broadcast'],
          ['/colour', 'Colour', 'White balance, exposure, chart calibration and LUTs', 'admin', 'Set up', 'colour'],
          ['/people', 'People', 'People on stage recognised with their consent (performers, speakers): stars, who each camera follows (Plus AI)', 'admin', 'Set up', 'people'],
          ['/offload', 'Recordings', 'On the phones and on this computer: the files, and how they are made', null, 'Library', 'recordings'],
          // A page of its own (2026-12-28, the owner: "the Review page easier to get to").
          ['/imported-shows', 'Imported shows', 'Shows filmed with other cameras, made into one programme, and the questions about who to show', 'admin', 'Library', 'film'],
          // A page of its own (2026-12-06, the owner: "make the Editor more obvious to get to in the Library section").
          ['/social-cuts', 'Social cuts', 'Cuts of a finished show for social media, and the editor to review and change them', null, 'Library', 'scissors'],
          ['/credits', 'Credits', 'Who performed and who helped, named at the end of everything released from a show', null, 'Library', 'credits'],
          ['/system', 'System', 'Cameras, updates, network, logins, the people who can log in, locations, this computer', 'admin', 'Administration', 'system']],
  // The Live page's four views (2026-12-25), one entry in the side bar and a switch at the top of each: [address, name,
  // what it is for (whole on a phone 360 px wide: tests/test_live_page.py), who may see it, icon]. Each is still a page of its own at its own address, which tablets and
  // bookmarks open; the side bar's Live opens the one last used on this device.
  views: [['/', 'Pictures', 'Press a camera’s picture to put it on air.', null, 'show'],
          ['/stage', 'Stage map', 'Press a camera where it stands to put it on air.', null, 'stage'],
          ['/remote', 'Keys', 'Each key cuts to a camera, aims a gimbal, or both.', null, 'keys'],
          ['/operate', 'Steer', 'Choosing a camera here does not put it on air.', 'tech', 'gamepad']],
  // On a phone, these are along the bottom; the rest are under More.
  handy: ['/', '/cameras', '/sound', '/temperatures'],
  handyIn: { cooking: ['/', '/recipe', '/cameras', '/temperatures'], karaoke: ['/', '/karaoke', '/cameras', '/sound'] },     // in Cooking, the recipe is followed during the show
  // Pages that sit under one of the above, which is shown as the current one while they are open.
  under: { '/recordings': '/offload', '/phones': '/system', '/network-camera': '/system', '/locations': '/system', '/show': '/', '/stage': '/', '/remote': '/', '/operate': '/' },
  // Where the Live page's Pictures (/) are reached from here: operate. and remote.<name> send / on to their own page (webnames.py),
  // so there it is /show, which the manager answers with the same page.
  showAt: /^(operate|remote)\./.test(location.hostname) ? '/show' : '/',
  at(path) { return path === '/' ? this.showAt : path; },
  /** The views of the Live page a role may open, and whether it may open a page at all: a setup tech has Steer and Calibrate. */
  viewsFor(role) { return this.views.filter(([, , , who]) => role !== 'tech' || who === 'tech'); },
  opens(role, path) { return role !== 'tech' || this.viewsFor(role).some(view => view[0] === path) || (path !== '/' && this.pages.some(page => page[0] === path && page[3] === 'tech')); },
  /** Where the side bar's Live goes: the view last used on this device, or the first this role has. */
  liveView(role = this.role) {
    const views = this.viewsFor(role).map(([path]) => path); let last = null;
    try { last = localStorage.getItem('live.view'); } catch (error) { /* a private window: the first */ }
    return views.includes(last) ? last : views[0];
  },
  /** A page's name by its address, in the side bar's words: "Live › Stage map", "System › Logins". */
  nameOf(path) {
    const base = path.split('#')[0], page = this.pages.find(each => each[0] === this.pageFor(base));
    const sub = this.views.find(([at]) => at === (base === '/show' ? '/' : base))?.[1] || [...this.healthTabs, ...this.systemTabs, ...this.soundTabs, ...this.creditTabs, ...this.socialTabs].find(([href]) => href === path)?.[1] || (base === '/recordings' ? 'PC recordings' : null);
    return `${page ? page[1] : base}${sub ? ` › ${sub}` : ''}`;
  },
  // Pages only for one kind of event (modes.py): shown in the side bar only while it is the one in use.
  onlyIn: { '/recipe': 'cooking', '/karaoke': 'karaoke' },
  inPlace: ['/', '/recipe', '/shows', '/cameras', '/colour', '/director', '/sound', '/live-stream', '/power', '/recordings', '/social-cuts', '/packs', '/credits', '/brand', '/imported-shows', '/system', '/locations'],   // parts of the one main page: switched without loading anything
  // The tabs within Recordings, the same on its two pages, and System's and Sound's sections: under their page in the side bar.
  get recordingTabs() { return [['/offload', 'Local recordings (phones)'], ['/recordings', 'PC recordings']]; },
  // Health's three (2026-12-25), each at the address it had as a page of its own; so too Users, beside Logins in System.
  healthTabs: [['/temperatures', 'Temperatures'], ['/computer', 'Computer'], ['/power', 'Power']],
  systemTabs: [['/system#devices', 'Cameras'], ['/system#updates', 'Updates'], ['/system#network', 'Network'], ['/system#logins', 'Logins'], ['/users', 'Users'], ['/system#locations', 'Locations & backups'], ['/system#pc', 'This computer']],
  // Sound's two sections (2026-11-20: "these are distinct"). Programme sound is the administrator's.
  soundTabs: [['/sound#voice', 'Voice shot calls'], ['/sound#programme', 'Programme sound'], ['/sound#desk', 'Mixing desk']],
  // A show's credits, and the brand kits they are drawn in, which are the administrator's.
  creditTabs: [['/credits', 'Names and styles'], ['/brand', 'Brand kits']],
  // Cuts of a show, and all a band posts of one, which is the administrator's as Imported shows is: it is made from those.
  socialTabs: [['/social-cuts', 'Cuts and editor'], ['/packs', 'Marketing packs']],
  /** The sections of a page of the side bar, as this role has them, or null; and the page of it an address belongs to. */
  sectionsOf(page, role = this.role) { return { '/system': this.systemTabs, '/temperatures': this.healthTabs, '/offload': this.recordingTabs, '/sound': role === 'admin' ? this.soundTabs : null, '/credits': role === 'admin' ? this.creditTabs : null, '/social-cuts': role === 'admin' ? this.socialTabs : null }[page] || null; },
  pageFor(path) { return this.under[path] || (path === '/brand' ? '/credits' : path === '/packs' ? '/social-cuts' : this.healthTabs.some(([href]) => href === path) ? '/temperatures' : this.systemTabs.some(([href]) => href === path) ? '/system' : path); },
  subCurrent: null,          // the section open within its page, as one of the addresses above
  latest: null, fedAt: 0, toldAt: 0,    // the last /api/cameras answer, for the status line and the counts beside the pages
  session: null,

  /** Asks for one or more values in a dialog over the page, and answers {name: value}, or null if cancelled.
   * In place of window.prompt, which some browsers (those built into apps among them) do not show at all, so that a
   * button asking for something seemed to do nothing; and which shows a passphrase in plain text as it is typed.
   * fields: [{name, label, type ('text' | 'password' | 'checkbox' | 'code'), value, minLength}]; ok: the button's words;
   * danger: a red button. A checkbox answers true or false; a code is a one-time code, typed on a number pad. */
  ask({ title, text = '', fields, ok = 'OK', danger = false, cancel = 'Cancel' }) {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog'); dialog.className = 'ask';
      const form = document.createElement('form'); form.method = 'dialog';
      const heading = document.createElement('h3'); heading.textContent = title; heading.id = `ask-${++this.asked}`; dialog.setAttribute('aria-labelledby', heading.id); form.append(heading);
      if (text) { const said = document.createElement('p'); said.textContent = text; form.append(said); }
      const inputs = {};
      for (const field of fields) {
        const label = document.createElement('label'); label.textContent = field.label;
        const input = document.createElement('input'); input.type = field.type === 'code' ? 'text' : field.type || 'text'; input.spellcheck = false;
        if (field.type === 'checkbox') { input.checked = !!field.value; label.className = 'check'; label.prepend(input); form.append(label); inputs[field.name] = input; continue; }
        input.value = field.value || ''; input.required = true;
        input.autocomplete = field.type === 'password' ? (field.current ? 'current-password' : 'new-password') : field.type === 'code' ? 'one-time-code' : 'off';
        if (field.type === 'code') { input.inputMode = 'numeric'; input.maxLength = 20; }
        if (field.minLength) input.minLength = field.minLength;
        label.append(input); form.append(label); inputs[field.name] = input;
      }
      const row = document.createElement('p');
      const no = document.createElement('button'); no.type = 'button'; no.textContent = cancel; no.onclick = () => dialog.close('cancel');
      const go = document.createElement('button'); go.type = 'submit'; go.value = 'ok'; go.textContent = ok; go.className = danger ? 'danger' : 'primary';
      if (cancel) row.append(no); row.append(go); form.append(row); dialog.append(form); document.body.append(dialog);
      dialog.addEventListener('close', () => {
        const answer = dialog.returnValue === 'ok' ? Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.type === 'checkbox' ? input.checked : input.value])) : null;
        dialog.remove(); resolve(answer);
      });
      dialog.showModal();
      // A dangerous confirmation opens on Cancel: Enter or a stray tap must not be the thing that stops the show.
      (Object.values(inputs)[0] || (danger && cancel ? no : go)).focus();
    });
  },
  asked: 0,

  /** Asks yes or no in a dialog over the page: true for OK. In place of window.confirm, which browsers can stop showing
   * (Firefox's "don't allow this site to prompt you again", and those built into apps) and then answer "Cancel" by
   * themselves, so that Stop stream seemed to do nothing (2026-10-17). The first line is the heading, the rest the text. */
  async sure(question, { ok = 'OK', danger = false } = {}) {
    const [title, ...rest] = String(question).split('\n');
    return (await this.ask({ title, text: rest.join('\n').trim(), fields: [], ok, danger })) !== null;
  },

  /** Says something in a dialog over the page, with only OK: in place of window.alert, for the same reason. */
  async tell(message) {
    const [title, ...rest] = String(message).split('\n');
    await this.ask({ title, text: rest.join('\n').trim(), fields: [], cancel: null });
  },

  /** What the Start stream buttons say and do: while the programme comes from the programme engine, its own stream
   * (phase 3 step 2: the engine's encode sent over RTMP by a process of its own, streampush.py); else OBS's. {live,
   * seconds, reconnecting, start, stop, ask, askStop, line: a sentence for beside the button}. */
  streamWords(director) {
    const es = director.engine_stream;
    if (es && es.from_engine) {
      const where = es.server ? es.server.replace(/^rtmps?:\/\//, '') : (es.server_set ? 'the address set under Live stream' : this.obsOn() ? 'the service set up in OBS' : 'the service set under Live stream');
      const state = { connecting: 'connecting', connected: 'connected', retrying: `reconnecting${es.retry_in != null ? ` (next try in ${Math.ceil(es.retry_in)} s)` : ''}`, waiting: 'waiting for the engine’s picture' }[es.state] || 'starting';
      const rate = es.kbps != null ? ` · ${(es.kbps / 1000).toFixed(1)} Mb/s` : '', lowered = es.bitrate_kbps && es.asked_kbps && es.bitrate_kbps < es.asked_kbps ? ` (lowered to ${(es.bitrate_kbps / 1000).toFixed(1)} of ${(es.asked_kbps / 1000).toFixed(0)} Mb/s: the way out is slow)` : '';
      return { live: es.wanted, seconds: es.connected_seconds || 0, reconnecting: es.wanted && es.state !== 'connected', start: 'Start engine stream', stop: 'Stop engine stream',
        ask: `Start streaming from the programme engine to ${where}? The programme goes out to its audience.`, askStop: 'Stop the engine’s stream? Viewers lose the programme.',
        line: es.wanted ? ` Streaming from the engine to ${where}${es.via ? ` through ${es.via}${es.on_backup ? `, the backup${es.backup_why ? ` (${es.backup_why.replace(/^the stream’s adapter /, '')})` : ''}` : es.interface ? '' : ' (the system’s route)'}` : es.interface ? ` through ${es.interface}` : ''}: ${state}${rate}${lowered}${es.reconnects ? ` · ${es.reconnects} reconnect${es.reconnects === 1 ? '' : 's'}` : ''}${es.problem && es.state !== 'connected' ? ` · ${es.problem}` : ''}`
          : es.encoded ? ' The engine is not streaming out' : ' The engine makes no stream encode: switch it on under Live stream (Set up)' };
    }
    const live = director.streaming;
    // With the OBS add-on off there is no other stream: the engine is away for the moment.
    if (!this.obsOn()) return { live, seconds: live ? live.seconds : 0, reconnecting: false, start: 'Start engine stream', stop: 'Stop engine stream',
      ask: 'Start streaming from the programme engine? The programme goes out to its audience.', askStop: 'Stop the engine’s stream? Viewers lose the programme.', line: ' The programme engine is not streaming out' };
    return { live, seconds: live ? live.seconds : 0, reconnecting: !!(live && live.reconnecting), start: 'Start OBS stream', stop: 'Stop OBS stream',
      ask: 'Start OBS streaming to the service set up in OBS? The programme goes out to its audience.', askStop: 'Stop OBS streaming? Viewers lose the programme.',
      line: live ? ` Streaming from OBS · ${live.dropped_frames} dropped frame${live.dropped_frames === 1 ? '' : 's'}` : ' OBS is not streaming out' };
  },

  /** Record programme to file or Start OBS stream, pressed (startcheck.py): the manager is asked first whether what the
   * programme is set to be made of is there (the camera its sound comes from, the camera on air, the mixing desk). When
   * it is, `agreed` (if given) is asked and `start(false)` called. When it is not, nothing is started: startDialog says
   * what is in the way, with the ways to put each right at a press, and starts only from there. The manager refuses a
   * start for the same reasons whoever asks; this is so that the reasons come with their remedies. */
  async startChecked(what, start, agreed) {
    let check = null;
    try { const { response, data } = await this.fetchJson(`/api/start-check?what=${what}`); if (response.ok) check = data; } catch (error) { /* starting says what is wrong itself */ }
    if (!check || check.ok) { if (!agreed || await agreed()) await start(false); return; }
    const answer = await this.startDialog(what, check);
    if (answer) await start(answer === 'anyway');
  },

  /** What stands in the way of a recording or a stream (`check`, /api/start-check), in a dialog over the page: each
   * problem in words with its remedies as buttons (done by the manager at a press: POST /api/start-check) or links (a
   * page where it is put right by hand). It asks again every two seconds, so a stream that was started is seen to
   * arrive; once nothing is in the way its one button starts what was asked for. Answers 'start', 'anyway' (started
   * as things are, for when the manager is wrong about a camera) or '' (left). */
  startDialog(what, check) {
    return new Promise(resolve => {
      const make = (tag, text, name) => { const made = document.createElement(tag); if (text) made.textContent = text; if (name) made.className = name; return made; };
      const dialog = make('dialog', '', 'ask start-check'), heading = make('h3', what === 'record' ? 'Not recording yet' : 'Not streaming yet');
      heading.id = `ask-${++this.asked}`; dialog.setAttribute('aria-labelledby', heading.id);
      const lead = make('p', `Nothing was started. As things are set, the ${what === 'record' ? 'recording' : 'stream'} cannot have what it is set to be made of:`);
      const list = make('div', '', 'start-problems'), did = make('p', '', 'start-did'); did.setAttribute('role', 'status');
      const row = make('p', '', 'start-row');
      const cancel = make('button', 'Cancel'); cancel.type = 'button'; cancel.onclick = () => dialog.close('');
      const anyway = make('button', `${check.start} anyway`, 'danger'); anyway.type = 'button'; anyway.onclick = () => dialog.close('anyway');
      anyway.title = 'For when the manager is wrong about a camera: it starts as things are';
      const go = make('button', check.start, 'primary'); go.type = 'button'; go.onclick = () => dialog.close('start');
      row.append(cancel, anyway, go); dialog.append(heading, lead, list, did, row); document.body.append(dialog);
      let busy = false, drawn = null;
      const ask = async () => {
        try { const { response, data } = await this.fetchJson(`/api/start-check?what=${what}`); if (response.ok && !busy && dialog.open) { check = data; draw(); } } catch (error) { /* asked again in a moment */ }
      };
      const press = async fix => {
        busy = true; draw(); did.textContent = 'Doing that…';
        try {
          const { response, data } = await this.fetchJson('/api/start-check', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session?.csrf || '' }, body: JSON.stringify({ what, fix: fix.id }) });
          if (response.ok) { did.textContent = data.did; check = data.check; } else did.textContent = `Not done: ${data.detail || `the manager said no (${response.status})`}`;
        } catch (error) { did.textContent = `Not done: ${error.message}`; }
        busy = false; draw();
      };
      const draw = () => {
        const now = JSON.stringify([check.problems, check.unknown, busy]);
        if (now === drawn) return;
        const within = list.contains(document.activeElement) || document.activeElement === anyway;
        drawn = now;
        list.replaceChildren(...check.problems.map(problem => {
          const block = make('div', '', 'start-problem');
          block.append(make('strong', problem.about === 'testing' ? 'Testing mode' : problem.about === 'sound' ? 'Sound' : 'Picture'), make('p', problem.said));
          const fixes = make('p', '', 'start-fixes');
          for (const fix of problem.fixes) {
            if (fix.href) { const link = make('a', `${fix.label} →`, 'button'); link.href = this.at(fix.href); fixes.append(link); continue; }
            const button = make('button', fix.label, 'primary'); button.type = 'button'; button.disabled = busy; button.onclick = () => press(fix); fixes.append(button);
          }
          block.append(fixes); return block;
        }));
        const clear = !check.problems.length;
        if (clear) list.append(make('p', check.unknown ? `It can no longer be checked (${check.unknown}).` : 'Nothing is in the way now.', check.unknown ? 'recording-warning' : 'activity done'));
        if (!clear && check.problems.every(problem => problem.about === 'testing')) lead.textContent = 'Nothing was started yet:';
        lead.hidden = clear; heading.textContent = clear && !check.unknown ? (what === 'record' ? 'Ready to record' : 'Ready to stream') : what === 'record' ? 'Not recording yet' : 'Not streaming yet';
        go.hidden = !clear; anyway.hidden = clear;
        // Where the keyboard was is kept: on the way through once there is one, else on the first remedy left.
        if (clear) go.focus(); else if (within) (list.querySelector('button:not(:disabled), a') || cancel).focus();
      };
      const timer = setInterval(() => { if (!busy) ask(); }, 2000);
      dialog.addEventListener('close', () => { clearInterval(timer); const answer = dialog.returnValue; dialog.remove(); resolve(answer === 'start' || answer === 'anyway' ? answer : ''); });
      draw(); dialog.showModal();
      (list.querySelector('button, a') || cancel).focus();
    });
  },

  /** A login already made in this browser, on any page: {csrf, role, away, name}, or null when there is none. */
  async resume() {
    try { const response = await fetch('/api/session'); this.session = response.ok ? await response.json() : null; } catch (error) { this.session = null; }
    return this.session;
  },

  /** The add-ons (addons.py; System › This computer): whether OBS, and NDI, are switched on. They come with the login
   * ('addons' in /api/session), and OBS's again with every poll (takeObs). One not told of is on. With one switched
   * off the page says nothing of it: scripts ask here, and marks() hides what a page has standing in its html:
   * class with-obs is shown only with OBS on, without-obs only with it off, and so with-ndi and without-ndi; an
   * element's data-title-without-obs is its title with OBS off. */
  obsOn() { return this.session?.addons?.obs !== false; },
  ndiOn() { return this.obsOn() && this.session?.addons?.ndi !== false; },
  takeAddons(addons) {
    if (!this.session) return;
    this.session.addons = addons; this.marks();
  },
  /** What a poll says of OBS ("obs" in /api/cameras): switched on or off on another page, this one follows. */
  takeObs(obs) {
    if (!this.session || !obs || typeof obs.off !== 'boolean' || obs.off === !this.obsOn()) return;
    this.takeAddons({ ...this.session.addons, obs: !obs.off, ndi: !obs.off && this.session.addons?.ndi_set !== false });
  },
  marks() {
    const marks = document.documentElement.classList;
    marks.toggle('no-obs', !this.obsOn()); marks.toggle('no-ndi', !this.ndiOn());
    for (const e of document.querySelectorAll('[data-title-without-obs]')) {
      e.dataset.titleWithObs ??= e.title;
      const title = this.obsOn() ? e.dataset.titleWithObs : e.dataset.titleWithoutObs;
      if (e.title !== title) e.title = title;
    }
  },

  /** Draws the side bar: the pages in their groups, each page's sections under it; the show's status along the top of the page; on a
   * phone, the four pages used during a show along the bottom. `pick` is called instead of loading, for the parts of
   * the main page. */
  nav(role, pick) {
    this.role = role; this.pick = pick; this.marks();
    let bar = document.querySelector('#pages');
    if (!bar) {
      bar = document.createElement('nav'); bar.id = 'pages'; bar.setAttribute('aria-label', 'Pages'); document.body.prepend(bar);
      document.body.classList.add('has-sidebar');
      document.addEventListener('keydown', event => { if (event.key === 'Escape' && (document.body.classList.contains('menu-open') || document.body.classList.contains('rail-open'))) { const back = document.body.classList.contains('menu-open') ? '#menu-button' : '#widen'; this.menu(false); document.querySelector(back)?.focus(); } });
      this.every(() => this.poll(), 3000);
      this.every(() => this.tick(), 1000);
      // The list of warnings under the bar: put away with Escape, or by pressing anywhere else.
      document.addEventListener('keydown', event => { if (event.key === 'Escape' && this.listOpen && !document.querySelector('dialog[open]')) { this.openList(false); document.querySelector('#bar-warnings')?.focus(); } });
      document.addEventListener('pointerdown', event => { if (this.listOpen && !event.target.closest?.('#bar-list, #bar-warnings, dialog')) this.openList(false); });
      // The alerts opened in full on the Live page, the same way.
      document.addEventListener('keydown', event => { if (event.key === 'Escape' && this.alertsOpen && !document.querySelector('dialog[open]')) { this.openAlerts(false); document.querySelector('#alerts-more')?.focus(); } });
      document.addEventListener('pointerdown', event => { if (this.alertsOpen && !event.target.closest?.('#live-slot, dialog')) this.openAlerts(false); });
      this.askName();
      // Search and the assistant (help.js), from anywhere: Ctrl or ⌘ with K, or / when nothing is being typed into.
      document.addEventListener('keydown', event => {
        const typing = event.target.closest?.('input, textarea, select, [contenteditable]');
        if (((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') || (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey)) { event.preventDefault(); this.search(); }
      });
      // Come here from the search on another page: what was looked for is gone to and marked, once it is drawn.
      try { const find = sessionStorage.getItem('mcvsaid-find'); if (find) { sessionStorage.removeItem('mcvsaid-find'); this.reveal(find); } } catch (error) { /* a private window */ }
    }
    bar.replaceChildren();
    const here = location.pathname.replace(/\/+$/, '') || '/', current = this.pageFor(here);
    const handy = this.handyIn[this.mode?.mode] || this.handy;
    // A setup tech (users.py) has Calibrate, and Live's Steer view for setting gimbal positions, and nothing else: any other page
    // sends them to Calibrate.
    if (!this.opens(role, here)) { location.replace('/calibration'); return; }
    const at = here === '/show' ? '/' : here;
    if (this.views.some(([path]) => path === at)) try { localStorage.setItem('live.view', at); } catch (error) { /* a private window */ }
    const live = this.liveView(role);
    const visible = this.pages.filter(([path, , , who]) => (role === 'tech' ? who === 'tech' : who !== 'admin' || role === 'admin') && (!this.onlyIn[path] || this.onlyIn[path] === this.mode?.mode));
    const go = (link, path) => {
      if (!(pick && this.inPlace.includes(path.split('#')[0]))) return;
      link.onclick = event => { if (event.metaKey || event.ctrlKey || event.shiftKey) return; event.preventDefault(); this.menu(false); history.pushState(null, '', this.at(path)); pick(path.split('#')[0]); this.nav(role, pick); };
    };
    // Its name, and a way to open it out on a tablet, where it is a strip of icons.
    const top = document.createElement('div'); top.className = 'brand';
    const name = document.createElement('a'); name.href = this.at('/'); name.title = 'MultiCam Video Stream AI Director'; name.innerHTML = `${this.icon('logo')}<span>MCVSAID</span>`; go(name, '/');
    const widen = document.createElement('button'); widen.type = 'button'; widen.id = 'widen'; widen.innerHTML = this.icon('menu');
    const wide = document.body.classList.contains('rail-open'); widen.setAttribute('aria-label', wide ? 'Narrow the side bar' : 'Widen the side bar'); widen.setAttribute('aria-expanded', String(wide));
    widen.onclick = () => { document.body.classList.toggle('rail-open'); this.nav(role, pick); document.querySelector('#widen')?.focus(); };
    top.append(name, widen); bar.append(top);
    // Under the name: the kind of event being directed, on every page. The administrator's to change.
    const kind = document.createElement('div'); kind.id = 'event-mode'; bar.append(kind); this.drawMode();
    if (!this.mode) this.loadMode();
    // Search: where a button or a setting is, and how something is done, answered from the guide (help.js).
    const find = document.createElement('button'); find.type = 'button'; find.id = 'search-open'; find.title = 'Find a button, a setting or a page, or ask how something is done (press /)';
    find.innerHTML = `${this.icon('search')}<span class="label">Search</span><kbd aria-hidden="true">/</kbd>`; find.setAttribute('aria-keyshortcuts', '/ Control+K Meta+K');
    find.onclick = () => { this.menu(false); this.search(); };
    bar.append(find);
    const list = document.createElement('div'); list.className = 'groups'; bar.append(list);
    let group = null, section = null;
    for (const [path, title, about, , heading, icon] of visible) {
      if (heading !== group) { group = heading; section = document.createElement('div'); section.className = 'group'; section.setAttribute('role', 'group'); section.setAttribute('aria-label', heading);
        const label = document.createElement('p'); label.className = 'group-name'; label.textContent = heading; section.append(label); list.append(section); }
      const to = path === '/' ? live : path, link = document.createElement('a'); link.href = this.at(to); link.title = about; link.dataset.page = path;
      link.innerHTML = `${this.icon(icon)}<span class="label"></span><span class="badge" hidden></span>`; link.querySelector('.label').textContent = title;
      if (path === current) link.setAttribute('aria-current', 'page');
      go(link, to); section.append(link);
      // The sections of the page that is open, under it.
      const subs = this.sectionsOf(path, role);
      if (subs && path === current) {
        const inner = document.createElement('div'); inner.className = 'sub';
        const open = here === '/phones' || here === '/network-camera' ? '/system#devices' : this.subCurrent || (here === '/system' ? `/system${location.hash || '#devices'}` : here === '/sound' ? `/sound${location.hash || '#voice'}` : here);
        for (const [href, text] of subs) {
          const item = document.createElement('a'); item.href = href; item.textContent = text;
          if (href === open) item.setAttribute('aria-current', 'location');
          go(item, href); inner.append(item);
        }
        section.append(inner);
      }
    }
    // The sections of Health, and System's from its Users page, as tabs under the heading too: where the side bar does not list them
    // (a tablet's strip, a phone). System, Sound and Recordings draw their own.
    document.querySelector('#section-tabs')?.remove();
    const ofCredits = role === 'admin' && this.creditTabs.some(([path]) => path === here), ofSocial = role === 'admin' && this.socialTabs.some(([path]) => path === here);
    if (this.healthTabs.some(([path]) => path === here) || here === '/users' || ofCredits || ofSocial) {
      const tabs = document.createElement('nav'); tabs.id = 'section-tabs'; tabs.setAttribute('aria-label', here === '/users' ? 'System sections' : ofCredits ? 'Credits sections' : ofSocial ? 'Social cuts sections' : 'Health sections');
      this.tabs(tabs, this.sectionsOf(current, role), here); for (const link of tabs.querySelectorAll('a')) go(link, link.getAttribute('href'));
      document.querySelector('main')?.before(tabs);
      const shown = tabs.querySelector('[aria-current]'); if (shown) tabs.scrollLeft = shown.offsetLeft - 40;
    }
    const foot = document.createElement('div'); foot.className = 'foot';
    const version = document.createElement('p'); version.id = 'version';
    const out = document.createElement('button'); out.type = 'button'; out.id = 'logout'; out.innerHTML = `${this.icon('logout')}<span class="label">Log out</span>`;
    // Who is logged in here, beside the way out.
    const who = this.session && (this.session.name || ({ admin: 'Administrator', operator: 'Operator', tech: 'Setup tech' })[role]);
    const me = document.createElement('p'); me.id = 'who';
    if (who) { me.textContent = this.session.name ? `${who} · ${({ admin: 'administrator', operator: 'operator', tech: 'setup tech' })[role] || role}` : who; out.setAttribute('aria-label', `Log out ${who}`); }
    out.onclick = async () => { try { await fetch('/api/logout', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session?.csrf || '' } }); } catch (error) { /* gone either way */ } location.reload(); };
    foot.append(me, version, out); bar.append(foot);
    // A phone: the pages used during a show along the bottom, and More for the whole list.
    let bottom = document.querySelector('#bottom-bar');
    if (!bottom) { bottom = document.createElement('nav'); bottom.id = 'bottom-bar'; bottom.setAttribute('aria-label', 'Pages used during a show'); document.body.append(bottom); }
    bottom.replaceChildren();
    for (const [path, title, , , , icon] of visible.filter(([path]) => handy.includes(path))) {
      const to = path === '/' ? live : path, link = document.createElement('a'); link.href = this.at(to); link.dataset.page = path; link.innerHTML = `${this.icon(icon)}<span class="label"></span><span class="badge" hidden></span>`; link.querySelector('.label').textContent = title;
      if (path === current) link.setAttribute('aria-current', 'page');
      go(link, to); bottom.append(link);
    }
    const more = document.createElement('button'); more.type = 'button'; more.id = 'menu-button'; more.setAttribute('aria-controls', 'pages');
    more.innerHTML = `${this.icon('menu')}<span class="label">More</span>`; more.setAttribute('aria-expanded', String(document.body.classList.contains('menu-open')));
    if (!handy.includes(current)) more.setAttribute('aria-current', 'page');
    more.onclick = () => this.menu(!document.body.classList.contains('menu-open'));
    bottom.append(more);
    // The show's state and its controls (the control bar, drawBar) ride along the top of every page, at every width. (Until 2026-11-13 a wide screen had it at the
    // foot of the side bar instead, out of the way of the eye.)
    if (!document.querySelector('#live-top')) { const strip = document.createElement('div'); strip.id = 'live-top'; strip.setAttribute('role', 'region'); strip.setAttribute('aria-label', 'The show now'); document.querySelector('header')?.before(strip); }
    let shade = document.querySelector('#shade'); if (!shade) { shade = document.createElement('div'); shade.id = 'shade'; shade.onclick = () => this.menu(false); document.body.append(shade); }
    // The bar stands at its full height from the start, empty until the manager's first answer, which is asked for at once
    // (the main page asks for itself): nothing below it moves under a finger when it fills. Whoever is not given the
    // show's state (a setup tech, a Stage Shots phone) has none, then or later.
    if (this.sees()) { this.barParts(document.querySelector('#live-top')); this.liveLine(at, go); }
    this.messages(); this.show();
    if (!pick) this.poll();
  },
  /** On the Live page, one line under the bar: the switch between its views, and beside it a place of a fixed height that
   * says what the view is for and, when something has gone wrong, says that instead (#live-alerts). So a line that
   * appears never moves a camera's button under a finger. It stays in view with the bar as the page scrolls. On a phone
   * the switch is a row of its own under it, at the head of the page. */
  liveLine(at, go) {
    const strip = document.querySelector('#live-top'), alerts = strip.querySelector('#live-alerts'), bar = strip.querySelector('#control-bar'), view = this.views.find(([path]) => path === at);
    document.body.classList.toggle('live-page', !!view);
    let line = document.querySelector('#live-line'), views = document.querySelector('#live-views');
    if (!view) { if (line) { bar.before(alerts); line.remove(); views.remove(); this.openAlerts(false); } return; }
    if (!line) {
      line = document.createElement('div'); line.id = 'live-line';
      const slot = document.createElement('div'); slot.id = 'live-slot';
      const said = document.createElement('p'); said.id = 'live-said';
      const more = document.createElement('button'); more.type = 'button'; more.id = 'alerts-more'; more.hidden = true; more.setAttribute('aria-controls', 'live-alerts'); more.onclick = () => this.openAlerts(!this.alertsOpen);
      slot.append(said, alerts, more); line.append(slot); bar.after(line);
      // A button in a line that is behind the first, come to with the keyboard: all the lines are shown.
      alerts.addEventListener('focusin', event => { if (!alerts.firstElementChild?.contains(event.target)) this.openAlerts(true); });
      views = this.viewsBox = document.createElement('nav'); views.id = 'live-views'; views.setAttribute('aria-label', 'Live views');
      new ResizeObserver(() => this.fitAlerts()).observe(slot);
    }
    const narrow = matchMedia('(max-width: 700px)');
    if (!this.placed) { this.placed = true; narrow.addEventListener('change', () => { if (document.querySelector('#live-line')) this.placeViews(); }); }
    views.replaceChildren(...this.viewsFor(this.role).map(([path, name, about, , icon]) => {
      const link = document.createElement('a'); link.href = this.at(path); link.title = about; link.dataset.view = path;
      link.innerHTML = `${this.icon(icon)}<span></span>`; link.lastChild.textContent = name;
      if (path === at) link.setAttribute('aria-current', 'page');
      go(link, path); return link;
    }));
    this.placeViews();
    document.querySelector('#live-said').textContent = view[2];
  },
  placeViews() {
    const views = this.viewsBox, line = document.querySelector('#live-line');
    if (matchMedia('(max-width: 700px)').matches) document.querySelector('#live-top').after(views); else line.prepend(views);
    this.fitAlerts();
  },
  /** The alerts on the Live page: the first is shown, cut at two lines; the button beside it opens every one in full, over the page. */
  alertsOpen: false,
  openAlerts(open) { this.alertsOpen = open; document.querySelector('#live-alerts')?.classList.toggle('open', open); this.fitAlerts(); },
  fitAlerts() {
    const more = document.querySelector('#alerts-more'); if (!more) return;
    const alerts = document.querySelector('#live-alerts'), count = alerts.children.length, words = alerts.querySelector('span');
    if (!count && this.alertsOpen) { this.alertsOpen = false; alerts.classList.remove('open'); }
    document.querySelector('#live-slot').classList.toggle('said', count > 0);
    more.hidden = !count || !(this.alertsOpen || count > 1 || (words && words.scrollHeight > words.clientHeight + 1));
    const text = this.alertsOpen ? 'Close' : count > 1 ? `All ${count}` : 'Read all'; if (more.textContent !== text) more.textContent = text;
    more.setAttribute('aria-expanded', String(this.alertsOpen));
  },

  /** How a camera stands in the programme, in the same words and the same looks in every view of the Live page: {word,
   * kind}: 'air' (on air), 'off' (in the programme, which goes nowhere: "Programme"), 'next' (a cut to it decided), 'none'
   * (no picture from it), or null. */
  stands(director, id) {
    const members = director.pair || (director.on_air ? [director.on_air] : []), planned = director.planned ? (director.planned.pair || [director.planned.camera_id]) : [];
    // A setup tech is told what is in the programme, not whether it goes out: said as on air, to keep off that camera.
    if (members.includes(id)) { const said = this.role === 'tech' ? { word: 'On air' } : this.programme(director); return { word: said.word, kind: said.word === 'On air' ? 'air' : 'off' }; }
    if (planned.includes(id)) return { word: 'Next', kind: 'next' };
    if (director.usable && !director.usable.includes(id) && !director.kept_out?.[id]) return { word: 'No picture', kind: 'none' };
    return null;
  },
  /** A shot a person chose, kept for a while before the automatic choosing goes on: "held by you for 12 s more", or ''. */
  held(director) {
    const left = Math.ceil((director.hold_until || 0) - Date.now() / 1000);
    return director.enabled && left > 0 ? `held by you for ${left} s more` : '';
  },

  /** Whether this login is given /api/cameras, and so has the control bar. */
  sees() { return ['admin', 'operator', 'tester'].includes(this.role); },

  /** The kind of event being directed (/api/event-mode): live music unless the administrator has chosen another. */
  mode: null,
  async loadMode() {
    try { const response = await fetch('/api/event-mode'); if (response.ok) this.takeMode(await response.json()); } catch (error) { /* shown when /api/cameras next answers */ }
  },
  /** A mode report from the manager: kept, drawn, and told to the page (an 'event-mode' event) when it is a change. */
  takeMode(report) {
    if (!report) return;
    const changed = this.mode?.mode !== report.mode;
    if (!changed && JSON.stringify(report) === JSON.stringify(this.mode)) return;      // not redrawn, so a list being chosen from stays open
    this.mode = report; this.drawMode();
    if (changed) {
      if (this.role && document.querySelector('#pages')) this.nav(this.role, this.pick);     // a page for this kind of event shown, or put away
      document.dispatchEvent(new CustomEvent('event-mode', { detail: report }));
    }
  },
  /** Under the name in the side bar: a list to choose from for the administrator, the mode's name for an operator. In
   * the narrow rail a small button with the mode's short name, which widens the bar to show the rest. */
  drawMode() {
    const box = document.querySelector('#event-mode'); if (!box) return;
    const report = this.mode; box.replaceChildren(); box.className = 'event-mode';
    if (!report) return;
    const label = document.createElement('label'); label.htmlFor = 'event-mode-pick'; label.textContent = 'Event';
    const chip = document.createElement('button'); chip.type = 'button'; chip.className = 'mode-chip'; chip.title = `${report.name}: ${report.about}`;
    chip.setAttribute('aria-label', `Event: ${report.name}${this.role === 'admin' ? '. Widen the side bar to change it' : ''}`);
    chip.innerHTML = `${this.icon(`mode-${report.mode}`)}<span></span>`; chip.querySelector('span').textContent = report.short;
    chip.onclick = () => { document.body.classList.add('rail-open'); this.nav(this.role, this.pick); document.querySelector('#event-mode-pick, #event-mode .mode-now')?.focus(); };
    if (this.role === 'admin') {
      const pick = document.createElement('select'); pick.id = 'event-mode-pick'; pick.title = report.about;
      for (const each of report.modes) { const option = document.createElement('option'); option.value = each.id; option.textContent = each.name; option.title = each.about; option.selected = each.id === report.mode; pick.append(option); }
      pick.onchange = async () => {
        const wanted = pick.value; pick.disabled = true;
        try {
          const response = await fetch('/api/event-mode', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session?.csrf || '' }, body: JSON.stringify({ mode: wanted }) });
          if (!response.ok) throw new Error((await response.json().catch(() => ({}))).detail || `The manager answered ${response.status}`);
          this.takeMode(await response.json());
        } catch (error) { pick.value = report.mode; const said = document.querySelector('#result'); if (said) said.textContent = `The event could not be changed: ${error.message}`; }
        finally { pick.disabled = false; }
      };
      const row = document.createElement('div'); row.className = 'mode-row'; row.append(pick);
      box.append(label, row, chip);
    } else {
      // An operator sees what is in use; changing it is the administrator's.
      const now = document.createElement('p'); now.className = 'mode-now'; now.tabIndex = -1; now.title = `${report.about} Chosen by the administrator.`;
      now.innerHTML = `${this.icon(`mode-${report.mode}`)}<span></span>`; now.querySelector('span').textContent = report.name;
      label.removeAttribute('for'); box.append(label, now, chip);
    }
  },

  /** Opens the search (help.js and help.css, fetched the first time it is asked for, so no page pays for them unasked). */
  search() {
    if (!this.session) return;
    if (window.concertHelp) { window.concertHelp.open(); return; }
    if (this.searchLoading) return;
    this.searchLoading = true;
    const loaded = (tag, set) => new Promise((resolve, reject) => { const made = document.createElement(tag); set(made); made.onload = resolve; made.onerror = reject; document.head.append(made); });
    Promise.all([loaded('link', link => { link.rel = 'stylesheet'; link.href = '/help.css'; }), loaded('script', script => { script.src = '/help.js'; })])
      .then(() => window.concertHelp.open(), () => { this.searchLoading = false; this.say('The search could not be loaded.', 'error'); });
  },

  /** Goes to a page, or a part of the main page, and marks what was looked for on it (reveal). */
  goTo(path, find) {
    const base = path.split('#')[0];
    if (this.pick && this.inPlace.includes(base)) {
      history.pushState(null, '', this.at(path)); this.pick(base); this.nav(this.role, this.pick); this.reveal(find); return;
    }
    const here = location.pathname.replace(/\/+$/, '') || '/';
    if (here === base && !path.includes('#')) { this.reveal(find); return; }
    try { if (find) sessionStorage.setItem('mcvsaid-find', find); } catch (error) { /* a private window: the page alone */ }
    location.href = this.at(path);
  },

  /** Brings what was looked for into view and marks it for a few seconds: '#id', or the first words of a heading,
   * button or fold. The pages draw after their first answer from the manager and again every second or two, so it is
   * looked for until it is there, and marked again when a redraw has replaced it. A fold it is in is opened. Several,
   * parted by ' || ', are tried in that order: the exact button, else the part of the page it would be in. */
  reveal(find) {
    if (!find) { clearInterval(this.revealing); window.scrollTo(0, 0); return; }
    const seekOne = find => {
      const words = find.toLowerCase();
      const all = find.startsWith('#') ? [document.querySelector(find)] : [...document.querySelectorAll('h2, h3, summary, button, a.button, label, legend')].filter(e => !e.closest('#pages, #bottom-bar, #live-top, dialog') && e.textContent.trim().toLowerCase().startsWith(words));
      return all.find(e => e && !e.closest('[hidden]')) || null;
    };
    const seek = () => { for (const each of find.split(' || ')) { const hit = seekOne(each); if (hit) return hit; } return null; };
    clearInterval(this.revealing); document.querySelectorAll('.found').forEach(marked => marked.classList.remove('found'));      // one thing marked at a time
    let tries = 0, shown = false, marks = 0;
    const timer = this.revealing = setInterval(() => {
      const hit = seek();
      if (!hit) { if (!shown && ++tries > 50) clearInterval(timer); return; }
      for (let fold = hit.closest('details'); fold; fold = fold.parentElement?.closest('details')) if (!fold.open) fold.open = true;
      if (!hit.getClientRects().length) { if (!shown && ++tries > 50) clearInterval(timer); return; }
      hit.classList.add('found');      // first: it has the room the bar takes along the top (scroll-margin)
      if (!shown) { shown = true; hit.scrollIntoView({ block: hit.offsetHeight > innerHeight * 0.6 ? 'start' : 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
      if (++marks > 22) { clearInterval(timer); hit.classList.remove('found'); }
    }, 150);
  },

  /** Opens or shuts the whole list of pages over a phone's screen. */
  menu(open) {
    document.body.classList.toggle('menu-open', open);
    if (!open && document.body.classList.contains('rail-open')) { document.body.classList.remove('rail-open'); const widen = document.querySelector('#widen'); widen?.setAttribute('aria-expanded', 'false'); widen?.setAttribute('aria-label', 'Widen the side bar'); }
    document.querySelector('#menu-button')?.setAttribute('aria-expanded', String(open));
    if (open) document.querySelector('#pages a[aria-current=page]')?.focus({ preventScroll: true });
  },


  /** Runs `fn` one at a time: asked again while it runs, it runs once more when it has finished (however many times it
   * was asked), so that two draws never interleave and the last one is of the latest state. Answers when it is done. */
  single(fn) {
    let running = null, again = false;
    return () => {
      if (running) { again = true; return running; }
      running = (async () => {
        try { do { again = false; try { await fn(); } catch (error) { console.error(error); } } while (again); }
        finally { running = null; }
      })();
      return running;
    };
  },

  /** `fn` every `ms`, but not while the page is hidden (a tablet put down, another tab in front); once more at once when
   * it is looked at again. */
  every(fn, ms) {
    setInterval(() => { if (!document.hidden) fn(); }, ms);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) fn(); });
  },

  /** A fetch that gives up (a timeout) instead of waiting for ever: hung requests would otherwise pile up to the browser's
   * limit of connections to the manager and the page would stop answering to anything. A reading only; a command that
   * takes long (a camera's answer, an update) is not cut short. Failures to reach the manager carry `unreachable`. */
  async fetchJson(path, options = {}, timeout = 10000) {
    const reading = !options.method || options.method === 'GET';
    const signal = options.signal || (reading && timeout && AbortSignal.timeout ? AbortSignal.timeout(timeout) : undefined);
    let response;
    try { response = await fetch(path, { ...options, ...(signal ? { signal } : {}) }); }
    catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      const failure = new Error(timedOut ? 'The manager did not answer in time.' : 'Could not reach the manager.'); failure.unreachable = true; throw failure;
    }
    const data = await response.json().catch(() => ({}));
    return { response, data, unreachable: [502, 503, 504].includes(response.status) };
  },

  /** Every poll of the manager reports here, success or not. After two misses in a row a banner says the page may be out
   * of date and greys the show's state (body.stale); the next answer puts both away. */
  misses: 0, lastAnswer: Date.now(),
  polled(ok) {
    if (ok) { this.misses = 0; this.lastAnswer = Date.now(); this.stale(false); return; }
    if (++this.misses >= 2) this.stale(true);
  },
  stale(on) {
    document.body.classList.toggle('stale', on);
    let banner = document.querySelector('#stale-banner');
    if (!on) { banner?.remove(); clearInterval(this.staleTimer); this.staleTimer = null; return; }
    if (!banner) {
      banner = document.createElement('div'); banner.id = 'stale-banner'; banner.setAttribute('role', 'alert');
      // Read out once, without the count; the count is for the eyes and moves every second.
      const said = document.createElement('span'); said.className = 'sr-only'; said.textContent = 'No answer from the manager; what is shown may be out of date.';
      const seen = document.createElement('span'); seen.setAttribute('aria-hidden', 'true');
      banner.append(said, seen); document.body.prepend(banner);
    }
    const paint = () => { banner.lastChild.textContent = `No answer from the manager for ${Math.round((Date.now() - this.lastAnswer) / 1000)} s; what is shown may be out of date`; };
    paint(); if (!this.staleTimer) this.staleTimer = setInterval(paint, 1000);
  },

  /** An error, kept in the message bar until it is put away; a note is shown beside it. */
  fail(error, prefix = '') { if (!error?.unreachable) this.say(`${prefix}${error?.message ?? error}`, 'error'); },
  say(text, kind) { const bar = document.querySelector('#result'); if (bar?.put) bar.put(String(text ?? ''), kind); },

  /** Whether a section's drawing has changed what it shows: its markup and the state of its fields (which are properties,
   * not markup). With `loose`, numbers are left out, for a live region where a reading moving by a digit is not news. */
  sig(element, loose = false) {
    const fields = [...element.querySelectorAll('input, select, textarea')].map(f => f.type === 'checkbox' || f.type === 'radio' ? (f.checked ? 1 : 0) : f.value);
    const text = `${element.className}\u0001${element.innerHTML}\u0001${fields.join('\u0002')}`;
    return loose ? text.replace(/[0-9]+(?:[.,][0-9]+)?/g, '#') : text;
  },

  /** Takes a fresh /api/cameras answer from the page that asked for it; pages that do not ask are looked after by poll(). */
  feed(data) {
    // An administrator who has changed this account's role: the page is drawn again for what it may do now.
    if (this.role && data.role && data.role !== this.role) { location.reload(); return; }
    this.latest = data; this.fedAt = this.toldAt = Date.now(); this.show();
    document.dispatchEvent(new Event('concert-fed'));           // what is on air, for whoever shows it (the desk's feed labels)
  },
  async poll() {
    if (!this.session || this.session.role === 'tech' || Date.now() - this.fedAt < 4000) return;     // a setup tech's page reads only /api/calibrate
    try {
      const { response, data, unreachable } = await this.fetchJson('/api/cameras');
      this.polled(!unreachable);
      if (response.ok) this.feed(data);
      else if (response.status === 401) location.reload();          // logged out: the account was removed, given a new password or a role that does not open this
    } catch (error) { this.polled(false); }
  },

  /** An administrator's account from before accounts had names is given one, once, at its first login. */
  async askName() {
    if (this.session?.role !== 'admin' || this.session.name || this.askedName) return;
    this.askedName = true;
    for (let said = ''; ;) {
      const answer = await this.ask({ title: 'What is your name?', text: `Everyone now logs in with a name and their own password, and what each does is recorded under their name. Your password stays as it is; from now on, log in with this name.${said ? `\n\n${said}` : ''}`,
                                      fields: [{ name: 'name', label: 'Your name' }], ok: 'Save', cancel: 'Later' });
      if (!answer) return;
      const response = await fetch('/api/users/me/name', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.csrf }, body: JSON.stringify({ name: answer.name }) });
      const reply = await response.json().catch(() => ({}));
      if (response.ok) { this.session.name = reply.name; this.nav(this.role, this.pick); return; }
      said = reply.detail || `HTTP ${response.status}`;
    }
  },

  /** How to name what OBS has in its programme: "On air" only while OBS streams or records it, "Programme" when nothing
   * goes out; and "(no picture)" when a camera in it is not streaming or shows nothing in OBS (not in director.usable,
   * nor in director.kept_out: a camera kept out of the choosing with its picture still in OBS is not blank).
   * OBS keeps its last scene when the cameras stop, and the director never cuts to a camera without a picture, so the
   * programme can name a camera that sends nothing: "On air: S20FE" then read as wrong (2026-10-17). */
  programme(director) {
    const out = !!(director.recording || director.streaming);
    const members = director.pair || (director.on_air ? [director.on_air] : []);
    const blank = members.length > 0 && members.some(id => !(director.usable || []).includes(id) && !director.kept_out?.[id]);
    return { word: out ? 'On air' : 'Programme', blank, suffix: blank ? ' (no picture)' : '', kind: blank ? 'warn' : out ? 'air' : 'off' };
  },

  /** How the shots are chosen, as the shot switch says it: 'hand', 'rules' or 'ai' (ai.shots; worked out for an older manager). */
  shots(director) { return director.shots || (director.enabled ? (director.ai?.enabled ? 'ai' : 'rules') : 'hand'); },

  /** Whether the AI is choosing the shots, in a few words for the badge at the top of every page: {text, kind, title,
   * nudge}, or null at No AI. 'nudge' while the AI could be choosing during a show and is not (director.nudge): the badge
   * flashes until the switch is put at AI or "Not this show" is pressed. */
  aiState(director) {
    if (!director || !director.ai_tier || director.ai_tier === 'none') return null;
    const shots = this.shots(director), keeper = director.model_keeper, last = director.ai?.last, now = Date.now() / 1000;
    if (shots === 'ai') {
      if (keeper?.state === 'starting') return { text: 'AI starting…', kind: 'warn', title: 'Loading the model into the graphics memory (up to 90 s). The rules choose the shots meanwhile.' };
      if (last && !last.ok && now - last.at < 30) return { text: 'AI not answering', kind: 'fail', title: `The model’s last answer failed: ${last.detail}. The rules choose the shots meanwhile.` };
      return { text: 'AI choosing', kind: 'ai', title: `The model${director.ai?.model ? ` ${director.ai.model}` : ''} rates every camera and cuts${last?.ok ? `; its last answer took ${last.ms} ms` : ''}.` };
    }
    const word = shots === 'rules' ? 'AI off · rules' : 'AI off · by hand';
    const about = shots === 'rules' ? 'Shots are chosen automatically without the model: timed rotation, whoever is talking, and the safety rules.' : 'Nothing is chosen automatically: the shot changes only when someone cuts.';
    const memory = keeper?.state === 'stopped' ? ' The model is stopped, so its graphics memory is free: switching to AI loads it again (up to 90 s).'
      : keeper?.stops_in != null ? ` The model stays loaded about ${Math.max(1, Math.ceil(keeper.stops_in / 60))} min more, then stops to free its graphics memory.` : '';
    const cannot = director.ai_why_not ? ` The AI cannot choose yet: ${director.ai_why_not}.` : '';
    if ((director.nudge || []).length && !director.nudge_quiet) return { text: `${word} · turn on?`, kind: 'nudge', nudge: true, title: `The AI could be choosing the shots now: ${director.nudge.join('; ')}. Put the shot switch at AI, or press “Not this show” on the Live page.` };
    return { text: word, kind: 'off', title: about + memory + cannot };
  },

  /** The shot switch: By hand, Rules, AI. `choose(value)` is called with the one pressed. On the Show page and Stage Shots. */
  shotSwitch(director, choose) {
    const box = document.createElement('div'); box.className = 'shot-switch'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'How the shots are chosen');
    const shots = this.shots(director);
    const choices = [['hand', 'By hand', 'Nothing automatic: the shot changes only when someone cuts'], ['rules', 'Rules', 'Automatic without the model: timed rotation, whoever is talking, the safety rules'],
                     ['ai', 'AI', 'The model rates every camera and cuts, follows your wishes and zooms in on the performer']];
    for (const [value, word, about] of choices) {
      if (value === 'ai' && (!director.ai_tier || director.ai_tier === 'none')) continue;      // No AI: there is no model to choose
      const button = document.createElement('button'); button.type = 'button'; button.textContent = word; button.dataset.shots = value;
      const on = shots === value; button.setAttribute('aria-pressed', String(on)); button.title = about;
      if (value === 'ai' && !on && director.ai_why_not) { button.disabled = true; button.title = `Not available: ${director.ai_why_not}`; }
      if (!on) button.onclick = () => choose(value);
      box.append(button);
    }
    return box;
  },

  /** The cameras of the show, for every count of them: those in use here, less a stage beacon (stagebeacon.py), which is
   * paired like a camera and is none. */
  counted(cameras) { return (cameras || []).filter(c => c.in_use !== false && (c.kind === 'network' || !c.telemetry?.beacon?.on)); },

  // ---- the control bar: along the top of every page, at every width -------------------------------------------------
  // #live-top holds #live-alerts (what has gone wrong, in full), #control-bar and #bar-list (the warnings, opened by
  // #bar-warnings). In #control-bar: #bar-record, #bar-stream, #bar-shots, #bar-air, #bar-notes, #bar-people, #bar-warnings.
  // It is made once and kept: only what changed is written, so a button keeps the focus and the press it was given.

  /** Whether whoever is logged in may press it ('record' | 'stream' | 'shots'), as the manager would answer
   * (routes/director.py): an administrator and an operator may; a tester only while testing is on, records only in a
   * confirmed test run, and streams only the engine's stream in one. */
  may(what, data = this.latest) {
    if (this.role === 'admin' || this.role === 'operator') return true;
    const testing = this.role === 'tester' ? data?.testing : null, director = data?.director || {};
    if (!testing) return false;
    if (what === 'record') return !!testing.run;
    if (what === 'stream') return !!testing.run && !!director.engine_stream?.from_engine;
    return !!testing.run || !(director.recording || this.streamWords(director).live);
  },

  /** A change to the director (POST /api/director), and the page and the bar brought up to date with it at once. */
  async direct(body) {
    try {
      const { response, data } = await this.fetchJson('/api/director', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session?.csrf || '' }, body: JSON.stringify(body) });
      if (!response.ok) throw Error(typeof data?.detail === 'string' ? data.detail : `The manager answered ${response.status}`);
      if (this.latest && data?.shots !== undefined) { this.latest.director = data; this.toldAt = Date.now(); this.show(); }
    } catch (error) { if (document.querySelector('#result')?.put) this.say(error.message, 'error'); else await this.tell(error.message); }
    this.fedAt = 0; this.poll();
    document.dispatchEvent(new Event('concert-directed'));      // the Show page draws itself again at once (app.js)
  },

  /** Record pressed, wherever it stands: a start asks first whether what the programme is made of is there
   * (startChecked), a stop asks whether to. `direct` sends it. */
  async pressRecord(director, direct = body => this.direct(body)) {
    if (!director.recording) return this.startChecked('record', anyway => direct({ record: true, ...(anyway ? { anyway: true } : {}) }));
    if (await this.sure('Stop recording the programme? The file is finished and checked.', { ok: 'Stop recording', danger: true })) return direct({ record: false });
  },
  /** The stream's button pressed, wherever it stands: the engine's stream or OBS's (streamWords). Both ways are asked. */
  async pressStream(director, direct = body => this.direct(body)) {
    const said = this.streamWords(director);
    if (!said.live) return this.startChecked('stream', anyway => direct({ stream: true, ...(anyway ? { anyway: true } : {}) }), () => this.sure(said.ask, { ok: said.start }));
    if (await this.sure(said.askStop, { ok: said.stop, danger: true })) return direct({ stream: false });
  },

  /** The parts of the strip, made with the side bar: hidden, but for what is on air, until there is something to show. */
  barParts(live) {
    if (live && !live.querySelector('#control-bar')) {
      const make = (tag, id, name) => { const made = document.createElement(tag); if (id) made.id = id; if (name) made.className = name; return made; };
      const alerts = make('div', 'live-alerts'); alerts.setAttribute('aria-live', 'polite');
      const bar = make('div', 'control-bar'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Show controls');
      // On a phone two short rows: what goes out and what is wrong, then who chooses the shots and what is on air.
      const first = make('div', '', 'bar-row'), second = make('div', '', 'bar-row');
      const part = (id, press) => {
        const box = make('div', id, 'bar-part'), said = make('span', '', 'bar-state'), button = make('button', `${id}-press`); button.type = 'button';
        box.hidden = true; said.append(make('span', '', 'bar-word'), make('span', '', 'bar-clock')); box.append(said, button);
        // Not disabled while it is asked about: the dialog gives the focus back to it.
        let asking = false; button.onclick = async () => { if (asking) return; asking = true; try { await press(this.latest?.director || {}); } finally { asking = false; } };
        return box;
      };
      const people = make('button', 'bar-people'); people.type = 'button'; people.hidden = true;
      people.innerHTML = `${this.icon('people')}<span class="bar-long">Performer recognition: ON</span><span class="bar-short" aria-hidden="true">ON</span>`;
      const about = 'Consenting performers are being recognised for the show. Nobody else is identified.';
      people.setAttribute('aria-label', 'Performer recognition: ON'); people.title = about; people.onclick = () => this.tell(`Performer recognition: ON\n${about}`);
      const warnings = make('button', 'bar-warnings'); warnings.type = 'button'; warnings.hidden = true; warnings.setAttribute('aria-expanded', 'false'); warnings.setAttribute('aria-controls', 'bar-list');
      warnings.innerHTML = `${this.icon('warning')}<span class="bar-long"></span><span class="bar-short" aria-hidden="true"></span>`; warnings.onclick = () => this.openList(!this.listOpen);
      const air = make('span', 'bar-air', 'pill off'); air.textContent = 'Waiting for the manager…'; air.setAttribute('aria-live', 'polite');
      const list = make('div', 'bar-list'); list.hidden = true; list.setAttribute('role', 'region'); list.setAttribute('aria-label', 'Warnings');
      first.append(part('bar-record', director => this.pressRecord(director)), part('bar-stream', director => this.pressStream(director)), people, warnings);
      second.append(make('div', 'bar-shots'), air, make('span', 'bar-notes'));
      bar.append(first, second); live.replaceChildren(alerts, bar, list);
    }
    return { alerts: live?.querySelector('#live-alerts'), bar: live?.querySelector('#control-bar') };
  },

  /** The bar as things stand (`data`: /api/cameras). `standIn`: a note that one camera stands in for another. */
  drawBar(data, standIn) {
    const at = id => document.querySelector(id), director = data.director || {}, frozen = data.obs?.state === 'frozen';
    const set = (element, text) => { if (element.textContent !== text) element.textContent = text; };
    const named = id => (data.cameras || []).find(c => c.id === id)?.name || id;
    // Recording and the stream: what stands, with its time, and the one button that changes it.
    const part = (id, what, on, { word, short, kind, title, start, stop, stopLabel }) => {
      const box = at(id), said = box.querySelector('.bar-state'), press = box.querySelector('button'), may = this.may(what, data);
      box.className = `bar-part${on ? ` on ${kind}` : ''}`; box.title = on ? title : ''; box.hidden = !on && !may;
      said.hidden = !on; set(said.querySelector('.bar-word'), on ? word : ''); said.querySelector('.bar-word').dataset.short = on ? short : '';
      press.hidden = !may; set(press, on ? stop : start); press.className = on ? 'danger' : '';
      if (on) press.setAttribute('aria-label', stopLabel); else press.removeAttribute('aria-label');
    };
    const still = ' OBS has stopped drawing pictures, so this is only what it says: what it records or streams now is not the show.';
    const recording = director.recording, stream = this.streamWords(director), lost = !!(recording && director.folder_problem);
    part('#bar-record', 'record', !!recording, { word: lost ? 'Not being saved' : 'Recording', short: lost ? 'LOST' : 'REC', kind: lost || frozen ? 'warn' : 'rec', start: 'Record show', stop: 'Stop', stopLabel: 'Stop recording',
      title: lost ? `The programme is no longer being recorded: ${director.folder_problem}` : frozen ? `OBS says it is recording.${still}` : 'The programme is being recorded' });
    part('#bar-stream', 'stream', !!stream.live, { word: stream.reconnecting ? 'Reconnecting' : 'Live', short: stream.reconnecting ? 'RETRY' : 'LIVE', kind: stream.reconnecting || frozen ? 'warn' : 'rec', start: 'Go live', stop: 'Stop', stopLabel: 'Stop stream',
      title: frozen ? `OBS says it is streaming.${still}` : stream.line.trim() });
    // Who chooses the shots. Drawn again only when it changes, the focus kept on the same choice. The AI's own state
    // (starting, not answering, could be choosing) is on its button, and in words beside the switch where there is room.
    const ai = this.aiState(director), odd = ai && ['warn', 'fail', 'nudge'].includes(ai.kind) ? ai : null, may = this.may('shots', data), box = at('#bar-shots');
    const key = JSON.stringify([this.shots(director), director.ai_tier, director.ai_why_not, odd, may]);
    if (box.dataset.key !== key) {
      const focused = box.contains(document.activeElement) ? document.activeElement.dataset.shots : null;
      const made = this.shotSwitch(director, value => this.direct({ mode: value }));
      const button = made.querySelector('[data-shots=ai]');
      if (button && ai) { button.title = `${button.title}. ${ai.title}`; if (odd) { button.classList.add('odd', odd.kind); button.setAttribute('aria-label', `AI. ${odd.text}`); } }
      if (!may) for (const each of made.children) each.disabled = true;
      box.replaceChildren(made); box.dataset.key = key;
      if (focused) box.querySelector(`[data-shots="${focused}"]`)?.focus({ preventScroll: true });
    }
    const notes = [], note = (text, kind, title) => { const made = document.createElement('span'); made.className = `pill ${kind}`; made.textContent = text; made.title = title; notes.push(made); };
    if (odd) note(odd.text, `ai-state ${odd.kind}`, odd.title);
    if (standIn) notes.push(standIn);
    const beside = at('#bar-notes'); if (beside.innerHTML !== notes.map(made => made.outerHTML).join('')) beside.replaceChildren(...notes);
    // What is on air.
    const onAir = director.problem ? null : director.pair ? director.pair.map(named).join(' + ') : director.on_air ? named(director.on_air) : director.scene || null;
    const said = this.programme(director), air = at('#bar-air');
    set(air, onAir ? `${said.word}: ${onAir}${said.suffix}` : 'Nothing on air'); air.className = `pill ${onAir ? said.kind : 'off'}`;
    // Its name may be cut short to keep the bar's height: whole when pointed at.
    air.title = !onAir ? '' : `${air.textContent}. ` + (said.blank ? 'This camera is not sending a picture: the programme shows nothing until another camera is put on' : said.word === 'Programme' ? 'What the programme shows; it is neither streamed nor recorded' : 'What is being streamed or recorded');
    // Whoever is logged in, on every page: performers are being recognised (docs/PRIVACY_PERFORMER_LIBRARY.md).
    at('#bar-people').hidden = !data.people_recognition;
    // The warnings: how many, and while the show goes out, whether any of them threatens it.
    const found = this.warnings(data), going = this.goingOut(data), now = found.filter(each => each.threat).length, count = found.length, press = at('#bar-warnings');
    const failing = data.ready?.state === 'fail', kind = !count ? 'ok' : going && !now ? 'calm' : failing ? 'fail' : 'warn';
    press.hidden = !data.ready; press.className = kind;
    set(press.querySelector('.bar-long'), !count ? 'Ready' : `${failing && !going ? 'Not ready · ' : ''}${count} warning${count === 1 ? '' : 's'}`);
    set(press.querySelector('.bar-short'), !count ? '✓' : String(count));
    press.setAttribute('aria-label', !count ? 'Ready: no warnings' : `${count} warning${count === 1 ? '' : 's'}${going ? `, ${now} that threaten${now === 1 ? 's' : ''} the show now` : failing ? ', not ready' : ''}`);
    this.tick(); this.drawList();
  },

  /** The bar's two clocks, between one answer and the next. They stand still once the manager stops answering. */
  tick() {
    const director = this.latest?.director; if (!director || !document.querySelector('#control-bar')) return;
    const since = Math.min(5, Math.max(0, (Date.now() - this.toldAt) / 1000));
    const clock = seconds => { const s = Math.max(0, Math.floor(seconds)), h = Math.floor(s / 3600); return `${h ? `${h}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
    const stream = this.streamWords(director), lost = director.folder_problem;
    for (const [id, seconds] of [['#bar-record', director.recording && !lost ? director.recording.seconds : null], ['#bar-stream', stream.live && !stream.reconnecting ? stream.seconds : null]]) {
      const shown = document.querySelector(`${id} .bar-clock`), text = seconds == null ? '' : clock(seconds + since);
      if (shown && shown.textContent !== text) shown.textContent = text;
    }
  },

  /** Whether the show is going out: recorded, or streamed by OBS or the engine. */
  goingOut(data = this.latest) { const director = data?.director || {}; return !!(director.recording || this.streamWords(director).live); },

  /** Everything not right with this computer and the cameras in use, as the readiness list has it (system.ready): each
   * {text, status, threat, fix: {label, path, find, ask}}. `threat`: it can cost the show its picture, its sound or its
   * recording while it goes out. `fix`: where its control is (goTo); `ask` when only an administrator may change it. */
  warnings(data = this.latest) {
    const found = [], director = data?.director || {};
    // Heat, power, a lost picture, storage and a sound gone late, by the check that says so; and whatever stops the show outright.
    const CAMERA = ['online', 'power', 'heat', 'video', 'picture', 'loss'], SYSTEM = ['disk', 'spool_disk', 'decoder', 'programme_mix'];
    const add = (check, camera) => {
      if (check.status === 'ok') return;
      const records = !camera || check.id !== 'storage' || !!data.phone_recording || !!camera.telemetry?.recording;    // the phone's own storage matters only to a phone that records
      const beacon = !!camera && camera.kind !== 'network' && !!camera.telemetry?.beacon?.on;     // a stage beacon sends no picture: nothing of it is in the show
      const known = camera ? CAMERA.includes(check.id) || check.id === 'storage' || (check.id === 'stream' && camera.kind !== 'network') : SYSTEM.includes(check.id);
      found.push({ id: check.id, camera: camera?.id || null, status: check.status, text: `${camera ? `${camera.name} · ` : ''}${check.label}: ${check.detail}`,
        threat: records && !beacon && (known || check.status === 'fail'), fix: camera ? this.cameraFix(check, camera, data) : this.systemFix(check, data) });
    };
    for (const check of data?.system?.checks || []) add(check, null);
    for (const camera of data?.cameras || []) if (camera.in_use !== false) for (const check of camera.readiness?.checks || []) add(check, camera);
    const order = each => (each.status === 'fail' ? 0 : 1);
    return found.sort((a, b) => order(a) - order(b));
  },
  /** A place for an administrator, with where anyone else is sent instead: the nearest they may open. */
  fixAt(label, path, find, instead) {
    return this.role === 'admin' || !instead ? { label, path, find } : { ...instead, ask: true };
  },
  /** Where what a camera's check found is put right. A camera's card is #card-<id>; its folds are marked data-fold, and
   * the buttons gone to by name data-fix (app.js). */
  cameraFix(check, camera, data) {
    const card = `#card-${CSS.escape(camera.id)}`, detail = String(check.detail || '');
    const on = (label, ...finds) => ({ label, path: '/cameras', find: [...finds.map(find => `${card} ${find}`), card].join(' || ') });
    const fold = name => `[data-fold="${name}"]`, press = name => `[data-fix="${name}"]`;
    if (camera.kind !== 'network' && camera.telemetry?.beacon?.on) return { label: 'Stage beacon', path: '/calibration', find: '#beacon' };
    const scenes = this.obsOn() ? { label: 'Refresh OBS scenes', path: '/director', find: 'Refresh OBS scenes || #obs-sync' } : on('Open its card');
    const network = camera.kind === 'network';
    switch (check.id) {
      case 'clock': return network ? this.fixAt('Keep its clock here', '/cameras', on('', press('keep-clock'), fold('picture')).find, on('Picture & stream', fold('picture'))) : on('Set its clock', press('clock'));
      case 'power': return on('Battery and charging', '.facts');      // the smart plugs (Power page) feed the coolers and gimbals, not the phones
      case 'battery': return this.fixAt('Battery protection', '/system#devices', '#battery', on('Open its card'));
      case 'silence': return this.fixAt('Silence while armed', '/system#devices', '#silence', on('Open its card'));
      case 'heat': return camera.cooler ? on('Its cooler', fold('cooler'), '.heat') : on('Its stream size', press('stream-size'), fold('picture'));
      case 'cooler': return on('Its cooler', fold('cooler'), fold('upkeep'));
      case 'storage': return { label: 'Its recordings', path: '/offload', find: null };
      case 'wifi': case 'loss': case 'frames': return on(network ? 'Picture & stream' : 'Its latency', press('latency'), fold('picture'));
      case 'rejoin': return this.fixAt('Camera Wi-Fi name', '/system#network', '#network', on('Maintenance', fold('upkeep')));
      case 'stream':
        if (network) return on('Start stream', '.card-actions');
        if (/^set to UDP/.test(detail)) return on('Send to its port', press('port'), fold('picture'));
        return detail.includes('Refresh OBS scenes') ? scenes : on('Restart stream', press('restart-stream'), fold('upkeep'));
      case 'picture': return network ? on('Picture & stream', fold('picture')) : on('Restart stream', press('restart-stream'), fold('upkeep'));
      case 'encryption': case 'relay': case 'ndi': return network ? on('Picture & stream', press('send-srt'), fold('picture')) : on('Restart stream', press('restart-stream'), fold('upkeep'));
      case 'source': return detail.includes('Refresh OBS scenes') ? scenes : on(this.ndiOn() ? 'NDI source name' : 'Picture & stream', fold('picture'));
      case 'capture': return on('Its own stream', /Keep its stream/.test(detail) ? '.card-actions' : fold('picture'), fold('picture'));
      case 'sound': return this.fixAt('Programme sound', '/sound#programme', '#programme-sound', { label: 'Sound', path: '/sound#voice', find: '#voice-shots' });
      case 'video': return on('Arm and disarm', '.card-actions');
      case 'control': return on('Maintenance', press('update'), fold('upkeep'));
      case 'strip': case 'battery_setting': return on('Maintenance', fold('upkeep'));
      case 'colour': return this.fixAt('Colour', '/colour', '#colour', on('Picture & stream', fold('picture')));
      case 'face_blur': case 'face_blur_phone': return { label: 'Face blur', path: '/director', find: '#face-blur || #director-settings' };
      default: return on('Open its card');       // offline, a problem the phone reports: its card has what is known
    }
  },
  /** Where what a check of this computer found is put right. */
  systemFix(check, data) {
    const computer = { label: 'See this computer', path: '/computer', find: null }, detail = String(check.detail || '');
    switch (check.id) {
      case 'obs': return data.obs?.state === 'closed' ? { label: 'Start OBS', path: '/', find: '#ready [data-fix="start-obs"] || #ready' } : { label: 'Timing in OBS', path: '/director', find: '#obs-sync' };
      case 'memory': return !this.obsOn() ? computer : { label: 'Shorten the look-ahead', path: '/director', find: 'Look-ahead: keep || #obs-sync' };
      case 'decoder': case 'processor': return !this.obsOn() ? computer : this.fixAt('Where cameras are decoded', '/system#pc', '#decoding', computer);
      case 'other_user': case 'other_programs': return computer;
      case 'programme_mix': return { label: 'Start the mix afresh', path: '/', find: '#ready [data-fix="mix"] || #ready' };
      case 'disk': case 'spool_disk': return this.fixAt('Recordings folder', '/recordings', '#recordings-folder || #pc-recordings', { label: 'PC recordings', path: '/recordings', find: '#pc-recordings' });
      case 'network': case 'listening': case 'name': return this.fixAt('Camera network', '/system#network', '#network', computer);
      case 'relay': return this.fixAt('Camera relay', '/system#pc', '#relay-system', computer);
      case 'engine': return this.fixAt('Programme engine', '/system#pc', '#relay-system', computer);
      case 'errors': case 'crashes': return this.fixAt('Support file', '/system#pc', '#support', computer);
      case 'background': return this.fixAt('Restart the manager', '/system#updates', '#manager-update', computer);
      case 'model': return detail.includes('told what it shows') ? { label: 'What it shows', path: '/cameras', find: 'What it shows' } : this.fixAt('AI assistance', '/director', '#ai-setup', { label: 'Director settings', path: '/director', find: '#director-settings' });
      case 'ai': case 'studio_models': return this.fixAt('AI assistance', '/director', '#ai-setup', { label: 'Director settings', path: '/director', find: '#director-settings' });
      case 'sound': case 'desk_cues': return { label: 'What is listened to', path: '/director', find: '#looks-settings [data-fix="listening"] || #looks-settings' };
      case 'face_blur': return this.fixAt('Face blur', '/system#pc', '#face-blur-system', { label: 'Face blur', path: '/director', find: '#face-blur || #director-settings' });
      case 'colour_light': return this.fixAt('Lighting setups', '/colour', 'Lighting setups || #colour', { label: 'The cameras’ pictures', path: '/cameras', find: null });
      case 'backups': return this.fixAt('Locations & backups', '/system#locations', '#locations', computer);
      case 'studio_people': case 'studio_extra': case 'studio_framings': return { label: 'Creator Studio', path: '/cameras', find: '#studio' };
      default: return this.fixAt('This computer', '/system#pc', null, computer);
    }
  },

  /** One warning as a row: its words and its button. `here` as warningRows has it. */
  warningRow(each, here = {}) {
    const line = document.createElement('div'); line.className = `warning-row ${each.status}`;
    const said = document.createElement('p'); said.className = each.status; said.textContent = `${each.status === 'fail' ? '✖' : '!'} ${each.text}${each.fix.ask ? ' (An administrator can change this.)' : ''}`;
    if (here[each.fix.label]) { line.append(said, here[each.fix.label]()); return line; }
    const go = document.createElement('button'); go.type = 'button'; go.textContent = each.fix.label; go.setAttribute('aria-label', `${each.fix.label}: ${each.text.split(':')[0]}`);
    go.onclick = () => { this.openList(false); this.goTo(each.fix.path, each.fix.find); };
    line.append(said, go); return line;
  },
  /** The warnings as rows, each with the one button that opens its control: in the bar's list and on the Show page.
   * While the show goes out, those that threaten it first, the rest folded under Later with their number. `here`: {the
   * button's words: a function that makes it} for what the page itself does (the Show page), put in place of the way there. */
  laterOpen: false,
  warningRows(data = this.latest, here = {}) {
    const row = each => this.warningRow(each, here);
    const found = this.warnings(data);
    if (!found.length || !this.goingOut(data)) return found.map(row);
    const now = found.filter(each => each.threat), later = found.filter(each => !each.threat), rows = now.map(row);
    if (!now.length) { const calm = document.createElement('p'); calm.className = 'warnings-calm'; calm.textContent = 'Nothing threatens the show now.'; rows.push(calm); }
    if (later.length) {
      const fold = document.createElement('details'); fold.className = 'fold warnings-later'; fold.open = this.laterOpen;
      const name = document.createElement('summary'); name.textContent = `Later (${later.length})`; fold.append(name, ...later.map(row));
      fold.addEventListener('toggle', () => { if (fold.isConnected) this.laterOpen = fold.open; }); rows.push(fold);
    }
    return rows;
  },
  listOpen: false,
  openList(open) {
    this.listOpen = open; document.querySelector('#bar-warnings')?.setAttribute('aria-expanded', String(open)); this.drawList();
  },
  drawList() {
    const list = document.querySelector('#bar-list'); if (!list) return;
    list.hidden = !this.listOpen; if (!this.listOpen) { list.replaceChildren(); return; }
    const made = document.createElement('div'), rows = this.warningRows();
    if (rows.length) made.append(...rows); else { const fine = document.createElement('p'); fine.className = 'warnings-calm'; fine.textContent = 'Ready: this computer and every camera checked, and nothing to put right.'; made.append(fine); }
    if (made.innerHTML === list.innerHTML) return;
    const pressable = 'button, summary', nth = [...list.querySelectorAll(pressable)].indexOf(document.activeElement), top = list.scrollTop;
    list.replaceChildren(...made.childNodes); list.scrollTop = top;
    if (nth >= 0) list.querySelectorAll(pressable)[nth]?.focus({ preventScroll: true });
  },

  /** The show in one line along the top of the page, and a count or a dot beside the pages
   * where something wants a look. */
  show() {
    const data = this.latest, live = document.querySelector('#live-top'); if (!data || !live || !this.sees()) return;
    if (data.event_mode) this.takeMode(data.event_mode);
    const cameras = data.cameras || [], director = data.director || {}, ready = data.ready;
    const named = id => cameras.find(c => c.id === id)?.name || id;
    const item = (text, kind, title) => { const span = document.createElement('span'); span.className = `pill ${kind}`; span.textContent = text; if (title) span.title = title; return span; };
    const state = ready ? { ok: ['Ready', 'ok'], warn: ['Check', 'warn'], fail: ['Not ready', 'fail'] }[ready.state] : null;
    // OBS answering the manager but no longer drawing (obsapp.py, "obs" in /api/cameras): said in full across the top
    // of every page, above the rest, since everything else OBS says (on air, recording, live) still reads as if all
    // were well. Its words do not change while it lasts (how long is in its title), so they are read out once.
    // Quitting OBS is the operator's: nothing here does it.
    const frozen = data.obs?.state === 'frozen' ? data.obs : null;
    const frozenLine = frozen && document.createElement('strong');
    if (frozenLine) {
      const since = frozen.frozen?.seconds || 0;
      frozenLine.className = 'obs-frozen'; frozenLine.textContent = `✖ ${frozen.said}.`;
      frozenLine.title = `No new picture from OBS for ${since < 90 ? `${since} s` : `${Math.round(since / 60)} min`}. The manager does not quit or restart OBS: that is yours to do.`;
    }
    // A camera out of step about to be swapped for another while a person chooses the shots (rotation.py, only when
    // asked for under Timing in OBS): said across the top of every page for its ten seconds, with the way to call it
    // off; and, once swapped, which camera stands in for which.
    const swap = director.rotation?.pending, swapped = director.rotation?.swapped;
    const swapLine = swap && document.createElement('strong');
    if (swapLine) {
      const left = Math.max(0, Math.round(swap.at - Date.now() / 1000));
      swapLine.className = 'swap-pending'; swapLine.setAttribute('role', 'alert');
      const said = document.createElement('span');
      said.textContent = `${named(swap.camera_id)} is on air and ${Math.abs(swap.late_ms)} ms ${swap.late_ms > 0 ? 'behind' : 'ahead of'} the other cameras. ${named(swap.instead)} takes its place in ${left} s while it is lined up again. `;
      const keep = document.createElement('button'); keep.type = 'button'; keep.textContent = 'Keep it on air';
      keep.title = `Calls the swap off: ${named(swap.camera_id)} stays on air as it is, and is not asked about again until it has been off air or in step. Choosing another shot calls it off too.`;
      keep.onclick = async () => {
        keep.disabled = true;
        try { await fetch('/api/director/keep-on-air', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session?.csrf || '' }, body: JSON.stringify({ camera: swap.camera_id }) }); } catch (error) { /* the next poll shows how it stands */ }
        swapLine.remove();
      };
      swapLine.append(said, keep);
    }
    // The recordings folder's drive unplugged, or not to be written to (recordspace.problem): across the top of every page.
    const folderLine = director.folder_problem && document.createElement('strong');
    if (folderLine) {
      folderLine.className = 'obs-frozen'; folderLine.id = 'folder-lost'; folderLine.setAttribute('role', 'alert');
      folderLine.textContent = `✖ ${director.recording ? 'The programme is no longer being recorded' : 'Nothing can be recorded'}: ${director.folder_problem}. Connect it, or choose another folder (Recordings page).`;
    }
    // Testing mode (Manager.testing_word): a tester's login can change things now. Said across the top of every page in
    // full, for whoever is about to run a show, with the way to end it: an administrator's or an operator's.
    const testing = data.testing, testingLine = testing && document.createElement('strong');
    if (testingLine) {
      testingLine.className = 'testing-mode'; testingLine.setAttribute('role', 'status');
      const said = document.createElement('span'), until = testing.open ? 'it is ended' : new Date(testing.until * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      said.textContent = `⚠ TESTING MODE until ${until}. ${testing.run ? `Test run: a tester can disarm, update and cut cameras, even while ${this.obsOn() ? 'OBS records' : 'the programme is recorded'}.` : `A tester can change cameras and settings while ${this.obsOn() ? 'OBS' : 'the programme'} is off air.`} Running a show? End it first. `;
      testingLine.append(said);
      if (this.role !== 'tester') {
        const end = document.createElement('button'); end.type = 'button'; end.textContent = 'End testing mode';
        end.onclick = async () => {
          if (!await this.sure('End testing mode now?\nNo tester can change anything from then on. What was changed while testing stays: the settings from before are in the restore point Before testing (System › Locations & backups).', { ok: 'End testing mode', danger: true })) return;
          try {
            const { response, data: answer } = await this.fetchJson('/api/testing', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session?.csrf || '' }, body: JSON.stringify({ hours: 0 }) });
            if (!response.ok) throw Error(answer?.detail || `HTTP ${response.status}`);
            if (this.latest) { this.latest.testing = null; this.show(); }
            document.dispatchEvent(new Event('testing-ended'));
          } catch (error) { this.fail(error, 'Testing mode is still on: '); }
        };
        testingLine.append(end);
      }
    }
    // The programme is a still: the engine holds the last picture of a camera that has stopped (Manager.programme_still), and
    // it looks live. In red while OBS records or streams it, quietly otherwise.
    const stopped = data.still, stillLine = stopped && document.createElement('strong');
    if (stillLine) {
      const at = new Date(stopped.since * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), who = stopped.cameras.map(named).join(' and ');
      stillLine.className = `programme-still${stopped.out ? ' out' : ''}`; stillLine.setAttribute('role', stopped.out ? 'alert' : 'status');
      stillLine.textContent = `${stopped.out ? '✖ ' : ''}Not live: ${this.obsOn() ? 'OBS' : 'the programme'} is showing the last picture from ${who}, taken at ${at}. ${stopped.out ? 'Put another camera on air, or start its stream.' : 'It moves again once a camera streams and is on air.'}`;
    }
    // The programme engine lost and being started again, or failing again and again (Manager.engine_down_word): in red
    // while the programme is recorded or streamed, quietly otherwise.
    const lost = data.engine_down, lostLine = lost && document.createElement('strong');
    if (lostLine) {
      const loud = lost.out || !!lost.alarm;
      lostLine.className = `programme-still${loud ? ' out' : ''}`; lostLine.setAttribute('role', loud ? 'alert' : 'status');
      lostLine.textContent = lost.alarm
        ? `✖ The programme engine keeps failing: ${lost.alarm.failures} times in ${Math.round(lost.alarm.within_seconds / 60)} minutes (${lost.why || lost.alarm.why}). It is started again each time, after a longer wait each time.`
        : `${loud ? '✖ ' : ''}The programme engine was lost ${Math.round(lost.seconds || 0)} s ago (${lost.why}) and is being started again${lost.out ? ': the recording goes on in a new part of its file once it is back' : ''}.`;
    }
    // The programme's sound on another phone than the one chosen, which stopped in the show (soundbackup.py).
    const backup = data.sound_backup, backupLine = backup && document.createElement('strong');
    if (backupLine) {
      backupLine.className = 'sound-backup'; backupLine.setAttribute('role', 'status');
      const said = document.createElement('span'), at = new Date(backup.at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      said.textContent = `The sound moved to ${named(backup.to)} at ${at}: ${named(backup.from)} stopped. ${backup.ready ? `${named(backup.from)} is back; going back to it costs a gap of about 3 s.` : `It stays there until ${named(backup.from)} streams again.`} `;
      const back = document.createElement('button'); back.type = 'button'; back.textContent = `Go back to ${named(backup.from)}`; back.disabled = !backup.ready;
      back.onclick = async () => {
        back.disabled = true;
        try {
          const { response, data: answer } = await this.fetchJson('/api/programme-sound', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session?.csrf || '' }, body: JSON.stringify({ backup: 'back' }) });
          if (!response.ok) throw Error(answer?.detail || `HTTP ${response.status}`);
        } catch (error) { this.fail(error, 'The sound was not moved: '); }
      };
      backupLine.append(said, back);
    }
    const standIn = !swap && swapped ? item(`${named(swapped.instead)} stands in for ${named(swapped.camera_id)}`, 'warn', `${named(swapped.camera_id)} was out of step with the other cameras and is being lined up off air. It goes back on air once it is in step, unless you choose another shot first.`) : null;
    // The lines in full, then the bar. A line is put in anew only when it says something else, so that the button being
    // pressed or focused in it stays the same one.
    const { alerts } = this.barParts(live), lines = [frozenLine, folderLine, lostLine, stillLine, backupLine, testingLine, swapLine].filter(Boolean);
    // The words of each in a box of their own, so that they can be cut at two lines on the Live page, where the most pressing is first.
    for (const line of lines) if (!line.firstElementChild) { const words = document.createElement('span'); words.textContent = line.textContent; line.replaceChildren(words); }
    if (document.body.classList.contains('live-page')) lines.sort((one, other) => (other.getAttribute('role') === 'alert' || other === frozenLine) - (one.getAttribute('role') === 'alert' || one === frozenLine));
    const stands = [...alerts.children];
    if (stands.length !== lines.length || lines.some((line, n) => line.outerHTML !== stands[n].outerHTML)) {
      const nth = [...alerts.querySelectorAll('button')].indexOf(document.activeElement);
      alerts.replaceChildren(...lines); if (nth >= 0) alerts.querySelectorAll('button')[nth]?.focus({ preventScroll: true });
    }
    this.fitAlerts();
    this.drawBar(data, standIn);
    const version = document.querySelector('#version'); if (version && data.manager_version) version.textContent = `Manager ${data.manager_version}`;
    // Beside the pages.
    const counted = this.counted(cameras);
    const online = counted.filter(c => c.online).length, hot = cameras.filter(c => ['hot', 'critical'].includes(c.thermal?.level));
    const badges = {
      '/': state && ready.state !== 'ok' ? ['', state[1], state[0]] : null,
      '/cameras': counted.length ? [`${online}/${counted.length}`, online < counted.length ? 'warn' : 'ok', `${online} of ${counted.length} cameras online`] : null,
      '/recipe': director.recipe?.current ? [`${director.recipe.current}/${director.recipe.count}`, 'ok', `${director.recipe.step?.label || 'Step'} of ${director.recipe.title}`] : null,
      '/director': director.problem ? ['', 'fail', `Programme control is not working: ${director.problem}`] : null,
      '/offload': director.folder_problem ? ['', 'fail', `Nothing can be recorded: ${director.folder_problem}`] : director.recording ? ['REC', 'rec', 'The programme is being recorded'] : null,
      '/temperatures': hot.length ? ['', hot.some(c => c.thermal.level === 'critical') ? 'fail' : 'warn', `Hot: ${hot.map(c => c.name).join(', ')}`] : null,
    };
    for (const link of document.querySelectorAll('#pages a[data-page], #bottom-bar a[data-page]')) {
      const badge = link.querySelector('.badge'), said = badges[link.dataset.page];
      badge.hidden = !said; if (!said) continue;
      badge.textContent = said[0]; badge.className = `badge ${said[1]}${said[0] ? '' : ' dot'}`; badge.title = said[2];
      badge.setAttribute('aria-label', said[2]);
    }
  },

  /** A small line drawing for a page, in the text's colour. */
  icon(name) {
    const paths = {
      logo: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M16 10l6-3v10l-6-3"/><circle cx="9" cy="12" r="2.5"/>',
      recipe: '<path d="M6 3h10l3 3v15H6z"/><path d="M16 3v3h3"/><path d="M9 10h7M9 14h7M9 18h4"/>',
      show: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M10 8.5v5l4-2.5z" fill="currentColor"/>',
      camera: '<path d="M3 8a2 2 0 0 1 2-2h2l2-2h6l2 2h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="4"/>',
      karaoke: '<rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/>',
      'mode-karaoke': '<rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4M8 21h8"/>',
      prompter: '<rect x="4" y="3" width="16" height="13" rx="1.5"/><path d="M7.5 7h9M7.5 10h9M7.5 13h5"/><path d="M12 16v3M8 21h8"/>',
      keys: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5" fill="currentColor"/>',
      gamepad: '<path d="M6 9h12a4 4 0 0 1 3.9 4.8l-.8 3.6a2 2 0 0 1-3.4.9L15.5 16h-7l-2.2 2.3a2 2 0 0 1-3.4-.9l-.8-3.6A4 4 0 0 1 6 9z"/><path d="M8 11.5v3M6.5 13h3"/><circle cx="16" cy="12" r=".8"/><circle cx="17.6" cy="14" r=".8"/>',
      // A stage, with a camera in each front corner pointed at it: not a grid of squares, which is Remote's (keys).
      stage: '<path d="M6 3h12l2 5H4z"/><g transform="translate(5.5 18.5) rotate(-55)"><rect x="-3" y="-2" width="6" height="4" rx=".8"/><path d="M3 -1l2.5-1.2v4.4L3 1"/></g><g transform="translate(18.5 18.5) rotate(-125)"><rect x="-3" y="-2" width="6" height="4" rx=".8"/><path d="M3 -1l2.5-1.2v4.4L3 1"/></g>',
      layout: '<rect x="3" y="3" width="18" height="7" rx="1"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M7 15l3-5M17 15l-3-5"/>',
      director: '<path d="M4 9h16v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 9l2-5 15 3-1 2"/><path d="M9 5.2l-1 3.8M14 6.2l-1 2.8"/>',
      colour: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1.2" fill="currentColor"/><circle cx="10" cy="7" r="1.2" fill="currentColor"/><circle cx="15" cy="7" r="1.2" fill="currentColor"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8 15l2.5 2.5L16 13"/>',
      credits: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 8h3M13 8h4M7 12h3M13 12h4M7 16h3M13 16h4"/>',
      film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16M16.5 4v16M3 9h4.5M3 15h4.5M16.5 9H21M16.5 15H21"/>',
      scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>',
      recordings: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13.5" r="2.5" fill="currentColor"/>',
      heat: '<path d="M10 4a2 2 0 0 1 4 0v10.5a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>',
      chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="10" y="10" width="4" height="4"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
      people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6"/><path d="M16 4.5a3 3 0 0 1 0 6M18 14.4c1.9.8 3 2.8 3 5.6"/>',
      system: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
      warning: '<path d="M12 3.5L22 20.5H2z"/><path d="M12 10v5M12 17.6v.1"/>',
      menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
      search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
      // In the search's list: somewhere to go, a part of the guide, a question for the assistant.
      go: '<path d="M5 12h13M13 6l6 6-6 6"/>',
      guide: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M9 9h6M9 13h6"/>',
      ask: '<path d="M4 5h16v11H9l-5 4z"/><path d="M10 9a2 2 0 1 1 3 1.7c-.6.4-1 .8-1 1.5M12 14.2v.1"/>',
      broadcast: '<circle cx="12" cy="12" r="2"/><path d="M8.5 15.5a5 5 0 0 1 0-7M15.5 8.5a5 5 0 0 1 0 7M5.6 18.4a9 9 0 0 1 0-12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
      power: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v3"/>',
      calibrate: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
      sound: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
      // The kinds of event: a note, a church, a microphone, a panel at a table, a stage's curtain, a pot on the heat.
      'mode-concert': '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
      'mode-worship': '<path d="M12 2v5M9.5 4.5h5"/><path d="M5 21V11l7-4 7 4v10z"/><path d="M10 21v-4a2 2 0 0 1 4 0v4"/>',
      'mode-podcast': '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
      'mode-panel': '<circle cx="6" cy="7" r="2.2"/><circle cx="12" cy="6" r="2.2"/><circle cx="18" cy="7" r="2.2"/><path d="M2 13h20M4 13v8M20 13v8M3.5 13c0-2 1-3 2.5-3s2.5 1 2.5 3M9.5 12c0-2 1-3 2.5-3s2.5 1 2.5 3M15.5 13c0-2 1-3 2.5-3s2.5 1 2.5 3"/>',
      'mode-theatre': '<path d="M3 3h18v3H3z"/><path d="M4 6c0 6 2 10 6 13M20 6c0 6-2 10-6 13"/><path d="M3 21h18"/>',
      'mode-cooking': '<path d="M4 11h16v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z"/><path d="M2 11h2M20 11h2"/><path d="M9 4c-1 1 1 2 0 4M13 4c-1 1 1 2 0 4"/>',
      logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
    };
    return `<svg class="icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name] || ''}</svg>`;
  },

  /** A row of tabs within a page: [[href, name]], the one at `current` marked. `pick`, when given, is called instead of
   * following the link, for tabs within the one main page. */
  tabs(container, items, current, pick) {
    container.replaceChildren(); container.classList.add('tabs');
    for (const [href, name] of items) {
      const link = document.createElement('a'); link.href = href; link.textContent = name;
      if (href === current) link.setAttribute('aria-current', 'page');
      if (pick && href.startsWith('#')) link.onclick = event => { if (event.metaKey || event.ctrlKey || event.shiftKey) return; event.preventDefault(); pick(href); };
      container.append(link);
    }
  },

  /** The page's messages (#result) in a bar at the foot of the window, where they are seen, with a way to put them away.
   * Pages write to it with `result.textContent = text`, as before; the bar sorts what it is given. An error (written with
   * concert.fail) stays until it is put away, and is not erased by the next success. A note is one line, and where it is
   * a raw answer from the manager (JSON), a line saying what it was with the whole of it behind a "details" control. */
  messages() {
    const said = document.querySelector('#result'); if (!said || said.dataset.bar) return;
    said.dataset.bar = 'yes'; document.body.classList.add('message-bar');
    const close = document.createElement('button'); close.type = 'button'; close.id = 'result-close'; close.textContent = '×'; close.setAttribute('aria-label', 'Put the message away'); close.hidden = true;
    said.after(close);
    const held = { error: '', note: '' }, own = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
    const summary = text => {
      if (!/^\s*[[{]/.test(text)) return null;
      let data; try { data = JSON.parse(text); } catch (error) { return null; }
      const found = ['did', 'message', 'summary', 'detail', 'state', 'status'].map(key => data?.[key]).find(v => typeof v === 'string' && v);
      return { line: found || (Array.isArray(data) ? `Done (${data.length} item${data.length === 1 ? '' : 's'})` : 'Done'), pretty: JSON.stringify(data, null, 2) };
    };
    const draw = () => {
      const parts = [];
      if (held.error) { const e = document.createElement('div'); e.className = 'said-error'; e.textContent = held.error; parts.push(e); }
      if (held.note) {
        const n = document.createElement('div'), sum = summary(held.note); n.className = 'said-note';
        if (sum) {
          const line = document.createElement('span'); line.textContent = sum.line;
          const more = document.createElement('details'); const label = document.createElement('summary'); label.textContent = 'details';
          const raw = document.createElement('pre'); raw.textContent = sum.pretty; more.append(label, raw); n.append(line, ' ', more);
        } else n.textContent = held.note;
        parts.push(n);
      }
      own.set.call(said, ''); said.append(...parts); close.hidden = !parts.length;
    };
    // Written to by the pages: an error is held, a note replaces the last note, an empty write clears the note only.
    said.put = (text, kind) => {
      const was = `${held.error}\u0000${held.note}`;
      if (kind === 'error') held.error = text; else held.note = text;
      if (`${held.error}\u0000${held.note}` !== was) draw();
    };
    Object.defineProperty(said, 'textContent', { configurable: true, get: () => [held.error, held.note].filter(Boolean).join('\n'), set: text => said.put(String(text ?? ''), 'note') });
    close.onclick = () => { held.error = held.note = ''; draw(); };
    draw();
  },
};

// A click is a press and a release on the same element. Every page redraws from fresh state every second or two, and a
// redraw between the press and the release replaced the button pressed with a new one, so the browser dropped the
// click and it took a second try ("I always have to double click", 2026-10-24). When the button pressed is gone by the
// release, the click goes to the one now in its place with the same words: what the person meant to press.
(() => {
  const PRESSABLE = 'button, summary, [role=button]';
  let pressed = null;
  document.addEventListener('pointerdown', event => {
    const target = event.button === 0 && event.isPrimary ? event.target.closest?.(PRESSABLE) : null;
    pressed = target ? { element: target, words: target.textContent.trim(), x: event.clientX, y: event.clientY } : null;
  }, true);
  document.addEventListener('pointercancel', () => { pressed = null; }, true);
  document.addEventListener('pointerup', event => {
    const was = pressed; pressed = null;
    if (!was || was.element.isConnected || Math.hypot(event.clientX - was.x, event.clientY - was.y) > 12) return;
    const now = document.elementFromPoint(event.clientX, event.clientY)?.closest?.(PRESSABLE);
    if (!now || now === was.element || now.disabled || now.textContent.trim() !== was.words) return;
    setTimeout(() => now.click(), 0);           // after the browser's own click, which had no button to go to
  }, true);
})();

// Administering from the camera network (twofactor.py). Every page's login, and every request an administrator sends,
// goes through fetch, so it is answered here, once, for all of them: the login asks for the authenticator code (and
// offers to trust this device, so it is not asked for again for a while), and a request the manager answers
// {"confirm": true} (rights resting unused, or a change to accounts or the network) asks for the password again and is
// sent once more. Cancelled, the page is told so in words, as for any refusal.
(() => {
  const plain = window.fetch.bind(window);
  const detailOf = async response => { try { return (await response.clone().json()).detail; } catch (error) { return null; } };
  const told = (status, detail) => new Response(JSON.stringify({ detail }), { status, headers: { 'Content-Type': 'application/json' } });
  const csrfOf = init => new Headers(init.headers || {}).get('x-csrf-token') || window.concert.session?.csrf || '';
  let confirming = null;          // one password dialog however many requests are waiting for it
  let declined = 0;               // when it was last cancelled: the pages' polls do not ask again straight away
  const askPassword = (message, csrf) => confirming || (confirming = (async () => {
    try {
      for (let said = message; ;) {
        const answer = await window.concert.ask({ title: 'Your password, again', text: said, fields: [{ name: 'password', label: 'Password', type: 'password', current: true }], ok: 'Go on' });
        if (!answer) { declined = Date.now(); return false; }
        const response = await plain('/api/login/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify({ password: answer.password }) });
        if (response.ok) return true;
        const detail = await detailOf(response);
        said = typeof detail === 'string' ? detail : 'That password is not right.';
        if (response.status === 429) { window.concert.say?.(said, 'error'); return false; }
      }
    } finally { confirming = null; }
  })());
  window.fetch = async (input, init = {}) => {
    const response = await plain(input, init);
    if (![401, 403].includes(response.status)) return response;
    const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname;
    const detail = await detailOf(response);
    if (!detail || typeof detail !== 'object') return response;
    if (detail.code_needed && path === '/api/login' && typeof init.body === 'string') {
      const answer = await window.concert.ask({
        title: detail.wrong ? 'That code is not right' : 'Authenticator code', text: detail.message,
        fields: [{ name: 'code', label: 'Code', type: 'code' }, { name: 'trust', label: 'Trust this device for 30 days: ask only for the password here', type: 'checkbox' }], ok: 'Log in' });
      if (!answer) return told(response.status, 'Logging in as an administrator from the network needs the code from your authenticator app.');
      return window.fetch(input, { ...init, body: JSON.stringify({ ...JSON.parse(init.body), code: answer.code, trust: answer.trust }) });
    }
    if (detail.confirm) {
      const reading = !init.method || init.method === 'GET';
      if ((reading && Date.now() - declined < 120000) || !await askPassword(detail.message, csrfOf(init))) return told(response.status, detail.message);
      const { signal, ...rest } = init;            // the first try's time limit ran while the password was typed
      return plain(input, rest);
    }
    return told(response.status, detail.message || `HTTP ${response.status}`);
  };
})();
