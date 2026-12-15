import mongoose from "mongoose";
import { GeoQuizRun, GeoQuizSettings, Submission, Assignment } from "../../models/index.js";
import { HttpError, notFound } from "../../middleware/errors.js";
import { MAPS_CONFIG } from "./config.js";
import { loadMapRegions, isMapAvailable } from "./loader.js";
import { shuffle, toMark } from "../scoring.js";

// «Вгадай на карті»: каталог, налаштування, хід гри.
export const DEFAULTS = { normalLives: 5, hardLives: 3, hardTurnLimit: 15 };
const TURN_GRACE_MS = 3000; // запас на мережу: відповідь трохи після кінця часу ще зараховується

export async function getSettings() {
  const doc = await GeoQuizSettings.findOne({ key: "global" }).lean();
  const maps = new Map((doc?.maps || []).map((m) => [m.mapId, m]));
  return {
    normalLives: doc?.normalLives ?? DEFAULTS.normalLives,
    hardLives: doc?.hardLives ?? DEFAULTS.hardLives,
    hardTurnLimit: doc?.hardTurnLimit ?? DEFAULTS.hardTurnLimit,
    maps
  };
}

export function difficultyRules(settings, difficulty) {
  if (difficulty === "easy") return { lives: null, allowSkip: true, showLabels: true, turnLimit: 0 };
  if (difficulty === "hard") return { lives: settings.hardLives, allowSkip: false, showLabels: false, turnLimit: settings.hardTurnLimit };
  return { lives: settings.normalLives, allowSkip: false, showLabels: true, turnLimit: 0 };
}

export const mapTitle = (settings, id) => settings.maps.get(id)?.title || MAPS_CONFIG[id]?.title || id;

export function catalog(settings, { all = false } = {}) {
  return Object.values(MAPS_CONFIG)
    .filter((m) => all || settings.maps.get(m.id)?.enabled !== false)
    .filter((m) => isMapAvailable(m.id))
    .map((m) => {
      const own = settings.maps.get(m.id);
      return {
        id: m.id,
        category: m.category,
        flag: m.flag || "🌍",
        title: own?.title || m.title,
        subtitle: own?.subtitle || m.subtitle,
        defaultTitle: m.title,
        defaultSubtitle: m.subtitle,
        unitLabel: m.unitLabel,
        enabled: own?.enabled !== false
      };
    });
}

export function mapData(mapId) {
  const data = MAPS_CONFIG[mapId] ? loadMapRegions(mapId) : null;
  if (!data || data.missing) throw notFound("Карту");
  return data;
}

// Геометрія для браузера — без назв регіонів.
export function mapGeometry(mapId, settings) {
  const data = mapData(mapId);
  const own = settings.maps.get(mapId);
  return {
    id: mapId,
    title: own?.title || data.meta.title,
    subtitle: own?.subtitle || data.meta.subtitle,
    unitLabel: data.meta.unitLabel,
    mapStyle: data.meta.mapStyle || "political",
    geometryType: data.meta.geometryType || "polygon",
    regions: data.regions.map((r) => ({ id: r.id, d: r.d, x: r.labelX, y: r.labelY })),
    background: data.backgroundPaths || []
  };
}

const regionIndex = (id) => {
  const m = /^r(\d{1,4})$/.exec(String(id));
  return m ? Number(m[1]) : -1;
};

const elapsed = (run, now = new Date()) => Math.max(0, Math.round(((run.finishedAt || now) - run.startedAt) / 1000));

export function runView(run, now = new Date()) {
  const { regions } = mapData(run.mapId);
  const short = (i) => regions[i]?.shortName || regions[i]?.name || "";
  const ended = run.status !== "playing";
  const view = {
    id: run._id,
    mapId: run.mapId,
    difficulty: run.difficulty,
    status: run.status,
    total: run.total,
    solved: run.solved.map((i) => `r${i}`),
    // Підписи відгаданих регіонів; після гри — усіх, щоб можна було роздивитися карту.
    labels: Object.fromEntries((ended ? regions.map((_, i) => i) : run.solved).map((i) => [`r${i}`, short(i)])),
    missed: ended ? run.missed.map((i) => `r${i}`) : undefined,
    target: ended ? null : regions[run.order[0]]?.name || null,
    lives: run.lives,
    maxLives: run.maxLives,
    mistakes: run.mistakes,
    firstTry: run.firstTry,
    turnLimit: run.turnLimit,
    turnLeft: run.turnLimit && !ended ? Math.max(0, Math.ceil((run.turnStartedAt.getTime() + run.turnLimit * 1000 - now.getTime()) / 1000)) : 0,
    allowSkip: run.difficulty === "easy",
    showLabels: run.difficulty !== "hard",
    seconds: elapsed(run, now),
    percent: run.percent,
    assignment: run.assignment || null
  };
  if (ended && run.assignment) view.mark = toMark(run.percent);
  return view;
}

export async function startRun(user, mapId, difficulty, { assignment = null, submission = null } = {}) {
  const settings = await getSettings();
  if (!MAPS_CONFIG[mapId]) throw notFound("Карту");
  if (!assignment && settings.maps.get(mapId)?.enabled === false) throw new HttpError(403, "Учитель вимкнув цю карту");
  const { regions } = mapData(mapId);
  const rules = difficultyRules(settings, difficulty);
  return GeoQuizRun.create({
    user: user._id,
    school: user.school || null,
    grade: user.grade ?? null,
    classLetter: user.classLetter || "",
    mapId,
    difficulty,
    assignment: assignment?._id || null,
    submission: submission?._id || null,
    order: shuffle(regions.map((_, i) => i)),
    total: regions.length,
    lives: rules.lives,
    maxLives: rules.lives,
    turnLimit: rules.turnLimit
  });
}

export async function loadRun(id, user) {
  if (!mongoose.isValidObjectId(id)) throw notFound("Гру");
  const run = await GeoQuizRun.findOne({ _id: id, user: user._id });
  if (!run) throw notFound("Гру");
  return run;
}

const addMissed = (run, i) => { if (!run.missed.includes(i)) run.missed.push(i); };
const rotate = (run) => { if (run.order.length > 1) run.order = [...run.order.slice(1), run.order[0]]; };

function loseLife(run, now) {
  run.mistakes += 1;
  addMissed(run, run.order[0]);
  if (run.lives !== null) {
    run.lives = Math.max(0, run.lives - 1);
    if (run.lives === 0) return end(run, "failed", now);
  }
  return null;
}

async function end(run, status, now) {
  run.status = status;
  run.finishedAt = now;
  run.seconds = elapsed(run, now);
  run.percent = Math.round((run.firstTry / run.total) * 100);
  if (run.submission) {
    const sub = await Submission.findById(run.submission);
    if (sub && sub.status === "in_progress") {
      const assignment = await Assignment.findById(sub.assignment).select("dueAt");
      Object.assign(sub, {
        status: "checked",
        submittedAt: now,
        checkedAt: now,
        late: Boolean(assignment?.dueAt && now > assignment.dueAt),
        score: run.firstTry,
        maxScore: run.total,
        percent: run.percent,
        mark: toMark(run.percent)
      });
      await sub.save();
    }
  }
  return status;
}

const timedOut = (run, now, grace = 0) => run.turnLimit > 0 && now.getTime() > run.turnStartedAt.getTime() + run.turnLimit * 1000 + grace;

function assertPlaying(run) {
  if (run.status !== "playing") throw new HttpError(409, "Гру вже завершено");
}

async function save(run) {
  try {
    await run.save();
  } catch (err) {
    if (err instanceof mongoose.Error.VersionError) throw new HttpError(409, "Відповідь уже обробляється — спробуйте ще раз");
    throw err;
  }
}

// Учень натиснув на регіон.
export async function answer(run, regionId, now = new Date()) {
  assertPlaying(run);
  const { regions } = mapData(run.mapId);
  const clicked = regionIndex(regionId);
  if (clicked < 0 || clicked >= regions.length) throw new HttpError(400, "Невідомий регіон");
  if (run.solved.includes(clicked)) throw new HttpError(409, "Цей регіон уже відгадано");
  const target = run.order[0];
  const targetName = regions[target].name;
  // Час на хід вийшов ще до відповіді.
  if (timedOut(run, now, TURN_GRACE_MS)) {
    await loseLife(run, now);
    if (run.status === "playing") { rotate(run); run.turnStartedAt = now; }
    await save(run);
    return { result: "timeout", target: targetName, run: runView(run, now) };
  }
  let result;
  if (clicked === target) {
    result = "correct";
    run.solved.push(target);
    if (!run.missed.includes(target)) run.firstTry += 1;
    run.order = run.order.slice(1);
    run.turnStartedAt = now;
    if (!run.order.length) await end(run, "finished", now);
  } else {
    result = "wrong";
    await loseLife(run, now);
  }
  await save(run);
  return { result, target: targetName, clicked: regions[clicked].name, run: runView(run, now) };
}

// Легкий рівень: відкласти регіон на потім (без зарахування «з першої спроби»).
export async function skip(run, now = new Date()) {
  assertPlaying(run);
  if (run.difficulty !== "easy") throw new HttpError(400, "Пропуск є лише на легкому рівні");
  addMissed(run, run.order[0]);
  rotate(run);
  run.turnStartedAt = now;
  await save(run);
  return { run: runView(run, now) };
}

// Складний рівень: час на хід вийшов (браузер повідомляє, сервер перевіряє).
export async function timeout(run, now = new Date()) {
  assertPlaying(run);
  if (!run.turnLimit) throw new HttpError(400, "На цьому рівні немає обмеження часу");
  if (!timedOut(run, now, -1500)) return { result: "early", run: runView(run, now) };
  const { regions } = mapData(run.mapId);
  const targetName = regions[run.order[0]].name;
  await loseLife(run, now);
  if (run.status === "playing") { rotate(run); run.turnStartedAt = now; }
  await save(run);
  return { result: "timeout", target: targetName, run: runView(run, now) };
}

// Найкращий результат кожного гравця для карти й рівня.
export async function leaderboard(mapId, difficulty, { school = null, limit = 10 } = {}) {
  const match = { mapId, difficulty, status: { $in: ["finished", "failed"] } };
  if (school) match.school = school;
  const rows = await GeoQuizRun.aggregate([
    { $match: match },
    { $sort: { percent: -1, firstTry: -1, seconds: 1 } },
    { $group: { _id: "$user", run: { $first: "$$ROOT" }, games: { $sum: 1 } } },
    { $sort: { "run.percent": -1, "run.firstTry": -1, "run.seconds": 1 } },
    { $limit: limit },
    { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "user", pipeline: [{ $project: { name: 1, grade: 1, classLetter: 1, role: 1 } }] } },
    { $unwind: "$user" }
  ]);
  return rows.map((r) => ({
    user: r._id,
    name: r.user.name,
    grade: r.user.role === "student" ? r.user.grade : null,
    classLetter: r.user.classLetter || "",
    teacher: r.user.role === "admin",
    percent: r.run.percent,
    firstTry: r.run.firstTry,
    solved: r.run.solved.length,
    total: r.run.total,
    mistakes: r.run.mistakes,
    seconds: r.run.seconds,
    completed: r.run.status === "finished",
    games: r.games,
    at: r.run.finishedAt
  }));
}

// Незавершені ігри без завдання, покинуті понад добу тому, видаляються.
export async function cleanupRuns() {
  const cutoff = new Date(Date.now() - 86400_000);
  const res = await GeoQuizRun.deleteMany({ status: "playing", assignment: null, updatedAt: { $lt: cutoff } });
  return res.deletedCount;
}
