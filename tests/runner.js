'use strict';
/* Runs every check and draws the result. For other tools: window.__checkResults has the totals once done. */
(function () {
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let running = false;

async function runAll() {
  if (running) return; running = true;
  $('again').disabled = true; $('out').textContent = '';
  $('banner').className = 'banner run'; $('banner').textContent = 'Running checks…';
  window.__checkResults = { done: false };
  const boxes = new Map();
  const res = await Check.run((g, t, r) => {
    let b = boxes.get(g);
    if (!b) {
      const d = el('details'), s = el('summary'), tick = el('span', 'tick', '✓'), nm = el('span', null, g.name), n = el('span', 'n', ''), ul = el('ul');
      s.append(tick, nm, n); d.append(s, ul); $('out').append(d);
      b = { d, s, tick, n, ul, pass: 0, fail: 0 }; boxes.set(g, b);
    }
    const li = el('li', r.ok ? 'ok' : 'no', t.name);
    if (!r.ok) li.append(el('span', 'why', r.message));
    b.ul.append(li);
    if (r.ok) b.pass++; else { b.fail++; b.d.open = true; }
    b.s.className = b.fail ? 'bad' : 'good'; b.tick.textContent = b.fail ? '✗' : '✓';
    b.n.textContent = b.pass + ' of ' + (b.pass + b.fail) + ' passed';
    $('banner').textContent = 'Running… ' + (b.pass + b.fail) + ' in this group';
  });
  const bad = res.failed > 0;
  $('banner').className = 'banner ' + (bad ? 'fail' : 'pass');
  $('banner').textContent = bad ? res.failed + ' of ' + res.total + ' checks FAILED (open the red groups below)' : 'All ' + res.total + ' checks passed';
  document.title = (bad ? '✗ ' + res.failed + ' failed' : '✓ all ' + res.total + ' passed') + ' · Food spots checker';
  window.__checkResults = Object.assign({ done: true }, res);
  $('again').disabled = false; running = false;
}
$('again').onclick = runAll;
runAll();
})();
