/*
 * Затишие · settings for the page and the Google script (apps-script/Code.gs). Made-up studio.
 * Days are ISO weekdays: 1 = Monday … 7 = Sunday.
 */
var SHOP_CONFIG = {
  shopName: 'Затишие',
  personLabel: 'При кого',
  tz: 'Europe/Sofia',
  address: 'Центърът, Пловдив',
  siteUrl: 'https://antonioburgov.github.io/zatishie-spa/',
  ownerEmail: '',            // never fill this in here: the file is public. Set it only in the private Code.gs

  slotStep: 15,
  leadMinutes: 120,
  horizonDays: 21,
  maxFuturePerPhone: 2,

  hours: { 1: ['10:00', '20:00'], 2: ['10:00', '20:00'], 3: ['10:00', '20:00'], 4: ['10:00', '20:00'], 5: ['10:00', '20:00'], 6: ['10:00', '18:00'], 7: null },

  // The first service is the one behind "first free slot"
  services: [
    { id: 'relax', name: 'Релаксиращ масаж', minutes: 60, price: 46, color: '2' },
    { id: 'deep', name: 'Дълбокотъканен масаж', minutes: 60, price: 52, color: '10' },
    { id: 'back', name: 'Гръб, врат и рамене', minutes: 30, price: 28, color: '7' },
    { id: 'feet', name: 'Ходила и прасци', minutes: 30, price: 26, color: '5' },
    { id: 'head', name: 'Глава и лице', minutes: 30, price: 26, color: '6' },
    { id: 'stones', name: 'Топли камъни', minutes: 90, price: 74, color: '8' },
    { id: 'full', name: 'Цяло тяло и глава', minutes: 90, price: 68, color: '9' },
  ],

  barbers: [
    { id: 'nevena', name: 'Невена', role: 'релаксиращ масаж и ходила', days: [1, 2, 3, 4, 5], calendarId: '' },
    { id: 'kalin', name: 'Калин', role: 'дълбокотъканен масаж', days: [2, 3, 4, 5, 6], calendarId: '' },
    { id: 'teodora', name: 'Теодора', role: 'топли камъни, глава и лице', days: [1, 3, 4, 5, 6], calendarId: '' },
  ],
};

if (typeof module !== 'undefined' && module.exports) module.exports = SHOP_CONFIG;
