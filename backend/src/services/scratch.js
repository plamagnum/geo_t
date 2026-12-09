// Проєкти Scratch 3 (.sb3): читання й аналіз для автоматичної перевірки вимог.
// .sb3 — це ZIP-архів з project.json (спрайти, блоки) і файлами костюмів/звуків.
// Програму не виконуємо — лише аналізуємо її структуру, тож це безпечно робити на сервері.
import { unzipSync, strFromU8 } from "fflate";
import { HttpError } from "../middleware/errors.js";

export const MAX_SB3_BYTES = 30 * 1024 * 1024;
const MAX_PROJECT_JSON = 20 * 1024 * 1024;

// Блоки-«капелюшки», з яких починаються скрипти.
const HATS = new Set([
  "event_whenflagclicked", "event_whenkeypressed", "event_whenthisspriteclicked", "event_whenstageclicked",
  "event_whenbackdropswitchesto", "event_whengreaterthan", "event_whenbroadcastreceived", "event_whentouchingobject",
  "control_start_as_clone", "procedures_definition"
]);
const isHat = (opcode) => HATS.has(opcode) || /_when[A-Z]/.test(opcode);

// Вимоги, які може задати вчитель. count — що рахуємо: число в підсумку або кількість блоків з opcodes.
// min — мінімальна кількість (за замовчуванням 1).
export const REQUIREMENTS = {
  sprites: { label: "Спрайтів", total: "sprites", min: 2 },
  backdrops: { label: "Фонів", total: "backdrops", min: 2 },
  costumes: { label: "Костюмів в одного спрайта", total: "maxCostumes", min: 2 },
  sounds: { label: "Звуків у проєкті", total: "sounds", min: 1 },
  scripts: { label: "Скриптів", total: "scripts", min: 3 },
  blocks: { label: "Блоків у скриптах", total: "blocks", min: 10 },
  variables: { label: "Змінних", total: "variables", min: 1 },
  greenflag: { label: "Запуск зеленим прапорцем", opcodes: ["event_whenflagclicked"] },
  keys: { label: "Керування клавішами", opcodes: ["event_whenkeypressed", "sensing_keypressed"] },
  click: { label: "Реакція на клацання мишею", opcodes: ["event_whenthisspriteclicked", "event_whenstageclicked", "sensing_mousedown"] },
  motion: { label: "Рух спрайта", prefix: "motion_" },
  animation: { label: "Анімація (зміна костюма)", opcodes: ["looks_nextcostume", "looks_switchcostumeto"] },
  backdropSwitch: { label: "Зміна фону", opcodes: ["looks_switchbackdropto", "looks_switchbackdroptoandwait", "looks_nextbackdrop"] },
  say: { label: "Сказати / подумати", opcodes: ["looks_say", "looks_sayforsecs", "looks_think", "looks_thinkforsecs"] },
  sound: { label: "Відтворення звуку", opcodes: ["sound_play", "sound_playuntildone"] },
  loop: { label: "Цикл (повторити / завжди / повторювати до)", opcodes: ["control_repeat", "control_forever", "control_repeat_until", "control_while", "control_for_each"] },
  repeat: { label: "Цикл «повторити N разів»", opcodes: ["control_repeat"] },
  forever: { label: "Цикл «завжди»", opcodes: ["control_forever"] },
  repeatUntil: { label: "Цикл «повторювати до»", opcodes: ["control_repeat_until"] },
  condition: { label: "Умова (якщо … то)", opcodes: ["control_if", "control_if_else"] },
  ifElse: { label: "Розгалуження (якщо … то … інакше)", opcodes: ["control_if_else"] },
  variable: { label: "Робота зі змінною (задати / змінити)", opcodes: ["data_setvariableto", "data_changevariableby"] },
  list: { label: "Список", opcodes: ["data_addtolist", "data_deleteoflist", "data_deletealloflist", "data_insertatlist", "data_replaceitemoflist", "data_itemoflist", "data_lengthoflist", "data_listcontainsitem", "data_itemnumoflist"] },
  arithmetic: { label: "Арифметика (+ − × ÷)", opcodes: ["operator_add", "operator_subtract", "operator_multiply", "operator_divide", "operator_mod"] },
  compare: { label: "Порівняння (> < =)", opcodes: ["operator_gt", "operator_lt", "operator_equals"] },
  logic: { label: "Логічні оператори (і / або / не)", opcodes: ["operator_and", "operator_or", "operator_not"] },
  random: { label: "Випадкове число", opcodes: ["operator_random"] },
  strings: { label: "Робота з текстом (об’єднати, літера, довжина)", opcodes: ["operator_join", "operator_letter_of", "operator_length", "operator_contains"] },
  ask: { label: "Запитати й чекати (введення даних)", opcodes: ["sensing_askandwait"] },
  touching: { label: "Перевірка дотику", opcodes: ["sensing_touchingobject", "sensing_touchingcolor", "sensing_coloristouchingcolor"] },
  timer: { label: "Таймер", opcodes: ["sensing_timer", "sensing_resettimer"] },
  broadcast: { label: "Повідомлення (оповістити)", opcodes: ["event_broadcast", "event_broadcastandwait"] },
  clone: { label: "Клонування", opcodes: ["control_create_clone_of"] },
  procedure: { label: "Власний блок («Мої блоки»)", opcodes: ["procedures_definition"] },
  pen: { label: "Малювання пером", prefix: "pen_" },
  opcode: { label: "Блок з кодом", custom: true }
};

// Читає project.json з файлу .sb3. Помилки — зрозумілі учневі.
export function readProject(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new HttpError(400, "Це не файл проєкту Scratch. У Scratch оберіть «Файл → Зберегти на комп’ютер» і завантажте файл .sb3");
  }
  let files;
  try {
    files = unzipSync(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.length), {
      filter: (f) => {
        if (f.name !== "project.json") return false;
        if (f.originalSize > MAX_PROJECT_JSON) throw new HttpError(413, "Проєкт завеликий");
        return true;
      }
    });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "Файл пошкоджено — збережіть проєкт у Scratch ще раз");
  }
  if (!files["project.json"]) throw new HttpError(400, "У файлі немає проєкту Scratch (project.json)");
  let project;
  try {
    project = JSON.parse(strFromU8(files["project.json"]));
  } catch {
    throw new HttpError(400, "Файл пошкоджено — збережіть проєкт у Scratch ще раз");
  }
  if (project?.objName !== undefined || project?.children) {
    throw new HttpError(400, "Це проєкт Scratch 2. Відкрийте його в Scratch 3 і збережіть знову (.sb3)");
  }
  if (!Array.isArray(project?.targets) || !project.targets.some((t) => t?.isStage)) {
    throw new HttpError(400, "У файлі немає проєкту Scratch 3");
  }
  return project;
}

// Ідентифікатори блоків, на які посилається вхід: [тип, блок|значення, тінь].
function inputBlocks(input) {
  if (!Array.isArray(input)) return [];
  return input.slice(1).filter((v) => typeof v === "string");
}

// Підсумок проєкту: кількості й скільки разів ужито кожен блок (лише блоки в скриптах із «капелюшком»).
export function analyzeProject(project) {
  const totals = { sprites: 0, backdrops: 0, maxCostumes: 0, sounds: 0, scripts: 0, blocks: 0, looseBlocks: 0, variables: 0, lists: 0 };
  const opcodes = {};
  const sprites = [];
  for (const target of project.targets) {
    if (!target || typeof target !== "object") continue;
    const blocks = target.blocks && typeof target.blocks === "object" ? target.blocks : {};
    const costumes = Array.isArray(target.costumes) ? target.costumes.length : 0;
    totals.sounds += Array.isArray(target.sounds) ? target.sounds.length : 0;
    totals.variables += Object.keys(target.variables || {}).length;
    totals.lists += Object.keys(target.lists || {}).length;
    if (target.isStage) totals.backdrops = costumes;
    else {
      totals.sprites += 1;
      totals.maxCostumes = Math.max(totals.maxCostumes, costumes);
    }

    // Обхід від кожного «капелюшка»: наступні блоки, вкладені (SUBSTACK) і блоки у входах.
    const reached = new Set();
    const visit = (start) => {
      const stack = [start];
      while (stack.length) {
        const id = stack.pop();
        const b = blocks[id];
        if (!b || typeof b !== "object" || Array.isArray(b) || reached.has(id)) continue;
        reached.add(id);
        if (b.next) stack.push(b.next);
        Object.values(b.inputs || {}).forEach((input) => stack.push(...inputBlocks(input)));
      }
    };
    let scripts = 0;
    for (const [id, b] of Object.entries(blocks)) {
      if (b && typeof b === "object" && !Array.isArray(b) && b.topLevel && isHat(b.opcode)) {
        scripts += 1;
        visit(id);
      }
    }
    let count = 0;
    let loose = 0;
    for (const [id, b] of Object.entries(blocks)) {
      if (!b || typeof b !== "object" || Array.isArray(b) || b.shadow) continue;
      if (!reached.has(id)) { loose += 1; continue; }
      if (typeof b.opcode !== "string") continue;
      count += 1;
      opcodes[b.opcode] = (opcodes[b.opcode] || 0) + 1;
    }
    totals.scripts += scripts;
    totals.blocks += count;
    totals.looseBlocks += loose;
    sprites.push({ name: String(target.name || "").slice(0, 100), stage: Boolean(target.isStage), costumes, scripts, blocks: count });
  }
  return { totals, opcodes, sprites: sprites.slice(0, 60), extensions: Array.isArray(project.extensions) ? project.extensions.slice(0, 20).map(String) : [] };
}

export const requirementLabel = (r) => {
  const def = REQUIREMENTS[r.check];
  if (!def) return r.check;
  if (def.custom) return `${def.label} «${r.value}»`;
  if (def.total) return `${def.label}: щонайменше ${r.min ?? def.min}`;
  return (r.min ?? 1) > 1 ? `${def.label} — щонайменше ${r.min} раз(и)` : def.label;
};

// Скільки «одиниць» вимоги є в проєкті.
function measure(summary, r) {
  const def = REQUIREMENTS[r.check];
  if (!def) return 0;
  if (def.total) return summary.totals[def.total] || 0;
  const entries = Object.entries(summary.opcodes || {});
  if (def.custom) return summary.opcodes?.[r.value] || 0;
  if (def.prefix) return entries.filter(([op]) => op.startsWith(def.prefix)).reduce((s, [, n]) => s + n, 0);
  return def.opcodes.reduce((s, op) => s + (summary.opcodes?.[op] || 0), 0);
}

// Перевірка вимог: [{ label, passed, count, need }].
export function checkRequirements(summary, requirements = []) {
  return requirements.map((r) => {
    const def = REQUIREMENTS[r.check];
    const need = r.min ?? def?.min ?? 1;
    const count = summary ? measure(summary, r) : 0;
    return { label: requirementLabel(r), passed: Boolean(summary) && count >= need, count, need };
  });
}
