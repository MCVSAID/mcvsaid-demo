'use strict';
// Choosing a folder (or a video) of the manager's computer by looking, as in any program: drives and folders at the left, what is
// in the one that is open at the right. Used wherever the dashboard needs one, so nobody copies an address. Uses app.js's
// api(), node(); nav.js's concert.
(() => {
  const button = (text, act, name) => { const b = node('button', text); b.type = 'button'; b.onclick = act; if (name) b.className = name; return b; };
  const some = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const icon = kind => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = { drive: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 12h5M17 12h.01"/>', folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z"/>' }[kind]; return s; };

  /** What is in a folder, in words: "3 cameras (Drums, Left, Wide), 2 sound recordings"; '' when there is nothing of the kind. */
  concert.holdsText = h => !h ? '' : [h.cameras.length ? `${some(h.cameras.length, 'camera')} (${h.cameras.slice(0, 4).join(', ')}${h.cameras.length > 4 ? ', …' : ''})` : h.videos ? some(h.videos, 'video') : '', h.sounds ? some(h.sounds, 'sound recording') : ''].filter(Boolean).join(' and ');

  /** Asks for a folder, or a video with files: true. {title, text, start, ok, footage}: footage says of each folder whether a show is in
   *  it. Answers {path, holds}, or null. */
  concert.browse = ({ title, text = '', start = null, ok = 'Choose this folder', files = false, footage = false }) => new Promise(resolve => {
    const from = document.activeElement, dialog = document.createElement('dialog'); dialog.className = 'ask folders'; dialog.setAttribute('aria-label', title);
    const left = node('nav', ''), way = node('p', ''), list = node('div', ''), said = node('p', ''), row = node('p', ''); left.className = 'folders-places'; way.className = 'folders-way'; list.className = 'folders-list'; said.className = 'folders-said'; said.setAttribute('role', 'status'); row.className = 'folders-row'; left.setAttribute('aria-label', 'Drives and folders');
    let here = null, chosen = null, asked = 0;
    const fresh = button('New folder', async () => {
      const got = await concert.ask({ title: 'New folder', fields: [{ name: 'name', label: 'Name' }], ok: 'Make it' }); if (!got || !here) return;
      try { open((await api('/api/folders', { method: 'POST', body: JSON.stringify({ path: here.path, name: got.name }) })).path); } catch (error) { said.textContent = error.message; }
    });
    const choose = button(ok, () => finish(files ? chosen && { path: chosen } : here?.path && { path: here.path, holds: here.holds }), 'primary');
    row.append(files ? '' : fresh, button('Cancel', () => finish(null)), choose);
    const main = node('div', ''); main.className = 'folders-main'; main.append(way, list); const both = node('div', ''); both.className = 'folders-both'; both.append(left, main);
    dialog.append(node('h3', title)); if (text) dialog.append(node('p', text)); dialog.append(both, said, row); document.body.append(dialog);
    let answer = null; function finish(what) { answer = what || null; dialog.close(); }
    dialog.addEventListener('close', () => { dialog.remove(); from?.focus?.(); resolve(answer); });
    function draw() {
      left.replaceChildren(...here.places.map(p => { const b = button('', () => open(p.path)); b.append(icon(p.kind), node('span', p.name)); b.setAttribute('aria-current', String(!!here.path && here.way[0]?.path === p.path)); return b; }));
      way.replaceChildren(...here.way.flatMap((p, n) => [...(n ? [node('span', '›')] : []), n === here.way.length - 1 ? node('strong', p.name) : button(p.name, () => open(p.path))]));
      const rows = [...here.folders.map(f => { const b = button('', () => open(f.path)); b.append(icon('folder'), node('span', f.name), node('small', '›')); return b; }),
        ...here.files.map(f => { const b = button('', () => { chosen = f.path; for (const o of list.querySelectorAll('[aria-pressed]')) o.setAttribute('aria-pressed', String(o === b)); state(); }); b.ondblclick = () => finish({ path: f.path }); b.setAttribute('aria-pressed', 'false'); b.append(icon('video'), node('span', f.name)); return b; })];
      list.replaceChildren(...rows); if (!rows.length) list.append(node('p', here.path ? files ? 'No videos or folders in here.' : 'No folders in here.' : 'Choose a drive or a folder at the left.')); list.scrollTop = 0; state();
    }
    function state() {
      const what = concert.holdsText(here.holds), show = here.holds?.cameras.length && here.holds.sounds; fresh.disabled = !here.path; choose.disabled = files ? !chosen : !here.path || footage && (!here.holds?.videos || !here.holds.cameras.length && here.holds.shows.length > 0);
      said.classList.toggle('good', !!(footage && show)); said.textContent = files ? chosen ? chosen.split('/').at(-1) : 'Press the video.' : !here.path ? '' : footage ? here.holds?.shows.length && !here.holds.cameras.length ? `${some(here.holds.shows.length, 'show')} in here (${here.holds.shows.slice(0, 4).join(' · ')}): open the one you want.` : show ? `This looks like a show: ${what}.` : here.holds?.videos ? `In here: ${what}. ${here.holds.sounds ? 'Each camera needs a folder of its own.' : 'The soundboard’s recording should be in here too.'}` : 'No video in here: open the folder that has the cameras’ folders in it.' : what ? `In here: ${what}.` : '';
    }
    async function open(path) {
      const mine = ++asked; said.textContent = 'Looking…'; said.classList.remove('good'); choose.disabled = true;
      try { const got = await api(`/api/folders?${new URLSearchParams({ ...(path ? { path } : {}), ...(files ? { files: 'true' } : {}) })}`); if (mine !== asked) return; here = got; chosen = null; draw(); }
      catch (error) { if (mine !== asked) return; if (!here && path) { open(null); return; } if (here) state(); said.textContent = error.message; }
    }
    dialog.showModal(); open(start);
  });
})();
