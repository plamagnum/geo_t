// «Термінал»: команди оболонки, перевірка відповідей, бали — на справжній справі.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const terminal = require('../src/engines/terminal');
const { execute, matches } = require('../src/engines/shell');
const { render } = require('../src/expr');
const { games, errors } = require('../src/registry');

const data = games.get('hacker')?.data;
const seeded = (seed) => { let a = seed + 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const tasks = data.chapters.flatMap((c) => c.tasks);
const now = (s) => tasks[s.task];
const cmd = (s, line) => terminal.act(data, s, { type: 'cmd', line });
const say = (s, value) => terminal.act(data, s, { type: 'answer', value });
const last = (s) => s.log.filter((l) => l.cmd !== undefined).at(-1);

// Команда чи відповідь, що розв'язує поточне завдання.
function solution(s) {
  const t = now(s);
  const answer = render([].concat(t.answer)[0], s.vars);
  if (t.kind === 'read') return { type: 'cmd', line: `cat ${answer}` };
  if (t.kind === 'cwd') return { type: 'cmd', line: `cd ${answer}` };
  if (t.kind === 'cp') return { type: 'cmd', line: `cp ${answer} ${t.target}` };
  if (t.kind === 'block') return { type: 'cmd', line: `block ${answer}` };
  if (t.kind === 'passwd') return { type: 'cmd', line: `passwd ${render(t.login, s.vars)} жовтий Трамвай їсть 7 хмар!` };
  if (t.kind === 'choice') return { type: 'answer', value: t.options.findIndex((o) => o.right) };
  return { type: 'answer', value: answer };
}
const upTo = (s, key) => { while (now(s).key !== key) s = terminal.act(data, s, solution(s)); return s; };

const env = { files: { '/home/a/b.txt': { text: 'два\nодин\nдва\nДВА', date: '2026-01-01' }, '/home/a/.h': { text: 'x', date: '' }, '/var/x y.log': { text: 'q', date: '' } }, cwd: '/home/a', home: '/home/a', user: 'a', date: 'd' };
const sh = (line, cwd) => execute(line, { ...env, cwd: cwd || env.cwd });

test('справу завантажено без помилок', () => {
  assert.deepEqual([...errors.values?.() ?? errors], []);
  assert.deepEqual(terminal.validate(data), []);
});

test('команди: файли, шляхи, ключі, ланцюжки', () => {
  const rows = {
    ls: ['b.txt'], 'ls -a': ['.h   b.txt'], pwd: ['/home/a'], 'cat b.txt | wc -l': ['4'], 'grep два b.txt': ['два', 'два'], 'grep -i два b.txt | wc -l': ['3'],
    'grep -c два b.txt': ['2'], 'grep -vn два b.txt': ['2:один', '4:ДВА'], 'sort b.txt | uniq -c': ['   1 ДВА', '   2 два', '   1 один'], 'head -n 1 b.txt': ['два'], 'tail -1 b.txt': ['ДВА'],
    'find / -name "*.txt"': ['/home/a/b.txt'], 'cat "/var/x y.log"': ['q'], 'cat *.txt | head -1': ['два'], 'grep нема b.txt | wc -l': ['0'], 'cat ../../var/x*': ['q'], whoami: ['a'],
  };
  for (const [line, out] of Object.entries(rows)) assert.deepEqual([line, sh(line).error, sh(line).out], [line, false, out]);
  assert.equal(sh('cd ..').cwd, '/home');
  assert.equal(sh('cd ../../../..').cwd, '/');
  assert.equal(sh('cd', '/var').cwd, '/home/a');
  assert.ok(matches('a.b.c', '*.b*c') && !matches('abc', '*b') && matches('x', '*') && !matches('aba', 'ab*ba'));
});

test('помилки в командах пояснюються, а не ламають гру', () => {
  const rows = { 'cat нема': /такого файла немає/, 'cat /home': /це тека/, 'cd b.txt': /це файл/, 'лс': /./, 'ды': /./, 'сфе b.txt': /розкладку.*cat/, 'сat b.txt': /розкладку.*cat/, 'rm b.txt': /не змінює докази/, 'cat "b': /не закрито лапки/, 'ls > x': /вимкнено/, 'ls; ls': /по одній/, '| ls': /порожня команда/, 'ls -z': /немає ключа/, 'grep': /що шукати/, 'constructor': /невідома/, '__proto__': /невідома/, 'cat __proto__': /немає/, 'head -n x b.txt': /число/, 'cat a | cat b | cat c | cat d | cat e | cat f | cat g': /задовгий/ };
  for (const [line, re] of Object.entries(rows)) { const r = sh(line); assert.ok(r.error, line); assert.match(r.out[0], re, line); assert.equal(r.cwd, env.cwd); }
});

test('кожна з випадкових справ розв’язна на 100 % і всі дані в ній узгоджені', () => {
  for (let seed = 0; seed < 150; seed += 1) {
    let s = terminal.create(data, { random: seeded(seed) });
    const v = s.vars;
    const run = (line) => execute(line, { files: s.files, cwd: '/srv/journal', home: data.home, user: 'x', date: '' }).out;
    assert.equal(run(`grep FAILED /var/log/auth.log | grep ${v.attacker} | wc -l`)[0], String(v.tries));
    const ok = run(`grep ${v.attacker} /var/log/auth.log | grep OK`);
    assert.ok(ok.length === 1 && ok[0].includes(`login=${v.victim} `) && ok[0].startsWith(`2026-03-${v.day} 0${v.hour}:`), ok.join());
    assert.deepEqual(run('find / -name "*.enc"'), [`${v.den}/note.enc`]);
    assert.equal(terminal.caesar(v.cipher, -v.shift), v.nick);
    assert.notEqual(v.bitsback, v.shift);
    const back = `backup/journal-03-${v.day - 1}-2300.csv`;
    assert.equal(run(`diff journal.csv ${back}`).filter((l) => l.startsWith('<')).length, 1);
    assert.deepEqual(run(`diff journal.csv backup/journal-03-${v.day}-0400.csv`), ['(файли однакові)']);
    assert.ok(run(`cat /var/mail/vchyteli/${v.mail.phish}.txt`).join().includes(v.fake));
    const lines = s.files['/var/log/auth.log'].text.split('\n');
    assert.deepEqual(lines, [...lines].sort());
    assert.ok(lines.at(-1) < render(data.date, v), 'журнал не з майбутнього');
    while (!s.done) { s = terminal.act(data, s, solution(s)); terminal.view(data, s); }
    const r = terminal.result(data, s);
    assert.deepEqual([r.percent, r.kind, r.right, r.answers.length], [100, 'win', r.total, tasks.length - 2]);
    assert.ok(r.answers.every((a) => a.right && !a.mistake));
  }
});

test('хибні варіанти справи впізнаються як типові помилки й ніколи не збігаються з правильною відповіддю', () => {
  for (let seed = 0; seed < 40; seed += 1) {
    const start = terminal.create(data, { random: seeded(seed) });
    for (const t of tasks) {
      for (const m of t.mistakes || []) {
        for (const wrong of [].concat(m.is ?? `${render(m.has, start.vars)}1`)) {
          const value = render(wrong, start.vars);
          const s = upTo(start, t.key);
          const next = t.kind === 'cp' ? cmd(s, `cp ${value} ${value === t.target ? '/srv/journal/backup/pro-kopii.txt' : t.target}`) : t.kind === 'block' ? cmd(s, `block ${value}`) : say(s, value);
          assert.deepEqual([t.key, next.last.kind, next.misses[0]?.mistake], [t.key, 'wrong', m.mistake], `${value} (${seed})`);
        }
      }
    }
  }
});

test('бали: мінус за помилку й підказку, після третьої помилки гра показує розв’язок і йде далі', () => {
  let s = upTo(terminal.create(data, { random: seeded(3) }), 'ip');
  const base = s.points;
  s = terminal.act(data, s, { type: 'hint' });
  assert.equal(terminal.view(data, s).task.worth, 2);
  s = say(s, '192.168.1.11');
  assert.throws(() => say(s, '192.168.1.11'), /вже пробували/);
  assert.throws(() => terminal.act(data, s, { type: 'hint' }), /немає/);
  s = say(s, s.vars.attacker);
  assert.equal(s.points - base, 1);
  assert.deepEqual([s.answers.at(-1).right, s.answers.at(-1).mistake], [false, 'адреса з ліцею']);
  for (const n of ['1', '2', '3']) s = say(s, n);
  assert.deepEqual([s.last.kind, s.points - base, now(s).key], ['lost', 1, 'login']);
  assert.match(terminal.view(data, s).last.correct, new RegExp(s.vars.tries));
  // Нерозв'язане відновлення гра виконує сама: журнал має бути цілим.
  s = upTo(s, 'restore');
  for (let i = 0; i < 3; i += 1) s = cmd(s, `cp /srv/journal/backup/journal-03-${s.vars.day}-0400.csv /srv/journal/journal.csv`);
  assert.equal(now(s).key, 'block');
  assert.equal(s.files['/srv/journal/journal.csv'].text, s.files[`/srv/journal/backup/journal-03-${s.vars.day - 1}-2300.csv`].text);
});

test('навчальні завдання без балів, дослідницькі команди нічого не коштують', () => {
  let s = terminal.create(data, { random: seeded(1) });
  for (const line of ['ls', 'сфе', 'cp a b', 'grep x', 'help', 'help cp']) s = cmd(s, line);
  assert.deepEqual([s.wrong, s.task, s.points], [0, 0, 0]);
  s = cmd(s, 'cat readme.txt'); s = cmd(s, 'cd /srv'); s = cmd(s, 'cd journal');
  assert.deepEqual([now(s).key, s.answers.length], ['hidden', 0]);
  s = cmd(s, 'clear');
  assert.equal(s.log.length, 0);
  assert.throws(() => cmd(s, ' '), /Введіть/);
  assert.throws(() => cmd(s, 'a'.repeat(301)), /Задовга/);
  assert.throws(() => terminal.act(data, s, { type: 'answer', value: {} }), /Введіть/);
  assert.throws(() => terminal.act(data, s, null), /Невідома дія/);
  for (let i = 0; i < 40; i += 1) s = cmd(s, 'cat /var/log/auth.log');
  assert.ok(s.log.reduce((n, l) => n + l.out.length + 1, 0) <= 320, 'журнал команд обмежено');
});

test('відповідь приймається з кирилицею замість латиниці, лапками й пробілами', () => {
  const s = upTo(terminal.create(data, { random: seeded(2) }), 'login');
  const cyr = s.vars.victim.replace(/[oiac]/g, (c) => ({ o: 'о', i: 'і', a: 'а', c: 'с' }[c]));
  assert.equal(say(s, ` «${cyr.toUpperCase()}» `).last.kind, 'right');
});

test('паролі: слабкі відхиляються з поясненням, сам пароль ніде не зберігається', () => {
  let s = upTo(terminal.create(data, { random: seeded(5) }), 'password');
  assert.match(cmd(s, `passwd v.bondar Aa1!Aa2!Bb3!x`).log.at(-1).out[0], /захистіть/);
  for (const [p, kind] of [['Qwerty-2026-xx!', 'передбачуваний пароль'], ['aB3$xZ9', 'закороткий пароль'], ['aaaaaaaaaaaaaa', 'одноманітний пароль'], ['zkxwvbnmtrplgh', 'одноманітний пароль'], [`${s.vars.victim.split('.')[1]}-Zx9-uuTT`, 'передбачуваний пароль']]) assert.equal(terminal.weakness(p, s.vars.victim.split('.'))?.[0], kind, p);
  s = cmd(s, `passwd ${s.vars.victim} Kaktus-7-lizhko`);
  assert.equal(s.last.kind, 'right');
  assert.match(s.last.text, /перебором/);
  assert.ok(!JSON.stringify(s).includes('lizhko') && JSON.stringify(s).includes('********'));
  assert.equal(terminal.crackTime('abcd'), 'менш як за секунду');
  assert.match(terminal.crackTime('abcdefgh1'), /год|хв|діб/);
});

test('учень не бачить відповідей: у view лише те, що вже відкрито', () => {
  let s = terminal.create(data, { random: seeded(8) });
  while (!s.done) {
    const t = now(s);
    const text = JSON.stringify(terminal.view(data, s).task);
    assert.ok(!/"right"|"answer"|"mistakes"|"hint"/.test(text), t.key);
    if (t.kind === 'text') assert.ok(!text.includes(`"${render([].concat(t.answer)[0], s.vars)}"`), t.key);
    assert.deepEqual(terminal.view(data, s).answers, []);
    s = terminal.act(data, s, solution(s));
  }
});

test('validate знаходить помилки в даних', () => {
  const broken = structuredClone(data);
  broken.chapters[0].tasks[0].answer = '/nema.txt';
  assert.match(terminal.validate(broken).join(), /немає файла \/nema\.txt/);
  broken.chapters[1].tasks[1].options[1].right = true;
  assert.match(terminal.validate(broken).join(), /рівно один/);
});
