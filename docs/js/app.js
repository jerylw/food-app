'use strict';
/* YUMMIZZ: the screen. All the "thinking" (cleaning data, links, distances, backups) is in logic.js so it can be checked on its own. */
(() => {
const { UNC, DEF_CATS, esc, txt, hasLL, safeLink, clean, allCats, catExists, hintFor, km, fmtKm, links, parseLink, gpsFromBytes, matches, compare, planRestore, pickPins, parseGoogleSaved } = FoodLogic;
const $ = id => document.getElementById(id);

// The independent checker opens this page with ?testdb=abc123 so it works in a throw-away database and never touches your real spots.
const TEST = (/^[a-z0-9]{4,24}$/.exec(new URLSearchParams(location.search).get('testdb') || '') || [])[0];
// "foodspots" is the storage name from before the app was called YUMMIZZ. It must NOT change: it is where your saved spots live.
const DB_NAME = TEST ? 'foodspots-test-' + TEST : 'foodspots';
const LS_BACKUP = TEST ? 'foodspots.test.lastBackup.' + TEST : 'foodspots.lastBackup';

let spots = [], cats = [...DEF_CATS], status = 'all', editing = null, photoBlob = null, photoRemoved = false;
let openCat = null, here = null, sortNear = false, map = null, layer = null, prevUrl = '', pendingBackup = null;
let you = null, youAcc = null, photoGps = null, pinOn = false, focusId = null, lastPinAt = 0;
// Which spots have pins on the map: none until you pick a list, then at most `mapLimit` of that list (the ones nearest the middle of
// the map). `spotlight` is one extra spot shown on purpose (the one you just saved, or "See on my map").
let mapList = '', mapLimit = 10, spotlight = null, lastSig = '', popupOpen = false;
const markers = new Map(); // spot id -> its dot on the map
const urls = new Map();

const toast = t => { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, Math.min(9000, Math.max(2800, t.length * 55))); };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const catTaken = (v, except) => catExists(spots, cats, v, except);
const allLists = () => allCats(spots, cats);

/* ---------- storage (IndexedDB, on this phone only) ---------- */
let dbp;
function idb() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('spots', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode), s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Storage full or blocked'));
  });
}
const putSpot = s => tx('spots', 'readwrite', st => st.put(s));
const delSpot = id => tx('spots', 'readwrite', st => st.delete(id));
const putCats = () => tx('meta', 'readwrite', st => st.put(cats, 'cats'));
async function load() {
  spots = ((await tx('spots', 'readonly', st => st.getAll())) || []).map(clean).filter(Boolean);
  const c = await tx('meta', 'readonly', st => st.get('cats'));
  if (Array.isArray(c)) cats = [...new Set(c.map(x => txt(x, 200)).filter(Boolean))];
}

/* ---------- small helpers ---------- */
function photoUrl(s) {
  if (!(s.photo instanceof Blob)) return '';
  if (!urls.has(s.id)) urls.set(s.id, URL.createObjectURL(s.photo));
  return urls.get(s.id);
}
function dropUrl(id) { if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } }
const geoMsg = e => e && e.code === 1 ? 'Location permission is off. Turn it on in your phone settings for this app.' : 'Could not get your location';
// One position fix. fresh = ask the phone for a new reading instead of one up to a minute old.
function locate(fresh) {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('Location not supported'));
    navigator.geolocation.getCurrentPosition(
      p => { here = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; res(here); },
      e => rej(new Error(geoMsg(e))),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: fresh ? 0 : 60000 });
  });
}

/* ---------- the lists (they sit behind the map; the three boxes at the bottom open them) ---------- */
function fillSelect(el, items, allLabel) {
  const cur = el.value;
  el.innerHTML = `<option value="">${allLabel}</option>` + items.map(c => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('');
}
function render() {
  $('sTotal').textContent = spots.length;
  $('sDone').textContent = spots.filter(s => s.eaten).length;
  $('sTry').textContent = spots.filter(s => !s.eaten).length;
  const list = allLists();
  const countries = [...new Set(spots.map(s => s.country).filter(Boolean))].sort();
  fillSelect($('fCat'), list, 'All categories');
  fillSelect($('fCountry'), countries, 'All countries');
  $('countryList').innerHTML = countries.map(c => `<option value="${esc(c)}">`).join('');
  $('cityList').innerHTML = [...new Set(spots.map(s => s.city).filter(Boolean))].sort().map(c => `<option value="${esc(c)}">`).join('');
  const q = $('q').value.trim().toLowerCase(), fc = $('fCat').value, fco = $('fCountry').value;
  const f = { q, country: fco, status };
  const dist = s => here && hasLL(s) ? km(here, s) : Infinity;
  const order = (a, b) => compare(a, b, sortNear ? here : null);
  const open = new Set([...document.querySelectorAll('details.cat[open]')].map(d => d.dataset.c));
  const first = !document.querySelector('details.cat[data-c]');
  const card = s => {
    const u = photoUrl(s), d = dist(s);
    const meta = [[s.city, s.country].filter(Boolean).join(', '), s.rating ? '★'.repeat(s.rating) : '', s.price ? '$'.repeat(s.price) : ''].filter(Boolean).join(' · ');
    const hint = hintFor(s);
    return `<div class="spot${s.eaten ? ' done' : ''}">
      ${u ? `<button class="ph" data-big="${esc(s.id)}" aria-label="View photo"><img src="${u}" alt="" loading="lazy"></button>` : '<div class="ph">No photo</div>'}
      <div><h3>${esc(s.name)}</h3>
      ${s.local && s.local !== s.name ? `<div class="meta local">${esc(s.local)}</div>` : ''}${hint ? `<div class="meta">${esc(hint)}</div>` : ''}
      ${d < Infinity ? `<div class="meta dist">${fmtKm(d)} away</div>` : ''}
      ${meta ? `<div class="meta">${esc(meta)}</div>` : ''}${s.area ? `<div class="meta">${esc(s.area)}</div>` : ''}${s.notes ? `<div class="meta">${esc(s.notes)}</div>` : ''}</div>
      <div class="acts"><button class="eat" data-eat="${esc(s.id)}" aria-pressed="${!!s.eaten}">${s.eaten ? '✓ Eaten' : 'Not eaten yet'}</button>
      <button class="sub" data-menu="dir" aria-expanded="false">Directions</button><button class="sub" data-menu="set" aria-expanded="false">Settings</button></div>
      <div class="submenu" data-panel="dir" hidden>${hasLL(s) ? `<button data-show="${esc(s.id)}">See on my map</button>` : ''}${links(s).map(([t, h]) => `<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${esc(t === 'Directions' ? 'Google directions' : t)}</a>`).join('')}</div>
      <div class="submenu" data-panel="set" hidden><button data-share="${esc(s.id)}">Share</button><button data-edit="${esc(s.id)}">Edit</button></div></div>`;
  };
  // One broken record must never blank the whole list.
  const safe = s => { try { return card(s); } catch (e) { return ''; } };
  let html;
  if (sortNear) {
    const items = spots.filter(s => matches(s, f) && (!fc || (s.cat || UNC) === fc)).sort(order);
    html = items.length ? `<details class="cat" open><summary>Nearest first<small>${items.length} spots</small></summary>${items.map(safe).join('')}</details>` : '';
  } else {
    html = list.filter(c => !fc || c === fc).map(c => {
      const items = spots.filter(s => (s.cat || UNC) === c && matches(s, f)).sort(order);
      if (!items.length && (q || fco || status !== 'all')) return '';
      const isOpen = fc || q || fco || open.has(c) || c === openCat || (first && items.length);
      return `<details class="cat" data-c="${esc(c)}"${isOpen ? ' open' : ''}><summary>${esc(c)}<small>${items.filter(s => !s.eaten).length} to try · ${items.filter(s => s.eaten).length} eaten</small></summary>${
        items.length ? items.map(safe).join('') : '<div class="spot"><div></div><div class="meta">Nothing here yet.</div></div>'}</details>`;
    }).join('');
  }
  $('list').innerHTML = html || '<p class="empty">No spots yet. Press and hold the map, tap “+ Add spot”, or use “Find places”.</p>';
  fillMapList(); refreshMarkers(true);
}
// Opens the lists. A number box passes its own filter ("try", "done", "all") and clears the search, so what you see matches the number you tapped.
function openLists(st) {
  if (st) {
    status = st; $('q').value = ''; $('fCat').value = ''; $('fCountry').value = '';
    document.querySelectorAll('.chip[data-s]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.s === status)));
  }
  setPin(false); render(); $('lists').classList.add('on');
}
function closeLists() { $('lists').classList.remove('on'); closeFab(); }
document.querySelectorAll('.stat[data-open]').forEach(b => b.onclick = () => openLists(b.dataset.open));
$('listsBtn').onclick = () => openLists();
$('listsClose').onclick = closeLists;
$('lists').addEventListener('click', e => { if (e.target === $('lists')) closeLists(); }); // tap the dark area to close

/* ---------- the map (the main page) ---------- */
const HOME = [1.3521, 103.8198]; // where an empty map starts
// In checker mode the map uses a blank tile, so automated checks never request pictures from OpenStreetMap.
const TILES = TEST ? 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
function ensureMap() {
  if (map) return true;
  if (typeof L === 'undefined') { $('map').textContent = 'Map could not load.'; return false; }
  map = L.map('map');
  L.tileLayer(TILES, { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.setView(HOME, 11, { animate: false });
  bindLongPress();
  // the note under the map changes length, which resizes the map: tell the map, or taps land in the wrong place
  if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize({ animate: false })).observe($('map'));
  map.on('popupopen', () => { popupOpen = true; }); map.on('popupclose', () => { popupOpen = false; });
  let t = 0; // moving the map picks the pins nearest its new middle (not while a pop-up is open, which would close it)
  map.on('moveend', () => { if (!mapList || popupOpen) return; clearTimeout(t); t = setTimeout(() => refreshMarkers(false), 200); });
  return true;
}
// The "Pins:" picker above the map. Rebuilt whenever lists change; falls back to "none" if the picked list is gone.
function fillMapList() {
  const sel = $('mapList'), names = allLists();
  if (mapList && !names.includes(mapList)) { mapList = ''; spotlight = null; }
  sel.innerHTML = '<option value="">Pins: none (pick a list)</option>' + names.map(c => `<option value="${esc(c)}"${c === mapList ? ' selected' : ''}>${esc(c)} (${spots.filter(s => (s.cat || UNC) === c && hasLL(s)).length})</option>`).join('');
  sel.value = mapList;
}
function refreshMarkers(force) {
  if (!map) return;
  const r = mapList ? pickPins(spots, mapList, map.getCenter(), mapLimit) : { shown: [], total: 0, unplaced: 0 };
  const sp = spotlight && spots.find(s => s.id === spotlight && hasLL(s));
  const show = sp && !r.shown.includes(sp) ? [...r.shown, sp] : r.shown;
  $('moreBtn').hidden = !(mapList && r.shown.length < r.total); $('moreBtn').textContent = 'Show ' + Math.min(10, r.total - r.shown.length) + ' more';
  $('mapNote').textContent = !mapList ? 'No pins are shown. Pick a list above to see its spots. Press and hold the map to add a spot.'
    : `Showing ${r.shown.length} of ${r.total} in “${mapList}”${r.shown.length < r.total ? ' (nearest to the middle of the map)' : ''}.${r.unplaced ? ' ' + r.unplaced + ' more ' + (r.unplaced === 1 ? 'has' : 'have') + ' no position.' : ''} Red: to try. Green: eaten.`;
  map.invalidateSize({ animate: false }); // the note may have changed the map's height just now; measure right away
  const sig = show.map(s => s.id + (s.eaten ? 'e' : 't')).join(',');
  if (!force && sig === lastSig) return;
  lastSig = sig; layer.clearLayers(); markers.clear();
  show.forEach(s => {
    const m = L.circleMarker([s.lat, s.lng], { radius: 9, weight: 2, color: '#fff', fillColor: s.eaten ? '#2f8f4e' : '#d7392b', fillOpacity: 1 }).addTo(layer);
    const div = document.createElement('div');
    const b = document.createElement('b'); b.textContent = s.name; div.append(b);
    if (s.local && s.local !== s.name) { const l = document.createElement('div'); l.textContent = s.local; div.append(l); }
    const p = document.createElement('div'); p.textContent = [s.cat, s.eaten ? 'Eaten' : 'To try'].filter(Boolean).join(' · '); div.append(p);
    // Directions, plus Naver / Kakao (Korea) or Amap (China) when the spot is there
    const row = document.createElement('div'); row.className = 'poplinks';
    [links(s)[1], ...links(s).slice(3)].forEach(([t, h]) => {
      const a = document.createElement('a'); a.href = h; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = t; row.append(a);
    });
    const ed = document.createElement('button'); ed.type = 'button'; ed.className = 'poped'; ed.textContent = 'Edit';
    ed.onclick = () => { m.closePopup(); openEdit(s); };
    row.append(ed); div.append(row);
    m.bindPopup(div);
    markers.set(s.id, m);
  });
}
function fitAll() {
  if (!map) return;
  const all = spots.filter(hasLL).map(s => [s.lat, s.lng]).concat(here ? [[here.lat, here.lng]] : []);
  if (all.length) map.fitBounds(all, { padding: [30, 30], maxZoom: 15, animate: false }); else map.setView(HOME, 11, { animate: false });
}
// After saving a NEW spot, show it on the map (now if the map is showing, otherwise when you go back to it).
function applyFocus() {
  const m = focusId && markers.get(focusId); focusId = null;
  if (m && map) map.setView(m.getLatLng(), Math.max(map.getZoom() || 0, 16), { animate: false });
}
$('mapList').onchange = () => {
  mapList = $('mapList').value; mapLimit = 10; spotlight = null;
  if (!ensureMap()) return;
  const pts = mapList ? spots.filter(s => (s.cat || UNC) === mapList && hasLL(s)).map(s => [s.lat, s.lng]) : []; // look at the whole list first, then show its 10 nearest
  if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 15, animate: false });
  refreshMarkers(true);
};
$('moreBtn').onclick = () => { mapLimit += 10; refreshMarkers(true); };
function showOnMap(id) {
  closeLists(); showTab('map');
  if (!ensureMap()) return;
  spotlight = id; refreshMarkers(true); // this one spot gets a pin even when its list is not picked
  const m = markers.get(id); if (!m || !map) return;
  map.setView(m.getLatLng(), Math.max(map.getZoom() || 0, 17), { animate: false }); m.openPopup();
}
function showTab(v) {
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', String(x.dataset.v === v)));
  ['map', 'find'].forEach(n => $('v-' + n).hidden = n !== v);
  if (v !== 'map') setPin(false);
  if (v === 'map' && map) { map.invalidateSize(); applyFocus(); }
}
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.v));

/* ---------- my location: the blue dot ---------- */
// Only after you tap. Nothing is saved or sent anywhere; the position lives in memory until you close the app.
const nearLabel = () => { $('nearBtn').textContent = sortNear ? 'Nearest first ✓' : 'Sort by nearest'; };
function drawYou() {
  if (!map || !here) return;
  const ll = [here.lat, here.lng];
  if (!you) {
    youAcc = L.circle(ll, { radius: 1, weight: 1, color: '#2b6cd7', fillColor: '#2b6cd7', fillOpacity: 0.12, interactive: false }).addTo(map);
    you = L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2, fillColor: '#2b6cd7', fillOpacity: 1, interactive: false }).addTo(map);
  } else { you.setLatLng(ll); youAcc.setLatLng(ll); }
  youAcc.setRadius(Math.min(here.acc || 0, 1500) || 1); // pale circle = how accurate the phone says the fix is
  you.bringToFront();
}
$('locBtn').onclick = async () => {
  if (!ensureMap()) return;
  const b = $('locBtn'); b.disabled = true; b.textContent = 'Finding you…';
  try {
    await locate(); drawYou();
    map.setView([here.lat, here.lng], Math.max(map.getZoom() || 0, 16));
    render(); // distances in the lists
  } catch (err) { toast(err.message); }
  b.disabled = false; b.textContent = 'Locate me';
};

/* ---------- putting a pin down, then confirming it ---------- */
// Three ways in, one way out. The ring in the middle of the map is the pin: you can always move the map under it, because
// a phone's GPS (or a finger) can be off. Nothing is saved until you press the confirm button and then Save in the form.
const PIN_MANUAL = 'Move the map until the ring is on the place.';
function setPin(on, msg) {
  pinOn = on; $('pin').hidden = !on; $('pinBar').hidden = !on;
  $('pinBtn').setAttribute('aria-pressed', String(on));
  if (on) $('pinMsg').textContent = msg || PIN_MANUAL;
}
function startPin(lat, lng, msg, minZoom) {
  if (!ensureMap()) return;
  setPin(true, msg); lastPinAt = Date.now();
  map.setView([lat, lng], Math.max(map.getZoom() || 0, minZoom || 16), { animate: false });
}
$('pinBtn').onclick = () => setPin(!pinOn);
$('pinCancel').onclick = () => setPin(false);
$('pinSave').onclick = () => {
  if (!map) return;
  const c = map.getCenter(); setPin(false);
  openEdit(null, { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) });
  toast('Location set. Tap "Fill address from location" to look up the street address.');
};
// 1) "Pin my location": the phone suggests where you are; you check it on the map and confirm (or move it first).
$('pinMineBtn').onclick = async () => {
  if (!ensureMap()) return;
  const b = $('pinMineBtn'); b.disabled = true; b.textContent = 'Finding you…';
  try {
    const h = await locate(true); drawYou();
    const m = Math.round(h.acc || 0);
    startPin(h.lat, h.lng, `Your phone suggests you are here${m ? ' (within about ' + m + ' m)' : ''}.${m > 100 ? ' That is rough.' : ''} GPS can be off: move the map until the ring is exactly on the place, then confirm.`, 17);
  } catch (err) { toast(err.message); }
  b.disabled = false; b.textContent = 'Pin my location';
};
// 2) Press and hold anywhere on the map (a mouse can right-click). The map jumps so the spot you pressed sits under the ring.
function bindLongPress() {
  const el = $('map'); let timer = 0, id = null, sx = 0, sy = 0;
  const stop = () => { clearTimeout(timer); timer = 0; id = null; };
  const pinAt = (x, y) => {
    if (Date.now() - lastPinAt < 1200) return; // phones may send both a long-press and a context-menu event
    const ll = map.mouseEventToLatLng({ clientX: x, clientY: y });
    startPin(ll.lat, ll.lng, 'Pin placed where you pressed. Move the map to fine-tune it, then confirm.', 16);
    if (navigator.vibrate) navigator.vibrate(15);
  };
  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    if (e.target.closest('.leaflet-control, .leaflet-popup, .leaflet-interactive')) return; // pressing a dot or a button is not "add a spot"
    if (id !== null) { stop(); return; } // a second finger: this is a pinch
    id = e.pointerId; sx = e.clientX; sy = e.clientY;
    timer = setTimeout(() => { pinAt(sx, sy); stop(); }, 650);
  }, { passive: true });
  el.addEventListener('pointermove', e => { if (e.pointerId === id && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) stop(); }, { passive: true });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => el.addEventListener(t, stop, { passive: true }));
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (!e.target.closest('.leaflet-control, .leaflet-popup, .leaflet-interactive')) pinAt(e.clientX, e.clientY); });
}

/* ---------- find places (OpenStreetMap Nominatim) ---------- */
let lastFind = 0, found = [];
$('findForm').addEventListener('submit', async e => {
  e.preventDefault();
  const q = $('findQ').value.trim(); if (!q) return;
  if (Date.now() - lastFind < 1500) { toast('One search at a time, please wait a second'); return; }
  lastFind = Date.now();
  const res = $('findRes'); res.innerHTML = '<p class="hint">Searching…</p>';
  try {
    const p = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', namedetails: '1', limit: '12', 'accept-language': 'en' });
    if ($('findNear').checked) {
      const h = await locate(true); // fresh fix every time, so searches never use an old position
      p.set('viewbox', [h.lng - 0.08, h.lat + 0.08, h.lng + 0.08, h.lat - 0.08].map(n => n.toFixed(5)).join(','));
      p.set('bounded', '1');
    }
    const r = await fetch('https://nominatim.openstreetmap.org/search?' + p, { headers: { 'Accept': 'application/json' } });
    if (!r.ok) throw new Error('Search service error ' + r.status);
    const data = await r.json();
    if (!Array.isArray(data)) throw new Error('The search service sent something unexpected. Try again in a moment.');
    found = data.map(d => {
      const a = d.address || {}, nd = d.namedetails || {};
      // English name when OpenStreetMap has one; the name written in the local language is kept too (Naver search, reading signs)
      const en = txt(nd['name:en'], 300), loc = txt(nd['name:ko'] || nd.name, 300);
      const name = en || txt(d.name, 300) || loc || String(d.display_name || '').split(',')[0];
      return { name, local: loc && loc !== name ? loc : '', area: d.display_name, lat: +d.lat, lng: +d.lon,
        city: a.city || a.town || a.village || a.suburb || a.county || '', country: a.country || '', type: (d.type || '').replace(/_/g, ' ') };
    });
    res.innerHTML = found.length ? found.map((f, i) => { const h = hintFor(f);
      return `<div class="res"><div><b>${esc(f.name)}</b>${f.local ? `<div class="meta">${esc(f.local)}</div>` : ''}${h ? `<div class="meta">${esc(h)}</div>` : ''}<div class="meta">${esc([f.type, f.city, f.country].filter(Boolean).join(' · '))}${here ? ' · ' + fmtKm(km(here, f)) : ''}</div></div><button data-pick="${i}">Save</button></div>`; }).join('')
      : '<p class="empty">No results. Try a different spelling, the area name, or add it by hand.</p>';
  } catch (err) { res.innerHTML = `<p class="empty">${esc(err.message || 'Search failed. Check your data connection.')}</p>`; }
});
$('findRes').addEventListener('click', e => {
  const i = e.target.dataset.pick; if (i == null) return;
  const f = found[i]; if (!f) return;
  openEdit(null, { name: f.name, local: f.local, area: f.area, lat: f.lat, lng: f.lng, city: f.city, country: f.country });
});

/* ---------- add / edit ---------- */
function catOptions(sel) {
  $('fC').innerHTML = allLists().map(c => `<option value="${esc(c)}"${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join('') + '<option value="__new">+ New category…</option>';
  $('fNewC').hidden = $('fC').value !== '__new'; // shown when "+ New category…" is the only choice (no categories yet)
}
function showPrev(u) { const p = $('prev'); if (u) { p.src = u; p.hidden = false; $('rmPhoto').hidden = false; } else { p.removeAttribute('src'); p.hidden = true; $('rmPhoto').hidden = true; } }
function openEdit(s, pre) {
  editing = s || null; photoBlob = null; photoRemoved = false;
  if (prevUrl) { URL.revokeObjectURL(prevUrl); prevUrl = ''; }
  const v = s || pre || {};
  $('eTitle').textContent = s ? 'Edit spot' : 'Add spot';
  $('fLink').value = v.link || ''; $('fName').value = v.name || ''; $('fLocal').value = v.local || ''; $('fArea').value = v.area || ''; $('fNotes').value = v.notes || '';
  photoGps = null; $('photoLocBtn').hidden = true; updateRom();
  $('fCity').value = v.city || ''; $('fCountryIn').value = v.country || $('fCountry').value || '';
  $('fRate').value = v.rating || 0; $('fPrice').value = v.price || 0; $('fEat').checked = !!v.eaten;
  $('fLat').value = hasLL(v) ? v.lat : ''; $('fLng').value = hasLL(v) ? v.lng : '';
  $('fPhoto').value = '';
  catOptions(v.cat || $('fCat').value || allLists()[0]);
  showPrev(s ? photoUrl(s) : '');
  $('delBtn').hidden = !s;
  $('edit').classList.add('on');
}
const closeEdit = () => $('edit').classList.remove('on');

function shrink(file) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 1400 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // white behind transparent PNGs (JPEG has no transparency)
      g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      c.toBlob(b => b ? res(b) : rej(new Error('Could not convert photo')), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('This photo format could not be read')); };
    img.src = u;
  });
}
/* Location tag inside a chosen photo. Read from the original file here on the phone; the saved photo is re-drawn
   and loses it, so backups and shares never carry the photo's location. */
const readGps = async file => { try { return gpsFromBytes(await file.slice(0, 262144).arrayBuffer()); } catch (e) { return null; } };
function applyPhotoGps() {
  if (!photoGps) return;
  $('fLat').value = photoGps.lat.toFixed(6); $('fLng').value = photoGps.lng.toFixed(6);
  $('photoLocBtn').hidden = true; toast('Location filled in from the photo');
}
$('photoLocBtn').onclick = applyPhotoGps;
$('fPhoto').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  photoGps = await readGps(f); $('photoLocBtn').hidden = true;
  if (photoGps) { // before the slow resize, so the location appears at once
    if (!$('fLat').value.trim() && !$('fLng').value.trim()) applyPhotoGps(); // no location yet: use the photo's
    else { $('photoLocBtn').hidden = false; toast('This photo has a location. Tap "Use photo location" to use it.'); }
  }
  try {
    photoBlob = await shrink(f); photoRemoved = false;
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    prevUrl = URL.createObjectURL(photoBlob); showPrev(prevUrl);
  } catch (err) { photoBlob = null; toast(err.message); }
});

/* "Fill address": asks OpenStreetMap what is at the coordinates. Only when you tap, at most once a second. Sends only the two numbers. */
$('addrBtn').onclick = async () => {
  const lat = parseFloat($('fLat').value.replace(',', '.')), lng = parseFloat($('fLng').value.replace(',', '.'));
  if (!(Number.isFinite(lat) && Number.isFinite(lng))) { toast('Add a location first: drop a pin, use your location, or pick a photo with one.'); return; }
  if (Date.now() - lastFind < 1500) { toast('One lookup at a time, please wait a second'); return; }
  lastFind = Date.now();
  const b = $('addrBtn'); b.disabled = true; b.textContent = 'Looking up…';
  try {
    const p = new URLSearchParams({ lat: lat.toFixed(6), lon: lng.toFixed(6), format: 'jsonv2', addressdetails: '1', namedetails: '1', zoom: '18', 'accept-language': 'en' });
    const r = await fetch('https://nominatim.openstreetmap.org/reverse?' + p, { headers: { 'Accept': 'application/json' } });
    if (!r.ok) throw new Error('Lookup service error ' + r.status);
    const d = await r.json(); if (d.error || !d.display_name) throw new Error('No address found at this spot');
    const a = d.address || {}, nd = d.namedetails || {};
    $('fArea').value = d.display_name;
    if (!$('fCity').value) $('fCity').value = a.city || a.town || a.village || a.suburb || a.county || '';
    if (!$('fCountryIn').value) $('fCountryIn').value = a.country || '';
    const en = txt(nd['name:en'], 300), loc = txt(nd['name:ko'] || nd.name, 300), nm = en || txt(d.name, 300) || loc;
    if (!$('fName').value.trim() && nm) $('fName').value = nm;
    if (!$('fLocal').value.trim() && loc && loc !== $('fName').value.trim()) $('fLocal').value = loc;
    updateRom(); toast('Address filled in');
  } catch (err) { toast(err.message || 'Lookup failed. Check your data connection.'); }
  b.disabled = false; b.textContent = 'Fill address from location';
};

/* Reading hint under the name fields (Korean names in English letters, plus food words) */
function updateRom() {
  const t = hintFor({ name: $('fName').value, local: $('fLocal').value });
  $('romHint').textContent = t; $('romHint').hidden = !t;
}
$('fName').addEventListener('input', updateRom);
$('fLocal').addEventListener('input', updateRom);
$('rmPhoto').onclick = () => { photoBlob = null; photoRemoved = true; $('fPhoto').value = ''; showPrev(''); };
$('fLink').addEventListener('change', () => {
  const r = parseLink($('fLink').value.trim());
  if (r.name && !$('fName').value) $('fName').value = r.name;
  if (r.lat != null) { $('fLat').value = r.lat; $('fLng').value = r.lng; }
  if (!r.name && r.lat == null && /goo\.gl|maps\.app/.test($('fLink').value)) toast('Short link kept. Type the name, or use “Find places” to get the location.');
});
$('hereBtn').onclick = async () => { try { const h = await locate(true); $('fLat').value = h.lat.toFixed(6); $('fLng').value = h.lng.toFixed(6); toast('Location added'); } catch (e) { toast(e.message); } };
$('fC').addEventListener('change', () => { $('fNewC').hidden = $('fC').value !== '__new'; if (!$('fNewC').hidden) $('fNewC').focus(); });

let saving = false; // a second tap on Save while the first is still being stored must not make a second spot
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  if (saving) return;
  const name = $('fName').value.trim(); if (!name) return;
  saving = true; $('save').disabled = true;
  try { await saveForm(name); } finally { saving = false; $('save').disabled = false; }
});
async function saveForm(name) {
  let cat = $('fC').value;
  if (cat === '__new') { cat = $('fNewC').value.trim(); if (!cat) { toast('Type a category name'); return; } if (!cats.includes(cat)) { cats.push(cat); await putCats().catch(() => {}); } }
  const link = $('fLink').value.trim(), lat = parseFloat($('fLat').value.replace(',', '.')), lng = parseFloat($('fLng').value.replace(',', '.'));
  const s = editing ? { ...editing } : { id: newId(), added: Date.now() };
  Object.assign(s, { name, local: txt($('fLocal').value, 300), cat, area: $('fArea').value.trim(), notes: $('fNotes').value.trim(), city: $('fCity').value.trim(), country: $('fCountryIn').value.trim(),
    rating: +$('fRate').value, price: +$('fPrice').value, eaten: $('fEat').checked, link: safeLink(link), updated: Date.now() });
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) { s.lat = lat; s.lng = lng; } else { delete s.lat; delete s.lng; }
  if (s.eaten && !editing?.eaten) s.eatenOn = Date.now();
  if (photoBlob) s.photo = photoBlob; else if (photoRemoved) delete s.photo;
  try {
    await putSpot(s);
    dropUrl(s.id);
    const isNew = !editing; if (isNew && hasLL(s)) spotlight = s.id; // a spot you just saved gets a pin right away
    const i = spots.findIndex(x => x.id === s.id); if (i >= 0) spots[i] = s; else spots.push(s);
    openCat = s.cat || UNC; closeEdit(); render();
    if (isNew && hasLL(s)) { focusId = s.id; if (!$('v-map').hidden && !$('lists').classList.contains('on')) applyFocus(); }
    toast(link && !s.link ? 'Saved. The link was not kept: only https Google Maps links are accepted.' : 'Saved');
  } catch (err) { toast('Could not save: ' + (err.message || err)); }
}
$('cancel').onclick = closeEdit;
$('delBtn').onclick = async () => {
  const b = $('delBtn');
  if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Delete this spot'; }, 3000); return; }
  const s = editing;
  try { await delSpot(s.id); spots = spots.filter(x => x.id !== s.id); dropUrl(s.id); } catch (e) { toast('Could not delete'); }
  b.dataset.sure = ''; b.textContent = 'Delete this spot'; closeEdit(); render();
};

// Each saved spot shows three buttons: the eaten tick, Directions and Settings. The last two open a small panel under the buttons
// (one at a time per spot); tapping the same button again closes it.
function setMenu(card, which) {
  card.querySelectorAll('[data-menu]').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.menu === which)));
  card.querySelectorAll('[data-panel]').forEach(p => p.hidden = p.dataset.panel !== which);
}
$('list').addEventListener('click', async e => {
  const mb = e.target.closest('[data-menu]');
  if (mb) { const card = mb.closest('.spot'); setMenu(card, mb.getAttribute('aria-expanded') === 'true' ? '' : mb.dataset.menu); return; }
  const t = e.target.closest('[data-eat],[data-edit],[data-big],[data-share],[data-show]'); if (!t) return;
  const s = spots.find(x => x.id === (t.dataset.eat || t.dataset.edit || t.dataset.big || t.dataset.share || t.dataset.show)); if (!s) return;
  if (t.dataset.edit || t.dataset.share || t.dataset.show) { const card = t.closest('.spot'); if (card) setMenu(card, ''); }
  if (t.dataset.edit) openEdit(s);
  if (t.dataset.show) showOnMap(s.id);
  if (t.dataset.big) { $('bigImg').src = photoUrl(s); $('big').hidden = false; }
  if (t.dataset.eat) { s.eaten = !s.eaten; if (s.eaten) s.eatenOn = Date.now(); s.updated = Date.now(); render(); try { await putSpot(s); } catch (err) { toast('Could not save'); } }
  if (t.dataset.share) {
    // Name, address and map link only. Your private notes are never shared.
    const text = [s.name, s.area].filter(Boolean).join('\n') + '\n' + links(s)[0][1];
    try { if (navigator.share) await navigator.share({ title: s.name, text }); else { await navigator.clipboard.writeText(text); toast('Copied'); } }
    catch (err) { if (err.name !== 'AbortError') toast('Could not share'); }
  }
});
$('big').onclick = () => $('big').hidden = true;
$('addBtn').onclick = () => openEdit();
$('q').addEventListener('input', render);
$('fCat').addEventListener('change', render);
$('fCountry').addEventListener('change', render);
document.querySelectorAll('.chip[data-s]').forEach(b => b.onclick = () => { status = b.dataset.s; document.querySelectorAll('.chip[data-s]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); render(); });
$('nearBtn').onclick = async () => {
  if (sortNear) { sortNear = false; $('nearBtn').setAttribute('aria-pressed', 'false'); nearLabel(); render(); return; }
  $('nearBtn').textContent = 'Finding you…';
  try { await locate(); sortNear = true; $('nearBtn').setAttribute('aria-pressed', 'true'); nearLabel(); render(); }
  catch (err) { nearLabel(); toast(err.message); }
};

/* ---------- the + button inside the lists: Add place / Add list ---------- */
function closeFab() { $('fabMenu').hidden = true; $('fab').setAttribute('aria-expanded', 'false'); $('fab').classList.remove('open'); }
$('fab').onclick = () => { const open = $('fabMenu').hidden; $('fabMenu').hidden = !open; $('fab').setAttribute('aria-expanded', String(open)); $('fab').classList.toggle('open', open); };
$('fabPlace').onclick = () => { closeFab(); openEdit(); };
$('fabList').onclick = () => { closeFab(); $('newListName').value = ''; $('newList').classList.add('on'); setTimeout(() => $('newListName').focus(), 60); };
document.addEventListener('click', e => { if (!$('fabMenu').hidden && !e.target.closest('#fab, #fabMenu')) closeFab(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  closeFab();
  if (!document.querySelector('.sheet.on:not(#lists)')) closeLists();
});
$('newListCancel').onclick = () => $('newList').classList.remove('on');
$('newListForm').addEventListener('submit', async e => {
  e.preventDefault();
  const v = txt($('newListName').value, 200); if (!v) return;
  if (catTaken(v)) { toast('That list already exists'); return; }
  cats.push(v); await saveCats(); openCat = v;
  $('newList').classList.remove('on'); render(); toast('List added');
  const d = [...document.querySelectorAll('details.cat')].find(x => x.dataset.c === v);
  if (d) d.scrollIntoView({ block: 'center', behavior: 'smooth' });
});

/* ---------- settings: categories + backup ---------- */
function renderCats() {
  $('catList').innerHTML = cats.map((c, i) => `<div><input type="text" value="${esc(c)}" data-i="${i}" aria-label="Category name"><button data-del="${i}">Delete</button></div>`).join('');
  const n = spots.length, p = spots.filter(s => s.photo).length;
  const last = localStorage.getItem(LS_BACKUP);
  $('backupInfo').textContent = `${n} spots, ${p} photos on this phone. ` + (last ? 'Last backup: ' + new Date(+last).toLocaleDateString() + '.' : 'No backup yet.');
}
async function moveCat(from, to) { for (const s of spots.filter(s => s.cat === from)) { s.cat = to; await putSpot(s).catch(() => {}); } }
$('menuBtn').onclick = () => { renderCats(); $('menu').classList.add('on'); };
const saveCats = () => putCats().catch(() => toast('Could not save categories'));
$('catAdd').onclick = async () => {
  const v = txt($('catNew').value, 200); if (!v) return;
  if (catTaken(v)) { toast('That category already exists'); return; }
  cats.push(v); $('catNew').value = ''; renderCats(); await saveCats();
};
$('catList').addEventListener('click', async e => {
  const i = e.target.dataset.del; if (i == null) return;
  const b = e.target;
  if (b.dataset.sure !== '1') {
    b.dataset.sure = '1'; b.textContent = 'Sure?';
    setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Delete'; }, 3000);
    return;
  }
  const c = cats[i]; cats.splice(i, 1); await moveCat(c, UNC); await saveCats(); renderCats();
});
$('catList').addEventListener('change', async e => {
  const i = e.target.dataset.i; if (i == null) return;
  const old = cats[i], inp = e.target, v = txt(inp.value, 200);
  if (v === old) return;
  if (!v) { inp.value = old; return; }
  if (catTaken(v, old)) { inp.value = old; toast('That category already exists'); return; }
  cats[i] = v; await moveCat(old, v); await saveCats();
});
$('menuDone').onclick = async () => {
  $('menu').classList.remove('on'); pendingBackup = null; $('exportBtn').textContent = 'Save backup file';
  await saveCats(); render();
};

const blobToData = b => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => rej(f.error); f.readAsDataURL(b); });
async function buildBackup() {
  const out = { app: 'foodspots', version: 1, exported: new Date().toISOString(), cats, spots: [] };
  for (const s of spots) { const c = { ...s }; if (s.photo instanceof Blob) c.photo = await blobToData(s.photo); out.spots.push(c); }
  const d = new Date(), name = `yummizz-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  return new File([JSON.stringify(out)], name, { type: 'application/json' });
}
function downloadFile(file) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// iPhone only opens the share sheet right after a tap. Building a big backup can take longer than that, so if the
// phone refuses, the file is kept and the button asks for one more tap (which shares instantly).
$('exportBtn').onclick = async () => {
  const btn = $('exportBtn'), again = !!pendingBackup;
  try {
    const file = pendingBackup || await buildBackup();
    pendingBackup = null; btn.textContent = 'Save backup file';
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'YUMMIZZ backup' }); }
      catch (err) {
        if (err.name === 'AbortError') return;
        if (err.name === 'NotAllowedError' && !again) { pendingBackup = file; btn.textContent = 'Backup ready: tap to save'; toast('Backup ready. Tap the button again to save it.'); return; }
        downloadFile(file);
      }
    } else downloadFile(file);
    localStorage.setItem(LS_BACKUP, Date.now()); renderCats(); toast('Backup ready');
  } catch (err) { pendingBackup = null; btn.textContent = 'Save backup file'; toast('Backup failed: ' + (err.message || err)); }
};
$('importBtn').onclick = () => $('importFile').click();
// Stores what a restore plan says (shared by "Restore from backup" and the Google import). Returns the counts.
async function applyPlan(plan) {
  let added = 0, updated = 0, skipped = plan.skipped;
  for (const s of plan.upserts) {
    try {
      await putSpot(s); dropUrl(s.id);
      const i = spots.findIndex(x => x.id === s.id);
      if (i >= 0) { spots[i] = s; updated++; } else { spots.push(s); added++; }
    } catch (err) { skipped++; }
  }
  cats = plan.cats; await putCats(); renderCats(); render();
  return { added, updated, skipped };
}
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const plan = planRestore(spots, cats, JSON.parse(await f.text()));
    if (!plan.ok) throw new Error(plan.error);
    const { added, updated, skipped } = await applyPlan(plan);
    toast(`Restored: ${added} new, ${updated} updated` + (plan.unchanged ? `, ${plan.unchanged} already up to date` : '') + (skipped ? `, ${skipped} skipped (unreadable)` : ''));
  } catch (err) { toast('Restore failed: ' + (err.message || err)); }
  e.target.value = '';
});

/* ---------- import from Google Maps saved places (files from Google Takeout; read here, nothing is uploaded) ---------- */
$('gBtn').onclick = () => $('gFile').click();
$('gBtn2').onclick = () => $('gFile').click();
$('gFile').addEventListener('change', async e => {
  const files = [...e.target.files].slice(0, 60);
  try {
    const read = [];
    for (const f of files) if (f.size <= 25e6) read.push({ name: f.name, text: await f.text() });
    const g = parseGoogleSaved(read);
    if (!g.found) { toast('No saved places found in those files. Pick the .csv files from the "Saved" folder, or "Saved Places.json".'); return; }
    const plan = planRestore(spots, cats, g.backup), { added, skipped } = await applyPlan(plan);
    toast(`Google import: ${added} new` + (plan.unchanged ? `, ${plan.unchanged} already here` : '') + (skipped + g.skippedRows ? `, ${skipped + g.skippedRows} skipped` : '') +
      (g.noPosition ? `. ${g.noPosition} have no position (Google leaves it out of list files): they show in your lists, not on the map.` : '.') + (g.skippedFiles.length ? ` Ignored: ${g.skippedFiles.slice(0, 3).join(', ')}.` : ''));
  } catch (err) { toast('Import failed: ' + (err.message || err)); }
  e.target.value = '';
});

/* ---------- start ---------- */
(async () => {
  try { await load(); } catch (e) { toast('Storage unavailable: ' + (e.message || e)); }
  ensureMap(); render(); fitAll();
  if (!TEST) {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  document.documentElement.dataset.ready = '1'; // the checker waits for this
})();
})();
