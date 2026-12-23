'use strict';
/*
 * Scroll hero site · the booking calendar inside #calendar.
 * Service, barber, day and time → name and phone → BookingApi (demo or live) → confirmation with an
 * .ics file. Also answers the cancel link (#cancel=barber.id.token). All slot rules live in BookingCore.
 * "barber" in the code means whoever does the work (a nail artist, a mechanic); visitors read config.personLabel.
 */
// A click on a barber moves this same calendar into a window (#with) with that barber's photo.
window.BookingUI = {
  mount() {
    const $ = (s) => document.querySelector(s);
    const root = $('#calendar');
    const section = $('#booking');
    const title = section.querySelector('h2');
    const chip = $('[data-next-slot]');
    const core = BookingCore;
    const config = SHOP_CONFIG;
    const offsetFn = core.intlOffset(config.tz);
    const api = BookingApi.create({
      config, core, url: $('meta[name=booking-endpoint]').content,
      fetch: (href, init) => fetch(href, { ...init, signal: AbortSignal.timeout?.(20000) }),
    });
    const demo = api.mode === 'demo';
    const FRESH = 60000;   // free times loaded in the last minute are used again
    const PARTS = [['Сутрин', 0, 720], ['Следобед', 720, 1020], ['Вечер', 1020, 1440]];

    let service = config.services[0].id;
    let barber = 'any';
    let date = '';
    let time = '';
    let estimate = '';     // the price calculator's result, carried into the note (data-book-note)
    let want = null;       // { date, time } to select if it is still free
    let first = null;      // the shop's first free slot, shown in the hero
    let data = null;       // { now, from, days, busy } from the api
    let loadedAt = 0;
    let serial = 0;
    let pending = false;
    let last = null;       // the booking on the confirmation screen
    let download = '';

    $('#mode').textContent = demo
      ? 'Избираш час, оставяш име и телефон, готово. Това е демо и нищо не се изпраща.'
      : 'Избираш час, оставяш име и телефон, готово. Часовете са по българско време, плащаш на място.';
    $('#policy').textContent = demo
      ? 'Демото пази телефона и часа само в този браузър. Отказът премахва записа. Можеш също да изчистиш данните на сайта.'
      : 'Данните за резервацията се записват в Google Calendar на студиото. Имейлът служи за покана. За промяна или изтриване се свържи със студиото.';

    const today = () => core.utcToLocal(Date.now(), offsetFn).date;
    const pretty = (d) => new Date(`${d}T12:00Z`).toLocaleDateString('bg-BG', { day: 'numeric', month: 'short', weekday: 'short', timeZone: config.tz });
    const near = (d) => (d === today() ? 'днес' : d === core.addDays(today(), 1) ? 'утре' : pretty(d));
    const win = $('#with');
    const small = () => innerWidth <= (win.open ? 1100 : 850);   // the free times and the form are stacked
    const photo = (id) => `assets/img/person-${id}.webp`;
    const DAYS = ['', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота', 'неделя'];
    const say = (text) => { $('#say').textContent = text; };
    const free = (s, b) => core.availability({
      config, offsetFn, nowMs: data.now, busy: data.busy, fromDate: data.from, days: data.days, serviceId: s, barberId: b,
    });

    function show() {
      if (win.open) {
        $('#with-name').focus({ preventScroll: true });
        $('.with-main').scrollTo(0, 0);
        return;
      }
      title.focus({ preventScroll: true });
      section.scrollIntoView();
    }
    const toCard = () => root.querySelector('aside')?.scrollIntoView({ block: 'start' });

    function message(text, retry) {
      root.innerHTML = '<div class="done"><p class="lead"></p><button type="button" class="cta"></button></div>';
      root.querySelector('p').textContent = text;
      root.querySelector('button').textContent = retry ? 'Опитай отново' : 'Към календара';
      root.querySelector('button').onclick = () => (retry || restart)();
      say(text);
    }

    function restart() {
      history.replaceState(null, '', '#booking');
      want = last = null;
      date = time = '';
      load();
      show();
    }

    // Opens the calendar with a choice already made (a price, a barber, the hero's free slot)
    async function open(choice) {
      want = choice.slot || (time ? { date, time } : null);
      if (choice.slot) date = choice.slot.date;
      service = choice.service || service;
      barber = choice.barber || barber;
      if (choice.note) estimate = choice.note;
      last = null;
      if (data && Date.now() - loadedAt < FRESH) render(); else await load();
    }

    function openWith(id) {
      const b = core.barber(config, id);
      win.querySelector('img').src = photo(id);
      $('#with-name').textContent = `Час при ${b.name}`;
      win.querySelector('.role').textContent = b.role;
      win.querySelector('.days').textContent = `Работи от ${DAYS[b.days[0]]} до ${DAYS[b.days.at(-1)]}`;
      $('.with-main').append($('#say'), root);
      win.showModal();
      open({ barber: id });
      show();
    }
    win.addEventListener('close', () => { $('#mode').after($('#say'), root); });
    win.addEventListener('cancel', (e) => { if (pending) e.preventDefault(); });
    win.addEventListener('click', (e) => {
      if (!pending && (e.target === win || e.target.closest('#with-close'))) win.close();
    });

    async function load(warning = '') {
      const id = ++serial;
      chip.textContent = 'Виж свободните часове';
      root.innerHTML = '<p class="wait">Зареждаме свободните часове…</p>';
      let result;
      try {
        result = await api.loadBusy(today(), config.horizonDays);
      } catch {
        if (id === serial) message('Не успяхме да заредим календара. Провери връзката си.', load);
        return;
      }
      if (id !== serial) return;
      data = result;
      loadedAt = Date.now();
      first = free(config.services[0].id, 'any').next;
      if (first) chip.textContent = `Първи свободен час: ${near(first.date)}, ${first.time}`;
      render(warning);
    }

    const options = (list, value) => list.map((x) => `<option value="${x.id}"${x.id === value ? ' selected' : ''}>${x.name}</option>`).join('');

    function render(warning = '') {
      root.innerHTML = `<div class="picker">
        <div>
          <div class="fields">
            <label>Услуга<select id="service">${options(config.services.map((s) => ({ id: s.id, name: `${s.name} · ${s.price ? s.price + " €" : "безплатно"}` })), service)}</select></label>
            <label>${config.personLabel}<select id="barber">${options([{ id: 'any', name: 'Който е свободен' }, ...config.barbers], barber)}</select></label>
          </div>
          <p id="warning" role="alert"></p>
          <div class="week">
            <button type="button" id="prev" aria-label="Предишните 7 дни"><i class="arr left"></i></button>
            <b id="range"></b>
            <button type="button" id="following" aria-label="Следващите 7 дни"><i class="arr right"></i></button>
          </div>
          <div id="dates"></div>
          <h3 class="unseen">Свободни часове</h3>
          <div id="slots"></div>
        </div>
        <aside>
          <img id="face" width="800" height="898" alt="" hidden>
          <div id="summary" aria-live="polite"><b></b><p></p><p class="when"></p><p class="estimate"></p></div>
          <button type="button" id="quick" class="cta"></button>
          <form hidden novalidate>
            <label>Име<input name="name" autocomplete="name" maxlength="100" required></label>
            <label>Телефон<input name="phone" type="tel" autocomplete="tel" inputmode="tel" required></label>
            <label>Имейл за покана (по желание)<input name="email" type="email" autocomplete="email" inputmode="email" maxlength="100"></label>
            <label>Бележка (по желание)<input name="note" maxlength="300"></label>
            <div class="unseen" aria-hidden="true"><label>Остави това поле празно<input name="hp" tabindex="-1" autocomplete="off"></label></div>
            <p role="alert" id="error"></p>
            <button class="cta">Запази часа <i class="arr"></i></button>
          </form>
        </aside>
      </div>`;
      $('#warning').textContent = warning;
      const form = root.querySelector('form');
      const submit = form.querySelector('.cta');
      const err = $('#error');
      form.elements.note.value = estimate;
      $('#summary .estimate').textContent = estimate;
      let days;
      let next;
      let week;

      function refresh() {
        ({ days, next } = free(service, barber));
        const best = days.find((d) => d.date === date && d.slots.length) || days.find((d) => d.slots.length) || days[0];
        go(best.date);
      }
      function go(d) {
        date = d;
        week = Math.floor(days.findIndex((x) => x.date === d) / 7);
        drawDays();
      }
      function drawDays() {
        const group = days.slice(week * 7, week * 7 + 7);
        $('#prev').disabled = !week;
        $('#following').disabled = (week + 1) * 7 >= days.length;
        $('#range').textContent = `${pretty(group[0].date)} – ${pretty(group.at(-1).date)}`;
        $('#dates').innerHTML = group.map((d) =>
          `<button type="button" data-date="${d.date}" aria-label="${pretty(d.date)}" aria-pressed="${d.date === date}"${d.slots.length ? '' : ' disabled'}>` +
          `${pretty(d.date).slice(0, 2)}<strong>${Number(d.date.slice(-2))}</strong></button>`).join('');
        drawTimes();
      }
      function drawTimes() {
        const slots = days.find((d) => d.date === date).slots;
        time = want && want.date === date && slots.includes(want.time) ? want.time : '';
        want = null;
        $('#slots').innerHTML = PARTS.map(([name, from, to]) => {
          const part = slots.filter((t) => core.parseHM(t) >= from && core.parseHM(t) < to);
          return part.length
            ? `<div class="part"><b>${name}</b><div>${part.map((t) => `<button type="button" aria-pressed="${t === time}">${t}</button>`).join('')}</div></div>`
            : '';
        }).join('') || `<p>Няма свободни часове. Избери друга седмица${win.open ? '' : ' или друг човек'}.</p>`;
        summary();
      }
      function summary() {
        const s = core.service(config, service);
        const [what, how, when] = $('#summary').children;
        what.textContent = s.name;
        how.textContent = `${s.price ? s.price + " €" : "безплатно"} · ${s.minutes} мин · ${$('#barber').selectedOptions[0].textContent}`;
        when.textContent = time ? `${near(date)}, ${time}` : 'Избери ден и час';
        const face = $('#face');
        face.hidden = barber === 'any';
        if (barber !== 'any') face.src = photo(barber);
        $('#quick').hidden = !!time || !next;
        if (next) $('#quick').textContent = `Първият свободен: ${near(next.date)}, ${next.time}`;
        form.hidden = !time;
      }

      const changeWeek = (move) => {
        const group = days.slice((week + move) * 7, (week + move) * 7 + 7);
        go((group.find((d) => d.slots.length) || group[0]).date);
      };
      $('#prev').onclick = () => changeWeek(-1);
      $('#following').onclick = () => changeWeek(1);
      $('#service').onchange = (e) => { service = e.target.value; want = { date, time }; refresh(); };
      $('#barber').onchange = (e) => { barber = e.target.value; want = { date, time }; refresh(); };
      $('#dates').onclick = (e) => {
        const btn = e.target.closest('button');
        if (!btn) return;
        date = btn.dataset.date;
        for (const x of $('#dates').children) x.setAttribute('aria-pressed', x === btn);
        drawTimes();
      };
      $('#slots').onclick = (e) => {
        if (!e.target.matches('button')) return;
        time = e.target.textContent;
        $('#slots').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === e.target));
        summary();
        if (small()) toCard();
      };
      $('#quick').onclick = () => {
        want = next;
        go(next.date);
        if (small()) toCard(); else form.elements.name.focus();
      };

      function fail(text, field) {
        err.textContent = text;
        if (field) {
          field.setAttribute('aria-invalid', 'true');
          field.setAttribute('aria-describedby', 'error');
          field.after(err);
          field.focus();
        } else {
          submit.before(err);
          submit.focus();
        }
      }
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (pending || !time) return;
        const payload = { ...Object.fromEntries(new FormData(form)), service, barber, date, time };
        const check = core.validateBooking(payload, config);
        form.querySelectorAll('[aria-invalid]').forEach((x) => { x.removeAttribute('aria-invalid'); x.removeAttribute('aria-describedby'); });
        err.textContent = '';
        if (!check.ok) {
          const text = { name: 'Въведи поне две букви за име.', phone: 'Провери телефонния номер.', email: 'Провери имейла.' }[check.field];
          fail(text || 'Провери данните.', text && form.elements.namedItem(check.field));
          return;
        }
        const label = submit.innerHTML;
        pending = root.inert = true;
        submit.textContent = 'Записваме часа…';
        say('Записваме часа…');
        const result = await api.book(payload).catch(() => ({ code: 'network' }));
        pending = root.inert = false;
        submit.innerHTML = label;
        data = result.ok || result.code === 'taken' || result.code === 'closed' ? null : data;   // those free times are out of date
        if (result.ok) { confirmed({ ...result.booking, invited: !demo && !!payload.email }); return; }
        if (!data) { load('Този час вече не е свободен. Избери друг.'); show(); return; }
        fail({
          limit: 'Вече имаш два предстоящи часа с този телефон. Откажи единия, за да запишеш нов.',
          invalid: 'Провери данните.',
        }[result.code] || 'Не получихме потвърждение. Провери резервацията със студиото, преди да опиташ пак.');
      };
      refresh();
    }

    const what = (b) => `${b.serviceName} при ${b.barberName}`;

    function confirmed(b) {
      last = b;
      estimate = '';
      const hash = `#cancel=${[b.cancel.barber, b.cancel.id, b.cancel.token].join('.')}`;
      const ics = core.buildIcs({
        uid: `${b.id}@shop.example`, startMs: b.startMs, endMs: b.endMs, title: `${demo ? 'Демо · ' : ''}${config.shopName} · ${b.serviceName} · ${b.barberName}`,
        location: config.address, description: location.href.split('#')[0] + hash,
      });
      if (download) URL.revokeObjectURL(download);
      download = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
      root.innerHTML = `<div class="done"><img id="face" src="${photo(b.cancel.barber)}" width="800" height="898" alt=""><h3>Часът е запазен!</h3><p class="lead"></p><p class="when"></p><p class="note"></p>
        <div class="actions"><a class="cta" download="booking.ics">Добави в календара</a><a class="line">Откажи часа</a><button type="button" class="line">Нов час</button></div></div>`;
      const [lead, when, note] = root.querySelectorAll('p');
      lead.textContent = what(b);
      when.textContent = `${pretty(b.date)} · ${b.time} – ${b.end} · ${config.address.replace('ул. ', 'ул.\u00a0')}`;
      note.textContent = demo
        ? 'Това е демо: часът остава само в този браузър, нищо не е изпратено.'
        : b.invited ? 'Поканата идва на имейла ти. В нея има и връзка за отказ.' : 'Запази часа в календара си, там е и връзката за отказ.';
      root.querySelector('.cta').href = download;
      root.querySelector('a.line').href = hash;
      root.querySelector('button').onclick = restart;
      chip.textContent = 'Виж резервацията си';
      say(`Часът е запазен. ${lead.textContent}, ${when.textContent}`);
      show();
    }

    function askCancel() {
      if (!location.hash.startsWith('#cancel=') || pending) return false;
      ++serial;   // a calendar that is still loading must not replace this question
      const [barberId, id, token] = location.hash.slice(8).split('.');
      const mine = last && last.cancel.id === id ? last : null;
      root.innerHTML = `<div class="done"><h3>Да откажем ли часа?</h3><p class="lead"></p>
        <div class="actions"><button type="button" class="cta">Да, откажи часа</button><button type="button" class="line">Назад</button></div></div>`;
      root.querySelector('p').textContent = mine ? `${what(mine)}, ${pretty(mine.date)}, ${mine.time}` : 'Часът ще се освободи веднага за някой друг.';
      const [yes, back] = root.querySelectorAll('button');
      back.onclick = () => {
        if (!mine) { restart(); return; }
        history.replaceState(null, '', '#booking');
        confirmed(mine);
      };
      yes.onclick = async () => {
        if (pending) return;
        pending = root.inert = true;
        yes.textContent = 'Отказваме часа…';
        const result = await api.cancel({ barber: barberId, id, token }).catch(() => ({ code: 'network' }));
        pending = root.inert = false;
        if (result.ok || ['notfound', 'invalid'].includes(result.code)) {
          last = data = null;
          chip.textContent = 'Виж свободните часове';
          history.replaceState(null, '', '#booking');
          message(result.ok ? 'Часът е отказан.' : 'Невалидна връзка или вече отказан час.');
        } else {
          message('Не успяхме да потвърдим отказа.', askCancel);
        }
        show();
      };
      show();
      return true;
    }

    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href="#booking"]');
      if (!a || pending) return;
      const { bookService, bookBarber, bookNote } = a.dataset;
      if (a === chip && !last && first) {
        // the hero's free slot: everything is chosen, so a phone goes straight to name and phone
        open({ service: config.services[0].id, barber: 'any', slot: first }).then(() => { if (time && small()) setTimeout(toCard); });
      } else if (bookBarber) {
        e.preventDefault();
        openWith(bookBarber);
      } else if (bookService) {
        open({ service: bookService, note: bookNote });
      }
    });
    addEventListener('hashchange', (e) => {
      if (askCancel() || pending || !e.oldURL.includes('#cancel=')) return;
      if (last) confirmed(last); else load();
    });
    if (!askCancel()) load();
  },
};
