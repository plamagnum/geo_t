// Маленька мова виразів для даних ігор: «t0 - climb / 100 * 0.6», «has.jacket and right >= 6».
// Навмисно не eval: вираз бачить лише передані змінні й кілька функцій, тож дані гри
// (зокрема написані вчителем) не можуть виконати код на сервері.
const FUNCS = { round: Math.round, floor: Math.floor, ceil: Math.ceil, abs: Math.abs, min: Math.min, max: Math.max };
const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|'([^']*)'|([\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*)|(<=|>=|==|!=|[-+*/(),<>]))/uy;

function tokenize(src) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  let at = 0;
  while (at < src.length) {
    if (!src.slice(at).trim()) break;
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    if (!m) throw new Error(`незрозумілий вираз «${src}»`);
    at = TOKEN.lastIndex;
    if (m[1] !== undefined) tokens.push({ type: 'num', value: Number(m[1]) });
    else if (m[2] !== undefined) tokens.push({ type: 'str', value: m[2] });
    else if (m[3] !== undefined) tokens.push(['and', 'or', 'not'].includes(m[3]) ? { type: 'op', value: m[3] } : { type: 'name', value: m[3] });
    else tokens.push({ type: 'op', value: m[4] });
  }
  return tokens;
}

function lookup(path, vars, src) {
  let value = vars;
  for (const key of path.split('.')) {
    if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) throw new Error(`немає змінної «${path}» у виразі «${src}»`);
    value = value[key];
  }
  return value;
}

function evaluate(src, vars = {}) {
  const text = String(src);
  const tokens = tokenize(text);
  let i = 0;
  const is = (...ops) => tokens[i]?.type === 'op' && ops.includes(tokens[i].value);
  const expect = (op) => { if (!is(op)) throw new Error(`очікую «${op}» у виразі «${text}»`); i += 1; };

  // Обидві частини and/or обчислюються завжди: так помилка в назві змінної не ховається.
  function or() { let v = and(); while (is('or')) { i += 1; const r = and(); v = Boolean(v || r); } return v; }
  function and() { let v = not(); while (is('and')) { i += 1; const r = not(); v = Boolean(v && r); } return v; }
  function not() { if (is('not')) { i += 1; return !not(); } return compare(); }
  function compare() {
    const a = sum();
    if (!is('<', '>', '<=', '>=', '==', '!=')) return a;
    const op = tokens[i].value; i += 1;
    const b = sum();
    return { '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b, '==': a === b, '!=': a !== b }[op];
  }
  function sum() { let v = product(); while (is('+', '-')) { const op = tokens[i].value; i += 1; const r = product(); v = op === '+' ? v + r : v - r; } return v; }
  function product() { let v = unary(); while (is('*', '/')) { const op = tokens[i].value; i += 1; const r = unary(); v = op === '*' ? v * r : v / r; } return v; }
  function unary() { if (is('-')) { i += 1; return -unary(); } return atom(); }
  function atom() {
    const t = tokens[i];
    if (!t) throw new Error(`вираз «${text}» обірвано`);
    if (is('(')) { i += 1; const v = or(); expect(')'); return v; }
    i += 1;
    if (t.type === 'num' || t.type === 'str') return t.value;
    if (t.type === 'name') {
      if (!is('(')) return lookup(t.value, vars, text);
      if (!Object.hasOwn(FUNCS, t.value)) throw new Error(`немає функції «${t.value}»`);
      i += 1;
      const args = [or()];
      while (is(',')) { i += 1; args.push(or()); }
      expect(')');
      return FUNCS[t.value](...args);
    }
    throw new Error(`зайве «${t.value}» у виразі «${text}»`);
  }

  const value = or();
  if (i < tokens.length) throw new Error(`зайве «${tokens[i].value}» у виразі «${text}»`);
  // 13.200000000000001 → 13.2
  return typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : value;
}

// «{{вираз}}» у тексті. Числа — за українськими правилами: кома й справжній мінус.
function render(text, vars) {
  return String(text ?? '').replace(/\{\{(.+?)\}\}/g, (_, expr) => {
    const v = evaluate(expr, vars);
    return typeof v === 'number' ? String(v).replace('-', '−').replace('.', ',') : String(v);
  });
}

module.exports = { evaluate, render };
