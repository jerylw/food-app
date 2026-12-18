'use strict';
/* Checks on the app's "thinking" (docs/js/logic.js). The right answers are written out here by hand (or worked out
   independently), never produced by the app's own code, so a mistake in the app cannot hide behind itself. */
(function () {
const { group, test, ok, eq, same, near, has, lacks } = Check;
const L = FoodLogic;

/* ---- a small seeded random generator, so "random" runs are the same every time and failures can be repeated ---- */
function rng(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, a) => a[Math.floor(r() * a.length)];
const BITS = ['', ' ', '  ', '\n', '\t', 'Ramen', 'café', '해운대', '😀', '\uD83D', '<b>', '"', "'", '&', 'a b', 'x'.repeat(310), 'ünï'];
function junkString(r) {
  if (r() < 0.25) return 'a'.repeat(Math.floor(290 + r() * 20)) + pick(r, [' ', '  ', ' b', '😀', '\n']) + pick(r, ['', 'b', 'bb']); // lands on the length limits
  let s = ''; for (let i = Math.floor(r() * 6); i > 0; i--) s += pick(r, BITS); return s;
}
const VALUES = [null, undefined, true, false, 0, -0, 1, 3, 5, 3.5, NaN, Infinity, -1, 99999, [], {}, { a: 1 }, 'https://www.google.com/maps', 'javascript:alert(1)', 'http://google.com', 37.5, -122.4, 200, 91];
function junkValue(r) { return r() < 0.5 ? junkString(r) : pick(r, VALUES); }
function junkRecord(r) {
  const o = {};
  for (const k of ['id', 'name', 'local', 'cat', 'area', 'notes', 'city', 'country', 'rating', 'price', 'eaten', 'link', 'added', 'updated', 'eatenOn', 'lat', 'lng', 'photo']) if (r() < 0.7) o[k] = junkValue(r);
  if (r() < 0.6) { o.id = 'id' + Math.floor(r() * 1e6); o.name = junkString(r) + 'n'; }
  return o;
}
const good = (extra) => Object.assign({ id: 'a1', name: 'Ramen Ichi', cat: 'Restaurants', city: 'Seoul', country: 'South Korea', rating: 4, price: 2, eaten: false, added: 1000, updated: 2000, lat: 37.5, lng: 127 }, extra);

group('clean(): makes any saved or restored record safe', () => {
  test('rejects things that are not a usable record', () => {
    for (const bad of [null, undefined, 5, 'x', true, [], {}, { id: 'a' }, { id: '', name: 'x' }, { id: 'a', name: '   ' }, { id: 5, name: 'x' }, { id: 'x'.repeat(101), name: 'x' }, { name: 'x' }])
      eq(L.clean(bad), null, 'for ' + Check.show(bad));
  });
  test('keeps a good record exactly as it was', () => {
    const c = L.clean(good({ local: '라멘', area: '1 Road', notes: 'order the spicy one', link: 'https://maps.app.goo.gl/abc', eatenOn: 5 }));
    same(c, { id: 'a1', name: 'Ramen Ichi', local: '라멘', cat: 'Restaurants', area: '1 Road', notes: 'order the spicy one', city: 'Seoul', country: 'South Korea', rating: 4, price: 2, eaten: false, link: 'https://maps.app.goo.gl/abc', added: 1000, updated: 2000, eatenOn: 5, lat: 37.5, lng: 127 });
  });
  test('ratings and prices outside their range, or not whole numbers, become 0', () => {
    for (const v of [6, -1, 3.5, '5', NaN, Infinity, null]) { eq(L.clean(good({ rating: v })).rating, 0, 'rating ' + Check.show(v)); eq(L.clean(good({ price: v })).price, 0, 'price ' + Check.show(v)); }
    eq(L.clean(good({ rating: 5 })).rating, 5); eq(L.clean(good({ price: 4 })).price, 4); eq(L.clean(good({ rating: 0 })).rating, 0);
  });
  test('"eaten" is only true for the real boolean true', () => {
    for (const v of ['true', 1, 'yes', {}, [], null]) eq(L.clean(good({ eaten: v })).eaten, false, Check.show(v));
    eq(L.clean(good({ eaten: true })).eaten, true);
  });
  test('coordinates: both must be numbers inside the world, otherwise both are dropped', () => {
    for (const [la, ln] of [[91, 0], [-91, 0], [0, 181], [0, -181], ['1', '2'], [1, undefined], [undefined, 1], [NaN, 1], [Infinity, 1], [null, null]]) {
      const c = L.clean(good({ lat: la, lng: ln })); ok(!('lat' in c) && !('lng' in c), 'kept ' + Check.show([la, ln]));
    }
    const c = L.clean(good({ lat: -90, lng: 180 })); eq(c.lat, -90); eq(c.lng, 180);
  });
  test('links: only https Google links survive', () => {
    eq(L.clean(good({ link: 'javascript:alert(1)' })).link, '');
    eq(L.clean(good({ link: 'http://www.google.com/maps' })).link, '');
    eq(L.clean(good({ link: 'https://evil.example/?q=google.com' })).link, '');
    eq(L.clean(good({ link: 'https://www.google.com/maps/place/X' })).link, 'https://www.google.com/maps/place/X');
  });
  test('text is cut to its limit (name 300, notes 20000)', () => {
    eq(L.clean(good({ name: 'n'.repeat(500) })).name.length, 300);
    eq(L.clean(good({ notes: 'n'.repeat(30000) })).notes.length, 20000);
  });
  test('cutting text never leaves a trailing space (cleaning twice must give the same answer)', () => {
    const c = L.clean(good({ name: 'a'.repeat(299) + ' bbbb' }));
    eq(c.name, c.name.trim(), 'name ends with a space after being cut');
    same(L.clean(c), c);
  });
  test('cutting text never splits an emoji in half', () => {
    const c = L.clean(good({ name: 'a'.repeat(299) + '😀' }));
    ok(!/[\uD800-\uDBFF]$/.test(c.name), 'name ends with half an emoji');
  });
  test('a photo that is a real Blob is kept; anything else is dropped', () => {
    const b = new Blob(['x'], { type: 'image/jpeg' });
    eq(L.clean(good({ photo: b })).photo, b);
    for (const v of ['data:image/png;base64,AAAA', {}, 5, [], null]) ok(!('photo' in L.clean(good({ photo: v }))), 'kept ' + Check.show(v));
  });
  test('hostile keys cannot change anything outside the record', () => {
    const c = L.clean(JSON.parse('{"id":"a","name":"x","__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":2}}}'));
    eq({}.polluted, undefined); eq(c.polluted, undefined);
    same(Object.keys(c).sort(), ['added', 'area', 'cat', 'city', 'country', 'eaten', 'id', 'link', 'local', 'name', 'notes', 'price', 'rating', 'updated']);
  });
  test('IDEMPOTENT: cleaning an already-clean record changes nothing (3000 random records)', () => {
    const r = rng(11); let kept = 0;
    for (let i = 0; i < 3000; i++) { const a = L.clean(junkRecord(r)); if (a) { kept++; same(L.clean(a), a, 'record ' + i); } }
    ok(kept > 300, 'the random records were too broken to test anything (' + kept + ' usable)');
  });
  test('NEVER THROWS on random junk (3000 random records, plus odd values)', () => {
    const r = rng(12);
    for (let i = 0; i < 3000; i++) L.clean(junkRecord(r));
    for (const v of [Object.create(null), new Date(), /x/, Symbol.iterator, () => 1, new Proxy({}, {})]) L.clean(v);
  });
});

group('txt / whole / stamp: the small cleaners', () => {
  test('txt trims, cuts, and returns "" for non-text', () => {
    eq(L.txt('  hi  ', 10), 'hi'); eq(L.txt('abcdef', 3), 'abc'); eq(L.txt(5, 3), ''); eq(L.txt(null, 3), ''); eq(L.txt(undefined, 3), ''); eq(L.txt(['a'], 3), '');
  });
  test('whole accepts only whole numbers in range', () => {
    eq(L.whole(3, 0, 5), 3); eq(L.whole(0, 0, 5), 0); eq(L.whole(5, 0, 5), 5); eq(L.whole(6, 0, 5), 0); eq(L.whole(2.5, 0, 5), 0); eq(L.whole('2', 0, 5), 0);
  });
  test('stamp accepts only positive finite numbers', () => {
    eq(L.stamp(1), 1); eq(L.stamp(0), 0); eq(L.stamp(-5), 0); eq(L.stamp(NaN), 0); eq(L.stamp(Infinity), 0); eq(L.stamp('5'), 0);
  });
});

group('safeLink(): only real Google Maps links are kept', () => {
  test('accepts Google link forms', () => {
    for (const u of ['https://www.google.com/maps/place/X', 'https://maps.app.goo.gl/abc123', 'https://goo.gl/maps/xyz', 'https://www.google.co.uk/maps?q=1', 'https://g.page/foo', 'https://maps.google.com/?q=a', 'https://google.com.sg/maps'])
      ok(L.safeLink(u), 'rejected ' + u);
  });
  test('rejects everything that only looks like Google', () => {
    for (const u of ['http://www.google.com', 'javascript:alert(1)', 'data:text/html,x', 'https://evil.com/?u=google.com', 'https://google.com.evil.com', 'https://evilgoogle.com',
      'https://notgoogle.com', 'https://google.com@evil.com/', '//google.com', 'ftp://google.com', 'https://goo.gl.evil.com', 'https://evil.com/https://google.com', '', null, undefined, 5, {}, 'not a url'])
      eq(L.safeLink(u), '', Check.show(u));
  });
  test('IDEMPOTENT: a kept link stays exactly the same when checked again', () => {
    for (const u of ['https://www.google.com/maps/place/X Y', 'https://maps.app.goo.gl/abc123?x=1#frag', 'HTTPS://WWW.GOOGLE.COM/MAPS']) { const a = L.safeLink(u); ok(a, u); eq(L.safeLink(a), a); }
  });
});

group('distance and region', () => {
  test('km: known distances', () => {
    near(L.km({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }), 111.19, 0.05, '1 degree at the equator');
    near(L.km({ lat: 37.5665, lng: 126.978 }, { lat: 35.1796, lng: 129.0756 }), 325, 3, 'Seoul to Busan');
    near(L.km({ lat: 1.3521, lng: 103.8198 }, { lat: 3.139, lng: 101.6869 }), 309, 4, 'Singapore to Kuala Lumpur');
    near(L.km({ lat: 0, lng: 0 }, { lat: 0, lng: 180 }), 20015, 5, 'half way round the world');
  });
  test('km: zero for the same place, and the same both ways round', () => {
    const a = { lat: 37.5, lng: 127 }, b = { lat: -33.9, lng: 151.2 };
    eq(L.km(a, a), 0); eq(L.km(a, b), L.km(b, a));
  });
  test('fmtKm: metres under 1 km, one decimal under 100 km, whole km above', () => {
    eq(L.fmtKm(0), '0 m'); eq(L.fmtKm(0.5), '500 m'); eq(L.fmtKm(1.234), '1.2 km'); eq(L.fmtKm(99.94), '99.9 km'); eq(L.fmtKm(150.4), '150 km');
  });
  test('fmtKm: never shows "1000 m" or "100.0 km" at the borders', () => {
    eq(L.fmtKm(0.9996), '1.0 km'); eq(L.fmtKm(99.96), '100 km');
  });
  test('region: Korea and China by country name, with Taiwan / Hong Kong / Macau left out', () => {
    eq(L.region({ country: 'South Korea' }), 'kr'); eq(L.region({ country: '대한민국' }), 'kr'); eq(L.region({ country: 'China' }), 'cn');
    for (const c of ['Taiwan', 'Hong Kong, China', 'Macau, China', 'Japan', 'Singapore']) eq(L.region({ country: c }), '', c);
  });
  test('region: guessed from coordinates only when no country is set; Japan stays Japan', () => {
    eq(L.region({ lat: 37.5665, lng: 126.978 }), 'kr', 'Seoul'); eq(L.region({ lat: 35.1796, lng: 129.0756 }), 'kr', 'Busan'); eq(L.region({ lat: 33.4996, lng: 126.5312 }), 'kr', 'Jeju');
    eq(L.region({ lat: 33.5902, lng: 130.4017 }), '', 'Fukuoka'); eq(L.region({ lat: 34.4, lng: 129.3 }), '', 'Tsushima'); eq(L.region({ lat: 35.68, lng: 139.69 }), '', 'Tokyo'); eq(L.region({ lat: 1.35, lng: 103.82 }), '', 'Singapore');
    eq(L.region({ country: 'Japan', lat: 37.5665, lng: 126.978 }), '', 'a set country wins over coordinates');
  });
});

group('links(): the buttons that open other map apps', () => {
  const hosts = new Set(['www.google.com', 'maps.apple.com', 'map.naver.com', 'map.kakao.com', 'uri.amap.com']);
  test('a normal spot gets Google, Directions and Apple, all https, on known hosts', () => {
    const l = L.links({ name: 'Maxwell Food Centre', city: 'Singapore', lat: 1.28, lng: 103.84 });
    same(l.map(x => x[0]), ['Google Maps', 'Directions', 'Apple Maps']);
    for (const [, h] of l) { const u = new URL(h); eq(u.protocol, 'https:'); ok(hosts.has(u.hostname), 'unexpected host ' + u.hostname); }
    eq(new URL(l[0][1]).searchParams.get('query'), '1.28,103.84'); eq(new URL(l[1][1]).searchParams.get('destination'), '1.28,103.84');
    eq(new URL(l[2][1]).searchParams.get('q'), 'Maxwell Food Centre'); eq(new URL(l[2][1]).searchParams.get('ll'), '1.28,103.84');
  });
  test('without coordinates, the name and city are used for the search', () => {
    const l = L.links({ name: 'Joe & Co #1', city: 'Austin' });
    eq(new URL(l[0][1]).searchParams.get('query'), 'Joe & Co #1 Austin');
    eq(new URL(l[2][1]).searchParams.get('address'), 'Joe & Co #1 Austin');
  });
  test('names with & # ? and quotes cannot break out of their link', () => {
    const l = L.links({ name: 'A&b=c #1?x=y"\'<>', lat: 1, lng: 2 });
    eq(new URL(l[2][1]).searchParams.get('q'), 'A&b=c #1?x=y"\'<>'); eq([...new URL(l[2][1]).searchParams.keys()].join(), 'q,ll');
  });
  test('Korea adds Naver and Kakao, and Naver searches by the Korean name', () => {
    const l = L.links({ name: 'Haeundae Market', local: '해운대시장', country: 'South Korea', lat: 35.16, lng: 129.16 });
    same(l.map(x => x[0]), ['Google Maps', 'Directions', 'Apple Maps', 'Naver Map', 'Kakao Map']);
    eq(l[3][1], 'https://map.naver.com/p/search/' + encodeURIComponent('해운대시장'));
    has(l[4][1], encodeURIComponent('해운대시장') + ',35.16,129.16');
  });
  test('Korea without coordinates still gets Naver (by name), but no Kakao', () => {
    const l = L.links({ name: 'Some Place', country: 'South Korea' });
    same(l.map(x => x[0]), ['Google Maps', 'Directions', 'Apple Maps', 'Naver Map']);
  });
  test('China adds Amap, with the right longitude,latitude order, only when there are coordinates', () => {
    const l = L.links({ name: 'Noodles', country: 'China', lat: 31.23, lng: 121.47 });
    eq(l[3][0], 'Amap 高德'); eq(new URL(l[3][1]).searchParams.get('position'), '121.47,31.23');
    eq(L.links({ name: 'Noodles', country: 'China' }).length, 3);
  });
  test('a saved link that is not Google is ignored; a Google one is used', () => {
    eq(new URL(L.links({ name: 'x', link: 'https://evil.example/' })[0][1]).hostname, 'www.google.com');
    eq(L.links({ name: 'x', link: 'https://maps.app.goo.gl/abc' })[0][1], 'https://maps.app.goo.gl/abc');
  });
});

group('parseLink(): reading a pasted Google Maps link', () => {
  test('a full place link gives the name and the exact pin', () => {
    const r = L.parseLink('https://www.google.com/maps/place/Jungsik+Seoul/@37.5237,127.0386,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d37.5231!4d127.0392');
    eq(r.name, 'Jungsik Seoul'); eq(r.lat, 37.5231); eq(r.lng, 127.0392);
  });
  test('the @lat,lng form works when there is no pin data', () => {
    const r = L.parseLink('https://www.google.com/maps/place/Cafe/@1.3521,103.8198,15z'); eq(r.lat, 1.3521); eq(r.lng, 103.8198);
  });
  test('?q=lat,lng and ?query=name', () => {
    const a = L.parseLink('https://www.google.com/maps?q=37.5,127.0'); eq(a.lat, 37.5); eq(a.lng, 127);
    const b = L.parseLink('https://www.google.com/maps/search/?api=1&query=ramen+shop'); eq(b.name, 'ramen shop'); eq(b.lat, undefined);
  });
  test('percent-encoded names are decoded', () => { eq(L.parseLink('https://www.google.com/maps/place/Caf%C3%A9+Luna/').name, 'Café Luna'); });
  test('nonsense gives an empty answer, never an error', () => {
    for (const u of ['', 'not a url', 'https://', 'https://www.google.com/maps/place/%E0%A4%A/', 'javascript:alert(1)', 'https://x/' + '%'.repeat(50)]) same(L.parseLink(u), {}, Check.show(u));
  });
});

group('Korean help: names in English letters and food words (offline, approximate)', () => {
  test('romanize: well-known names come out right', () => {
    const v = { '한국어': 'Hangugeo', '해운대': 'Haeundae', '냉면': 'Naengmyeon', '비빔밥': 'Bibimbap', '김치': 'Gimchi', '서울': 'Seoul', '부산': 'Busan', '불고기': 'Bulgogi',
      '삼겹살': 'Samgyeopsal', '떡볶이': 'Tteokbokki', '순두부찌개': 'Sundubujjigae', '호떡': 'Hotteok', '제주': 'Jeju', '김밥': 'Gimbap', '치킨': 'Chikin', '갈비': 'Galbi', '막걸리': 'Makgeolli' };
    for (const [k, w] of Object.entries(v)) eq(L.romanize(k), w, k);
  });
  test('romanize: words separated by spaces each start with a capital; other characters are kept', () => {
    eq(L.romanize('해운대 시장'), 'Haeundae Sijang'); eq(L.romanize('Café 해운대'), 'Café Haeundae'); eq(L.romanize('Hello World 123'), 'Hello World 123'); eq(L.romanize(''), '');
  });
  test('romanize: always gives the same answer and never throws on odd text', () => {
    const r = rng(21);
    for (let i = 0; i < 1000; i++) { const s = junkString(r) + pick(r, ['', '한', '국', '어', '닭', '값', '읽']) + junkString(r); const a = L.romanize(s); eq(L.romanize(s), a); ok(typeof a === 'string'); }
    L.romanize(null); L.romanize(undefined); L.romanize(12345);
  });
  test('hintFor: gives the reading plus up to three food words; nothing for non-Korean', () => {
    const h = L.hintFor({ name: 'x', local: '냉면' }); has(h, 'Naengmyeon'); has(h, 'cold noodles');
    const s = L.hintFor({ local: '순두부찌개' }); has(s, 'soft tofu stew'); lacks(s, ', tofu', 'a shorter word inside a longer one is not repeated');
    eq(L.hintFor({ name: 'Cafe Luna' }), ''); eq(L.hintFor({}), ''); eq(L.hintFor({ name: '' , local: ''}), '');
    ok(L.hintFor({ local: '삼겹살 갈비 냉면 불고기 치킨' }).split(' · ')[1].split(', ').length <= 3, 'more than three meanings');
  });
  test('hintFor: a Korean name in the "name" field works too', () => { has(L.hintFor({ name: '해운대 호떡' }), 'sweet filled pancake'); });
  test('every food word in the glossary romanizes without error and has a meaning', () => {
    ok(L.GLOSS.length > 80, 'glossary is small'); for (const [w, m] of L.GLOSS) { ok(/^[가-힣]+$/.test(w), 'not Korean: ' + w); ok(m && L.romanize(w).length > 1, w); }
  });
});

/* ---- a photo with a GPS tag, built by hand byte by byte ---- */
function jpegWithGps(o = {}) {
  const le = !!o.le, lat = o.lat || [[37, 1], [33, 1], [594, 10]], lng = o.lng || [[126, 1], [58, 1], [408, 10]];
  const u16 = n => le ? [n & 255, n >> 8] : [n >> 8, n & 255];
  const u32 = n => le ? [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255] : [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const t = [...(le ? [0x49, 0x49] : [0x4D, 0x4D]), ...u16(42), ...u32(8)];            // TIFF header
  t.push(...u16(1));                                                                   // IFD0 with one entry
  if (o.noGps) t.push(...u16(0x010F), ...u16(2), ...u32(4), 0x61, 0x62, 0x63, 0); else t.push(...u16(0x8825), ...u16(4), ...u32(1), ...u32(26)); // pointer to the GPS block
  t.push(...u32(0));
  if (!o.noGps) {
    t.push(...u16(4));                                                                 // GPS block with four entries
    t.push(...u16(1), ...u16(2), ...u32(2), (o.latRef || 'N').charCodeAt(0), 0, 0, 0);
    t.push(...u16(2), ...u16(5), ...u32(3), ...u32(80));
    t.push(...u16(3), ...u16(2), ...u32(2), (o.lngRef || 'E').charCodeAt(0), 0, 0, 0);
    t.push(...u16(4), ...u16(5), ...u32(3), ...u32(104));
    t.push(...u32(0));
    lat.forEach(([n, d]) => t.push(...u32(n), ...u32(d))); lng.forEach(([n, d]) => t.push(...u32(n), ...u32(d)));
  }
  const payload = [0x45, 0x78, 0x69, 0x66, 0, 0, ...t];
  const len = payload.length + 2;
  return Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE1, len >> 8, len & 255, ...payload, 0xFF, 0xDA, 0, 2, 1, 2, 3, 0xFF, 0xD9]).buffer;
}
window.__jpegWithGps = jpegWithGps; // the app checks reuse it

group('photo location (EXIF): read from the original photo only', () => {
  test('north / east, both byte orders', () => {
    for (const le of [false, true]) { const g = L.gpsFromBytes(jpegWithGps({ le })); ok(g, 'no location found (le=' + le + ')'); near(g.lat, 37.5665, 1e-6); near(g.lng, 126.978, 1e-6); }
  });
  test('south and west make the numbers negative', () => {
    const g = L.gpsFromBytes(jpegWithGps({ latRef: 'S', lngRef: 'W', lat: [[33, 1], [52, 1], [768, 100]], lng: [[151, 1], [12, 1], [3348, 100]] }));
    near(g.lat, -33.868800, 1e-5); near(g.lng, -151.2093, 1e-5);
  });
  test('a photo without a GPS tag gives nothing', () => { eq(L.gpsFromBytes(jpegWithGps({ noGps: true })), null); });
  test('not a JPEG, empty, or too short: nothing, no error', () => {
    for (const b of [new ArrayBuffer(0), new ArrayBuffer(1), Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0, 0, 0, 0]).buffer, Uint8Array.from([0xFF, 0xD8]).buffer, Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE1, 0, 4, 0, 0]).buffer]) eq(L.gpsFromBytes(b), null);
    eq(L.gpsFromBytes(null), null); eq(L.gpsFromBytes('text'), null);
  });
  test('(0, 0) and out-of-range positions are treated as "no location"', () => {
    eq(L.gpsFromBytes(jpegWithGps({ lat: [[0, 1], [0, 1], [0, 1]], lng: [[0, 1], [0, 1], [0, 1]] })), null);
    eq(L.gpsFromBytes(jpegWithGps({ lat: [[95, 1], [0, 1], [0, 1]] })), null);
  });
  test('a zero denominator does not crash or give a bad number', () => {
    const g = L.gpsFromBytes(jpegWithGps({ lat: [[37, 0], [33, 1], [594, 10]] })); ok(g === null || (Number.isFinite(g.lat) && Number.isFinite(g.lng)));
  });
  test('every cut-off copy of a valid photo is handled without an error (truncation fuzz)', () => {
    const full = new Uint8Array(jpegWithGps()); let found = 0;
    for (let n = 0; n <= full.length; n++) { const g = L.gpsFromBytes(full.slice(0, n).buffer); if (g) { found++; near(g.lat, 37.5665, 1e-6); } }
    ok(found >= 1, 'the complete photo was not understood');
  });
  test('random bytes never crash it (2000 random photos, some starting like a JPEG)', () => {
    const r = rng(31);
    for (let i = 0; i < 2000; i++) { const n = Math.floor(r() * 120), b = new Uint8Array(n); for (let k = 0; k < n; k++) b[k] = Math.floor(r() * 256); if (i % 2 && n > 8) { b[0] = 0xFF; b[1] = 0xD8; b[2] = 0xFF; b[3] = 0xE1; } L.gpsFromBytes(b.buffer); }
  });
});

group('lists (categories)', () => {
  test('allCats: your lists first, then ones only spots use; "Uncategorised" only when needed; no repeats', () => {
    same(L.allCats([], ['A', 'B']), ['A', 'B']);
    same(L.allCats([{ cat: 'C' }], ['A', 'B']), ['A', 'B', 'C']);
    same(L.allCats([{ cat: '' }], ['A']), ['A', 'Uncategorised']);
    same(L.allCats([{ cat: 'Uncategorised' }, { cat: '' }], ['A']), ['A', 'Uncategorised']);
    same(L.allCats([{ cat: 'A' }], ['A', 'A']), ['A']);
  });
  test('catExists ignores upper/lower case, always reserves "Uncategorised", and lets a list be renamed to its own name', () => {
    ok(L.catExists([], ['Cafés'], 'cafés')); ok(L.catExists([], [], 'UNCATEGORISED')); ok(!L.catExists([], ['A'], 'B'));
    ok(!L.catExists([], ['Cafés'], 'CAFÉS', 'Cafés'), 'renaming a list to its own name with different capitals');
    ok(L.catExists([{ cat: 'Seoul' }], [], 'seoul'), 'a list that only a spot uses');
  });
});

group('search and order', () => {
  const S = [good({ id: 'a', name: 'Alpha', eaten: true, rating: 5 }), good({ id: 'b', name: 'Bravo', eaten: false, rating: 3, country: 'Japan', local: '라멘집', notes: 'Spicy Broth' }), good({ id: 'c', name: 'Charlie', eaten: false, rating: 5 })];
  test('status filter: all / try / done', () => {
    same(S.filter(s => L.matches(s, { q: '', country: '', status: 'all' })).length, 3);
    same(S.filter(s => L.matches(s, { q: '', country: '', status: 'try' })).map(s => s.id), ['b', 'c']);
    same(S.filter(s => L.matches(s, { q: '', country: '', status: 'done' })).map(s => s.id), ['a']);
  });
  test('country filter and text search (any case; name, local name, notes, city, country)', () => {
    same(S.filter(s => L.matches(s, { q: '', country: 'Japan', status: 'all' })).map(s => s.id), ['b']);
    same(S.filter(s => L.matches(s, { q: 'spicy broth', country: '', status: 'all' })).map(s => s.id), ['b']);
    same(S.filter(s => L.matches(s, { q: '라멘', country: '', status: 'all' })).map(s => s.id), ['b']);
    same(S.filter(s => L.matches(s, { q: 'seoul', country: '', status: 'all' })).length, 3);
    same(S.filter(s => L.matches(s, { q: 'zzz', country: '', status: 'all' })).length, 0);
  });
  test('default order: to-try first, then higher rating, then A to Z', () => { same(S.slice().sort((x, y) => L.compare(x, y, null)).map(s => s.id), ['c', 'b', 'a']); });
  test('nearest first; spots without a position go last', () => {
    const here = { lat: 0, lng: 0 };
    const near1 = good({ id: 'n1', name: 'Near', lat: 0.01, lng: 0 }), far = good({ id: 'f1', name: 'Far', lat: 5, lng: 0 }), none1 = good({ id: 'x1', name: 'None' }), none2 = good({ id: 'x2', name: 'Also none' });
    delete none1.lat; delete none1.lng; delete none2.lat; delete none2.lng;
    same([far, none1, near1, none2].sort((x, y) => L.compare(x, y, here)).map(s => s.id), ['n1', 'f1', 'x2', 'x1']);
  });
  test('order is a proper total order: shuffled input always sorts the same way, and sorting twice changes nothing', () => {
    const r = rng(41), items = [];
    for (let i = 0; i < 40; i++) items.push(good({ id: 'i' + i, name: 'Spot ' + String.fromCharCode(65 + (i % 26)) + i, eaten: r() < 0.4, rating: Math.floor(r() * 6), lat: r() < 0.8 ? (r() - 0.5) * 20 : undefined, lng: r() < 0.8 ? (r() - 0.5) * 20 : undefined }));
    for (const here of [null, { lat: 1, lng: 1 }]) {
      const ref = items.slice().sort((a, b) => L.compare(a, b, here)).map(s => s.id);
      for (let k = 0; k < 20; k++) { const sh = items.slice().sort(() => r() - 0.5); same(sh.sort((a, b) => L.compare(a, b, here)).map(s => s.id), ref, 'shuffle ' + k); }
      same(items.slice().sort((a, b) => L.compare(a, b, here)).sort((a, b) => L.compare(a, b, here)).map(s => s.id), ref);
      for (let i = 0; i < 200; i++) { const a = pick(r, items), b = pick(r, items); eq(Math.sign(L.compare(a, b, here)) + Math.sign(L.compare(b, a, here)), 0, 'not symmetric'); }
    }
  });
});

group('pickPins(): which pins the map shows', () => {
  const at = (id, cat, lat, lng) => good({ id, cat, lat, lng, name: id });
  const many = []; for (let i = 0; i < 30; i++) many.push(at('p' + String(i).padStart(2, '0'), 'Busan', 35 + i * 0.01, 129));
  many.push(at('x1', 'Seoul', 37.5, 127), good({ id: 'nopos', cat: 'Busan', lat: undefined, lng: undefined }));
  test('only the chosen list is shown, never the others', () => {
    const r = L.pickPins(many, 'Seoul', { lat: 37.5, lng: 127 }, 10); same(r.shown.map(s => s.id), ['x1']); eq(r.total, 1);
  });
  test('never more than the limit, and they are the ones nearest the middle', () => {
    const r = L.pickPins(many, 'Busan', { lat: 35.0, lng: 129 }, 10); eq(r.shown.length, 10); eq(r.total, 30); same(r.shown.map(s => s.id), many.slice(0, 10).map(s => s.id));
    const r2 = L.pickPins(many, 'Busan', { lat: 35.29, lng: 129 }, 3); same(r2.shown.map(s => s.id).sort(), ['p28', 'p29', 'p27'].sort());
  });
  test('spots without a position are counted but never shown', () => {
    const r = L.pickPins(many, 'Busan', { lat: 35, lng: 129 }, 100); eq(r.unplaced, 1); eq(r.shown.length, 30); ok(r.shown.every(s => s.id !== 'nopos'));
  });
  test('no list, a list nobody is in, or a limit of 0 gives no pins', () => {
    eq(L.pickPins(many, '', { lat: 0, lng: 0 }, 10).shown.length, 0); eq(L.pickPins(many, 'Nope', { lat: 0, lng: 0 }, 10).shown.length, 0); eq(L.pickPins(many, 'Busan', { lat: 0, lng: 0 }, 0).shown.length, 0);
  });
  test('the same question always gets the same answer (ties are broken by id), so the map does not flicker', () => {
    const same4 = [at('d', 'A', 1, 1), at('b', 'A', 1, 1), at('c', 'A', 1, 1), at('a', 'A', 1, 1)];
    same(L.pickPins(same4, 'A', { lat: 1, lng: 1 }, 2).shown.map(s => s.id), ['a', 'b']); same(L.pickPins(same4.slice().reverse(), 'A', { lat: 1, lng: 1 }, 2).shown.map(s => s.id), ['a', 'b']);
  });
  test('spots with no list count as "Uncategorised" and a missing centre does not crash', () => {
    const r = L.pickPins([good({ id: 'u', cat: '' })], L.UNC, null, 5); eq(r.shown.length, 1);
  });
});

group('parseCsv(): reading comma-separated files', () => {
  test('quotes, commas and line breaks inside quotes, doubled quotes, CRLF, and a leading byte-order mark', () => {
    same(L.parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n"line1\nline2",z\r\n'), [['a', 'b'], ['x, y', 'say "hi"'], ['line1\nline2', 'z']]);
  });
  test('blank lines are dropped, a missing final line break is fine, and junk input never throws', () => {
    same(L.parseCsv('a,b\n\n\nc,d'), [['a', 'b'], ['c', 'd']]); same(L.parseCsv(''), []); same(L.parseCsv(null), []); same(L.parseCsv('"unclosed,cell\nstill'), [['unclosed,cell\nstill']]);
  });
});

group('Google saved places import (files from Google Takeout)', () => {
  const CSV = 'Title,Note,URL,Tags,Comment\n' +
    // links that contain commas are quoted, exactly as a real CSV writer does
    'Jungsik Seoul,"great, pricey","https://www.google.com/maps/place/Jungsik+Seoul/@37.5237,127.0386,17z/data=!3d37.5231!4d127.0392",,Booked for May\n' +
    'No Coordinates Cafe,,https://www.google.com/maps/search/?api=1&query=No+Coordinates+Cafe,,\n' +
    ',,"https://www.google.com/maps/place/Only+In+The+Link/@1.3521,103.8198,15z",,\n' +
    ',,,,\n';
  const JSONF = JSON.stringify({ type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [129.1604, 35.1587] }, properties: { Title: 'Haeundae Beach', 'Google Maps URL': 'http://maps.google.com/?cid=123', Location: { 'Geo Coordinates': { Latitude: '35.1587', Longitude: '129.1604' }, Address: '264 Haeundaehaebyeon-ro', 'Business Name': 'Haeundae Beach', 'Country Code': 'KR' } } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { Title: 'Somewhere With No Position', Location: { 'Geo Coordinates': { Latitude: '0', Longitude: '0' } } } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [139.7, 35.68] }, properties: { Location: { 'Business Name': 'Only A Business Name' } } },
    { type: 'Feature', properties: {} }] });
  const run = () => L.parseGoogleSaved([{ name: 'Want to go.csv', text: CSV }, { name: 'Saved Places.json', text: JSONF }]);
  test('a CSV list: names, notes + comments, the list name from the file name, and positions read from the link when it has them', () => {
    const g = L.parseGoogleSaved([{ name: 'Want to go.csv', text: CSV }]), by = n => g.backup.spots.find(s => s.name === n);
    eq(g.found, 3); eq(g.skippedRows, 0); eq(g.noPosition, 1); same(g.backup.cats, ['Want to go']);
    eq(by('Jungsik Seoul').cat, 'Want to go'); eq(by('Jungsik Seoul').notes, 'great, pricey\nBooked for May'); eq(by('Jungsik Seoul').lat, 37.5231); eq(by('Jungsik Seoul').lng, 127.0392);
    eq(by('No Coordinates Cafe').lat, undefined); eq(by('Only In The Link').lat, 1.3521);
  });
  test('Saved Places.json (starred places): name, address, country, position (0,0 means "none"), link, and the list is called Starred places', () => {
    const g = L.parseGoogleSaved([{ name: 'Saved Places.json', text: JSONF }]), by = n => g.backup.spots.find(s => s.name === n);
    eq(g.found, 3); eq(g.skippedRows, 1); same(g.backup.cats, ['Starred places']);
    const h = by('Haeundae Beach'); eq(h.lat, 35.1587); eq(h.lng, 129.1604); eq(h.area, '264 Haeundaehaebyeon-ro'); eq(h.country, 'South Korea'); eq(h.link, 'https://maps.google.com/?cid=123');
    eq(by('Somewhere With No Position').lat, undefined); eq(g.noPosition, 1); eq(by('Only A Business Name').lat, 35.68);
  });
  test('the result goes through the normal restore code: every spot is accepted as valid', () => {
    const g = run(), p = L.planRestore([], ['Want to try'], g.backup);
    eq(p.ok, true); eq(p.skipped, 0); eq(p.added, 6); ok(p.cats.includes('Want to go') && p.cats.includes('Starred places'));
    for (const s of p.upserts) { same(L.clean(s), s, s.name + ' changes when cleaned again'); eq(s.eaten, false); }
  });
  test('IDEMPOTENT: importing the same files again (and again) adds nothing', () => {
    const first = L.planRestore([], ['Want to try'], run().backup); let spots = first.upserts, cats = first.cats;
    for (let i = 0; i < 3; i++) { const p = L.planRestore(spots, cats, run().backup); eq(p.upserts.length, 0, 'round ' + i); eq(p.added, 0); eq(p.unchanged, 6); }
  });
  test('ids are stable and different places get different ids (including the same name in two lists)', () => {
    eq(L.stableId('a|b'), L.stableId('a|b')); ok(L.stableId('a|b') !== L.stableId('a|c'));
    const g = L.parseGoogleSaved([{ name: 'One.csv', text: 'Title,URL\nSame Name,\n' }, { name: 'Two.csv', text: 'Title,URL\nSame Name,\n' }]);
    eq(new Set(g.backup.spots.map(s => s.id)).size, 2);
  });
  test('an import never overwrites a spot you changed (yours is newer), and your eaten ticks stay', () => {
    const g = run(), p0 = L.planRestore([], [], g.backup), mine = Object.assign({}, p0.upserts[0], { name: 'My own name', eaten: true, updated: Date.now() });
    const p = L.planRestore([mine], p0.cats, g.backup); eq(p.updated, 0); ok(!p.upserts.some(s => s.id === mine.id));
  });
  test('hostile or odd files: links that are not Google are dropped, page code stays plain text, junk never throws', () => {
    const g = L.parseGoogleSaved([{ name: 'x.csv', text: 'Title,URL\n"<img src=x onerror=alert(1)>",https://evil.example.com/maps\n' }]);
    eq(g.found, 1); eq(g.backup.spots[0].link, ''); eq(g.backup.spots[0].name, '<img src=x onerror=alert(1)>');
    for (const f of [null, undefined, 5, 'x', [null, 5, {}, { name: 'a.csv' }, { name: 'a.json', text: '{' }, { name: 'a.json', text: '{"features":5}' }, { name: 'a.csv', text: 'nothing useful' }, { name: 'readme.txt', text: 'x' }]]) {
      const r = L.parseGoogleSaved(f); eq(r.found, 0, Check.show(f)); ok(Array.isArray(r.skippedFiles));
    }
  });
  test('unreadable files are reported by name, readable ones in the same pick still import', () => {
    const g = L.parseGoogleSaved([{ name: 'good.csv', text: 'Title\nA place\n' }, { name: 'bad.json', text: 'nope' }, { name: 'notes.txt', text: 'x' }]);
    eq(g.found, 1); same(g.skippedFiles, ['bad.json', 'notes.txt']);
  });
  test('very long names and notes are cut to the usual limits', () => {
    const g = L.parseGoogleSaved([{ name: 'long.csv', text: 'Title,Note\n' + 'N'.repeat(500) + ',' + 'x'.repeat(30000) + '\n' }]), p = L.planRestore([], [], g.backup);
    eq(p.skipped, 0); ok(p.upserts[0].name.length <= 300); ok(p.upserts[0].notes.length <= 20000);
  });
});

group('esc(): text is shown as text, never as page code', () => {
  test('the five special characters; null and undefined become empty', () => {
    eq(L.esc('<a href="x" title=\'y\'>&</a>'), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;'); eq(L.esc(null), ''); eq(L.esc(undefined), ''); eq(L.esc(0), '0'); eq(L.esc(false), 'false');
  });
  test('after escaping, the browser sees exactly one element with one attribute and the original text (fuzz plus classic attacks)', () => {
    const r = rng(51), payloads = ['<img src=x onerror=alert(1)>', '"><script>alert(1)</script>', "' onmouseover='alert(1)", '</a><b>', '&lt;b&gt;', '`${alert(1)}`', '<svg/onload=alert(1)>', 'javascript:alert(1)'];
    for (let i = 0; i < 500; i++) payloads.push(junkString(r) + pick(r, ['<', '"', "'", '>', '&', '']));
    for (const p of payloads) {
      const t = document.createElement('template'); t.innerHTML = `<a title="${L.esc(p)}" data-x='${L.esc(p)}'>${L.esc(p)}</a>`;
      eq(t.content.children.length, 1, 'extra element for ' + Check.show(p)); const a = t.content.firstElementChild;
      eq(a.attributes.length, 2, 'extra attribute for ' + Check.show(p)); eq(a.children.length, 0, 'markup inside for ' + Check.show(p));
      eq(a.textContent, String(p)); eq(a.getAttribute('title'), String(p));
    }
  });
});

/* ---- backups ---- */
const mk = (id, name, updated, extra) => good(Object.assign({ id, name, updated }, extra));
const backup = (spots, cats) => ({ app: 'foodspots', version: 1, exported: 'x', cats: cats || ['Want to try'], spots });
// applies a plan the way the app does, so tests can restore twice
function apply(state, plan) { const s = state.spots.slice(); for (const u of plan.upserts) { const i = s.findIndex(x => x.id === u.id); if (i >= 0) s[i] = u; else s.push(u); } return { spots: s, cats: plan.cats }; }
const none = { spots: [], cats: ['Want to try'] };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

group('restore from backup: adds, updates, never deletes, and is safe to repeat', () => {
  test('into an empty app: everything is added', () => {
    const p = L.planRestore(none.spots, none.cats, backup([mk('1', 'A', 5), mk('2', 'B', 5), mk('3', 'C', 5)]));
    ok(p.ok); eq(p.added, 3); eq(p.updated, 0); eq(p.unchanged, 0); eq(p.skipped, 0); eq(p.upserts.length, 3);
  });
  test('IDEMPOTENT: restoring the same file a second (and third) time changes nothing', () => {
    const file = backup([mk('1', 'A', 5), mk('2', 'B', 5), mk('3', 'C', 5)], ['Want to try', 'Seoul trip']);
    let st = apply(none, L.planRestore(none.spots, none.cats, file));
    for (let round = 2; round <= 3; round++) {
      const p = L.planRestore(st.spots, st.cats, file);
      eq(p.upserts.length, 0, 'round ' + round + ' wrote something'); eq(p.added + p.updated, 0); eq(p.unchanged, 3); same(p.cats, st.cats);
      const after = apply(st, p); same(after.spots, st.spots); same(after.cats, st.cats); st = after;
    }
  });
  test('a spot that is newer on this phone is kept; an equal one too; an older one is replaced', () => {
    const st = { spots: [mk('1', 'Local newer', 100), mk('2', 'Local same', 50), mk('3', 'Local older', 10)], cats: ['A'] };
    const p = L.planRestore(st.spots, st.cats, backup([mk('1', 'File', 50), mk('2', 'File', 50), mk('3', 'File', 50)]));
    eq(p.unchanged, 2); eq(p.updated, 1); eq(p.added, 0); same(p.upserts.map(s => s.id), ['3']); eq(p.upserts[0].name, 'File');
  });
  test('restoring never deletes: spots that are not in the file stay', () => {
    const st = { spots: [mk('keep', 'Keep me', 1), mk('1', 'A', 1)], cats: ['A', 'Mine'] };
    const after = apply(st, L.planRestore(st.spots, st.cats, backup([mk('1', 'A2', 9)], ['Other'])));
    same(after.spots.map(s => s.id).sort(), ['1', 'keep']); ok(after.cats.includes('Mine') && after.cats.includes('Other'));
  });
  test('damaged entries are skipped and counted; good ones in the same file still restore', () => {
    const p = L.planRestore([], [], backup([null, 5, 'x', { id: 'a' }, { name: 'x' }, [], mk('ok', 'Fine', 1)]));
    eq(p.skipped, 6); eq(p.added, 1); eq(p.upserts[0].id, 'ok');
  });
  test('files that are not YUMMIZZ backups are refused, with a message', () => {
    for (const f of [null, undefined, 5, 'x', [], {}, { app: 'other', spots: [] }, { app: 'foodspots' }, { app: 'foodspots', spots: 'x' }, { app: 'foodspots', spots: {} }]) { const p = L.planRestore([], [], f); eq(p.ok, false, Check.show(f)); ok(p.error); }
  });
  test('list names merge ignoring case, never add "Uncategorised", and ignore junk', () => {
    const p = L.planRestore([], ['A', 'B'], { app: 'foodspots', spots: [], cats: ['b', 'C', 'Uncategorised', 'uncategorised', '  ', 5, null, { x: 1 }, 'c', ' D '] });
    same(p.cats, ['A', 'B', 'C', 'D']);
  });
  test('a spot listed twice in one file counts once, and the newest copy wins', () => {
    const p = L.planRestore([], [], backup([mk('1', 'Old', 1), mk('1', 'New', 9), mk('1', 'Older', 3)]));
    eq(p.added, 1); eq(p.upserts.length, 1); eq(p.upserts[0].name, 'New');
  });
  test('photos: a real image data URL becomes a Blob; anything else is ignored and the spot still restores', () => {
    const p = L.planRestore([], [], backup([mk('1', 'P', 1, { photo: PNG }), mk('2', 'Bad', 1, { photo: 'data:text/html;base64,PGI+' }), mk('3', 'Broken', 1, { photo: 'data:image/png;base64,A' }), mk('4', 'Junk', 1, { photo: 5 }), mk('5', 'Svg', 1, { photo: 'data:image/svg+xml;base64,PHN2Zz4=' })]));
    eq(p.added, 5); const by = Object.fromEntries(p.upserts.map(s => [s.id, s]));
    ok(by['1'].photo instanceof Blob); eq(by['1'].photo.type, 'image/png'); for (const k of ['2', '3', '4', '5']) ok(!('photo' in by[k]), 'photo kept for ' + k);
  });
  test('hostile records are made safe on the way in', () => {
    const p = L.planRestore([], [], backup([{ id: 'x', name: 'n', link: 'javascript:alert(1)', lat: '1', lng: 2, rating: 99, eaten: 'yes', photo: {}, __proto__: { polluted: 1 } }]));
    const s = p.upserts[0]; eq(s.link, ''); ok(!('lat' in s)); eq(s.rating, 0); eq(s.eaten, false); ok(!('photo' in s)); eq({}.polluted, undefined);
  });
  test('planning is pure: it never changes the data it was given', () => {
    const spots = [mk('1', 'A', 1)], cats = ['A'], file = backup([mk('1', 'B', 9), mk('2', 'C', 9)], ['Z']);
    const before = JSON.stringify([spots, cats, file]); L.planRestore(spots, cats, file); eq(JSON.stringify([spots, cats, file]), before);
  });
  test('ROUND TRIP: saving a backup and restoring it into a new app gives back the same spots, and a second backup matches the first', () => {
    const r = rng(61), spots = []; for (let i = 0; i < 60; i++) { const c = L.clean(junkRecord(r)); if (c) spots.push(c); }
    ok(spots.length > 10); const file1 = JSON.parse(JSON.stringify(backup(spots, ['A', 'B'])));
    const st = apply(none, L.planRestore([], [], file1)); same(st.spots.slice().sort((a, b) => a.id < b.id ? -1 : 1).map(s => s.id), [...new Set(spots.map(s => s.id))].sort());
    const file2 = JSON.parse(JSON.stringify(backup(st.spots, st.cats)));
    const st2 = apply(none, L.planRestore([], [], file2)); same(st2.spots, st.spots);
    const again = L.planRestore(st2.spots, st2.cats, file2); eq(again.upserts.length, 0);
  });
  test('random damaged backup files never crash it (500 files)', () => {
    const r = rng(71);
    for (let i = 0; i < 500; i++) { const f = { app: r() < 0.9 ? 'foodspots' : 'x', spots: r() < 0.9 ? Array.from({ length: Math.floor(r() * 8) }, () => r() < 0.8 ? junkRecord(r) : junkValue(r)) : junkValue(r), cats: r() < 0.8 ? Array.from({ length: 3 }, () => junkValue(r)) : junkValue(r) }; L.planRestore([], ['A'], f); }
  });
});
})();
