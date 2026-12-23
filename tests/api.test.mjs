import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../assets/js/booking-core.js');
const CONFIG = require('./shop.js');
const Api = require('../assets/js/booking-api.js');

const off = Core.intlOffset('Europe/Sofia');
const at = (date, hm) => Core.localToUtc(date, Core.parseHM(hm), off);
const NOW = at('2026-12-21', '08:00'); // Monday, before opening

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

const demo = (storage = memoryStorage(), now = NOW) =>
  Api.create({ url: '', config: CONFIG, core: Core, storage, now: () => now });

// The first free slot for a service and barber, read from the demo's own busy times.
async function firstFree(api, serviceId, barberId, date) {
  const { busy, now } = await api.loadBusy(date, 1);
  const slots = Core.daySlots({ date, serviceId, barberId, config: CONFIG, busy, nowMs: now, offsetFn: off });
  return slots[0];
}

const booking = (patch = {}) => ({
  service: 'fade', barber: 'martin', date: '2026-12-22', time: '10:00',
  name: 'Петър Иванов', phone: '0888 123 456', email: '', note: '', hp: '', ...patch,
});

test('no url → demo mode', () => {
  assert.equal(demo().mode, 'demo');
});

test('demo busy times repeat on every visit and stay inside opening hours', async () => {
  const a = await demo().loadBusy('2026-12-21', 14);
  const b = await demo().loadBusy('2026-12-21', 14);
  assert.equal(a.now, NOW);
  assert.deepEqual(a.busy, b.busy);
  assert.deepEqual(Object.keys(a.busy).sort(), ['desi', 'ivo', 'martin']);
  let count = 0;
  for (const [id, list] of Object.entries(a.busy)) {
    for (const [s, e] of list) {
      count++;
      const ls = Core.utcToLocal(s, off);
      const le = Core.utcToLocal(e, off);
      const wd = Core.isoWeekday(ls.date);
      const hours = CONFIG.hours[wd];
      assert.ok(hours, `${id} busy on a closed day ${ls.date}`);
      assert.ok(Core.barber(CONFIG, id).days.includes(wd), `${id} busy on a day off ${ls.date}`);
      assert.ok(ls.minutes >= Core.parseHM(hours[0]) && le.minutes <= Core.parseHM(hours[1]) && ls.date === le.date);
    }
  }
  assert.ok(count >= 20, 'a believable diary has some busy blocks');
  const av = Core.availability({ fromDate: '2026-12-21', days: 14, serviceId: 'fade', barberId: 'any', config: CONFIG, busy: a.busy, nowMs: NOW, offsetFn: off });
  assert.ok(av.days.filter((d) => d.slots.length).length >= 10, 'most open days still have free slots');
});

test('demo busy for a range covers only that range', async () => {
  const { busy } = await demo().loadBusy('2026-12-23', 1);
  for (const list of Object.values(busy)) for (const [s] of list) assert.equal(Core.utcToLocal(s, off).date, '2026-12-23');
});

test('demo book stores the booking; the slot is then taken', async () => {
  const storage = memoryStorage();
  const api = demo(storage);
  const slot = await firstFree(api, 'fade', 'martin', '2026-12-22');
  const res = await api.book(booking({ time: slot.time }));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.booking.barber, 'martin');
  assert.equal(res.booking.serviceName, 'Скин фейд');
  assert.equal(res.booking.cancel.token, 'demo');
  assert.equal(res.booking.startMs, at('2026-12-22', slot.time));
  assert.equal(res.booking.endMs - res.booking.startMs, 45 * 60000);
  assert.equal(JSON.parse(storage.getItem(Api.storageKey(CONFIG))).length, 1);
  const again = await demo(storage).book(booking({ time: slot.time, phone: '0877 111 222' }));
  assert.deepEqual(again, { ok: false, code: 'taken' });
  const { busy } = await demo(storage).loadBusy('2026-12-22', 1);
  assert.ok(busy.martin.some(([s]) => s === res.booking.startMs), 'the stored booking counts as busy');
});

test('demo book: any → a free barber who works that day', async () => {
  const api = demo();
  const slot = await firstFree(api, 'cut', 'any', '2026-12-23');
  const res = await api.book(booking({ service: 'cut', barber: 'any', date: '2026-12-23', time: slot.time }));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.ok(slot.barbers.includes(res.booking.barber));
});

test('demo book: invalid, closed and the per-phone limit', async () => {
  const api = demo();
  assert.deepEqual(await api.book(booking({ phone: '12' })), { ok: false, code: 'invalid', field: 'phone' });
  assert.deepEqual(await api.book(booking({ date: '2026-12-27' })), { ok: false, code: 'closed' });
  assert.deepEqual(await api.book(booking({ date: '2026-12-21', time: '09:00' })), { ok: false, code: 'closed' }, 'inside the lead time');
  const a = await firstFree(api, 'buzz', 'ivo', '2026-12-22');
  const b = await firstFree(api, 'buzz', 'desi', '2026-12-23');
  const c = await firstFree(api, 'buzz', 'desi', '2026-12-24');
  assert.equal((await api.book(booking({ service: 'buzz', barber: 'ivo', time: a.time }))).ok, true);
  assert.equal((await api.book(booking({ service: 'buzz', barber: 'desi', date: '2026-12-23', time: b.time }))).ok, true);
  assert.deepEqual(await api.book(booking({ service: 'buzz', barber: 'desi', date: '2026-12-24', time: c.time })), { ok: false, code: 'limit' });
});

test('demo cancel frees the slot; a second cancel → notfound', async () => {
  const storage = memoryStorage();
  const api = demo(storage);
  const slot = await firstFree(api, 'fade', 'martin', '2026-12-22');
  const { booking: b } = await api.book(booking({ time: slot.time }));
  assert.deepEqual(await api.cancel({ ...b.cancel, token: 'nope' }), { ok: false, code: 'invalid' });
  assert.deepEqual(await api.cancel(b.cancel), { ok: true });
  assert.deepEqual(await api.cancel(b.cancel), { ok: false, code: 'notfound' });
  assert.equal((await api.book(booking({ time: slot.time, phone: '0877 111 222' }))).ok, true);
});

test('demo storage that throws (private mode) still books', async () => {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
  const api = demo(broken);
  const slot = await firstFree(api, 'fade', 'martin', '2026-12-22');
  assert.equal((await api.book(booking({ time: slot.time }))).ok, true);
});

test('live mode: GET for busy times, POST as plain text with no custom headers', async () => {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url, opts });
    const body = opts.method === 'POST' ? { ok: true, booking: { id: 'booked1' } } : { ok: true, now: NOW, busy: { ivo: [], martin: [], desi: [] } };
    return { ok: true, json: async () => body };
  };
  const api = Api.create({ url: 'https://script.example/exec', config: CONFIG, core: Core, fetch: fetchImpl });
  assert.equal(api.mode, 'live');
  const busy = await api.loadBusy('2026-12-21', 14);
  assert.equal(busy.now, NOW);
  assert.equal(calls[0].url, 'https://script.example/exec?action=busy&from=2026-12-21&days=14');
  const res = await api.book(booking());
  assert.equal(res.ok, true);
  assert.equal(calls[1].opts.method, 'POST');
  assert.equal(calls[1].opts.headers, undefined, 'no headers, so no CORS preflight');
  assert.equal(typeof calls[1].opts.body, 'string');
  assert.equal(JSON.parse(calls[1].opts.body).action, 'book');
  await api.cancel({ barber: 'ivo', id: 'booked1', token: 't' });
  assert.deepEqual(JSON.parse(calls[2].opts.body), { action: 'cancel', barber: 'ivo', id: 'booked1', token: 't' });
});

test('live mode: a network failure → code network; a server error → its code', async () => {
  const down = Api.create({ url: 'https://script.example/exec', config: CONFIG, core: Core, fetch: async () => { throw new TypeError('Failed to fetch'); } });
  assert.deepEqual(await down.book(booking()), { ok: false, code: 'network' });
  await assert.rejects(down.loadBusy('2026-12-21', 14), (e) => e.code === 'network');
  const sad = Api.create({ url: 'https://script.example/exec', config: CONFIG, core: Core, fetch: async () => ({ ok: true, json: async () => ({ ok: false, code: 'error' }) }) });
  await assert.rejects(sad.loadBusy('2026-12-21', 14), (e) => e.code === 'error');
});
