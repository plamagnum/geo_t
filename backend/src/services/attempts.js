import { Question, Submission, Test } from "../models/index.js";
import { HttpError } from "../middleware/errors.js";
import { config } from "../config.js";
import { scoreQuestion, toMark, shuffle } from "./scoring.js";
import { snapshot } from "./visibility.js";

const graceMs = () => config.timerGraceSeconds * 1000;

export function timerOf(test) {
  const s = test?.settings || {};
  if (s.timerMode === "total") return { mode: "total", seconds: s.timerMinutes * 60 };
  if (s.timerMode === "perQuestion") return { mode: "perQuestion", seconds: s.timerSeconds };
  return { mode: "off", seconds: 0 };
}

export async function startTestAttempt(assignment, student, now = new Date()) {
  const test = await Test.findById(assignment.test);
  if (!test) throw new HttpError(404, "Тест не знайдено");
  if (!test.questions.length) throw new HttpError(409, "У тесті ще немає запитань");

  const open = await Submission.findOne({ assignment: assignment._id, student: student._id, status: "in_progress" });
  if (open) {
    const refreshed = await syncAttempt(open, test, now);
    if (refreshed.status === "in_progress") return refreshed;
  }
  if (assignment.dueAt && assignment.dueAt < now && !assignment.allowLate) throw new HttpError(403, "Термін здачі минув");
  const attempts = await Submission.countDocuments({ assignment: assignment._id, student: student._id });
  if (attempts >= test.settings.maxAttempts) throw new HttpError(409, "Спроби вичерпано");
  const last = await Submission.findOne({ assignment: assignment._id, student: student._id }).sort({ attempt: -1 }).select("attempt");

  const questions = await Question.find({ _id: { $in: test.questions } }).select("options");
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  let order = test.questions.filter((id) => byId.has(String(id)));
  if (test.settings.shuffleQuestions) order = shuffle(order);
  const items = order.map((id) => {
    const indices = byId.get(String(id)).options.map((_, i) => i);
    return { question: id, optionOrder: test.settings.shuffleOptions ? shuffle(indices) : indices, selected: [] };
  });
  const timer = timerOf(test);
  return Submission.create({
    assignment: assignment._id,
    kind: "test",
    ...snapshot(student, assignment),
    attempt: (last?.attempt || 0) + 1,
    startedAt: now,
    deadlineAt: timer.mode === "total" ? new Date(now.getTime() + timer.seconds * 1000) : null,
    cursor: 0,
    cursorStartedAt: timer.mode === "perQuestion" ? now : null,
    items
  });
}

// Переводить спробу в актуальний стан: пропускає прострочені запитання, завершує прострочений тест.
export async function syncAttempt(sub, test, now = new Date()) {
  if (sub.status !== "in_progress") return sub;
  test = test || await Test.findById((await sub.populate("assignment")).assignment.test);
  const timer = timerOf(test);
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

const cleanSelection = (selected, optionCount, type) => {
  const unique = [...new Set((selected || []).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < optionCount);
  return type === "single" ? unique.slice(0, 1) : unique;
};

// answers: { [questionId]: [індекси варіантів у вихідному порядку] }
export async function saveAnswers(sub, test, answers, now = new Date()) {
  sub = await syncAttempt(sub, test, now);
  if (sub.status !== "in_progress") throw new HttpError(409, "Час вичерпано — тест уже здано");
  const timer = timerOf(test);
  const questions = await Question.find({ _id: { $in: sub.items.map((i) => i.question) } }).select("options type");
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  sub.items.forEach((item, index) => {
    const key = String(item.question);
    if (!(key in answers)) return;
    if (timer.mode === "perQuestion" && index !== sub.cursor) return;
    const q = byId.get(key);
    if (q) item.selected = cleanSelection(answers[key], q.options.length, q.type);
  });
  sub.markModified("items");
  await sub.save();
  return sub;
}

// Лише для режиму perQuestion: зберегти відповідь на поточне запитання й перейти далі.
export async function advanceAttempt(sub, test, questionId, selected, now = new Date()) {
  sub = await syncAttempt(sub, test, now);
  if (sub.status !== "in_progress") return sub;
  const item = sub.items[sub.cursor];
  if (!item || String(item.question) !== String(questionId)) return sub;
  const q = await Question.findById(item.question).select("options type");
  if (q) item.selected = cleanSelection(selected, q.options.length, q.type);
  sub.cursor += 1;
  sub.cursorStartedAt = now;
  sub.markModified("items");
  if (sub.cursor >= sub.items.length) return finalizeAttempt(sub, { now });
  await sub.save();
  return sub;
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
    const result = scoreQuestion(q, item.selected);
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
  const timer = timerOf(test);
  const finished = sub.status !== "in_progress";
  const reveal = finished && test.settings.showResults === "full";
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
    questions: visible.map(({ item, index }) => {
      const q = byId.get(String(item.question));
      if (!q) return { id: item.question, index, missing: true, text: "Запитання видалено", options: [], selected: [] };
      return {
        id: q._id,
        index,
        type: q.type,
        text: q.text,
        image: q.image,
        points: q.points,
        selected: item.selected,
        options: item.optionOrder.filter((i) => q.options[i]).map((i) => ({
          id: i,
          text: q.options[i].text,
          image: q.options[i].image,
          ...(reveal ? { correct: q.options[i].correct } : {})
        })),
        ...(reveal ? { explanation: q.explanation, score: item.score, correct: item.correct } : {})
      };
    })
  };
  if (finished && test.settings.showResults !== "none") {
    Object.assign(view, { score: sub.score, maxScore: sub.maxScore, percent: sub.percent, mark: sub.mark, late: sub.late, autoSubmitted: sub.autoSubmitted });
  }
  return view;
}
