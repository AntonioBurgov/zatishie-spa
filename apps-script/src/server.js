/*
 * Booking kit · server (Google Apps Script web app, runs as the owner)
 *
 * GET  ?action=busy&from=YYYY-MM-DD&days=N   → busy intervals per barber (times only)
 * POST {"action":"book", ...}                → creates the event in the barber's calendar
 * POST {"action":"cancel", barber, id, token} → deletes a booking made by this site
 * setup()          run once by the owner: secret, one calendar per barber, cleanup trigger
 * cleanupDeclined  runs every 15 min: frees slots whose client declined the invite
 *
 * POST bodies are sent as text/plain JSON, so browsers send no CORS preflight.
 */

var DAY_MS = 86400000;

function doGet(e) {
  return respond_(handle_(function () {
    var p = (e && e.parameter) || {};
    if (p.action === 'busy') return busy_(p);
    return { ok: false, code: 'invalid' };
  }));
}

function doPost(e) {
  return respond_(handle_(function () {
    var body;
    try {
      body = JSON.parse(e && e.postData && e.postData.contents);
    } catch (err) {
      return { ok: false, code: 'invalid' };
    }
    if (!body || typeof body !== 'object') return { ok: false, code: 'invalid' };
    if (body.action === 'book') return book_(body);
    if (body.action === 'cancel') return cancel_(body);
    return { ok: false, code: 'invalid' };
  }));
}

function handle_(fn) {
  try {
    return fn();
  } catch (err) {
    console.error((err && err.stack) || err);
    return { ok: false, code: 'error' };
  }
}

function respond_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Minutes east of UTC for the shop's time zone at a given instant.
function offset_() {
  var tz = SHOP_CONFIG.tz;
  return function (ms) {
    var z = Utilities.formatDate(new Date(ms), tz, 'Z');
    var sign = z.charAt(0) === '-' ? -1 : 1;
    return sign * (Number(z.substr(1, 2)) * 60 + Number(z.substr(3, 2)));
  };
}

function calendarId_(barberId) {
  var b = BookingCore.barber(SHOP_CONFIG, barberId);
  if (b && b.calendarId) return b.calendarId === 'primary' ? CalendarApp.getDefaultCalendar().getId() : b.calendarId;
  var stored = PropertiesService.getScriptProperties().getProperty('CAL_' + barberId);
  if (!stored) throw new Error('No calendar for ' + barberId + '. Run setup() first.');
  return stored;
}

function eachCalendar_(fn) {
  var seen = {};
  SHOP_CONFIG.barbers.forEach(function (b) {
    var id = calendarId_(b.id);
    if (seen[id]) return;
    seen[id] = true;
    fn(id);
  });
}

// One Freebusy query for every barber → { barberId: [[startMs, endMs], …] }.
function freebusy_(fromMs, toMs) {
  var ids = {};
  var items = [];
  SHOP_CONFIG.barbers.forEach(function (b) {
    ids[b.id] = calendarId_(b.id);
    items.push({ id: ids[b.id] });
  });
  var res = Calendar.Freebusy.query({
    timeMin: new Date(fromMs).toISOString(),
    timeMax: new Date(toMs).toISOString(),
    timeZone: SHOP_CONFIG.tz,
    items: items,
  });
  var out = {};
  SHOP_CONFIG.barbers.forEach(function (b) {
    var cal = res.calendars && res.calendars[ids[b.id]];
    if (!cal || (cal.errors && cal.errors.length)) throw new Error('Freebusy failed for ' + b.id);
    out[b.id] = (cal.busy || []).map(function (x) { return [Date.parse(x.start), Date.parse(x.end)]; });
  });
  return out;
}

function busy_(p) {
  var off = offset_();
  var now = Date.now();
  var today = BookingCore.utcToLocal(now, off).date;
  var from = BookingCore.isValidDate(p.from) && p.from > today ? p.from : today;
  var days = Math.max(1, Math.min(SHOP_CONFIG.horizonDays, parseInt(p.days, 10) || 14));
  var fromMs = BookingCore.localToUtc(from, 0, off);
  var toMs = BookingCore.localToUtc(BookingCore.addDays(from, days), 0, off);
  return {
    ok: true,
    now: now,
    tz: SHOP_CONFIG.tz,
    from: from,
    days: days,
    config: BookingCore.publicConfig(SHOP_CONFIG),
    busy: freebusy_(fromMs, toMs),
  };
}

function book_(body) {
  var checked = BookingCore.validateBooking(body, SHOP_CONFIG);
  if (!checked.ok) return checked;
  var b = checked.value;
  var off = offset_();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var now = Date.now();
    var base = { date: b.date, serviceId: b.service, barberId: b.barber, config: SHOP_CONFIG, nowMs: now, offsetFn: off };
    var offered = function (busy) {
      return BookingCore.daySlots(Object.assign({ busy: busy }, base)).some(function (s) { return s.time === b.time; });
    };
    if (!offered({})) return { ok: false, code: 'closed' };
    var busy = freebusy_(BookingCore.localToUtc(b.date, 0, off), BookingCore.localToUtc(BookingCore.addDays(b.date, 1), 0, off));
    if (!offered(busy)) return { ok: false, code: 'taken' };
    var barberId = b.barber === 'any'
      ? BookingCore.pickBarber({ date: b.date, time: b.time, serviceId: b.service, config: SHOP_CONFIG, busy: busy, offsetFn: off })
      : b.barber;
    if (!barberId) return { ok: false, code: 'taken' };
    if (futureCount_(b.phone, now) >= SHOP_CONFIG.maxFuturePerPhone) return { ok: false, code: 'limit' };
    var booking = insertEvent_(b, barberId, off);
    notifyOwner_('Нов час', b, booking);
    return { ok: true, booking: booking };
  } finally {
    lock.releaseLock();
  }
}

function futureCount_(phone, now) {
  var count = 0;
  eachCalendar_(function (calId) {
    var res = Calendar.Events.list(calId, {
      timeMin: new Date(now).toISOString(),
      timeMax: new Date(now + (SHOP_CONFIG.horizonDays + 1) * DAY_MS).toISOString(),
      singleEvents: true,
      maxResults: 50,
      privateExtendedProperty: ['booked=1', 'phone=' + phone],
    });
    count += (res.items || []).length;
  });
  return count;
}

function clip_(s, n) {
  var chars = Array.from(s);
  return chars.length > n ? chars.slice(0, n - 1).join('') + '…' : s;
}

function insertEvent_(b, barberId, off) {
  var cfg = SHOP_CONFIG;
  var svc = BookingCore.service(cfg, b.service);
  var barber = BookingCore.barber(cfg, barberId);
  var minutes = BookingCore.parseHM(b.time);
  var start = BookingCore.localToUtc(b.date, minutes, off);
  var end = BookingCore.localToUtc(b.date, minutes + svc.minutes, off);
  // Our own id (base32hex), so the cancel link can go into the invite that is sent with the insert.
  var id = 'booked' + Utilities.getUuid().replace(/-/g, '').toLowerCase();
  var token = token_(barberId, id);
  var cancelUrl = cfg.siteUrl ? cfg.siteUrl.replace(/#.*$/, '') + '#cancel=' + barberId + '.' + id + '.' + token : '';
  var lines = ['Телефон: ' + b.phone];
  if (b.email) lines.push('Имейл: ' + b.email);
  if (b.note) lines.push('Бележка: ' + b.note);
  lines.push(cfg.personLabel + ': ' + barber.name, 'Записан през сайта.');
  if (cancelUrl) lines.push('', 'Отказване на часа: ' + cancelUrl);
  var event = {
    id: id,
    summary: cfg.shopName + ' · ' + svc.name + ' · ' + clip_(b.name, 60),
    description: lines.join('\n'),
    location: cfg.address,
    start: { dateTime: new Date(start).toISOString(), timeZone: cfg.tz },
    end: { dateTime: new Date(end).toISOString(), timeZone: cfg.tz },
    colorId: svc.color,
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 }] },
    extendedProperties: { private: { booked: '1', phone: b.phone, service: svc.id, barber: barberId } },
  };
  if (b.email) event.attendees = [{ email: b.email, displayName: b.name }];
  Calendar.Events.insert(event, calendarId_(barberId), { sendUpdates: b.email ? 'all' : 'none' });
  return {
    id: id,
    barber: barberId,
    barberName: barber.name,
    service: svc.id,
    serviceName: svc.name,
    date: b.date,
    time: b.time,
    end: BookingCore.fmtHM(minutes + svc.minutes),
    startMs: start,
    endMs: end,
    cancel: { barber: barberId, id: id, token: token },
  };
}

function secret_() {
  var s = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!s) throw new Error('No secret. Run setup() first.');
  return s;
}

function token_(barberId, id) {
  var sig = Utilities.computeHmacSha256Signature(barberId + '|' + id, secret_());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, '');
}

function safeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function cancel_(body) {
  var barberId = String(body.barber || '');
  var id = String(body.id || '');
  var token = String(body.token || '');
  if (!BookingCore.barber(SHOP_CONFIG, barberId) || !/^[a-v0-9]{5,1024}$/.test(id)) return { ok: false, code: 'invalid' };
  if (!safeEqual_(token, token_(barberId, id))) return { ok: false, code: 'invalid' };
  var calId = calendarId_(barberId);
  var ev;
  try {
    ev = Calendar.Events.get(calId, id);
  } catch (err) {
    return { ok: false, code: 'notfound' };
  }
  var tags = ev && ev.extendedProperties && ev.extendedProperties.private;
  if (!tags || tags.booked !== '1' || ev.status === 'cancelled') return { ok: false, code: 'notfound' };
  Calendar.Events.remove(calId, id, { sendUpdates: 'all' });
  notifyOwnerOfCancel_(ev, 'Клиентът отказа часа от сайта.');
  return { ok: true };
}

function cleanupDeclined() {
  var now = Date.now();
  eachCalendar_(function (calId) {
    var res = Calendar.Events.list(calId, {
      timeMin: new Date(now).toISOString(),
      timeMax: new Date(now + (SHOP_CONFIG.horizonDays + 1) * DAY_MS).toISOString(),
      singleEvents: true,
      maxResults: 250,
      privateExtendedProperty: 'booked=1',
    });
    (res.items || []).forEach(function (ev) {
      var guest = (ev.attendees || [])[0];
      if (guest && guest.responseStatus === 'declined') {
        Calendar.Events.remove(calId, ev.id, { sendUpdates: 'none' });
        notifyOwnerOfCancel_(ev, 'Клиентът отказа поканата. Часът е освободен.');
      }
    });
  });
}

function notifyOwner_(subject, b, booking) {
  if (!SHOP_CONFIG.ownerEmail) return;
  MailApp.sendEmail({
    to: SHOP_CONFIG.ownerEmail,
    name: SHOP_CONFIG.shopName + ' · сайт',
    subject: subject + ': ' + booking.date + ' ' + booking.time + ' · ' + booking.serviceName + ' · ' + booking.barberName,
    body: [
      booking.serviceName + ' при ' + booking.barberName,
      booking.date + ', ' + booking.time + '–' + booking.end,
      '',
      'Клиент: ' + b.name,
      'Телефон: ' + b.phone,
      b.email ? 'Имейл: ' + b.email : '',
      b.note ? 'Бележка: ' + b.note : '',
    ].filter(Boolean).join('\n'),
  });
}

function notifyOwnerOfCancel_(ev, line) {
  if (!SHOP_CONFIG.ownerEmail) return;
  MailApp.sendEmail({
    to: SHOP_CONFIG.ownerEmail,
    name: SHOP_CONFIG.shopName + ' · сайт',
    subject: 'Отказан час: ' + (ev.summary || ''),
    body: line + '\n\n' + (ev.summary || '') + '\n' + ((ev.start && ev.start.dateTime) || ''),
  });
}

// Run once from the editor after pasting the code: creates what the web app needs.
function setup() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SECRET')) props.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  SHOP_CONFIG.barbers.forEach(function (b) {
    if (b.calendarId || props.getProperty('CAL_' + b.id)) return;
    var cal = Calendar.Calendars.insert({ summary: SHOP_CONFIG.shopName + ' · ' + b.name, timeZone: SHOP_CONFIG.tz });
    props.setProperty('CAL_' + b.id, cal.id);
  });
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'cleanupDeclined') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('cleanupDeclined').timeBased().everyMinutes(15).create();
  console.log('Готово. ' + SHOP_CONFIG.barbers.map(function (b) { return b.name + ': ' + calendarId_(b.id); }).join(' · '));
}
