'use strict';
let range = null, reportPhotos = {}, reportMode = 'summary';

function reportRows() {
  range ||= {from: '', to: '', who: ''};
  return getEntries().filter(e => !e.deleted)
    .filter(e => (!range.from || e.data.date >= range.from) && (!range.to || e.data.date <= range.to) && (!range.who || e.user_id === range.who))
    .sort((a, b) => (a.data.date + (a.data.start || '')).localeCompare(b.data.date + (b.data.start || '')));
}
const round = n => Math.round(n * 10) / 10;
const addedLater = e => {
  if (e.data.kind === 'past') return true;
  const logged = new Date(e.data.loggedAt || e.created_at || Date.now());
  return (new Date(today(logged)) - new Date(e.data.date)) / 864e5 > 2;
};
const bump = (o, k, n = 1) => { if (n) o[k] = (o[k] || 0) + n; };

function summarise(rows) {
  const s = {town: 0, townKm: 0, townMins: 0, legs: 0, km: 0, dirt: 0, mins: 0, days: new Set(), ratings: 0, rated: 0, glare: 0, severe: 0, hits: 0, near: 0, seen: 0,
    incidents: 0, cost: 0, lost: 0, late: 0, missed: 0, quiet: 0, later: 0, rockLegs: 0, rockRated: 0, byRocks: {}, byRockSize: {}, bySwerve: {}, byWild: {}, byStock: {}, ped: 0, cyc: 0, pedSealed: 0, cycSealed: 0, slowed: 0, stopped: 0, byPeople: {},
    bySpecies: {}, byEvent: {}, byIncident: {}, byRating: {}, byHazard: {}, byLight: {}, byGlare: {}, byTraffic: {}, byPerson: {}};
  for (const e of rows) {
    const d = e.data;
    if (d.kind === 'trip') {
      const km = kmOf(d), mins = minutesOf(d), who = e.user_name || nameOf(e.user_id);
      s.legs++; s.dirt += +d.dirtKm || 0;
      const p = s.byPerson[who] ||= {legs: 0, km: 0, mins: 0, town: 0, townKm: 0, townMins: 0};
      if (isCommute(d)) { s.km += km; s.mins += mins; s.days.add(d.date); p.legs++; p.km += km; p.mins += mins; }
      else { s.town++; s.townKm += km; s.townMins += mins; p.town++; p.townKm += km; p.townMins += mins; }
      if (d.rating) { s.ratings += d.rating; s.rated++; bump(s.byRating, RATINGS[d.rating - 1]); }
      d.hazards.forEach(h => bump(s.byHazard, h));
      if (d.light) bump(s.byLight, d.light);
      if (d.glare) bump(s.byGlare, d.glare);
      if (d.glare === 'Some' || d.glare === 'Severe') s.glare++;
      if (d.glare === 'Severe') s.severe++;
      for (const [a, n] of Object.entries(d.seen)) { bump(s.bySpecies, a, n); s.seen += n; }
      for (const x of d.events) { x.type === 'Hit' ? s.hits++ : s.near++; bump(s.byEvent, `${x.type}: ${x.animal}`); }
      for (const [t, v] of Object.entries(d.traffic)) bump(s.byTraffic, t, (v.same || 0) + (v.oncoming || 0));
      if (!hasReport(d)) s.quiet++;
      if (d.rocks) { s.rockRated++; bump(s.byRocks, d.rocks); if (d.rocks !== 'None') { s.rockLegs++; if (d.rockSize) bump(s.byRockSize, d.rockSize); } }
      for (const [a, n] of Object.entries(d.swerves || {})) bump(s.bySwerve, a, n);
      for (const [a, n] of Object.entries(d.seen)) bump(LIVESTOCK.includes(a) ? s.byStock : s.byWild, a, n);
      for (const t of PEOPLE) { const v = d.people?.[t] || {}; bump(s.byPeople, t + ' on dirt', v.dirt || 0); bump(s.byPeople, t + ' on sealed road', v.sealed || 0); }
      if (d.peopleSlow === 'Slowed right down') s.slowed++; if (d.peopleSlow === 'Had to stop') s.stopped++;
    }
    for (const x of d.incidents) {
      s.incidents++; bump(s.byIncident, x.type); s.cost += +x.cost || 0; s.lost += +x.lost || 0;
      if (x.shift === 'Late') s.late++; if (x.shift === 'Missed') s.missed++;
    }
    if (addedLater(e)) s.later++;
  }
  return s;
}
function bars(title, obj, order) {
  const keys = (order ? order.filter(k => obj[k]) : Object.keys(obj).sort((a, b) => obj[b] - obj[a]));
  if (!keys.length) return '';
  const max = Math.max(...keys.map(k => obj[k]));
  return `<h3>${title}</h3>` + keys.map(k => `<div class="bar"><span>${esc(k)}</span><span><i style="width:${obj[k] / max * 100}%"></i></span><span>${round(obj[k])}</span></div>`).join('');
}
// One line of plain text for each incident or animal hit / near miss.
function eventRows(rows) {
  const out = [];
  for (const e of rows) {
    const d = e.data, who = d.kind === 'past' ? d.who : (e.user_name || nameOf(e.user_id));
    const date = fmtDate(d.date) + (d.dateApprox ? ' (approx.)' : '') + (addedLater(e) ? ' *' : '');
    for (const x of d.incidents) out.push({date, who, what: x.type, where: x.surface, detail: x.note || d.notes, cost: x.cost, lost: x.lost, shift: x.shift, entry: e.id});
    for (const x of d.events || []) out.push({date, who, what: `${x.type}: ${x.animal}`, where: x.surface,
      detail: [x.damage && 'Damage: ' + x.damage, x.reported && 'Rescue reported: ' + x.reported, x.note].filter(Boolean).join('. '), cost: '', lost: '', shift: '', entry: e.id});
  }
  return out;
}

// Kilometre logbook: only trips where the odometer was used.
function logbookData(rows) {
  const trips = rows.filter(e => e.data.kind === 'trip');
  const odo = trips.filter(e => e.data.kmMode === 'odo' && +e.data.odoEnd > +e.data.odoStart && e.data.odoStart !== '');
  const showWho = isAdmin() && !range.who;
  odo.sort((a, b) => (showWho ? (a.user_name || '').localeCompare(b.user_name || '') : 0) || (a.data.date + (a.data.start || '')).localeCompare(b.data.date + (b.data.start || '')));
  const byVehicle = {}; let total = 0;
  for (const e of odo) { const km = kmOf(e.data); total += km; byVehicle[e.data.vehicle] = (byVehicle[e.data.vehicle] || 0) + km; }
  const who = isAdmin() ? (range.who ? nameOf(range.who) : 'All workers') : session.user.name;
  return {odo, skipped: trips.length - odo.length, byVehicle, total, showWho, who};
}
function logbookHTML(rows) {
  const L = logbookData(rows);
  const span = L.odo.length ? `${fmtDate(range.from || L.odo.map(e => e.data.date).sort()[0])} to ${fmtDate(range.to || L.odo.map(e => e.data.date).sort().at(-1))}` : 'no odometer trips';
  const head = [...(L.showWho ? ['Worker'] : []), 'Date', 'Vehicle', 'Trip', 'Start', 'Finish', 'Odometer start', 'Odometer finish', 'Km'];
  return `<div class="card"><h2>Kilometre logbook: ${esc(L.who)}</h2>
    <p class="mute">Period: ${span}. Prepared ${fmtDate(today())}. Trips where the odometer was used.${pendingCount() ? ` Includes ${pendingCount()} entries not yet sent.` : ''}</p>
    ${L.odo.length ? `<div class="scroll"><table><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>
      ${L.odo.map(e => { const d = e.data; return `<tr>${L.showWho ? `<td>${esc(e.user_name)}</td>` : ''}<td>${fmtDate(d.date)}</td><td>${esc(d.vehicle)}</td><td>${esc(d.trip)}</td><td>${esc(d.start)}</td><td>${esc(d.end)}</td><td>${esc(d.odoStart)}</td><td>${esc(d.odoEnd)}</td><td>${round(kmOf(d))}</td></tr>`; }).join('')}
      <tr><th colspan="${head.length - 1}">Total</th><th>${round(L.total)}</th></tr></table></div>
      <h3>By vehicle</h3>${Object.entries(L.byVehicle).map(([v, km]) => `<p>${esc(v)}: <b>${round(km)} km</b></p>`).join('')}`
      : '<p>No trips with odometer readings in this period. Choose "Odometer" under "Kilometres from" on the trip form.</p>'}
    ${L.skipped ? `<p class="mute">${L.skipped} trip(s) in this period used a typed or usual distance and are not listed here.</p>` : ''}
    <p style="margin-top:28px">Signed: ______________________________ &nbsp; Date: ______________</p></div>`;
}
function reportsScreen() {
  const rows = reportRows(), s = summarise(rows), events = eventRows(rows);
  const stat = (v, label) => `<div class="stat"><b>${v}</b>${label}</div>`;
  const pct = (n, of) => of ? Math.round(n / of * 100) + '%' : '–';
  const span = rows.length ? `${fmtDate(range.from || rows[0].data.date)} to ${fmtDate(range.to || rows.at(-1).data.date)}` : 'no entries';
  const trips = rows.filter(e => e.data.kind === 'trip');
  return `<div class="card noprint"><div class="row">
      <div><label>From</label><input type="date" data-r="from" value="${range.from}" aria-label="From"></div>
      <div><label>To</label><input type="date" data-r="to" value="${range.to}" aria-label="To"></div></div>
    ${isAdmin() ? `<label>Person</label><select data-r="who" aria-label="Person"><option value="">Everyone</option>${people.map(p => `<option value="${p.id}" ${range.who === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>` : ''}
    <button type="button" class="primary wide" data-rep="print">Print / save as PDF</button>
    <button type="button" class="wide" data-rep="${reportMode === 'log' ? 'summary' : 'log'}">${reportMode === 'log' ? 'Back to the full report' : 'Kilometre logbook (odometer trips)'}</button>
    ${reportMode === 'log' ? '<button type="button" class="wide" data-rep="csvLog">Spreadsheet: kilometre logbook</button>' : ''}
    <button type="button" class="wide" data-rep="csvTrips">Spreadsheet: all trips</button>
    <button type="button" class="wide" data-rep="csvEvents">Spreadsheet: incidents and animals</button>
    <button type="button" class="wide" data-rep="photos">Include photos in report</button>
    <p class="mute">Tap the sync button first so the report is current. For the best PDF, use a computer.</p></div>
  ${reportMode === 'log' ? logbookHTML(rows) : `<div class="card"><h2>Travel and road report: support workers travelling to Brett</h2>
    <p class="mute">Period: ${span}. Prepared ${fmtDate(today())}${isAdmin() ? '' : ' (your entries only)'}.${pendingCount() ? ` Includes ${pendingCount()} entries not yet sent.` : ''}</p>
    <div class="stats">
      ${stat(s.legs - s.town, "worker legs to and from Brett's")}${stat(s.days.size, 'days with worker travel')}${stat(round(s.km), 'worker travel km')}${stat(round(s.mins / 60), 'worker travel hours')}
      ${stat(s.town, 'town trips, errands and other')}${stat(round(s.townKm), 'km on those trips')}${stat(round(s.townMins / 60), 'hours on those trips')}${stat(round(s.dirt), 'km on dirt (all trips)')}
      ${stat(s.rated ? round(s.ratings / s.rated) + ' / 5' : '–', 'average dirt road rating (5 is best)')}
      ${stat(s.incidents, 'vehicle and road incidents')}${stat(s.hits, 'animal hits')}${stat(s.near, 'animal near misses')}
      ${stat(s.legs ? round(s.seen / s.legs) : '–', 'animals seen per leg')}${stat(pct(s.glare, s.legs), `legs with sun glare (${s.severe} severe)`)}${stat(pct(s.quiet, s.legs), 'trips with nothing to report')}
      ${stat(pct(s.rockLegs, s.rockRated), 'trips with rocks to dodge')}${stat(s.slowed + s.stopped, 'trips slowed or stopped for pedestrians/cyclists')}
      ${stat('$' + round(s.cost), 'recorded incident costs')}${stat(round(s.lost / 60), 'hours lost to incidents')}${stat(`${s.late} / ${s.missed}`, 'shifts late / missed')}
    </div></div>
  <div class="card"><h2>By worker</h2><div class="scroll"><table><tr><th>Worker</th><th>Travel legs</th><th>Travel km</th><th>Travel hours</th><th>Other trips</th><th>Other km</th><th>Other hours</th></tr>
    ${Object.entries(s.byPerson).map(([n, p]) => `<tr><td>${esc(n)}</td><td>${p.legs}</td><td>${round(p.km)}</td><td>${round(p.mins / 60)}</td><td>${p.town}</td><td>${round(p.townKm)}</td><td>${round(p.townMins / 60)}</td></tr>`).join('')}</table></div></div>
  <div class="card"><h2>Charts</h2>
    ${bars('Dirt road rating (number of legs)', s.byRating, RATINGS)}${bars('Road problems (legs reporting)', s.byHazard)}
    ${bars('Rocks to dodge: share of the dirt (number of trips)', s.byRocks, ROCKS)}${bars('Worst rock size (trips)', s.byRockSize, ROCK_SIZE)}
    ${bars('Wildlife seen', s.byWild)}${bars('Livestock and dogs seen', s.byStock)}${bars('Animal hits and near misses', s.byEvent)}${bars('Swerved around', s.bySwerve)}${bars('Pedestrians and cyclists seen', s.byPeople)}${bars('Incidents', s.byIncident)}
    ${bars('Light', s.byLight, LIGHT)}${bars('Sun glare', s.byGlare, GLARE)}${bars('Vehicles met on the dirt', s.byTraffic, TRAFFIC)}</div>
  <div class="card"><h2>Incidents, hits and near misses</h2>
    ${events.length ? `<div class="scroll"><table><tr><th>Date</th><th>Who</th><th>What</th><th>Where</th><th>Detail</th><th>Cost $</th><th>Min lost</th><th>Shift</th></tr>
      ${events.map(x => `<tr>${['date', 'who', 'what', 'where', 'detail', 'cost', 'lost', 'shift'].map(k => `<td>${esc(x[k])}</td>`).join('')}</tr>`).join('')}</table></div>` : '<p>None recorded.</p>'}
    <div class="thumbs">${rows.flatMap(e => (reportPhotos[e.id] || []).map(src => `<figure><img src="${esc(src)}" alt="photo"><figcaption class="mute">${fmtDate(e.data.date)}</figcaption></figure>`)).join('')}</div></div>
  <div class="card"><h2>About these records</h2>
    <p>Entries are made by the workers in a phone app, usually at the end of a trip. Distances are odometer readings or each worker's usual leg distance (${trips.filter(e => e.data.kmMode === 'odo').length} of ${trips.length} trip legs by odometer). Road ratings are the worker's own judgement. Changes to saved entries keep the earlier version.</p>
    <p>* marks an entry recorded more than two days after the event, or a past event added from memory or other records (${s.later} in this period).</p></div>`}`;
}

function csv(name, rows) {
  const cell = v => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t) && isNaN(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
  const text = '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n');
  const file = new File([text], name, {type: 'text/csv'});
  // Phones: use the share sheet. Computers: download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({files: [file]})) return navigator.share({files: [file]}).catch(() => {});
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const repActions = {
  print() { print(); },
  log() { reportMode = 'log'; render(true); },
  summary() { reportMode = 'summary'; render(true); },
  csvLog() {
    const L = logbookData(reportRows());
    csv(`km-logbook-${today()}.csv`, [[...(L.showWho ? ['Worker'] : []), 'Date', 'Vehicle', 'Trip', 'Start', 'Finish', 'Odometer start', 'Odometer finish', 'Km'],
      ...L.odo.map(e => { const d = e.data; return [...(L.showWho ? [e.user_name] : []), d.date, d.vehicle, d.trip, d.start, d.end, d.odoStart, d.odoEnd, round(kmOf(d))]; }),
      [...(L.showWho ? [''] : []), 'Total', '', '', '', '', '', '', round(L.total)]]);
  },
  csvTrips() {
    const head = ['Date', 'Type', 'Worker', 'Trip', 'Start', 'Finish', 'Minutes', 'Km', 'Dirt km', 'Km source', 'Odo start', 'Odo finish', 'Vehicle', 'Road rating (1-5)', 'Road problems', 'Weather', 'Light', 'Glare',
      ...ANIMALS.map(a => 'Seen: ' + a), 'Animal near misses', 'Animal hits', ...TRAFFIC.flatMap(t => [t + ' same way', t + ' oncoming']), 'Rocks on dirt', 'Worst rock size', 'Rocks where', ...SWERVES.map(a => 'Swerved: ' + a), ...PEOPLE.flatMap(p => [p + ' on dirt', p + ' on sealed']), 'Slowed/stopped for pedestrians or cyclists', 'Incidents', 'Notes', 'Recorded', 'First received by server', 'Added later', 'Times edited', 'Photos'];
    csv(`road-log-trips-${today()}.csv`, [head, ...reportRows().map(e => {
      const d = e.data, t = d.kind === 'trip';
      return [d.date, t ? 'Trip' : 'Past event', t ? (e.user_name || nameOf(e.user_id)) : d.who, d.trip, d.start, d.end, t ? minutesOf(d) : '', t ? round(kmOf(d)) : '', d.dirtKm,
        t ? (d.kmMode === 'odo' ? 'Odometer' : 'Usual distance') : '', d.kmMode === 'odo' ? d.odoStart : '', d.kmMode === 'odo' ? d.odoEnd : '', d.vehicle, d.rating, (d.hazards || []).join('; '), d.weather, d.light, d.glare,
        ...ANIMALS.map(a => t ? d.seen[a] || 0 : ''), t ? d.events.filter(x => x.type !== 'Hit').length : '', t ? d.events.filter(x => x.type === 'Hit').length : '',
        ...TRAFFIC.flatMap(k => t ? [d.traffic[k]?.same || 0, d.traffic[k]?.oncoming || 0] : ['', '']),
        d.rocks, d.rockSize, d.rockWhere, ...SWERVES.map(a => t ? d.swerves?.[a] || 0 : ''), ...PEOPLE.flatMap(p => t ? [d.people?.[p]?.dirt || 0, d.people?.[p]?.sealed || 0] : ['', '']), d.peopleSlow,
        d.incidents.map(x => x.type).join('; '), d.notes, d.loggedAt, e.created_at, addedLater(e) ? 'Yes' : 'No', e.edits || 0, (e.photos || []).length];
    })]);
  },
  csvEvents() {
    csv(`road-log-incidents-${today()}.csv`, [['Date (* = added later)', 'Who', 'What', 'Where', 'Detail', 'Cost $', 'Minutes lost', 'Shift'],
      ...eventRows(reportRows()).map(x => [x.date, x.who, x.what, x.where, x.detail, x.cost, x.lost, x.shift])]);
  },
  async photos() {
    toast('Loading photos…');
    try {
      reportPhotos = {};
      for (const e of reportRows()) for (const id of e.photos || []) (reportPhotos[e.id] ||= []).push((await call('rl_get_photo', {p_id: id})).data);
      render(true); toast('Photos added');
    } catch { toast('Photos need reception'); }
  }
};
document.addEventListener('click', ev => { const b = ev.target.closest('[data-rep]'); if (b) repActions[b.dataset.rep](); });
document.addEventListener('change', ev => { const k = ev.target.dataset?.r; if (k) { range[k] = ev.target.value; reportPhotos = {}; render(true); } });
