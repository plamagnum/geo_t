import { Assignment, Question, Submission, Test } from "../models/index.js";
import { finalMark } from "./finalMarks.js";
import { HttpError } from "../middleware/errors.js";
import { config } from "../config.js";
import { toMark, shuffle } from "./scoring.js";
import { initialItem, cleanAnswer, scoreQuestion, questionView, isAnswered, CHOICE_TYPES } from "./questionTypes.js";
import { snapshot } from "./visibility.js";

const graceMs = () => config.timerGraceSeconds * 1000;

// Ігри йдуть без таймера тесту: темп задає сама гра.
const timerFor = (sub, test) => (sub?.game ? { mode: "off", seconds: 0 } : timerOf(test));

export function timerOf(test) {
  const s = test?.settings || {};
  if (s.timerMode === "total") return { mode: "total", seconds: s.timerMinutes * 60 };
  if (s.timerMode === "perQuestion") return { mode: "perQuestion", seconds: s.timerSeconds };
  return { mode: "off", seconds: 0 };
}

// game — ключ гри: до спроби потрапляють лише запитання з вибором відповіді (і позначеною правильною).
export async function startTestAttempt(assignment, student, now = new Date(), { game = "" } = {}) {
  const test = await Test.findById(assignment.test);
  if (!test) throw new HttpError(404, "Тест не знайдено");
  if (!test.questions.length) throw new HttpError(409, "У тесті ще немає запитань");

  const open = await Submission.findOne({ assignment: assignment._id, student: student._id, status: "in_progress" });
  // Учитель змінив формат (тест ↔ гра), поки спроба була відкрита, — стару спробу завершуємо.
  if (open && (open.game || "") !== game) await finalizeAttempt(open, { now });
  else if (open) {
    const refreshed = await syncAttempt(open, test, now);
    if (refreshed.status === "in_progress") return refreshed;
  }
  if (assignment.dueAt && assignment.dueAt < now && !assignment.allowLate) throw new HttpError(403, "Термін здачі минув");
  const attempts = await Submission.countDocuments({ assignment: assignment._id, student: student._id });
  if (attempts >= test.settings.maxAttempts) throw new HttpError(409, "Спроби вичерпано");
  const last = await Submission.findOne({ assignment: assignment._id, student: student._id }).sort({ attempt: -1 }).select("attempt");

  const questions = await Question.find({ _id: { $in: test.questions } }).select("options type");
  const playable = (q) => !game || (CHOICE_TYPES.includes(q.type) && q.options.some((o) => o.correct));
  const byId = new Map(questions.filter(playable).map((q) => [String(q._id), q]));
  let order = test.questions.filter((id) => byId.has(String(id)));
  if (game && !order.length) throw new HttpError(409, "У тесті немає запитань з вибором відповіді — для гри вони потрібні");
  if (test.settings.shuffleQuestions || game) order = shuffle(order);
  const items = order.map((id) => initialItem(byId.get(String(id)), test.settings.shuffleOptions || Boolean(game)));
  const timer = timerFor({ game }, test);
  return Submission.create({
    assignment: assignment._id,
    kind: "test",
    ...snapshot(student, assignment),
    attempt: (last?.attempt || 0) + 1,
    startedAt: now,
    deadlineAt: timer.mode === "total" ? new Date(now.getTime() + timer.seconds * 1000) : null,
    cursor: 0,
    cursorStartedAt: timer.mode === "perQuestion" ? now : null,
    game,
    gameHints: game ? [] : undefined,
    items
  });
}

// Переводить спробу в актуальний стан: пропускає прострочені запитання, завершує прострочений тест.
export async function syncAttempt(sub, test, now = new Date()) {
  if (sub.status !== "in_progress") return sub;
  test = test || await Test.findById((await sub.populate("assignment")).assignment.test);
  const timer = timerFor(sub, test);
  if (timer.mode === "total" && sub.deadlineAt && now.getTime() > sub.deadlineAt.getTime() + graceMs()) {
    return finalizeAttempt(sub, { auto: true, now });
  }
  if (timer.mode === "perQuestion") {
    const slot = timer.seconds * 1000;
    let changed = false;
    while (sub.cursor < sub.items.length && now.getTime() > sub.cursorStartedAt.getTime() + slot + graceMs()) {
      sub.cursor += 1;
      sub.cursorStartedAt = new Date(sub.cursorStartedAt.getTime() + slot);
      changed = true;
    }
    if (sub.cursor >= sub.items.length) return finalizeAttempt(sub, { auto: true, now });
    if (changed) await sub.save();
  }
  return sub;
}

const applyAnswer = (item, q, value) => {
  const clean = cleanAnswer(q, value);
  if (!clean) return;
  const { selected, text, passed = [] } = clean;
  item.selected = selected;
  item.text = text;
  item.passed = passed;
};
const ANSWER_FIELDS = "options type tests starter";

// Миттєва перевірка: типи, які сервер перевіряє одразу (вибір варіанта й текстова відповідь).
export const INSTANT_TYPES = ["single", "multiple", "text"];
// Діє для звичайних тестів (не ігор) і лише тоді, коли учневі взагалі показують результат.
export const instantFor = (sub, test) => !sub?.game && test?.settings?.instantFeedback !== false && test?.settings?.showResults !== "none";

// answers: { [questionId]: індекси варіантів у вихідному порядку або рядок (тип text) }
export async function saveAnswers(sub, test, answers, now = new Date()) {
  sub = await syncAttempt(sub, test, now);
  if (sub.status !== "in_progress") throw new HttpError(409, "Час вичерпано — тест уже здано");
  const timer = timerFor(sub, test);
  const questions = await Question.find({ _id: { $in: sub.items.map((i) => i.question) } }).select(ANSWER_FIELDS);
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  sub.items.forEach((item, index) => {
    const key = String(item.question);
    if (!(key in answers)) return;
    if (timer.mode === "perQuestion" && index !== sub.cursor) return;
    if (item.locked) return;
    const q = byId.get(key);
    if (q) applyAnswer(item, q, answers[key]);
  });
  sub.markModified("items");
  await sub.save();
  return sub;
}

// Лише для режиму perQuestion: зберегти відповідь на поточне запитання й перейти далі.
export async function advanceAttempt(sub, test, questionId, answer, now = new Date()) {
  sub = await syncAttempt(sub, test, now);
  if (sub.status !== "in_progress") return sub;
  const item = sub.items[sub.cursor];
  if (!item || String(item.question) !== String(questionId)) return sub;
  const q = await Question.findById(item.question).select(ANSWER_FIELDS);
  if (q && !item.locked) applyAnswer(item, q, answer);
  sub.cursor += 1;
  sub.cursorStartedAt = now;
  sub.markModified("items");
  if (sub.cursor >= sub.items.length) return finalizeAttempt(sub, { now });
  await sub.save();
  return sub;
}

// Миттєва перевірка однієї відповіді: зберегти, оцінити, заблокувати. Повертає запитання з правильною відповіддю.
export async function checkAnswer(sub, test, questionId, answer, now = new Date()) {
  sub = await syncAttempt(sub, test, now);
  if (sub.status !== "in_progress") throw new HttpError(409, "Час вичерпано — тест уже здано");
  if (!instantFor(sub, test)) throw new HttpError(400, "У цьому тесті відповіді перевіряються після здачі");
  const index = sub.items.findIndex((i) => String(i.question) === String(questionId));
  if (index < 0) throw new HttpError(404, "Запитання не знайдено");
  if (timerFor(sub, test).mode === "perQuestion" && index !== sub.cursor) throw new HttpError(409, "Це запитання вже минуло");
  const item = sub.items[index];
  const q = await Question.findById(item.question);
  if (!q) throw new HttpError(404, "Запитання видалено");
  if (!INSTANT_TYPES.includes(q.type)) throw new HttpError(400, "Це запитання перевіряється після здачі");
  if (!item.locked) {
    applyAnswer(item, q, answer);
    if (!isAnswered(q, item)) throw new HttpError(400, "Спершу оберіть або введіть відповідь");
    const result = scoreQuestion(q, item);
    Object.assign(item, { score: result.score, points: result.points, correct: result.correct, locked: true });
    sub.markModified("items");
    await sub.save();
  }
  return { sub, question: { ...questionView(q, item, { reveal: true }), index, locked: true } };
}

export async function finalizeAttempt(sub, { auto = false, now = new Date() } = {}) {
  if (sub.status !== "in_progress") return sub;
  const questions = await Question.find({ _id: { $in: sub.items.map((i) => i.question) } });
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  let score = 0;
  let max = 0;
  sub.items.forEach((item) => {
    const q = byId.get(String(item.question));
    if (!q) {
      item.score = 0;
      item.points = 0;
      item.correct = false;
      return;
    }
    const result = scoreQuestion(q, item);
    item.score = result.score;
    item.points = result.points;
    item.correct = result.correct;
    score += result.score;
    max += result.points;
  });
  const assignment = sub.populated("assignment") ? sub.assignment : await sub.populate("assignment").then((s) => s.assignment);
  const submittedAt = auto && sub.deadlineAt && now > sub.deadlineAt ? sub.deadlineAt : now;
  sub.score = Math.round(score * 100) / 100;
  sub.maxScore = max;
  sub.percent = max ? Math.round(score / max * 1000) / 10 : 0;
  sub.mark = toMark(sub.percent);
  sub.status = "checked";
  sub.autoSubmitted = auto;
  sub.submittedAt = submittedAt;
  sub.checkedAt = now;
  sub.late = Boolean(assignment?.dueAt && submittedAt > assignment.dueAt);
  sub.markModified("items");
  await sub.save();
  return sub;
}

// Подання спроби для учня: без правильних відповідей, доки тест не здано.
export async function attemptView(sub, test, now = new Date()) {
  const timer = timerFor(sub, test);
  const finished = sub.status !== "in_progress";
  const reveal = finished && test.settings.showResults === "full";
  const instant = instantFor(sub, test);
  const questions = await Question.find({ _id: { $in: sub.items.map((i) => i.question) } });
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  const visible = sub.items
    .map((item, index) => ({ item, index }))
    .filter(({ index }) => finished || timer.mode !== "perQuestion" || index === sub.cursor);
  const view = {
    id: sub._id,
    status: sub.status,
    attempt: sub.attempt,
    startedAt: sub.startedAt,
    submittedAt: sub.submittedAt,
    serverNow: now,
    timer,
    deadlineAt: sub.deadlineAt,
    cursor: sub.cursor,
    cursorDeadlineAt: timer.mode === "perQuestion" && sub.cursorStartedAt ? new Date(sub.cursorStartedAt.getTime() + timer.seconds * 1000) : null,
    total: sub.items.length,
    protectText: test.settings.protectText !== false,
    instantFeedback: instant,
    questions: visible.map(({ item, index }) => {
      const q = byId.get(String(item.question));
      if (!q) return { id: item.question, index, missing: true, text: "Запитання видалено", options: [], selected: [], answerText: "" };
      // Під час проходження вже перевірене запитання показуємо з правильною відповіддю.
      const lockedNow = !finished && item.locked && instant;
      return { ...questionView(q, item, { reveal: reveal || lockedNow }), index, ...(lockedNow ? { locked: true } : {}), ...(!finished && instant && INSTANT_TYPES.includes(q.type) ? { instant: true } : {}) };
    })
  };
  if (finished && test.settings.showResults !== "none") {
    Object.assign(view, { score: sub.score, maxScore: sub.maxScore, percent: sub.percent, mark: sub.mark, late: sub.late, autoSubmitted: sub.autoSubmitted });
  }
  if (finished) view.retry = await retryInfo(sub, test, now);
  return view;
}

// Після здачі: скільки спроб використано, чи можна пройти ще раз, підсумкова оцінка.
export async function retryInfo(sub, test, now = new Date()) {
  // sub.assignment / sub.student можуть бути як id, так і підвантаженими документами.
  const assignmentId = String(sub.assignment?._id || sub.assignment);
  const studentId = sub.student?._id || sub.student;
  const [assignment, subs] = await Promise.all([
    Assignment.findById(assignmentId).select("dueAt allowLate active game"),
    Submission.find({ assignment: assignmentId, student: studentId }).select("attempt status mark")
  ]);
  const max = test.settings.maxAttempts;
  const used = subs.length;
  const open = Boolean(assignment) && assignment.active !== false && !(assignment.dueAt && assignment.dueAt < now && !assignment.allowLate);
  const done = subs.filter((s) => s.status !== "in_progress");
  return {
    assignment: assignmentId,
    game: assignment?.game || "",
    used,
    max,
    left: Math.max(0, max - used),
    canRetry: open && used < max && done.length === used,
    marks: test.settings.showResults === "none" ? [] : done.sort((a, b) => a.attempt - b.attempt).map((s) => s.mark).filter((m) => m !== null && m !== undefined),
    final: test.settings.showResults === "none" ? null : finalMark(done, test.settings.finalMark || "average")
  };
}
