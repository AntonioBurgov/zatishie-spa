import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeGoogle, loadServer } from './fakes.mjs';

const require = createRequire(import.meta.url);
const Core = require('../assets/js/booking-core.js');
const off = Core.intlOffset('Europe/Sofia');
const at = (date, hm) => Core.localToUtc(date, Core.parseHM(hm), off);
const iso = (date, hm) => new Date(at(date, hm)).toISOString();

const CAL = {
  ivo: 'ivo-cal@group.calendar.google.com',
  martin: 'martin-cal@group.calendar.google.com',
  desi: 'desi-cal@group.calendar.google.com',
};
const NOW = at('2026-12-20', '10:00'); // Sunday morning

function setup({ owner = true } = {}) {
  const google = makeGoogle({
    props: { SECRET: 'test-secret', CAL_ivo: CAL.ivo, CAL_martin: CAL.martin, CAL_desi: CAL.desi },
  });
  const server = loadServer(google, NOW);
  server.ctx.SHOP_CONFIG.siteUrl = 'https://shop.example/';
  if (owner) server.ctx.SHOP_CONFIG.ownerEmail = 'owner@shop.example';
  return { google, server };
}

function seed(google, barber, date, from, to, extra = {}) {
  const id = `seed${Math.random().toString(36).slice(2, 10)}`;
  google.cal(CAL[barber]).set(id, {
    id, status: 'confirmed', summary: 'Зъболекар', description: 'лично: 0899 000 000',
    start: { dateTime: iso(date, from) }, end: { dateTime: iso(date, to) }, ...extra,
  });
  return id;
}

const booking = (patch = {}) => ({
  action: 'book', service: 'fade', barber: 'martin', date: '2026-12-21', time: '10:00',
  name: 'Петър Иванов', phone: '0888 123 456', email: '', note: '', hp: '', ...patch,
});

test('busy returns intervals per barber and leaks nothing', () => {
  const { google, server } = setup();
  seed(google, 'martin', '2026-12-21', '12:00', '13:00');
  const res = server.get({ action: 'busy', from: '2026-12-21', days: '7' });
  assert.equal(res.ok, true);
  assert.equal(res.now, NOW);
  assert.deepEqual(res.busy.martin, [[at('2026-12-21', '12:00'), at('2026-12-21', '13:00')]]);
  assert.deepEqual(res.busy.ivo, []);
  const json = JSON.stringify(res);
  assert.ok(!json.includes('Зъболекар'), 'no event titles');
  assert.ok(!json.includes('0899'), 'no event descriptions');
  assert.ok(!json.includes('@'), 'no calendar ids or emails');
});

test('busy clamps days to 1..21 and from to today', () => {
  const { server } = setup();
  const res = server.get({ action: 'busy', from: '2020-01-01', days: '99' });
  assert.equal(res.from, '2026-12-20');
  assert.equal(res.days, 21);
});

test('book creates the event', () => {
  const { google, server } = setup();
  const res = server.post(booking({ email: 'petar@client.example', note: 'по-късо отстрани' }));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.booking.barber, 'martin');
  assert.equal(google.calls.insert.length, 1);
  const { calendarId, event, opts } = google.calls.insert[0];
  assert.equal(calendarId, CAL.martin);
  assert.equal(event.summary, 'Студио · Скин фейд · Петър Иванов');
  assert.equal(event.start.dateTime, iso('2026-12-21', '10:00'));
  assert.equal(event.end.dateTime, iso('2026-12-21', '10:45'));
  assert.equal(event.extendedProperties.private.phone, '+359888123456');
  assert.equal(event.extendedProperties.private.booked, '1');
  assert.deepEqual(event.attendees.map((a) => a.email), ['petar@client.example']);
  assert.equal(opts.sendUpdates, 'all');
  const { id, token } = res.booking.cancel;
  assert.equal(id, event.id);
  assert.match(id, /^[a-v0-9]{5,1024}$/, 'event id is base32hex');
  assert.ok(event.description.includes(`https://shop.example/#cancel=martin.${id}.${token}`));
  assert.ok(event.description.includes('по-късо отстрани'));
  assert.equal(google.mail.length, 1);
  assert.equal(google.mail[0].to, 'owner@shop.example');
});

test('no email → no invite is sent', () => {
  const { google, server } = setup({ owner: false });
  assert.equal(server.post(booking()).ok, true);
  assert.equal(google.calls.insert[0].opts.sendUpdates, 'none');
  assert.equal(google.calls.insert[0].event.attendees, undefined);
  assert.equal(google.mail.length, 0, 'no owner email configured');
});

test('same slot again → taken', () => {
  const { server } = setup();
  assert.equal(server.post(booking()).ok, true);
  const second = server.post(booking({ name: 'Георги', phone: '0877 111 222' }));
  assert.deepEqual(second, { ok: false, code: 'taken' });
});

test('any → the only free barber (desi)', () => {
  const { google, server } = setup();
  seed(google, 'ivo', '2026-12-23', '09:30', '11:00');
  seed(google, 'martin', '2026-12-23', '09:00', '12:00');
  const res = server.post(booking({ barber: 'any', date: '2026-12-23', time: '10:00' }));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.booking.barber, 'desi');
  assert.equal(google.calls.insert[0].calendarId, CAL.desi);
});

test('outside hours, Sunday or inside the lead time → closed', () => {
  const { server } = setup();
  assert.deepEqual(server.post(booking({ time: '19:30' })), { ok: false, code: 'closed' });
  assert.deepEqual(server.post(booking({ date: '2026-12-27' })), { ok: false, code: 'closed' });
  server.setNow(at('2026-12-21', '09:00'));
  assert.deepEqual(server.post(booking({ time: '10:00' })), { ok: false, code: 'closed' });
});

test('third future booking for one phone → limit', () => {
  const { server } = setup();
  assert.equal(server.post(booking({ time: '10:00' })).ok, true);
  assert.equal(server.post(booking({ time: '11:00', phone: '+359 888 123 456' })).ok, true);
  assert.deepEqual(server.post(booking({ time: '14:00' })), { ok: false, code: 'limit' });
});

test('invalid input → invalid with the field', () => {
  const { server } = setup();
  assert.deepEqual(server.post(booking({ phone: '12' })), { ok: false, code: 'invalid', field: 'phone' });
  assert.deepEqual(server.post(booking({ hp: 'http://spam' })), { ok: false, code: 'invalid', field: 'hp' });
});

test('cancel with a good token deletes, a wrong token → invalid, again → notfound', () => {
  const { google, server } = setup();
  const { booking: b } = server.post(booking({ email: 'petar@client.example' }));
  assert.deepEqual(server.post({ action: 'cancel', ...b.cancel, token: 'nope' }), { ok: false, code: 'invalid' });
  assert.deepEqual(server.post({ action: 'cancel', ...b.cancel }), { ok: true });
  assert.equal(google.calls.remove.length, 1);
  assert.equal(google.calls.remove[0].opts.sendUpdates, 'all');
  assert.deepEqual(server.post({ action: 'cancel', ...b.cancel }), { ok: false, code: 'notfound' });
  assert.equal(server.post(booking({ name: 'Георги', phone: '0877 111 222' })).ok, true, 'the slot is free again');
});

test('cancel refuses events the site did not make', () => {
  const { google, server } = setup();
  const id = seed(google, 'martin', '2026-12-21', '12:00', '13:00');
  const token = server.ctx.token_('martin', id);
  assert.equal(server.post({ action: 'cancel', barber: 'martin', id, token }).ok, false);
  assert.equal(google.cal(CAL.martin).has(id), true, 'the owner’s own event survives');
  google.cal(CAL.martin).set('abc123', { id: 'abc123', status: 'confirmed', start: { dateTime: iso('2026-12-21', '15:00') }, end: { dateTime: iso('2026-12-21', '16:00') } });
  assert.deepEqual(
    server.post({ action: 'cancel', barber: 'martin', id: 'abc123', token: server.ctx.token_('martin', 'abc123') }),
    { ok: false, code: 'notfound' },
  );
});

test('cleanupDeclined deletes only declined bookings', () => {
  const { google, server } = setup();
  const a = server.post(booking({ time: '10:00', email: 'a@client.example', phone: '0888 000 001' })).booking;
  const b = server.post(booking({ time: '11:00', email: 'b@client.example', phone: '0888 000 002' })).booking;
  google.cal(CAL.martin).get(a.id).attendees[0].responseStatus = 'declined';
  server.run('cleanupDeclined');
  assert.equal(google.cal(CAL.martin).has(a.id), false);
  assert.equal(google.cal(CAL.martin).has(b.id), true);
});

test('malformed body → invalid', () => {
  const { server } = setup();
  assert.deepEqual(server.post('{oops'), { ok: false, code: 'invalid' });
  assert.deepEqual(server.post('null'), { ok: false, code: 'invalid' });
  assert.deepEqual(server.post({ action: 'drop-tables' }), { ok: false, code: 'invalid' });
  assert.deepEqual(server.get({ action: 'nope' }), { ok: false, code: 'invalid' });
});

test('100-character name is cut to 60 in the title', () => {
  const { google, server } = setup();
  assert.equal(server.post(booking({ name: 'Я'.repeat(100) })).ok, true);
  const name = google.calls.insert[0].event.summary.split(' · ')[2];
  assert.equal(Array.from(name).length, 60);
  assert.ok(name.endsWith('…'));
});

test('setup creates one calendar per barber, the secret and one trigger, once', () => {
  const google = makeGoogle();
  const server = loadServer(google, NOW);
  server.run('setup');
  server.run('setup');
  for (const id of ['ivo', 'martin', 'desi']) assert.match(google.properties[`CAL_${id}`], /@group\.calendar\.google\.com$/);
  assert.equal(new Set(['ivo', 'martin', 'desi'].map((id) => google.properties[`CAL_${id}`])).size, 3);
  assert.ok(google.properties.SECRET.length >= 32);
  assert.equal(google.triggers.length, 1);
  assert.equal(google.triggers[0].fn, 'cleanupDeclined');
  assert.equal(google.calendars.size, 3);
});

test('not set up → error code, no stack trace to the client', () => {
  const google = makeGoogle();
  const server = loadServer(google, NOW);
  const res = server.get({ action: 'busy' });
  assert.deepEqual(res, { ok: false, code: 'error' });
});
