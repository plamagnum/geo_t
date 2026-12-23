// Рушії ігор. Новий рушій — файл тут і його екран у public/engines/<ключ>.js.
//
//  key      — ключ (поле engine у game.json);
//  file     — файл з даними гри в її теці;
//  graded   — чи рахує результат сервер (лише такі ігри можна видати як завдання з оцінкою);
//  create(data, { random })             → стан нової гри;
//  act(data, стан, дія, { random })     → новий стан (помилка з полем status — відповідь учню);
//  view(data, стан)                     → те, що можна показати учню (без відповідей);
//  result(data, стан)                   → { percent, right, total, ending, kind, answers };
//  validate(data)                       → список помилок у даних гри;
//  images(data)                         → { 'назва.svg': текст } — малюнки, які рушій будує сам (необов'язково).
// Рушій duel — на двох: його функції приймають ще й сторону, а партії веде matches.js.
// Стан має поля done (гру закінчено) і step (номер ходу).
const engines = [require('./quest'), require('./cannon'), require('./terminal'), require('./duel'), require('./page')];
module.exports = Object.fromEntries(engines.map((e) => [e.key, e]));
