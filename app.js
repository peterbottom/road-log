'use strict';
const TRIPS = ["To Brett's", "Home from Brett's", "Town trip with Brett", "Errand for Brett", "Fuel/service", "Another client", "Other"];
const VEHICLES = ['Car', 'SUV', 'Ute', 'Van', 'Motorbike'];
const HAZARDS = ['Corrugations', 'Potholes', 'Washouts', 'Mud', 'Dust', 'Fallen trees', 'Water over road', 'Stock on road', 'Recently graded'];
const RATINGS = ['1 Very bad', '2 Bad', '3 Fair', '4 Good', '5 Very good'];
const WEATHER = ['Clear', 'Cloudy', 'Rain', 'Heavy rain', 'Fog', 'Smoke', 'Strong wind', 'Frost'];
const LIGHT = ['Dawn', 'Daylight', 'Dusk', 'Night'];
const GLARE = ['None', 'Some', 'Severe'];
const WILD = ['Kangaroo/wallaby', 'Wombat', 'Deer', 'Pig', 'Emu', 'Fox', 'Echidna', 'Snake', 'Turtle', 'Lizard', 'Bird'];
const LIVESTOCK = ['Cattle', 'Sheep', 'Goat', 'Horse', 'Dog'];
const ANIMALS = [...WILD, ...LIVESTOCK, 'Other'];
const ROCKS = ['None', 'Under 10%', '10-25%', '25-50%', 'Over 50%'];
const ROCK_SIZE = ['Gravel', 'Fist-size', 'Football-size', 'Boulder'];
const SWERVES = ['Big potholes/washouts', 'Fallen branches', 'Dead animals', 'Other debris', 'Other'];
const PEOPLE = ['Pedestrians', 'Cyclists'];
const SLOW = ['No', 'Slowed right down', 'Had to stop'];
const TRAFFIC = ['Small vehicles', 'Trucks/buses', 'Motorbikes', 'Farm machinery'];
const INCIDENTS = ['Tyre blowout', 'Hit rock/debris', 'Near miss: pedestrian/cyclist', 'Near miss (not wildlife)', 'Rollover', 'Windscreen chip/crack', 'Breakdown', 'Bogged', 'Vehicle damage', 'Other'];
const SURFACES = ['Dirt', 'Sealed'];
const SHIFT = ['No effect', 'Late', 'Missed'];

let view = 'log', form = null, people = [];
const prefsKey = () => 'prefs_' + session.user.id, draftKey = () => 'draft_' + session.user.id;
const isAdmin = () => session.user.role === 'admin';

function newTrip() {
  const p = store.get(prefsKey(), {});
  const last = p.trip;
  const trip = last === TRIPS[0] ? TRIPS[1] : TRIPS[0];
  return {id: uuid(), photos: [], data: {
    kind: 'trip', trip, date: today(), start: '', end: '', vehicle: p.vehicle || 'Car',
    kmMode: p.kmMode || 'preset', km: session.user.leg_km, dirtKm: session.user.dirt_km, odoStart: p.odoEnd || '', odoEnd: '',
    rating: p.rating || null, hazards: p.hazards || [], weather: '', light: '', glare: '',
    errand: false, errandWhere: '', rocks: '', rockSize: '', rockWhere: '', swerves: {}, people: {}, peopleSlow: '',
    seen: {}, events: [], traffic: {}, incidents: [], notes: ''
  }};
}
const newPast = () => ({id: uuid(), photos: [], data: {kind: 'past', date: '', dateApprox: false, who: '', incidents: [blankIncident()], notes: ''}});
const blankIncident = () => ({type: '', surface: 'Dirt', cost: '', lost: '', shift: 'No effect', note: ''});
const blankEvent = () => ({type: 'Near miss', animal: '', surface: 'Dirt', damage: '', reported: '', note: ''});

// Old drafts and entries lack the newer fields.
function normalize(f) {
  const d = f.data;
  d.swerves ||= {}; d.people ||= {}; d.seen ||= {}; d.traffic ||= {}; d.events ||= []; d.incidents ||= []; d.hazards ||= [];
  d.errand ??= false; d.errandWhere ??= ''; d.rocks ??= ''; d.rockSize ??= ''; d.rockWhere ??= ''; d.peopleSlow ??= '';
  return f;
}
// True when a trip has anything at all to report.
const hasReport = d => !!(sum(d.seen) || (d.events || []).length || sum(d.traffic) || (d.incidents || []).length ||
  sum(d.swerves) || sum(d.people) || (d.rocks && d.rocks !== 'None') || (d.peopleSlow && d.peopleSlow !== 'No'));
function keepDraft() { if (form && !form.editing) store.set(draftKey(), form); }

// ---------- small builders ----------
const chips = (path, options, value, multi) => `<div class="chips" data-chips="${path}" ${multi ? 'data-multi' : ''}>` +
  options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<button type="button" data-v="${esc(v)}" aria-pressed="${multi ? (value || []).includes(v) : value === v}">${esc(t)}</button>`; }).join('') + '</div>';
const field = (label, path, value, attrs = '') => `<div><label>${label}</label><input data-f="${path}" value="${esc(value)}" aria-label="${label}" ${attrs}></div>`;
const select = (path, options, value, label) => `<div><label>${label}</label><select data-f="${path}" aria-label="${label}">` +
  options.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`; }).join('') + '</select></div>';
const stepper = (path, n, label) => `<span class="step"><button type="button" data-step="${path}" data-by="-1" aria-label="less ${label}">−</button><output>${n || 0}</output><button type="button" data-step="${path}" data-by="1" aria-label="more ${label}">+</button></span>`;
const section = (key, title, count, body) => `<details class="card" data-sec="${key}" ${form.open?.[key] ? 'open' : ''}><summary>${title}${count ? ` (${count})` : ''}</summary>${body}</details>`;
const sum = o => Object.values(o || {}).reduce((a, b) => a + (typeof b === 'object' ? sum(b) : +b || 0), 0);

function incidentHTML(list) {
  return list.map((x, i) => `<div class="sub"><label>Incident ${i + 1}</label>${chips(`incidents.${i}.type`, INCIDENTS, x.type)}
    <label>Where</label>${chips(`incidents.${i}.surface`, SURFACES, x.surface)}
    <div class="row">${field('Cost $ (if any)', `incidents.${i}.cost`, x.cost, 'type="number" inputmode="decimal" min="0"')}${field('Time lost (minutes)', `incidents.${i}.lost`, x.lost, 'type="number" inputmode="numeric" min="0"')}</div>
    <label>Effect on shift</label>${chips(`incidents.${i}.shift`, SHIFT, x.shift)}
    ${field('What happened', `incidents.${i}.note`, x.note)}
    <button type="button" class="danger wide" data-act="drop" data-list="incidents" data-i="${i}">Remove incident</button></div>`).join('') +
    '<button type="button" class="wide" data-act="addIncident">+ Add an incident</button>';
}
function photoHTML() {
  const saved = (form.saved || []).length;
  return `${saved ? `<p class="mute">${saved} photo(s) already uploaded. <button type="button" data-act="viewPhotos">View</button></p><div class="thumbs" id="savedThumbs"></div>` : ''}
    <div class="thumbs">${form.photos.map((p, i) => `<figure><img alt="photo ${i + 1}" data-photo="${p}"><button type="button" data-act="dropPhoto" data-i="${i}">Remove</button></figure>`).join('')}</div>
    <label>Take or choose a photo (up to 6)</label><input type="file" id="photo" accept="image/*" multiple>`;
}
function whoHTML() {
  if (!isAdmin() || !people.length) return '';
  const d = form.data;
  return select('user_id', people.filter(p => p.active || p.id === d.user_id).map(p => [p.id, p.name]), d.user_id || session.user.id, 'Who is this entry for?');
}

// ---------- screens ----------
function tripForm() {
  const d = form.data, odo = d.kmMode === 'odo';
  const km = odo && d.odoStart !== '' && d.odoEnd !== '' ? Math.round((d.odoEnd - d.odoStart) * 10) / 10 : null;
  return `<p class="mute">Fill this in only when you're stopped.</p>
  ${form.editing ? `<div class="card"><b>Editing a saved entry.</b> The old version is kept. <button type="button" data-act="cancel">Cancel</button></div>` : ''}
  <div class="card">${whoHTML()}
    ${chips('trip', TRIPS, d.trip)}
    ${isCommute(d) ? `<div class="chips" style="margin-top:8px"><button type="button" data-act="toggleErrand" aria-pressed="${!!d.errand}">Errand on the way</button></div>
      ${d.errand ? field('Where (shop or place)', 'errandWhere', d.errandWhere, 'placeholder="e.g. Bunnings, chemist"') : ''}` : ''}
    ${field('Date', 'date', d.date, `type="date" max="${today()}"`)}
    <div class="row">${field('Start', 'start', d.start, 'type="time"')}<button type="button" class="auto primary" data-act="start">Start now</button></div>
    <div class="row">${field('Finish', 'end', d.end, 'type="time"')}<button type="button" class="auto primary" data-act="stop">Stop now</button></div>
    <label>Vehicle</label>${chips('vehicle', VEHICLES, d.vehicle)}
    <label>Kilometres from</label>${chips('kmMode', [['preset', 'Usual / typed distance'], ['odo', 'Odometer']], d.kmMode)}
    ${odo ? `<div class="row">${field('Odometer start', 'odoStart', d.odoStart, 'type="number" inputmode="decimal"')}${field('Odometer finish', 'odoEnd', d.odoEnd, 'type="number" inputmode="decimal"')}</div>
        <p class="mute">Trip: <b id="odoKm">${km ?? '–'}</b> km</p>` : field('Total km this leg', 'km', d.km, 'type="number" inputmode="decimal" min="0"')}
    ${field('Of which dirt road (km)', 'dirtKm', d.dirtKm, 'type="number" inputmode="decimal" min="0"')}
  </div>
  <div class="card"><h2>Road and conditions</h2>
    <label>Dirt road condition (carried over: check it)</label>${chips('rating', RATINGS, d.rating ? RATINGS[d.rating - 1] : '')}
    <label>Road problems (carried over: check them)</label>${chips('hazards', HAZARDS, d.hazards, true)}
    <label>Rocks to dodge on the dirt: roughly how much of it?</label>${chips('rocks', ROCKS, d.rocks)}
    ${d.rocks && d.rocks !== 'None' ? `<label>Worst rock size</label>${chips('rockSize', ROCK_SIZE, d.rockSize)}${field('Where on the road (optional)', 'rockWhere', d.rockWhere, 'placeholder="landmark or how far along"')}` : ''}
    <label>Weather</label>${chips('weather', WEATHER, d.weather)}
    <label>Light</label>${chips('light', LIGHT, d.light)}
    <label>Sun glare</label>${chips('glare', GLARE, d.glare)}
  </div>
  <button type="button" class="big" data-act="quick">Save: nothing to report</button>
  <p class="mute">Quiet trips matter too. They show how often problems happen.</p>
  ${section('wild', 'Animals', sum(d.seen) + d.events.length, `<h3>Seen (count)</h3>` +
    ANIMALS.map(a => `<div class="counter two"><span>${a}</span>${stepper(`seen|${a}`, d.seen[a], a)}</div>`).join('') +
    `<h3>Near misses and hits</h3><p class="mute">Record each one here, not under Incidents.</p>` +
    d.events.map((x, i) => `<div class="sub">${chips(`events.${i}.type`, ['Near miss', 'Hit'], x.type)}<label>Animal</label>${chips(`events.${i}.animal`, ANIMALS, x.animal)}
      <label>Where</label>${chips(`events.${i}.surface`, SURFACES, x.surface)}
      ${field('Vehicle damage', `events.${i}.damage`, x.damage, 'placeholder="none, bumper, ..."')}
      <label>Injured animal reported to wildlife rescue?</label>${chips(`events.${i}.reported`, ['Yes', 'No', 'Not needed'], x.reported)}
      ${field('Notes', `events.${i}.note`, x.note)}
      <button type="button" class="danger wide" data-act="drop" data-list="events" data-i="${i}">Remove</button></div>`).join('') +
    '<button type="button" class="wide" data-act="addEvent">+ Add a near miss or hit</button>')}
  ${section('people', 'Pedestrians and cyclists', sum(d.people), '<p class="mute">Anywhere on the journey, dirt or sealed.</p>' +
    PEOPLE.map(t => `<div class="sub"><b>${t}</b><div class="row"><div><label>On dirt</label>${stepper(`people|${t}|dirt`, d.people[t]?.dirt, t + ' on dirt')}</div><div><label>On sealed</label>${stepper(`people|${t}|sealed`, d.people[t]?.sealed, t + ' on sealed road')}</div></div></div>`).join('') +
    `<label>Did you have to slow right down or stop for them?</label>${chips('peopleSlow', SLOW, d.peopleSlow)}`)}
  ${section('swerve', 'Swerved around', sum(d.swerves), '<p class="mute">Count each time you had to steer around something (rocks are above).</p>' +
    SWERVES.map(a => `<div class="counter two"><span>${a}</span>${stepper(`swerves|${a}`, d.swerves[a], a)}</div>`).join(''))}
  ${section('traffic', 'Traffic on the dirt', sum(d.traffic), '<p class="mute">Same way = going your direction. Oncoming = coming towards you.</p>' +
    TRAFFIC.map(t => `<div class="sub"><b>${t}</b><div class="row"><div><label>Same way</label>${stepper(`traffic|${t}|same`, d.traffic[t]?.same, t + ' same way')}</div><div><label>Oncoming</label>${stepper(`traffic|${t}|oncoming`, d.traffic[t]?.oncoming, t + ' oncoming')}</div></div></div>`).join(''))}
  ${section('inc', 'Incidents', d.incidents.length, incidentHTML(d.incidents))}
  ${section('photos', 'Photos', form.photos.length + (form.saved || []).length, photoHTML())}
  <div class="card"><label>Notes</label><textarea data-f="notes" rows="3" aria-label="Notes">${esc(d.notes)}</textarea></div>
  <p class="err" id="formErr"></p>
  <button type="button" class="primary big" data-act="save">Save trip</button>
  ${form.editing ? '<button type="button" class="danger wide" data-act="delete">Delete this entry</button>' : '<button type="button" class="wide" data-act="clear">Clear form</button><button type="button" class="wide" data-act="past">Add a past event (before this app)</button>'}`;
}
function pastForm() {
  const d = form.data;
  return `<div class="card"><h2>Past event</h2><p class="mute">Marked in reports as recorded afterwards. Only enter what you know.</p>${whoHTML()}
    ${field('Date', 'date', d.date, `type="date" max="${today()}"`)}
    <label>Date is</label>${chips('dateApprox', ['Exact', 'Approximate'], d.dateApprox ? 'Approximate' : 'Exact')}
    ${field('Who was involved', 'who', d.who)}
    ${incidentHTML(d.incidents)}
    <label>Notes</label><textarea data-f="notes" rows="3" aria-label="Notes">${esc(d.notes)}</textarea></div>
  <div class="card"><h2>Photos</h2>${photoHTML()}</div>
  <p class="err" id="formErr"></p>
  <button type="button" class="primary big" data-act="save">Save past event</button>
  <button type="button" class="wide" data-act="cancel">Cancel</button>
  ${form.editing ? '<button type="button" class="danger wide" data-act="delete">Delete this entry</button>' : ''}`;
}

const isCommute = d => d.trip === TRIPS[0] || d.trip === TRIPS[1];
const kmOf = d => d.kind !== 'trip' ? 0 : d.kmMode === 'odo' ? Math.max(0, (+d.odoEnd || 0) - (+d.odoStart || 0)) : +d.km || 0;
const minutesOf = d => {
  if (!d.start || !d.end) return 0;
  const m = s => +s.slice(0, 2) * 60 + +s.slice(3, 5);
  return (m(d.end) - m(d.start) + 1440) % 1440;
};
const fmtDate = s => s ? s.split('-').reverse().join('/') : '';

function listScreen() {
  const list = getEntries().filter(e => !e.deleted).sort((a, b) => (b.data.date + (b.data.start || '')).localeCompare(a.data.date + (a.data.start || '')));
  if (!list.length) return '<div class="card">No entries yet.</div>';
  return `<p class="mute">Tap an entry to view or fix it.</p>` + list.slice(0, 200).map(e => {
    const d = e.data, inc = d.incidents.length, ev = (d.events || []).length;
    return `<button type="button" class="item" data-act="edit" data-id="${e.id}"><span><b>${fmtDate(d.date)}</b> ${esc(d.kind === 'past' ? 'Past event' : d.trip)}<br>
      <span class="mute">${isAdmin() ? esc(e.user_name || nameOf(d.user_id)) + ' · ' : ''}${d.kind === 'past' ? esc(d.who) : `${esc(d.start)}–${esc(d.end)} · ${Math.round(kmOf(d) * 10) / 10} km`}</span><br>
      ${inc ? `<span class="tag bad">${inc} incident</span>` : ''}${ev ? `<span class="tag bad">${ev} animal hit/near miss</span>` : ''}${d.errand ? '<span class="tag">errand on the way</span>' : ''}${e.edits ? '<span class="tag">edited</span>' : ''}${e.error ? `<span class="tag bad">not synced: ${esc(e.error)}</span>` : ''}</span>
      <span class="mute">${e.dirty ? 'on phone' : '✓ sent'}</span></button>`;
  }).join('');
}
const nameOf = id => people.find(p => p.id === id)?.name || session.user.name;

function loginScreen() {
  const unset = window.RL_CONFIG.url.includes('YOUR-PROJECT');
  return `<form class="card" id="login"><h2>${session?.expired ? 'Please sign in again' : 'Sign in'}</h2>
    ${unset ? '<p class="err">Setup not finished: add your Supabase details to config.js.</p>' : ''}
    <label for="n">Your name</label><input id="n" autocomplete="username" required value="${esc(session?.user.name || store.get('lastname', ''))}">
    <label for="p">PIN</label><input id="p" type="password" inputmode="numeric" autocomplete="current-password" required>
    <p class="err" id="loginErr"></p><button class="primary big">Sign in</button>
    <p class="mute">You need reception to sign in the first time. After that the app works without it.</p></form>`;
}
function moreScreen() {
  const last = store.get('lastsync_' + session.user.id);
  return `<div class="card"><h2>${esc(session.user.name)}</h2><p class="mute">Last synced: ${last ? new Date(last).toLocaleString('en-AU') : 'never'}</p>
    <button type="button" class="wide" data-act="sync">Sync now</button><button type="button" class="wide" data-act="logout">Sign out</button></div>
  <div class="card"><h2>Put it on your home screen</h2><p><b>iPhone:</b> open this page in Safari, tap Share, then Add to Home Screen.</p>
    <p><b>Android:</b> open in Chrome, tap the ⋮ menu, then Add to Home screen or Install app.</p>
    <p class="mute">Then sign in from the home screen icon. Open the app when you have reception so entries and photos get sent.</p></div>
  ${isAdmin() ? '<div class="card" id="admin"><h2>People</h2><p class="mute">Loading…</p></div>' : ''}`;
}
function personHTML(p) {
  const id = p.id || '';
  return `<details class="sub" data-person="${id}"><summary>${p.id ? esc(p.name) + (p.active ? '' : ' (off)') + (p.role === 'admin' ? ' · admin' : '') : '+ Add a person'}</summary>
    <label>Name</label><input name="name" value="${esc(p.name || '')}" aria-label="Name">
    <label>${p.id ? 'New PIN (leave blank to keep)' : 'PIN (4 to 8 digits)'}</label><input name="pin" inputmode="numeric" aria-label="PIN">
    <div class="row"><div><label>Km per leg</label><input name="leg" type="number" value="${p.leg_km ?? 55}" aria-label="Km per leg"></div><div><label>Dirt km per leg</label><input name="dirt" type="number" value="${p.dirt_km ?? 21}" aria-label="Dirt km per leg"></div></div>
    <label>Role</label><select name="role" aria-label="Role"><option value="carer">Carer (sees own entries)</option><option value="admin" ${p.role === 'admin' ? 'selected' : ''}>Admin (sees everything)</option></select>
    <label>Access</label><select name="active" aria-label="Access"><option value="1">Can sign in</option><option value="0" ${p.active === false ? 'selected' : ''}>Switched off</option></select>
    <p class="err"></p><button type="button" class="primary wide" data-act="savePerson">Save person</button></details>`;
}
async function loadPeople() {
  if (!isAdmin()) return;
  try { people = await call('rl_list_users'); store.set('people', people); }
  catch { people = store.get('people', []); }
}
async function showAdmin() {
  await loadPeople();
  const el = $('#admin'); if (el) el.innerHTML = '<h2>People</h2>' + people.map(personHTML).join('') + personHTML({}) + (people.length ? '' : '<p class="mute">Needs reception.</p>');
}

// ---------- render ----------
function render(keepScroll) {
  const y = keepScroll ? scrollY : 0;
  const signedIn = session && !session.expired;
  $('#nav').hidden = $('#sync').hidden = !signedIn;
  if (!signedIn) { $('#main').innerHTML = loginScreen(); return; }
  if (!form) form = store.get(draftKey()) || newTrip();
  normalize(form);
  const tabs = [['log', 'Log trip'], ['list', isAdmin() ? 'Entries' : 'My entries'], ['reports', 'Reports'], ['more', 'More']];
  $('#nav').innerHTML = tabs.map(([k, t]) => `<button type="button" data-tab="${k}" ${view === k ? 'aria-current="page"' : ''}>${t}</button>`).join('');
  $('#main').innerHTML = view === 'log' ? (form.data.kind === 'past' ? pastForm() : tripForm())
    : view === 'list' ? listScreen() : view === 'reports' ? reportsScreen() : moreScreen();
  if (view === 'log') showThumbs();
  if (view === 'more') showAdmin();
  scrollTo(0, y);
  syncLabel();
}
function syncLabel() {
  if (!session) return;
  const n = pendingCount(), b = $('#sync');
  b.textContent = syncing ? 'Syncing…' : n ? `${n} waiting to send` : waitingPhotos ? `${waitingPhotos} photo(s) waiting` : syncError ? (syncError === 'No connection' ? 'Offline' : 'Sync problem') : '✓ Up to date';
  b.title = syncError;
}
onSyncChange = () => {
  if (session?.expired) { render(); return; }
  syncLabel();
  // Never redraw a form someone is typing into.
  if (!syncing && view === 'list') render(true);
};
async function showThumbs() {
  for (const img of document.querySelectorAll('img[data-photo]')) {
    const p = await photoDB.get(img.dataset.photo).catch(() => null);
    if (p) img.src = p.data; else img.alt = 'sent';
  }
}

// ---------- actions ----------
function setPath(path, value) {
  const keys = path.split('.'), last = keys.pop();
  keys.reduce((o, k) => o[k], form.data)[last] = value;
}
function problems() {
  const d = form.data;
  if (!d.date) return 'Add the date.';
  if (d.date > today()) return 'The date is in the future.';
  if (d.kind === 'trip') {
    if (!d.start || !d.end) return 'Add the start and finish times.';
    if (d.kmMode === 'odo' && (d.odoStart === '' || d.odoEnd === '' || +d.odoEnd <= +d.odoStart)) return 'Check the odometer readings.';
    if (d.kmMode !== 'odo' && !(+d.km > 0)) return 'Add the kilometres.';
    if (+d.dirtKm < 0 || +d.dirtKm > kmOf(d)) return 'Dirt km cannot be more than the total km.';
    if (minutesOf(d) > (isCommute(d) ? 360 : 960)) return 'That trip looks too long. Check the times.';
    if (isCommute(d) && d.errand && !d.errandWhere.trim()) return 'Say where the errand was (shop or place).';
    if (!d.rating) return 'Rate the dirt road (1 to 5).';
    if (+d.dirtKm > 0 && !d.rocks) return 'Say how much of the dirt had rocks to dodge (or None).';
    if (d.events.some(x => !x.animal)) return 'Choose the animal for each near miss or hit.';
  }
  if (d.incidents.some(x => !x.type)) return 'Choose a type for each incident, or remove it.';
  return '';
}
function submit(quick) {
  const d = form.data;
  if (quick && hasReport(d))
    return showErr('You have something to report entered (rocks, animals, people, traffic or incidents). Use "Save trip" at the bottom instead.');
  const bad = problems(); if (bad) return showErr(bad);
  if (d.kind === 'trip' && !isCommute(d)) { d.errand = false; d.errandWhere = ''; }
  if (!d.loggedAt) d.loggedAt = new Date().toISOString();
  if (isAdmin()) d.user_id ||= session.user.id;
  const old = getEntries().find(e => e.id === form.id);
  const entry = {...old, id: form.id, data: d, deleted: false, user_id: d.user_id || session.user.id,
    user_name: nameOf(d.user_id || session.user.id), created_at: old?.created_at, photos: form.saved || []};
  if (!saveEntry(entry)) return;
  if (d.kind === 'trip' && !form.editing) {
    store.set(prefsKey(), {vehicle: d.vehicle, kmMode: d.kmMode, rating: d.rating, hazards: d.hazards, trip: d.trip,
      odoEnd: d.kmMode === 'odo' ? d.odoEnd : ''});
  }
  const wasEditing = form.editing;
  if (wasEditing) form = store.get(draftKey()) || newTrip();
  else { store.del(draftKey()); form = newTrip(); }
  view = wasEditing ? 'list' : 'log';
  render(); toast('Saved on this phone. It will send when there is reception.'); sync();
}
function showErr(msg) { const el = $('#formErr'); el.textContent = msg; el.scrollIntoView({block: 'center'}); }

const actions = {
  toggleErrand() { form.data.errand = !form.data.errand; },
  start() { form.data.date = today(); form.data.start = nowTime(); toast('Trip started. Put the phone away and drive safe.'); },
  stop() { form.data.end = nowTime(); },
  addEvent() { form.data.events.push(blankEvent()); },
  addIncident() { form.data.incidents.push(blankIncident()); },
  drop(b) { form.data[b.dataset.list].splice(+b.dataset.i, 1); },
  async dropPhoto(b) { const [id] = form.photos.splice(+b.dataset.i, 1); await photoDB.del(id).catch(() => {}); },
  save() { submit(false); return false; },
  quick() { submit(true); return false; },
  clear() { if (!confirm('Clear everything on this form?')) return false; form.photos.forEach(id => photoDB.del(id)); store.del(draftKey()); form = newTrip(); },
  past() { keepDraft(); form = {...newPast(), editing: true, isNew: true}; scrollTo(0, 0); },
  cancel() { form.photos.forEach(id => photoDB.del(id)); form = store.get(draftKey()) || newTrip(); view = 'log'; },
  delete() {
    if (!confirm('Delete this entry? A record that it was deleted is kept.')) return false;
    const e = getEntries().find(x => x.id === form.id);
    if (e) { saveEntry({...e, deleted: true}); sync(); }
    form = store.get(draftKey()) || newTrip(); view = 'list';
  },
  edit(b) {
    const e = getEntries().find(x => x.id === b.dataset.id);
    keepDraft();
    const data = structuredClone(e.data);
    if (isAdmin()) data.user_id = e.user_id;
    form = normalize({id: e.id, data, photos: [], saved: e.photos || [], editing: true, open: {wild: true, traffic: true, inc: true, photos: true, swerve: true, people: true}});
    view = 'log'; render(); return false;
  },
  async viewPhotos() {
    const box = $('#savedThumbs'); box.textContent = 'Loading…';
    try {
      const imgs = [];
      for (const id of form.saved) imgs.push((await call('rl_get_photo', {p_id: id})).data);
      box.innerHTML = imgs.map(src => `<figure><img src="${esc(src)}" alt="saved photo"></figure>`).join('');
    } catch { box.textContent = 'Needs reception to view.'; }
    return false;
  },
  sync() { sync().then(() => { render(true); toast(syncError || 'Synced'); }); return false; },
  async logout() {
    if (pendingCount() && !confirm('Some entries are not sent yet. They stay on this phone and send next time you sign in. Sign out?')) return false;
    try { await call('rl_logout'); } catch {}
    store.del('session'); session = null; form = null; view = 'log'; people = []; render(); return false;
  },
  async savePerson(b) {
    const box = b.closest('[data-person]'), val = n => box.querySelector(`[name=${n}]`).value, err = box.querySelector('.err');
    try {
      const r = await call('rl_save_user', {p_id: box.dataset.person || null, p_name: val('name'), p_pin: val('pin'), p_role: val('role'),
        p_leg_km: +val('leg') || 0, p_dirt_km: +val('dirt') || 0, p_active: val('active') === '1'});
      if (r.error) err.textContent = r.error; else { toast('Person saved'); await showAdmin(); sync(); }
    } catch (e) { err.textContent = e.server ? e.message : 'Needs reception.'; }
    return false;
  }
};

document.addEventListener('click', async ev => {
  const b = ev.target.closest('button'); if (!b) return;
  if (b.id === 'sync') return actions.sync();
  if (b.dataset.tab) {
    if (view === 'log' && form?.editing && b.dataset.tab !== 'log') actions.cancel();
    view = b.dataset.tab; render(); return;
  }
  const group = b.closest('[data-chips]');
  if (group) {
    const path = group.dataset.chips; let v = b.dataset.v;
    if ('multi' in group.dataset) {
      const set = new Set(form.data[path]); set.has(v) ? set.delete(v) : set.add(v); v = [...set];
    } else if (path === 'rating') v = RATINGS.indexOf(v) + 1;
    else if (path === 'dateApprox') v = v === 'Approximate';
    const wasCommute = path === 'trip' && isCommute(form.data);
    setPath(path, v);
    // Town trips and errands have no usual distance: leave it blank rather than guess.
    if (path === 'trip' && wasCommute !== isCommute(form.data)) {
      const who = people.find(p => p.id === form.data.user_id) || session.user;
      form.data.km = isCommute(form.data) ? who.leg_km : '';
      form.data.dirtKm = isCommute(form.data) ? who.dirt_km : '';
    }
    keepDraft(); render(true); return;
  }
  if (b.dataset.step) {
    const [group2, name, way] = b.dataset.step.split('|');
    const target = way ? (form.data[group2][name] ||= {}) : form.data[group2], key = way || name;
    target[key] = Math.max(0, (target[key] || 0) + +b.dataset.by);
    b.parentElement.querySelector('output').textContent = target[key];
    keepDraft(); return;
  }
  const act = b.dataset.act;
  if (act && actions[act]) {
    if (await actions[act](b) !== false) { keepDraft(); render(true); }
  }
});
document.addEventListener('input', ev => {
  const path = ev.target.dataset?.f; if (!path || !form) return;
  setPath(path, ev.target.value); keepDraft();
  const d = form.data, out = $('#odoKm');
  if (out) out.textContent = d.odoStart !== '' && d.odoEnd !== '' ? Math.round((d.odoEnd - d.odoStart) * 10) / 10 : '–';
});
document.addEventListener('change', async ev => {
  if (ev.target.dataset?.f === 'user_id') {          // admin picked someone else: use their usual distances
    const p = people.find(x => x.id === ev.target.value);
    if (p && form.data.kind === 'trip' && !form.editing) { form.data.km = p.leg_km; form.data.dirtKm = p.dirt_km; keepDraft(); render(true); }
  }
  if (ev.target.id !== 'photo') return;
  const files = [...ev.target.files], target = form;
  for (const f of files) {
    if (target.photos.length + (target.saved || []).length >= 6) { toast('6 photos is the limit'); break; }
    try {
      const id = uuid();
      await photoDB.put({id, entry: target.id, user: session.user.id, data: await shrinkPhoto(f)});
      target.photos.push(id);
    } catch { toast('Could not add that photo'); }
  }
  if (form === target) { (form.open ||= {}).photos = true; keepDraft(); render(true); }
});
document.addEventListener('toggle', ev => {
  const key = ev.target.dataset?.sec; if (key && form) { (form.open ||= {})[key] = ev.target.open; keepDraft(); }
}, true);
document.addEventListener('submit', async ev => {
  ev.preventDefault();
  if (ev.target.id !== 'login') return;
  const name = $('#n').value.trim(), err = $('#loginErr'); err.textContent = 'Signing in…';
  try {
    const r = await rpc('rl_login', {p_name: name, p_pin: $('#p').value.trim()});
    if (r.error) { err.textContent = r.error; return; }
    session = {token: r.token, user: r.user}; store.set('session', session); store.set('lastname', r.user.name);
    form = null; view = 'log'; await loadPeople(); render(); sync();
  } catch (e) { err.textContent = e.server ? e.message : 'No connection. Try again where there is reception.'; }
});

addEventListener('online', () => sync());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // An untouched form left open overnight should show today's date.
  if (form && !form.editing && !form.data.start && !form.data.end && form.data.date < today()) { form.data.date = today(); keepDraft(); if (view === 'log' && session && !session.expired) render(true); }
  sync();
});
setInterval(() => { if (!document.hidden && pendingCount()) sync(); }, 60000);

addEventListener('DOMContentLoaded', () => {
  people = store.get('people', []);
  render();
  if (session && !session.expired) { loadPeople().then(() => sync()); navigator.storage?.persist?.(); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
});
