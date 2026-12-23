'use strict';
/* Затишие · everything except the calendar: the header film, massages by time, the tight spots, prices, team, voucher, header. */
{
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const cfg = SHOP_CONFIG;
  const service = (id) => cfg.services.find((s) => s.id === id);

  // The film: intro.mp4 walks in through the door once, loop.mp4 then repeats the last seconds there and back
  const film = $('.film');
  const intro = $('#intro');
  const loop = $('#loop');
  const saving = navigator.connection && navigator.connection.saveData;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || saving) {
    film.querySelector('img').src = 'assets/img/hero-end.webp';
  } else {
    let now = intro;       // the part that is on screen
    let seen = true;
    const run = () => { if (seen) now.play().catch(() => {}); else now.pause(); };
    intro.src = 'assets/video/intro.mp4';
    loop.src = 'assets/video/loop.mp4';
    intro.addEventListener('playing', () => film.classList.add('on'), { once: true });
    intro.addEventListener('ended', () => {
      now = loop;
      loop.addEventListener('playing', () => film.classList.add('looping'), { once: true });
      run();
    });
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }).observe(film);
  }

  // Massages by the time you have
  const cards = $('#cards');
  const showTime = (min) => {
    $$('.clock button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.min) === min)));
    const list = massagesFor(min, cfg.services);
    cards.dataset.count = list.length;
    cards.innerHTML = list.map((s, i) => `
      <a href="#booking" data-book-service="${s.id}" style="--i:${i}">
        <figure><img data-pic="${s.id}" src="assets/img/m-${s.id}.webp" width="900" height="1100" alt="${MASSAGES[s.id].alt}"></figure>
        <h3>${s.name}</h3><p>${MASSAGES[s.id].text}</p><span class="go"><b>${s.price} €</b><u>Избери час</u></span></a>`).join('');
  };
  $('.clock').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && b.getAttribute('aria-pressed') !== 'true') showTime(Number(b.dataset.min)); });
  showTime(60);

  // Tight spots: the same five places as buttons and as points on the photo
  const [bodyImg, legsImg] = $$('.body img');
  $('#spots').innerHTML = SPOTS.map((s) => `<button type="button" data-spot="${s.id}">${s.name}</button>`).join('');
  $('#points').innerHTML = SPOTS.filter((s) => s.at).map((s) => `<button type="button" data-spot="${s.id}" data-photo="${s.photo}" style="left:${s.at[0]}%;top:${s.at[1]}%" aria-label="${s.name}"></button>`).join('');
  const showSpot = (id) => {
    const spot = SPOTS.find((s) => s.id === id);
    const s = service(spot.massage);
    $$('[data-spot]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.spot === id || (id === 'all' && b.dataset.photo === 'body'))));
    $$('#points button').forEach((b) => { b.hidden = b.dataset.photo !== spot.photo; });
    const legs = spot.photo === 'legs';
    legsImg.classList.toggle('on', legs);
    legsImg.setAttribute('aria-hidden', String(!legs));
    bodyImg.setAttribute('aria-hidden', String(legs));
    $('#advice .why').textContent = spot.why;
    $('#advice h3').textContent = s.name;
    $('#advice .fact').textContent = `${s.minutes} минути · ${s.price} €`;
    $('#advice .cta').dataset.bookService = s.id;
  };
  $('.spot').addEventListener('click', (e) => { const b = e.target.closest('[data-spot]'); if (b) showSpot(b.dataset.spot); });
  showSpot('shoulders');

  $('#board').innerHTML = [30, 60, 90].flatMap((m) => massagesFor(m, cfg.services)).map((s) =>
    `<a href="#booking" data-book-service="${s.id}"><b>${s.name}</b><span>${s.minutes} мин</span><strong>${s.price} €</strong></a>`).join('');

  $('#people').innerHTML = cfg.barbers.map((b) => `
    <a href="#booking" data-book-barber="${b.id}" aria-haspopup="dialog">
      <figure><img loading="lazy" src="assets/img/person-${b.id}.webp" width="800" height="898" alt="${b.name}, ${b.role}"></figure>
      <h3>${b.name}</h3><p>${b.role[0].toUpperCase() + b.role.slice(1)}</p><span class="go">Свободни часове</span></a>`).join('');

  // The gift card writes itself while you type. One stone for every half hour; the message is on the back, so writing it turns the card
  const card = $('.card');
  const what = $('#gift-what');
  const fields = { to: $('#gift-name'), from: $('#gift-from'), note: $('#gift-note') };
  what.innerHTML = cfg.services.map((s) => `<option value="${s.id}">${s.name}, ${s.minutes} мин</option>`).join('');
  const text = (f) => f.value.trim() || f.placeholder;
  // Handwriting shrinks until the words fit their side of the card
  const fit = (el, room) => {
    for (let k = 1; k >= 0.4; k -= 0.05) {
      el.style.setProperty('--fit', k);
      if (el.scrollWidth <= el.clientWidth && el.offsetHeight <= room()) break;
    }
  };
  const fitCard = () => {
    const inner = (el) => { const c = getComputedStyle(el); return el.clientHeight - parseFloat(c.paddingTop) - parseFloat(c.paddingBottom); };
    fit($('.card-for'), () => inner($('.front')) - $('.card-what').offsetHeight - 46);
    fit($('.card-note'), () => inner($('.back')) - $('.card-from').offsetHeight - 12);
  };
  const draw = () => {
    const s = service(what.value);
    $('.card-for b').textContent = text(fields.to);
    $('.card-note').textContent = text(fields.note);
    $('.card-from b').textContent = text(fields.from);
    $('.card-what').textContent = `${s.name}, ${s.minutes} минути`;
    $$('[data-stone]').forEach((p) => p.classList.toggle('on', Number(p.dataset.stone) * 30 <= s.minutes));
    fitCard();
    $('#gift-go').href = `mailto:zdravei@zatishie.example?subject=${encodeURIComponent('Ваучер за подарък')}&body=${encodeURIComponent(
      `За: ${text(fields.to)}\nОт: ${text(fields.from)}\nМасаж: ${s.name}, ${s.minutes} минути, ${s.price} €\nПожелание: ${text(fields.note)}`)}`;
  };
  const turn = (back) => {
    card.classList.toggle('turned', back);
    $('.card .front').setAttribute('aria-hidden', String(back));
    $('.card .back').setAttribute('aria-hidden', String(!back));
  };
  Object.values(fields).forEach((f) => { f.oninput = draw; });
  what.onchange = () => { draw(); turn(false); };
  fields.to.onfocus = what.onfocus = () => turn(false);
  fields.from.onfocus = fields.note.onfocus = () => turn(true);
  card.onclick = $('#card-turn').onclick = () => {
    turn(!card.classList.contains('turned'));
    $('#card-say').textContent = card.classList.contains('turned') ? `Гръб: ${text(fields.note)}` : `Лице: за ${text(fields.to)}`;
  };
  $('.looks').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    card.dataset.look = b.dataset.look;
    $$('.looks button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  };
  draw();
  document.fonts.load('30px "Marck Script"', 'Аа').then(fitCard);
  addEventListener('resize', fitCard);

  const DAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
  $('#hours').innerHTML = DAYS.map((day, i) => {
    const h = cfg.hours[i + 1];
    return `<div><dt>${day}</dt><dd>${h ? h.join(' – ') : 'почивен ден'}</dd></div>`;
  }).join('');

  // Phone menu
  const menu = $('#menu');
  const setMenu = (open) => {
    document.body.classList.toggle('menu-open', open);
    menu.setAttribute('aria-expanded', String(open));
    menu.textContent = open ? 'Затвори' : 'Меню';
  };
  menu.onclick = () => setMenu(menu.getAttribute('aria-expanded') !== 'true');
  $('#links').addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('menu-open')) { setMenu(false); menu.focus(); } });

  // Header: solid past the film, away while you scroll down, back when you scroll up. The phone bar shows between film and booking
  const header = $('header.top');
  const dock = $('.dock');
  let lastY = scrollY;
  const onScroll = () => {
    const y = scrollY;
    const heroEnd = $('#top').getBoundingClientRect().bottom;
    header.classList.toggle('solid', heroEnd <= header.offsetHeight);
    dock.classList.toggle('visible', heroEnd < 0 && $('#booking').getBoundingClientRect().top > innerHeight * 0.7);
    if (Math.abs(y - lastY) < 6) return;
    const busy = document.body.classList.contains('menu-open') || header.querySelector(':focus-visible');
    header.classList.toggle('away', y > lastY && y > 160 && !busy);
    lastY = y;
  };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  header.addEventListener('focusin', () => header.classList.remove('away'));

  BookingUI.mount();
}
