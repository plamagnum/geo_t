// Рівні майстерні: розв'язки проходять перевірки, типові помилки — ні.
// Python запускається тим самим Pyodide і тією самою обв'язкою, що й у браузері.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { LEVELS: ALL, COURSES, blanksIn } = require('../src/levels');

const LEVELS = ALL.filter((l) => l.lang === 'python');
const core = require('../public/core');

let runLevel = null;
async function python() {
  if (runLevel) return runLevel;
  const { loadPyodide } = await import('pyodide');
  const py = await loadPyodide();
  py.runPython(fs.readFileSync(path.join(__dirname, '../public/harness.py'), 'utf8'));
  const fn = py.globals.get('run_level');
  runLevel = (level, fragments, codeOverride) => {
    const code = codeOverride ?? core.fillBlanks(level.code, fragments);
    return JSON.parse(fn(code, JSON.stringify(level.watch || []), JSON.stringify((level.checks || []).map((c) => c.expr))));
  };
  return runLevel;
}

function passes(result) {
  return !result.error && result.checks.length > 0 && result.checks.every((c) => c.ok);
}

test('опис рівнів: унікальні id, пропуски збігаються з розв\'язком', () => {
  assert.equal(LEVELS.length, 11);
  const courses = new Set(COURSES.map((c) => c.key));
  ALL.forEach((l) => assert.ok(courses.has(l.lang), `${l.id}: курс ${l.lang}`));
  const ids = new Set();
  ALL.forEach((l) => {
    assert.ok(!ids.has(l.id), `повтор id ${l.id}`);
    ids.add(l.id);
  });
  LEVELS.forEach((l) => {
    assert.ok(blanksIn(l.code) >= 1, `${l.id}: немає пропусків`);
    assert.equal(l.solution.length, blanksIn(l.code), `${l.id}: розв'язок`);
    assert.ok(l.checks.length, `${l.id}: немає перевірок`);
    assert.equal(core.fragmentError(l, l.solution), null, `${l.id}: правила require/forbid`);
    l.watch.forEach((w) => assert.match(w, /^[A-Za-z_]\w*$/));
  });
});

test('розв\'язки всіх рівнів проходять перевірки', async () => {
  const run = await python();
  for (const level of LEVELS) {
    const r = run(level, level.solution);
    assert.ok(passes(r), `${level.id}: ${r.error || JSON.stringify(r.checks)}`);
    assert.ok(r.steps.length >= 2, `${level.id}: кроки для сцени`);
  }
});

test('інші правильні варіанти теж зараховуються', async () => {
  const run = await python();
  const alt = {
    'train-append': ['train += ["ресторан"]'],
    'train-del': ['train[-3]'],
    'route-index': ['-1'],
    'boxes-slice': ['2:8:2'],
    'grid-treasure': ['-1', '-1'],
    'count-def': ['k += 1'],
    'train-insert': ['train[1:1] = ["пошта"]'],
    'train-pop': ['train.pop(-1)'],
    'sort-heights': ['heights.sort(); heights.reverse()'],
    'range-len': ['0, len(train)'],
    'in-gate': ['passengers.count(name) > 0'],
  };
  for (const level of LEVELS) {
    const fragments = alt[level.id];
    if (!fragments) continue;
    assert.equal(core.fragmentError(level, fragments), null, level.id);
    assert.ok(passes(run(level, fragments)), level.id);
  }
});

test('помилки учня не зараховуються', async () => {
  const run = await python();
  const wrong = {
    'train-append': ['train.append("Ресторан")'],
    'train-del': ['train[3]'],
    'route-index': ['4'],
    'boxes-slice': ['3:7:2'],
    'grid-treasure': ['3', '2'],
    'count-def': ['k = 1'],
    'train-insert': ['train.insert(2, "пошта")'],
    'train-pop': ['train[-1]'],
    'sort-heights': ['heights.sort()'],
    'range-len': ['len(train) - 1'],
    'in-gate': ['name in queue'],
  };
  for (const level of LEVELS) {
    assert.ok(wrong[level.id], `${level.id}: немає хибної відповіді в тесті`);
    const r = run(level, wrong[level.id]);
    assert.ok(!passes(r), `${level.id} не мав пройти`);
  }
  // Індекс за межами — помилка Python з поясненням.
  const route = LEVELS.find((l) => l.id === 'route-index');
  const r = run(route, ['4']);
  assert.equal(r.errorName, 'IndexError');
  assert.match(r.error, /main\.py/);
});

test('правила фрагментів: заборони й обов\'язкові частини', () => {
  const byId = Object.fromEntries(LEVELS.map((l) => [l.id, l]));
  assert.match(core.fragmentError(byId['train-append'], ['train = ["локомотив"]']), /заново/);
  assert.match(core.fragmentError(byId['boxes-slice'], ['[3, 5, 7]'.slice(1, -1)]), /зріз/);
  assert.match(core.fragmentError(byId['count-def'], ['k = len(items)']), /len/);
  assert.match(core.fragmentError(byId['range-len'], ['5']), /len\(\)/);
  assert.match(core.fragmentError(byId['sort-heights'], ['heights[:] = [165, 158, 152, 148, 140]']), /числа/);
  assert.match(core.fragmentError(byId['grid-treasure'], ['2']), /Заповніть/);
  assert.match(core.fragmentError(byId['grid-treasure'], ['2', ' ']), /Пропуск 2/);
});

test('кроки показують, як змінювалися змінні', async () => {
  const run = await python();
  const level = LEVELS.find((l) => l.id === 'count-def');
  const r = run(level, level.solution);
  const ks = r.steps.map((s) => s.vars.k).filter((k) => typeof k === 'number');
  assert.deepEqual([...new Set(ks)], [0, 1, 2, 3, 4, 5]);
  assert.equal(r.steps.at(-1).vars.total, 5);
  assert.match(r.stdout, /Пасажирів: 5/);
  const train = LEVELS.find((l) => l.id === 'train-append');
  const t = run(train, train.solution);
  assert.equal(t.steps[0].vars.train, undefined);
  assert.equal(t.steps.at(-1).vars.train.length, 5);
  assert.equal(t.steps.at(-1).text.train, "['локомотив', 'вугілля', 'пасажири', 'пошта', 'ресторан']");
});

test('сцена до запуску: програма-прев\'ю працює без помилок і нічого не розв\'язує', async () => {
  const run = await python();
  for (const level of LEVELS) {
    const r = run(level, null, core.previewCode(level));
    assert.equal(r.error, null, `${level.id}: ${r.error}`);
    assert.ok(Object.keys(r.steps.at(-1).vars).length > 0, `${level.id}: є що показати`);
    assert.ok(!passes(r), `${level.id}: прев'ю не має проходити`);
  }
});

test('зірки за кількість спроб', () => {
  assert.equal(core.starsFor(1), 3);
  assert.equal(core.starsFor(3), 2);
  assert.equal(core.starsFor(4), 1);
});
