'use strict';
// AI assistance (camera_manager/ai.py): how much AI helps the director, and setting a level up. Drawn on the Director page
// (#ai-setup), where an administrator opening an AI page for the first time is asked to choose, and under System › This
// PC (#ai-system), where the level can be changed at any time. Each step either has a button, for what the manager can
// do by itself, or the command to run, for what needs an administrator's password. Administrators only.
(() => {
  const NOT_NOW = 'mcvsaid-ai-not-now';
  let state = null, failed = null, loadedAt = 0;
  let offered = false;   // the Director page's fold opened by itself, once
  const folds = { director: true };  // the Director page's steps are in a fold of the page already
  // which folds are open, kept across redraws (the panel is rebuilt every few seconds)
  // Long absolute paths are shown short: the home folder as ~, any other long path as its last two parts. Only what is displayed; commands and buttons use the full text.
  const shorten = text => String(text ?? '').replace(/\/(?:Users|home)\/[^/\s'"]+/g, '~')
    .replace(/\/[^/\s'"]+(?:\/[^/\s'"]+){3,}/g, path => '…/' + path.split('/').slice(-2).join('/'));
  const fold = (key, summary) => {
    const box = el('details'); box.open = !!folds[key]; box.dataset.fold = key;
    box.append(el('summary', summary)); box.addEventListener('toggle', () => { folds[key] = box.open; });
    return box;
  };
  const remembered = () => { try { return localStorage.getItem(NOT_NOW) === '1'; } catch (error) { return false; } };
  const remember = on => { try { if (on) localStorage.setItem(NOT_NOW, '1'); else localStorage.removeItem(NOT_NOW); } catch (error) { /* private window */ } };
  const el = (tag, text, className) => { const made = document.createElement(tag); if (text != null) made.textContent = text; if (className) made.className = className; return made; };

  async function send(body) {
    try { state = await api('/api/ai', { method: 'POST', body: JSON.stringify(body) }); failed = null; }
    catch (error) { failed = error.message; }
    loadedAt = Date.now(); draw(true);
  }

  function levels(container, current) {
    const list = el('div', null, 'ai-levels');
    for (const level of state.tiers) {
      const fits = state.hardware.fits[level.id] || { ok: true, why: '' };
      const card = el('article', null, `ai-level${level.id === current ? ' chosen' : ''}`);
      card.append(el('h3', level.name + (level.id === current ? ' (in use)' : '')), el('p', level.about));
      card.append(el('small', (fits.ok ? '✓ This computer: ' : '⚠ This computer: ') + fits.why, fits.ok ? '' : 'warn'));
      if (level.id !== current) {
        const choose = el('button', level.id === 'none' ? 'Use No AI' : `Set up ${level.name}`);
        choose.onclick = async () => {
          if (level.id === 'none' && !await concert.sure('Switch AI assistance off? The model stops choosing shots and zooming; what is installed stays, ready for later.')) return;
          remember(false); send({ tier: level.id });
        };
        card.append(choose);
      }
      list.append(card);
    }
    container.append(list);
  }

  function steps(container) {
    const list = el('ol', null, 'ai-steps');
    for (const step of state.steps) {
      const item = el('li', null, step.done ? 'done' : step.job?.state === 'failed' ? 'failed' : step.job?.state === 'running' ? 'running' : 'todo');
      item.append(el('strong', `${step.done ? '✓' : '○'} ${step.title}`), el('span', ` — ${shorten(step.detail)}`));
      if (step.detail && shorten(step.detail) !== step.detail) item.lastChild.title = step.detail;
      if (step.job?.state === 'running') {
        const bar = el('progress'); if (step.job.progress != null) { bar.max = 1; bar.value = step.job.progress; }
        item.append(el('br'), bar, el('small', ` ${step.job.detail || 'working…'}`));
      } else if (step.job?.state === 'failed') item.append(el('br'), el('small', `Did not work: ${shorten(step.job.detail)}`, 'warn'));
      else if (step.job?.state === 'done' && !step.done) item.append(el('br'), el('small', shorten(step.job.detail)));
      if (!step.done && step.command) {
        const box = el('div', null, 'ai-command');
        box.append(el('small', step.admin ? 'Needs an administrator: run this in Terminal, and type the password it asks for there (it is never typed here):' : 'Run this in Terminal:'));
        const code = el('code', shorten(step.command)), copy = el('button', 'Copy');
        copy.onclick = async () => { try { await navigator.clipboard.writeText(step.command); copy.textContent = 'Copied'; } catch (error) { copy.textContent = 'Select and copy'; } };
        if (code.textContent !== step.command) code.title = step.command;
        box.append(el('br'), code, copy); item.append(box);
      }
      if (!step.done && step.link) { const go = el('a', 'Open the People page'); go.href = step.link; go.className = 'button'; item.append(el('br'), go); }
      if (!step.done && step.action && step.job?.state !== 'running') {
        const run = el('button', step.action); run.onclick = () => send({ run: step.id }); item.append(el('br'), run);
      }
      list.append(item);
    }
    container.append(list);
  }

  // The model this computer runs for the director (ai.py MODELS, the setting ai_model): the chosen one, and the other
  // with what is known of it. One that is not here yet is downloaded first; choosing restarts a running model.
  function models(container) {
    const offered = state.models || [];
    if (offered.length < 2 || !state.steps.some(s => s.id === 'model')) return;
    const chosen = offered.find(m => m.chosen) || offered[0];
    const box = fold('models', `The model on this computer: ${chosen.name}`);
    const list = el('div', null, 'ai-levels');
    for (const model of offered) {
      const card = el('article', null, `ai-level${model.chosen ? ' chosen' : ''}`);
      card.append(el('h3', model.name + (model.chosen ? ' (chosen)' : '')), el('p', model.about));
      const job = model.job;
      if (model.chosen) { /* its download and its service are the steps above */ }
      else if (job?.state === 'running') {
        const bar = el('progress'); if (job.progress != null) { bar.max = 1; bar.value = job.progress; }
        card.append(bar, el('small', ` ${job.detail || 'downloading…'}`));
      } else if (model.here) {
        card.append(el('small', '✓ Its files are on this computer. '));
        const use = el('button', `Use ${model.name}`);
        use.onclick = async () => {
          if (!await concert.sure(`Have this computer run ${model.name} for the director? If the model is running it restarts with ${model.name}: up to 90 s without the model, in which the rules choose the shots.`, { ok: `Use ${model.name}` })) return;
          send({ model: model.id });
        };
        card.append(use);
      } else {
        if (job?.state === 'failed') card.append(el('small', `Did not work: ${shorten(job.detail)} `, 'warn'));
        const fetch = el('button', `Download (about ${model.gigabytes} GB)`); fetch.onclick = () => send({ run: `model:${model.id}` });
        card.append(el('small', 'Not on this computer yet. '), fetch);
      }
      list.append(card);
    }
    box.append(list); container.append(box);
  }

  function panel(container, where) {
    container.replaceChildren(); if (where !== 'director') container.append(el('h2', 'AI assistance'));      // on the Director page its fold is headed
    if (where === 'director') {
      const done = state?.steps?.filter(s => s.done).length, failing = state?.steps?.some(s => !s.done && s.job?.state === 'failed');
      foldSaid('#ai-fold', failed || (!state ? '' : state.tier === 'none' ? 'No AI' : `${state.name}: ${state.ready ? 'set up and in use' : `${done} of ${state.steps.length} steps done`}${failing ? ' · a step did not work' : ''}`), !!failed || !!failing);
      // The first time, the question how much AI should help is asked without being looked for.
      if (state && !offered && !state.chosen && state.tier === 'none' && !remembered()) { offered = true; document.querySelector('#ai-fold').open = true; }
    }
    if (failed) container.append(el('p', failed, 'warn'));
    if (!state) { container.append(el('p', 'Looking at what this computer has…')); return; }
    const current = state.tier;
    const firstTime = !state.chosen && current === 'none';
    const quiet = where === 'director' && current === 'none' && remembered();
    if (quiet) {
      const line = el('p', 'No AI: shots are chosen by hand, on the Live page or by timed rotation. ');
      const open = el('button', 'Set up AI assistance…'); open.onclick = () => { remember(false); draw(); };
      line.append(open); container.append(line); return;
    }
    if (current === 'none') {
      container.append(el('p', firstTime ? 'How much should AI help direct the show? This installation starts with No AI, which runs on any computer. Standard and Plus add a vision model on this computer; choose one to see what setting it up takes here.'
                                         : 'AI assistance is off. Choose a level to see what setting it up takes on this computer.'));
      levels(container, current);
      if (where === 'director') { const later = el('button', 'Not now'); later.onclick = () => { remember(true); draw(); }; container.append(later); }
      return;
    }
    const done = state.steps.filter(s => s.done).length, total = state.steps.length;
    const failedSteps = state.steps.filter(s => !s.done && s.job?.state === 'failed').length;
    const runningSteps = state.steps.filter(s => s.job?.state === 'running').length;
    if (where === 'director') {
      // One line; the steps and the other levels sit in a fold, closed until opened.
      const line = el('p', null, 'ai-summary');
      line.append(el('span', state.ready ? `${state.name} is set up and in use.` : `${state.name}: ${done} of ${total} steps done.`));
      if (failedSteps) { const bad = el('strong', ` ${failedSteps === 1 ? 'A step' : failedSteps + ' steps'} did not work.`); bad.style.color = 'var(--warn, #a15c00)'; line.append(bad); }
      else if (runningSteps) line.append(el('span', ' Working…'));
      container.append(line);
      const more = fold('director', state.ready ? 'The set-up, and other levels' : `The ${total} set-up steps, and other levels`);
      if (!state.ready) {
        const go = el('button', failedSteps ? 'Show what did not work' : 'Continue set-up');
        go.onclick = () => {
          more.open = true; folds.director = true;
          const next = more.querySelector('li.failed, li.running, li.todo');
          if (next) { next.scrollIntoView({ block: 'center' }); next.querySelector('button, a')?.focus(); }
        };
        line.append(' ', go);
      }
      steps(more); models(more); levels(more, current); container.append(more);
    } else {
      container.append(el('p', state.ready ? `${state.name} is set up and in use.` : `${state.name}: ${done} of ${total} steps done.`));
      steps(container); models(container); const other = fold('system-levels', 'Other levels'); levels(other, current); container.append(other);
    }
  }

  function draw(force = false) {
    // A button just pressed keeps the focus: after an action the panel is redrawn anyway; otherwise not while in use.
    if (force && document.activeElement?.closest?.('.ai-setup')) document.activeElement.blur();
    const director = document.querySelector('#ai-setup'), system = document.querySelector('#ai-system');
    const admin = (window.concert?.session?.role || 'admin') === 'admin';
    for (const [container, where] of [[director, 'director'], [system, 'system']]) {
      if (!container) continue;
      if (!admin) { container.replaceChildren(); continue; }
      if (!container.hidden && (force || !container.contains(document.activeElement))) panel(container, where);
    }
  }

  async function load() {
    const visible = ['#ai-setup', '#ai-system'].some(id => { const c = document.querySelector(id); return c && !c.hidden; });
    if (!visible || typeof csrf === 'undefined' || !csrf || (window.concert?.session?.role || 'admin') !== 'admin') return;
    const running = state?.steps?.some(s => s.job?.state === 'running') || state?.models?.some(m => m.job?.state === 'running');
    if (state && Date.now() - loadedAt < (running ? 2000 : 15000)) { draw(); return; }
    try { state = await api('/api/ai'); failed = null; } catch (error) { failed = error.message; }
    loadedAt = Date.now(); draw();
  }
  setInterval(load, 1000);
})();
