import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const CONFIG = require('./shop.js');
const Core = require('../assets/js/booking-core.js');

const off = Core.intlOffset('Europe/Sofia');
const at = (date, hm) => Core.localToUtc(date, Core.parseHM(hm), off);
const day = (extra) => Core.daySlots({ config: CONFIG, busy: {}, offsetFn: off, ...extra });
const times = (slots) => slots.map((s) => s.time);

test('fade on Mon 2026-12-21, martin, empty calendar, now Sun 2026-12-20 10:00', () => {
  const slots = day({ date: '2026-12-21', serviceId: 'fade', barberId: 'martin', nowMs: at('2026-12-20', '10:00') });
  assert.equal(slots.length, 42);
  assert.equal(slots[0].time, '09:00');
  assert.equal(slots.at(-1).time, '19:15');
  assert.deepEqual([...slots[0].barbers], ['martin']);
});

test('Sunday 2026-12-27 is closed', () => {
  assert.deepEqual(day({ date: '2026-12-27', serviceId: 'cut', barberId: 'any', nowMs: at('2026-12-20', '10:00') }), []);
});

test('ivo does not work Mondays', () => {
  assert.deepEqual(day({ date: '2026-12-21', serviceId: 'cut', barberId: 'ivo', nowMs: at('2026-12-20', '10:00') }), []);
});

test('busy martin 10:00–11:00 removes overlapping fade slots', () => {
  const busy = { martin: [[at('2026-12-21', '10:00'), at('2026-12-21', '11:00')]] };
  const t = times(day({ date: '2026-12-21', serviceId: 'fade', barberId: 'martin', busy, nowMs: at('2026-12-20', '10:00') }));
  for (const inside of ['09:15', '11:00']) assert.ok(t.includes(inside), `${inside} should be offered`);
  for (const out of ['09:30', '09:45', '10:00', '10:45']) assert.ok(!t.includes(out), `${out} should be blocked`);
});

test('lead time: now Mon 09:00 → first slot 11:00', () => {
  const slots = day({ date: '2026-12-21', serviceId: 'fade', barberId: 'martin', nowMs: at('2026-12-21', '09:00') });
  assert.equal(slots[0].time, '11:00');
});

test('horizon: today+21 is open, today+22 → []', () => {
  const nowMs = at('2026-12-21', '08:00');
  assert.equal(Core.addDays('2026-12-21', 21), '2027-01-11');
  assert.ok(day({ date: '2027-01-11', serviceId: 'cut', barberId: 'any', nowMs }).length > 0);
  assert.deepEqual(day({ date: '2027-01-12', serviceId: 'cut', barberId: 'any', nowMs }), []);
});

test('any merges barbers', () => {
  const busy = { martin: [[at('2026-12-23', '09:00'), at('2026-12-23', '20:00')]] };
  const slots = day({ date: '2026-12-23', serviceId: 'fade', barberId: 'any', busy, nowMs: at('2026-12-20', '10:00') });
  const ten = slots.find((s) => s.time === '10:00');
  assert.deepEqual([...ten.barbers], ['ivo', 'desi']);
});

test('DST conversions (Europe/Sofia)', () => {
  assert.equal(at('2026-10-23', '09:00'), Date.UTC(2026, 9, 23, 6, 0));
  assert.equal(at('2026-10-26', '09:00'), Date.UTC(2026, 9, 26, 7, 0));
  assert.equal(at('2027-03-26', '09:00'), Date.UTC(2027, 2, 26, 7, 0));
  assert.equal(at('2027-03-29', '09:00'), Date.UTC(2027, 2, 29, 6, 0));
  assert.deepEqual({ ...Core.utcToLocal(Date.UTC(2027, 2, 29, 6, 0), off) }, { date: '2027-03-29', minutes: 540 });
  assert.equal(Core.isoWeekday('2026-12-20'), 7);
  assert.equal(Core.isoWeekday('2026-12-21'), 1);
});

test('availability.next is the first free slot across days', () => {
  const r = Core.availability({
    fromDate: '2026-12-21', days: 3, serviceId: 'cut', barberId: 'any',
    config: CONFIG, busy: {}, nowMs: at('2026-12-21', '19:00'), offsetFn: off,
  });
  assert.equal(r.days.length, 3);
  assert.deepEqual([...r.days[0].slots], []);
  assert.deepEqual({ ...r.next }, { date: '2026-12-22', time: '09:00' });
});

test('normalizePhone', () => {
  const cases = {
    '0888 123 456': '+359888123456',
    '+359 888-123-456': '+359888123456',
    '00359888123456': '+359888123456',
    '+359 0888 123 456': '+359888123456',
    '(032) 123 456': '+35932123456',
    '+44 7700 900123': '+447700900123',
  };
  for (const [input, want] of Object.entries(cases)) assert.equal(Core.normalizePhone(input), want, input);
  for (const junk of ['12345', 'abc', '', null, '+359 12']) assert.equal(Core.normalizePhone(junk), null, String(junk));
});

test('validateBooking', () => {
  const good = { service: 'fade', barber: 'martin', date: '2026-12-21', time: '10:00', name: 'Петър Иванов', phone: '0888 123 456', email: '', note: '', hp: '' };
  const field = (patch) => Core.validateBooking({ ...good, ...patch }, CONFIG).field;
  assert.equal(field({ name: '' }), 'name');
  assert.equal(field({ hp: 'x' }), 'hp');
  assert.equal(field({ time: '09:07' }), 'time');
  assert.equal(field({ service: 'perm' }), 'service');
  assert.equal(field({ barber: 'bob' }), 'barber');
  assert.equal(field({ phone: '123' }), 'phone');
  assert.equal(field({ email: 'not-an-email' }), 'email');
  assert.equal(field({ date: '2026-02-30' }), 'date');
  assert.equal(field({ note: 'x'.repeat(301) }), 'note');
  const ok = Core.validateBooking(good, CONFIG);
  assert.equal(ok.ok, true);
  assert.equal(ok.value.phone, '+359888123456');
  assert.equal(Core.validateBooking({ ...good, name: 'Я'.repeat(100) }, CONFIG).ok, true, 'long but sane names pass');
  assert.equal(field({ name: 'Я'.repeat(101) }), 'name');
});

test('pickBarber prefers the free barber with the fewest busy minutes', () => {
  const busy = {
    martin: [[at('2026-12-23', '12:00'), at('2026-12-23', '15:00')]],
    ivo: [[at('2026-12-23', '15:00'), at('2026-12-23', '16:00')]],
  };
  const args = { date: '2026-12-23', time: '10:00', serviceId: 'fade', config: CONFIG, offsetFn: off };
  assert.equal(Core.pickBarber({ ...args, busy }), 'desi');
  assert.equal(Core.pickBarber({ ...args, busy: {} }), 'ivo', 'ties go by config order');
  const allBusy = Object.fromEntries(['ivo', 'martin', 'desi'].map((id) => [id, [[at('2026-12-23', '09:30'), at('2026-12-23', '11:00')]]]));
  assert.equal(Core.pickBarber({ ...args, busy: allBusy }), null);
});

test('publicConfig strips calendarId and ownerEmail', () => {
  const cfg = JSON.parse(JSON.stringify(CONFIG));
  cfg.ownerEmail = 'owner@shop.example';
  cfg.barbers[0].calendarId = 'abc@group.calendar.google.com';
  const json = JSON.stringify(Core.publicConfig(cfg));
  assert.ok(!json.includes('calendarId'));
  assert.ok(!json.includes('ownerEmail'));
  assert.ok(!json.includes('@'));
  assert.equal(cfg.ownerEmail, 'owner@shop.example', 'input is not mutated');
});

test('buildIcs', () => {
  const ics = Core.buildIcs({
    uid: 'u1@booked', title: 'Студио · Скин фейд', startMs: at('2026-12-21', '09:00'), endMs: at('2026-12-21', '09:45'),
    location: 'ул. Абаджийска, Капана, Пловдив', description: 'a,b;c\n' + 'Дълъг ред '.repeat(20),
  });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.match(ics, /DTSTART:20261221T070000Z\r\n/);
  assert.match(ics, /DTEND:20261221T074500Z\r\n/);
  assert.ok(ics.includes('a\\,b\\;c\\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'every newline is CRLF');
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `line over 75 octets: ${line}`);
});

const state = (date, hm) => Core.openState(CONFIG, off, at(date, hm));

test('openState: open now, with the closing time', () => {
  assert.deepEqual({ ...state('2026-12-21', '09:00') }, { open: true, until: '20:00' });
  assert.deepEqual({ ...state('2026-12-21', '19:59') }, { open: true, until: '20:00' });
  assert.deepEqual({ ...state('2026-12-26', '12:00') }, { open: true, until: '17:00' });
});

test('openState: closed, with the next opening', () => {
  assert.deepEqual({ ...state('2026-12-21', '08:59') }, { open: false, date: '2026-12-21', time: '09:00', inDays: 0 });
  assert.deepEqual({ ...state('2026-12-21', '20:00') }, { open: false, date: '2026-12-22', time: '09:00', inDays: 1 });
  assert.deepEqual({ ...state('2026-12-26', '17:00') }, { open: false, date: '2026-12-28', time: '09:00', inDays: 2 });
  assert.deepEqual({ ...state('2026-12-27', '12:00') }, { open: false, date: '2026-12-28', time: '09:00', inDays: 1 });
});

test('openState: a shop with no opening hours at all → null', () => {
  const none = { ...CONFIG, hours: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null } };
  assert.equal(Core.openState(none, off, at('2026-12-21', '12:00')), null);
});
