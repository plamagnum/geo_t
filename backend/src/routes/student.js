import { Router } from "express";
import express from "express";
import { z } from "zod";
import { Assignment, Submission, Test, MapWork, Question, GeoQuizRun } from "../models/index.js";
import { ah, parse, HttpError, notFound } from "../middleware/errors.js";
import { assignmentFilterFor, isAssignmentVisible, snapshot } from "../services/visibility.js";
import { finalMark, finalsFor, modeOf } from "../services/finalMarks.js";
import { startTestAttempt, syncAttempt, saveAnswers, advanceAttempt, finalizeAttempt, attemptView, timerOf, checkAnswer } from "../services/attempts.js";
import { saveDataUrlPng, removeUpload, memoryUpload, saveBuffer, cleanFileName } from "../services/uploads.js";
import { readProject, analyzeProject, MAX_SB3_BYTES } from "../services/scratch.js";
import { gameView, answerGame, hintGame, finishGame, GAME_HINTS } from "../services/games.js";
import notesRoutes from "./notes.js";
import { logActivity, touchClient } from "../services/activity.js";
import { startRun, runView, getSettings, mapTitle } from "../services/geoquiz/runs.js";
import { startPlay, syncPlay, runUrl } from "../services/play.js";

const router = Router();

router.use("/notes", notesRoutes);

// Звідки назва завдання: тест, контурна карта, гра або карта вікторини.
const sourceOf = (a, settings) => (a.kind === "test" ? a.test : a.kind === "map" ? a.mapWork : a.kind === "play" ? a.play : { title: mapTitle(settings, a.geoquiz?.map) });

const summary = (sub) => sub && ({
  id: sub._id,
  status: sub.status,
  attempt: sub.attempt,
  startedAt: sub.startedAt,
  submittedAt: sub.submittedAt,
  late: sub.late,
  mark: sub.mark,
  percent: sub.percent,
  comment: sub.comment,
  checkedAt: sub.checkedAt
});

// Список завдань учня зі станом виконання.
router.get("/assignments", ah(async (req, res) => {
  const now = new Date();
  const assignments = await Assignment.find(assignmentFilterFor(req.user, now))
    .populate("test", "title description questions settings")
    .populate("mapWork", "title baseMap palette instructions tasks maxScore")
    .sort({ dueAt: 1, createdAt: -1 });
  const subs = await Submission.find({ student: req.user._id, assignment: { $in: assignments.map((a) => a._id) } }).sort({ attempt: 1 });
  const settings = await getSettings();
  const byAssignment = new Map();
  subs.forEach((s) => {
    const key = String(s.assignment);
    if (!byAssignment.has(key)) byAssignment.set(key, []);
    byAssignment.get(key).push(s);
  });
  res.json({
    now,
    assignments: assignments
      .filter((a) => ({ test: a.test, map: a.mapWork, geoquiz: a.geoquiz, play: a.play })[a.kind])
      .map((a) => {
        const list = byAssignment.get(String(a._id)) || [];
        const source = sourceOf(a, settings);
        const hidden = a.kind === "test" && a.test.settings.showResults === "none";
        return {
          id: a._id,
          kind: a.kind,
          game: a.kind === "test" ? a.game || "" : "",
          subject: a.subject,
          title: a.title || source.title,
          note: a.note,
          availableFrom: a.availableFrom,
          dueAt: a.dueAt,
          allowLate: a.allowLate,
          test: a.kind === "test" ? {
            title: a.test.title,
            description: a.test.description,
            questionCount: a.test.questions.length,
            timer: timerOf(a.test),
            maxAttempts: a.test.settings.maxAttempts,
            finalMark: modeOf(a)
          } : undefined,
          mapWork: a.kind === "map" ? { title: a.mapWork.title, baseMap: a.mapWork.baseMap } : undefined,
          geoquiz: a.kind === "geoquiz" ? { map: a.geoquiz.map, difficulty: a.geoquiz.difficulty, attempts: a.geoquiz.attempts, finalMark: modeOf(a) } : undefined,
          play: a.kind === "play" ? { game: a.play.game, icon: a.play.icon, title: a.play.title, attempts: a.play.attempts, finalMark: modeOf(a) } : undefined,
          attempts: list.map((s) => (hidden ? { ...summary(s), mark: null, percent: null } : summary(s))),
          // Підсумкова оцінка за всі спроби (середня, найкраща чи остання — як задав учитель).
          final: hidden ? null : finalMark(list.filter((s) => s.status !== "in_progress"), modeOf(a))
        };
      })
  });
}));

async function loadVisibleAssignment(req) {
  const assignment = await Assignment.findById(req.params.id);
  if (!isAssignmentVisible(assignment, req.user)) throw notFound("Завдання");
  return assignment;
}

async function loadOwnSubmission(req) {
  const sub = await Submission.findOne({ _id: req.params.id, student: req.user._id });
  if (!sub) throw notFound("Роботу");
  return sub;
}

// ---------------------------------------------------------------- Тести
router.post("/assignments/:id/start", ah(async (req, res) => {
  const assignment = await loadVisibleAssignment(req);
  if (assignment.kind !== "test") throw new HttpError(400, "Це не тест");
  if (assignment.game) throw new HttpError(400, "Це завдання виконується у форматі гри");
  const sub = await startTestAttempt(assignment, req.user);
  const test = await Test.findById(assignment.test);
  const title = assignment.title || test.title;
  if (sub.status === "in_progress") {
    logActivity(req, "test_start", { assignment, submission: sub, title });
    await touchClient(sub, req);
  }
  res.json({ attempt: await attemptView(sub, test), title });
}));

// ---------------------------------------------------------------- Ігри
// Гра — тест у іншому вигляді (frontend/src/games/<ключ>/). Спроба й оцінка — як у тесті.
router.post("/assignments/:id/game", ah(async (req, res) => {
  const assignment = await loadVisibleAssignment(req);
  if (assignment.kind !== "test" || !assignment.game) throw new HttpError(400, "Це завдання не гра");
  const sub = await startTestAttempt(assignment, req.user, new Date(), { game: assignment.game });
  const test = await Test.findById(assignment.test).select("title settings.protectText");
  logActivity(req, "game_start", { assignment, submission: sub, title: assignment.title || test?.title || "" });
  await touchClient(sub, req);
  res.json({ title: assignment.title || test?.title || "", protectText: test?.settings?.protectText !== false, run: await gameView(sub) });
}));

async function loadOwnGame(req) {
  const sub = await loadOwnSubmission(req);
  if (!sub.game) throw new HttpError(400, "Це не гра");
  return sub;
}

router.post("/games/:id/answer", ah(async (req, res) => {
  const { question, selected } = parse(z.object({ question: z.string().max(40), selected: z.array(z.number().int().min(0)).max(50) }), req.body);
  const sub = await loadOwnGame(req);
  await touchClient(sub, req);
  res.json(await answerGame(sub, question, selected));
}));

router.post("/games/:id/hint", ah(async (req, res) => {
  const { question, type } = parse(z.object({ question: z.string().max(40), type: z.enum(GAME_HINTS) }), req.body);
  res.json(await hintGame(await loadOwnGame(req), question, type));
}));

router.post("/games/:id/finish", ah(async (req, res) => {
  const sub = await loadOwnGame(req);
  const wasOpen = sub.status === "in_progress";
  await touchClient(sub, req);
  const result = await finishGame(sub);
  if (wasOpen) logActivity(req, "game_finish", { assignment: sub.assignment, submission: sub });
  res.json(result);
}));

async function testFor(sub) {
  const assignment = await Assignment.findById(sub.assignment);
  const test = assignment && await Test.findById(assignment.test);
  if (!test) throw notFound("Тест");
  return { assignment, test };
}

router.get("/attempts/:id", ah(async (req, res) => {
  let sub = await loadOwnSubmission(req);
  if (sub.kind !== "test") throw new HttpError(400, "Це не тест");
  const { assignment, test } = await testFor(sub);
  sub = await syncAttempt(sub, test);
  res.json({ attempt: await attemptView(sub, test), title: assignment.title || test.title });
}));

// Відповідь: індекси варіантів (для match — −1 означає «не обрано») або текст.
const answerValue = z.union([
  z.array(z.number().int().min(-1)).max(50),
  z.string().max(500),
  // Тип program: код і результати тестів (null — код змінено після перевірки).
  z.object({ code: z.string().max(20000), passed: z.array(z.boolean()).max(50).nullable().optional() })
]);
const answersSchema = z.object({ answers: z.record(z.string(), answerValue) });

router.put("/attempts/:id/answers", ah(async (req, res) => {
  let sub = await loadOwnSubmission(req);
  const { test } = await testFor(sub);
  const { answers } = parse(answersSchema, req.body);
  await touchClient(sub, req);
  sub = await saveAnswers(sub, test, answers);
  res.json({ ok: true, status: sub.status });
}));

// Миттєва перевірка відповіді (зелений / червоний): після неї відповідь на це запитання змінити не можна.
router.post("/attempts/:id/check", ah(async (req, res) => {
  const sub = await loadOwnSubmission(req);
  const { test } = await testFor(sub);
  const { question, answer } = parse(z.object({ question: z.string().max(40), answer: answerValue }), req.body);
  await touchClient(sub, req);
  const result = await checkAnswer(sub, test, question, answer);
  res.json({ question: result.question });
}));

router.post("/attempts/:id/next", ah(async (req, res) => {
  let sub = await loadOwnSubmission(req);
  const { test } = await testFor(sub);
  if (timerOf(test).mode !== "perQuestion") throw new HttpError(400, "Цей тест не має таймера на запитання");
  const { question, selected } = parse(z.object({ question: z.string(), selected: answerValue.default([]) }), req.body);
  await touchClient(sub, req);
  sub = await advanceAttempt(sub, test, question, selected);
  res.json({ attempt: await attemptView(sub, test) });
}));

router.post("/attempts/:id/submit", ah(async (req, res) => {
  let sub = await loadOwnSubmission(req);
  const { test } = await testFor(sub);
  if (sub.status === "in_progress") {
    await touchClient(sub, req);
    logActivity(req, "test_submit", { assignment: sub.assignment, submission: sub });
    const body = answersSchema.partial().safeParse(req.body);
    if (body.success && body.data.answers) sub = await saveAnswers(sub, test, body.data.answers);
    sub = await finalizeAttempt(sub);
  }
  res.json({ attempt: await attemptView(sub, test) });
}));

// Проєкт Scratch: завантаження файлу .sb3 у відповідь на запитання (або видалення).
async function scratchItem(req, questionId) {
  let sub = await loadOwnSubmission(req);
  if (sub.kind !== "test") throw new HttpError(400, "Це не тест");
  const { test } = await testFor(sub);
  sub = await syncAttempt(sub, test);
  if (sub.status !== "in_progress") throw new HttpError(409, "Час вичерпано — тест уже здано");
  const index = sub.items.findIndex((i) => String(i.question) === String(questionId));
  if (index < 0) throw notFound("Запитання");
  if (timerOf(test).mode === "perQuestion" && index !== sub.cursor) throw new HttpError(409, "Час на це запитання вже вийшов");
  const q = await Question.findById(questionId).select("type");
  if (q?.type !== "scratch") throw new HttpError(400, "Це запитання не приймає файли");
  return { sub, test, item: sub.items[index] };
}

router.post("/attempts/:id/scratch", memoryUpload(MAX_SB3_BYTES), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, "Файл не отримано");
  const { sub, test, item } = await scratchItem(req, req.body.question);
  // Спершу перевіряємо, що це справді проєкт Scratch 3, і лише потім зберігаємо.
  const meta = analyzeProject(readProject(req.file.buffer));
  const old = item.text;
  item.text = await saveBuffer(req.file.buffer, "scratch", ".sb3");
  item.fileName = cleanFileName(req.file.originalname);
  item.meta = meta;
  sub.markModified("items");
  await sub.save();
  await removeUpload(old);
  res.json({ attempt: await attemptView(sub, test) });
}));

router.delete("/attempts/:id/scratch/:question", ah(async (req, res) => {
  const { sub, test, item } = await scratchItem(req, req.params.question);
  const old = item.text;
  item.text = "";
  item.fileName = "";
  item.meta = undefined;
  sub.markModified("items");
  await sub.save();
  await removeUpload(old);
  res.json({ attempt: await attemptView(sub, test) });
}));

// --------------------------------------------------------- Контурні карти
async function mapContext(req) {
  const assignment = await loadVisibleAssignment(req);
  if (assignment.kind !== "map") throw new HttpError(400, "Це не контурна карта");
  const mapWork = await MapWork.findById(assignment.mapWork);
  if (!mapWork) throw notFound("Контурну карту");
  return { assignment, mapWork };
}

const mapView = (assignment, mapWork, sub) => ({
  assignment: { id: assignment._id, title: assignment.title || mapWork.title, note: assignment.note, dueAt: assignment.dueAt, allowLate: assignment.allowLate },
  mapWork: { id: mapWork._id, title: mapWork.title, baseMap: mapWork.baseMap, palette: mapWork.palette || "default", instructions: mapWork.instructions, tasks: mapWork.tasks, maxScore: mapWork.maxScore },
  submission: sub ? { ...summary(sub), objects: sub.mapObjects || [], image: sub.mapImage } : null
});

const latestMapSubmission = (assignment, student) => Submission.findOne({ assignment: assignment._id, student: student._id }).sort({ attempt: -1 });

router.get("/assignments/:id/map", ah(async (req, res) => {
  const { assignment, mapWork } = await mapContext(req);
  res.json(mapView(assignment, mapWork, await latestMapSubmission(assignment, req.user)));
}));

const objectsSchema = z.array(z.record(z.string(), z.unknown())).max(3000);
const bigJson = express.json({ limit: "8mb" });

// Чернетка: зберігаємо позначки, поки учень працює.
router.put("/assignments/:id/map", bigJson, ah(async (req, res) => {
  const { assignment, mapWork } = await mapContext(req);
  const { objects } = parse(z.object({ objects: objectsSchema }), req.body);
  if (JSON.stringify(objects).length > 2_000_000) throw new HttpError(413, "Забагато позначок");
  let sub = await latestMapSubmission(assignment, req.user);
  if (sub && sub.status !== "in_progress" && sub.status !== "returned") throw new HttpError(409, "Роботу вже здано");
  if (!sub) sub = new Submission({ assignment: assignment._id, kind: "map", ...snapshot(req.user, assignment), attempt: 1 });
  sub.mapObjects = objects;
  sub.markModified("mapObjects");
  await sub.save();
  await touchClient(sub, req);
  res.json(mapView(assignment, mapWork, sub));
}));

router.post("/assignments/:id/map/submit", bigJson, ah(async (req, res) => {
  const { assignment, mapWork } = await mapContext(req);
  const { objects, image } = parse(z.object({ objects: objectsSchema, image: z.string() }), req.body);
  const now = new Date();
  if (assignment.dueAt && assignment.dueAt < now && !assignment.allowLate) throw new HttpError(403, "Термін здачі минув");
  let sub = await latestMapSubmission(assignment, req.user);
  if (sub && sub.status !== "in_progress" && sub.status !== "returned") throw new HttpError(409, "Роботу вже здано");
  if (!sub) sub = new Submission({ assignment: assignment._id, kind: "map", ...snapshot(req.user, assignment), attempt: 1 });
  const old = sub.mapImage;
  sub.mapImage = await saveDataUrlPng(image);
  await removeUpload(old);
  sub.mapObjects = objects;
  sub.markModified("mapObjects");
  sub.status = "submitted";
  sub.submittedAt = now;
  sub.late = Boolean(assignment.dueAt && now > assignment.dueAt);
  await sub.save();
  await touchClient(sub, req);
  logActivity(req, "map_submit", { assignment, submission: sub, title: assignment.title || mapWork?.title || "" });
  res.json(mapView(assignment, mapWork, sub));
}));

// ----------------------------------------------------- Вгадай на карті
// Кожна спроба — окрема робота з оцінкою за відсоток регіонів, відгаданих з першої спроби.
router.post("/assignments/:id/geoquiz", ah(async (req, res) => {
  const assignment = await loadVisibleAssignment(req);
  if (assignment.kind !== "geoquiz" || !assignment.geoquiz) throw new HttpError(400, "Це завдання не «Вгадай на карті»");
  const settings = await getSettings();
  const title = assignment.title || mapTitle(settings, assignment.geoquiz.map);
  const meta = { title, attempts: assignment.geoquiz.attempts, note: assignment.note, dueAt: assignment.dueAt };
  const open = await GeoQuizRun.findOne({ assignment: assignment._id, user: req.user._id, status: "playing" });
  if (open) return res.json({ assignment: { ...meta, used: await Submission.countDocuments({ assignment: assignment._id, student: req.user._id }) }, run: runView(open) });
  if (assignment.dueAt && assignment.dueAt < new Date() && !assignment.allowLate) throw new HttpError(403, "Термін здачі минув");
  const used = await Submission.countDocuments({ assignment: assignment._id, student: req.user._id });
  if (used >= assignment.geoquiz.attempts) throw new HttpError(409, "Спроби вичерпано");
  const last = await Submission.findOne({ assignment: assignment._id, student: req.user._id }).sort({ attempt: -1 }).select("attempt");
  const sub = await Submission.create({ assignment: assignment._id, kind: "geoquiz", ...snapshot(req.user, assignment), attempt: (last?.attempt || 0) + 1 });
  let run;
  try {
    run = await startRun(req.user, assignment.geoquiz.map, assignment.geoquiz.difficulty, { assignment, submission: sub });
  } catch (err) {
    await sub.deleteOne();
    throw err;
  }
  logActivity(req, "geoquiz", { assignment, submission: sub, title });
  await touchClient(sub, req);
  res.json({ assignment: { ...meta, used: used + 1 }, run: runView(run) });
}));

// ------------------------------------------------------ Ігри (модуль games/)
// Повертає адресу гри. Незавершена спроба продовжується, інакше починається нова.
router.post("/assignments/:id/play", ah(async (req, res) => {
  const assignment = await loadVisibleAssignment(req);
  if (assignment.kind !== "play" || !assignment.play) throw new HttpError(400, "Це завдання не гра");
  const mine = { assignment: assignment._id, student: req.user._id };
  const open = await Submission.findOne({ ...mine, status: "in_progress" });
  if (open) {
    const run = await startPlay(req.user, assignment.play.game, open);
    // Гру закінчено, а оцінка ще не дійшла (сайт був недоступний) — забираємо її зараз.
    if (run.status === "finished") await syncPlay(open._id);
    await touchClient(open, req);
    return res.json({ url: runUrl(run.id) });
  }
  if (assignment.dueAt && assignment.dueAt < new Date() && !assignment.allowLate) throw new HttpError(403, "Термін здачі минув");
  const last = await Submission.findOne(mine).sort({ attempt: -1 }).select("attempt");
  if (await Submission.countDocuments(mine) >= assignment.play.attempts) throw new HttpError(409, "Спроби вичерпано");
  const sub = await Submission.create({ assignment: assignment._id, kind: "play", ...snapshot(req.user, assignment), attempt: (last?.attempt || 0) + 1 });
  let run;
  try {
    run = await startPlay(req.user, assignment.play.game, sub);
  } catch (err) {
    await sub.deleteOne();
    throw err;
  }
  logActivity(req, "play", { assignment, submission: sub, title: assignment.title || assignment.play.title });
  await touchClient(sub, req);
  res.json({ url: runUrl(run.id) });
}));

// Розбір закінченої гри: рішення учня з поясненнями.
router.get("/plays/:id", ah(async (req, res) => {
  const sub = await loadOwnSubmission(req);
  if (sub.kind !== "play" || sub.status === "in_progress") throw notFound("Роботу");
  const assignment = await Assignment.findById(sub.assignment).select("title play");
  res.json({ title: assignment?.title || assignment?.play?.title || "Гра", submission: { ...summary(sub), score: sub.score, maxScore: sub.maxScore }, play: sub.play });
}));

// ------------------------------------------------------------ Мої результати
router.get("/results", ah(async (req, res) => {
  const subs = await Submission.find({ student: req.user._id, status: { $ne: "in_progress" } })
    .populate({ path: "assignment", populate: [{ path: "test", select: "title settings.showResults settings.finalMark" }, { path: "mapWork", select: "title" }] })
    .sort({ submittedAt: -1 });
  const settings = await getSettings();
  const visible = subs.filter((s) => s.assignment && !(s.assignment.kind === "test" && s.assignment.test?.settings?.showResults === "none"));
  const finals = await finalsFor(visible, { assignments: new Map(visible.map((s) => [String(s.assignment._id), s.assignment])) });
  const finalOf = new Map([...finals.values()].map((g) => [g.assignment, g.final]));
  res.json({
    // Підсумкові оцінки за завданнями (по одній на завдання, хоч би скільки було спроб).
    finals: [...finals.values()].filter((g) => g.final).map((g) => ({ assignment: g.assignment, ...g.final })),
    results: subs.filter((s) => s.assignment).map((s) => {
      const a = s.assignment;
      const source = sourceOf(a, settings);
      const hidden = a.kind === "test" && a.test?.settings?.showResults === "none";
      return {
        ...summary(s),
        ...(hidden ? { mark: null, percent: null } : {}),
        kind: s.kind,
        subject: s.subject,
        assignment: a._id,
        title: a.title || source?.title || "—",
        dueAt: a.dueAt,
        final: hidden ? null : finalOf.get(String(a._id)) || null
      };
    })
  });
}));

export default router;
