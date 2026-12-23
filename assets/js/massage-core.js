/*
 * What the page says about each massage, and which one suits a tight spot. Names, minutes and prices live in config.js;
 * tests/massage.test.mjs checks that the two files agree.
 */
var MASSAGES = {
  back: { text: 'Половин час само там, където държиш стреса.', alt: 'Масаж на кръста с ръце, гледан отгоре' },
  feet: { text: 'След цял ден прав. Обувките остават на входа.', alt: 'Масаж на ходило' },
  head: { text: 'Слепоочия, скалп и челюст. Без масло в косата.', alt: 'Масаж на главата' },
  relax: { text: 'Дълги бавни движения с топло масло, от врата до петите.', alt: 'Масаж на раменете до голям прозорец' },
  deep: { text: 'По-силен натиск, бавно, мускул по мускул. Казваш докъде.', alt: 'Мъж на масаж, ръце върху раменете му' },
  stones: { text: 'Базалтови камъни, затоплени до 50 °C, и ръце между тях.', alt: 'Топли камъни по гърба' },
  full: { text: 'Гръб, крака, ръце и накрая двайсет минути за главата.', alt: 'Жена на масаж на лицето в светла стая' },
};

// at: the point's place on the photo, in % of its width and height
var SPOTS = [
  { id: 'neck', name: 'Врат', photo: 'body', at: [67, 41], massage: 'back', why: 'Най-често е от екрана. Започваме от основата на черепа и слизаме към раменете.' },
  { id: 'shoulders', name: 'Рамене', photo: 'body', at: [58, 52], massage: 'deep', why: 'Стегнатото тук иска бавен и силен натиск. За половин час само ще го раздразним.' },
  { id: 'low', name: 'Кръст', photo: 'body', at: [28, 43], massage: 'stones', why: 'Топлината отпуска, преди ръцете да започнат. Затова камъните са първи.' },
  { id: 'legs', name: 'Крака', photo: 'legs', at: [39, 47], massage: 'feet', why: 'Натискаме от петата към коляното. След това стъпваш по-леко.' },
  { id: 'all', name: 'Навсякъде', photo: 'body', at: null, massage: 'full', why: 'Тогава не избирай място. Минаваме през цялото тяло и свършваме с главата.' },
];

function massagesFor(minutes, services) { return services.filter(function (s) { return s.minutes === minutes; }); }

if (typeof module !== 'undefined' && module.exports) module.exports = { MASSAGES: MASSAGES, SPOTS: SPOTS, massagesFor: massagesFor };
