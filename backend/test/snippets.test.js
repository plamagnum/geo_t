import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";
import { Snippet, Activity } from "../src/models/index.js";

let app;
let admin;
let school;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
  school = String((await defaultSchool())._id);
});
after(teardown);

const wait = () => new Promise((r) => setTimeout(r, 80));
const html1 = "<!DOCTYPE html>\n<html>\n<body>\n  <h1>Привіт</h1>\n</body>\n</html>";
const html2 = "<!DOCTYPE html>\n<html>\n<head><link rel=\"stylesheet\" href=\"style.css\"></head>\n<body>\n  <h1>Привіт</h1>\n</body>\n</html>";
const lesson = {
  title: "Сторінка про себе",
  description: "Скопіюйте те, що не встигли",
  steps: [
    { title: "Каркас", files: [{ name: "index.html", lang: "html", content: html1 }] },
    { title: "Стилі", note: "додаємо CSS", files: [{ name: "index.html", lang: "html", content: html2 }, { name: "style.css", lang: "css", content: "h1 { color: teal; }" }] },
    { title: "Скрипт", files: [{ name: "main.py", lang: "python", content: "print('hi')" }] }
  ]
};

test("код для уроку: створення, кроки, доступ лише після входу, адресати, термін, перегляди", async () => {
  // Перевірка даних.
  assert.equal((await admin.post("/api/admin/snippets").send({ ...lesson, steps: [] })).status, 400);
  assert.equal((await admin.post("/api/admin/snippets").send({ ...lesson, steps: [{ files: [{ name: "a/b.js", content: "" }] }] })).status, 400);
  assert.equal((await admin.post("/api/admin/snippets").send({ ...lesson, steps: [{ files: [{ name: "a.js" }, { name: "A.js" }] }] })).status, 400);
  assert.equal((await admin.post("/api/admin/snippets").send({ ...lesson, access: "targets" })).status, 400);

  const created = await admin.post("/api/admin/snippets").send(lesson);
  assert.equal(created.status, 201, created.text);
  const s = created.body;
  assert.match(s.code, /^[2-9A-HJKMNP-Z]{4}$/);
  assert.equal(s.openSteps, 1);
  const days = (new Date(s.expiresAt) - Date.now()) / 86400_000;
  assert.ok(days > 29.9 && days < 30.1, `термін ${days}`);

  // Без входу — ні.
  assert.equal((await request(app).get(`/api/snippets/${s.code}`)).status, 401);

  const { agent: kid, user } = await registerStudent(app, "coder7", 7, { classLetter: "А" });
  const view = await kid.get(`/api/snippets/${s.code.toLowerCase()}`);
  assert.equal(view.status, 200, view.text);
  assert.equal(view.body.totalSteps, 3);
  assert.equal(view.body.steps.length, 1);
  assert.equal(view.body.teacher, false);
  assert.equal(view.body.steps[0].files[0].content, html1);
  assert.equal((await kid.get("/api/snippets/ZZZZ")).status, 404);
  // Учень не бачить керування.
  assert.equal((await kid.get("/api/admin/snippets")).status, 403);

  // Учитель бачить усі кроки, відкриває наступний.
  const teacherView = (await admin.get(`/api/snippets/${s.code}`)).body;
  assert.deepEqual(teacherView.steps.map((x) => x.open), [true, false, false]);
  assert.equal((await admin.patch(`/api/admin/snippets/${s.id}`).send({ openSteps: 2 })).body.openSteps, 2);
  assert.equal((await admin.patch(`/api/admin/snippets/${s.id}`).send({ openSteps: 99 })).body.openSteps, 3);
  await admin.patch(`/api/admin/snippets/${s.id}`).send({ openSteps: 2 });
  const view2 = (await kid.get(`/api/snippets/${s.code}`)).body;
  assert.equal(view2.steps.length, 2);
  assert.equal(view2.steps[1].files[1].name, "style.css");

  // Перегляди: повторне відкриття протягом 10 хвилин не рахується.
  await wait();
  assert.equal(await Activity.countDocuments({ action: "snippet", user: user.id }), 1);
  assert.equal((await Snippet.findById(s.id)).views, 1);
  const views = (await admin.get(`/api/admin/snippets/${s.id}/views`)).body.items;
  assert.equal(views.length, 1);
  assert.equal(views[0].user.login, "coder7");

  // Закрито вчителем.
  await admin.patch(`/api/admin/snippets/${s.id}`).send({ active: false });
  const closed = await kid.get(`/api/snippets/${s.code}`);
  assert.equal(closed.status, 403);
  assert.match(closed.body.error, /закрив/);
  await admin.patch(`/api/admin/snippets/${s.id}`).send({ active: true });

  // Термін минув — 410; продовження на 30 днів.
  await Snippet.updateOne({ _id: s.id }, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal((await kid.get(`/api/snippets/${s.code}`)).status, 410);
  assert.equal((await admin.get(`/api/snippets/${s.code}`)).status, 200);
  const extended = (await admin.patch(`/api/admin/snippets/${s.id}`).send({ extendDays: 30 })).body;
  assert.ok(new Date(extended.expiresAt) > new Date(Date.now() + 29 * 86400_000));
  assert.equal((await kid.get(`/api/snippets/${s.code}`)).status, 200);

  // Лише для 7-Б: учень 7-А не бачить; для 7 класу (всі букви) — бачить і має його в списку.
  const put = await admin.put(`/api/admin/snippets/${s.id}`).send({ ...lesson, openSteps: 2, access: "targets", targets: { classes: [{ school, grade: 7, letter: "б" }] } });
  assert.equal(put.status, 200, put.text);
  assert.equal(put.body.code, s.code);
  assert.equal(put.body.openSteps, 2);
  assert.equal((await kid.get(`/api/snippets/${s.code}`)).status, 403);
  assert.equal((await kid.get("/api/snippets")).body.items.length, 0);
  await admin.put(`/api/admin/snippets/${s.id}`).send({ ...lesson, access: "targets", targets: { classes: [{ school, grade: 7 }, { school, grade: 7, letter: "А" }] } });
  assert.equal((await Snippet.findById(s.id)).targets.classes.length, 1);
  assert.equal((await kid.get(`/api/snippets/${s.code}`)).status, 200);
  assert.deepEqual((await kid.get("/api/snippets")).body.items.map((x) => x.code), [s.code]);

  // Копія: новий код, крок 1, той самий вміст.
  const copy = (await admin.post(`/api/admin/snippets/${s.id}/copy`)).body;
  assert.notEqual(copy.code, s.code);
  assert.equal(copy.openSteps, 1);
  assert.match(copy.title, /копія/);
  assert.equal(copy.steps[2].files[0].content, "print('hi')");

  // Список у вчителя, пошук за кодом.
  const list = (await admin.get(`/api/admin/snippets?q=${s.code}`)).body;
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].steps, 3);

  // Великий урок (понад 1 МБ) приймається.
  const big = "x".repeat(150_000);
  const large = await admin.post("/api/admin/snippets").send({ title: "Великий", steps: Array.from({ length: 8 }, () => ({ files: [{ name: "a.txt", content: big }] })) });
  assert.equal(large.status, 201, large.text);

  // Видалення.
  assert.equal((await admin.delete(`/api/admin/snippets/${copy.id}`)).status, 200);
  assert.equal((await admin.get(`/api/admin/snippets/${copy.id}`)).status, 404);
});
