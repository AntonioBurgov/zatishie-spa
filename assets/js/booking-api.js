/*
 * Scroll hero site · booking API client
 * BookingApi.create({url, config, core, storage, fetch, now})
 *   url set   → live: the owner's Google Apps Script web app (GET busy times, POST book / cancel).
 *   url empty → demo: a made-up diary, the same on every visit, and bookings kept in this browser.
 * Both answer the way apps-script/src/server.js does: {ok:true, …} or {ok:false, code}.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BookingApi = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Per shop: demo sites often share one origin (name.github.io), and must not see each other's bookings
  function keyFor(config) { return 'demo.bookings.' + config.shopName; }
  var DAY = 86400000;

  function failure(code) { var e = new Error(code); e.code = code; return e; }

  // ------------------------------------------------------------------ live
  function live(o) {
    var url = o.url;
    var doFetch = o.fetch;

    // No headers on purpose: a plain-text body is a "simple" request, so the browser sends no preflight,
    // which Apps Script would not answer.
    async function call(href, init) {
      var res;
      try { res = await doFetch(href, init); } catch (e) { throw failure('network'); }
      if (!res || !res.ok) throw failure('network');
      try { return await res.json(); } catch (e) { throw failure('network'); }
    }

    async function post(body) {
      try { return await call(url, { method: 'POST', body: JSON.stringify(body) }); }
      catch (e) { return { ok: false, code: e.code || 'network' }; }
    }

    return {
      mode: 'live',
      loadBusy: async function (from, days) {
        var sep = url.indexOf('?') === -1 ? '?' : '&';
        var body = await call(url + sep + 'action=busy&from=' + encodeURIComponent(from) + '&days=' + days);
        if (!body || !body.ok) throw failure((body && body.code) || 'error');
        return body;
      },
      book: function (payload) { return post(Object.assign({ action: 'book' }, payload)); },
      cancel: function (c) { return post({ action: 'cancel', barber: c.barber, id: c.id, token: c.token }); },
    };
  }

  // ------------------------------------------------------------------ demo
  // A small seeded generator, so a date and a barber always get the same diary.
  function hash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function seeded(seed) {
    var a = seed;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var LENGTHS = [30, 40, 45, 45, 60];

  function demo(o) {
    var config = o.config;
    var KEY = keyFor(config);
    var core = o.core;
    var storage = o.storage;
    var now = o.now;
    var off = core.intlOffset(config.tz);
    var memory = null; // used when the browser refuses storage (private mode, full disk)

    function read() {
      if (memory) return memory.slice();
      try {
        var raw = storage ? storage.getItem(KEY) : null;
        var list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
      } catch (e) {
        memory = [];
        return [];
      }
    }
    function write(list) {
      var keep = list.filter(function (b) { return b.endMs > now() - DAY; });
      try {
        if (!storage) throw failure('nostorage');
        storage.setItem(KEY, JSON.stringify(keep));
        memory = null;
      } catch (e) {
        memory = keep.slice();
      }
    }

    function diary(date, barber) {
      var wd = core.isoWeekday(date);
      var hours = config.hours[wd];
      if (!hours || barber.days.indexOf(wd) === -1) return [];
      var r = seeded(hash(date + '|' + barber.id));
      var close = core.parseHM(hours[1]);
      var out = [];
      for (var m = core.parseHM(hours[0]); m < close;) {
        if (r() < 0.38) {
          var len = Math.min(LENGTHS[Math.floor(r() * LENGTHS.length)], close - m);
          if (len >= 20) out.push([core.localToUtc(date, m, off), core.localToUtc(date, m + len, off)]);
          m += len;
        } else {
          m += 15 * (1 + Math.floor(r() * 2));
        }
      }
      return out;
    }

    function busyFor(from, days) {
      var busy = {};
      config.barbers.forEach(function (b) { busy[b.id] = []; });
      for (var i = 0; i < days; i++) {
        var date = core.addDays(from, i);
        config.barbers.forEach(function (b) { busy[b.id] = busy[b.id].concat(diary(date, b)); });
      }
      var start = core.localToUtc(from, 0, off);
      var end = core.localToUtc(core.addDays(from, days), 0, off);
      read().forEach(function (b) {
        if (busy[b.barber] && b.startMs < end && b.endMs > start) busy[b.barber].push([b.startMs, b.endMs]);
      });
      return busy;
    }

    function newId() {
      return 'demo' + Date.now().toString(32) + Math.floor(Math.random() * 1e9).toString(32);
    }

    return {
      mode: 'demo',
      loadBusy: async function (from, days) {
        return { ok: true, now: now(), tz: config.tz, from: from, days: days, busy: busyFor(from, days) };
      },
      book: async function (payload) {
        var v = core.validateBooking(payload, config);
        if (!v.ok) return v;
        var b = v.value;
        var nowMs = now();
        var ask = { date: b.date, serviceId: b.service, barberId: b.barber, config: config, nowMs: nowMs, offsetFn: off };
        var at = function (s) { return s.time === b.time; };
        if (!core.daySlots(Object.assign({ busy: {} }, ask)).some(at)) return { ok: false, code: 'closed' };
        var busy = busyFor(b.date, 1);
        if (!core.daySlots(Object.assign({ busy: busy }, ask)).some(at)) return { ok: false, code: 'taken' };
        var barberId = b.barber === 'any'
          ? core.pickBarber({ date: b.date, time: b.time, serviceId: b.service, config: config, busy: busy, offsetFn: off })
          : b.barber;
        if (!barberId) return { ok: false, code: 'taken' };
        var list = read();
        var upcoming = list.filter(function (x) { return x.phone === b.phone && x.startMs > nowMs; }).length;
        if (upcoming >= config.maxFuturePerPhone) return { ok: false, code: 'limit' };

        var svc = core.service(config, b.service);
        var m = core.parseHM(b.time);
        var startMs = core.localToUtc(b.date, m, off);
        var endMs = core.localToUtc(b.date, m + svc.minutes, off);
        var id = newId();
        list.push({ id: id, barber: barberId, service: svc.id, date: b.date, time: b.time, startMs: startMs, endMs: endMs, phone: b.phone });
        write(list);
        return {
          ok: true,
          booking: {
            id: id, barber: barberId, barberName: core.barber(config, barberId).name,
            service: svc.id, serviceName: svc.name, date: b.date, time: b.time, end: core.fmtHM(m + svc.minutes),
            startMs: startMs, endMs: endMs, cancel: { barber: barberId, id: id, token: 'demo' },
          },
        };
      },
      cancel: async function (c) {
        if (!c || c.token !== 'demo') return { ok: false, code: 'invalid' };
        var list = read();
        var i = list.findIndex(function (x) { return x.id === c.id && x.barber === c.barber; });
        if (i === -1) return { ok: false, code: 'notfound' };
        list.splice(i, 1);
        write(list);
        return { ok: true };
      },
    };
  }

  function localStore() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }

  function create(o) {
    var opts = {
      url: (o && o.url) || '',
      config: o.config,
      core: o.core,
      storage: o.storage !== undefined ? o.storage : localStore(),
      fetch: o.fetch || (typeof fetch === 'function' ? fetch.bind(typeof self !== 'undefined' ? self : globalThis) : null),
      now: o.now || Date.now,
    };
    return opts.url ? live(opts) : demo(opts);
  }

  return { create: create, storageKey: keyFor };
}));
