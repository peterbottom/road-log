'use strict';
// Storage, server calls and offline sync.
const $ = (s, el = document) => el.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uuid = () => crypto.randomUUID ? crypto.randomUUID() :
  '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (+c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> +c / 4).toString(16));
const pad = n => String(n).padStart(2, '0');
const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const nowTime = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const store = {
  get(k, d = null) { try { const v = localStorage.getItem('rl_' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) {
    try { localStorage.setItem('rl_' + k, JSON.stringify(v)); return true; }
    catch { toast('Phone storage is full. This was NOT saved.'); return false; }
  },
  del(k) { try { localStorage.removeItem('rl_' + k); } catch {} }
};

// Photos waiting to upload live in IndexedDB (too big for localStorage).
const photoDB = {
  open() {
    return this.p ||= new Promise((ok, no) => {
      const r = indexedDB.open('roadlog', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos', {keyPath: 'id'});
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    });
  },
  async run(mode, fn) {
    const db = await this.open();
    return new Promise((ok, no) => {
      const t = db.transaction('photos', mode), r = fn(t.objectStore('photos'));
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error);
    });
  },
  put(x) { return this.run('readwrite', s => s.put(x)); },
  get(id) { return this.run('readonly', s => s.get(id)); },
  all() { return this.run('readonly', s => s.getAll()); },
  del(id) { return this.run('readwrite', s => s.delete(id)); }
};

let session = store.get('session');   // {token, user}
let onSyncChange = () => {};
let syncing = false, again = false, syncError = '', waitingPhotos = 0;

async function rpc(fn, args) {
  const {url, key} = window.RL_CONFIG;
  const headers = {'Content-Type': 'application/json', apikey: key};
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {method: 'POST', headers, body: JSON.stringify(args), signal: ctl.signal});
    const body = await res.json().catch(() => null);
    if (!res.ok) { const e = new Error(body?.message || 'Server error ' + res.status); e.server = true; throw e; }
    return body;
  } finally { clearTimeout(timer); }
}
const call = (fn, args = {}) => rpc(fn, {p_token: session.token, ...args});

const entriesKey = () => 'entries_' + session.user.id;
const getEntries = () => store.get(entriesKey(), []);
const pendingCount = () => session ? getEntries().filter(e => e.dirty).length : 0;

function saveEntry(entry) {
  const list = getEntries(), i = list.findIndex(e => e.id === entry.id);
  entry.dirty = true; entry.rev = uuid(); entry.error = '';
  if (i < 0) list.push(entry); else list[i] = entry;
  return store.set(entriesKey(), list);
}
function patchEntry(id, rev, patch) {
  const list = getEntries(), e = list.find(x => x.id === id);
  if (e && e.rev === rev) { Object.assign(e, patch); store.set(entriesKey(), list); }
}

async function sync() {
  if (!session || session.expired) return;
  if (syncing) { again = true; return; }
  syncing = true; syncError = ''; onSyncChange();
  const uid = session.user.id;
  try {
    for (const e of getEntries().filter(x => x.dirty)) {
      try {
        await call('rl_save_entry', {p_id: e.id, p_data: e.data, p_deleted: !!e.deleted});
        patchEntry(e.id, e.rev, {dirty: false, error: ''});
      } catch (err) {
        if (!err.server || err.message.includes('SESSION_EXPIRED')) throw err;
        patchEntry(e.id, e.rev, {error: err.message}); syncError = err.message;
      }
    }
    for (const p of (await photoDB.all()).filter(x => x.user === uid)) {
      const owner = getEntries().find(e => e.id === p.entry);
      if (!owner || owner.dirty) continue;        // still a draft, or entry must reach the server first
      try {
        await call('rl_add_photo', {p_id: p.id, p_entry: p.entry, p_data: p.data});
        await photoDB.del(p.id);
      } catch (err) {
        if (!err.server || err.message.includes('SESSION_EXPIRED')) throw err;
        syncError = 'Photo not uploaded: ' + err.message;
      }
    }
    const sent = new Set(getEntries().filter(e => !e.dirty).map(e => e.id));
    waitingPhotos = (await photoDB.all()).filter(p => p.user === uid && sent.has(p.entry)).length;
    const res = await call('rl_list_entries');
    if (session?.user.id !== uid) return;
    session.user = res.user; store.set('session', session);
    const local = new Map(getEntries().map(e => [e.id, e]));
    const merged = res.entries.map(r => local.get(r.id)?.dirty
      ? {...r, ...local.get(r.id)}
      : {id: r.id, data: r.data, deleted: r.deleted, user_id: r.user_id, user_name: r.user_name,
         created_at: r.created_at, updated_at: r.updated_at, edits: r.edits, photos: r.photos, dirty: false});
    const onServer = new Set(res.entries.map(r => r.id));
    for (const e of local.values()) if (e.dirty && !onServer.has(e.id)) merged.push(e);
    store.set(entriesKey(), merged);
    store.set('lastsync_' + uid, new Date().toISOString());
  } catch (err) {
    if (err.message.includes('SESSION_EXPIRED')) { session.expired = true; store.set('session', session); }
    else syncError = err.server ? err.message : 'No connection';
  } finally {
    syncing = false; onSyncChange();
    if (again) { again = false; sync(); }
  }
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3500);
}

// Shrink a camera photo before storing it.
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    let max = 1280, q = 0.7, out;
    do {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/jpeg', q); max *= 0.8; q -= 0.05;
    } while (out.length > 400000 && max > 300);
    return out;
  } finally { URL.revokeObjectURL(url); }
}
