'use strict';
/* YUMMIZZ: the "thinking" part of the app (no buttons, no screen, no storage).
   Everything here is a plain function that takes data in and gives data back, so the independent checker in
   /tests can run it directly and prove it behaves. app.js (the screen) only calls these. */
(function (root) {
const UNC = 'Uncategorised';
const DEF_CATS = ['Want to try', 'Hawker / street food', 'Cafés', 'Restaurants', 'Desserts'];

/* ---------- safe text and records ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Trim, cut to `max`, then make sure the cut did not leave a trailing space or half an emoji (so cleaning twice gives the same text).
function txt(v, max) {
  if (typeof v !== 'string') return '';
  let s = v.trim().slice(0, max);
  for (;;) { // each round only ever shortens the text, so this stops; the result is stable when cleaned again
    const t = s.replace(/[\uD800-\uDBFF]$/, '').trim();
    if (t === s) return s;
    s = t;
  }
}
const whole = (v, lo, hi) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : 0;
const stamp = v => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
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
function clean(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id || raw.id.length > 100) return null;
  const name = txt(raw.name, 300); if (!name) return null;
  const s = { id: raw.id, name, local: txt(raw.local, 300), cat: txt(raw.cat, 200), area: txt(raw.area, 600), notes: txt(raw.notes, 20000), city: txt(raw.city, 200), country: txt(raw.country, 200),
    rating: whole(raw.rating, 0, 5), price: whole(raw.price, 0, 4), eaten: raw.eaten === true, link: safeLink(raw.link), added: stamp(raw.added), updated: stamp(raw.updated) };
  if (stamp(raw.eatenOn)) s.eatenOn = raw.eatenOn;
  if (typeof raw.lat === 'number' && typeof raw.lng === 'number' && Math.abs(raw.lat) <= 90 && Math.abs(raw.lng) <= 180) { s.lat = raw.lat; s.lng = raw.lng; }
  if (typeof Blob !== 'undefined' && raw.photo instanceof Blob) s.photo = raw.photo;
  return s;
}

/* ---------- categories ("lists") ---------- */
function allCats(spots, cats) {
  const set = [...new Set(cats)];
  spots.forEach(s => { if (s.cat && !set.includes(s.cat)) set.push(s.cat); });
  if (spots.some(s => !s.cat || s.cat === UNC) && !set.includes(UNC)) set.push(UNC);
  return set;
}
// Category names are unique, ignoring upper/lower case. `except` is the name being renamed.
const catExists = (spots, cats, v, except) => v.toLowerCase() === UNC.toLowerCase() || allCats(spots, cats).some(c => c !== except && c.toLowerCase() === v.toLowerCase());

/* ---------- Korean help: names in English letters + common food words (all offline, approximate) ---------- */
const HANGUL = /[가-힣]/;
const R_INI = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h'];
const R_MED = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i'];
const R_FIN = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't'];
// the same final sounds when the next syllable starts with a vowel (they move over: 한국어 = han-gu-geo)
const R_LINK = ['', 'g', 'kk', 'ks', 'n', 'nj', 'n', 'd', 'r', 'lg', 'lm', 'lb', 'ls', 'lt', 'lp', 'r', 'm', 'b', 'bs', 's', 'ss', 'ng', 'j', 'ch', 'k', 't', 'p', ''];
function romanize(t) {
  const chars = [...String(t)];
  let out = '', cap = true, carry = '', forceL = false;
  chars.forEach((ch, i) => {
    const c = ch.codePointAt(0) - 0xAC00;
    if (c < 0 || c > 11171) { out += ch; cap = /[\s/(\-·,.]/.test(ch); forceL = false; return; } // not Hangul: keep as is
    const ini = Math.floor(c / 588), med = Math.floor((c % 588) / 28), fin = c % 28;
    const n = chars[i + 1] ? chars[i + 1].codePointAt(0) - 0xAC00 : -1;
    const nextIni = n >= 0 && n <= 11171 ? Math.floor(n / 588) : -1;
    const link = fin && fin !== 21 && nextIni === 11; // next syllable starts with a vowel
    const ll = (fin === 4 || fin === 8) && nextIni === 5; // ㄴ/ㄹ followed by ㄹ is said "ll": 막걸리 Makgeolli, 한라산 Hallasan
    let syl = carry + (forceL ? 'l' : R_INI[ini]) + R_MED[med] + (link ? '' : ll ? 'l' : R_FIN[fin]);
    forceL = ll;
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

/* ---------- distance, region, map links ---------- */
function km(a, b) {
  const R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function fmtKm(d) {
  const m = Math.round(d * 1000);
  if (m < 1000) return m + ' m';                  // 0.9996 km is "1.0 km", never "1000 m"
  return d < 99.95 ? d.toFixed(1) + ' km' : Math.round(d) + ' km'; // 99.96 km is "100 km", never "100.0 km"
}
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

/* ---------- location tag inside a JPEG photo (EXIF GPS), read from the original file bytes ---------- */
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
// buf: an ArrayBuffer with the first bytes of a photo. Returns { lat, lng } or null. Never throws.
function gpsFromBytes(buf) {
  try {
    const v = new DataView(buf);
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

/* ---------- filtering, ordering ---------- */
// f = { q: lower-case search text, country: '' or a name, status: 'all' | 'try' | 'done' }
const matches = (s, f) => (!f.country || s.country === f.country) && (f.status === 'all' || (f.status === 'done') === !!s.eaten) &&
  (!f.q || [s.name, s.local, s.area, s.notes, s.city, s.country].join(' ').toLowerCase().includes(f.q));
// Sort order inside a list: to-try first, higher rating first, then A to Z. With `here`, nearest first (no location = last).
function compare(a, b, here) {
  if (here) {
    const da = hasLL(a) ? km(here, a) : Infinity, db = hasLL(b) ? km(here, b) : Infinity;
    if (da !== db) return da < db ? -1 : 1;
  }
  return (a.eaten - b.eaten) || ((b.rating || 0) - (a.rating || 0)) || a.name.localeCompare(b.name);
}

/* ---------- backup files ---------- */
// Only real image data URLs are accepted from a backup file. Returns null for anything else; throws if the base64 is corrupt.
function dataToBlob(d) {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(d);
  if (!m) return null;
  const bin = atob(m[2]), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: m[1] });
}
// Works out what restoring a backup would change, without changing anything. Restoring never deletes, and a spot that is
// newer on this phone is kept. Doing the same restore twice therefore changes nothing the second time.
function planRestore(spots, cats, data) {
  if (!data || typeof data !== 'object' || data.app !== 'foodspots' || !Array.isArray(data.spots)) return { ok: false, error: 'Not a YUMMIZZ backup file' };
  const byId = new Map(spots.map(s => [s.id, s]));
  const pending = new Map(); // id -> position in upserts (a file that lists one id twice still counts it once)
  const plan = { ok: true, upserts: [], added: 0, updated: 0, unchanged: 0, skipped: 0, cats: [...cats] };
  for (const raw of data.spots) {
    let s = null;
    try { s = clean(raw && typeof raw === 'object' ? { ...raw, photo: null } : null); } catch (e) { s = null; }
    if (!s) { plan.skipped++; continue; }
    if (typeof raw.photo === 'string') { try { const p = dataToBlob(raw.photo); if (p) s.photo = p; } catch (e) {} }
    const cur = byId.get(s.id);
    if (cur && (cur.updated || 0) >= (s.updated || 0)) { plan.unchanged++; continue; }
    if (pending.has(s.id)) plan.upserts[pending.get(s.id)] = s;
    else { pending.set(s.id, plan.upserts.length); plan.upserts.push(s); if (cur) plan.updated++; else plan.added++; }
    byId.set(s.id, s);
  }
  (Array.isArray(data.cats) ? data.cats : []).forEach(c => {
    c = txt(c, 200);
    if (c && c.toLowerCase() !== UNC.toLowerCase() && !plan.cats.some(x => x.toLowerCase() === c.toLowerCase())) plan.cats.push(c);
  });
  return plan;
}

/* ---------- which pins to show on the map ---------- */
// Pins only appear for a list you pick, and never more than `limit`: the ones nearest to `center` (the middle of the map).
// Same inputs always give the same pins (ties are broken by id), so the map does not flicker.
function pickPins(spots, list, center, limit) {
  const inList = spots.filter(s => (s.cat || UNC) === list);
  const pool = inList.filter(hasLL);
  const keyed = pool.map(s => [center ? km(center, s) : 0, s]);
  keyed.sort((a, b) => a[0] - b[0] || (a[1].id < b[1].id ? -1 : a[1].id > b[1].id ? 1 : 0));
  return { shown: keyed.slice(0, Math.max(0, limit)).map(x => x[1]), total: pool.length, unplaced: inList.length - pool.length };
}

/* ---------- importing Google Maps "saved places" (files from Google Takeout; read on this phone, nothing is uploaded) ---------- */
// Comma-separated text -> rows of cells. Handles quotes, commas and line breaks inside quotes, and the byte-order mark Excel adds.
function parseCsv(text) {
  const s = String(text == null ? '' : text).replace(/^﻿/, ''), rows = [];
  let row = [], cell = '', inQ = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else inQ = false; } else cell += c; }
    else if (c === '"' && cell === '') inQ = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}
// A short, fixed code made from text, so importing the same place twice gives the same id (and so changes nothing the second time).
function stableId(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'g' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
const normKey = k => String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
const flatKeys = o => { const m = {}; if (o && typeof o === 'object' && !Array.isArray(o)) for (const k of Object.keys(o)) m[normKey(k)] = o[k]; return m; };
const fileBase = f => txt(String(f && f.name || '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, ''), 200);
function countryName(code) {
  try { return /^[A-Za-z]{2}$/.test(String(code)) ? new Intl.DisplayNames(['en'], { type: 'region' }).of(String(code).toUpperCase()) || '' : ''; } catch (e) { return ''; }
}
function addGoogleSpot(out, cat, o) {
  const url = String(o.link || '').trim().replace(/^http:\/\//i, 'https://');
  const s = { id: stableId(cat + '|' + o.name + '|' + o.key), name: o.name, cat, notes: o.notes || '', area: o.area || '', country: o.country || '', link: safeLink(url), updated: 1, added: 1 };
  if (Number.isFinite(o.lat) && Number.isFinite(o.lng) && Math.abs(o.lat) <= 90 && Math.abs(o.lng) <= 180) { s.lat = o.lat; s.lng = o.lng; } else out.noPosition++;
  out.backup.spots.push(s); out.found++;
  if (!out.backup.cats.includes(cat)) out.backup.cats.push(cat);
}
function googleCsv(file, out) {
  const rows = parseCsv(file.text); if (rows.length < 2) return false;
  const head = rows[0].map(normKey), col = n => head.indexOf(n);
  const iT = col('title') >= 0 ? col('title') : col('name'), iU = col('url'), iN = col('note'), iC = col('comment');
  if (iT < 0 && iU < 0) return false;
  const cat = fileBase(file) || 'Google saved places';
  for (const r of rows.slice(1)) {
    const url = iU >= 0 ? String(r[iU] || '').trim() : '', pl = url ? parseLink(url) : {};
    const name = txt(iT >= 0 ? r[iT] : '', 300) || txt(pl.name, 300);
    if (!name) { out.skippedRows++; continue; }
    const notes = [iN >= 0 ? r[iN] : '', iC >= 0 ? r[iC] : ''].map(x => txt(x, 5000)).filter(Boolean).join('\n');
    addGoogleSpot(out, cat, { name, notes, link: url, lat: pl.lat, lng: pl.lng, key: url || name });
  }
  return true;
}
function googleJson(file, out) {
  let d; try { d = JSON.parse(file.text); } catch (e) { return false; }
  const feats = d && Array.isArray(d.features) ? d.features : null; if (!feats) return false;
  const base = fileBase(file), cat = /^saved places$/i.test(base) ? 'Starred places' : (base || 'Google saved places');
  for (const f of feats) {
    const P = flatKeys(f && f.properties), Lc = flatKeys(P.location), gc = flatKeys(Lc.geocoordinates), g = f && f.geometry && Array.isArray(f.geometry.coordinates) ? f.geometry.coordinates : [];
    let lat = parseFloat(gc.latitude), lng = parseFloat(gc.longitude);
    if (!(Number.isFinite(lat) && Number.isFinite(lng)) || (lat === 0 && lng === 0)) { lng = Number(g[0]); lat = Number(g[1]); }
    if (lat === 0 && lng === 0) { lat = NaN; lng = NaN; } // Google writes 0,0 when it has no position
    const url = String(P.googlemapsurl || P.url || '').trim();
    const name = txt(P.title, 300) || txt(Lc.businessname, 300) || txt(parseLink(url).name, 300);
    if (!name) { out.skippedRows++; continue; }
    addGoogleSpot(out, cat, { name, notes: txt(P.comment, 5000), link: url, area: txt(Lc.address, 600), country: countryName(Lc.countrycode), lat, lng, key: url || (lat + ',' + lng) });
  }
  return true;
}
// files: [{ name, text }]. Understands the list files from Google's "Saved" export (.csv) and "Saved Places.json" (starred places).
// Returns a backup-shaped object, so the normal restore code can merge it (adds only; the same file twice changes nothing).
function parseGoogleSaved(files) {
  const out = { backup: { app: 'foodspots', version: 1, cats: [], spots: [] }, found: 0, noPosition: 0, skippedRows: 0, skippedFiles: [] };
  for (const f of (Array.isArray(files) ? files : []).slice(0, 60)) {
    const n = String(f && f.name || ''); let ok = false;
    try { ok = /\.json$/i.test(n) ? googleJson(f, out) : /\.csv$/i.test(n) ? googleCsv(f, out) : false; } catch (e) { ok = false; }
    if (!ok) out.skippedFiles.push(n || '(unnamed)');
    if (out.found > 20000) break;
  }
  return out;
}

const api = { pickPins, parseCsv, stableId, parseGoogleSaved, UNC, DEF_CATS, esc, txt, whole, stamp, hasLL, safeLink, clean, allCats, catExists, romanize, hintFor, GLOSS, km, fmtKm, region, links, parseLink, gpsFromBytes, matches, compare, dataToBlob, planRestore };
if (typeof module === 'object' && module.exports) module.exports = api; else root.FoodLogic = api;
})(typeof self !== 'undefined' ? self : this);
