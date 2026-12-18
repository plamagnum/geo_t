import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";
import { finalMark } from "../src/services/finalMarks.js";

let app;
let admin;
let school;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
  school = String((await defaultSchool())._id);
});
after(teardown);

test("підсумкова оцінка: середня, найкраща, остання", () => {
  const subs = [
    { attempt: 2, mark: 7, status: "checked" },
    { attempt: 1, mark: 12, status: "checked" },
    { attempt: 3, mark: 8, status: "checked" },
    { attempt: 4, mark: null, status: "submitted" }
  ];
  assert.deepEqual(finalMark(subs, "average"), { mark: 9, exact: 9, count: 3, attempts: 4, pending: true, mode: "average" });
  assert.equal(finalMark(subs, "best").mark, 12);
  assert.equal(finalMark(subs, "last").mark, 8);
  // 9,5 округлюється до 10.
  assert.equal(finalMark([{ attempt: 1, mark: 9 }, { attempt: 2, mark: 10 }], "average").mark, 10);
  assert.equal(finalMark([{ attempt: 1, mark: 9 }, { attempt: 2, mark: 10 }], "average").exact, 9.5);
  assert.equal(finalMark([{ attempt: 1, mark: null, status: "submitted" }]), null);
});

test("тест на 20 спроб: середня оцінка в учня, у «Результатах», у CSV і в списку учнів", async () => {
  const qs = [];
  for (const text of ["Вода кипить за 100 °C?", "Земля обертається навколо Сонця?"]) {
    const r = await admin.post("/api/admin/questions").send({ subject: "health", text, options: [{ text: "так", correct: true }, { text: "ні" }] });
    assert.equal(r.status, 201, r.text);
    qs.push(r.body.question);
  }
  const t = await admin.post("/api/admin/tests").send({ title: "Спроби", subject: "health", questions: qs.map((q) => q._id), settings: { maxAttempts: 20, finalMark: "average" } });
  assert.equal(t.status, 201, t.text);
  assert.equal(t.body.test.settings.maxAttempts, 20);
  assert.equal(t.body.test.settings.finalMark, "average");
  assert.equal((await admin.post("/api/admin/tests").send({ title: "x", questions: [], settings: { maxAttempts: 101 } })).status, 400);
  // Новий тест без налаштувань — 20 спроб.
  const plain = await admin.post("/api/admin/tests").send({ title: "Без налаштувань", questions: [] });
  assert.equal(plain.body.test.settings.maxAttempts, 20);
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: t.body.test._id, targets: { classes: [{ school, grade: 6 }] } });
  assert.equal(a.status, 201, a.text);
  const id = a.body.assignment._id;

  const { agent: student, user } = await registerStudent(app, "serednia6", 6);
  // Спроба: right — скільки запитань із двох відповісти правильно.
  async function attempt(right) {
    const start = await student.post(`/api/student/assignments/${id}/start`);
    assert.equal(start.status, 200, start.text);
    const at = start.body.attempt;
    const answers = Object.fromEntries(at.questions.map((q, i) => [q.id, [q.options.find((o) => o.text === (i < right ? "так" : "ні")).id]]));
    assert.equal((await student.put(`/api/student/attempts/${at.id}/answers`).send({ answers })).status, 200);
    const done = await student.post(`/api/student/attempts/${at.id}/submit`).send({});
    assert.equal(done.status, 200, done.text);
    return done.body.attempt.mark;
  }
  const marks = [await attempt(2), await attempt(1), await attempt(1)];
  assert.deepEqual(marks, [12, 6, 6]);
  // На сторінці результату — кнопка «Пройти ще раз» і підсумкова оцінка.
  const subs = (await student.get("/api/student/results")).body.results.filter((r) => r.assignment === id);
  const view = (await student.get(`/api/student/attempts/${subs[0].id}`)).body.attempt;
  assert.equal(view.retry.used, 3);
  assert.equal(view.retry.max, 20);
  assert.equal(view.retry.left, 17);
  assert.equal(view.retry.canRetry, true);
  assert.equal(view.retry.final.mark, 8);
  assert.equal(String(view.retry.assignment), id);

  const listed = (await student.get("/api/student/assignments")).body.assignments.find((x) => x.id === id);
  assert.equal(listed.test.maxAttempts, 20);
  assert.equal(listed.test.finalMark, "average");
  assert.equal(listed.final.mark, 8);
  assert.equal(listed.final.count, 3);

  const results = (await student.get("/api/student/results")).body;
  assert.equal(results.finals.find((f) => f.assignment === id).mark, 8);
  assert.ok(results.results.filter((r) => r.assignment === id).every((r) => r.final.mark === 8));

  const finals = await admin.get(`/api/admin/submissions/finals?assignment=${id}`);
  assert.equal(finals.status, 200, finals.text);
  assert.equal(finals.body.total, 1);
  const row = finals.body.rows[0];
  assert.deepEqual(row.attempts.map((x) => x.mark), [12, 6, 6]);
  assert.equal(row.final.mark, 8);
  assert.equal(row.mode, "average");
  assert.equal(finals.body.average, 8);

  const csv = await admin.get(`/api/admin/submissions/finals.csv?assignment=${id}`);
  assert.equal(csv.status, 200);
  assert.match(csv.text, /serednia6;.*;3;12, 6, 6;середня;8;8/);

  const st = (await admin.get("/api/admin/students?grade=6")).body.students.find((s) => s.id === user.id);
  assert.equal(st.submissions, 3);
  assert.equal(st.average, 8);

  // Учитель перемикає на «найкращу» — підсумок перераховується одразу.
  const upd = await admin.put(`/api/admin/tests/${t.body.test._id}`).send({ ...t.body.test, questions: qs.map((q) => q._id), settings: { ...t.body.test.settings, finalMark: "best" } });
  assert.equal(upd.status, 200, upd.text);
  assert.equal((await admin.get(`/api/admin/submissions/finals?assignment=${id}`)).body.rows[0].final.mark, 12);
});

test("міграція: старі тести з 1 спробою отримують 20, лише один раз", async () => {
  const { Test } = await import("../src/models/index.js");
  const { migrate } = await import("../src/seed.js");
  const mongoose = (await import("mongoose")).default;
  const old = await Test.create({ title: "Старий тест", settings: { maxAttempts: 1 } });
  const strict = await Test.create({ title: "Контрольна", settings: { maxAttempts: 30 } });
  await mongoose.connection.collection("migrations").deleteOne({ _id: "tests-20-attempts" });
  await migrate();
  assert.equal((await Test.findById(old._id)).settings.maxAttempts, 20);
  assert.equal((await Test.findById(strict._id)).settings.maxAttempts, 30);
  // Учитель знову поставив 1 спробу — наступний запуск сервера цього не змінює.
  await Test.updateOne({ _id: old._id }, { $set: { "settings.maxAttempts": 1 } });
  await migrate();
  assert.equal((await Test.findById(old._id)).settings.maxAttempts, 1);
});
