// «Дуель»: двоє гравців (або гравець і бот) стріляють одне в одного за координатами.
// Карти й тексти — дані (library/<гра>/duel.json), тут — правила. Партію на двох зберігає matches.js.
//
// Раунд одночасний: кожен віддає наказ (постріли батарей + один наказ табору), і коли готові обидва,
// resolve() розігрує все разом: транспорт рухається → падають ядра → виконуються накази табору.
// Ядро падає точно в указану точку: до 120 м від об'єкта — пряме влучання (−2 міцності), до 300 м — уламки (−1).
//
// Способи наведення (mode): plain — (x; y) у кілометрах, xy — топографічні X і Y у метрах, polar — азимут і відстань.
// Функції чисті: стан → новий стан. Сторона 0 — західний берег, 1 — східний.
const { mapSvg, riverLine } = require('./terrain');

const DIRECT = 120;
const NEAR = 300;
const BLAST = 600;
const GAP = 350; // найменша відстань між своїми об'єктами
const MARGIN = 200;
const MOVE = 1500;
const HQ_AFTER = 3; // скільки ворожих об'єктів треба знищити, щоб розвідка шукала ставку
const POWDER = { start: 8, max: 12, ruined: 3 };
const SPEED = { wagon: 500, boat: 400 };
const MISSED = 2;
const MODES = ['plain', 'xy', 'polar'];
// Похибка бота в метрах. На рівні training екран ще й показує введені координати лініями на карті.
const LEVELS = { training: 850, easy: 650, medium: 280, hard: 110 };
const STATIC = ['hq', 'bat1', 'bat2', 'depot', 'granary', 'forge', 'tower'];
const KINDS = [...STATIC, 'wagon', 'boat'];
const CAMP = ['powder', 'scout', 'repair', 'move'];

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const pick = (list, random) => list[Math.floor(random() * list.length)];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const metres = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ');
const num = (n) => String(n).replace('.', ',');
const mapOf = (data, s) => data.maps[s.map];
const alive = (side, key) => side.objects[key].hp > 0;
const destroyed = (side) => KINDS.filter((k) => !alive(side, k));

// ------------------------------------------------------------- Місцевість
const lengthOf = (line) => line.slice(1).reduce((sum, p, i) => sum + distance(line[i], p), 0);
function along(line, d) {
  let left = Math.max(0, d);
  for (let i = 1; i < line.length; i += 1) {
    const part = distance(line[i - 1], line[i]);
    if (left <= part) return [0, 1].map((c) => Math.round(line[i - 1][c] + ((line[i][c] - line[i - 1][c]) * left) / part));
    left -= part;
  }
  return line.at(-1);
}
// Шлях транспорту: обоз — уся дорога, чайка — своя половина річки.
function routeOf(map, side, kind) {
  if (kind === 'wagon') return { line: map.roads[side], from: 0, to: lengthOf(map.roads[side]) };
  const line = riverLine(map.river);
  const all = lengthOf(line);
  return side === 0 ? { line, from: all * 0.05, to: all * 0.46 } : { line, from: all * 0.54, to: all * 0.95 };
}
function ride(map, side, kind, o) {
  const route = routeOf(map, side, kind);
  let d = o.d + o.dir * SPEED[kind];
  let { dir } = o;
  if (d > route.to) { d = 2 * route.to - d; dir = -1; } else if (d < route.from) { d = 2 * route.from - d; dir = 1; }
  return { ...o, d, dir, at: along(route.line, d) };
}
function toRiver(map, at) {
  const line = riverLine(map.river);
  return Math.min(...line.slice(1).map((b, i) => {
    const a = line[i];
    const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * (b[0] - a[0]) + (at[1] - a[1]) * (b[1] - a[1])) / distance(a, b) ** 2));
    return distance(at, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
  }));
}
const middle = (map) => map.size[0] / 2;
const ownBank = (map, side, at) => (side === 0 ? at[0] < middle(map) : at[0] >= middle(map));

// Чому тут не можна поставити будівлю ('' — можна).
function blocked(map, side, at, others) {
  if (at.some((v, i) => v < MARGIN || v > map.size[i] - MARGIN)) return 'надто близько до краю карти';
  if (!ownBank(map, side, at) || toRiver(map, at) < 300) return 'ставити можна лише на своєму березі, не ближче ніж за 300 м від річки';
  if (others.some((o) => distance(o, at) < GAP)) return `між будівлями має бути щонайменше ${GAP} м`;
  return '';
}
function freePlace(map, side, others, random) {
  for (let i = 0; i < 3000; i += 1) {
    const at = map.size.map((s) => Math.round((MARGIN + random() * (s - 2 * MARGIN)) / 10) * 10);
    if (!blocked(map, side, at, others)) return at;
  }
  throw new Error('на березі немає вільного місця');
}
function scatter(map, side, random) {
  const places = {};
  for (const key of STATIC) places[key] = freePlace(map, side, Object.values(places), random);
  return places;
}

// ------------------------------------------------------------- Нова партія
function create(data, { mode, random = Math.random } = {}) {
  if (!MODES.includes(mode)) throw bad('Оберіть спосіб наведення');
  const map = pick(Object.keys(data.maps), random);
  // Обидва гравці на початку знають про дві однакові за призначенням будівлі ворога.
  const known = ['granary', 'forge', 'tower'];
  known.splice(Math.floor(random() * 3), 1);
  const sides = [0, 1].map((side) => {
    const objects = {};
    for (const [key, at] of Object.entries(scatter(data.maps[map], side, random))) objects[key] = { at, hp: data.objects[key].hp, seen: known.includes(key) };
    for (const kind of ['wagon', 'boat']) {
      const r = routeOf(data.maps[map], side, kind);
      const d = r.from + (0.2 + 0.6 * random()) * (r.to - r.from);
      objects[kind] = { at: along(r.line, d), d, dir: random() < 0.5 ? 1 : -1, hp: data.objects[kind].hp, seen: false };
    }
    return { objects, powder: POWDER.start, ready: false, order: null, missed: 0, smoke: [], fired: [], report: null, stats: { shots: 0, hits: 0, direct: 0, mistakes: {} } };
  });
  return { mode, map, phase: 'placing', round: 0, sides, winner: null, reason: '', done: false };
}

// ------------------------------------------------------------- Координати
const azimuth = (a, b) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
const byPolar = (from, az, dist) => [Math.round(from[0] + Math.sin((az * Math.PI) / 180) * dist), Math.round(from[1] + Math.cos((az * Math.PI) / 180) * dist)];

function number(value, name) {
  const text = String(value ?? '').replace(/[\s°]/g, '').replace(',', '.').replace(/(м|км)$/i, '');
  if (!/^-?\d+(\.\d+)?$/.test(text)) throw bad(`Введіть число: ${name}`);
  return Number(text);
}
function textOf(map, mode, at, from) {
  if (mode === 'plain') return `(${num((at[0] / 1000).toFixed(1))}; ${num((at[1] / 1000).toFixed(1))})`;
  if (mode === 'xy') return `X = ${metres(map.corner.x * 1000 + Math.round(at[1] / 10) * 10)}, Y = ${metres(map.corner.y * 1000 + Math.round(at[0] / 10) * 10)}`;
  return `азимут ${Math.round(azimuth(from, at)) % 360}°, відстань ${metres(Math.round(distance(from, at) / 10) * 10)} м`;
}

// Введене учнем → точка на карті. Неможливі числа не карають пострілом, а пояснюють.
function aim(map, mode, side, from, shot) {
  const [W, H] = map.size;
  let at; let text;
  if (mode === 'polar') {
    const az = number(shot.a, 'азимут');
    const dist = number(shot.b, 'відстань');
    if (az < 0 || az > 360) throw bad('Азимут — від 0° до 360°');
    if (dist < 100) throw bad('Відстань — у метрах: сантиметри на карті × 250');
    at = byPolar(from, az, dist);
    text = `азимут ${num(az)}°, відстань ${metres(dist)} м`;
  } else {
    const names = mode === 'plain' ? ['x', 'y'] : ['X', 'Y'];
    const [a, b] = [number(shot.a, names[0]), number(shot.b, names[1])];
    const box = mode === 'plain' ? [[0, W / 1000], [0, H / 1000]] : [[map.corner.x * 1000, map.corner.x * 1000 + H], [map.corner.y * 1000, map.corner.y * 1000 + W]];
    const inside = (v, [min, max]) => v >= min && v <= max;
    if (!inside(a, box[0]) || !inside(b, box[1])) {
      if (inside(b, box[0]) && inside(a, box[1])) throw bad(`Схоже, ${names[0]} і ${names[1]} переплутано: така точка за межами карти`);
      const i = inside(a, box[0]) ? 1 : 0;
      throw bad(`${names[i]} на цій карті — від ${metres(box[i][0])} до ${metres(box[i][1])}${mode === 'plain' ? ' км' : ' м'}`);
    }
    at = mode === 'plain' ? [Math.round(a * 1000), Math.round(b * 1000)] : [Math.round(b - map.corner.y * 1000), Math.round(a - map.corner.x * 1000)];
    text = mode === 'plain' ? `(${num(a)}; ${num(b)})` : `X = ${metres(a)}, Y = ${metres(b)}`;
  }
  if (at[0] < 0 || at[1] < 0 || at[0] > W || at[1] > H) throw bad('Ядро впало б за межами карти. Перевірте азимут і відстань');
  // Чайка ходить серединою, тож біля річки стріляти можна.
  if (ownBank(map, side, at) && toRiver(map, at) > NEAR) throw bad('Ця точка на вашому березі. Перевірте координати');
  return { at, text };
}

// ------------------------------------------------------------- Накази
// Живі батареї; якщо не лишилося жодної, стріляє мортира зі ставки.
const gunsOf = (side) => { const guns = ['bat1', 'bat2'].filter((k) => alive(side, k)); return guns.length ? guns : ['hq']; };
const limitOf = (side) => (alive(side, 'depot') ? POWDER.max : POWDER.ruined);
const damaged = (data, side) => KINDS.filter((k) => alive(side, k) && side.objects[k].hp < data.objects[k].hp);
const others = (side, key) => STATIC.filter((k) => k !== key && alive(side, k)).map((k) => side.objects[k].at);

function campOptions(data, state, me) {
  const side = state.sides[me];
  const hungry = !alive(side, 'granary') && state.round % 2 === 1;
  const why = (closed) => (hungry ? 'козаки голодні, наказ можливий наступного раунду' : closed || '');
  return {
    powder: why(side.powder >= limitOf(side) && 'більше пороху зберігати ніде'),
    scout: why(''),
    repair: why(!alive(side, 'forge') ? 'кузню знищено' : !damaged(data, side).length && 'усе ціле'),
    move: why(!alive(side, 'wagon') && 'обоз знищено'),
  };
}

function readOrder(data, state, me, action) {
  const map = mapOf(data, state);
  const side = state.sides[me];
  const guns = gunsOf(side);
  const shots = [];
  for (const shot of Array.isArray(action.shots) ? action.shots.slice(0, 2) : []) {
    if (!shot || typeof shot !== 'object') throw bad('Незрозумілий постріл');
    if (!guns.includes(shot.gun) || shots.some((s) => s.gun === shot.gun)) throw bad('Ця батарея зараз не стріляє');
    if ([shot.a, shot.b].every((v) => String(v ?? '').trim() === '')) continue;
    try { shots.push({ gun: shot.gun, ...aim(map, state.mode, me, side.objects[shot.gun].at, shot) }); } catch (err) {
      if (!err.status) throw err;
      throw bad(guns.length > 1 ? `${data.objects[shot.gun].name}. ${err.message}` : err.message);
    }
  }
  if (shots.length > side.powder) throw bad(`Пороху лише на ${side.powder} постр.`);
  let camp = null;
  if (action.camp) {
    const { type, target, at } = action.camp;
    if (!CAMP.includes(type)) throw bad('Невідомий наказ табору');
    const closed = campOptions(data, state, me)[type];
    if (closed) throw bad(`Наказ неможливий: ${closed}`);
    camp = { type };
    if (type === 'repair') {
      if (!damaged(data, side).includes(target)) throw bad('Оберіть, що лагодити');
      camp.target = target;
    }
    if (type === 'move') {
      if (!STATIC.includes(target) || !alive(side, target)) throw bad('Оберіть, що перевезти');
      camp.target = target;
      camp.at = point(map, at, 'Покажіть на карті, куди перевезти');
      if (distance(camp.at, side.objects[target].at) > MOVE) throw bad(`За раунд обоз перевезе будівлю не далі ніж на ${metres(MOVE)} м`);
      const why = blocked(map, me, camp.at, others(side, target));
      if (why) throw bad(`Сюди не можна: ${why}`);
    }
  }
  return { shots, camp };
}
// Точка з екрана: частки ширини й висоти карти.
function point(map, at, message) {
  if (!at || ![at.x, at.y].every((v) => typeof v === 'number' && v >= 0 && v <= 1)) throw bad(message);
  return [Math.round((at.x * map.size[0]) / 10) * 10, Math.round(((1 - at.y) * map.size[1]) / 10) * 10];
}

// ------------------------------------------------------------- Розбір промаху
function diagnose(data, state, me, shot, before) {
  const map = mapOf(data, state);
  const foe = state.sides[1 - me];
  const from = state.sides[me].objects[shot.gun].at;
  const seen = KINDS.filter((k) => foe.objects[k].hp > 0 && foe.objects[k].seen).map((k) => ({ k, name: data.objects[k].name, at: foe.objects[k].at }));
  const close = (p, tolerance = NEAR) => seen.find((t) => distance(t.at, p) <= tolerance);
  const old = seen.find((t) => SPEED[t.k] && distance(before[t.k], shot.at) <= NEAR);
  if (old) return { mistake: 'не врахували рух цілі', hint: `«${old.name}» був тут на початку раунду, але вже від'їхав на ${SPEED[old.k]} м. Стріляйте з випередженням: куди показує стрілка.` };
  const [x, y] = shot.at;
  if (state.mode === 'polar') {
    const az = azimuth(from, shot.at);
    const dist = distance(from, shot.at);
    let t = close(byPolar(from, az + 180, dist));
    if (t) return { mistake: 'зворотний азимут', hint: `Відстань до цілі «${t.name}» правильна, а напрямок протилежний: азимут відрізняється на 180°.` };
    t = close(byPolar(from, 360 - az, dist));
    if (t) return { mistake: 'азимут проти годинникової стрілки', hint: `Азимут відлічують від півночі за годинниковою стрілкою, а ви рахували навпаки. Ціль — «${t.name}».` };
  } else {
    const t = close([y, x]);
    if (t) return { mistake: 'переплутано координати', hint: `Схоже, ви переплутали координати місцями. Ціль — «${t.name}».` };
    for (const [dx, dy, line] of [[1000, 0, 'вертикальну'], [-1000, 0, 'вертикальну'], [0, 1000, 'горизонтальну'], [0, -1000, 'горизонтальну']]) {
      const k = close([x + dx, y + dy], DIRECT);
      if (k) return { mistake: 'помилка на квадрат сітки', hint: `До цілі «${k.name}» рівно 1 км. Перевірте, яку ${line} лінію сітки ви взяли.` };
    }
  }
  const near = seen.map((t) => ({ ...t, d: distance(t.at, shot.at) })).sort((a, b) => a.d - b.d)[0];
  if (!near || near.d > 1200) return { mistake: '', hint: 'Поруч немає жодної відомої цілі.' };
  const parts = [[shot.at[1] - near.at[1], 'північніше', 'південніше'], [shot.at[0] - near.at[0], 'східніше', 'західніше']]
    .filter(([v]) => Math.abs(v) >= 50).map(([v, plus, minus]) => `на ${metres(Math.round(Math.abs(v) / 50) * 50)} м ${v > 0 ? plus : minus}`);
  let mistake = 'неточно виміряно координати';
  if (state.mode === 'polar') {
    const turn = Math.abs(((azimuth(from, near.at) - azimuth(from, shot.at) + 540) % 360) - 180);
    mistake = (turn * Math.PI * distance(from, near.at)) / 180 > Math.abs(distance(from, near.at) - distance(from, shot.at)) ? 'неточний азимут' : 'неточна відстань';
  }
  return { mistake, hint: `Ядро впало ${parts.join(' і ')} від цілі «${near.name}».` };
}

// ------------------------------------------------------------- Раунд
const score = (data, side) => destroyed(side).reduce((sum, k) => sum + data.objects[k].value, 0);

function strike(data, state, victim, shot, random) {
  const map = mapOf(data, state);
  const side = state.sides[victim];
  const effects = [];
  const hurt = (key, amount, how) => {
    const o = side.objects[key];
    if (o.hp <= 0) return;
    o.hp = Math.max(0, o.hp - amount);
    o.seen = true;
    effects.push({ key, name: data.objects[key].name, how, destroyed: o.hp === 0, text: o.hp === 0 ? data.objects[key].lost : '' });
    if (key === 'depot' && o.hp === 0) {
      if (side.powder >= 3) for (const k of KINDS) if (k !== 'depot' && distance(side.objects[k].at, o.at) <= BLAST) hurt(k, 1, 'blast');
      side.powder = Math.min(side.powder, POWDER.ruined);
    }
  };
  // Відстані міряємо до початку змін: ставка може переїхати одразу після влучання.
  const reach = KINDS.map((k) => [k, distance(side.objects[k].at, shot.at)]).filter(([, d]) => d <= NEAR).sort((a, b) => a[1] - b[1]);
  for (const [key, d] of reach) hurt(key, d <= DIRECT ? 2 : 1, d <= DIRECT ? 'direct' : 'near');
  if (side.objects.hq.hp > 0 && effects.some((e) => e.key === 'hq')) {
    side.objects.hq.at = freePlace(map, victim, others(side, 'hq'), random);
    side.objects.hq.seen = false;
    effects.filter((e) => e.key === 'hq').at(-1).text = 'Ставка вціліла й перебирається на нове місце.';
  }
  return effects;
}

function circle(map, at, r, random) {
  const turn = random() * 2 * Math.PI;
  const off = Math.sqrt(random()) * r * 0.8;
  return { at: [at[0] + Math.cos(turn) * off, at[1] + Math.sin(turn) * off].map((v, i) => Math.max(0, Math.min(map.size[i], Math.round(v)))), r };
}

function camp(data, state, me, order, random) {
  const map = mapOf(data, state);
  const side = state.sides[me];
  const foe = state.sides[1 - me];
  const name = (k) => `«${data.objects[k].name}»`;
  if (order.type === 'powder') { side.powder = Math.min(limitOf(side), side.powder + 1); return 'Привезли ще одну бочку пороху.'; }
  if (order.type === 'repair') {
    if (!alive(side, 'forge')) return 'Кузню щойно знищили: полагодити не встигли.';
    const o = side.objects[order.target];
    if (o.hp <= 0) return `${name(order.target)} лагодити вже пізно.`;
    o.hp = Math.min(data.objects[order.target].hp, o.hp + 1);
    return `Полагоджено: ${name(order.target)}.`;
  }
  if (order.type === 'move') {
    if (!alive(side, 'wagon')) return 'Обоз щойно знищили: перевезти не вдалося.';
    const o = side.objects[order.target];
    if (o.hp <= 0) return `${name(order.target)} перевозити вже пізно.`;
    // Ставка могла переїхати сама; її нове місце важливіше.
    if (blocked(map, me, order.at, others(side, order.target))) return `Місце для ${name(order.target)} уже зайняте.`;
    Object.assign(o, { at: order.at, seen: false });
    return `Перевезено: ${name(order.target)}. Ворог більше не знає, де це.`;
  }
  const unseen = KINDS.filter((k) => foe.objects[k].hp > 0 && !foe.objects[k].seen);
  const targets = destroyed(foe).length >= HQ_AFTER || unseen.length === 1 ? unseen : unseen.filter((k) => k !== 'hq');
  if (!targets.length) return 'Розвідники нічого нового не знайшли.';
  const key = pick(targets, random);
  if (alive(side, 'tower')) { foe.objects[key].seen = true; return `Розвідники знайшли: ${name(key)}. Позначено на карті.`; }
  side.smoke.push({ ...circle(map, foe.objects[key].at, 500, random), kind: 'scout' });
  return 'Без вежі розвідники показали лише приблизний район.';
}

function resolve(data, state, { random = Math.random } = {}) {
  const map = mapOf(data, state);
  const before = state.sides.map((s) => ({ wagon: s.objects.wagon.at, boat: s.objects.boat.at }));
  // Звідки стріляли: гармату цього ж раунду можуть знищити, а ставка — переїхати.
  const guns = state.sides.map((s) => s.order.shots.map((shot) => s.objects[shot.gun].at));
  state.sides.forEach((s, i) => { for (const k of ['wagon', 'boat']) if (alive(s, k)) s.objects[k] = ride(map, i, k, s.objects[k]); });
  const reports = state.sides.map((s, me) => ({
    round: state.round, skipped: s.order.skipped || false,
    shots: s.order.shots.map((shot, i) => ({ gun: shot.gun, from: guns[me][i], at: shot.at, text: shot.text, ...(() => {
      // Підказку рахуємо до влучань цього раунду, щоб вона не залежала від порядку пострілів.
      const foe = state.sides[1 - me];
      const hit = KINDS.some((k) => foe.objects[k].hp > 0 && distance(foe.objects[k].at, shot.at) <= NEAR);
      return hit ? {} : diagnose(data, state, me, shot, before[1 - me]);
    })() })),
  }));
  // Порох на свої постріли обоє витратили ще до того, як упали ядра.
  state.sides.forEach((s) => { s.smoke = []; s.powder -= s.order.shots.length; });
  state.sides.forEach((s, me) => {
    s.order.shots.forEach((shot, i) => {
      const effects = strike(data, state, 1 - me, shot, random);
      const r = reports[me].shots[i];
      // Два ядра могли влучити в те саме: друге впало вже на руїни.
      r.effects = effects;
      s.stats.shots += 1;
      if (effects.length) s.stats.hits += 1;
      if (effects.some((e) => e.how === 'direct')) s.stats.direct += 1;
      if (r.mistake) s.stats.mistakes[r.mistake] = (s.stats.mistakes[r.mistake] || 0) + 1;
      s.fired = [...s.fired, { at: shot.at, round: state.round, hit: effects.length > 0 }].slice(-6);
    });
  });
  state.sides.forEach((s, me) => {
    const foe = state.sides[1 - me];
    s.order.shots.forEach((shot, i) => {
      if (alive(s, shot.gun) && !s.objects[shot.gun].seen && distance(s.objects[shot.gun].at, guns[me][i]) === 0) foe.smoke.push({ ...circle(map, guns[me][i], alive(foe, 'boat') ? 250 : 500, random), kind: 'smoke' });
    });
  });
  // Розвідка — після перевезень і ремонту обох, інакше одна зі сторін мала б перевагу.
  for (const scouts of [false, true]) {
    state.sides.forEach((s, me) => { if (s.order.camp && (s.order.camp.type === 'scout') === scouts) reports[me].camp = camp(data, state, me, s.order.camp, random); });
  }
  state.sides.forEach((s, me) => {
    reports[me].camp ||= '';
    const income = alive(s, 'wagon') ? 2 : 1;
    s.powder = Math.min(limitOf(s), s.powder + income);
  });
  state.sides.forEach((s, me) => {
    reports[me].incoming = reports[1 - me].shots.map(({ from, at, effects }) => ({ from, at, effects }));
    s.report = reports[me];
    s.missed = s.order.skipped ? s.missed + 1 : 0;
    Object.assign(s, { ready: false, order: null });
  });
  const lost = state.sides.map((s) => !alive(s, 'hq'));
  const away = state.sides.map((s) => s.missed >= MISSED);
  if (lost.some(Boolean)) finish(state, lost[0] && lost[1] ? byScore(data, state) : lost[0] ? 1 : 0, 'hq');
  else if (away.some(Boolean)) finish(state, away[0] && away[1] ? null : away[0] ? 1 : 0, 'away');
  else if (state.round >= data.rounds) finish(state, byScore(data, state), 'rounds');
  else state.round += 1;
  return state;
}
const byScore = (data, state) => { const [a, b] = [1, 0].map((i) => score(data, state.sides[i])); return a === b ? null : a > b ? 0 : 1; };
function finish(state, winner, reason) { Object.assign(state, { phase: 'over', done: true, winner, reason }); }

// ------------------------------------------------------------- Дії гравця
function advance(data, state, options) {
  if (!state.sides.every((s) => s.ready)) return state;
  if (state.phase === 'placing') {
    Object.assign(state, { phase: 'battle', round: 1 });
    state.sides.forEach((s) => { s.ready = false; });
    return state;
  }
  return resolve(data, state, options);
}

function act(data, current, me, action, options = {}) {
  const { random = Math.random } = options;
  if (current.done) throw bad('Гру вже закінчено');
  const state = structuredClone(current);
  const side = state.sides[me];
  const map = mapOf(data, state);
  if (action?.type === 'surrender') { finish(state, 1 - me, 'surrender'); return state; }
  if (side.ready) throw bad('Наказ уже віддано, чекаємо на суперника');
  if (state.phase === 'placing') {
    if (action?.type === 'shuffle') { for (const [k, at] of Object.entries(scatter(map, me, random))) side.objects[k].at = at; return state; }
    if (action?.type === 'place') {
      if (!STATIC.includes(action.target)) throw bad('Оберіть будівлю');
      const at = point(map, action.at, 'Покажіть місце на карті');
      const why = blocked(map, me, at, others(side, action.target));
      if (why) throw bad(`Сюди не можна: ${why}`);
      side.objects[action.target].at = at;
      return state;
    }
    if (action?.type !== 'ready') throw bad('Спершу розставте будівлі');
    side.ready = true;
    return advance(data, state, options);
  }
  if (action?.type !== 'order') throw bad('Невідома дія');
  side.order = readOrder(data, state, me, action);
  // auto — браузер надіслав порожній наказ, бо час вийшов: гравець, схоже, пішов.
  if (action.auto === true && !side.order.shots.length && !side.order.camp) side.order.skipped = true;
  side.ready = true;
  return advance(data, state, options);
}

// Час вийшов: хто не встиг, пропускає раунд (або лишає розстановку як є).
function timeout(data, current, options = {}) {
  const state = structuredClone(current);
  if (state.done) return state;
  for (const s of state.sides) if (!s.ready) { s.ready = true; if (state.phase === 'battle') s.order = { shots: [], camp: null, skipped: true }; }
  return advance(data, state, options);
}

// ------------------------------------------------------------- Бот: знає лише те, що знав би гравець
function bot(data, current, me, level, options = {}) {
  const { random = Math.random } = options;
  const state = structuredClone(current);
  const side = state.sides[me];
  if (state.done || side.ready) return state;
  side.ready = true;
  if (state.phase === 'placing') return advance(data, state, options);
  const map = mapOf(data, state);
  const foe = state.sides[1 - me];
  const spread = LEVELS[level] || LEVELS.medium;
  const gauss = () => (random() + random() + random() - 1.5) * 1.4;
  const weight = { hq: 9, depot: 5, bat1: 4, bat2: 4 };
  const targets = KINDS.filter((k) => foe.objects[k].hp > 0 && foe.objects[k].seen)
    .map((k) => ({ at: SPEED[k] ? ride(map, 1 - me, k, foe.objects[k]).at : foe.objects[k].at, w: (weight[k] || 2) + random() * 4 }))
    .concat(side.smoke.map((c) => ({ at: c.at, w: 1 + random() * 4 }))).sort((a, b) => b.w - a.w);
  const shots = gunsOf(side).slice(0, side.powder).map((gun, i) => {
    const goal = targets[i % Math.max(1, targets.length)]?.at || freePlace(map, 1 - me, [], random);
    // Випадкова похибка; у воду чи на свій берег бот не цілиться.
    let at = goal.map((v, c) => Math.round(Math.max(0, Math.min(map.size[c], v + gauss() * spread))));
    if (ownBank(map, me, at) && toRiver(map, at) > NEAR) at = goal;
    return { gun, at, text: textOf(map, state.mode, at, side.objects[gun].at) };
  });
  const open = campOptions(data, state, me);
  const broken = damaged(data, side);
  let order = null;
  if (!open.scout) {
    if (!open.repair && random() < 0.5) order = { type: 'repair', target: broken.includes('hq') ? 'hq' : pick(broken, random) };
    else if (side.powder < 3 && !open.powder) order = { type: 'powder' };
    else order = { type: 'scout' };
  }
  side.order = { shots, camp: order };
  return advance(data, state, options);
}

// ------------------------------------------------------------- Що бачить гравець
function view(data, state, me) {
  const map = mapOf(data, state);
  const [W, H] = map.size;
  const side = state.sides[me];
  const foe = state.sides[1 - me];
  const place = ([x, y]) => ({ x: x / W, y: 1 - y / H });
  const course = (owner, k) => {
    if (!SPEED[k] || owner.objects[k].hp <= 0) return null;
    const i = state.sides.indexOf(owner);
    const o = owner.objects[k];
    const route = routeOf(map, i, k);
    const step = o.d + o.dir * 60 > route.to || o.d + o.dir * 60 < route.from ? -o.dir : o.dir;
    const b = along(route.line, o.d + step * 60);
    const a = along(route.line, o.d);
    const len = distance(a, b) || 1;
    return { dx: (b[0] - a[0]) / len, dy: -(b[1] - a[1]) / len, speed: SPEED[k] };
  };
  const info = (k) => ({ key: k, name: data.objects[k].name, icon: data.objects[k].icon, about: data.objects[k].about, max: data.objects[k].hp });
  const grid = [];
  for (let x = 0; x <= W; x += 1000) grid.push({ axis: 'x', at: x / W, label: String(state.mode === 'xy' ? map.corner.y + x / 1000 : x / 1000) });
  for (let y = 0; y <= H; y += 1000) grid.push({ axis: 'y', at: 1 - y / H, label: String(state.mode === 'xy' ? map.corner.x + y / 1000 : y / 1000) });
  // Під час наведення за азимутом числа на сітці не потрібні й лише збивають.
  if (state.mode === 'polar') grid.forEach((g) => { g.label = ''; });
  const effect = (e) => ({ name: e.name, how: e.how, destroyed: e.destroyed, text: e.text });
  const r = side.report;
  return {
    phase: state.phase, mode: state.mode, side: me, round: state.round, rounds: data.rounds,
    map: { name: map.name, image: { src: `map-${state.map}.svg`, x: 0, y: 0, w: 1, h: 1 }, aspect: W / H, cm: W / (data.scale / 100), protractor: state.mode === 'polar', metres: W, grid,
      buoys: [0, 1].flatMap((i) => { const b = routeOf(map, i, 'boat'); return [b.from, b.to].map((d) => place(along(b.line, d))); }) },
    mine: KINDS.map((k) => ({ ...info(k), ...place(side.objects[k].at), hp: side.objects[k].hp, fixed: !STATIC.includes(k), known: side.objects[k].seen, course: course(side, k) })),
    // Про невідоме суперник не бачить нічого, крім того, що воно існує.
    foe: KINDS.map((k) => { const o = foe.objects[k]; const known = o.seen || state.done; return { ...info(k), known, dead: o.hp <= 0, ...(known ? { ...place(o.at), hp: o.hp, course: course(foe, k) } : {}) }; }),
    smoke: state.done ? [] : side.smoke.map((c) => ({ ...place(c.at), r: c.r / W, kind: c.kind })),
    fired: side.fired.map((f) => ({ ...place(f.at), hit: f.hit, last: f.round === r?.round })),
    powder: { value: side.powder, max: limitOf(side), income: alive(side, 'wagon') ? 2 : 1 },
    score: { mine: score(data, foe), foe: score(data, side) },
    ready: side.ready, foeReady: foe.ready,
    guns: state.phase === 'battle' ? gunsOf(side).map((k) => ({ key: k, name: k === 'hq' ? 'Мортира зі ставки' : data.objects[k].name, ...place(side.objects[k].at) })) : [],
    camp: state.phase === 'battle' ? campOptions(data, state, me) : {},
    report: r && {
      round: r.round, skipped: r.skipped, camp: r.camp,
      shots: r.shots.map((s) => ({ name: s.gun === 'hq' ? 'Мортира' : data.objects[s.gun].name, from: place(s.from), ...place(s.at), text: s.text, effects: s.effects.map(effect), hint: s.hint || '' })),
      // Звідки стріляли, гравець не знає: ядра прилітають з ворожого берега.
      incoming: r.incoming.map((s) => ({ from: place([me === 0 ? W : 0, s.at[1]]), ...place(s.at), effects: s.effects.map(effect) })),
    },
    result: state.done ? { win: state.winner === null ? null : state.winner === me, reason: state.reason, stats: side.stats, foeStats: foe.stats } : null,
  };
}

function validate(data) {
  const errors = [];
  for (const k of KINDS) for (const f of ['name', 'icon', 'hp', 'value', 'about', 'lost']) if (!data.objects?.[k]?.[f]) errors.push(`objects.${k}: немає поля ${f}`);
  if (!(data.rounds > 0)) errors.push('rounds: потрібна кількість раундів');
  if (!Object.keys(data.maps || {}).length) errors.push('потрібна хоча б одна карта в maps');
  for (const [key, map] of Object.entries(data.maps || {})) {
    if (!map.name || !map.size || !map.corner || !map.river || map.roads?.length !== 2) { errors.push(`maps.${key}: потрібні name, size, corner, river і дві дороги (roads)`); continue; }
    [0, 1].forEach((side) => {
      if (map.roads[side].some((p) => !ownBank(map, side, p) || toRiver(map, p) < NEAR)) errors.push(`maps.${key}: дорога ${side} має бути на своєму березі`);
      try { for (let i = 0; i < 20; i += 1) scatter(map, side, Math.random); } catch (err) { errors.push(`maps.${key}: ${err.message}`); }
    });
  }
  return errors;
}

const images = (data) => Object.fromEntries(Object.entries(data.maps).map(([key, map]) => [`map-${key}.svg`, mapSvg(map)]));

module.exports = { key: 'duel', graded: false, file: 'duel.json', MODES, LEVELS: Object.keys(LEVELS), create, act, timeout, bot, view, validate, images, score, ride, blocked, distance };
