// HTML- і JS-рівні: сторінка учня запускається в справжньому Chromium (Playwright)
// тією самою обв'язкою, що й у браузері (public/web.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { LEVELS } = require('../src/levels');
const core = require('../public/core');
const web = require('../public/web');

const WEB = LEVELS.filter((l) => l.lang === 'html' || l.lang === 'js');
const byId = Object.fromEntries(LEVELS.map((l) => [l.id, l]));

let browser;
test.before(async () => {
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
test.after(async () => {
  await browser?.close();
});

// Як у грі: iframe-пісочниця з srcdoc, результат приходить через postMessage.
let page;
async function run(level, fragments, options = {}) {
  if (!page) page = await browser.newPage();
  const html = web.buildPage(level, fragments, { runId: 't', ...options });
  return page.evaluate((doc) => new Promise((resolve, reject) => {
    document.body.innerHTML = '';
    const frame = document.createElement('iframe');
    frame.sandbox = 'allow-scripts';
    const timer = setTimeout(() => reject(new Error('сторінка не відповіла')), 5000);
    window.onmessage = (e) => {
      if (e.source !== frame.contentWindow || !e.data || e.data.__codelab !== 't') return;
      clearTimeout(timer);
      resolve(e.data.result);
    };
    frame.srcdoc = doc;
    document.body.appendChild(frame);
  }), html);
}

const passes = (r) => r.errors.length === 0 && r.checks.length > 0 && r.checks.every((c) => c.ok);
const explain = (r) => JSON.stringify({ errors: r.errors, checks: r.checks });

test('опис HTML- і JS-рівнів', () => {
  assert.equal(LEVELS.filter((l) => l.lang === 'html').length, 10);
  assert.equal(LEVELS.filter((l) => l.lang === 'js').length, 5);
  WEB.forEach((l) => {
    assert.equal(l.solution.length, core.blanksIn(l.code), `${l.id}: розв'язок`);
    assert.ok(l.checks.length, `${l.id}: перевірки`);
    assert.equal(core.fragmentError(l, l.solution), null, `${l.id}: правила`);
    if (l.lang === 'js') assert.ok(l.page, `${l.id}: сторінка`);
  });
});

test('розв\'язки HTML- і JS-рівнів проходять перевірки', async () => {
  for (const level of WEB) {
    const r = await run(level, level.solution);
    assert.ok(passes(r), `${level.id}: ${explain(r)}`);
    assert.equal(r.title, level.pageTitle);
  }
});

test('інші правильні варіанти теж зараховуються', async () => {
  const alt = {
    'html-strong': ['<b>Говерла</b>'],
    'html-link': ['href="https://uk.wikipedia.org/"'],
    'html-css-color': ['color: #0000ff'],
    'html-css-class': ['p.tip'],
    'js-text': ['innerText'],
    'js-sum': ['adults * price + kids * price'],
    'js-if': ['20 < t'],
    'js-push': ['cities.push("Львів")'],
  };
  for (const [id, fragments] of Object.entries(alt)) {
    assert.equal(core.fragmentError(byId[id], fragments), null, id);
    const r = await run(byId[id], fragments);
    assert.ok(passes(r), `${id}: ${explain(r)}`);
  }
});

test('помилки учня не зараховуються', async () => {
  const wrong = {
    'html-heading': ['h2'],
    'html-strong': ['Говерла'],
    'html-link': ['href="uk.wikipedia.org"'],
    'html-image': ['Гора Говерла', '300px'],
    'html-list': ['ol', '<li>Ліхтарик</li>'],
    'html-table': ['<td>Піп Іван 2028</td>'],
    'html-form': ['Ваше ім\'я', 'email'],
    'html-css-color': ['background: blue;'],
    'html-css-class': ['p'],
    'html-anchor': ['route'],
    'js-text': ['text'],
    'js-sum': ['adults + kids * price'],
    'js-if': ['t >= 20'],
    'js-click': ['onclick'],
  };
  for (const [id, fragments] of Object.entries(wrong)) {
    const r = await run(byId[id], fragments);
    assert.ok(!passes(r), `${id} не мав пройти`);
  }
  // Помилка JavaScript: назва, текст і номер рядка в програмі учня.
  const r = await run(byId['js-push'], ['cities.append("Львів")']);
  assert.equal(r.errors[0].name, 'TypeError');
  assert.match(r.errors[0].message, /append/);
  assert.equal(r.errors[0].line, 3);
  assert.equal(r.checks.length, 0);
  const s = await run(byId['js-if'], ['t > 20)']);
  assert.equal(s.errors[0].name, 'SyntaxError');
});

test('правила фрагментів HTML і JS', () => {
  assert.match(core.fragmentError(byId['html-strong'], ['<script>alert(1)</script>']), /скрипти/);
  assert.match(core.fragmentError(byId['js-sum'], ['250']), /вираз/);
  assert.match(core.fragmentError(byId['js-sum'], ['(2 + 3) * 50']), /вираз/);
  assert.match(core.fragmentError(byId['js-push'], ['while (true) {}']), /Цикл/);
});

test('показ до запуску: без помилок і без розв\'язку', async () => {
  for (const level of WEB) {
    const r = await run(level, null, { preview: true });
    assert.deepEqual(r.errors, [], level.id);
    assert.deepEqual(r.checks, [], level.id);
  }
});

test('консоль, змінні й захист від нескінченного циклу', async () => {
  const level = {
    lang: 'js', id: 't', page: '<p id="out"></p>', watch: ['n', 'word'],
    code: 'let n = 0;\nconst word = "так";\nconsole.log("старт", 1, [2]);\nfor (let i = 0; i < ___; i++) { n++; }',
    checks: [{ expr: 'n === 3 && logs[0] === "старт 1 [2]"' }],
  };
  const ok = await run(level, ['3']);
  assert.ok(passes(ok), explain(ok));
  assert.deepEqual(ok.vars, { n: '3', word: '"так"' });
  const loop = await run(level, ['Infinity']);
  assert.equal(loop.errors[0].name, 'RangeError');
  assert.match(loop.errors[0].message, /нескінченний/);
});
