'use strict';
// Adding a network camera: a camera that is not a phone (netcams.py). The page asks its name, its slot and how its
// picture comes. Over SRT, the first choice, it says what the camera is to call and OBS is never asked. Over NDI it asks
// for the NDI source, offering those found (by OBS's plugin, or announced on the network). The manager says whether NDI
// is offered at all (ndi_offered, netcams.py): when it is not, nothing of NDI is shown.
const result = document.querySelector('#result'), trouble = document.querySelector('#trouble'), plugin = document.querySelector('#plugin');
const nameBox = document.querySelector('#camera-name'), slotBox = document.querySelector('#camera-slot'), ndiBox = document.querySelector('#ndi-name');
const controlBox = document.querySelector('#control-address');
let csrf = '', latest = null, asking = 0;
const overNdi = () => document.querySelector('input[name=route]:checked').value === 'ndi';
function node(tag, text, name) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (name) e.className = name; return e; }
async function api(path, body) {
  const r = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || `Request failed (${r.status})`);
  return data;
}

function draw() {
  const said = latest;
  if (!said.ndi_offered) document.querySelector('input[name=route][value=srt]').checked = true;
  const ndi = overNdi();
  document.querySelector('#way').hidden = !said.ndi_offered;
  for (const words of document.querySelectorAll('.ndi-words')) words.hidden = !said.ndi_offered;
  for (const id of ['#srt', '#guide-srt']) document.querySelector(id).hidden = ndi;
  for (const id of ['#ndi', '#guide-ndi']) document.querySelector(id).hidden = !ndi;
  ndiBox.required = ndi;               // a hidden box that must be filled in would stop the form
  // The slot: kept as chosen while the list is redrawn.
  const chosen = slotBox.value;
  slotBox.replaceChildren(...said.free_slots.map(slot => { const option = node('option', `Slot ${slot}`); option.value = slot; return option; }));
  if (said.free_slots.map(String).includes(chosen)) slotBox.value = chosen;
  document.querySelector('#slot-note').textContent = said.free_slots.length ? 'Its place among the cameras; any free one will do.'
    : `Every one of the ${said.camera_capacity} camera slots is taken: raise the camera slots on the System page, or remove a camera.`;
  document.querySelector('#add button.go').disabled = !said.free_slots.length || (!ndi && !said.relay);
  if (ndi) drawNdi(said); else drawSrt(said);
  const have = document.querySelector('#have'), list = document.querySelector('#have-list');
  have.hidden = !said.cameras.length;
  list.replaceChildren(...said.cameras.map(c => node('li', `${c.name} · slot ${c.slot} · ${c.route === 'srt' ? `SRT, port ${c.srt_port}` : `NDI, ${c.ndi_name}`}`)));
}

// What the camera is to call: the port goes by the slot chosen.
function drawSrt(said) {
  document.querySelector('#relay-off').hidden = said.relay;
  document.querySelector('#relay-why').textContent = said.relay_off || '';
  document.querySelector('#srt-call').hidden = !said.relay;
  document.querySelector('#srt-address').textContent = said.addresses.join(' or ');
  document.querySelector('#srt-port').textContent = said.srt_ports[slotBox.value] || '–';
  document.querySelector('#srt-latency').textContent = `${said.srt_latency_ms} ms`;
}

function drawNdi(said) {
  // Whether OBS can take NDI at all: said plainly, and never in the way of adding the camera.
  plugin.hidden = false;
  plugin.className = said.plugin ? 'activity done' : 'recording-warning';
  plugin.textContent = said.obs_problem ? `OBS could not be asked (${said.obs_problem}). The camera can be added now; its source is made once OBS is running.`
    : said.plugin ? 'OBS has the NDI plugin.' : `${said.requirement}. The camera can be added now; it stays not ready until then.`;
  // The sources found, to choose from; typing the name always works.
  const found = document.querySelector('#found'); found.replaceChildren();
  if (said.sources.length) {
    found.append(node('p', said.found_by === 'obs' ? 'NDI sources OBS sees now:' : 'NDI sources announcing themselves on this network now:'));
    const list = node('ul');
    for (const source of said.sources) {
      const line = node('li'), pick = node('button', source.name); pick.type = 'button'; pick.disabled = source.taken;
      pick.onclick = () => { ndiBox.value = source.name; if (!nameBox.value.trim()) nameBox.focus(); };
      line.append(pick); if (source.taken) line.append(node('small', ' already a camera here'));
      list.append(line);
    }
    found.append(list);
  } else found.append(node('p', 'No NDI source was found on this network just now. Check the camera is on and has NDI switched on, or type its name below.'));
}

// OBS and the network are asked for NDI sources only while NDI is chosen. An answer overtaken by a later question, such
// as one asked before the choice was changed, is dropped.
async function refresh() {
  const mine = ++asking;
  try { const said = await api(`/api/network-cameras?ndi=${overNdi()}`); if (mine === asking) { latest = said; draw(); } }
  catch (error) { if (mine === asking) concert.fail(error); }
}
slotBox.onchange = () => { if (latest) draw(); };
for (const choice of document.querySelectorAll('input[name=route]')) choice.onchange = () => {
  if (latest) draw();
  if (overNdi()) { plugin.hidden = true; document.querySelector('#found').replaceChildren(node('p', 'Looking for NDI sources…')); }
  refresh();
};

document.querySelector('#add').onsubmit = async e => {
  e.preventDefault();
  const ndi = overNdi();
  try {
    const done = await api('/api/network-cameras', { name: nameBox.value, slot: Number(slotBox.value), ...(ndi ? { route: 'ndi', ndi_name: ndiBox.value } : { route: 'srt', control_address: controlBox.value.trim() }) });
    result.textContent = ndi ? `${done.name} is added in slot ${done.slot}. Press “Refresh OBS scenes” on the Live page to make its source and scenes in OBS.`
      : `${done.name} is added in slot ${done.slot}, and the relay listens for it on port ${done.srt_port}. ${done.has_control ? 'Now press “Send it to the relay” on its card (Cameras page, Picture & stream)' : `Now set the camera’s SRT to call ${latest.addresses.join(' or ')}, port ${done.srt_port}`}.`;
    nameBox.value = ''; ndiBox.value = ''; controlBox.value = '';
  } catch (error) { concert.fail(error); }
  refresh();
};

async function enter(session) {
  csrf = session.csrf; window.concert.session = session; window.concert.nav(session.role);
  document.querySelector('#password').value = ''; document.querySelector('#login').hidden = true; document.querySelector('#setup').hidden = false;
  if (session.role !== 'admin') { trouble.hidden = false; trouble.textContent = 'Cameras are added by an administrator.'; document.querySelector('#add').hidden = true; return; }
  await refresh();
  setInterval(() => { if (!document.hidden && (document.activeElement?.tagName !== 'INPUT' || document.activeElement.type === 'radio')) refresh(); }, 5000);
}
document.querySelector('#login').onsubmit = async e => {
  e.preventDefault();
  try { await enter(await api('/api/login', { name: document.querySelector('#username').value, password: document.querySelector('#password').value })); }
  catch (error) { concert.fail(error); }
};
window.concert.resume().then(session => { if (session) enter(session); });
