// In-memory stand-ins for the Google Apps Script services the booking script uses.
import crypto from 'node:crypto';
import vm from 'node:vm';
import { buildCode } from '../apps-script/build.mjs';

const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

function offsetMinutes(zone, utcMs) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs));
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

export const OWNER_CALENDAR = 'owner@shop.example';

export function makeGoogle({ props = {} } = {}) {
  const calendars = new Map();
  const mail = [];
  const triggers = [];
  const calls = { insert: [], remove: [], freebusy: 0 };
  const properties = { ...props };
  let counter = 0;

  const cal = (id) => {
    const key = id === 'primary' ? OWNER_CALENDAR : id;
    if (!calendars.has(key)) calendars.set(key, new Map());
    return calendars.get(key);
  };
  const ms = (t) => Date.parse(t.dateTime);
  const live = (e) => e.status !== 'cancelled';
  const overlapping = (tMin, tMax) => (e) => ms(e.start) < tMax && ms(e.end) > tMin;

  const Calendar = {
    Freebusy: {
      query(req) {
        calls.freebusy++;
        const tMin = Date.parse(req.timeMin);
        const tMax = Date.parse(req.timeMax);
        const result = {};
        for (const { id } of req.items) {
          const busy = [...cal(id).values()]
            .filter(live).filter(overlapping(tMin, tMax)).filter((e) => e.transparency !== 'transparent')
            .map((e) => ({ start: e.start.dateTime, end: e.end.dateTime }));
          result[id] = { busy };
        }
        return { calendars: result };
      },
    },
    Events: {
      insert(resource, calendarId, opts) {
        const ev = clone(resource);
        if (!ev.id) ev.id = `auto${++counter}`;
        if (cal(calendarId).has(ev.id)) throw new Error('The requested identifier already exists.');
        ev.status = 'confirmed';
        cal(calendarId).set(ev.id, ev);
        calls.insert.push({ calendarId, event: clone(ev), opts: clone(opts || {}) });
        return clone(ev);
      },
      list(calendarId, q) {
        const filters = [].concat(q.privateExtendedProperty || []);
        const items = [...cal(calendarId).values()]
          .filter(live)
          .filter(overlapping(Date.parse(q.timeMin), Date.parse(q.timeMax)))
          .filter((e) => filters.every((f) => {
            const [k, ...rest] = f.split('=');
            return e.extendedProperties?.private?.[k] === rest.join('=');
          }));
        return { items: clone(items) };
      },
      get(calendarId, id) {
        const ev = cal(calendarId).get(id);
        if (!ev) throw new Error('API call to calendar.events.get failed with error: Not Found');
        return clone(ev);
      },
      remove(calendarId, id, opts) {
        if (!cal(calendarId).has(id)) throw new Error('API call to calendar.events.delete failed with error: Not Found');
        cal(calendarId).delete(id);
        calls.remove.push({ calendarId, id, opts: clone(opts || {}) });
      },
    },
    Calendars: {
      insert(resource) {
        const id = `cal${++counter}@group.calendar.google.com`;
        cal(id);
        return { id, summary: resource.summary, timeZone: resource.timeZone };
      },
    },
  };

  const services = {
    Calendar,
    CalendarApp: { getDefaultCalendar: () => ({ getId: () => OWNER_CALENDAR }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput(text) {
        return { text, mime: null, setMimeType(m) { this.mime = m; return this; }, getContent() { return this.text; } };
      },
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in properties ? properties[k] : null),
        setProperty: (k, v) => { properties[k] = String(v); },
      }),
    },
    Utilities: {
      formatDate(date, zone, fmt) {
        if (fmt !== 'Z') throw new Error(`fake formatDate: unsupported format ${fmt}`);
        const o = offsetMinutes(zone, date.getTime());
        const a = Math.abs(o);
        return (o < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + String(a % 60).padStart(2, '0');
      },
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (value, key) =>
        [...crypto.createHmac('sha256', key).update(value, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),
      base64EncodeWebSafe: (bytes) =>
        Buffer.from(bytes.map((b) => b & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    },
    MailApp: { sendEmail: (o) => { mail.push(clone(o)); } },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => { triggers.splice(triggers.indexOf(t), 1); },
      newTrigger: (fn) => ({
        timeBased: () => ({
          everyMinutes: (n) => ({
            create: () => {
              const t = { fn, n, getHandlerFunction: () => fn };
              triggers.push(t);
              return t;
            },
          }),
        }),
      }),
    },
    console: { log() {}, warn() {}, error() {} },
  };

  return { services, calendars, cal, mail, triggers, calls, properties };
}

// Runs the built Code.gs in its own context with the fakes and a frozen clock.
export function loadServer(google, nowMs) {
  const ctx = vm.createContext({ ...google.services });
  vm.runInContext(buildCode("tests/shop.js"), ctx, { filename: 'Code.gs' });
  vm.runInContext(`Date.now = function () { return ${nowMs}; };`, ctx);
  return {
    ctx,
    get: (parameter) => JSON.parse(ctx.doGet({ parameter }).getContent()),
    post: (body) => JSON.parse(ctx.doPost({
      postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) },
    }).getContent()),
    run: (name) => ctx[name](),
    setNow: (ms) => vm.runInContext(`Date.now = function () { return ${ms}; };`, ctx),
  };
}
