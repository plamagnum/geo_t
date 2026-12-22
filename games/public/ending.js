// Підсумок гри, спільний для всіх рушіїв: результат, оцінка, розбір рішень, рекорди школи.
export function ending({ current, el, api, back, again, score, note, answers }) {
  const box = el('section.card.finale', {},
    el('p.score', {}, score),
    current.mark !== undefined && current.mark !== null && el('p', {}, 'Оцінка за спробу: ', el('b.mark', {}, String(current.mark))),
    note && el('p.muted', {}, note),
    el('div.row', {},
      !current.assigned && el('button.btn.btn-primary', { type: 'button', onclick: again }, '↻ Зіграти ще раз'),
      el('a.btn', { href: back() }, current.assigned ? 'До завдань' : 'До ігор')));
  const review = el('section.card.review', {}, el('h2', {}, 'Ваші рішення'), answers.length ? el('ol', {}, answers.map((a) => el(`li.${a.right ? 'right' : 'wrong'}`, {},
    el('p', {}, el('b', {}, a.question)),
    el('p', {}, a.right ? '✓ ' : '✗ ', a.picked),
    !a.right && el('p', {}, 'Правильно: ', el('b', {}, a.correct)),
    el('p.muted', {}, a.why)))) : el('p.muted', {}, 'Жодного рішення не було.'));
  const records = el('section.card.records', { hidden: true });
  api(`games/${current.game.key}/records`).then(({ rows }) => {
    if (!rows.length) return;
    records.hidden = false;
    records.append(el('h2', {}, 'Найкращі результати'), el('ol', {}, rows.map((r) => el(r.me ? 'li.me' : 'li', {}, `${r.name}${r.grade ? `, ${r.grade}${r.classLetter ? `-${r.classLetter}` : ''}` : ''} — ${r.percent}%`))));
  }).catch(() => {});
  return [box, review, records];
}
