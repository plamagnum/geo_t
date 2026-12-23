import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, agentFor, defaultSchool } from "./helpers.js";
import { User, Submission, Test, Assignment } from "../src/models/index.js";

let admin;
before(async () => {
  const app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
});
after(teardown);

test("результати й списки учнів — за українською абеткою в межах класу", async () => {
  const school = (await defaultSchool())._id;
  // Порядок створення навмисно не алфавітний; [прізвище, клас, буква].
  const people = [["Яценко Іван", 6, "А"], ["Іваненко Олег", 6, "А"], ["Ґудзь Марія", 6, "А"], ["Дуб Іра", 6, "Б"], ["Єрмак Ліна", 6, "А"], ["Гай Олена", 6, "А"], ["Жук Остап", 6, "А"], ["Абрамчук Яна", 7, ""], ["Їжак Тарас", 6, "А"], ["Андрієнко Лев", 6, "А"], ["Йосипенко Ян", 6, "А"]];
  const sorted = ["Андрієнко Лев", "Гай Олена", "Ґудзь Марія", "Єрмак Ліна", "Жук Остап", "Іваненко Олег", "Їжак Тарас", "Йосипенко Ян", "Яценко Іван", "Дуб Іра", "Абрамчук Яна"];
  const quiz = await Test.create({ title: "Абетка", questions: [] });
  const assignment = (await Assignment.create({ kind: "test", test: quiz._id, targets: { classes: [{ school, grade: 6 }] } }))._id;
  for (const [i, [name, grade, classLetter]] of people.entries()) {
    const u = await User.collection.insertOne({ name, login: `ord${i}`, role: "student", active: true, grade, classLetter, school });
    for (const n of [1, 2]) await Submission.create({ assignment, kind: "test", student: u.insertedId, school, grade, classLetter, attempt: n, status: "checked", mark: n, submittedAt: new Date(Date.UTC(2026, 0, 30 - i, n)) });
  }
  const names = (list) => list.map((x) => (x.student || x).name).filter((x, i, all) => x !== all[i - 1]);
  const get = async (url) => { const r = await admin.get(url); assert.equal(r.status, 200, r.text); return r.body; };

  const all = await get("/api/admin/submissions?sort=name&limit=100");
  assert.deepEqual(names(all.submissions), sorted);
  assert.deepEqual(all.submissions.slice(0, 2).map((s) => s.attempt), [2, 1], "в одного учня новіші спершу");
  // Сторінки продовжують одна одну.
  const pages = [1, 2, 3, 4].map((p) => get(`/api/admin/submissions?sort=name&limit=6&page=${p}`));
  assert.deepEqual((await Promise.all(pages)).flatMap((p) => p.submissions.map((s) => s.id)), all.submissions.map((s) => s.id));
  assert.equal((await get("/api/admin/submissions?limit=1")).submissions[0].student.name, "Яценко Іван", "без sort — спершу нові");

  assert.deepEqual(names((await get("/api/admin/submissions/finals")).rows), sorted);
  assert.deepEqual(names((await get("/api/admin/submissions/meta/students")).students), sorted);
  assert.deepEqual(names((await get("/api/admin/students")).students), sorted);
  assert.deepEqual(names((await get("/api/admin/submissions/reset/preview?max=1&grade=6")).submissions), sorted.slice(0, 10));
  const csv = (await admin.get("/api/admin/submissions/export.csv")).text.split("\r\n").slice(1).map((l) => ({ name: l.split(";")[0] }));
  assert.deepEqual(names(csv), sorted);

  await admin.post("/api/admin/submissions/reset").send({ ids: all.submissions.map((s) => s.id) });
  assert.deepEqual(names((await get("/api/admin/submissions/reset?sort=name&limit=100")).submissions), sorted);
});
