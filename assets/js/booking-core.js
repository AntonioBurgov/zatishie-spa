/*
 * Scroll hero site · booking core
 * Pure slot logic shared by the website (demo + live mode) and the Google Apps Script.
 * Dates are 'YYYY-MM-DD', times are minutes from local midnight, instants are UTC milliseconds,
 * and an offset is minutes east of UTC. No DOM, no network, no Google services in here.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BookingCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MIN = 60000;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function parseHM(s) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(s));
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  }

  function fmtHM(minutes) { return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60); }

  function splitDate(date) {
    var p = String(date).split('-');
    return [Number(p[0]), Number(p[1]), Number(p[2])];
  }

  function fmtDateUTC(d) {
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  function addDays(date, n) {
    var p = splitDate(date);
    return fmtDateUTC(new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)));
  }

  function isValidDate(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return false;
    var p = splitDate(date);
    return fmtDateUTC(new Date(Date.UTC(p[0], p[1] - 1, p[2]))) === date;
  }

  function isoWeekday(date) {
    var p = splitDate(date);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
    return d === 0 ? 7 : d;
  }

  // Offset function for a time zone, using Intl (browser and Node). Apps Script passes its own.
  function intlOffset(tz) {
    var fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    var cache = {};
    return function (utcMs) {
      var key = Math.floor(utcMs / (15 * MIN));
      if (cache[key] !== undefined) return cache[key];
      var p = {};
      fmt.formatToParts(new Date(utcMs)).forEach(function (x) { p[x.type] = x.value; });
      var asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
      var whole = Math.floor(utcMs / 1000) * 1000;
      cache[key] = Math.round((asUtc - whole) / MIN);
      return cache[key];
    };
  }

  // Local wall time → UTC. Two passes so the offset is the one in force at the result.
  function localToUtc(date, minutes, offsetFn) {
    var p = splitDate(date);
    var wall = Date.UTC(p[0], p[1] - 1, p[2], 0, minutes);
    var first = offsetFn(wall);
    var t = wall - first * MIN;
    var second = offsetFn(t);
    return second === first ? t : wall - second * MIN;
  }

  function utcToLocal(utcMs, offsetFn) {
    var local = new Date(utcMs + offsetFn(utcMs) * MIN);
    return { date: fmtDateUTC(local), minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
  }

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function service(config, id) { return findById(config.services, id); }
  function barber(config, id) { return findById(config.barbers, id); }

  function overlaps(intervals, start, end) {
    intervals = intervals || [];
    for (var i = 0; i < intervals.length; i++) {
      if (start < intervals[i][1] && end > intervals[i][0]) return true;
    }
    return false;
  }

  // Free start times for one day: [{time:'HH:MM', barbers:[id…]}] in config order.
  function daySlots(o) {
    var config = o.config;
    var svc = service(config, o.serviceId);
    if (!svc || !isValidDate(o.date)) return [];
    var wd = isoWeekday(o.date);
    var hours = config.hours[wd];
    if (!hours) return [];
    var today = utcToLocal(o.nowMs, o.offsetFn).date;
    if (o.date < today || o.date > addDays(today, config.horizonDays)) return [];
    var team = config.barbers.filter(function (b) {
      return (o.barberId === 'any' || b.id === o.barberId) && b.days.indexOf(wd) !== -1;
    });
    if (!team.length) return [];
    var busy = o.busy || {};
    var earliest = o.nowMs + config.leadMinutes * MIN;
    var open = parseHM(hours[0]);
    var close = parseHM(hours[1]);
    var out = [];
    for (var m = open; m + svc.minutes <= close; m += config.slotStep) {
      var start = localToUtc(o.date, m, o.offsetFn);
      if (start < earliest) continue;
      var end = localToUtc(o.date, m + svc.minutes, o.offsetFn);
      var free = [];
      for (var i = 0; i < team.length; i++) {
        if (!overlaps(busy[team[i].id], start, end)) free.push(team[i].id);
      }
      if (free.length) out.push({ time: fmtHM(m), barbers: free });
    }
    return out;
  }

  function availability(o) {
    var days = [];
    var next = null;
    for (var i = 0; i < o.days; i++) {
      var date = addDays(o.fromDate, i);
      var slots = daySlots({
        date: date, serviceId: o.serviceId, barberId: o.barberId, config: o.config,
        busy: o.busy, nowMs: o.nowMs, offsetFn: o.offsetFn,
      }).map(function (s) { return s.time; });
      if (!next && slots.length) next = { date: date, time: slots[0] };
      days.push({ date: date, slots: slots });
    }
    return { days: days, next: next };
  }

  // Open right now? {open:true, until} or {open:false, date, time, inDays} for the next opening;
  // null when the shop has no opening hours in the coming week.
  function openState(config, offsetFn, nowMs) {
    var now = utcToLocal(nowMs, offsetFn);
    for (var i = 0; i < 8; i++) {
      var date = addDays(now.date, i);
      var hours = config.hours[isoWeekday(date)];
      if (!hours) continue;
      if (i === 0 && now.minutes >= parseHM(hours[1])) continue;
      if (i === 0 && now.minutes >= parseHM(hours[0])) return { open: true, until: hours[1] };
      return { open: false, date: date, time: hours[0], inDays: i };
    }
    return null;
  }

  function busyMinutes(intervals, from, to) {
    var total = 0;
    (intervals || []).forEach(function (iv) {
      total += Math.max(0, Math.min(iv[1], to) - Math.max(iv[0], from));
    });
    return total / MIN;
  }

  // For "any barber": who is free at that time, fewest busy minutes that day wins, ties by order.
  function pickBarber(o) {
    var config = o.config;
    var svc = service(config, o.serviceId);
    if (!svc) return null;
    var wd = isoWeekday(o.date);
    var hours = config.hours[wd];
    var m = parseHM(o.time);
    if (!hours || m < parseHM(hours[0]) || m + svc.minutes > parseHM(hours[1])) return null;
    var start = localToUtc(o.date, m, o.offsetFn);
    var end = localToUtc(o.date, m + svc.minutes, o.offsetFn);
    var dayStart = localToUtc(o.date, 0, o.offsetFn);
    var dayEnd = localToUtc(addDays(o.date, 1), 0, o.offsetFn);
    var busy = o.busy || {};
    var best = null;
    var bestLoad = Infinity;
    config.barbers.forEach(function (b) {
      if (b.days.indexOf(wd) === -1 || overlaps(busy[b.id], start, end)) return;
      var load = busyMinutes(busy[b.id], dayStart, dayEnd);
      if (load < bestLoad) { best = b.id; bestLoad = load; }
    });
    return best;
  }

  function normalizePhone(s) {
    if (typeof s !== 'string') return null;
    var t = s.replace(/[\s\-.()\u00a0]/g, '');
    if (/^00/.test(t)) t = '+' + t.slice(2);
    if (/^359/.test(t)) t = '+' + t;
    t = t.replace(/^\+3590/, '+359');
    var m = /^\+359(\d{8,9})$/.exec(t) || /^0(\d{8,9})$/.exec(t);
    if (m) return '+359' + m[1];
    if (/^\+[1-9]\d{7,14}$/.test(t) && !/^\+359/.test(t)) return t;
    return null;
  }

  function text(v) { return typeof v === 'string' ? v.trim() : ''; }

  function validateBooking(input, config) {
    input = input || {};
    function bad(field) { return { ok: false, code: 'invalid', field: field }; }
    if (text(input.hp)) return bad('hp');
    var serviceId = text(input.service);
    if (!service(config, serviceId)) return bad('service');
    var barberId = text(input.barber);
    if (barberId !== 'any' && !barber(config, barberId)) return bad('barber');
    var date = text(input.date);
    if (!isValidDate(date)) return bad('date');
    var time = text(input.time);
    var minutes = parseHM(time);
    if (!/^\d{2}:\d{2}$/.test(time) || !(minutes < 1440) || minutes % config.slotStep !== 0) return bad('time');
    var name = text(input.name).replace(/\s+/g, ' ');
    var nameLength = Array.from(name).length;
    if (nameLength < 2 || nameLength > 100) return bad('name');
    var phone = normalizePhone(text(input.phone));
    if (!phone) return bad('phone');
    var email = text(input.email);
    if (email && (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return bad('email');
    var note = text(input.note);
    if (note.length > 300) return bad('note');
    return {
      ok: true,
      value: { service: serviceId, barber: barberId, date: date, time: time, name: name, phone: phone, email: email, note: note },
    };
  }

  function icsEscape(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  }

  function icsTime(ms) { return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''); }

  function utf8Length(ch) {
    var c = ch.codePointAt(0);
    return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }

  // RFC 5545 folding: lines of at most 75 octets, continuation lines start with one space.
  function fold(line) {
    var out = [];
    var cur = '';
    var bytes = 0;
    Array.from(line).forEach(function (ch) {
      var n = utf8Length(ch);
      if (bytes + n > 75) { out.push(cur); cur = ' '; bytes = 1; }
      cur += ch;
      bytes += n;
    });
    out.push(cur);
    return out.join('\r\n');
  }

  function buildIcs(o) {
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Booking kit//BG', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:' + icsEscape(o.uid),
      'DTSTAMP:' + icsTime(o.stampMs || Date.now()),
      'DTSTART:' + icsTime(o.startMs),
      'DTEND:' + icsTime(o.endMs),
      'SUMMARY:' + icsEscape(o.title),
    ];
    if (o.location) lines.push('LOCATION:' + icsEscape(o.location));
    if (o.description) lines.push('DESCRIPTION:' + icsEscape(o.description));
    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.map(fold).join('\r\n') + '\r\n';
  }

  function publicConfig(config) {
    var copy = JSON.parse(JSON.stringify(config));
    delete copy.ownerEmail;
    copy.barbers.forEach(function (b) { delete b.calendarId; });
    return copy;
  }

  return {
    parseHM: parseHM, fmtHM: fmtHM, addDays: addDays, isValidDate: isValidDate, isoWeekday: isoWeekday,
    intlOffset: intlOffset, localToUtc: localToUtc, utcToLocal: utcToLocal,
    service: service, barber: barber, overlaps: overlaps,
    daySlots: daySlots, availability: availability, openState: openState, pickBarber: pickBarber,
    normalizePhone: normalizePhone, validateBooking: validateBooking,
    buildIcs: buildIcs, publicConfig: publicConfig,
  };
});
