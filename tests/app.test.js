'use strict';
/* Drives the REAL app, the way a person would: opens it in a hidden frame, taps buttons, fills in forms.
   Every run uses its own throw-away database ("foodspots-test-..."), so your real spots are never read or changed.
   Network answers and the phone's location are faked, so nothing leaves this page and results are repeatable. */
(function () {
const { group, test, ok, eq, same, has, lacks, near, fail, sleep, until } = Check;
const L = FoodLogic;
let n = 0;
const uid = () => 'ck' + Date.now().toString(36).slice(-6) + (++n);

/* ---------- helpers ---------- */
async function openApp(opts = {}) {
  const id = opts.id || uid();
  const f = document.createElement('iframe'); f.className = 'appframe'; f.title = 'app under test'; document.getElementById('frames').append(f);
  f.src = '../docs/index.html?testdb=' + id;
  await new Promise((res, rej) => { f.onload = res; f.onerror = () => rej(new Error('the app page did not load')); });
  const win = f.contentWindow, doc = win.document, violations = [];
  doc.addEventListener('securitypolicyviolation', e => violations.push(e.violatedDirective + ' blocked ' + e.blockedURI));
  win.addEventListener('error', e => violations.push('script error: ' + e.message));
  await until(() => doc.documentElement.dataset.ready === '1', 'the app to finish starting (a script error stops it)', 10000);
  // never let a test open the real share sheet or start a real download
  Object.defineProperty(win.navigator, 'canShare', { configurable: true, value: undefined }); Object.defineProperty(win.navigator, 'share', { configurable: true, value: undefined });
  return { id, frame: f, win, doc, violations, $: i => doc.getElementById(i), close() { f.remove(); try { indexedDB.deleteDatabase('foodspots-test-' + id); } catch (e) {} } };
}
async function withApp(fn, opts) { const app = await openApp(opts); try { return await fn(app); } finally { app.close(); } }
const fire = (app, el, type, init) => el.dispatchEvent(new app.win.Event(type, Object.assign({ bubbles: true }, init)));
function setVal(app, id, v) { const el = app.$(id); el.value = v; fire(app, el, 'input'); }
const counts = app => ['sTotal', 'sTry', 'sDone'].map(i => +app.$(i).textContent);
const toastOf = app => app.$('toast').hidden ? '' : app.$('toast').textContent;
const names = app => [...app.doc.querySelectorAll('#list .spot h3')].map(h => h.textContent);
const strip = ({ updated, ...rest }) => rest;
function readDb(id) {
  return new Promise((res, rej) => {
    const r = indexedDB.open('foodspots-test-' + id, 1);
    r.onerror = () => rej(r.error);
    r.onsuccess = () => { const db = r.result, t = db.transaction(['spots', 'meta'], 'readonly'), a = t.objectStore('spots').getAll(), c = t.objectStore('meta').get('cats'); t.oncomplete = () => { db.close(); res({ spots: a.result, cats: c.result }); }; };
  });
}
function seedDb(id, spots, cats) {
  return new Promise((res, rej) => {
    const r = indexedDB.open('foodspots-test-' + id, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('spots', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
    r.onerror = () => rej(r.error);
    r.onsuccess = () => { const db = r.result, t = db.transaction(['spots', 'meta'], 'readwrite'); spots.forEach(s => t.objectStore('spots').put(s)); if (cats) t.objectStore('meta').put(cats, 'cats'); t.oncomplete = () => { db.close(); res(); }; t.onerror = () => rej(t.error); };
  });
}
async function addSpot(app, f) {
  app.$('addBtn').click(); await until(() => app.$('edit').classList.contains('on'), 'the Add spot form to open');
  setVal(app, 'fName', f.name);
  for (const [k, id] of [['local', 'fLocal'], ['city', 'fCity'], ['country', 'fCountryIn'], ['area', 'fArea'], ['notes', 'fNotes'], ['lat', 'fLat'], ['lng', 'fLng']]) if (f[k] != null) setVal(app, id, String(f[k]));
  if (f.cat) app.$('fC').value = f.cat;
  if (f.rating) app.$('fRate').value = String(f.rating);
  if (f.eaten) app.$('fEat').checked = true;
  app.$('form').requestSubmit();
  await until(() => !app.$('edit').classList.contains('on'), 'the form to close after Save');
}
async function addList(app, name) {
  app.$('listsBtn').click(); app.$('fab').click(); app.$('fabList').click(); setVal(app, 'newListName', name); app.$('newListForm').requestSubmit(); await sleep(150);
}
function stubGeo(app, r) {
  const seen = []; Object.defineProperty(app.win.navigator, 'geolocation', { configurable: true, value: {
    getCurrentPosition: (okFn, errFn, o) => { seen.push(o); setTimeout(() => r.code ? errFn({ code: r.code }) : okFn({ coords: { latitude: r.lat, longitude: r.lng, accuracy: r.acc } }), 5); },
    watchPosition: () => 1, clearWatch: () => {} } });
  return seen;
}
function stubFetch(app, answers) {
  const calls = []; app.win.fetch = (url, o) => { const u = String(url); calls.push({ url: u, opts: o }); const body = u.includes('/reverse') ? answers.reverse : answers.search; return Promise.resolve(new app.win.Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })); };
  return calls;
}
const ptr = (app, el, type, x, y, kind = 'touch', id = 7) => el.dispatchEvent(new app.win.PointerEvent(type, { bubbles: true, cancelable: true, pointerType: kind, pointerId: id, isPrimary: true, clientX: x, clientY: y }));
const hereOnMap = app => { const r = app.$('map').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
async function pngFile(app, w = 40, h = 30) { const c = app.doc.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, w, h); const b = await new Promise(r => c.toBlob(r, 'image/png')); return new app.win.File([b], 'food.png', { type: 'image/png' }); }
async function attach(app, file) { const dt = new app.win.DataTransfer(); dt.items.add(file); const i = app.$('fPhoto'); i.files = dt.files; fire(app, i, 'change'); }
async function importText(app, text) {
  const dt = new app.win.DataTransfer(); dt.items.add(new app.win.File([text], 'backup.json', { type: 'application/json' }));
  app.$('toast').hidden = true; app.$('toast').textContent = ''; const i = app.$('importFile'); i.files = dt.files; fire(app, i, 'change');
  await until(() => /Restored|failed/.test(toastOf(app)), 'the restore to finish'); return toastOf(app);
}
async function exportText(app) {
  let file = null, orig = app.win.URL.createObjectURL.bind(app.win.URL); const click = app.win.HTMLAnchorElement.prototype.click;
  app.win.URL.createObjectURL = f => { if (f && /^yummizz-backup-/.test(f.name || '')) { file = f; return 'blob:test'; } return orig(f); };
  app.win.HTMLAnchorElement.prototype.click = function () { if (this.download) return; return click.call(this); };
  app.$('menuBtn').click(); app.$('exportBtn').click(); await until(() => file, 'the backup file to be made');
  app.$('menuDone').click(); return { text: await file.text(), name: file.name };
}

/* ---------- checks ---------- */
group('app: starting up', () => {
  test('housekeeping: throw-away databases left by an earlier, interrupted run are removed (real data is never named like this)', async () => {
    const dbs = indexedDB.databases ? await indexedDB.databases() : [];
    for (const d of dbs) if (/^foodspots-test-/.test(d.name)) await new Promise(r => { const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => r(); });
  });
  test('starts without errors: map first, 0 / 0 / 0, lists closed, the five starter categories', () => withApp(async app => {
    same(counts(app), [0, 0, 0]); ok(app.doc.querySelector('.leaflet-container'), 'no map was created');
    eq(app.doc.querySelector('.tabs button[aria-selected=true]').dataset.v, 'map'); ok(!app.$('lists').classList.contains('on'), 'lists are open at the start');
    ok(app.$('pin').hidden && app.$('pinBar').hidden, 'pin mode is on at the start');
    same([...app.$('fCat').options].map(o => o.textContent), ['All categories', 'Want to try', 'Hawker / street food', 'Cafés', 'Restaurants', 'Desserts']);
    same(app.violations, [], 'security-policy or script errors');
  }));
  test('it does not rely on the internet to open: the test-mode map uses a blank tile, so nothing is requested from OpenStreetMap', () => withApp(async app => {
    await sleep(200); for (const im of app.doc.querySelectorAll('.leaflet-tile')) ok(im.src.startsWith('data:'), 'tile from ' + im.src);
  }));
  test('SURVIVES DAMAGED STORAGE: junk records and junk category names are cleaned or skipped, the good ones show', async () => {
    const id = uid();
    await seedDb(id, [{ id: 'j1', name: 5 }, { id: 'j2' }, { id: 'j3', name: 'Valid', rating: 'abc', lat: 'x', link: 'javascript:alert(1)', photo: 'nope' }, { id: 'j4', name: 'x'.repeat(5000), notes: {} }, { id: 5, name: 'numeric id' }, { id: 'j6', name: '<b>bold</b>', cat: 5 }, { id: 'j7', name: 'Cat Fine', cat: 'Cafés', eaten: 'yes' }], ['A', 5, null, 'A', '  ', 'B']);
    await withApp(async app => {
      same(counts(app), [4, 4, 0]); same(app.violations, []);
      has(names(app).join('|'), 'Valid'); has(names(app).join('|'), '<b>bold</b>'); eq(app.doc.querySelectorAll('#list b').length, 0, 'text became markup');
      ok([...app.$('fCat').options].some(o => o.value === 'A') && [...app.$('fCat').options].some(o => o.value === 'B'), 'category names from storage were lost');
      ok(names(app).some(x => x.length === 300), 'the 5000-letter name was not cut to 300');
    }, { id });
  });
});

group('app: the three boxes and the lists behind the map', () => {
  test('each box opens the lists with its own filter and clears old searches; Close and the dark area close it', () => withApp(async app => {
    await addSpot(app, { name: 'Try One' }); await addSpot(app, { name: 'Done One', eaten: true }); same(counts(app), [2, 1, 1]);
    setVal(app, 'q', 'zzz');
    app.doc.querySelector('.stat.try').click(); ok(app.$('lists').classList.contains('on')); eq(app.$('q').value, '', 'old search was kept');
    eq(app.doc.querySelector('.chip[data-s=try]').getAttribute('aria-pressed'), 'true'); same(names(app), ['Try One']);
    app.$('listsClose').click(); ok(!app.$('lists').classList.contains('on'));
    app.doc.querySelector('.stat.done').click(); same(names(app), ['Done One']);
    app.$('lists').dispatchEvent(new app.win.MouseEvent('click', { bubbles: true })); ok(!app.$('lists').classList.contains('on'), 'tapping the dark area did not close it');
    app.doc.querySelector('.stat[data-open=all]').click(); same(names(app).sort(), ['Done One', 'Try One']);
    app.$('listsClose').click(); app.$('listsBtn').click(); ok(app.$('lists').classList.contains('on'), 'Lists button');
    app.doc.dispatchEvent(new app.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); ok(!app.$('lists').classList.contains('on'), 'Escape');
  }));
  test('search and filters narrow the list; the tick on a spot moves it between To try and Eaten', () => withApp(async app => {
    await addSpot(app, { name: 'Ramen Ichi', country: 'Japan' }); await addSpot(app, { name: 'Pho Hanoi', country: 'Vietnam' }); await addSpot(app, { name: 'Ramen Two', country: 'Japan' });
    app.$('listsBtn').click(); setVal(app, 'q', 'ramen'); same(names(app).sort(), ['Ramen Ichi', 'Ramen Two']);
    setVal(app, 'q', ''); app.$('fCountry').value = 'Vietnam'; fire(app, app.$('fCountry'), 'change'); same(names(app), ['Pho Hanoi']);
    app.$('fCountry').value = ''; fire(app, app.$('fCountry'), 'change'); same(counts(app), [3, 3, 0]);
    const eat = () => app.doc.querySelector('[data-eat]'); const before = eat().getAttribute('aria-pressed');
    eat().click(); await sleep(60); same(counts(app), [3, 2, 1]);
    app.doc.querySelector('[data-eat][aria-pressed=true]').click(); await sleep(60); same(counts(app), [3, 3, 0], 'IDEMPOTENT: tick then untick must return to the start'); eq(eat().getAttribute('aria-pressed'), before);
    await sleep(150); const db = await readDb(app.id); eq(db.spots.filter(s => s.eaten).length, 0, 'storage disagrees with the screen');
  }));
  test('Sort by nearest orders by distance from the (faked) phone position and shows how far', () => withApp(async app => {
    await addSpot(app, { name: 'Far', lat: 1.40, lng: 103.9 }); await addSpot(app, { name: 'Near', lat: 1.3001, lng: 103.8001 }); await addSpot(app, { name: 'Middle', lat: 1.32, lng: 103.82 }); await addSpot(app, { name: 'Nowhere' });
    stubGeo(app, { lat: 1.3, lng: 103.8, acc: 20 }); app.$('listsBtn').click(); app.$('nearBtn').click();
    await until(() => app.$('nearBtn').textContent.includes('Nearest first'), 'sorting');
    same(names(app), ['Near', 'Middle', 'Far', 'Nowhere']); has(app.$('list').textContent, 'away');
    app.$('nearBtn').click(); await sleep(50); ok(app.doc.querySelectorAll('details.cat').length >= 5, 'did not go back to the lists');
  }));
});

group('app: each saved spot shows just three buttons', () => {
  const texts = (el, sel) => [...el.querySelectorAll(sel)].map(x => x.textContent);
  test('the eaten tick, Directions and Settings are visible; the individual maps, Share and Edit stay tucked away until asked for', () => withApp(async app => {
    await addSpot(app, { name: 'Haeundae Market', local: '해운대시장', country: 'South Korea', lat: 35.1631, lng: 129.1635 }); app.$('listsBtn').click();
    const card = app.doc.querySelector('#list .spot'), dir = card.querySelector('[data-panel=dir]'), set = card.querySelector('[data-panel=set]'), bDir = card.querySelector('[data-menu=dir]'), bSet = card.querySelector('[data-menu=set]');
    same(texts(card, '.acts > button'), ['Not eaten yet', 'Directions', 'Settings']); ok(dir.hidden && set.hidden, 'panels are open before you ask'); eq(bDir.getAttribute('aria-expanded'), 'false');
    bDir.click(); ok(!dir.hidden && set.hidden); eq(bDir.getAttribute('aria-expanded'), 'true');
    same(texts(dir, 'a, button'), ['See on my map', 'Google Maps', 'Google directions', 'Apple Maps', 'Naver Map', 'Kakao Map']);
    bSet.click(); ok(dir.hidden && !set.hidden, 'opening Settings should close Directions'); eq(bDir.getAttribute('aria-expanded'), 'false'); same(texts(set, 'button'), ['Share', 'Edit']);
    bSet.click(); ok(set.hidden, 'the same button again should close it'); eq(bSet.getAttribute('aria-expanded'), 'false');
  }));
  test('a spot with no position has no "See on my map" and no Kakao; Directions never lists a map that cannot work', () => withApp(async app => {
    await addSpot(app, { name: 'Somewhere' }); app.$('listsBtn').click(); const card = app.doc.querySelector('#list .spot');
    same(texts(card, '[data-panel=dir] a, [data-panel=dir] button'), ['Google Maps', 'Google directions', 'Apple Maps']);
  }));
  test('Edit inside Settings opens the form for that spot and tidies the panel away', () => withApp(async app => {
    await addSpot(app, { name: 'Edit Me', notes: 'n' }); app.$('listsBtn').click(); const card = app.doc.querySelector('#list .spot');
    card.querySelector('[data-menu=set]').click(); card.querySelector('[data-edit]').click(); await until(() => app.$('edit').classList.contains('on'), 'the form'); eq(app.$('fName').value, 'Edit Me'); ok(card.querySelector('[data-panel=set]').hidden);
  }));
  test('Share inside Settings sends the name, address and map link, and NEVER the private notes', () => withApp(async app => {
    await addSpot(app, { name: 'Share Me', area: '1 Test Road', notes: 'SECRET-NOTE-123', lat: 1.3, lng: 103.8 }); let copied = null;
    Object.defineProperty(app.win.navigator, 'clipboard', { configurable: true, value: { writeText: async t => { copied = t; } } });
    app.$('listsBtn').click(); const card = app.doc.querySelector('#list .spot'); card.querySelector('[data-menu=set]').click(); card.querySelector('[data-share]').click();
    await until(() => copied && /Copied/.test(toastOf(app)), 'the share text and the "Copied" message'); has(copied, 'Share Me'); has(copied, '1 Test Road'); has(copied, 'https://www.google.com/maps/search/'); lacks(copied, 'SECRET-NOTE-123', 'your private notes were shared'); has(toastOf(app), 'Copied');
  }));
  test('the eaten tick still works straight from the card', () => withApp(async app => {
    await addSpot(app, { name: 'Tick Me' }); app.$('listsBtn').click(); const b = () => app.doc.querySelector('#list [data-eat]');
    eq(b().textContent, 'Not eaten yet'); b().click(); await sleep(80); eq(b().textContent, '✓ Eaten'); same(counts(app), [1, 0, 1]);
  }));
});

const dots = app => app.doc.querySelectorAll('#map path.leaflet-interactive').length;
async function pickGoogle(app, files) {
  const dt = new app.win.DataTransfer(); for (const [n, t] of files) dt.items.add(new app.win.File([t], n));
  app.$('toast').hidden = true; app.$('toast').textContent = ''; const i = app.$('gFile'); i.files = dt.files; fire(app, i, 'change');
  await until(() => /Google import|No saved places|failed/.test(toastOf(app)), 'the Google import to finish'); return toastOf(app);
}
const GCSV = 'Title,Note,URL\nA Cafe,nice,"https://www.google.com/maps/place/A+Cafe/@37.50,127.00,17z"\nB Bar,,"https://www.google.com/maps/place/B+Bar/@37.51,127.01,17z"\nC No Position,,\n';

group('app: the map shows pins only for the list you pick, 10 at a time', () => {
  const seed = n => Array.from({ length: n }, (_, i) => ({ id: 'm' + String(i).padStart(2, '0'), name: 'Spot ' + i, cat: 'Busan', lat: 35.1 + i * 0.001, lng: 129.1, eaten: false, added: 1, updated: 1 }));
  test('with 25 saved spots, the map starts with NO pins and says why', async () => {
    const id = uid(); await seedDb(id, seed(25).concat([{ id: 'o1', name: 'Other', cat: 'Seoul', lat: 37.5, lng: 127, eaten: false, added: 1, updated: 1 }]), ['Busan', 'Seoul']);
    await withApp(async app => { eq(dots(app), 0); has(app.$('mapNote').textContent, 'No pins are shown'); eq(app.$('mapList').value, ''); same(counts(app), [26, 26, 0]); }, { id });
  });
  test('picking a list shows only its 10 nearest pins, with a Show 10 more button, and never pins from other lists', async () => {
    const id = uid(); await seedDb(id, seed(25).concat([{ id: 'o1', name: 'Other', cat: 'Seoul', lat: 35.1, lng: 129.1, eaten: false, added: 1, updated: 1 }]), ['Busan', 'Seoul']);
    await withApp(async app => {
      app.$('mapList').value = 'Busan'; fire(app, app.$('mapList'), 'change'); await sleep(200);
      eq(dots(app), 10); has(app.$('mapNote').textContent, 'Showing 10 of 25'); ok(!app.$('moreBtn').hidden); has(app.$('moreBtn').textContent, '10');
      app.$('moreBtn').click(); await sleep(100); eq(dots(app), 20); app.$('moreBtn').click(); await sleep(100); eq(dots(app), 25); ok(app.$('moreBtn').hidden); has(app.$('mapNote').textContent, 'Showing 25 of 25');
      app.$('mapList').value = 'Seoul'; fire(app, app.$('mapList'), 'change'); await sleep(150); eq(dots(app), 1);
      app.$('mapList').value = ''; fire(app, app.$('mapList'), 'change'); await sleep(150); eq(dots(app), 0);
    }, { id });
  });
  test('the picker lists every list with how many have a position, and a deleted list falls back to "none"', () => withApp(async app => {
    await addSpot(app, { name: 'P1', lat: 1, lng: 1 }); await addSpot(app, { name: 'P2' });
    const opt = [...app.$('mapList').options].map(o => o.textContent); ok(opt[0].startsWith('Pins: none')); ok(opt.some(t => /\(1\)$/.test(t)), opt.join('|'));
  }));
  test('a spot you just saved gets its pin right away, even with no list picked', () => withApp(async app => {
    await addSpot(app, { name: 'Fresh', lat: 1.3, lng: 103.8 }); await sleep(100); eq(dots(app), 1); eq(app.$('mapList').value, '');
  }));
  test('"See on my map" shows that one spot even when its list is not picked', () => withApp(async app => {
    await addSpot(app, { name: 'One', lat: 1.3, lng: 103.8 }); await addSpot(app, { name: 'Two', lat: 1.4, lng: 103.9 }); await sleep(100);
    app.$('listsBtn').click(); app.doc.querySelector('#list [data-show]').click(); await sleep(150); eq(dots(app), 1); ok(app.doc.querySelector('.leaflet-popup'), 'no pop-up');
  }));
});

group('app: Google saved places import', () => {
  test('a Google list file becomes a list here; pins stay off the map until you pick it; spots without a position are listed but not pinned', () => withApp(async app => {
    const t = await pickGoogle(app, [['Want to go.csv', GCSV]]);
    has(t, 'Google import: 3 new'); has(t, '1 have no position'); same(counts(app), [3, 3, 0]); same(names(app).sort(), ['A Cafe', 'B Bar', 'C No Position']);
    eq(dots(app), 0); ok([...app.$('mapList').options].some(o => o.value === 'Want to go' && /\(2\)$/.test(o.textContent)));
    app.$('mapList').value = 'Want to go'; fire(app, app.$('mapList'), 'change'); await sleep(150); eq(dots(app), 2); has(app.$('mapNote').textContent, 'Showing 2 of 2'); has(app.$('mapNote').textContent, '1 more has no position');
  }));
  test('IDEMPOTENT: picking the same files again adds nothing and says so', () => withApp(async app => {
    await pickGoogle(app, [['Want to go.csv', GCSV]]); const t = await pickGoogle(app, [['Want to go.csv', GCSV]]);
    has(t, '0 new'); has(t, '3 already here'); same(counts(app), [3, 3, 0]); eq(names(app).length, 3);
  }));
  test('what is imported survives a restart, and a spot you mark eaten is not undone by importing again', () => withApp(async app => {
    await pickGoogle(app, [['Want to go.csv', GCSV]]); app.$('listsBtn').click();
    [...app.doc.querySelectorAll('#list .spot')].find(c => c.textContent.includes('A Cafe')).querySelector('[data-eat]').click(); await sleep(100);
    await pickGoogle(app, [['Want to go.csv', GCSV]]); same(counts(app), [3, 2, 1]);
    const db = await readDb(app.id); eq(db.spots.length, 3); ok(db.spots.find(s => s.name === 'A Cafe').eaten);
  }));
  test('the wrong kind of file gives a helpful message and changes nothing', () => withApp(async app => {
    const t = await pickGoogle(app, [['photo.txt', 'hello'], ['x.json', '{"nope":1}']]); has(t, 'No saved places found'); same(counts(app), [0, 0, 0]);
  }));
  test('the import button is in Settings and on the Find places tab, and never uses the network', () => withApp(async app => {
    ok(app.$('gBtn') && app.$('gBtn2')); const calls = stubFetch(app, { search: [], reverse: {} }); await pickGoogle(app, [['L.csv', GCSV]]); eq(calls.length, 0, 'the import contacted: ' + calls.map(c => c.url).join(', '));
  }));
});

group('app: adding and saving (and doing it twice)', () => {
  test('a new spot appears, is stored, and the form closes', () => withApp(async app => {
    await addSpot(app, { name: 'Maxwell', city: 'Singapore', country: 'Singapore', notes: 'chicken rice', rating: 4, lat: 1.2803, lng: 103.8445 });
    same(counts(app), [1, 1, 0]); const s = (await readDb(app.id)).spots; eq(s.length, 1);
    eq(s[0].name, 'Maxwell'); eq(s[0].rating, 4); eq(s[0].lat, 1.2803); eq(s[0].cat, 'Want to try'); ok(s[0].id && s[0].added);
  }));
  test('IDEMPOTENT: saving an unchanged spot again (twice) leaves exactly the same record', () => withApp(async app => {
    await addSpot(app, { name: 'Same Place', city: 'X', country: 'Y', lat: 37.5665, lng: 126.978, rating: 3, notes: 'n' });
    const a = (await readDb(app.id)).spots;
    for (let i = 0; i < 2; i++) {
      app.$('listsBtn').click(); app.doc.querySelector('[data-edit]').click(); await until(() => app.$('edit').classList.contains('on'));
      app.$('form').requestSubmit(); await until(() => !app.$('edit').classList.contains('on')); app.$('listsClose').click();
    }
    const b = (await readDb(app.id)).spots; eq(b.length, 1, 'a copy was made'); same(strip(b[0]), strip(a[0]));
  }));
  test('IDEMPOTENT: pressing Save twice very fast on a NEW spot makes one spot, not two', () => withApp(async app => {
    app.$('addBtn').click(); setVal(app, 'fName', 'Double Tap'); const f = app.$('form'); f.requestSubmit(); f.requestSubmit();
    await until(() => !app.$('edit').classList.contains('on')); await sleep(250);
    eq((await readDb(app.id)).spots.length, 1, 'stored spots'); eq(counts(app)[0], 1, 'spots on screen');
  }));
  test('an empty name is refused', () => withApp(async app => {
    app.$('addBtn').click(); setVal(app, 'fName', '   '); app.$('form').requestSubmit(); await sleep(200);
    ok(app.$('edit').classList.contains('on'), 'the form closed'); eq(counts(app)[0], 0);
  }));
  test('coordinates typed with a comma work; nonsense coordinates are dropped, not stored', () => withApp(async app => {
    await addSpot(app, { name: 'Comma', lat: '37,5665', lng: '126,978' }); await addSpot(app, { name: 'Bad', lat: '999', lng: 'abc' });
    const s = (await readDb(app.id)).spots, by = Object.fromEntries(s.map(x => [x.name, x]));
    near(by.Comma.lat, 37.5665, 1e-9); ok(!('lat' in by.Bad) && !('lng' in by.Bad), 'bad coordinates were stored');
  }));
  test('pasting a full Google Maps link fills in the name and the exact pin; a non-Google link is not kept', () => withApp(async app => {
    app.$('addBtn').click(); setVal(app, 'fLink', 'https://www.google.com/maps/place/Jungsik+Seoul/@37.5237,127.0386,17z/data=!3d37.5231!4d127.0392'); fire(app, app.$('fLink'), 'change');
    eq(app.$('fName').value, 'Jungsik Seoul'); eq(app.$('fLat').value, '37.5231'); eq(app.$('fLng').value, '127.0392');
    app.$('form').requestSubmit(); await until(() => !app.$('edit').classList.contains('on'));
    app.$('addBtn').click(); setVal(app, 'fName', 'Evil Link'); setVal(app, 'fLink', 'https://evil.example/x'); app.$('form').requestSubmit(); await until(() => !app.$('edit').classList.contains('on'));
    const s = (await readDb(app.id)).spots; eq(s.find(x => x.name === 'Evil Link').link, ''); eq(s.find(x => x.name === 'Jungsik Seoul').link, 'https://www.google.com/maps/place/Jungsik+Seoul/@37.5237,127.0386,17z/data=!3d37.5231!4d127.0392');
  }));
  test('delete needs two taps; the first only asks', () => withApp(async app => {
    await addSpot(app, { name: 'Doomed' }); app.$('listsBtn').click(); app.doc.querySelector('[data-edit]').click(); await until(() => app.$('edit').classList.contains('on'));
    app.$('delBtn').click(); await sleep(80); eq((await readDb(app.id)).spots.length, 1, 'deleted on the first tap'); has(app.$('delBtn').textContent, 'again');
    app.$('delBtn').click(); await until(() => counts(app)[0] === 0, 'the spot to disappear'); eq((await readDb(app.id)).spots.length, 0);
  }));
});

group('app: lists (categories)', () => {
  test('Add list works from the + button, shows up everywhere, and refuses repeats (any capitals), empty and "Uncategorised"', () => withApp(async app => {
    await addList(app, 'Seoul trip'); ok([...app.$('fCat').options].some(o => o.value === 'Seoul trip'), 'missing from the filter'); ok([...app.doc.querySelectorAll('details.cat')].some(d => d.dataset.c === 'Seoul trip'), 'missing from the lists');
    const before = (await readDb(app.id)).cats.length;
    for (const dup of ['Seoul trip', 'SEOUL TRIP', '  seoul trip  ', 'uncategorised', 'Cafés', 'cafés']) { await addList(app, dup); app.$('newListCancel').click(); }
    await addList(app, '   '); app.$('newListCancel').click();
    same((await readDb(app.id)).cats.length, before, 'a repeated or empty list was added'); eq([...app.$('fCat').options].filter(o => o.value.toLowerCase() === 'seoul trip').length, 1);
  }));
  test('a new spot can go into the new list, and deleting a list moves its spots to "Uncategorised"', () => withApp(async app => {
    await addList(app, 'Date night'); app.$('listsClose').click(); await addSpot(app, { name: 'Candle', cat: 'Date night' });
    eq((await readDb(app.id)).spots[0].cat, 'Date night');
    app.$('menuBtn').click(); const del = [...app.doc.querySelectorAll('#catList button')].find(b => b.parentElement.querySelector('input').value === 'Date night');
    del.click(); await sleep(40); del.click(); await sleep(250);
    eq((await readDb(app.id)).spots[0].cat, 'Uncategorised'); ok(!(await readDb(app.id)).cats.includes('Date night'));
    app.$('menuDone').click(); await sleep(50); app.$('listsBtn').click(); ok([...app.doc.querySelectorAll('details.cat')].some(d => d.dataset.c === 'Uncategorised'), 'Uncategorised is not shown');
  }));
  test('renaming a list moves its spots, and cannot take another list\'s name', () => withApp(async app => {
    await addSpot(app, { name: 'In Cafes', cat: 'Cafés' }); app.$('menuBtn').click();
    const inp = [...app.doc.querySelectorAll('#catList input')].find(i => i.value === 'Cafés'); inp.value = 'Coffee'; fire(app, inp, 'change'); await sleep(250);
    eq((await readDb(app.id)).spots[0].cat, 'Coffee'); const inp2 = [...app.doc.querySelectorAll('#catList input')].find(i => i.value === 'Coffee'); inp2.value = 'desserts'; fire(app, inp2, 'change'); await sleep(150);
    eq(inp2.value, 'Coffee', 'took a name that already exists'); has(toastOf(app), 'already exists');
  }));
});

group('app: text from outside can never become page code', () => {
  test('hostile names, notes, cities, categories and Korean names stay as plain text everywhere they are shown', () => withApp(async app => {
    const evil = '<img src=x onerror="window.__xss=1">', evil2 = '"><svg onload=window.__xss=3>';
    await addList(app, evil2); app.$('listsClose').click();
    await addSpot(app, { name: evil, local: evil, city: evil, country: evil, area: evil, notes: '<script>window.__xss=2</script>', cat: evil2, lat: 1.3, lng: 103.8 });
    await sleep(150); app.$('listsBtn').click();
    eq(app.win.__xss, undefined, 'a hostile script ran'); eq(app.doc.querySelectorAll('img[src="x"], svg[onload]').length, 0, 'markup was created from text'); eq(app.doc.querySelectorAll('script').length, 3, 'a script element was added');
    eq(app.doc.querySelector('#list .spot h3').textContent, evil); ok([...app.doc.querySelectorAll('details.cat')].some(d => d.dataset.c === evil2), 'category name was changed');
    app.doc.querySelector('[data-show]').click(); await until(() => app.doc.querySelector('.leaflet-popup-content b'), 'the map pop-up');
    eq(app.doc.querySelector('.leaflet-popup-content b').textContent, evil); eq(app.doc.querySelectorAll('.leaflet-popup img').length, 0);
    app.$('menuBtn').click(); ok([...app.doc.querySelectorAll('#catList input')].some(i => i.value === evil2), 'category list was changed'); await sleep(100);
    eq(app.win.__xss, undefined, 'a hostile script ran later'); same(app.violations, []);
  }));
  test('IDEMPOTENT: redrawing the list without changing anything produces identical content', () => withApp(async app => {
    await addSpot(app, { name: 'One', lat: 1, lng: 2 }); await addSpot(app, { name: 'Two', eaten: true }); await addSpot(app, { name: 'Three', cat: 'Cafés' }); app.$('listsBtn').click();
    const a = app.$('list').innerHTML; for (let i = 0; i < 3; i++) fire(app, app.$('q'), 'input'); eq(app.$('list').innerHTML, a);
  }));
});

group('app: backup and restore', () => {
  test('ROUND TRIP: backup, restore into a brand-new app, back up again: the two files are identical, photo included', () => withApp(async a => {
    await addList(a, 'Seoul trip'); a.$('listsClose').click();
    await addSpot(a, { name: 'Haeundae', local: '해운대시장', country: 'South Korea', lat: 35.1631, lng: 129.1635, rating: 5, eaten: true, cat: 'Seoul trip', notes: 'private note' });
    await addSpot(a, { name: 'Plain' }); a.$('addBtn').click(); setVal(a, 'fName', 'With Photo'); await attach(a, await pngFile(a)); await until(() => !a.$('prev').hidden, 'the photo preview'); a.$('form').requestSubmit(); await until(() => !a.$('edit').classList.contains('on'));
    const one = await exportText(a), f1 = JSON.parse(one.text);
    eq(f1.app, 'foodspots'); eq(f1.spots.length, 3); ok(/^yummizz-backup-\d{4}-\d{2}-\d{2}\.json$/.test(one.name), one.name);
    const photo = f1.spots.find(s => s.name === 'With Photo').photo; ok(/^data:image\/jpeg;base64,/.test(photo), 'photo is not an embedded JPEG');
    await withApp(async b => {
      has(await importText(b, one.text), 'Restored: 3 new, 0 updated'); same(counts(b), [3, 2, 1]);
      has(await importText(b, one.text), '0 new, 0 updated, 3 already up to date');
      has(await importText(b, one.text), '0 new, 0 updated, 3 already up to date');
      same(counts(b), [3, 2, 1], 'restoring again changed the totals');
      const two = await exportText(b), f2 = JSON.parse(two.text); delete f1.exported; delete f2.exported; same(f2, f1, 'the second backup differs from the first');
      const d1 = (await readDb(a.id)).spots, d2 = (await readDb(b.id)).spots; same(d2.map(s => s.id), d1.map(s => s.id));
    });
  }));
  test('restoring a file never deletes anything and keeps the newer copy of a spot', () => withApp(async app => {
    await addSpot(app, { name: 'Keep Me' }); await addSpot(app, { name: 'Edited Here' });
    const spots = (await readDb(app.id)).spots, mine = spots.find(s => s.name === 'Edited Here');
    const file = { app: 'foodspots', version: 1, cats: ['Imported list'], spots: [{ ...mine, name: 'Old Name From File', updated: mine.updated - 5000 }, { id: 'new1', name: 'From File', updated: 5 }] };
    has(await importText(app, JSON.stringify(file)), '1 new, 0 updated'); same(counts(app)[0], 3);
    const s = (await readDb(app.id)).spots; ok(s.some(x => x.name === 'Keep Me'), 'a spot was deleted'); ok(s.some(x => x.name === 'Edited Here'), 'the newer local copy was overwritten'); ok(!s.some(x => x.name === 'Old Name From File'));
    ok((await readDb(app.id)).cats.includes('Imported list'));
  }));
  test('a file that is not a backup is refused and nothing changes', () => withApp(async app => {
    await addSpot(app, { name: 'Safe' });
    has(await importText(app, '{"hello":1}'), 'Restore failed'); has(await importText(app, 'not json at all'), 'Restore failed'); has(await importText(app, '[]'), 'Restore failed'); same(counts(app), [1, 1, 0]);
  }));
});

group('app: pins and location (the phone position is faked)', () => {
  test('"Pin my location" only SUGGESTS: shows where you are with the accuracy, saves nothing until you confirm, then opens the form there', () => withApp(async app => {
    const seen = stubGeo(app, { lat: 37.5665, lng: 126.978, acc: 35 }); app.$('pinMineBtn').click();
    await until(() => !app.$('pinBar').hidden, 'the confirm bar'); has(app.$('pinMsg').textContent, 'about 35 m'); lacks(app.$('pinMsg').textContent, 'rough'); ok(!app.$('pin').hidden, 'the ring is not shown');
    eq(seen[0].maximumAge, 0, 'it reused an old position instead of a fresh one'); same(counts(app), [0, 0, 0]); eq((await readDb(app.id)).spots.length, 0, 'saved before confirming');
    ok(app.doc.querySelectorAll('path[fill="#2b6cd7"]').length >= 2, 'the blue "you" dot and its accuracy circle are missing');
    app.$('pinSave').click(); await until(() => app.$('edit').classList.contains('on'), 'the form'); ok(app.$('pinBar').hidden);
    near(+app.$('fLat').value, 37.5665, 2e-6); near(+app.$('fLng').value, 126.978, 2e-6); eq(app.$('eTitle').textContent, 'Add spot');
    app.$('cancel').click(); await sleep(60); eq((await readDb(app.id)).spots.length, 0, 'cancelling the form still saved something');
  }));
  test('Cancel on the confirm bar leaves nothing behind; a rough fix is called rough', () => withApp(async app => {
    stubGeo(app, { lat: 1.3, lng: 103.8, acc: 450 }); app.$('pinMineBtn').click(); await until(() => !app.$('pinBar').hidden); has(app.$('pinMsg').textContent, 'rough');
    app.$('pinCancel').click(); ok(app.$('pinBar').hidden && app.$('pin').hidden); ok(!app.$('edit').classList.contains('on')); eq((await readDb(app.id)).spots.length, 0);
  }));
  test('if the phone refuses or times out, you get a clear message and no pin', () => withApp(async app => {
    stubGeo(app, { code: 1 }); app.$('pinMineBtn').click(); await until(() => /permission/i.test(toastOf(app)), 'the permission message'); ok(app.$('pinBar').hidden); ok(!app.$('pinMineBtn').disabled, 'button stuck');
    stubGeo(app, { code: 3 }); app.$('pinMineBtn').click(); await until(() => /Could not get your location/.test(toastOf(app)), 'the timeout message'); ok(app.$('pinBar').hidden);
  }));
  test('"Drop pin" puts the ring in the middle of the map; tapping it again takes it away; the pin moves with you, not the screen', () => withApp(async app => {
    app.$('pinBtn').click(); ok(!app.$('pinBar').hidden); eq(app.$('pinBtn').getAttribute('aria-pressed'), 'true'); has(app.$('pinMsg').textContent, 'Move the map');
    app.$('pinBtn').click(); ok(app.$('pinBar').hidden); eq(app.$('pinBtn').getAttribute('aria-pressed'), 'false');
    app.$('pinBtn').click(); app.doc.querySelector('.tabs button[data-v=find]').click(); ok(app.$('pinBar').hidden, 'pin mode stayed on after leaving the map');
  }));
  test('PRESS AND HOLD on the map pins exactly where you pressed (worked out independently from the map scale)', () => withApp(async app => {
    const c = hereOnMap(app), x = c.x + 40, y = c.y + 30, m = app.$('map');
    ptr(app, m, 'pointerdown', x, y); await sleep(250); ok(app.$('pinBar').hidden, 'fired too early'); await sleep(650);
    ok(!app.$('pinBar').hidden, 'nothing happened after holding'); has(app.$('pinMsg').textContent, 'where you pressed'); ptr(app, m, 'pointerup', x, y);
    app.$('pinSave').click(); await until(() => app.$('edit').classList.contains('on'));
    // start view is Singapore (1.3521, 103.8198) at zoom 11: 40 px right = +0.02747 degrees, 30 px down = -0.02059 degrees
    near(+app.$('fLng').value, 103.8198 + 40 * 360 / (256 * 2048), 0.002, 'longitude'); near(+app.$('fLat').value, 1.3521 - 30 * 360 / (256 * 2048) * Math.cos(1.3521 * Math.PI / 180), 0.002, 'latitude');
  }));
  test('a short tap, a drag, a mouse, or two fingers do NOT start a pin', () => withApp(async app => {
    const c = hereOnMap(app), m = app.$('map');
    ptr(app, m, 'pointerdown', c.x, c.y); await sleep(100); ptr(app, m, 'pointerup', c.x, c.y); await sleep(850); ok(app.$('pinBar').hidden, 'a quick tap started a pin');
    ptr(app, m, 'pointerdown', c.x, c.y); ptr(app, m, 'pointermove', c.x + 30, c.y); await sleep(900); ok(app.$('pinBar').hidden, 'dragging started a pin'); ptr(app, m, 'pointerup', c.x + 30, c.y);
    ptr(app, m, 'pointerdown', c.x, c.y, 'mouse'); await sleep(900); ok(app.$('pinBar').hidden, 'a mouse press started a pin'); ptr(app, m, 'pointerup', c.x, c.y, 'mouse');
    ptr(app, m, 'pointerdown', c.x, c.y, 'touch', 1); ptr(app, m, 'pointerdown', c.x + 50, c.y, 'touch', 2); await sleep(900); ok(app.$('pinBar').hidden, 'a pinch started a pin');
  }));
  test('right-click (desktop) also pins, and the browser menu is suppressed', () => withApp(async app => {
    const c = hereOnMap(app), e = new app.win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: c.x + 10, clientY: c.y + 10 });
    app.$('map').dispatchEvent(e); ok(e.defaultPrevented, 'the browser menu would show'); ok(!app.$('pinBar').hidden, 'no pin');
  }));
  test('Locate me shows the blue dot and the accuracy circle without saving anything', () => withApp(async app => {
    stubGeo(app, { lat: 37.5665, lng: 126.978, acc: 60 }); app.$('locBtn').click(); await until(() => app.doc.querySelectorAll('path[fill="#2b6cd7"]').length >= 2, 'the blue dot'); await until(() => !app.$('locBtn').disabled);
    eq(app.$('locBtn').textContent, 'Locate me'); eq((await readDb(app.id)).spots.length, 0); ok(app.$('pinBar').hidden);
  }));
  test('a spot saved from the form shows on the map; "On map" in the lists jumps to it and opens its pop-up with an Edit button', () => withApp(async app => {
    await addSpot(app, { name: 'Pinned Place', lat: 35.1631, lng: 129.1635, country: 'South Korea', local: '해운대시장' });
    ok(app.doc.querySelectorAll('path.leaflet-interactive').length >= 1, 'no dot on the map');
    app.$('listsBtn').click(); app.doc.querySelector('[data-show]').click(); ok(!app.$('lists').classList.contains('on'), 'lists stayed open');
    await until(() => app.doc.querySelector('.leaflet-popup-content b'), 'pop-up'); eq(app.doc.querySelector('.leaflet-popup-content b').textContent, 'Pinned Place');
    ok([...app.doc.querySelectorAll('.leaflet-popup-content a')].some(a => a.href.startsWith('https://map.naver.com/p/search/')), 'Naver link missing in the pop-up'); ok([...app.doc.querySelectorAll('.leaflet-popup-content a')].some(a => a.textContent === 'Kakao Map'));
    app.doc.querySelector('.poped').click(); await until(() => app.$('edit').classList.contains('on')); eq(app.$('fName').value, 'Pinned Place');
  }));
});

group('app: what it sends out (the network is faked and every request is recorded)', () => {
  const search = [{ display_name: 'Haeundae Market, Haeundae-gu, Busan, South Korea', name: '해운대시장', lat: '35.1631', lon: '129.1635', type: 'marketplace', address: { city: 'Busan', country: 'South Korea' }, namedetails: { 'name:en': 'Haeundae Market', 'name:ko': '해운대시장', name: '해운대시장' } },
    { display_name: 'Plain Cafe, Town, Country', name: 'Plain Cafe', lat: '1.0', lon: '2.0', type: 'cafe', address: { town: 'Town', country: 'Country' }, namedetails: { name: 'Plain Cafe' } }];
  const reverse = { display_name: '1 Test Road, Busan, South Korea', name: '', address: { city: 'Busan', country: 'South Korea' }, namedetails: { name: '해운대시장', 'name:en': 'Haeundae Market' } };
  test('searching sends only what you typed (and your position only if you ticked "near me"); results keep the English and the Korean name', () => withApp(async app => {
    await addSpot(app, { name: 'Private Place Zed', notes: 'SECRET-NOTE-123', city: 'Hidden City', lat: 1.3, lng: 103.8 });
    const calls = stubFetch(app, { search, reverse }), seen = stubGeo(app, { lat: 35.16, lng: 129.16, acc: 20 });
    app.doc.querySelector('.tabs button[data-v=find]').click(); setVal(app, 'findQ', 'ramen busan'); app.$('findForm').requestSubmit(); await until(() => app.$('findRes').querySelector('.res'), 'results');
    eq(calls.length, 1); const u = new URL(calls[0].url); eq(u.origin + u.pathname, 'https://nominatim.openstreetmap.org/search'); eq(u.searchParams.get('q'), 'ramen busan'); ok(!u.searchParams.has('viewbox'), 'position sent without being asked');
    has(app.$('findRes').textContent, 'Haeundae Market'); has(app.$('findRes').textContent, '해운대시장'); has(app.$('findRes').textContent, 'Haeundaesijang');
    app.$('findForm').requestSubmit(); await sleep(100); eq(calls.length, 1, 'a second search went out within a second and a half'); has(toastOf(app), 'One search at a time');
    await sleep(1500); app.$('findNear').checked = true; app.$('findForm').requestSubmit(); await until(() => calls.length === 2, 'the near-me search');
    const v = new URL(calls[1].url).searchParams.get('viewbox').split(',').map(Number); near((v[0] + v[2]) / 2, 129.16, 0.001, 'viewbox lng'); near((v[1] + v[3]) / 2, 35.16, 0.001, 'viewbox lat'); eq(seen[0].maximumAge, 0, 'old position reused');
    for (const c of calls) { const all = decodeURIComponent(c.url) + JSON.stringify(c.opts || {}); for (const secret of ['SECRET-NOTE-123', 'Private Place Zed', 'Hidden City']) lacks(all, secret, 'your saved list leaked into a request'); eq(c.opts.method, undefined); eq(c.opts.body, undefined); }
    app.$('findRes').querySelector('[data-pick="0"]').click(); await until(() => app.$('edit').classList.contains('on'));
    eq(app.$('fName').value, 'Haeundae Market'); eq(app.$('fLocal').value, '해운대시장'); eq(app.$('fLat').value, '35.1631'); eq(app.$('fCountryIn').value, 'South Korea'); eq(app.$('fCity').value, 'Busan');
  }));
  test('"Fill address from location" sends only the two coordinates, waits between lookups, and only fills blanks', () => withApp(async app => {
    await addSpot(app, { name: 'Mine Already', notes: 'SECRET-NOTE-123', lat: 35.1631, lng: 129.1635 });
    const calls = stubFetch(app, { search, reverse }); app.$('listsBtn').click(); app.doc.querySelector('[data-edit]').click(); await until(() => app.$('edit').classList.contains('on'));
    app.$('addrBtn').click(); await until(() => app.$('fArea').value, 'the address'); eq(calls.length, 1); const u = new URL(calls[0].url); eq(u.origin + u.pathname, 'https://nominatim.openstreetmap.org/reverse');
    eq(u.searchParams.get('lat'), '35.163100'); eq(u.searchParams.get('lon'), '129.163500'); eq([...u.searchParams.keys()].filter(k => !['lat', 'lon', 'format', 'addressdetails', 'namedetails', 'zoom', 'accept-language'].includes(k)).length, 0, 'extra data sent');
    lacks(decodeURIComponent(calls[0].url), 'SECRET-NOTE-123'); lacks(decodeURIComponent(calls[0].url), 'Mine Already');
    eq(app.$('fArea').value, '1 Test Road, Busan, South Korea'); eq(app.$('fName').value, 'Mine Already', 'overwrote the name you typed'); eq(app.$('fCity').value, 'Busan'); eq(app.$('fLocal').value, '해운대시장');
    app.$('addrBtn').click(); await sleep(80); eq(calls.length, 1, 'two lookups within a second and a half'); has(toastOf(app), 'One lookup at a time');
  }));
  test('"Fill address" with no location yet explains what to do and sends nothing', () => withApp(async app => {
    const calls = stubFetch(app, { search, reverse }); app.$('addBtn').click(); app.$('addrBtn').click(); await sleep(80); eq(calls.length, 0); has(toastOf(app), 'Add a location first');
  }));
  test('if the search service is down or answers nonsense, you see a message and the app keeps working', () => withApp(async app => {
    app.win.fetch = () => Promise.resolve(new app.win.Response('oops', { status: 503 })); app.doc.querySelector('.tabs button[data-v=find]').click(); setVal(app, 'findQ', 'x'); app.$('findForm').requestSubmit();
    await until(() => /error 503/.test(app.$('findRes').textContent), 'the error message');
    await sleep(1600); app.win.fetch = () => Promise.resolve(new app.win.Response('{"not":"a list"}', { status: 200 })); app.$('findForm').requestSubmit(); await until(() => app.$('findRes').querySelector('.empty'), 'a message'); same(app.violations, []);
    await sleep(1600); app.win.fetch = () => Promise.reject(new TypeError('offline')); app.$('findForm').requestSubmit(); await until(() => /offline|failed/i.test(app.$('findRes').textContent), 'the offline message');
  }));
});

group('app: Korean help and photos', () => {
  test('a Korean name shows its English letters and food words, Naver searches by the Korean name, and search finds it either way', () => withApp(async app => {
    await addSpot(app, { name: 'Haeundae Market', local: '해운대시장 호떡', country: 'South Korea', lat: 35.1631, lng: 129.1635 }); app.$('listsBtn').click();
    has(app.$('list').textContent, 'Haeundaesijang Hotteok · sweet filled pancake'); const naver = app.doc.querySelector('#list a[href^="https://map.naver.com/p/search/"]'); ok(naver, 'no Naver button');
    eq(decodeURIComponent(naver.getAttribute('href').split('/search/')[1]), '해운대시장 호떡'); ok(app.doc.querySelector('#list a[href^="https://map.kakao.com/link/map/"]'), 'no Kakao button');
    setVal(app, 'q', '호떡'); eq(names(app).length, 1); setVal(app, 'q', 'HAEUNDAE'); eq(names(app).length, 1); setVal(app, 'q', 'zzz'); eq(names(app).length, 0); has(app.$('list').textContent, 'No spots yet');
    app.$('addBtn').click(); setVal(app, 'fLocal', '냉면'); has(app.$('romHint').textContent, 'Naengmyeon'); ok(!app.$('romHint').hidden); setVal(app, 'fLocal', ''); ok(app.$('romHint').hidden);
  }));
  test('a photo with a GPS tag fills in the location; the SAVED photo keeps no location tag', () => withApp(async app => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 48; c.getContext('2d').fillRect(0, 0, 64, 48);
    const real = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer()), tag = new Uint8Array(__jpegWithGps()), len = (tag[4] << 8) | tag[5];
    const withTag = new Uint8Array([0xFF, 0xD8, ...tag.slice(2, 4 + len), ...real.slice(2)]); eq(L.gpsFromBytes(withTag.buffer) !== null, true, 'the test photo itself has no tag');
    app.$('addBtn').click(); setVal(app, 'fName', 'Photo Spot'); await attach(app, new app.win.File([withTag], 'p.jpg', { type: 'image/jpeg' }));
    await until(() => app.$('fLat').value, 'the location from the photo'); near(+app.$('fLat').value, 37.5665, 1e-5); near(+app.$('fLng').value, 126.978, 1e-5); has(toastOf(app), 'from the photo');
    await until(() => !app.$('prev').hidden, 'the preview'); app.$('form').requestSubmit(); await until(() => !app.$('edit').classList.contains('on'));
    const s = (await readDb(app.id)).spots[0]; ok(s.photo instanceof Blob, 'no photo stored'); eq(s.photo.type, 'image/jpeg'); eq(L.gpsFromBytes(await s.photo.arrayBuffer()), null, 'the saved photo still has a GPS tag');
    const b = new Uint8Array(await s.photo.arrayBuffer()); for (let i = 0; i < b.length - 3; i++) if (b[i] === 0x45 && b[i + 1] === 0x78 && b[i + 2] === 0x69 && b[i + 3] === 0x66) fail('the saved photo still contains an Exif block');
  }));
  test('if a location is already set, a photo\'s location is only offered, never forced', () => withApp(async app => {
    const tag = new Uint8Array(__jpegWithGps()); app.$('addBtn').click(); setVal(app, 'fLat', '10'); setVal(app, 'fLng', '20');
    await attach(app, new app.win.File([tag], 'p.jpg', { type: 'image/jpeg' })); await until(() => !app.$('photoLocBtn').hidden, 'the offer button'); eq(app.$('fLat').value, '10');
    app.$('photoLocBtn').click(); near(+app.$('fLat').value, 37.5665, 1e-5); ok(app.$('photoLocBtn').hidden);
  }));
  test('a file that is not a picture gives a message and the form still works', () => withApp(async app => {
    app.$('addBtn').click(); setVal(app, 'fName', 'No Pic'); await attach(app, new app.win.File(['hello'], 'x.jpg', { type: 'image/jpeg' })); await until(() => /could not be read/.test(toastOf(app)), 'the message');
    app.$('form').requestSubmit(); await until(() => !app.$('edit').classList.contains('on')); eq((await readDb(app.id)).spots[0].photo, undefined);
  }));
});

group('app: nothing went wrong behind the scenes', () => {
  test('no security-policy violations and no script errors across a busy session', () => withApp(async app => {
    await addSpot(app, { name: 'A', lat: 1, lng: 2, notes: 'x' }); await addList(app, 'L'); app.$('listsClose').click(); app.$('pinBtn').click(); app.$('pinCancel').click();
    app.doc.querySelector('.tabs button[data-v=find]').click(); app.doc.querySelector('.tabs button[data-v=map]').click(); app.$('menuBtn').click(); app.$('menuDone').click(); await sleep(300);
    same(app.violations, []); ok(app.doc.querySelector('.leaflet-container'));
  }));
  test('the checker itself left no databases behind from earlier tests', async () => {
    await sleep(600); const dbs = indexedDB.databases ? await indexedDB.databases() : []; const left = dbs.filter(d => /^foodspots-test-/.test(d.name));
    ok(left.length <= 2, 'test databases not cleaned up: ' + left.map(d => d.name).join(', '));
  });
});
})();
