// «Гармата»: учень знімає координати цілі з карти й стріляє, бот стріляє у відповідь.
// Карти й завдання — дані (library/<гра>/cannon.json, формат — у README.md), тут — правила:
// де стоять цілі, куди впало ядро, у чому помилка, як цілиться бот і скільки це балів.
//
// Режими завдань (mode):
//   geo    — широта й довгота (windows, цілі зі списків spots; з tracks ціль рухається);
//   xy     — прямокутні координати на топокарті;
//   polar  — азимут і відстань від гармати;
//   relief — те саме, але гармата б'є прямо: треба ще обрати позицію, з якої ціль не затуляє пагорб.
//
// Функції чисті: стан → новий стан. Бали: 3 за влучання першим пострілом, 2 — другим, 1 — третім.
const { sight, profile, mapSvg } = require('./terrain');

const SHOTS = 3;
const WALLS = 3;
const POSITIONS = ['А', 'Б', 'В'];
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const pick = (list, random) => list[Math.floor(random() * list.length)];
const round = (n, d = 4) => Number(n.toFixed(d));
const num = (n) => String(round(n, 2)).replace('.', ',').replace('-', '−');
const list = (v) => (Array.isArray(v) ? v : []);
const missionOf = (data, s) => data.missions[s.mission];
const targetOf = (s) => s.targets[s.mission][s.target];
const isGeo = (mission) => mission.mode === 'geo';
const usesTerrain = (mission) => mission.mode === 'relief';

// ------------------------------------------------------------- Географічні координати
const latText = (v) => (v === 0 ? '0° ш. (екватор)' : `${num(Math.abs(v))}° ${v > 0 ? 'пн.' : 'пд.'} ш.`);
const lonText = (v) => (v === 0 ? '0° д. (нульовий меридіан)' : `${num(Math.abs(v))}° ${v > 0 ? 'сх.' : 'зх.'} д.`);
const geoText = ([lat, lon]) => `${latText(lat)}, ${lonText(lon)}`;
const COURSES = { '1,0': 'північ', '-1,0': 'південь', '0,1': 'схід', '0,-1': 'захід' };
const courseOf = (t) => COURSES[t.course.join(',')];
const moved = (t, by) => (t.course ? [t.at[0] + t.course[0] * t.speed * by, t.at[1] + t.course[1] * t.speed * by] : t.at);

// ------------------------------------------------------------- Топокарта
const corner = (map) => [map.corner.y * 1000, map.corner.x * 1000];
const xyOf = (map, [e, n]) => ({ x: Math.round((corner(map)[1] + n) / 10) * 10, y: Math.round((corner(map)[0] + e) / 10) * 10 });
const metres = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');
const xyText = ({ x, y }) => `X = ${metres(x)}, Y = ${metres(y)}`;
const azimuth = (a, b) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const polarText = (az, dist) => `азимут ${Math.round(az) % 360}°, відстань ${metres(Math.round(dist / 10) * 10)} м`;
const turn = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

// ------------------------------------------------------------- Нова гра
function geoTarget(data, mission, used, random) {
  let key; let spot;
  // Не повторюємо карту двічі поспіль і ту саму точку двічі за гру.
  for (let i = 0; i < 60; i += 1) {
    key = pick(mission.windows, random);
    if (mission.windows.length > 1 && used.at(-1)?.map === key) continue;
    spot = pick(data.windows[key][mission.spots], random);
    if (!used.some((u) => u.map === key && Math.abs(u.at[0] - spot[0]) + Math.abs(u.at[1] - spot[1]) < data.windows[key].grid)) break;
  }
  const w = data.windows[key];
  const target = { map: key, at: spot.slice(0, 2) };
  if (mission.spots === 'tracks') Object.assign(target, { course: spot.slice(2), speed: w.grid, km: spot[2] !== 0 && random() < 0.6 });
  // Наша ескадра — подалі від цілі та її курсу.
  const far = list(w.cross).filter((c) => [0, 1, 2, 3].every((k) => distance(c, moved(target, k)) > w.grid * 1.8));
  target.positions = [pick(far.length ? far : w.cross, random)];
  return target;
}

function topoTarget(data, mission, used, random) {
  for (let i = 0; i < 4000; i += 1) {
    const key = mission.maps[used.length % mission.maps.length];
    const map = data.maps[key];
    const point = (margin) => map.size.map((s) => Math.round((margin + random() * (s - 2 * margin)) / 10) * 10);
    const at = point(350);
    // Не на самій лінії сітки: інакше незрозуміло, до якого квадрата належить ціль.
    if (at.some((v) => { const r = v % 1000; return r < 60 || r > 940; })) continue;
    if (used.some((u) => u.map === key && distance(u.at, at) < 900)) continue;
    const target = { map: key, at, positions: [] };
    const count = usesTerrain(mission) ? 3 : 1;
    for (let k = 0; k < 40 && target.positions.length < count; k += 1) {
      const p = point(300);
      const d = distance(p, at);
      if (d < 1100 || d > 3300 || target.positions.some((q) => distance(p, q) < 800)) continue;
      if (usesTerrain(mission)) {
        // Лише однозначні позиції: ціль або добре видно, або пагорб явно вищий.
        const s = sight(map, p, at);
        const open = s.hit === null && s.clearance > 9;
        if (!open && (s.clearance > -14 || s.rise < 10)) continue;
        const openNow = target.positions.filter((q) => sight(map, q, at).hit === null).length;
        if (open ? openNow >= 1 : target.positions.length - openNow >= 2) continue;
      }
      target.positions.push(p);
    }
    if (target.positions.length < count) continue;
    target.positions.sort((a, b) => a[0] - b[0]);
    return target;
  }
  throw new Error(`не вдалося розставити цілі: ${mission.key}`);
}

function create(data, { random = Math.random } = {}) {
  const targets = data.missions.map((mission) => {
    const used = [];
    for (let i = 0; i < mission.targets; i += 1) used.push((isGeo(mission) ? geoTarget : topoTarget)(data, mission, used, random));
    return used;
  });
  return { step: 0, done: false, phase: 'brief', mission: 0, target: 0, walls: WALLS, points: 0, position: 0, shots: [], botShots: [], botAim: 0, last: null, answers: [], targets };
}

// ------------------------------------------------------------- Постріл
const number = (v, what) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[\s°]/g, '').replace(',', '.') || NaN);
  if (!Number.isFinite(n)) throw bad(`Введіть число: ${what}`);
  return n;
};

function geoShot(data, mission, state, action) {
  const target = targetOf(state);
  const lat = number(action.lat, 'широта');
  const lon = number(action.lon, 'довгота');
  if (lat < 0 || lat > 90) throw bad('Широта буває від 0° до 90°. Півкулю оберіть кнопкою.');
  if (lon < 0 || lon > 180) throw bad('Довгота буває від 0° до 180°. Півкулю оберіть кнопкою.');
  if (!['N', 'S'].includes(action.ns) && lat !== 0) throw bad('Оберіть широту: північна чи південна');
  if (!['E', 'W'].includes(action.ew) && lon !== 0) throw bad('Оберіть довготу: східна чи західна');
  const at = [action.ns === 'S' && lat ? -lat : lat, action.ew === 'W' && lon ? -lon : lon];
  const goal = moved(target, 1);
  const near = (a, b) => Math.abs(a - b) <= mission.tolerance;
  const both = (p, q) => near(p[0], q[0]) && near(p[1], q[1]);
  const abs = (p) => p.map(Math.abs);
  const hit = both(at, goal);
  let mistake = '';
  let hint = '';
  if (!hit) {
    const okLat = near(at[0], goal[0]);
    const okLon = near(at[1], goal[1]);
    if (target.course && both(at, target.at)) [mistake, hint] = ['стріляє туди, де корабель був', 'Ви влучили туди, де корабель був до пострілу. За час польоту ядра він пройшов перехід.'];
    else if (target.course && both(at, moved(target, -1))) [mistake, hint] = ['випередження в протилежний бік', 'Випередження відклали в протилежний бік: перевірте, куди пливе корабель.'];
    else if (both(abs(at), abs(goal))) {
      const wrong = [!okLat && 'широти', !okLon && 'довготи'].filter(Boolean).join(' і ');
      [mistake, hint] = ['не та півкуля', `Числа правильні, а півкуля для ${wrong} інша. Подивіться, у який бік від 0° зростають підписи.`];
    } else if (both(abs(at).reverse(), abs(goal))) [mistake, hint] = ['переплутано широту й довготу', 'Схоже, широту й довготу переплутано. Широту показують горизонтальні лінії (паралелі), довготу — вертикальні (меридіани).'];
    else if (okLat) [mistake, hint] = ['неточна довгота', 'Широта правильна, а довгота — ні.'];
    else if (okLon) [mistake, hint] = ['неточна широта', 'Довгота правильна, а широта — ні.'];
    else [mistake, hint] = ['неточні обидві координати', 'Не збігаються ні широта, ні довгота.'];
  }
  return { hit, mistake, hint, text: geoText(at), at };
}

function topoShot(data, mission, state, action) {
  const target = targetOf(state);
  const map = data.maps[target.map];
  const goal = target.at;
  const [cy, cx] = corner(map);
  let at; let text; let mistake = ''; let hint = ''; let fell; let blocked = null;
  const from = target.positions[state.position];

  if (mission.mode === 'xy') {
    const x = number(action.x, 'X');
    const y = number(action.y, 'Y');
    const example = `Координати — п'ять цифр: кілометри з підпису лінії та метри, напр. ${map.corner.x + 1} 250.`;
    if (Math.abs(x) < 1000 || Math.abs(y) < 1000 || Math.abs(x) > 99999 || Math.abs(y) > 99999) throw bad(example);
    at = [y - cy, x - cx];
    text = xyText({ x: Math.round(x), y: Math.round(y) });
    const okX = Math.abs(at[1] - goal[1]) <= mission.tolerance;
    const okY = Math.abs(at[0] - goal[0]) <= mission.tolerance;
    fell = at;
    if (!(okX && okY)) {
      const swapped = Math.abs(y - cx - goal[1]) <= 400 && Math.abs(x - cy - goal[0]) <= 400;
      const km = (d) => Math.abs(d) > mission.tolerance && Math.abs(Math.abs(d) - 1000) <= mission.tolerance;
      if (swapped) [mistake, hint] = ['переплутано X і Y', 'Схоже, X і Y переплутано. На топографічній карті X рахують на північ (підписи горизонтальних ліній), Y — на схід.'];
      else if ((okX || km(at[1] - goal[1])) && (okY || km(at[0] - goal[0]))) [mistake, hint] = ['помилка на квадрат сітки', 'Метри правильні, а кілометри — ні: візьміть підпис нижньої та лівої сторони саме того квадрата, де стоїть ціль.'];
      else if (okX) [mistake, hint] = ['неточний Y', 'X правильний, а Y — ні.'];
      else if (okY) [mistake, hint] = ['неточний X', 'Y правильний, а X — ні.'];
      else [mistake, hint] = ['неточні обидві координати', 'Не збігаються ні X, ні Y.'];
    }
    return { hit: okX && okY, mistake, hint, text, fell };
  }

  const az = number(action.azimuth, 'азимут');
  const dist = number(action.distance, 'відстань');
  if (az < 0 || az > 360) throw bad('Азимут буває від 0° до 360°');
  if (dist < 100 || dist > 9999) throw bad('Відстань — у метрах, від 100 до 9999');
  at = [from[0] + Math.sin((az * Math.PI) / 180) * dist, from[1] + Math.cos((az * Math.PI) / 180) * dist];
  text = `${target.positions.length > 1 ? `позиція ${POSITIONS[state.position]}, ` : ''}${polarText(az, dist)}`;
  fell = at;
  if (mission.mode === 'relief') {
    const s = sight(map, from, at);
    if (s.hit !== null) {
      fell = [0, 1].map((c) => from[c] + (at[c] - from[c]) * s.hit);
      blocked = Math.round((s.hit * s.dist) / 10) * 10;
    }
  }
  const hit = distance(fell, goal) <= mission.tolerance;
  if (!hit) {
    const trueAz = azimuth(from, goal);
    const trueDist = distance(from, goal);
    const okAz = turn(az, trueAz) <= 5;
    const okDist = Math.abs(dist - trueDist) <= Math.max(mission.tolerance, trueDist * 0.08);
    const hidden = mission.mode === 'relief' && sight(map, from, goal).hit !== null;
    if (hidden) [mistake, hint] = ['позиція за пагорбом', blocked && okAz ? `Ядро врізалося в схил за ${metres(blocked)} м від гармати. Із цієї позиції ціль затуляє пагорб.` : 'Навіть із точними даними звідси не влучити: ціль затуляє пагорб.'];
    else if (blocked !== null) [mistake, hint] = ['неточний азимут', `Ядро врізалося в схил за ${metres(blocked)} м від гармати: ви цілилися повз ціль.`];
    else if (okDist && turn(az, trueAz + 180) <= 6) [mistake, hint] = ['зворотний азимут', 'Відстань правильна, а напрямок протилежний: азимут міряють від гармати на ціль, а не навпаки.'];
    else if (okDist && turn(az, 360 - trueAz) <= 6) [mistake, hint] = ['кут проти годинникової стрілки', 'Відстань правильна, але кут відкладено проти годинникової стрілки.'];
    else if (okAz && !okDist) [mistake, hint] = ['неточна відстань', `Азимут правильний, а ядро ${dist > trueDist ? 'перелетіло' : 'не долетіло'}. Перевірте: сантиметри на карті × 250 м.`];
    else if (okDist && !okAz) [mistake, hint] = ['неточний азимут', 'Відстань правильна, а азимут — ні.'];
    else if (okAz && okDist) [mistake, hint] = ['трохи неточно', 'Майже. Уточніть азимут і відстань.'];
    else [mistake, hint] = ['неточні азимут і відстань', 'Не збігаються ні азимут, ні відстань.'];
  }
  return { hit, mistake, hint, text, fell };
}

// Правильна відповідь і пояснення, як її отримати.
function solution(data, mission, state) {
  const target = targetOf(state);
  if (isGeo(mission)) {
    const [lat, lon] = moved(target, 1);
    const why = [];
    if (target.course) {
      why.push(`Перед пострілом корабель був у точці ${geoText(target.at)} і плив на ${courseOf(target)}.`);
      if (target.km) why.push(`${metres(target.speed * 111)} км : 111 км = ${target.speed}°.`);
      why.push(target.course[0] ? `Рух на ${courseOf(target)} змінює лише широту, на ${target.speed}°.` : `Рух на ${courseOf(target)} змінює лише довготу, на ${target.speed}°.`);
    } else {
      why.push(lat === 0 ? 'Паралель із підписом 0° — екватор.' : `Широта ${num(Math.abs(lat))}°, числа на паралелях зростають ${lat > 0 ? 'вгору — це північна' : 'вниз — це південна'} широта.`);
      why.push(lon === 0 ? 'Меридіан із підписом 0° — нульовий.' : `Довгота ${num(Math.abs(lon))}°, числа на меридіанах зростають ${lon > 0 ? 'праворуч — це східна' : 'ліворуч — це західна'} довгота.`);
    }
    return { correct: geoText([lat, lon]), why: why.join(' ') };
  }
  const map = data.maps[target.map];
  if (mission.mode === 'xy') {
    const { x, y } = xyOf(map, target.at);
    const part = (v) => `${Math.floor(v / 1000)} км і ще ${num(round((v % 1000) / 250, 1))} см × 250 ≈ ${v % 1000} м`;
    return { correct: xyText({ x, y }), why: `X (від нижньої лінії квадрата): ${part(x)}. Y (від лівої лінії): ${part(y)}.` };
  }
  const clear = usesTerrain(mission) ? target.positions.findIndex((p) => sight(map, p, target.at).hit === null) : 0;
  const from = target.positions[clear];
  const d = distance(from, target.at);
  const sums = `На карті ${num(round(d / 250, 1))} см, в 1 см — 250 м, отже, приблизно ${metres(Math.round(d / 50) * 50)} м. Азимут — від півночі за годинниковою стрілкою: ${Math.round(azimuth(from, target.at)) % 360}°.`;
  if (!usesTerrain(mission)) return { correct: polarText(azimuth(from, target.at), d), why: sums };
  return {
    correct: `позиція ${POSITIONS[clear]}, ${polarText(azimuth(from, target.at), d)}`,
    why: `Лише з позиції ${POSITIONS[clear]} ціль видно: на шляху ядра немає горизонталей, вищих за обидва кінці. Від двох інших її затуляють пагорби — це видно на профілях. ${sums}`,
    profiles: target.positions.map((p, i) => ({ name: POSITIONS[i], open: i === clear, heights: profile(map, p, target.at) })),
  };
}

// ------------------------------------------------------------- Бот
// blind — навмання; ranging — третє ядро в ціль; sharp — друге. Зміна нашої позиції збиває приціл.
const BOTS = { blind: null, ranging: [0.2, 0.09, 0], sharp: [0.13, 0] };

function botFires(data, mission, state, random) {
  const plan = BOTS[mission.bot.type];
  const spread = plan ? plan[Math.min(state.botAim, plan.length - 1)] : (random() < 0.12 ? 0 : 0.08 + random() * 0.2);
  const hit = spread === 0;
  const angle = random() * 2 * Math.PI;
  const me = place(data, mission, state, targetOf(state).positions[state.position]);
  const shot = clampPoint({ x: me.x + Math.cos(angle) * spread, y: me.y + Math.sin(angle) * spread * me.aspect });
  state.botShots.push({ ...shot, hit });
  if (hit) {
    state.walls -= 1;
    // Після влучання ми відходимо, і боту треба прицілитися трохи наново.
    state.botAim = Math.min(1, (plan?.length || 1) - 1);
  } else state.botAim += 1;
  const text = hit ? `${mission.bot.name}: влучання! Ви втрачаєте одне укріплення.` : `${mission.bot.name}: ядро впало ${spread < 0.1 ? 'зовсім поруч' : spread < 0.15 ? 'неподалік' : 'далеко від вас'}.`;
  return { ...shot, hit, text };
}

// ------------------------------------------------------------- Положення на екрані (частки ширини й висоти карти)
function place(data, mission, state, at) {
  const t = targetOf(state);
  if (isGeo(mission)) {
    const [west, south, east, north] = data.windows[t.map].box;
    return { x: round((at[1] - west) / (east - west)), y: round((north - at[0]) / (north - south)), aspect: (east - west) / (north - south) };
  }
  const [w, h] = data.maps[t.map].size;
  return { x: round(at[0] / w), y: round(1 - at[1] / h), aspect: w / h };
}
function clampPoint({ x, y }) {
  const limit = (v) => round(Math.max(0.015, Math.min(0.985, v)));
  return { x: limit(x), y: limit(y), ...(x < 0 || y < 0 || x > 1 || y > 1 ? { out: true } : {}) };
}

// ------------------------------------------------------------- Хід
function resolve(data, mission, state, { hit, shotText, points }) {
  const { correct, why, profiles } = solution(data, mission, state);
  const n = state.shots.length;
  const first = state.shots[0];
  state.points += points;
  state.answers.push({
    scene: mission.key, title: mission.title, question: `${mission.title}: ціль ${state.target + 1}`,
    picked: hit && n === 1 ? shotText : `${first.text} — ${first.mistake}${hit ? `; влучання з ${n}-го пострілу` : ''}`,
    ...(hit && n === 1 ? {} : { mistake: first.mistake }),
    correct, right: hit && n === 1, why, points,
  });
  Object.assign(state.last, { correct, why, profiles: profiles || null, points });
  state.phase = 'report';
}

function skipMission(data, mission, state) {
  // Укріплення зруйновано: решту цілей цього завдання не зараховано.
  for (let i = state.target + 1; i < mission.targets; i += 1) {
    state.answers.push({ scene: mission.key, title: mission.title, question: `${mission.title}: ціль ${i + 1}`, picked: 'не встигли: укріплення зруйновано', correct: '—', right: false, why: 'Кожен промах дає ворогу ще один постріл.', points: 0 });
  }
  state.target = mission.targets - 1;
}

function fire(data, mission, state, action, random) {
  if (usesTerrain(mission)) {
    const position = Number(action.position);
    if (!targetOf(state).positions[position]) throw bad('Оберіть позицію гармати');
    if (position !== state.position) { state.position = position; state.botAim = 0; state.botShots = []; }
  }
  const shot = (isGeo(mission) ? geoShot : topoShot)(data, mission, state, action);
  const target = targetOf(state);
  const spot = clampPoint(place(data, mission, state, isGeo(mission) ? shot.at : shot.fell));
  state.shots.push({ ...spot, text: shot.text, mistake: shot.mistake, hit: shot.hit, position: state.position });
  state.last = { hit: shot.hit, text: shot.text, hint: shot.hint, shot: spot, bot: null };
  // Корабель пройшов перехід, поки летіло ядро.
  if (target.course) state.last.movedTo = clampPoint(place(data, mission, state, moved(target, 1)));
  const n = state.shots.length;
  if (shot.hit) resolve(data, mission, state, { hit: true, shotText: shot.text, points: SHOTS + 1 - n });
  else if (n >= SHOTS) {
    state.last.escaped = true;
    resolve(data, mission, state, { hit: false, points: 0 });
  } else {
    state.last.bot = botFires(data, mission, state, random);
    if (state.walls <= 0) {
      state.last.ruined = true;
      resolve(data, mission, state, { hit: false, points: 0 });
      skipMission(data, mission, state);
    }
  }
  if (target.course) target.at = moved(target, 1);
  if (state.phase === 'report' && state.target === mission.targets - 1 && state.mission === data.missions.length - 1) state.done = true;
}

function next(data, state) {
  const mission = missionOf(data, state);
  if (state.phase === 'brief') state.phase = 'aim';
  else if (state.phase === 'report') {
    Object.assign(state, { shots: [], botShots: [], position: 0, last: null });
    if (state.target + 1 < mission.targets) Object.assign(state, { target: state.target + 1, phase: 'aim' });
    else Object.assign(state, { mission: state.mission + 1, target: 0, walls: WALLS, botAim: 0, phase: 'brief' });
  } else throw bad('Спершу вистріліть');
}

function act(data, current, action, { random = Math.random } = {}) {
  const state = structuredClone(current);
  if (state.done) throw bad('Гру вже закінчено');
  if (action?.type === 'next') next(data, state);
  else if (action?.type === 'fire' && state.phase === 'aim') fire(data, missionOf(data, state), state, action, random);
  else throw bad('Невідома дія');
  state.step += 1;
  return state;
}

// ------------------------------------------------------------- Що бачить учень
function gridOf(data, mission, state) {
  const t = targetOf(state);
  const lines = [];
  if (isGeo(mission)) {
    const w = data.windows[t.map];
    const [west, south, east, north] = w.box;
    // Букв півкуль на підписах немає навмисно: їх учень визначає за тим, куди зростають числа.
    for (let lon = Math.ceil(west / w.grid) * w.grid; lon <= east; lon += w.grid) lines.push({ axis: 'x', at: round((lon - west) / (east - west)), label: `${Math.abs(lon)}°`, strong: lon === 0 });
    for (let lat = Math.ceil(south / w.grid) * w.grid; lat <= north; lat += w.grid) lines.push({ axis: 'y', at: round((north - lat) / (north - south)), label: `${Math.abs(lat)}°`, strong: lat === 0 });
    return lines;
  }
  const map = data.maps[t.map];
  const [w, h] = map.size;
  for (let e = 0; e <= w; e += 1000) lines.push({ axis: 'x', at: round(e / w), label: String(map.corner.y + e / 1000) });
  for (let n = 0; n <= h; n += 1000) lines.push({ axis: 'y', at: round(1 - n / h), label: String(map.corner.x + n / 1000) });
  return lines;
}

function mapView(data, mission, state) {
  const t = targetOf(state);
  const grid = gridOf(data, mission, state);
  if (isGeo(mission)) {
    const w = data.windows[t.map];
    const [west, south, east, north] = w.box;
    const [iw, is, ie, inorth] = w.imageBox;
    const fx = (lon) => round((lon - west) / (east - west), 5);
    const fy = (lat) => round((north - lat) / (north - south), 5);
    return { name: w.name, aspect: round((east - west) / (north - south)), grid, image: { src: w.image, x: fx(iw), y: fy(inorth), w: round(fx(ie) - fx(iw), 5), h: round(fy(is) - fy(inorth), 5) } };
  }
  const map = data.maps[t.map];
  return {
    name: `Масштаб 1 : ${metres(data.scale)}`, aspect: round(map.size[0] / map.size[1]), grid,
    image: { src: `map-${t.map}.svg`, x: 0, y: 0, w: 1, h: 1 },
    // Скільки сантиметрів карти вміщається в її ширині — для лінійки.
    cm: round((map.size[0] * 100) / data.scale), protractor: mission.mode !== 'xy',
  };
}

const maxPoints = (data) => data.missions.reduce((n, m) => n + m.targets * SHOTS, 0);
const percentOf = (data, state) => Math.round((state.points / maxPoints(data)) * 100);
const endingOf = (data, state) => [...data.endings].sort((a, b) => b.min - a.min).find((e) => percentOf(data, state) >= e.min);

function view(data, state) {
  const mission = missionOf(data, state);
  const t = targetOf(state);
  const { bot } = mission;
  const at = place(data, mission, state, t.at);
  return {
    step: state.step,
    theme: data.theme || {},
    phase: state.phase,
    mission: { index: state.mission, total: data.missions.length, title: mission.title, brief: mission.brief, howto: mission.howto, mode: mission.mode, bot: { name: bot.name, about: bot.about } },
    target: { n: state.target + 1, total: mission.targets },
    points: { value: state.points, max: maxPoints(data) },
    walls: { value: state.walls, max: WALLS },
    shotsLeft: SHOTS - state.shots.length,
    worth: Math.max(0, SHOTS - state.shots.length),
    map: mapView(data, mission, state),
    enemy: { x: at.x, y: at.y },
    course: t.course ? { dx: t.course[1], dy: -t.course[0], text: `Курс — на ${courseOf(t)}. За один перехід корабель проходить ${t.km ? `${metres(t.speed * 111)} км` : `${t.speed}°`}.` } : null,
    positions: t.positions.map((p, i) => { const q = place(data, mission, state, p); return { x: q.x, y: q.y, name: t.positions.length > 1 ? POSITIONS[i] : '' }; }),
    position: state.position,
    shots: state.shots.map(({ x, y, out, text, hit }) => ({ x, y, out: Boolean(out), text, hit })),
    botShots: state.botShots,
    last: state.last,
    ending: state.done ? (({ kind, title, text }) => ({ kind, title, text }))(endingOf(data, state)) : null,
    answers: state.done ? state.answers : [],
  };
}

function result(data, state) {
  const end = endingOf(data, state);
  return { percent: percentOf(data, state), right: state.points, total: maxPoints(data), ending: end.title, kind: end.kind, answers: state.answers };
}

// Малюнки, які рушій готує сам (адреса — як у звичайних малюнків гри).
const images = (data) => Object.fromEntries(Object.entries(data.maps || {}).map(([key, map]) => [`map-${key}.svg`, mapSvg(map)]));

function validate(data) {
  const errors = [];
  const fail = (where, message) => errors.push(`${where}: ${message}`);
  if (!list(data.missions).length) return ['missions: немає завдань'];
  if (!list(data.endings).some((e) => e.min === 0)) fail('endings', 'потрібна кінцівка з min: 0');
  for (const e of list(data.endings)) if (!['win', 'partial', 'lose'].includes(e.kind) || !e.title || !e.text) fail('endings', 'потрібні kind (win, partial, lose), title і text');
  for (const m of data.missions) {
    const where = m.key || '(без key)';
    for (const f of ['key', 'title', 'targets', 'tolerance']) if (!m[f]) fail(where, `немає ${f}`);
    if (!list(m.brief).length || !list(m.howto).length) fail(where, 'потрібні brief і howto (списки рядків)');
    if (!m.bot?.name || !Object.hasOwn(BOTS, m.bot?.type || '')) fail(where, `bot: потрібні name і type (${Object.keys(BOTS).join(', ')})`);
    if (m.mode === 'geo') {
      if (!list(m.windows).length) fail(where, 'немає windows');
      for (const w of list(m.windows)) {
        if (!data.windows?.[w]) fail(where, `немає вікна карти «${w}»`);
        else if (!list(data.windows[w][m.spots]).length) fail(where, `у вікні «${w}» немає місць для цілей (${m.spots}) — запустіть tools/build-cannon.mjs`);
      }
    } else if (['xy', 'polar', 'relief'].includes(m.mode)) {
      if (!list(m.maps).length) fail(where, 'немає maps');
      if (!data.scale) fail(where, 'немає scale');
      for (const k of list(m.maps)) if (!data.maps?.[k]) fail(where, `немає карти «${k}»`);
    } else fail(where, `невідомий mode «${m.mode}»`);
  }
  // Пробна гра покаже, чи вміщуються цілі й позиції на карті.
  if (!errors.length) try { create(data); } catch (err) { errors.push(err.message); }
  return errors;
}

module.exports = { key: 'cannon', graded: true, file: 'cannon.json', create, act, view, result, validate, images };
