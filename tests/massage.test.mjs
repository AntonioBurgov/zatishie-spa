import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const load = (f) => { const m = { exports: {} }; new Function('module', fs.readFileSync(new URL(f, import.meta.url), 'utf8'))(m); return m.exports; };
void createRequire;
const { MASSAGES, SPOTS, massagesFor } = load('../assets/js/massage-core.js');
const cfg = load('../assets/js/config.js');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('every service has a text and a photo, and nothing is left over', () => {
  assert.deepEqual(Object.keys(MASSAGES).sort(), cfg.services.map((s) => s.id).sort());
  for (const id of Object.keys(MASSAGES)) assert.ok(fs.existsSync(new URL(`../assets/img/m-${id}.webp`, import.meta.url)), id);
});
test('30, 60 and 90 minutes together hold every massage once', () => {
  const all = [30, 60, 90].flatMap((m) => massagesFor(m, cfg.services).map((s) => s.id));
  assert.deepEqual(all.sort(), cfg.services.map((s) => s.id).sort());
  for (const m of [30, 60, 90]) assert.ok(massagesFor(m, cfg.services).length >= 2);
});
test('every tight spot leads to a real massage and a real photo', () => {
  for (const s of SPOTS) {
    assert.ok(cfg.services.some((x) => x.id === s.massage), s.id);
    assert.ok(fs.existsSync(new URL(`../assets/img/${s.photo}.webp`, import.meta.url)));
  }
});
test('the lowest price in the texts is the lowest price in the calendar', () => {
  const low = Math.min(...cfg.services.map((s) => s.price));
  for (const m of html.matchAll(/от (\d+) €/g)) assert.equal(Number(m[1]), low);
});
test('the gift card has a stone for every half hour of the longest massage', () => {
  const stones = [...html.matchAll(/data-stone="(\d)"/g)].length;
  assert.equal(stones * 30, Math.max(...cfg.services.map((s) => s.minutes)));
});
