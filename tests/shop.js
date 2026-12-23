/*
 * Test fixture: a made-up shop. The tests read this file, so changing assets/js/config.js never breaks them.
 * One file, read by the website (demo mode, barbers, hours) and copied to the top of the
 * Google Apps Script (apps-script/Code.gs). Durations, hours and barbers are the truth for
 * bookings; prices and texts on the page live in index.html.
 *
 * Days are ISO weekdays: 1 = Monday … 7 = Sunday.
 */
var SHOP_CONFIG = {
  shopName: 'Студио',
  personLabel: 'Човек',   // what one team member is called in the calendar: Бръснар, Маникюрист, Майстор…
  tz: 'Europe/Sofia',
  address: 'ул. Абаджийска, Капана, Пловдив',
  // Public address of the site, e.g. 'https://shop.example/'. Used for the cancel link in invites.
  siteUrl: '',
  // Optional: this address gets an email for every new booking.
  ownerEmail: '',

  slotStep: 15,          // minutes between possible start times
  leadMinutes: 120,      // earliest booking: two hours from now
  horizonDays: 21,       // latest booking: three weeks ahead
  maxFuturePerPhone: 2,  // upcoming bookings one phone number may hold

  hours: {
    1: ['09:00', '20:00'],
    2: ['09:00', '20:00'],
    3: ['09:00', '20:00'],
    4: ['09:00', '20:00'],
    5: ['09:00', '20:00'],
    6: ['09:00', '17:00'],
    7: null,
  },

  // color: Google Calendar event colour id ('1'–'11').
  services: [
    { id: 'cut', name: 'Подстригване', minutes: 40, price: 18, color: '9' },
    { id: 'fade', name: 'Скин фейд', minutes: 45, price: 20, color: '7' },
    { id: 'cutbeard', name: 'Подстригване + брада', minutes: 60, price: 28, color: '10' },
    { id: 'beard', name: 'Брада с гореща кърпа', minutes: 25, price: 12, color: '5' },
    { id: 'shave', name: 'Класическо бръснене', minutes: 35, price: 16, color: '6' },
    { id: 'buzz', name: 'Машинка на едно', minutes: 20, price: 10, color: '8' },
    { id: 'kids', name: 'Детско (до 12 г.)', minutes: 30, price: 12, color: '2' },
    { id: 'fatherson', name: 'Баща и син', minutes: 70, price: 28, color: '3' },
  ],

  // calendarId: leave '' and setup() creates a calendar per barber; or paste an id, or 'primary'.
  barbers: [
    { id: 'ivo', name: 'Иво', role: 'фейдове и текстура', days: [2, 3, 4, 5, 6], calendarId: '' },
    { id: 'martin', name: 'Мартин', role: 'класика и брада', days: [1, 2, 3, 4, 5], calendarId: '' },
    { id: 'desi', name: 'Деси', role: 'ножица, по-дълга коса, деца', days: [3, 4, 5, 6], calendarId: '' },
  ],
};

if (typeof module !== 'undefined' && module.exports) module.exports = SHOP_CONFIG;
