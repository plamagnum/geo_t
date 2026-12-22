// Рушій текстових квестів. Квест — лише дані (library/<гра>/quest.json, формат — у README.md),
// тут — правила: сцени, запаси, речі, випадкові числа, рішення «на знання» і підсумок.
//
// Усі функції чисті: стан → новий стан. Стан зберігає сервер, браузер отримує лише view()
// (без позначок правильних варіантів), тож підглянути відповідь у коді сторінки не вийде.
const { evaluate, render } = require('../expr');

const has = (obj, key) => obj !== undefined && obj !== null && Object.hasOwn(obj, key);
const list = (v) => (v === undefined || v === null ? [] : [].concat(v));
const isCheck = (scene) => Boolean(scene.question);

function scope(quest, state) {
  return {
    ...state.vars,
    has: Object.fromEntries(Object.keys(quest.items || {}).map((k) => [k, state.items.includes(k)])),
    m: state.meters,
    right: state.answers.filter((a) => a.right).length,
    wrong: state.answers.filter((a) => !a.right).length,
  };
}

function shuffle(array, random) {
  const a = [...array];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// vars: масив — випадковий елемент, «=вираз» — обчислити з уже визначених, решта — як є.
function resolveVars(defs, known, random) {
  const vars = { ...known };
  for (const [key, def] of Object.entries(defs || {})) {
    if (Array.isArray(def)) vars[key] = def[Math.floor(random() * def.length)];
    else if (typeof def === 'string' && def.startsWith('=')) vars[key] = evaluate(def.slice(1), vars);
    else vars[key] = def;
  }
  return vars;
}

// Додає до змінних гри нові (let і set), обчислені з урахуванням запасів і речей.
function extend(vars, defs, known, random) {
  const resolved = resolveVars(defs, known, random);
  return { ...vars, ...Object.fromEntries(Object.keys(defs).map((k) => [k, resolved[k]])) };
}

function applyEffects(quest, state, effects, deltas) {
  if (!effects) return;
  for (const m of quest.meters || []) {
    if (!has(effects, m.key)) continue;
    const before = state.meters[m.key];
    state.meters[m.key] = Math.min(m.max ?? 100, Math.max(0, before + effects[m.key]));
    const diff = state.meters[m.key] - before;
    if (!diff) continue;
    const same = deltas.find((d) => d.label === m.label);
    if (same) same.diff += diff;
    else deltas.push({ label: m.label, icon: m.icon || '', diff });
  }
  for (const key of list(effects.add)) {
    if (state.items.includes(key)) continue;
    state.items.push(key);
    deltas.push({ item: quest.items[key].name, icon: quest.items[key].icon || '', diff: 1 });
  }
  for (const key of list(effects.remove)) {
    if (!state.items.includes(key)) continue;
    state.items = state.items.filter((k) => k !== key);
    deltas.push({ item: quest.items[key].name, icon: quest.items[key].icon || '', diff: -1 });
  }
  if (effects.set) state.vars = extend(state.vars, effects.set, scope(quest, state), () => 0);
}
const emptied = (quest, state) => (quest.meters || []).find((m) => m.empty && state.meters[m.key] <= 0);

// Куди веде вибір: назва сцени або список { if, to } — перший, чия умова виконується.
function target(quest, state, to) {
  if (typeof to === 'string') return to;
  const hit = to.find((t) => t.if === undefined || evaluate(t.if, scope(quest, state)));
  if (!hit) throw new Error('жодна умова переходу не виконується');
  return hit.to;
}

// Вхід у сцену: let — змінні, enter — наслідки за умовою, порядок варіантів.
function enter(quest, state, id, random, { deltas, notes }) {
  const scene = quest.scenes[id];
  state.scene = id;
  if (scene.let) state.vars = extend(state.vars, scene.let, scope(quest, state), random);
  if (scene.ending) {
    state.done = true;
    state.order = [];
    return;
  }
  for (const rule of list(scene.enter)) {
    if (rule.if !== undefined && !evaluate(rule.if, scope(quest, state))) continue;
    applyEffects(quest, state, rule.effects, deltas);
    if (rule.note) notes.push(render(rule.note, scope(quest, state)));
  }
  const out = emptied(quest, state);
  if (out) {
    enter(quest, state, out.empty, random, { deltas, notes });
    return;
  }
  const ids = scene.choices.map((_, i) => i);
  // Варіанти рішень «на знання» перемішуємо: «тисни другий» сусідові не допоможе.
  state.order = isCheck(scene) ? shuffle(ids, random) : ids;
}

function create(quest, { random = Math.random } = {}) {
  const state = {
    scene: quest.start,
    step: 0,
    vars: resolveVars(quest.vars, {}, random),
    meters: Object.fromEntries((quest.meters || []).map((m) => [m.key, m.start ?? 100])),
    items: list(quest.startItems),
    answers: [],
    order: [],
    last: null,
    done: false,
  };
  enter(quest, state, quest.start, random, { deltas: [], notes: [] });
  return state;
}

function act(quest, prev, action, { random = Math.random } = {}) {
  if (prev.done) throw Object.assign(new Error('Гру вже закінчено'), { status: 409 });
  const state = structuredClone(prev);
  const scene = quest.scenes[state.scene];
  const index = action?.choice;
  const choice = Number.isInteger(index) ? scene.choices[index] : null;
  if (!choice) throw Object.assign(new Error('Немає такого варіанта'), { status: 400 });
  if (choice.if !== undefined && !evaluate(choice.if, scope(quest, state))) throw Object.assign(new Error('Цей варіант зараз недоступний'), { status: 400 });

  const vars = scope(quest, state);
  const deltas = [];
  const notes = [];
  const last = { scene: state.scene, picked: render(choice.text, vars), deltas, notes };
  if (isCheck(scene)) {
    const right = Boolean(choice.right);
    const correct = render(scene.choices.find((c) => c.right).text, vars);
    const why = render(scene.why, vars);
    Object.assign(last, { check: true, right, correct, why });
    // Рахується перша відповідь: повернення до сцени оцінку не виправить.
    if (!state.answers.some((a) => a.scene === state.scene)) {
      state.answers.push({ scene: state.scene, choice: index, right, title: scene.title, question: render(scene.question, vars), picked: last.picked, correct, why });
    }
  }
  if (choice.note) notes.push(render(choice.note, vars));
  applyEffects(quest, state, choice.effects, deltas);
  state.step += 1;
  state.last = last;
  const out = emptied(quest, state);
  enter(quest, state, out ? out.empty : target(quest, state, choice.to), random, { deltas, notes });
  return state;
}

const checksOf = (quest) => Object.values(quest.scenes).filter(isCheck).length;

function view(quest, state) {
  const vars = scope(quest, state);
  const scene = quest.scenes[state.scene];
  const text = (t) => render(t, vars);
  const visible = (g) => g.if === undefined || evaluate(g.if, vars);
  return {
    step: state.step,
    theme: quest.theme || {},
    scene: {
      id: state.scene,
      title: text(scene.title),
      place: text(scene.place || ''),
      text: list(scene.text).map(text),
      image: scene.image ? { src: text(scene.image.src), alt: text(scene.image.alt || ''), caption: text(scene.image.caption || '') } : null,
      table: scene.table ? { head: scene.table.head.map(text), rows: scene.table.rows.map((r) => r.map(text)) } : null,
      question: text(scene.question || ''),
      ending: scene.ending || null,
      choices: state.order.map((i) => {
        const c = scene.choices[i];
        const open = c.if === undefined || Boolean(evaluate(c.if, vars));
        return { id: i, text: text(c.text), locked: open ? '' : text(c.locked || 'Зараз недоступно') };
      }),
    },
    meters: (quest.meters || []).map((m) => ({ key: m.key, label: m.label, icon: m.icon || '', value: Math.round(state.meters[m.key]), max: m.max ?? 100 })),
    items: state.items.map((k) => ({ key: k, name: quest.items[k].name, icon: quest.items[k].icon || '', about: text(quest.items[k].about || '') })),
    gauges: (quest.gauges || []).map((g) => ({ label: g.label, icon: g.icon || '', value: visible(g) ? text(g.value) : '?' })),
    track: quest.track ? {
      image: quest.track.image,
      alt: quest.track.alt || '',
      marker: visible(quest.track) ? { x: evaluate(quest.track.x, vars), y: evaluate(quest.track.y, vars), icon: quest.track.icon || '📍' } : null,
    } : null,
    last: state.last,
    progress: { answered: state.answers.length, right: vars.right, total: checksOf(quest) },
    answers: state.done ? state.answers.map(({ choice, ...a }) => a) : undefined,
  };
}

// Результат: частка правильних рішень з усіх, що є у квесті. До чого не дійшли — не зараховано.
function result(quest, state) {
  const scene = quest.scenes[state.scene];
  const total = checksOf(quest);
  const right = state.answers.filter((a) => a.right).length;
  return {
    percent: total ? Math.round((right / total) * 100) : scene.ending === 'lose' ? 0 : 100,
    right,
    total,
    ending: render(scene.title, scope(quest, state)),
    kind: scene.ending,
    answers: state.answers.map(({ choice, ...a }) => a),
  };
}

// Перевірка даних квесту. Повертає список помилок (порожній — усе гаразд).
// Проходимо всі сцени й вирази, щоб одрук у назві змінної знайшовся тут, а не в учня.
function validate(quest) {
  const errors = [];
  const fail = (where, message) => errors.push(`${where}: ${message}`);
  if (!quest.scenes?.[quest.start]) return [`start: немає сцени «${quest.start}»`];
  const meters = new Set((quest.meters || []).map((m) => m.key));
  for (const m of quest.meters || []) if (m.empty && !quest.scenes[m.empty]?.ending) fail(`запас ${m.key}`, `empty має вести до кінцівки, а «${m.empty}» нею не є`);
  const effects = (where, e) => {
    for (const key of Object.keys(e || {})) if (!meters.has(key) && !['add', 'remove', 'set'].includes(key)) fail(where, `невідомий запас «${key}»`);
    for (const key of [...list(e?.add), ...list(e?.remove)]) if (!has(quest.items, key)) fail(where, `невідома річ «${key}»`);
  };
  const reached = new Set();
  const queue = [quest.start, ...(quest.meters || []).map((m) => m.empty).filter(Boolean)];
  while (queue.length) {
    const id = queue.pop();
    if (reached.has(id) || !quest.scenes[id]) continue;
    reached.add(id);
    for (const c of quest.scenes[id].choices || []) for (const t of list(c.to)) queue.push(typeof t === 'string' ? t : t.to);
  }
  for (const [id, scene] of Object.entries(quest.scenes)) {
    if (!scene.title) fail(id, 'немає назви');
    if (!list(scene.text).length) fail(id, 'немає тексту');
    if (!reached.has(id)) fail(id, 'до сцени не веде жоден вибір');
    list(scene.enter).forEach((r) => effects(`${id}, enter`, r.effects));
    if (scene.ending) {
      if (!['win', 'partial', 'lose'].includes(scene.ending)) fail(id, 'ending: win, partial або lose');
      continue;
    }
    if (!scene.choices?.length) { fail(id, 'немає варіантів і це не кінцівка'); continue; }
    if (scene.choices.every((c) => c.if !== undefined)) fail(id, 'усі варіанти за умовою — учень може застрягти');
    const right = scene.choices.filter((c) => c.right).length;
    if (isCheck(scene) && right !== 1) fail(id, `правильних варіантів має бути рівно один, а їх ${right}`);
    if (isCheck(scene) && !scene.why) fail(id, 'немає пояснення (why)');
    if (!isCheck(scene) && right) fail(id, 'є правильний варіант, але немає запитання (question)');
    scene.choices.forEach((c, i) => {
      const where = `${id}, варіант ${i + 1}`;
      if (!c.text) fail(where, 'немає тексту');
      effects(where, c.effects);
      if (!c.to) fail(where, 'немає to');
      const to = list(c.to);
      to.forEach((t) => { const key = typeof t === 'string' ? t : t.to; if (!quest.scenes[key]) fail(where, `немає сцени «${key}»`); });
      if (Array.isArray(c.to) && c.to[c.to.length - 1].if !== undefined) fail(where, 'останній перехід у списку має бути без умови');
    });
  }
  return errors;
}

module.exports = { key: 'quest', graded: true, file: 'quest.json', create, act, view, result, validate };
