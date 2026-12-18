'use strict';
/* Checks on the app's FILES (not on what they do): are all files there, does the security policy still hold, does the page
   only talk to the websites it is allowed to, did anybody forget to refresh the version code. Reads ../docs/ as a stranger would. */
(function () {
const { group, test, ok, eq, same, has, lacks, fail } = Check;
const cache = new Map();
async function bytes(path) {
  if (!cache.has(path)) cache.set(path, fetch('../' + path, { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(path + ' answered ' + r.status); return r.arrayBuffer(); }));
  return cache.get(path);
}
const text = async path => new TextDecoder().decode(await bytes(path));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha = async b => hex(await crypto.subtle.digest('SHA-256', b));
const html = async () => new DOMParser().parseFromString(await text('docs/index.html'), 'text/html');
const swFiles = async () => { const m = /const FILES = \[(.*?)\];/s.exec(await text('docs/sw.js')); if (!m) fail('cannot find FILES in sw.js'); return [...m[1].matchAll(/'([^']*)'/g)].map(x => x[1]); };
const SOURCES = ['docs/js/app.js', 'docs/js/logic.js', 'docs/sw.js', 'docs/index.html', 'docs/css/style.css', 'docs/manifest.webmanifest'];

group('files: everything is present and listed', () => {
  test('index.html only loads files that exist', async () => {
    const d = await html(), refs = [...d.querySelectorAll('link[href], script[src]')].map(e => e.getAttribute('href') || e.getAttribute('src'));
    ok(refs.length >= 6, 'expected at least 6 files, found ' + refs.length);
    for (const r of refs) { ok(!/^([a-z]+:)?\/\//i.test(r), 'loads from another website: ' + r); await bytes('docs/' + r); }
  });
  test('scripts load in the right order: Leaflet, then logic.js, then app.js', async () => {
    const s = [...(await html()).querySelectorAll('script[src]')].map(e => e.getAttribute('src'));
    same(s, ['vendor/leaflet.js', 'js/logic.js', 'js/app.js']);
  });
  test('every file the app needs is in the offline list in sw.js', async () => {
    const files = await swFiles(), d = await html();
    const need = [...d.querySelectorAll('link[href], script[src]')].map(e => e.getAttribute('href') || e.getAttribute('src'));
    const man = JSON.parse(await text('docs/manifest.webmanifest')); man.icons.forEach(i => need.push(i.src));
    need.push('index.html', 'manifest.webmanifest'); const css = await text('docs/css/style.css');
    for (const u of css.matchAll(/url\(\s*['"]?([^'")]+)/g)) if (!u[1].startsWith('data:')) need.push('css/' + u[1]);
    for (const n of new Set(need)) ok(files.includes(n), n + ' is used by the app but missing from FILES in sw.js (it would not work offline)');
  });
  test('every file in the offline list really exists', async () => { for (const f of await swFiles()) if (f !== './') await bytes('docs/' + f); });
  test('VERSION CODE: sw.js matches the current files (if this fails, run tools\\stamp.bat)', async () => {
    const files = (await swFiles()).filter(f => f !== './').sort(), textExt = ['.html', '.js', '.css', '.webmanifest', '.txt', '.md', ''];
    let lines = '';
    for (const f of files) {
      let b = new Uint8Array(await bytes('docs/' + f)); const ext = f.includes('.') ? f.slice(f.lastIndexOf('.')).toLowerCase() : '';
      if (textExt.includes(ext)) b = b.filter(x => x !== 13);
      lines += f + ':' + await sha(b) + '\n';
    }
    const want = 'foodspots-' + (await sha(new TextEncoder().encode(lines))).slice(0, 8);
    const got = /const CACHE = '([^']*)'/.exec(await text('docs/sw.js'));
    ok(got, 'no CACHE line in sw.js'); eq(got[1], want, 'sw.js has an old version code, so phones would keep showing the old app');
  });
  test('manifest: name, standalone display, and real PNG icons of the sizes it claims', async () => {
    const m = JSON.parse(await text('docs/manifest.webmanifest'));
    eq(m.display, 'standalone'); eq(m.start_url, './'); eq(m.scope, './'); ok(m.name && m.short_name, 'no name');
    const sizes = m.icons.map(i => i.sizes); ok(sizes.includes('192x192') && sizes.includes('512x512'), 'needs 192 and 512 icons');
    for (const i of m.icons) {
      const url = URL.createObjectURL(new Blob([await bytes('docs/' + i.src)], { type: 'image/png' }));
      const [w, h] = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => rej(new Error(i.src + ' is not a readable image')); im.src = url; });
      URL.revokeObjectURL(url); eq(w + 'x' + h, i.sizes, i.src);
    }
    for (const f of ['icon-180.png']) await bytes('docs/icons/' + f);
  });
  test('Leaflet (the map library) is the bundled 1.9.4 copy, unedited', async () => {
    const js = await text('docs/vendor/leaflet.js'); has(js, 'Leaflet 1.9.4');
    // pinned to the copies that were set up with the app: this notices ANY change, it does not prove they match the upstream release
    eq(await sha(await bytes('docs/vendor/leaflet.js')), 'db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a', 'leaflet.js was changed');
    eq(await sha(await bytes('docs/vendor/leaflet.css')), 'a7837102824184820dfa198d1ebcd109ff6d0ff9a2672a074b9a1b4d147d04c6', 'leaflet.css was changed');
  });
  test('.gitignore keeps backup files and zips out of the repository', async () => {
    const g = await text('.gitignore'); has(g, 'yummizz-backup-'); has(g, 'food-spots-backup-'); has(g, '*.json'); has(g, '_originals/');
  });
});

group('privacy and security rules', () => {
  const directives = async () => {
    const c = (await html()).querySelector('meta[http-equiv="Content-Security-Policy"]'); ok(c, 'the Content-Security-Policy tag is missing');
    return Object.fromEntries(c.content.split(';').map(s => s.trim()).filter(Boolean).map(s => { const [k, ...v] = s.split(/\s+/); return [k, v]; }));
  };
  test('security policy: nothing but this app and two named OpenStreetMap services', async () => {
    const d = await directives(), flat = JSON.stringify(d);
    same(d['default-src'], ["'self'"]); same(d['script-src'], ["'self'"]); same(d['style-src'], ["'self'"]);
    same(d['connect-src'], ["'self'", 'https://nominatim.openstreetmap.org']);
    same(d['img-src'].slice().sort(), ["'self'", 'blob:', 'data:', 'https://tile.openstreetmap.org'].sort());
    same(d['object-src'], ["'none'"]); same(d['base-uri'], ["'none'"]); same(d['form-action'], ["'none'"]);
    lacks(flat, 'unsafe'); lacks(flat, '"*"'); lacks(flat, 'http:'); lacks(flat, 'cdn');
  });
  test('no inline scripts, no inline styles, no on-click style attributes (the policy would block them anyway)', async () => {
    const d = await html();
    eq(d.querySelectorAll('script:not([src])').length, 0, 'inline script'); eq(d.querySelectorAll('style').length, 0, 'inline <style>'); eq(d.querySelectorAll('[style]').length, 0, 'style="" attribute');
    for (const e of d.querySelectorAll('*')) for (const a of e.attributes) ok(!/^on/i.test(a.name), 'inline handler ' + a.name + ' on <' + e.localName + '>');
  });
  test('the only websites named anywhere in the code are the ones the app is meant to use', async () => {
    const allowed = new Set(['nominatim.openstreetmap.org', 'tile.openstreetmap.org', 'www.google.com', 'maps.apple.com', 'map.naver.com', 'map.kakao.com', 'uri.amap.com']);
    for (const f of SOURCES) for (const m of (await text(f)).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) ok(allowed.has(m[1].toLowerCase()), f + ' mentions an unexpected website: ' + m[1]);
  });
  test('the app only ever sends requests to Nominatim (search and address lookup), and nothing else', async () => {
    const app = await text('docs/js/app.js');
    const all = [...app.matchAll(/\bfetch\(/g)].length, lit = [...app.matchAll(/\bfetch\(\s*'https:\/\/nominatim\.openstreetmap\.org\/(search|reverse)\?'/g)].length;
    eq(all, 2, 'expected exactly the two lookups'); eq(lit, all, 'a request goes somewhere else, or its address is built dynamically');
    for (const w of ['XMLHttpRequest', 'WebSocket', 'sendBeacon', 'EventSource', 'importScripts', 'postMessage']) lacks(app, w);
    lacks(await text('docs/js/logic.js'), 'fetch(');
  });
  test('no tracking, analytics, adverts, remote code or cookies', async () => {
    const bad = ['gtag', 'google-analytics', 'googletagmanager', 'fbq(', 'mixpanel', 'segment.', 'sentry', 'hotjar', 'doubleclick', 'adsbygoogle', 'document.cookie', 'sessionStorage', 'eval(', 'new Function', 'document.write', 'insertAdjacentHTML', 'outerHTML'];
    for (const f of ['docs/js/app.js', 'docs/js/logic.js', 'docs/index.html', 'docs/sw.js']) { const t = (await text(f)).toLowerCase(); for (const b of bad) ok(!t.includes(b.toLowerCase()), f + ' contains "' + b + '"'); }
  });
  test('only one thing is kept outside the database: the date of the last backup', async () => {
    const app = await text('docs/js/app.js'); const uses = [...app.matchAll(/localStorage\.(\w+)\(([^)]*)\)/g)];
    ok(uses.length >= 1); for (const u of uses) ok(/LS_BACKUP/.test(u[2]), 'localStorage is used for something else: ' + u[0]);
  });
  test('links that open other websites cannot reach back into the app (noopener)', async () => {
    const app = await text('docs/js/app.js'), blank = [...app.matchAll(/_blank/g)].length, safe = [...app.matchAll(/noopener noreferrer/g)].length;
    ok(blank >= 2); eq(safe, blank, 'a _blank link is missing noopener');
  });
  test('test mode can only ever open a separate "foodspots-test-" database, never the real one', async () => {
    const app = await text('docs/js/app.js');
    has(app, "/^[a-z0-9]{4,24}$/"); has(app, "const DB_NAME = TEST ? 'foodspots-test-' + TEST : 'foodspots';"); has(app, "if (!TEST) {"); // sw + persistence only for the real app
  });
});

group('page structure', () => {
  test('every element the code looks up by id exists in the page (a missing one stops the whole app)', async () => {
    const d = await html(), app = await text('docs/js/app.js'), ids = new Set([...app.matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g)].map(m => m[1]));
    ['v-map', 'v-find'].forEach(i => ids.add(i)); ok(ids.size > 50, 'only found ' + ids.size + ' ids; the checker may be reading the wrong thing');
    for (const i of ids) ok(d.getElementById(i), 'app.js uses #' + i + ' but index.html has no element with that id');
  });
  test('no two elements share an id', async () => {
    const seen = new Set(); for (const e of (await html()).querySelectorAll('[id]')) { ok(!seen.has(e.id), 'duplicate id ' + e.id); seen.add(e.id); }
  });
  test('every label points at a real field, and every field has a name a screen reader can use', async () => {
    const d = await html();
    for (const l of d.querySelectorAll('label[for]')) ok(d.getElementById(l.getAttribute('for')), 'label for missing #' + l.getAttribute('for'));
    for (const f of d.querySelectorAll('input:not([type=hidden]), select, textarea')) {
      const named = f.getAttribute('aria-label') || (f.id && d.querySelector('label[for="' + f.id + '"]')) || f.closest('label');
      ok(named, 'unnamed field: <' + f.localName + ' id="' + f.id + '">');
    }
  });
  test('every button has words (or an aria-label), every image has alt text', async () => {
    const d = await html();
    for (const b of d.querySelectorAll('button')) ok(b.textContent.trim() || b.getAttribute('aria-label'), 'empty button #' + b.id);
    for (const i of d.querySelectorAll('img')) ok(i.hasAttribute('alt'), 'image without alt: #' + i.id);
  });
  test('the app is called YUMMIZZ everywhere you can see it (tab title, heading, home-screen name), and the old name is gone', async () => {
    const d = await html(), m = JSON.parse(await text('docs/manifest.webmanifest'));
    eq(d.title, 'YUMMIZZ'); eq(d.querySelector('h1').textContent, 'YUMMIZZ'); eq(d.querySelector('meta[name="apple-mobile-web-app-title"]').content, 'YUMMIZZ'); eq(m.name, 'YUMMIZZ'); eq(m.short_name, 'YUMMIZZ');
    for (const f of ['docs/index.html', 'docs/manifest.webmanifest', 'docs/js/app.js', 'docs/js/logic.js']) lacks((await text(f)).toLowerCase(), 'food spots', f + ' still shows the old name');
  });
  test('the storage name from before the rename is still used, so nobody\'s saved spots disappear', async () => {
    has(await text('docs/js/app.js'), "'foodspots'"); has(await text('docs/js/logic.js'), "data.app !== 'foodspots'");
  });
  test('the page declares its language and a phone-sized viewport', async () => {
    const d = await html(); ok(d.documentElement.lang); has(d.querySelector('meta[name=viewport]').content, 'width=device-width');
  });
  test('the map is the first tab and starts selected; the lists sheet starts closed', async () => {
    const d = await html(); eq(d.querySelector('.tabs button').dataset.v, 'map'); eq(d.querySelector('.tabs button').getAttribute('aria-selected'), 'true');
    ok(!d.getElementById('lists').classList.contains('on')); ok(!d.getElementById('v-map').hasAttribute('hidden')); ok(d.getElementById('v-find').hasAttribute('hidden'));
  });
});
})();
