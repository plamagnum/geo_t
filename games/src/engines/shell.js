// Навчальний термінал: команди працюють лише з вигаданими файлами гри (об'єкт «шлях → { text, date }»).
// До справжньої файлової системи чи мережі сервера звідси дороги немає.
// [як писати, коротко для списку, ключі й подробиці для «help команда»]
const HELP = {
  ls: ['ls [-a] [-l] [тека]', 'що лежить у теці', '-a — показати й приховані файли, -l — розмір і дату'],
  cd: ['cd тека', 'перейти в теку', 'cd .. — на рівень вище, cd без нічого — додому'],
  pwd: ['pwd', 'де я зараз (повний шлях)'],
  cat: ['cat файл', 'показати файл', 'cat * — усі файли теки підряд'],
  grep: ['grep [-i] [-v] [-n] [-c] слово файл', 'лише рядки зі словом', '-v — рядки без нього, -c — скільки їх, -n — з номерами, -i — великі й малі літери однакові'],
  find: ['find тека -name "назва"', 'знайти файл за назвою', '* у назві — будь-які символи: find / -name "*.txt"'],
  head: ['head [-n 5] файл', 'перші рядки'],
  tail: ['tail [-n 5] файл', 'останні рядки'],
  wc: ['wc -l файл', 'порахувати рядки', '-w — слова, -c — символи'],
  sort: ['sort [-r] [-n] файл', 'впорядкувати рядки', '-r — навпаки, -n — як числа'],
  uniq: ['uniq [-c] файл', 'прибрати однакові сусідні рядки', '-c — порахувати їх'],
  diff: ['diff файл1 файл2', 'чим відрізняються файли', '< — рядок лише в першому, > — лише в другому'],
  echo: ['echo текст', 'надрукувати текст'],
  whoami: ['whoami', 'хто я'],
  date: ['date', 'дата на сервері'],
  clear: ['clear', 'очистити екран'],
};

// Однакові на вигляд літери й «не та розкладка» — найчастіша причина «команду не знайдено».
const LOOKALIKE = Object.fromEntries([...'асеорхуікмнтв'].map((c, i) => [c, 'aceopxyikmhtb'[i]]));
const LAYOUT = Object.fromEntries([...'йцукенгшщзфівапролдячсмитьхїжєбюґ'].map((c, i) => [c, "qwertyuiopasdfghjklzxcvbnm[];',.\\"[i]]));
const swap = (word, map) => [...word.toLowerCase()].map((c) => map[c] ?? c).join('');

class ShellError extends Error {}
const fail = (message) => { throw new ShellError(message); };

function tokenize(line) {
  const parts = [[]];
  let word = null;
  let quote = '';
  const flush = () => { if (word !== null) parts[parts.length - 1].push(word); word = null; };
  for (const c of line) {
    if (quote) { if (c === quote) quote = ''; else word += c; } else if (c === '"' || c === "'" || c === '«') { quote = c === '«' ? '»' : c; word ??= ''; } else if (/\s/.test(c)) flush();
    else if (c === '|') { flush(); parts.push([]); } else if (c === '>' || c === '<') fail('перенаправлення у файл тут вимкнено');
    else if (c === ';' || c === '&') fail('введіть команди по одній');
    else word = (word ?? '') + c;
  }
  if (quote) fail(`не закрито лапки ${quote}`);
  flush();
  return parts;
}

// «*» — будь-які символи. Без регулярних виразів, щоб хитрий шаблон не завантажив сервер.
function matches(name, pattern) {
  const chunks = pattern.split('*');
  if (chunks.length === 1) return name === pattern;
  if (!name.startsWith(chunks[0])) return false;
  let at = chunks[0].length;
  for (const chunk of chunks.slice(1, -1)) {
    const i = name.indexOf(chunk, at);
    if (i < 0) return false;
    at = i + chunk.length;
  }
  const last = chunks[chunks.length - 1];
  return name.length - last.length >= at && name.endsWith(last);
}

const parentOf = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
const nameOf = (p) => p.slice(p.lastIndexOf('/') + 1);

// Файлова система лише для читання поверх об'єкта files.
function disk(files) {
  const dirs = new Set(['/']);
  for (const path of Object.keys(files)) for (let p = parentOf(path); !dirs.has(p); p = parentOf(p)) dirs.add(p);
  return {
    isFile: (p) => Object.hasOwn(files, p),
    isDir: (p) => dirs.has(p),
    dirs: () => [...dirs].sort(),
    list: (dir) => [...[...dirs].filter((d) => d !== '/' && parentOf(d) === dir).map((d) => ({ name: nameOf(d), dir: true })), ...Object.keys(files).filter((f) => parentOf(f) === dir).map((f) => ({ name: nameOf(f), dir: false }))].sort((a, b) => a.name.localeCompare(b.name, 'uk')),
    all: () => [...dirs, ...Object.keys(files)].sort((a, b) => a.localeCompare(b, 'uk')),
  };
}

function resolvePath(path, cwd, home) {
  const full = path === '~' || path.startsWith('~/') ? home + path.slice(1) : path.startsWith('/') ? path : `${cwd}/${path}`;
  const out = [];
  for (const part of full.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return `/${out.join('/')}`;
}

// env: { files, cwd, home, user, date, tools }. tools — особливі команди гри: назва → { usage, about, run(args) }.
// Повертає { out: [рядки], error, cwd, read: [прочитані файли], clear }.
function execute(line, env) {
  const { files, home, tools = {} } = env;
  const fs = disk(files);
  const read = [];
  let { cwd } = env;
  let clear = false;
  const at = (p) => resolvePath(p, cwd, home);

  const expand = (args) => args.flatMap((a) => {
    if (!a.includes('*')) return [a];
    const slash = a.lastIndexOf('/');
    const dir = at(slash < 0 ? '.' : a.slice(0, slash) || '/');
    const pattern = a.slice(slash + 1);
    if (!fs.isDir(dir)) return [a];
    const found = fs.list(dir).filter((e) => (pattern.startsWith('.') || !e.name.startsWith('.')) && matches(e.name, pattern)).map((e) => a.slice(0, slash + 1) + e.name);
    return found.length ? found : [a];
  });
  const load = (cmd, p) => {
    const path = at(p);
    if (fs.isDir(path)) fail(`${cmd}: ${p}: це тека, а не файл. Що в ній, покаже ls ${p}`);
    if (!fs.isFile(path)) fail(`${cmd}: ${p}: такого файла немає. Перевірте назву й теку (ls, pwd)`);
    read.push(path);
    return files[path].text.split('\n');
  };
  // Прапорці злиті (-la) й окремі (-l -a); allowed — дозволені літери.
  const flagsOf = (cmd, args, allowed) => {
    const flags = new Set();
    const rest = [];
    for (const a of args) {
      if (/^-[a-zA-Z]+$/.test(a)) for (const f of a.slice(1)) { if (!allowed.includes(f)) fail(`${cmd}: немає ключа -${f}. Підказка: help ${cmd}`); flags.add(f); } else rest.push(a);
    }
    return { flags, rest };
  };
  const input = (cmd, names, stdin) => {
    if (names.length) return expand(names).map((n) => ({ name: n, lines: load(cmd, n) }));
    if (!stdin) fail(`${cmd}: вкажіть файл. Приклад: help ${cmd}`);
    return [{ name: '', lines: stdin }];
  };

  const COMMANDS = {
    ls(args) {
      const { flags, rest } = flagsOf('ls', args, 'al');
      const targets = rest.length ? expand(rest) : ['.'];
      return targets.flatMap((t, i) => {
        const path = at(t);
        const row = (e, dir) => {
          if (!flags.has('l')) return e.dir ? `${e.name}/` : e.name;
          const f = e.dir ? null : files[resolvePath(e.name, dir, home)];
          return `${e.dir ? 'тека' : 'файл'}  ${String(e.dir ? '—' : f.text.length).padStart(6)}  ${(f?.date || '').padEnd(16)}  ${e.name}${e.dir ? '/' : ''}`;
        };
        if (fs.isFile(path)) return [row({ name: nameOf(path), dir: false }, parentOf(path))];
        if (!fs.isDir(path)) fail(`ls: ${t}: такої теки немає`);
        const entries = fs.list(path).filter((e) => flags.has('a') || !e.name.startsWith('.')).map((e) => row(e, path));
        const body = flags.has('l') ? entries : entries.length ? [entries.join('   ')] : [];
        return [...(targets.length > 1 ? [`${i ? '\n' : ''}${t}:`] : []), ...(body.length ? body : ['(порожньо)'])];
      });
    },
    cd(args) {
      if (args.length > 1) fail('cd: вкажіть одну теку');
      const path = at(args[0] ?? '~');
      if (fs.isFile(path)) fail(`cd: ${args[0]}: це файл. Прочитати його — cat ${args[0]}`);
      if (!fs.isDir(path)) fail(`cd: ${args[0]}: такої теки немає`);
      cwd = path;
      return [];
    },
    pwd: () => [cwd],
    cat: (args, stdin) => input('cat', args, stdin).flatMap((f) => f.lines),
    grep(args, stdin) {
      const { flags, rest } = flagsOf('grep', args, 'ivncr');
      if (!rest.length) fail('grep: що шукати? Приклад: grep FAILED auth.log');
      const [word, ...names] = rest;
      const fold = (s) => (flags.has('i') ? s.toLowerCase() : s);
      let sources;
      if (flags.has('r')) {
        const dir = at(names[0] || '.');
        sources = Object.keys(files).filter((f) => f === dir || f.startsWith(dir === '/' ? '/' : `${dir}/`)).map((f) => ({ name: f, lines: load('grep', f) }));
      } else sources = input('grep', names, stdin);
      const many = sources.length > 1;
      const out = sources.flatMap((s) => {
        const found = s.lines.map((text, i) => [text, i + 1]).filter(([text]) => fold(text).includes(fold(word)) !== flags.has('v'));
        const prefix = many ? `${s.name}:` : '';
        return flags.has('c') ? [`${prefix}${found.length}`] : found.map(([text, n]) => `${prefix}${flags.has('n') ? `${n}:` : ''}${text}`);
      });
      return out.length ? out : ['(нічого не знайдено)'];
    },
    find(args) {
      const i = args.indexOf('-name');
      const pattern = i >= 0 ? args[i + 1] : null;
      if (i >= 0 && !pattern) fail('find: після -name вкажіть назву, напр. find / -name notes.txt');
      const rest = i >= 0 ? [...args.slice(0, i), ...args.slice(i + 2)] : args;
      if (rest.length > 1 || rest[0]?.startsWith('-')) fail('find: приклад — find / -name notes.txt');
      const dir = at(rest[0] || '.');
      if (!fs.isDir(dir)) fail(`find: ${rest[0]}: такої теки немає`);
      const out = fs.all().filter((p) => (p === dir || p.startsWith(dir === '/' ? '/' : `${dir}/`)) && (pattern === null || matches(nameOf(p), pattern)));
      return out.length ? out : ['(нічого не знайдено)'];
    },
    wc(args, stdin) {
      const { flags, rest } = flagsOf('wc', args, 'lwc');
      return input('wc', rest, stdin).map((f) => {
        const lines = f.lines.filter((l) => l !== '(нічого не знайдено)');
        const words = lines.join(' ').split(/\s+/).filter(Boolean).length;
        const all = { l: lines.length, w: words, c: lines.join('\n').length };
        const shown = flags.size ? [...'lwc'].filter((k) => flags.has(k)).map((k) => all[k]) : Object.values(all);
        return `${shown.join(' ')}${f.name ? ` ${f.name}` : ''}`;
      });
    },
    sort(args, stdin) {
      const { flags, rest } = flagsOf('sort', args, 'rn');
      const lines = input('sort', rest, stdin).flatMap((f) => f.lines);
      const number = (s) => Number.parseFloat(s) || 0;
      lines.sort((a, b) => (flags.has('n') ? number(a) - number(b) : 0) || (a < b ? -1 : a > b ? 1 : 0));
      return flags.has('r') ? lines.reverse() : lines;
    },
    uniq(args, stdin) {
      const { flags, rest } = flagsOf('uniq', args, 'c');
      const groups = [];
      for (const l of input('uniq', rest, stdin).flatMap((f) => f.lines)) {
        if (groups.at(-1)?.text === l) groups.at(-1).n += 1;
        else groups.push({ text: l, n: 1 });
      }
      return groups.map((g) => (flags.has('c') ? `${String(g.n).padStart(4)} ${g.text}` : g.text));
    },
    diff(args) {
      if (args.length !== 2) fail('diff: потрібно два файли, напр. diff стара.csv нова.csv');
      const [a, b] = args.map((n) => load('diff', n));
      const only = (x, y, mark) => x.filter((l) => !y.includes(l)).map((l) => `${mark} ${l}`);
      const out = [...only(a, b, '<'), ...only(b, a, '>')];
      return out.length ? out : ['(файли однакові)'];
    },
    echo: (args) => [args.join(' ')],
    whoami: () => [env.user],
    date: () => [env.date],
    clear: () => { clear = true; return []; },
    help(args) {
      const all = { ...HELP, ...Object.fromEntries(Object.entries(tools).map(([k, t]) => [k, [t.usage, t.about]])) };
      if (args[0]) {
        if (!Object.hasOwn(all, args[0])) fail(`help: команди ${args[0]} немає`);
        return [all[args[0]][0], ...all[args[0]].slice(1).map((x) => `  ${x}`)];
      }
      return [...Object.entries(all).map(([name, h]) => `${name.padEnd(8)}${h[1]}`), '', 'Докладніше про команду: help grep', 'Знак | передає результат далі: grep слово файл | wc -l'];
    },
  };
  for (const [first, name] of [['head', 'head'], ['tail', 'tail']]) {
    COMMANDS[name] = (args, stdin) => {
      let n = 10;
      const rest = [];
      for (let i = 0; i < args.length; i += 1) {
        const m = /^-(?:n)?(\d+)$/.exec(args[i]);
        if (m) n = Number(m[1]);
        else if (args[i] === '-n') { i += 1; n = Number(args[i]); if (!Number.isInteger(n) || n < 0) fail(`${name}: після -n потрібне число`); } else rest.push(args[i]);
      }
      return input(name, rest, stdin).flatMap((f) => (first === 'head' ? f.lines.slice(0, n) : n ? f.lines.slice(-n) : []));
    };
  }
  COMMANDS.man = COMMANDS.help;

  const run = ([cmd, ...args], stdin) => {
    if (!cmd) fail('порожня команда біля знака |');
    if (Object.hasOwn(tools, cmd)) {
      if (stdin) fail(`${cmd} не можна поєднувати знаком |`);
      return tools[cmd].run(args, { path: at, fs, fail });
    }
    if (Object.hasOwn(COMMANDS, cmd)) return COMMANDS[cmd](args, stdin);
    for (const guess of [swap(cmd, LAYOUT), swap(cmd, LOOKALIKE), cmd.toLowerCase()]) {
      if (guess !== cmd && (Object.hasOwn(COMMANDS, guess) || Object.hasOwn(tools, guess))) fail(`${cmd}: невідома команда. Можливо, увімкнено не ту розкладку? Схоже на ${guess}`);
    }
    if (['rm', 'mv', 'chmod', 'nano', 'vim', 'touch', 'mkdir'].includes(cmd)) fail(`${cmd}: слідчий не змінює докази. Тут можна лише читати`);
    if (['sudo', 'su', 'ssh', 'nmap', 'curl', 'wget', 'ping'].includes(cmd)) fail(`${cmd}: для цієї справи не потрібно, доступ закрито`);
    return fail(`${cmd}: невідома команда. Список команд — help`);
  };

  try {
    let out = null;
    const parts = tokenize(line);
    if (parts.length > 6) fail('задовгий ланцюжок команд');
    for (const part of parts) out = run(part, out);
    return { out: out || [], error: false, cwd, read, clear };
  } catch (err) {
    if (!(err instanceof ShellError)) throw err;
    return { out: [err.message], error: true, cwd: env.cwd, read, clear: false };
  }
}

module.exports = { execute, resolvePath, disk, matches, LOOKALIKE };
