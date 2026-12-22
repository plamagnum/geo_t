const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { evaluate, render } = require('../src/expr');
const quest = require('../src/engines/quest');
const { games, errors } = require('../src/registry');

const rng = (seed) => () => {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test('вирази: арифметика, порівняння, логіка', () => {
  const vars = { a: 10, b: { c: 3 }, has: { rope: true }, name: 'Етна' };
  assert.equal(evaluate('a - 2000 / 100 * 0.6', vars), -2);
  assert.equal(evaluate('(a + b.c) * 2', vars), 26);
  assert.equal(evaluate('0.1 + 0.2', vars), 0.3);
  assert.equal(evaluate('has.rope and a >= 10', vars), true);
  assert.equal(evaluate('not has.rope or a < 5', vars), false);
  assert.equal(evaluate("name == 'Етна'", vars), true);
  assert.equal(evaluate('round(max(a, 2) / 4)', vars), 3);
  assert.equal(render('було {{a}}, стало {{a - 12.5}} °C', vars), 'було 10, стало −2,5 °C');
});

test('вирази не дають дістатися до коду', () => {
  for (const bad of ['constructor', 'a.constructor', 'process', 'a.b', 'a; b', 'a = 1', 'constructor(1)', '`x`', 'a[0]', '(a', 'a a', '']) {
    assert.throws(() => evaluate(bad, { a: 1 }), undefined, bad);
  }
});

const DEMO = {
  start: 'a',
  meters: [{ key: 'hp', label: 'Сили', start: 50, empty: 'dead' }],
  items: { rope: { name: 'Мотузка' } },
  vars: { n: [2, 4], double: '=n * 2' },
  scenes: {
    a: { title: 'А', text: 'Число {{n}}', question: 'Удвічі більше?', why: '{{n}} × 2', choices: [
      { text: '{{double}}', right: true, to: 'b', effects: { add: 'rope' } },
      { text: '{{n}}', to: 'b', effects: { hp: -30 } },
    ] },
    b: { title: 'Б', text: 'Далі', enter: [{ if: 'not has.rope', effects: { hp: -20 }, note: 'Без мотузки' }], choices: [
      { text: 'Мотузкою', if: 'has.rope', locked: 'Немає мотузки', to: [{ if: 'right == 1', to: 'win' }, { to: 'dead' }] },
      { text: 'Назад', to: 'a' },
    ] },
    win: { title: 'Перемога', text: 'Ура', ending: 'win' },
    dead: { title: 'Кінець', text: 'Ой', ending: 'lose' },
  },
};

test('рушій: правильний шлях, умова, результат', () => {
  assert.deepEqual(quest.validate(DEMO), []);
  let s = quest.create(DEMO, { random: rng(1) });
  const before = structuredClone(s);
  const v = quest.view(DEMO, s);
  assert.equal(v.progress.total, 1);
  assert.ok(!JSON.stringify(v).includes('"right":true'), 'правильний варіант не надсилається');
  assert.deepEqual(Object.keys(v.scene.choices[0]).sort(), ['id', 'locked', 'text']);
  s = quest.act(DEMO, s, { choice: 0 });
  assert.equal(before.scene, 'a');
  assert.deepEqual(s.items, ['rope']);
  assert.equal(quest.view(DEMO, s).last.right, true);
  s = quest.act(DEMO, s, { choice: 0 });
  assert.equal(s.done, true);
  assert.deepEqual([quest.result(DEMO, s).percent, quest.result(DEMO, s).kind], [100, 'win']);
  assert.throws(() => quest.act(DEMO, s, { choice: 0 }), /закінчено/);
});

test('рушій: помилка, закінчення запасу в enter, недоступний і неіснуючий варіант', () => {
  let s = quest.create(DEMO, { random: rng(2) });
  for (const bad of [undefined, null, {}, { choice: 9 }, { choice: -1 }, { choice: '0' }, { choice: 0.5 }]) assert.throws(() => quest.act(DEMO, s, bad), /Немає такого/);
  s = quest.act(DEMO, s, { choice: 1 }); // −30, а в сцені Б ще −20
  assert.equal(s.scene, 'dead');
  assert.deepEqual(quest.result(DEMO, s), { ...quest.result(DEMO, s), percent: 0, right: 0, total: 1, kind: 'lose' });
  assert.deepEqual(quest.view(DEMO, s).last.notes, ['Без мотузки']);

  const free = structuredClone(DEMO);
  free.scenes.b.enter = [];
  let t = quest.act(free, quest.create(free, { random: rng(3) }), { choice: 1 });
  assert.equal(quest.view(free, t).scene.choices[0].locked, 'Немає мотузки');
  assert.throws(() => quest.act(free, t, { choice: 0 }), /недоступний/);
  // Повернутися й «перевідповісти» можна, але зараховано першу відповідь.
  t = quest.act(free, t, { choice: 1 });
  t = quest.act(free, t, { choice: 0 });
  assert.equal(t.answers.length, 1);
  assert.equal(t.answers[0].right, false);
});

test('перевірка даних знаходить типові помилки автора', () => {
  const broken = (change) => { const q = structuredClone(DEMO); change(q); return quest.validate(q).join('\n'); };
  assert.match(broken((q) => { q.scenes.a.choices[0].to = 'x'; }), /немає сцени «x»/);
  assert.match(broken((q) => { q.scenes.a.choices[1].right = true; }), /рівно один, а їх 2/);
  assert.match(broken((q) => { delete q.scenes.a.why; }), /немає пояснення/);
  assert.match(broken((q) => { q.scenes.a.choices[0].effects.add = 'sword'; }), /невідома річ/);
  assert.match(broken((q) => { q.scenes.a.choices[1].effects = { mana: 1 }; }), /невідомий запас/);
  assert.match(broken((q) => { q.scenes.lost = { title: 'x', text: 'x', ending: 'win' }; }), /не веде жоден вибір/);
  assert.match(broken((q) => { q.scenes.b.choices.pop(); }), /застрягти/);
  assert.match(broken((q) => { q.scenes.b.choices[0].to.pop(); }), /без умови/);
});

test('бібліотека: усі ігри завантажилися, малюнки на місці', () => {
  assert.deepEqual(errors, []);
  assert.ok(games.has('volcano') && games.has('kepler9'));
});

// Кожен квест проходимо сотні разів випадково й усіма правильними відповідями.
for (const game of [...games.values()].filter((g) => g.engine.key === 'quest')) {
  const q = game.data;
  const play = (seed, pick) => {
    const random = rng(seed);
    let s = quest.create(q, { random });
    const seen = [];
    while (!s.done) {
      assert.ok(s.step < 200, 'квест не закінчується');
      const v = quest.view(q, s);
      seen.push(v);
      const open = v.scene.choices.filter((c) => !c.locked).map((c) => c.id);
      assert.ok(open.length, `${s.scene}: немає доступних варіантів`);
      const texts = v.scene.choices.map((c) => c.text);
      assert.equal(new Set(texts).size, texts.length, `${s.scene}: однакові варіанти ${texts}`);
      s = quest.act(q, s, { choice: pick(q.scenes[s.scene], open, random) }, { random });
    }
    seen.push(quest.view(q, s));
    return { state: s, seen, result: quest.result(q, s) };
  };

  test(`${game.key}: усі правильні рішення — перемога на 100 %`, () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const { result } = play(seed, (scene, open, random) => (scene.question ? scene.choices.findIndex((c) => c.right) : open[Math.floor(random() * open.length)]));
      assert.deepEqual([result.percent, result.kind], [100, 'win'], `зерно ${seed}`);
    }
  });

  test(`${game.key}: випадкові проходження — без порожніх підстановок і зниклих малюнків`, () => {
    const scenes = new Set();
    for (let seed = 1; seed <= 600; seed += 1) {
      const { seen, state } = play(seed, (scene, open, random) => {
        const right = scene.choices.findIndex((c) => c.right);
        return right >= 0 && random() < 0.55 ? right : open[Math.floor(random() * open.length)];
      });
      scenes.add(state.scene);
      for (const v of seen) {
        const text = JSON.stringify(v);
        assert.ok(!/\{\{|undefined|NaN|\[object/.test(text), `${v.scene.id}: ${text}`);
        scenes.add(v.scene.id);
        for (const src of [v.scene.image?.src, v.track?.image].filter(Boolean)) assert.ok(fs.existsSync(path.join(game.dir, src)), `немає ${src}`);
      }
    }
    const missed = Object.keys(q.scenes).filter((id) => !scenes.has(id));
    assert.deepEqual(missed, [], 'ці сцени недосяжні');
  });
}
