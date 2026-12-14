'use strict';
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const UNC = 'Uncategorised';
const DEF_CATS = ['Want to try', 'Hawker / street food', 'Cafés', 'Restaurants', 'Desserts'];
let spots = [], cats = [...DEF_CATS], status = 'all', editing = null, photoBlob = null, photoRemoved = false;
let openCat = null, here = null, sortNear = false, map = null, layer = null, prevUrl = '', pendingBackup = null;
// my-location state: blue dot, live watch, whether the map should keep centring on me
let you = null, youAcc = null, watchId = null, following = false, autoCenter = false, firstFix = false, holdView = false, lastListPos = null;
let photoGps = null, pinOn = false; // location read from a chosen photo; "drop pin" mode on the map
const urls = new Map();

const toast = t => { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 2800); };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- storage (IndexedDB, on this phone only) ---------- */
let dbp;
function idb() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('foodspots', 1);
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

/* ---------- helpers ---------- */
function allCats() {
  const set = [...new Set(cats)];
  spots.forEach(s => { if (s.cat && !set.includes(s.cat)) set.push(s.cat); });
  if (spots.some(s => !s.cat || s.cat === UNC) && !set.includes(UNC)) set.push(UNC);
  return set;
}
function photoUrl(s) {
  if (!(s.photo instanceof Blob)) return '';
  if (!urls.has(s.id)) urls.set(s.id, URL.createObjectURL(s.photo));
  return urls.get(s.id);
}
function dropUrl(id) { if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); } }
const hasLL = s => Number.isFinite(s.lat) && Number.isFinite(s.lng);
// Only keep Google Maps links (https). Anything else would show up under a "Google Maps" button.
function safeLink(u) {
  try {
    const x = new URL(String(u || '').trim()), h = x.hostname.toLowerCase();
    if (x.protocol !== 'https:') return '';
    return /(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(h) || /(^|\.)(goo\.gl|g\.page|g\.co)$/.test(h) ? x.href : '';
  } catch (e) { return ''; }
}
// Turns any stored or restored record into a safe one (right types, limited ranges). Returns null if it is unusable.
const txt = (v, max) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const whole = (v, lo, hi) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : 0;
const stamp = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
function clean(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id || raw.id.length > 100) return null;
  const name = txt(raw.name, 300); if (!name) return null;
  const s = { id: raw.id, name, local: txt(raw.local, 300), cat: txt(raw.cat, 200), area: txt(raw.area, 600), notes: txt(raw.notes, 20000), city: txt(raw.city, 200), country: txt(raw.country, 200),
    rating: whole(raw.rating, 0, 5), price: whole(raw.price, 0, 4), eaten: raw.eaten === true, link: safeLink(raw.link), added: stamp(raw.added), updated: stamp(raw.updated) };
  if (stamp(raw.eatenOn)) s.eatenOn = raw.eatenOn;
  if (typeof raw.lat === 'number' && typeof raw.lng === 'number' && Math.abs(raw.lat) <= 90 && Math.abs(raw.lng) <= 180) { s.lat = raw.lat; s.lng = raw.lng; }
  if (raw.photo instanceof Blob) s.photo = raw.photo;
  return s;
}
/* ---------- Korean help: names in English letters + common food words (all offline, approximate) ---------- */
const HANGUL = /[가-힣]/;
const R_INI = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const R_MED = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const R_FIN = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
// the same final sounds when the next syllable starts with a vowel (they move over: 한국어 = han-gu-geo)
const R_LINK = ['', 'g', 'kk', 'ks', 'n', 'nj', 'n', 'd', 'r', 'lg', 'lm', 'lb', 'ls', 'lt', 'lp', 'r', 'm', 'b', 'bs', 's', 'ss', 'ng', 'j', 'ch', 'k', 't', 'p', ''];
function romanize(t) {
  const chars = [...String(t)];
  let out = '', cap = true, carry = '';
  chars.forEach((ch, i) => {
    const c = ch.codePointAt(0) - 0xAC00;
    if (c < 0 || c > 11171) { out += ch; cap = /[\s/(\-·,.]/.test(ch); return; } // not Hangul: keep as is
    const ini = Math.floor(c / 588), med = Math.floor((c % 588) / 28), fin = c % 28;
    const n = chars[i + 1] ? chars[i + 1].codePointAt(0) - 0xAC00 : -1;
    const link = fin && fin !== 21 && n >= 0 && n <= 11171 && Math.floor(n / 588) === 11; // next syllable starts with a vowel
    let syl = carry + R_INI[ini] + R_MED[med] + (link ? '' : R_FIN[fin]);
    carry = link ? R_LINK[fin] : '';
    if (cap) syl = syl[0].toUpperCase() + syl.slice(1);
    out += syl; cap = false;
  });
  return out;
}
// Common food and shop words. Longer words first, so 순두부 wins over 두부. Only a hint, not a translation.
const GLOSS = Object.entries({
  '국밥': 'rice soup', '냉면': 'cold noodles', '막국수': 'buckwheat noodles', '칼국수': 'knife-cut noodle soup', '수제비': 'hand-torn dough soup',
  '삼겹살': 'pork belly', '갈비': 'ribs', '불고기': 'marinated beef', '비빔밥': 'mixed rice bowl', '김밥': 'seaweed rice rolls', '떡볶이': 'spicy rice cakes',
  '순대': 'blood sausage', '치킨': 'fried chicken', '족발': 'pig trotters', '보쌈': 'boiled pork wraps', '곱창': 'intestines (grilled)', '설렁탕': 'ox-bone soup',
  '곰탕': 'beef bone soup', '삼계탕': 'ginseng chicken soup', '순두부': 'soft tofu stew', '두부': 'tofu', '찌개': 'stew', '전골': 'hot pot', '볶음밥': 'fried rice',
  '짜장면': 'black bean noodles', '짬뽕': 'spicy seafood noodle soup', '탕수육': 'sweet and sour pork', '라멘': 'ramen', '우동': 'udon', '소바': 'soba', '스시': 'sushi', '초밥': 'sushi',
  '돈까스': 'pork cutlet', '돈가스': 'pork cutlet', '카페': 'cafe', '커피': 'coffee', '베이커리': 'bakery', '빵': 'bread', '디저트': 'dessert', '빙수': 'shaved ice', '호떡': 'sweet filled pancake',
  '붕어빵': 'fish-shaped pastry', '포장마차': 'street tent bar', '횟집': 'raw fish restaurant', '물회': 'cold raw fish soup', '해장국': 'hangover soup', '맛집': 'well-known restaurant',
  '식당': 'restaurant', '분식': 'snack food', '고기': 'meat', '구이': 'grilled', '찜': 'steamed', '볶음': 'stir-fried', '닭갈비': 'spicy stir-fried chicken', '닭': 'chicken', '오리': 'duck',
  '양꼬치': 'lamb skewers', '마라탕': 'mala soup', '피자': 'pizza', '햄버거': 'burger', '파스타': 'pasta', '술집': 'bar', '주점': 'pub', '호프': 'beer pub', '이자카야': 'izakaya',
  '만두': 'dumplings', '죽': 'porridge', '김치': 'kimchi', '감자탕': 'pork bone stew', '부대찌개': 'army stew', '육회': 'beef tartare', '게장': 'marinated crab', '낙지': 'small octopus',
  '오징어': 'squid', '대게': 'snow crab', '장어': 'eel', '전복': 'abalone', '한우': 'Korean beef', '흑돼지': 'black pork', '본점': 'main branch', '막걸리': 'rice wine', '치즈': 'cheese'
}).sort((a, b) => b[0].length - a[0].length);
function hintFor(s) {
  const k = [s.local, s.name].find(x => x && HANGUL.test(x)); if (!k) return '';
  const hit = [];
  for (const [w, m] of GLOSS) if (k.includes(w) && !hit.some(h => h[0].includes(w))) hit.push([w, m]);
  return romanize(k) + (hit.length ? ' · ' + hit.slice(0, 3).map(h => h[1]).join(', ') : '');
}
function km(a, b) {
  const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const fmtKm = d => d < 1 ? Math.round(d * 1000) + ' m' : d < 100 ? d.toFixed(1) + ' km' : Math.round(d) + ' km';
function region(s) {
  const c = (s.country || '').toLowerCase();
  if (/korea|한국|대한민국/.test(c)) return 'kr';
  if (/china|中国|prc/.test(c) && !/taiwan|hong kong|macau/.test(c)) return 'cn';
  // Guess from coordinates only when no country is set. The boxes are tight on purpose so Fukuoka and Tsushima (Japan) stay out.
  if (!c && hasLL(s)) {
    const { lat, lng } = s;
    if ((lat > 34 && lat < 38.7 && lng > 124.5 && lng < 128.5) || (lat > 34.8 && lat < 38.7 && lng >= 128.5 && lng < 129.7) || (lat > 33 && lat < 33.7 && lng > 126 && lng < 127.1)) return 'kr';
  }
  return '';
}
function links(s) {
  const q = [s.name, s.area || s.city].filter(Boolean).join(' ');
  const ll = hasLL(s) ? s.lat + ',' + s.lng : '';
  const out = [];
  out.push(['Google Maps', safeLink(s.link) || 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(ll || q)]);
  out.push(['Directions', 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(ll || q)]);
  out.push(['Apple Maps', 'https://maps.apple.com/?q=' + encodeURIComponent(s.name) + (ll ? '&ll=' + ll : '&address=' + encodeURIComponent(q))]);
  const r = region(s);
  if (r === 'kr') {
    // Naver finds places far better by their Korean name than by a romanised one
    out.push(['Naver Map', 'https://map.naver.com/p/search/' + encodeURIComponent(s.local || q)]);
    if (ll) out.push(['Kakao Map', 'https://map.kakao.com/link/map/' + encodeURIComponent(s.local || s.name) + ',' + ll]);
  }
  if (r === 'cn' && ll) out.push(['Amap 高德', 'https://uri.amap.com/marker?position=' + s.lng + ',' + s.lat + '&name=' + encodeURIComponent(s.name) + '&coordinate=wgs84&callnative=1']);
  return out;
}
function parseLink(u) {
  const r = {};
  try {
    const url = new URL(u);
    const m = url.pathname.match(/\/place\/([^/]+)/);
    if (m) r.name = decodeURIComponent(m[1].replace(/\+/g, ' '));
    let c = u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const q = url.searchParams.get('q') || url.searchParams.get('query');
    if (!c && q) { const k = q.match(/^(-?\d+\.\d+),\s*(-?\d+\.\d+)$/); if (k) c = k; else if (!r.name) r.name = q; }
    if (c) { r.lat = +c[1]; r.lng = +c[2]; }
  } catch (e) {}
  return r;
}
const geoMsg = e => e && e.code === 1 ? 'Location permission is off. Turn it on in your phone settings for this app.' : 'Could not get your location';
function locate() {
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej(new Error('Location not supported'));
    navigator.geolocation.getCurrentPosition(
      p => { here = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; res(here); },
      e => rej(new Error(geoMsg(e))),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}

/* ---------- list view ---------- */
function fillSelect(el, items, allLabel) {
  const cur = el.value;
  el.innerHTML = `<option value="">${allLabel}</option>` + items.map(c => `<option value="${esc(c)}"${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('');
}
function render() {
  $('sTotal').textContent = spots.length;
  $('sDone').textContent = spots.filter(s => s.eaten).length;
  $('sTry').textContent = spots.filter(s => !s.eaten).length;
  const list = allCats();
  const countries = [...new Set(spots.map(s => s.country).filter(Boolean))].sort();
  fillSelect($('fCat'), list, 'All categories');
  fillSelect($('fCountry'), countries, 'All countries');
  $('countryList').innerHTML = countries.map(c => `<option value="${esc(c)}">`).join('');
  $('cityList').innerHTML = [...new Set(spots.map(s => s.city).filter(Boolean))].sort().map(c => `<option value="${esc(c)}">`).join('');
  const q = $('q').value.trim().toLowerCase(), fc = $('fCat').value, fco = $('fCountry').value;
  const show = s => (!fco || s.country === fco) && (status === 'all' || (status === 'done') === !!s.eaten) &&
    (!q || [s.name, s.local, s.area, s.notes, s.city, s.country].join(' ').toLowerCase().includes(q));
  const dist = s => here && hasLL(s) ? km(here, s) : Infinity;
  const order = (a, b) => sortNear ? dist(a) - dist(b) : (a.eaten - b.eaten) || ((b.rating || 0) - (a.rating || 0)) || a.name.localeCompare(b.name);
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
      ${meta ? `<div class="meta">${esc(meta)}</div>` : ''}${s.area ? `<div class="meta">${esc(s.area)}</div>` : ''}${s.notes ? `<div class="meta">${esc(s.notes)}</div>` : ''}
      <div class="acts"><button class="eat" data-eat="${esc(s.id)}" aria-pressed="${!!s.eaten}">${s.eaten ? '✓ Eaten' : 'Not eaten yet'}</button>
      ${links(s).map(([t, h]) => `<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`).join('')}
      <button data-share="${esc(s.id)}">Share</button><button data-edit="${esc(s.id)}">Edit</button></div></div></div>`;
  };
  // One broken record must never blank the whole list.
  const safe = s => { try { return card(s); } catch (e) { return ''; } };
  let html;
  if (sortNear) {
    const items = spots.filter(s => show(s) && (!fc || (s.cat || UNC) === fc)).sort(order);
    html = items.length ? `<details class="cat" open><summary>Nearest first<small>${items.length} spots</small></summary>${items.map(safe).join('')}</details>` : '';
  } else {
    html = list.filter(c => !fc || c === fc).map(c => {
      const items = spots.filter(s => (s.cat || UNC) === c && show(s)).sort(order);
      if (!items.length && (q || fco || status !== 'all')) return '';
      const isOpen = fc || q || fco || open.has(c) || c === openCat || (first && items.length);
      return `<details class="cat" data-c="${esc(c)}"${isOpen ? ' open' : ''}><summary>${esc(c)}<small>${items.filter(s => !s.eaten).length} to try · ${items.filter(s => s.eaten).length} eaten</small></summary>${
        items.length ? items.map(safe).join('') : '<div class="spot"><div></div><div class="meta">Nothing here yet.</div></div>'}</details>`;
    }).join('');
  }
  $('list').innerHTML = html || '<p class="empty">No spots yet. Tap “+ Add spot” or use “Find places”.</p>';
  if (map && !$('v-map').hidden && !holdView) drawMap(); // holdView = live location update: only the list changes, map and open popups stay put
}

/* ---------- map view ---------- */
function drawMap() {
  if (typeof L === 'undefined') { $('map').textContent = 'Map could not load.'; return; }
  if (!map) {
    map = L.map('map');
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(map);
    layer = L.layerGroup().addTo(map);
    map.on('dragstart', () => { autoCenter = false; }); // you moved the map by hand: stop re-centring (tracking carries on)
  }
  layer.clearLayers();
  const pts = spots.filter(hasLL);
  pts.forEach(s => {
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
    div.append(row);
    m.bindPopup(div);
  });
  const all = pts.map(s => [s.lat, s.lng]).concat(here ? [[here.lat, here.lng]] : []);
  if (following && here) map.setView([here.lat, here.lng], Math.max(map.getZoom() || 0, 16));
  else if (all.length) map.fitBounds(all, { padding: [30, 30], maxZoom: 15 });
  else map.setView([1.3521, 103.8198], 11);
  drawYou();
  setTimeout(() => map.invalidateSize(), 50);
}

/* ---------- my location: "Locate me" (one fix) and "Follow me" (live) ---------- */
// Only runs after you tap. Nothing is saved or sent anywhere; the position lives in memory until you close the app.
const nearLabel = () => { $('nearBtn').textContent = !sortNear ? 'Sort by nearest' : following ? 'Nearest first · live ✓' : 'Nearest first ✓'; };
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
function redrawKeepingView() { holdView = true; try { render(); } finally { holdView = false; } }
function gotFix(p) {
  here = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy };
  drawYou();
  if (map && !$('v-map').hidden && autoCenter) {
    const ll = [here.lat, here.lng];
    if (firstFix) { map.setView(ll, Math.max(map.getZoom() || 0, 16)); firstFix = false; } else map.panTo(ll);
  }
  // refresh distances (and the nearest-first order) once you have moved about 10 m
  if (!lastListPos || km(lastListPos, here) > 0.01) { lastListPos = { lat: here.lat, lng: here.lng }; redrawKeepingView(); }
}
function watch() {
  if (watchId != null || !navigator.geolocation) return;
  watchId = navigator.geolocation.watchPosition(gotFix, e => { if (e && e.code === 1) { stopFollow(); toast(geoMsg(e)); } },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}
function unwatch() { if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId); watchId = null; }
function startFollow() {
  if (!navigator.geolocation) { toast('Location not supported'); return; }
  following = true; autoCenter = true; firstFix = true; lastListPos = null;
  $('followBtn').setAttribute('aria-pressed', 'true'); $('followBtn').textContent = 'Following ✓';
  $('liveTag').hidden = false; nearLabel(); watch();
  toast('Following your location. Tap again to stop.');
}
function stopFollow() {
  unwatch(); following = false; autoCenter = false; firstFix = false; lastListPos = null;
  $('followBtn').setAttribute('aria-pressed', 'false'); $('followBtn').textContent = 'Follow me';
  $('liveTag').hidden = true; nearLabel();
}
$('followBtn').onclick = () => following ? stopFollow() : startFollow();
$('liveTag').onclick = () => { stopFollow(); toast('Stopped following'); };
// Save battery: pause the live GPS while the app is in the background, pick it up again when you come back.
document.addEventListener('visibilitychange', () => { if (!following) return; if (document.hidden) unwatch(); else watch(); });
$('locBtn').onclick = async () => {
  if (!map) return;
  const b = $('locBtn'); b.disabled = true; b.textContent = 'Finding you…';
  try {
    await locate(); drawYou();
    autoCenter = following; firstFix = false;
    map.setView([here.lat, here.lng], Math.max(map.getZoom() || 0, 16));
    redrawKeepingView();
  } catch (err) { toast(err.message); }
  b.disabled = false; b.textContent = 'Locate me';
};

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
      const h = await locate(); // fresh fix every time (the phone caches it for 60 s), so searches never use an old position
      p.set('viewbox', [h.lng - 0.08, h.lat + 0.08, h.lng + 0.08, h.lat - 0.08].map(n => n.toFixed(5)).join(','));
      p.set('bounded', '1');
    }
    const r = await fetch('https://nominatim.openstreetmap.org/search?' + p, { headers: { 'Accept': 'application/json' } });
    if (!r.ok) throw new Error('Search service error ' + r.status);
    const data = await r.json();
    found = data.map(d => {
      const a = d.address || {}, nd = d.namedetails || {};
      // English name when OpenStreetMap has one; the name written in the local language is kept too (Naver search, reading signs)
      const en = txt(nd['name:en'], 300), loc = txt(nd['name:ko'] || nd.name, 300);
      const name = en || txt(d.name, 300) || loc || d.display_name.split(',')[0];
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
  const f = found[i];
  openEdit(null, { name: f.name, local: f.local, area: f.area, lat: f.lat, lng: f.lng, city: f.city, country: f.country });
});

/* ---------- add / edit ---------- */
function catOptions(sel) {
  $('fC').innerHTML = allCats().map(c => `<option value="${esc(c)}"${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join('') + '<option value="__new">+ New category…</option>';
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
  catOptions(v.cat || $('fCat').value || allCats()[0]);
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
/* Location tag inside a JPEG photo (EXIF GPS). Read here, on the phone, from the original file; the saved photo is re-drawn
   and loses it, so backups and shares never carry the photo's location. Returns { lat, lng } or null. */
function gpsFromTiff(v, t) {
  const le = v.getUint16(t) === 0x4949, u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le);
  if (u16(t + 2) !== 42) return null;
  const find = (ifd, tag) => { const n = u16(ifd); for (let i = 0; i < n; i++) { const e = ifd + 2 + i * 12; if (u16(e) === tag) return e; } return -1; };
  const g = find(t + u32(t + 4), 0x8825); if (g < 0) return null;
  const gps = t + u32(g + 8);
  const ref = tag => { const e = find(gps, tag); return e < 0 ? '' : String.fromCharCode(v.getUint8(e + 8)); };
  const dms = tag => { const e = find(gps, tag); if (e < 0) return NaN; const p = t + u32(e + 8); const r = i => u32(p + i * 8) / (u32(p + i * 8 + 4) || 1); return r(0) + r(1) / 60 + r(2) / 3600; };
  let lat = dms(2), lng = dms(4);
  if (ref(1) === 'S') lat = -lat;
  if (ref(3) === 'W') lng = -lng;
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng) ? { lat, lng } : null;
}
async function readGps(file) {
  try {
    const v = new DataView(await file.slice(0, 262144).arrayBuffer());
    if (v.getUint16(0) !== 0xFFD8) return null; // JPEG only
    let o = 2;
    while (o + 4 < v.byteLength && v.getUint8(o) === 0xFF) {
      const marker = v.getUint8(o + 1), len = v.getUint16(o + 2);
      if (marker === 0xE1 && v.getUint32(o + 4) === 0x45786966) return gpsFromTiff(v, o + 10); // "Exif"
      if (marker === 0xDA) return null; // image data starts: no EXIF
      o += 2 + len;
    }
  } catch (e) {}
  return null;
}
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

/* "Fill address": asks OpenStreetMap what is at the coordinates. Only when you tap, at most once a second. */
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
$('hereBtn').onclick = async () => { try { const h = await locate(); $('fLat').value = h.lat.toFixed(6); $('fLng').value = h.lng.toFixed(6); toast('Location added'); } catch (e) { toast(e.message); } };
$('fC').addEventListener('change', () => { $('fNewC').hidden = $('fC').value !== '__new'; if (!$('fNewC').hidden) $('fNewC').focus(); });

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('fName').value.trim(); if (!name) return;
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
    const i = spots.findIndex(x => x.id === s.id); if (i >= 0) spots[i] = s; else spots.push(s);
    openCat = s.cat || UNC; closeEdit(); render();
    toast(link && !s.link ? 'Saved. The link was not kept: only https Google Maps links are accepted.' : 'Saved');
  } catch (err) { toast('Could not save: ' + (err.message || err)); }
});
$('cancel').onclick = closeEdit;
$('delBtn').onclick = async () => {
  const b = $('delBtn');
  if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to delete'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Delete this spot'; }, 3000); return; }
  const s = editing;
  try { await delSpot(s.id); spots = spots.filter(x => x.id !== s.id); dropUrl(s.id); } catch (e) { toast('Could not delete'); }
  b.dataset.sure = ''; b.textContent = 'Delete this spot'; closeEdit(); render();
};

$('list').addEventListener('click', async e => {
  const t = e.target.closest('[data-eat],[data-edit],[data-big],[data-share]'); if (!t) return;
  const s = spots.find(x => x.id === (t.dataset.eat || t.dataset.edit || t.dataset.big || t.dataset.share)); if (!s) return;
  if (t.dataset.edit) openEdit(s);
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
document.querySelectorAll('.chip[data-s]').forEach(b => b.onclick = () => { status = b.dataset.s; document.querySelectorAll('.chip[data-s]').forEach(x => x.setAttribute('aria-pressed', x === b)); render(); });
$('nearBtn').onclick = async () => {
  if (sortNear) { sortNear = false; $('nearBtn').setAttribute('aria-pressed', 'false'); nearLabel(); render(); return; }
  $('nearBtn').textContent = 'Finding you…';
  try { await locate(); sortNear = true; $('nearBtn').setAttribute('aria-pressed', 'true'); nearLabel(); render(); }
  catch (err) { nearLabel(); toast(err.message); }
};

/* ---------- drop a pin on the map, then save a spot there ---------- */
function setPin(on) {
  pinOn = on; $('pin').hidden = !on; $('pinBar').hidden = !on;
  $('pinBtn').setAttribute('aria-pressed', String(on));
}
$('pinBtn').onclick = () => setPin(!pinOn);
$('pinCancel').onclick = () => setPin(false);
$('pinSave').onclick = () => {
  if (!map) return;
  const c = map.getCenter(); setPin(false);
  openEdit(null, { lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) });
  toast('Pin set. Tap "Fill address from location" to look up the street address.');
};

/* ---------- the + button: Add place / Add list ---------- */
function closeFab() { $('fabMenu').hidden = true; $('fab').setAttribute('aria-expanded', 'false'); $('fab').classList.remove('open'); }
$('fab').onclick = () => { const open = $('fabMenu').hidden; $('fabMenu').hidden = !open; $('fab').setAttribute('aria-expanded', String(open)); $('fab').classList.toggle('open', open); };
$('fabPlace').onclick = () => { closeFab(); openEdit(); };
$('fabList').onclick = () => { closeFab(); $('listName').value = ''; $('listSheet').classList.add('on'); setTimeout(() => $('listName').focus(), 60); };
document.addEventListener('click', e => { if (!$('fabMenu').hidden && !e.target.closest('#fab, #fabMenu')) closeFab(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeFab(); });
$('listCancel').onclick = () => $('listSheet').classList.remove('on');
$('listForm').addEventListener('submit', async e => {
  e.preventDefault();
  const v = txt($('listName').value, 200); if (!v) return;
  if (catExists(v)) { toast('That list already exists'); return; }
  cats.push(v); await saveCats(); openCat = v;
  $('listSheet').classList.remove('on'); render(); toast('List added');
  const d = [...document.querySelectorAll('details.cat')].find(x => x.dataset.c === v);
  if (d) d.scrollIntoView({ block: 'center', behavior: 'smooth' });
});

/* ---------- tabs ---------- */
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  ['list', 'map', 'find'].forEach(v => $('v-' + v).hidden = v !== b.dataset.v);
  if (b.dataset.v !== 'map') setPin(false);
  $('fab').hidden = b.dataset.v !== 'list'; closeFab(); // the + button lives on the List tab
  if (b.dataset.v === 'map') drawMap();
});

/* ---------- settings: categories + backup ---------- */
function renderCats() {
  $('catList').innerHTML = cats.map((c, i) => `<div><input type="text" value="${esc(c)}" data-i="${i}" aria-label="Category name"><button data-del="${i}">Delete</button></div>`).join('');
  const n = spots.length, p = spots.filter(s => s.photo).length;
  const last = localStorage.getItem('foodspots.lastBackup');
  $('backupInfo').textContent = `${n} spots, ${p} photos on this phone. ` + (last ? 'Last backup: ' + new Date(+last).toLocaleDateString() + '.' : 'No backup yet.');
}
async function moveCat(from, to) { for (const s of spots.filter(s => s.cat === from)) { s.cat = to; await putSpot(s).catch(() => {}); } }
$('menuBtn').onclick = () => { renderCats(); $('menu').classList.add('on'); };
// Category names are unique, ignoring upper/lower case. `except` is the name being renamed.
const catExists = (v, except) => v.toLowerCase() === UNC.toLowerCase() || allCats().some(c => c !== except && c.toLowerCase() === v.toLowerCase());
const saveCats = () => putCats().catch(() => toast('Could not save categories'));
$('catAdd').onclick = async () => {
  const v = txt($('catNew').value, 200); if (!v) return;
  if (catExists(v)) { toast('That category already exists'); return; }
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
  if (catExists(v, old)) { inp.value = old; toast('That category already exists'); return; }
  cats[i] = v; await moveCat(old, v); await saveCats();
});
$('menuDone').onclick = async () => {
  $('menu').classList.remove('on'); pendingBackup = null; $('exportBtn').textContent = 'Save backup file';
  await saveCats(); render();
};

const blobToData = b => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => rej(f.error); f.readAsDataURL(b); });
// Only real image data URLs are accepted from a backup file. Returns null for anything else; throws if the base64 is corrupt.
function dataToBlob(d) {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(d);
  if (!m) return null;
  const bin = atob(m[2]), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: m[1] });
}
async function buildBackup() {
  const out = { app: 'foodspots', version: 1, exported: new Date().toISOString(), cats, spots: [] };
  for (const s of spots) { const c = { ...s }; if (s.photo instanceof Blob) c.photo = await blobToData(s.photo); out.spots.push(c); }
  const d = new Date(), name = `food-spots-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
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
      try { await navigator.share({ files: [file], title: 'Food spots backup' }); }
      catch (err) {
        if (err.name === 'AbortError') return;
        if (err.name === 'NotAllowedError' && !again) { pendingBackup = file; btn.textContent = 'Backup ready: tap to save'; toast('Backup ready. Tap the button again to save it.'); return; }
        downloadFile(file);
      }
    } else downloadFile(file);
    localStorage.setItem('foodspots.lastBackup', Date.now()); renderCats(); toast('Backup ready');
  } catch (err) { pendingBackup = null; btn.textContent = 'Save backup file'; toast('Backup failed: ' + (err.message || err)); }
};
$('importBtn').onclick = () => $('importFile').click();
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!d || d.app !== 'foodspots' || !Array.isArray(d.spots)) throw new Error('Not a Food spots backup file');
    let added = 0, updated = 0, skipped = 0;
    for (const raw of d.spots) {
      try {
        const s = clean(raw && typeof raw === 'object' ? { ...raw, photo: null } : null);
        if (!s) { skipped++; continue; }
        if (typeof raw.photo === 'string') { try { const p = dataToBlob(raw.photo); if (p) s.photo = p; } catch (e) {} }
        const cur = spots.find(x => x.id === s.id);
        if (cur && (cur.updated || 0) >= (s.updated || 0)) continue;
        await putSpot(s); dropUrl(s.id);
        if (cur) { spots[spots.indexOf(cur)] = s; updated++; } else { spots.push(s); added++; }
      } catch (e) { skipped++; }
    }
    (Array.isArray(d.cats) ? d.cats : []).forEach(c => { c = txt(c, 200); if (c && c.toLowerCase() !== UNC.toLowerCase() && !cats.some(x => x.toLowerCase() === c.toLowerCase())) cats.push(c); });
    await putCats(); renderCats(); render();
    toast(`Restored: ${added} new, ${updated} updated` + (skipped ? `, ${skipped} skipped (unreadable)` : ''));
  } catch (err) { toast('Restore failed: ' + (err.message || err)); }
  e.target.value = '';
});

/* ---------- start ---------- */
(async () => {
  try { await load(); } catch (e) { toast('Storage unavailable: ' + (e.message || e)); }
  render();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
})();
