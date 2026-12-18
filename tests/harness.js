'use strict';
/* A tiny test framework (no downloads, no libraries). Groups hold tests; a test passes if it finishes without throwing. */
(function (root) {
const groups = [];
let cur = null;
class Fail extends Error {}
const show = v => {
  try {
    if (typeof Blob !== 'undefined' && v instanceof Blob) return 'Blob(' + v.type + ')';
    const s = typeof v === 'number' && !Number.isFinite(v) ? String(v) : Object.is(v, -0) ? '-0' : JSON.stringify(v);
    return s === undefined ? String(v) : s.length > 220 ? s.slice(0, 217) + '…' : s;
  } catch (e) { return String(v); }
};
function deepEq(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof Blob !== 'undefined' && (a instanceof Blob || b instanceof Blob)) return false; // blobs only equal themselves
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEq(a[k], b[k]));
}
const Check = {
  groups, deepEq, show,
  group(name, fn) { cur = { name, tests: [] }; groups.push(cur); try { fn(); } finally { cur = null; } },
  test(name, fn) { cur.tests.push({ name, fn }); },
  ok(cond, msg) { if (!cond) throw new Fail(msg || 'expected something to be true'); },
  eq(got, want, msg) { if (!Object.is(got, want)) throw new Fail((msg ? msg + ': ' : '') + 'expected ' + show(want) + ' but got ' + show(got)); },
  same(got, want, msg) {
    if (deepEq(got, want)) return;
    let where = '';
    if (got && want && typeof got === 'object' && typeof want === 'object') { // say WHICH field differs, with a short look at both values
      const ks = [...new Set([...Object.keys(got), ...Object.keys(want)])].filter(k => !deepEq(got[k], want[k]));
      if (ks.length) where = ' [differs in: ' + ks.slice(0, 4).map(k => k + ' (got ' + show(got[k]).slice(-70) + ', wanted ' + show(want[k]).slice(-70) + ')').join('; ') + ']';
    }
    throw new Fail((msg ? msg + ': ' : '') + 'expected ' + show(want).slice(0, 120) + ' but got ' + show(got).slice(0, 120) + where);
  },
  near(got, want, tol, msg) { if (!(Math.abs(got - want) <= tol)) throw new Fail((msg ? msg + ': ' : '') + 'expected about ' + want + ' (±' + tol + ') but got ' + got); },
  has(text, part, msg) { if (!String(text).includes(part)) throw new Fail((msg ? msg + ': ' : '') + 'expected ' + show(String(text).slice(0, 160)) + ' to contain ' + show(part)); },
  lacks(text, part, msg) { if (String(text).includes(part)) throw new Fail((msg ? msg + ': ' : '') + 'expected text NOT to contain ' + show(part)); },
  fail(msg) { throw new Fail(msg); },
  sleep: ms => new Promise(r => setTimeout(r, ms)),
  // waits until fn() is truthy (or throws a clear error)
  async until(fn, what, ms = 5000) {
    const t0 = Date.now();
    for (;;) {
      let v; try { v = await fn(); } catch (e) { v = false; }
      if (v) return v;
      if (Date.now() - t0 > ms) throw new Fail('timed out waiting for ' + (what || 'something'));
      await Check.sleep(25);
    }
  },
  // Runs every test in order. onTest(group, test, { ok, message, ms }) is called after each one.
  async run(onTest) {
    const out = { total: 0, passed: 0, failed: 0, failures: [] };
    for (const g of groups) {
      for (const t of g.tests) {
        const t0 = Date.now(); let res;
        try {
          await Promise.race([Promise.resolve().then(t.fn), new Promise((_, rej) => setTimeout(() => rej(new Fail('took longer than 40 seconds')), 40000))]);
          res = { ok: true };
        } catch (e) { res = { ok: false, message: e instanceof Fail ? e.message : (e && e.stack ? String(e.stack).split('\n').slice(0, 3).join(' | ') : String(e)) }; }
        res.ms = Date.now() - t0; out.total++;
        if (res.ok) out.passed++; else { out.failed++; out.failures.push({ group: g.name, name: t.name, message: res.message }); }
        if (onTest) onTest(g, t, res);
      }
    }
    return out;
  }
};
root.Check = Check;
})(self);
