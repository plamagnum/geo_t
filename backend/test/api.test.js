import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, agentFor, registerStudent, defaultSchool, PNG_1PX } from "./helpers.js";
import { Submission, User, Assignment, School } from "../src/models/index.js";
import { migrate } from "../src/seed.js";
import { sb3, sampleProject } from "./sb3.js";
import fs from "node:fs";
import path from "node:path";
import { config } from "../src/config.js";
import jwt from "jsonwebtoken";
import { COOKIE } from "../src/middleware/auth.js";

let app;
let admin;
let school;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
  school = String((await defaultSchool())._id);
});
// Ціла паралель першої школи.
const grades = (...list) => ({ classes: list.map((grade) => ({ school, grade })) });
after(teardown);

const QUESTIONS = {
  topic: "Літосфера",
  grade: 7,
  questions: [
    { text: "Найвища вершина світу?", options: ["Еверест", "Говерла", "Аконкагуа"], answer: 0 },
    { text: "Які з цих — вулкани?", options: [{ text: "Етна", correct: true }, { text: "Кракатау", correct: true }, { text: "Монблан" }] },
    { text: "Найбільший материк?", type: "single", options: ["Африка", "Євразія"], answers: [1], points: 2 }
  ]
};

test("реєстрація: код школи, клас 5–11, буква, унікальний логін, ролі", async () => {
  const { code } = await defaultSchool();
  const bad = await request(app).post("/api/auth/register").send({ name: "Іван Петренко", login: "ivan", password: "secret12", grade: 4, code });
  assert.equal(bad.status, 400);
  const noCode = await request(app).post("/api/auth/register").send({ name: "Іван Петренко", login: "ivan", password: "secret12", grade: 7, code: "NOPE42" });
  assert.equal(noCode.status, 404);
  const check = await request(app).get(`/api/auth/school?code=${code.toLowerCase()}`);
  assert.equal(check.body.school.name, "Моя школа");
  const { agent, user } = await registerStudent(app, "ivan", 7, { classLetter: " а " });
  assert.equal(user.role, "student");
  assert.equal(user.grade, 7);
  assert.equal(user.classLetter, "А");
  assert.equal(user.schoolName, "Моя школа");
  const dup = await request(app).post("/api/auth/register").send({ name: "Інший Іван", login: "IVAN", password: "secret12", grade: 7, code });
  assert.equal(dup.status, 409);
  assert.equal((await agent.get("/api/admin/stats")).status, 403);
  assert.equal((await request(app).get("/api/student/assignments")).status, 401);
});

test("імпорт JSON: перевірка, створення тем, помилки з номером запитання", async () => {
  const broken = await admin.post("/api/admin/questions/import").send({ data: { questions: [QUESTIONS.questions[0], { text: "Без відповіді", options: ["a", "b"] }] } });
  assert.equal(broken.status, 400);
  assert.match(broken.body.error, /Запитання 2/);

  const dry = await admin.post("/api/admin/questions/import").send({ data: QUESTIONS, dryRun: true });
  assert.equal(dry.status, 200);
  assert.equal(dry.body.count, 3);
  assert.equal(dry.body.preview[1].type, "multiple");

  const res = await admin.post("/api/admin/questions/import").send({ data: QUESTIONS, testTitle: "Літосфера — тест" });
  assert.equal(res.status, 201);
  assert.equal(res.body.count, 3);
  assert.equal(res.body.test.questions.length, 3);
  const topics = await admin.get("/api/admin/topics");
  assert.equal(topics.body.topics.length, 1);
  assert.equal(topics.body.topics[0].questionCount, 3);

  const exported = await admin.get("/api/admin/questions/export");
  assert.equal(exported.body.questions.length, 3);
  assert.equal(exported.body.questions[0].topic, "Літосфера");
});

async function makeTestAssignment(settings, targets) {
  const { body } = await admin.get("/api/admin/questions?limit=10");
  const ids = body.questions.map((q) => q._id);
  const t = await admin.post("/api/admin/tests").send({ title: `Тест ${Math.random()}`, grade: 7, questions: ids, settings });
  assert.equal(t.status, 201, t.text);
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: t.body.test._id, targets });
  assert.equal(a.status, 201, a.text);
  return { test: t.body.test, assignment: a.body.assignment, questions: body.questions };
}

test("тест: видимість за класом, приховані відповіді, підрахунок, ліміт спроб", async () => {
  const { agent: student } = await registerStudent(app, "olena", 7);
  const { agent: other } = await registerStudent(app, "taras", 8);
  const { assignment, questions } = await makeTestAssignment({ timerMode: "total", timerMinutes: 5, showResults: "full", maxAttempts: 1 }, grades(7));

  assert.equal((await other.get("/api/student/assignments")).body.assignments.length, 0);
  const list = await student.get("/api/student/assignments");
  assert.equal(list.body.assignments.length, 1);
  assert.equal(list.body.assignments[0].test.timer.mode, "total");

  assert.equal((await other.post(`/api/student/assignments/${assignment._id}/start`)).status, 404);
  const start = await student.post(`/api/student/assignments/${assignment._id}/start`);
  assert.equal(start.status, 200, start.text);
  const attempt = start.body.attempt;
  assert.equal(attempt.questions.length, 3);
  assert.ok(attempt.deadlineAt);
  assert.ok(attempt.questions.every((q) => q.options.every((o) => !("correct" in o))));
  // Захист тексту від копіювання увімкнено за замовчуванням.
  assert.equal(attempt.protectText, true);

  // Повторний старт повертає ту саму спробу.
  const again = await student.post(`/api/student/assignments/${assignment._id}/start`);
  assert.equal(again.body.attempt.id, attempt.id);

  // Відповіді: 1 — правильно, 2 — частково (1 з 2 правильних), 3 — неправильно.
  const byText = Object.fromEntries(questions.map((q) => [q.text, q]));
  const answers = {
    [byText["Найвища вершина світу?"]._id]: [0],
    [byText["Які з цих — вулкани?"]._id]: [0],
    [byText["Найбільший материк?"]._id]: [0]
  };
  assert.equal((await student.put(`/api/student/attempts/${attempt.id}/answers`).send({ answers })).status, 200);
  const done = await student.post(`/api/student/attempts/${attempt.id}/submit`).send({});
  assert.equal(done.status, 200);
  const r = done.body.attempt;
  assert.equal(r.status, "checked");
  assert.equal(r.maxScore, 4);
  assert.equal(r.score, 1.5);
  assert.equal(r.percent, 37.5);
  assert.equal(r.mark, 5);
  assert.ok(r.questions.some((q) => q.options.some((o) => o.correct === true)));

  const retry = await student.post(`/api/student/assignments/${assignment._id}/start`);
  assert.equal(retry.status, 409);

  // Учитель видаляє спробу — учень може пройти ще раз.
  await admin.delete(`/api/admin/submissions/${attempt.id}`);
  const fresh = await student.post(`/api/student/assignments/${assignment._id}/start`);
  assert.equal(fresh.status, 200);
});

test("тест: прострочений таймер завершує спробу автоматично", async () => {
  const { agent: student, user } = await registerStudent(app, "petro", 9);
  const { assignment } = await makeTestAssignment({ timerMode: "total", timerMinutes: 1 }, { students: [user.id] });
  const start = await student.post(`/api/student/assignments/${assignment._id}/start`);
  assert.equal(start.status, 200, start.text);
  await Submission.updateOne({ _id: start.body.attempt.id }, { $set: { deadlineAt: new Date(Date.now() - 60_000) } });
  const save = await student.put(`/api/student/attempts/${start.body.attempt.id}/answers`).send({ answers: {} });
  assert.equal(save.status, 409);
  const view = await student.get(`/api/student/attempts/${start.body.attempt.id}`);
  assert.equal(view.body.attempt.status, "checked");
  assert.equal(view.body.attempt.autoSubmitted, true);
  assert.equal(view.body.attempt.mark, 1);
});

test("тест: таймер на кожне запитання — по одному запитанню, без повернення", async () => {
  const { agent: student, user } = await registerStudent(app, "maria", 6);
  const { assignment } = await makeTestAssignment({ timerMode: "perQuestion", timerSeconds: 30, shuffleQuestions: false }, { students: [user.id] });
  const start = await student.post(`/api/student/assignments/${assignment._id}/start`);
  let attempt = start.body.attempt;
  assert.equal(attempt.questions.length, 1);
  assert.equal(attempt.cursor, 0);
  assert.ok(attempt.cursorDeadlineAt);
  const next = await student.post(`/api/student/attempts/${attempt.id}/next`).send({ question: attempt.questions[0].id, selected: [0] });
  attempt = next.body.attempt;
  assert.equal(attempt.cursor, 1);
  // Час на друге запитання минув — сервер переходить далі сам.
  await Submission.updateOne({ _id: attempt.id }, { $set: { cursorStartedAt: new Date(Date.now() - 45_000) } });
  attempt = (await student.get(`/api/student/attempts/${attempt.id}`)).body.attempt;
  assert.equal(attempt.cursor, 2);
  const last = await student.post(`/api/student/attempts/${attempt.id}/next`).send({ question: attempt.questions[0].id, selected: [1] });
  assert.equal(last.body.attempt.status, "checked");
});

test("контурна карта: чернетка, здача з зображенням, перевірка вчителем, повернення", async () => {
  const { agent: student, user } = await registerStudent(app, "oksana", 8);
  const mw = await admin.post("/api/admin/mapworks").send({ title: "Рельєф Африки", baseMap: "africa", grade: 8, tasks: ["Познач Кіліманджаро"] });
  assert.equal(mw.status, 201, mw.text);
  const bad = await admin.post("/api/admin/mapworks").send({ title: "x", baseMap: "mars" });
  assert.equal(bad.status, 400);
  assert.equal(mw.body.mapWork.palette, "default");
  const badPalette = await admin.post("/api/admin/mapworks").send({ title: "x", baseMap: "africa", palette: "rainbow" });
  assert.equal(badPalette.status, 400);
  const zones = await admin.put(`/api/admin/mapworks/${mw.body.mapWork._id}`).send({ title: "Рельєф Африки", baseMap: "africa", grade: 8, palette: "zones", tasks: ["Зафарбуй природні зони"] });
  assert.equal(zones.status, 200, zones.text);
  assert.equal(zones.body.mapWork.palette, "zones");
  const rain = await admin.post("/api/admin/mapworks").send({ title: "Опади", baseMap: "world", grade: 6, palette: "precip" });
  assert.equal(rain.status, 201, rain.text);
  assert.equal(rain.body.mapWork.palette, "precip");
  for (const palette of ["relief", "tectonics", "economy"]) {
    const ua = await admin.post("/api/admin/mapworks").send({ title: `Україна: ${palette}`, baseMap: "ukraine", grade: 8, palette });
    assert.equal(ua.status, 201, ua.text);
    assert.equal(ua.body.mapWork.palette, palette);
  }
  const dueAt = new Date(Date.now() - 1000).toISOString();
  const a = await admin.post("/api/admin/assignments").send({ kind: "map", mapWork: mw.body.mapWork._id, targets: grades(8), availableFrom: new Date(Date.now() - 5000).toISOString(), dueAt, allowLate: true });
  assert.equal(a.status, 201, a.text);
  const id = a.body.assignment._id;

  const view = await student.get(`/api/student/assignments/${id}/map`);
  assert.equal(view.body.mapWork.baseMap, "africa");
  assert.equal(view.body.mapWork.palette, "zones");
  assert.equal(view.body.submission, null);
  const objects = [{ type: "stamp", symbol: "peak", x: 500, y: 400, r: 10, color: "#111" }];
  assert.equal((await student.put(`/api/student/assignments/${id}/map`).send({ objects })).status, 200);
  // Насичена карта: знімок ≈2,5 МБ і довгі мазки пензлика — більше за загальний ліміт 1 МБ.
  const strokes = Array.from({ length: 40 }, (_, k) => ({ type: "brush", color: "#2b9348", w: 18, seed: k + 1, points: Array.from({ length: 1500 }, (__, i) => [i * 0.6123, k * 10.4567]) }));
  assert.ok(JSON.stringify(strokes).length > 1_100_000);
  assert.equal((await student.put(`/api/student/assignments/${id}/map`).send({ objects: strokes })).status, 200);
  const bigPng = `data:image/png;base64,${Buffer.concat([Buffer.from(PNG_1PX.split(",")[1], "base64"), Buffer.alloc(1_900_000, 7)]).toString("base64")}`;
  const submitted = await student.post(`/api/student/assignments/${id}/map/submit`).send({ objects, image: bigPng });
  assert.equal(submitted.status, 200, submitted.text);
  // Звичайні маршрути й далі обмежено 1 МБ.
  const huge = await admin.post("/api/admin/mapworks").send({ title: "x".repeat(1_200_000), baseMap: "world" });
  assert.equal(huge.status, 413);
  assert.equal(submitted.body.submission.status, "submitted");
  assert.equal(submitted.body.submission.late, true);
  assert.match(submitted.body.submission.image, /^\/uploads\/maps\/.+\.png$/);
  assert.equal((await student.get(submitted.body.submission.image)).status, 200);
  assert.equal((await student.put(`/api/student/assignments/${id}/map`).send({ objects: [] })).status, 409);

  const list = await admin.get(`/api/admin/submissions?kind=map&grade=8&student=${user.id}`);
  assert.equal(list.body.total, 1);
  assert.equal(list.body.toCheck, 1);
  const subId = list.body.submissions[0].id;
  const detail = await admin.get(`/api/admin/submissions/${subId}`);
  assert.equal(detail.body.submission.objects.length, 1);
  assert.equal(detail.body.submission.mapWork.baseMap, "africa");

  const returned = await admin.patch(`/api/admin/submissions/${subId}`).send({ status: "returned", comment: "Додай річку Ніл" });
  assert.equal(returned.body.submission.status, "returned");
  assert.equal((await student.put(`/api/student/assignments/${id}/map`).send({ objects: [...objects, objects[0]] })).status, 200);
  await student.post(`/api/student/assignments/${id}/map/submit`).send({ objects, image: PNG_1PX });
  const checked = await admin.patch(`/api/admin/submissions/${subId}`).send({ status: "checked", mark: 11, comment: "Молодець" });
  assert.equal(checked.body.submission.mark, 11);
  const results = await student.get("/api/student/results");
  assert.equal(results.body.results[0].mark, 11);
  assert.equal(results.body.results[0].comment, "Молодець");

  const csv = await admin.get("/api/admin/submissions/export.csv?grade=8");
  assert.equal(csv.status, 200);
  assert.match(csv.text, /Рельєф Африки/);
});

test("завдання для окремого учня видно лише йому", async () => {
  const { agent: a, user } = await registerStudent(app, "solo1", 6);
  const { agent: b } = await registerStudent(app, "solo2", 6);
  const mw = await admin.post("/api/admin/mapworks").send({ title: "Україна", baseMap: "ukraine" });
  await admin.post("/api/admin/assignments").send({ kind: "map", mapWork: mw.body.mapWork._id, targets: { students: [user.id] } });
  assert.equal((await a.get("/api/student/assignments")).body.assignments.length, 1);
  assert.equal((await b.get("/api/student/assignments")).body.assignments.length, 0);
});

test("парсер: створення завдання та імпорт результатів", async () => {
  const bad = await admin.post("/api/admin/parser/jobs").send({ preset: "generic", urls: [] });
  assert.equal(bad.status, 400);
  const job = await admin.post("/api/admin/parser/jobs").send({ preset: "generic", html: "<div class=q>1</div>", selectors: { question: ".q" } });
  assert.equal(job.status, 201, job.text);
  const { ParseJob } = await import("../src/models/index.js");
  const doc = await ParseJob.findById(job.body.job._id);
  doc.status = "done";
  doc.items.push({ text: "Столиця України?", options: [{ text: "Київ", correct: true }, { text: "Львів" }], type: "single" });
  await doc.save();
  const detail = await admin.get(`/api/admin/parser/jobs/${doc._id}`);
  const item = detail.body.job.items[0];
  const imp = await admin.post(`/api/admin/parser/jobs/${doc._id}/import`).send({ items: [{ itemId: item._id, question: { text: item.text, options: item.options } }], grade: 8 });
  assert.equal(imp.status, 201, imp.text);
  const after = await admin.get(`/api/admin/parser/jobs/${doc._id}`);
  assert.equal(after.body.job.items[0].imported, true);
});

test("школи, класи з буквами, предмети", async () => {
  const created = await admin.post("/api/admin/schools").send({ name: "Ліцей №3" });
  assert.equal(created.status, 201, created.text);
  const lyceum = created.body.school;
  assert.match(lyceum.code, /^[A-Z0-9]{6}$/);
  const dupCode = await admin.post("/api/admin/schools").send({ name: "Інша", code: lyceum.code });
  assert.equal(dupCode.status, 409);

  const { agent: a7a } = await registerStudent(app, "lyc7a", 7, { code: lyceum.code, classLetter: "А" });
  const { agent: a7b } = await registerStudent(app, "lyc7b", 7, { code: lyceum.code, classLetter: "Б" });
  const { agent: home7 } = await registerStudent(app, "home7", 7);

  // Тест з інформатики лише для 7-А ліцею.
  const q = await admin.post("/api/admin/questions").send({ text: "Що виведе print(2 + 2)?", options: [{ text: "4", correct: true }, { text: "22" }], subject: "informatics" });
  assert.equal(q.status, 201, q.text);
  assert.equal(q.body.question.subject, "informatics");
  const t = await admin.post("/api/admin/tests").send({ title: "Python: вступ", subject: "informatics", questions: [q.body.question._id] });
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: t.body.test._id, targets: { classes: [{ school: lyceum._id, grade: 7, letter: "а" }] } });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.body.assignment.subject, "informatics");
  assert.equal(a.body.assignment.targets.classes[0].letter, "А");
  assert.equal((await a7a.get("/api/student/assignments")).body.assignments.length, 1);
  assert.equal((await a7b.get("/api/student/assignments")).body.assignments.length, 0);
  assert.equal((await home7.get("/api/student/assignments")).body.assignments.filter((x) => x.subject === "informatics").length, 0);

  const list = await admin.get(`/api/admin/assignments?subject=informatics&school=${lyceum._id}`);
  assert.equal(list.body.assignments.length, 1);
  assert.equal(list.body.assignments[0].audience, 1);
  assert.equal((await admin.get("/api/admin/questions?subject=informatics")).body.total, 1);

  const start = await a7a.post(`/api/student/assignments/${a.body.assignment._id}/start`);
  await a7a.post(`/api/student/attempts/${start.body.attempt.id}/submit`);
  const subs = await admin.get(`/api/admin/submissions?school=${lyceum._id}&letter=а&subject=informatics`);
  assert.equal(subs.body.total, 1);
  assert.equal(subs.body.submissions[0].schoolName, "Ліцей №3");
  assert.equal(subs.body.submissions[0].classLetter, "А");

  const schools = await admin.get("/api/admin/schools");
  const info = schools.body.schools.find((s) => s._id === lyceum._id);
  assert.equal(info.students, 2);
  assert.deepEqual(info.classes.map((c) => `${c.grade}${c.letter}`), ["7А", "7Б"]);
  assert.equal((await admin.delete(`/api/admin/schools/${lyceum._id}`)).status, 409);

  // Закрита реєстрація.
  await admin.put(`/api/admin/schools/${lyceum._id}`).send({ name: "Ліцей №3", registrationOpen: false });
  const closed = await request(app).post("/api/auth/register").send({ name: "Пізній Учень", login: "late1", password: "secret12", grade: 7, code: lyceum.code });
  assert.equal(closed.status, 403);
});

test("переведення в наступний клас у межах школи", async () => {
  const other = (await admin.post("/api/admin/schools").send({ name: "Гімназія" })).body.school;
  await registerStudent(app, "grad11", 11, { code: other.code });
  const { user: kid } = await registerStudent(app, "kid5", 5, { code: other.code, classLetter: "В" });
  const before = await User.countDocuments({ school: { $ne: other._id }, role: "student", grade: 7 });
  const res = await admin.post("/api/admin/students/promote").send({ school: other._id });
  assert.deepEqual(res.body, { promoted: 1, graduated: 1 });
  const moved = await User.findById(kid.id);
  assert.equal(moved.grade, 6);
  assert.equal(moved.classLetter, "В");
  assert.equal((await User.findOne({ login: "grad11" })).active, false);
  assert.equal(await User.countDocuments({ school: { $ne: other._id }, role: "student", grade: 7 }), before);
});

test("міграція старих даних: класи без шкіл, завдання з targets.grades", async () => {
  const first = await defaultSchool();
  const legacyUser = await User.collection.insertOne({ name: "Старий Учень", login: "legacy", passwordHash: "x", role: "student", grade: 9, active: true });
  const legacy = await Assignment.collection.insertOne({ kind: "map", targets: { grades: [9], students: [] }, active: true, availableFrom: new Date() });
  await migrate();
  const a = await Assignment.findById(legacy.insertedId).lean();
  assert.equal(a.targets.grades, undefined);
  assert.deepEqual(a.targets.classes.map((c) => [String(c.school), c.grade, c.letter]), [[String(first._id), 9, ""]]);
  assert.equal(a.subject, "geography");
  assert.equal(String((await User.findById(legacyUser.insertedId)).school), String(first._id));
  assert.equal(await School.countDocuments({ name: "Моя школа" }), 1);
});

test("нові типи запитань: текст, порядок, відповідність — проходження й розбір", async () => {
  const imp = await admin.post("/api/admin/questions/import").send({
    subject: "informatics",
    testTitle: "Python: типи запитань",
    data: [
      { text: "Що виведе програма?", code: "print(3 * 2)", answer: "6" },
      { text: "Розставте рядки", type: "order", mono: true, options: ["x = 5", "y = x + 1", "print(y)"] },
      { text: "Тип даних", pairs: [["5", "int"], ["'5'", "str"]], extra: ["list"] }
    ]
  });
  assert.equal(imp.status, 201, imp.text);
  const testDoc = imp.body.test;
  await admin.put(`/api/admin/tests/${testDoc._id}`).send({ title: testDoc.title, subject: "informatics", questions: testDoc.questions, settings: { showResults: "full", shuffleQuestions: false } });
  const { agent: student, user } = await registerStudent(app, "pyuser", 8);
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: testDoc._id, targets: { students: [user.id] } });
  const start = await student.post(`/api/student/assignments/${a.body.assignment._id}/start`);
  const qs = start.body.attempt.questions;
  assert.equal(qs[0].type, "text");
  assert.equal(qs[0].code, "print(3 * 2)");
  assert.equal(qs[0].accepted, undefined);
  assert.equal(qs[1].correctOrder, undefined);
  assert.equal(qs[2].matches.length, 3);
  assert.equal(qs[2].options.length, 2);
  const byText = Object.fromEntries(qs[2].matches.map((m) => [m.text, m.id]));
  // Ліві частини можуть бути перемішані: id варіанта — його індекс у запитанні ("5" — 0, "'5'" — 1).
  const answers = {
    [qs[0].id]: " 6 ",
    [qs[1].id]: [1, 0, 2],
    [qs[2].id]: [byText.int, byText.list, -1]
  };
  assert.equal((await student.put(`/api/student/attempts/${start.body.attempt.id}/answers`).send({ answers })).status, 200);
  const done = await student.post(`/api/student/attempts/${start.body.attempt.id}/submit`);
  const r = done.body.attempt;
  // 1 + 2/3 + 1/2 з 3.
  assert.equal(r.score, 2.17);
  assert.equal(r.questions[0].answerText, " 6 ");
  assert.deepEqual(r.questions[0].accepted, ["6"]);
  assert.deepEqual(r.questions[1].correctOrder, [0, 1, 2]);
  assert.deepEqual(Object.fromEntries(r.questions[2].options.map((o) => [o.text, o.matchCorrect])), { 5: true, "'5'": false });

  const subs = await admin.get(`/api/admin/submissions?student=${user.id}`);
  const detail = await admin.get(`/api/admin/submissions/${subs.body.submissions[0].id}`);
  assert.equal(detail.body.submission.items[1].view.type, "order");
  assert.equal(detail.body.submission.items[2].view.options.find((o) => o.text === "5").correctMatch, "int");

  const exported = await admin.get("/api/admin/questions/export?subject=informatics");
  const match = exported.body.questions.find((q) => q.type === "match");
  assert.deepEqual(match.options.map((o) => o.match), ["int", "str", "list"]);
  assert.deepEqual(exported.body.questions.find((q) => q.type === "text").accepted, ["6"]);
});

test("завдання з програмування: збереження коду, бали за тестами, перевірка вчителем", async () => {
  const imp = await admin.post("/api/admin/questions/import").send({
    subject: "informatics",
    testTitle: "Python: програми",
    data: [{
      text: "Виведіть подвоєне число", starter: "n = int(input())\n", solution: "n = int(input())\nprint(n * 2)", points: 4,
      tests: [{ input: "2", output: "4" }, { input: "5", output: "10" }, { input: "-1", output: "-2", hidden: true }, { input: "0", output: "0", hidden: true }]
    }]
  });
  assert.equal(imp.status, 201, imp.text);
  const testDoc = imp.body.test;
  await admin.put(`/api/admin/tests/${testDoc._id}`).send({ title: testDoc.title, subject: "informatics", questions: testDoc.questions, settings: { showResults: "full" } });
  const { agent: student, user } = await registerStudent(app, "coder1", 9);
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: testDoc._id, targets: { students: [user.id] } });
  const start = await student.post(`/api/student/assignments/${a.body.assignment._id}/start`);
  const q = start.body.attempt.questions[0];
  assert.equal(q.type, "program");
  assert.equal(q.starter, "n = int(input())\n");
  assert.equal(q.tests.length, 4);
  assert.equal(q.solution, undefined);
  const code = "n = int(input())\nprint(n + n if n > 0 else 0)";
  const save = await student.put(`/api/student/attempts/${start.body.attempt.id}/answers`).send({ answers: { [q.id]: { code, passed: [true, true, false, true] } } });
  assert.equal(save.status, 200, save.text);
  const again = await student.get(`/api/student/attempts/${start.body.attempt.id}`);
  assert.equal(again.body.attempt.questions[0].answerText, code);
  assert.deepEqual(again.body.attempt.questions[0].passed, [true, true, false, true]);
  const done = await student.post(`/api/student/attempts/${start.body.attempt.id}/submit`);
  assert.equal(done.body.attempt.score, 3);
  assert.equal(done.body.attempt.questions[0].solution, undefined);

  const subs = await admin.get(`/api/admin/submissions?student=${user.id}`);
  const id = subs.body.submissions[0].id;
  const detail = await admin.get(`/api/admin/submissions/${id}`);
  assert.equal(detail.body.submission.items[0].view.solution, "n = int(input())\nprint(n * 2)");
  // Вчитель перезапустив тести: насправді пройдено лише 2 з 4.
  const re = await admin.post(`/api/admin/submissions/${id}/recheck`).send({ question: q.id, passed: [true, true, false, false] });
  assert.equal(re.status, 200, re.text);
  assert.equal(re.body.score, 2);
  assert.equal(re.body.mark, 6);
  assert.equal((await admin.post(`/api/admin/submissions/${id}/recheck`).send({ question: q.id, passed: [true] })).status, 400);

  const exported = await admin.get("/api/admin/questions/export?subject=informatics");
  const prog = exported.body.questions.find((x) => x.type === "program");
  assert.equal(prog.tests.length, 4);
  assert.equal(prog.tests[2].hidden, true);
  assert.equal(prog.options, undefined);
});

test("Scratch: завантаження проєкту, перевірка вимог, бали, видалення файлів", async () => {
  const imp = await admin.post("/api/admin/questions/import").send({
    subject: "informatics",
    testTitle: "Scratch: анімація",
    data: [{ text: "Створіть анімацію з циклом і змінною", points: 4, requirements: ["greenflag", "loop", "variable", "condition"] }]
  });
  assert.equal(imp.status, 201, imp.text);
  const testDoc = imp.body.test;
  await admin.put(`/api/admin/tests/${testDoc._id}`).send({ title: testDoc.title, subject: "informatics", questions: testDoc.questions, settings: { showResults: "full" } });
  const { agent: student, user } = await registerStudent(app, "scratcher", 6);
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: testDoc._id, targets: { students: [user.id] } });
  const start = await student.post(`/api/student/assignments/${a.body.assignment._id}/start`);
  const attemptId = start.body.attempt.id;
  const q = start.body.attempt.questions[0];
  assert.equal(q.type, "scratch");
  assert.deepEqual(q.checks.map((c) => c.passed), [false, false, false, false]);

  const bad = await student.post(`/api/student/attempts/${attemptId}/scratch`).field("question", q.id).attach("file", Buffer.from("not a zip"), "game.sb3");
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Scratch/);

  const up = await student.post(`/api/student/attempts/${attemptId}/scratch`).field("question", q.id).attach("file", sb3(), "Моя гра.sb3");
  assert.equal(up.status, 200, up.text);
  const view = up.body.attempt.questions[0];
  assert.match(view.file, /^\/uploads\/scratch\/.+\.sb3$/);
  assert.equal(view.fileName, "Моя гра.sb3");
  assert.deepEqual(view.checks.map((c) => c.passed), [true, true, true, false]);
  const file = path.join(config.uploadDir, view.file.slice("/uploads/".length));
  assert.ok(fs.existsSync(file));
  const served = await request(app).get(view.file);
  assert.equal(served.status, 200);

  // Повторне завантаження замінює файл; автозбереження не може підмінити посилання.
  const up2 = await student.post(`/api/student/attempts/${attemptId}/scratch`).field("question", q.id).attach("file", sb3(sampleProject({ loose: false })), "v2.sb3");
  const file2 = path.join(config.uploadDir, up2.body.attempt.questions[0].file.slice("/uploads/".length));
  assert.ok(!fs.existsSync(file));
  await student.put(`/api/student/attempts/${attemptId}/answers`).send({ answers: { [q.id]: "/uploads/images/x.png" } });
  const done = await student.post(`/api/student/attempts/${attemptId}/submit`);
  assert.equal(done.body.attempt.score, 3);
  assert.equal(done.body.attempt.questions[0].fileName, "v2.sb3");
  assert.equal((await student.post(`/api/student/attempts/${attemptId}/scratch`).field("question", q.id).attach("file", sb3(), "late.sb3")).status, 409);

  const subs = await admin.get(`/api/admin/submissions?student=${user.id}`);
  const id = subs.body.submissions[0].id;
  const detail = await admin.get(`/api/admin/submissions/${id}`);
  assert.equal(detail.body.submission.items[0].view.sprites.length, 2);
  assert.equal(detail.body.submission.items[0].view.summary.blocks, 7);

  const analyze = await admin.post("/api/admin/scratch/analyze").field("requirements", JSON.stringify([{ check: "sprites", min: 2 }, { check: "motion" }])).attach("file", sb3(), "x.sb3");
  assert.equal(analyze.status, 200, analyze.text);
  assert.deepEqual(analyze.body.checks.map((c) => c.passed), [false, true]);
  const catalog = await admin.get("/api/admin/scratch/requirements");
  assert.ok(catalog.body.requirements.some((r) => r.key === "loop" && r.kind === "usage"));

  assert.equal((await admin.delete(`/api/admin/submissions/${id}`)).status, 200);
  assert.ok(!fs.existsSync(file2));
  const exported = await admin.get("/api/admin/questions/export?subject=informatics");
  assert.deepEqual(exported.body.questions.find((x) => x.type === "scratch").requirements, ["greenflag", "loop", "variable", "condition"]);
});

test("учні: виправлення імені, перегляд і зміна пароля вчителем", async () => {
  const admin = await agentFor(app, "admin", "admin12345");
  const { agent, user } = await registerStudent(app, "pw.viewer", 7);
  assert.equal((await request(app).get(`/api/admin/students/${user.id}/password`)).status, 401);
  assert.equal((await agent.get(`/api/admin/students/${user.id}/password`)).status, 403);
  let res = await admin.get(`/api/admin/students/${user.id}/password`);
  assert.equal(res.status, 200);
  assert.equal(res.body.password, "secret12");
  assert.equal(res.headers["cache-control"], "no-store");

  // Ім'я з помилкою — виправляє вчитель; у списку видно нове, а пароль не потрапляє у відповіді.
  res = await admin.put(`/api/admin/students/${user.id}`).send({ name: "  Петренко Іван  " });
  assert.equal(res.body.student.name, "Петренко Іван");
  assert.equal((await admin.put(`/api/admin/students/${user.id}`).send({ name: "І" })).status, 400);
  const list = await admin.get("/api/admin/students").query({ q: "Петренко" });
  assert.equal(list.body.students.length, 1);
  assert.ok(!JSON.stringify(list.body).includes("secret12"));
  assert.ok(!("passwordEnc" in list.body.students[0]));

  await admin.post(`/api/admin/students/${user.id}/password`).send({ password: "newpass7" });
  assert.equal((await admin.get(`/api/admin/students/${user.id}/password`)).body.password, "newpass7");
  await agentFor(app, "pw.viewer", "newpass7");

  // Учень змінює пароль сам — учитель бачить новий.
  const self = await agentFor(app, "pw.viewer", "newpass7");
  assert.equal((await self.post("/api/auth/password").send({ current: "newpass7", next: "mine-123" })).status, 200);
  assert.equal((await admin.get(`/api/admin/students/${user.id}/password`)).body.password, "mine-123");

  // Старий обліковий запис без копії пароля: невідомо, доки учень не увійде.
  await User.updateOne({ _id: user.id }, { $unset: { passwordEnc: 1 } });
  assert.equal((await admin.get(`/api/admin/students/${user.id}/password`)).body.password, null);
  await agentFor(app, "pw.viewer", "mine-123");
  assert.equal((await admin.get(`/api/admin/students/${user.id}/password`)).body.password, "mine-123");

  // Зашифровано в базі, а не відкритим текстом.
  const raw = await User.collection.findOne({ login: "pw.viewer" });
  assert.ok(raw.passwordEnc && !raw.passwordEnc.includes("mine-123"));
  const adminRaw = await User.collection.findOne({ login: "admin" });
  assert.ok(!adminRaw.passwordEnc);
});

test("предмети: стандартні три, «Основи здоров'я», керування в адмінці", async () => {
  // Список предметів доступний без входу (назви й кольори значків).
  const pub = await request(app).get("/api/subjects");
  assert.equal(pub.status, 200);
  assert.deepEqual(pub.body.subjects.map((s) => s.key), ["geography", "informatics", "health"]);
  assert.equal(pub.body.subjects[2].title, "Основи здоров'я");
  assert.deepEqual(pub.body.subjects[0].features, ["maps"]);

  // Матеріали з основ здоров'я створюються так само, як з інших предметів.
  const q = await admin.post("/api/admin/questions").send({ text: "Скільки триває здоровий сон підлітка?", options: [{ text: "8–10 годин", correct: true }, { text: "4 години" }], subject: "health" });
  assert.equal(q.status, 201, q.text);
  assert.equal(q.body.question.subject, "health");
  assert.equal((await admin.get("/api/admin/questions?subject=health")).body.total, 1);
  assert.equal((await admin.post("/api/admin/questions").send({ text: "?", options: [{ text: "a", correct: true }, { text: "b" }], subject: "astrology" })).status, 400);

  // Новий предмет: ключ — транслітерація назви, повтори можливостей прибираються.
  const created = await admin.post("/api/admin/subjects").send({ title: "Астрономія", short: "астр.", color: "#123456", features: ["maps", "maps"] });
  assert.equal(created.status, 201, created.text);
  const astro = created.body.subject;
  assert.equal(astro.key, "astronomiia");
  assert.deepEqual(astro.features, ["maps"]);
  assert.equal((await admin.post("/api/admin/subjects").send({ title: "астрономія" })).status, 409);
  assert.equal((await admin.post("/api/admin/subjects").send({ title: "Хімія", color: "red" })).status, 400);

  // Перейменування не змінює ключа.
  const renamed = await admin.put(`/api/admin/subjects/${astro._id}`).send({ title: "Астрономія і космос", features: [] });
  assert.equal(renamed.status, 200, renamed.text);
  assert.equal(renamed.body.subject.key, "astronomiia");

  // Предмет з матеріалами видалити не можна.
  const aq = await admin.post("/api/admin/questions").send({ text: "Найближча зірка?", options: [{ text: "Сонце", correct: true }, { text: "Сіріус" }], subject: "astronomiia" });
  assert.equal(aq.status, 201, aq.text);
  const list = await admin.get("/api/admin/subjects");
  assert.equal(list.body.subjects.find((s) => s.key === "astronomiia").usage.questions, 1);
  assert.equal((await admin.delete(`/api/admin/subjects/${astro._id}`)).status, 409);
  await admin.delete(`/api/admin/questions/${aq.body.question._id}`);
  assert.equal((await admin.delete(`/api/admin/subjects/${astro._id}`)).status, 200);
  assert.ok(!(await request(app).get("/api/subjects")).body.subjects.some((s) => s.key === "astronomiia"));

  // Повторний запуск не дублює стандартних предметів; учні не мають доступу до керування.
  await migrate();
  assert.equal((await request(app).get("/api/subjects")).body.subjects.length, 3);
  const { agent: student } = await registerStudent(app, "subj.student", 8);
  assert.equal((await student.get("/api/admin/subjects")).status, 403);
});

test("ігри: тест у форматі гри — лише запитання з вибором, перевірка на сервері, підказки, оцінка", async () => {
  const mk = (body) => admin.post("/api/admin/questions").send({ subject: "health", ...body });
  const singles = [];
  for (const [text, right] of [["Скільки годин сну потрібно підлітку?", "8–10"], ["Скільки разів на день чистити зуби?", "2"], ["Номер екстреної допомоги?", "112"]]) {
    const q = await mk({ text, options: [{ text: right, correct: true }, { text: "a" }, { text: "b" }, { text: "c" }] });
    assert.equal(q.status, 201, q.text);
    singles.push(q.body.question);
  }
  const multi = (await mk({ text: "Що належить до здорового харчування?", type: "multiple", options: [{ text: "овочі", correct: true }, { text: "фрукти", correct: true }, { text: "чипси" }] })).body.question;
  const textQ = (await mk({ text: "Напишіть номер рятувальників", accepted: ["101"] })).body.question;
  const test1 = await admin.post("/api/admin/tests").send({ title: "Здоров'я: гра", subject: "health", questions: [...singles, multi, textQ].map((q) => q._id), settings: { timerMode: "total", timerMinutes: 1, maxAttempts: 2 } });
  assert.equal(test1.status, 201, test1.text);
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: test1.body.test._id, game: "millionaire", targets: grades(9) });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.body.assignment.game, "millionaire");
  assert.equal((await admin.post("/api/admin/assignments").send({ kind: "test", test: test1.body.test._id, game: "Bad Game!", targets: grades(9) })).status, 400);

  const { agent: player } = await registerStudent(app, "gamer9", 9);
  const listed = (await player.get("/api/student/assignments")).body.assignments.find((x) => x.id === a.body.assignment._id);
  assert.equal(listed.game, "millionaire");
  assert.equal((await player.post(`/api/student/assignments/${a.body.assignment._id}/start`)).status, 400);

  const started = await player.post(`/api/student/assignments/${a.body.assignment._id}/game`);
  assert.equal(started.status, 200, started.text);
  const run = started.body.run;
  assert.equal(run.game, "millionaire");
  assert.equal(started.body.protectText, true);
  // Текстове запитання в гру не потрапляє; правильних відповідей у даних немає.
  assert.equal(run.questions.length, 4);
  assert.ok(!run.questions.some((q) => q.id === textQ._id));
  assert.ok(!JSON.stringify(run).includes('"correct":true'));
  const byId = Object.fromEntries(run.questions.map((q) => [q.id, q]));
  const rightIndex = (q) => byId[q._id].answers.find((x) => q.options[x.id]?.correct)?.id;

  // Підказки: кожна раз за гру, лише до відповіді.
  const q1 = singles[0];
  const fifty = await player.post(`/api/student/games/${run.id}/hint`).send({ question: q1._id, type: "fifty" });
  assert.equal(fifty.status, 200, fifty.text);
  assert.equal(fifty.body.hide.length, 2);
  assert.ok(!fifty.body.hide.includes(0));
  assert.equal((await player.post(`/api/student/games/${run.id}/hint`).send({ question: singles[1]._id, type: "fifty" })).status, 409);
  assert.equal((await player.post(`/api/student/games/${run.id}/hint`).send({ question: multi._id, type: "audience" })).status, 409);
  const audience = await player.post(`/api/student/games/${run.id}/hint`).send({ question: singles[1]._id, type: "audience" });
  assert.equal(Object.values(audience.body.votes).reduce((s, v) => s + v, 0), 100);

  // Відповіді: дві правильні, одна неправильна, множинна — правильна. Повтор не змінює першу.
  const ans = (q, selected) => player.post(`/api/student/games/${run.id}/answer`).send({ question: q._id, selected });
  const r1 = await ans(q1, [0]);
  assert.equal(r1.status, 200, r1.text);
  assert.equal(r1.body.correct, true);
  assert.deepEqual(r1.body.correctIds, [0]);
  assert.equal((await ans(q1, [1])).body.selected[0], 0);
  assert.equal((await ans(singles[1], [0])).body.correct, true);
  assert.equal((await ans(singles[2], [3])).body.correct, false);
  const rm = await ans(multi, [1, 0]);
  assert.equal(rm.body.correct, true);
  assert.equal(rm.body.answered, 4);
  assert.equal(rm.body.rightAnswers, 3);
  assert.equal(rightIndex(singles[2]), 0);

  // Повернення до гри показує вже дані відповіді.
  const resumed = (await player.post(`/api/student/assignments/${a.body.assignment._id}/game`)).body.run;
  assert.equal(resumed.id, run.id);
  assert.equal(resumed.questions.find((q) => q.id === q1._id).result.correct, true);
  assert.deepEqual(resumed.hintsUsed, ["fifty", "audience"]);

  const fin = await player.post(`/api/student/games/${run.id}/finish`);
  assert.equal(fin.status, 200, fin.text);
  assert.equal(fin.body.rightAnswers, 3);
  assert.equal(fin.body.total, 4);
  assert.equal(fin.body.percent, 75);
  assert.equal(fin.body.mark, 9);
  assert.equal(fin.body.attempts, 1);
  assert.equal((await player.post(`/api/student/games/${run.id}/answer`).send({ question: q1._id, selected: [0] })).status, 409);

  // Учитель бачить роботу як звичайну спробу тесту з позначкою гри.
  const subs = await admin.get(`/api/admin/submissions?subject=health`);
  const mine = subs.body.submissions.find((s) => s.id === run.id);
  assert.equal(mine.game, "millionaire");
  assert.equal(mine.status, "checked");

  // Друга спроба — нова гра; третьої немає (maxAttempts: 2).
  const second = await player.post(`/api/student/assignments/${a.body.assignment._id}/game`);
  assert.notEqual(second.body.run.id, run.id);
  await player.post(`/api/student/games/${second.body.run.id}/finish`);
  assert.equal((await player.post(`/api/student/assignments/${a.body.assignment._id}/game`)).status, 409);

  // Чужу гру не відкрити (вхід через cookie, щоб не впертися в обмеження частоти входів).
  const other = await User.findOne({ login: "home7" });
  const token = jwt.sign({ sub: String(other._id), role: "student" }, config.jwtSecret);
  const foreign = await request(app).post(`/api/student/games/${run.id}/finish`).set("Cookie", `${COOKIE}=${token}`);
  assert.equal(foreign.status, 404);
});

test("захист тексту запитань можна вимкнути в налаштуваннях тесту", async () => {
  const { agent: student } = await registerStudent(app, "copycat", 6);
  const { test: t, assignment } = await makeTestAssignment({ protectText: false }, grades(6));
  assert.equal(t.settings.protectText, false);
  const start = await student.post(`/api/student/assignments/${assignment._id}/start`);
  assert.equal(start.status, 200, start.text);
  assert.equal(start.body.attempt.protectText, false);
  assert.equal((await admin.post("/api/admin/tests").send({ title: "x", grade: 6, questions: [], settings: { protectText: "так" } })).status, 400);
});

test("нотатки учня: створення, редагування, закріплення, чужі недоступні", async () => {
  const [mine, theirs] = await User.find({ role: "student" }).sort({ createdAt: 1 }).limit(2);
  const as = (user) => {
    const cookie = `${COOKIE}=${jwt.sign({ sub: String(user._id), role: "student" }, config.jwtSecret)}`;
    return (method, url) => request(app)[method](url).set("Cookie", cookie);
  };
  const me = as(mine);
  const other = as(theirs);

  assert.equal((await me("post", "/api/student/notes").send({ title: "  " })).status, 400);
  assert.equal((await me("post", "/api/student/notes").send({ title: "Тема", subject: "astrology" })).status, 400);

  const first = await me("post", "/api/student/notes").send({ title: "Рельєф", content: "Гори й рівнини", subject: "geography" });
  assert.equal(first.status, 201);
  const second = await me("post", "/api/student/notes").send({ title: "Сон", content: "8–10 годин", subject: "health" });
  assert.equal(second.status, 201);

  const pinned = await me("put", `/api/student/notes/${first.body.id}`).send({ title: "Рельєф України", content: "Гори, рівнини", subject: "geography", pinned: true });
  assert.equal(pinned.status, 200);
  assert.equal(pinned.body.title, "Рельєф України");

  const list = await me("get", "/api/student/notes");
  assert.deepEqual(list.body.notes.map((n) => n.title), ["Рельєф України", "Сон"]);

  // Чужі нотатки: не видно в списку, не змінити, не видалити.
  assert.equal((await other("get", "/api/student/notes")).body.notes.length, 0);
  assert.equal((await other("put", `/api/student/notes/${first.body.id}`).send({ title: "Злам" })).status, 404);
  assert.equal((await other("delete", `/api/student/notes/${first.body.id}`)).status, 404);
  assert.equal((await me("delete", "/api/student/notes/not-an-id")).status, 400);
  // Учитель не має доступу до учнівських маршрутів.
  assert.equal((await admin.get("/api/student/notes")).status, 403);

  assert.equal((await me("delete", `/api/student/notes/${second.body.id}`)).status, 200);
  assert.equal((await me("get", "/api/student/notes")).body.notes.length, 1);
});
