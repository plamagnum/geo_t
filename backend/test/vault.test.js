import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import bcrypt from "bcryptjs";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";
import { User } from "../src/models/index.js";

let app;
let admin;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
});
after(teardown);

const PHRASE = "зелені карпати 2061";
const copies = (login) => User.findOne({ login }).select("+passwordEnc +passwordSealed").lean();

test("сейф паролів: створення, перенесення копій, майстер-фраза, блокування, видалення", async () => {
  // Без сейфа — простий режим, як і раніше.
  const { user: first } = await registerStudent(app, "vault1", 7);
  const simple = await admin.get(`/api/admin/students/${first.id}/password`);
  assert.deepEqual(simple.body, { vault: false, password: "secret12" });
  assert.equal((await admin.get("/api/admin/vault")).body.configured, false);

  // Створення: перевірка фрази, перенесення наявних копій у сейф.
  assert.equal((await admin.post("/api/admin/vault/create").send({ phrase: "коротка", confirm: "коротка" })).status, 400);
  assert.equal((await admin.post("/api/admin/vault/create").send({ phrase: PHRASE, confirm: PHRASE + "!" })).status, 400);
  const created = await admin.post("/api/admin/vault/create").send({ phrase: PHRASE, confirm: PHRASE });
  assert.equal(created.status, 201);
  assert.equal(created.body.moved, 1);
  assert.equal((await admin.post("/api/admin/vault/create").send({ phrase: PHRASE, confirm: PHRASE })).status, 409);
  const moved = await copies("vault1");
  assert.equal(moved.passwordEnc, undefined);
  assert.ok(moved.passwordSealed && !moved.passwordSealed.includes("secret12"));
  // Без фрази пароль більше не віддається.
  assert.deepEqual((await admin.get(`/api/admin/students/${first.id}/password`)).body, { vault: true, password: null, stored: true });

  // Нова реєстрація — одразу в сейф; учень без копії отримує її під час входу.
  const { user: second } = await registerStudent(app, "vault2", 8, { classLetter: "Б" });
  assert.ok((await copies("vault2")).passwordSealed);
  await User.create({ name: "Учень Старий", login: "vault3", passwordHash: await bcrypt.hash("oldpass1", 10), role: "student", school: (await defaultSchool())._id, grade: 7 });
  assert.equal((await request(app).post("/api/auth/login").send({ login: "vault3", password: "oldpass1" })).status, 200);
  assert.ok((await copies("vault3")).passwordSealed);
  // Учитель зберігає копію при зміні пароля учневі.
  assert.equal((await admin.post(`/api/admin/students/${first.id}/password`).send({ password: "newpass7" })).status, 200);

  // Відкриття: невірна фраза — 403; вірна — паролі; фільтри за учнем і класом.
  assert.equal((await admin.post("/api/admin/vault/unlock").send({ phrase: "не та фраза зовсім" })).status, 403);
  const all = await admin.post("/api/admin/vault/unlock").send({ phrase: PHRASE });
  assert.equal(all.status, 200);
  assert.equal(all.headers["cache-control"], "no-store");
  const byLogin = Object.fromEntries(all.body.students.map((s) => [s.login, s.password]));
  assert.deepEqual(byLogin, { vault1: "newpass7", vault2: "secret12", vault3: "oldpass1" });
  const one = await admin.post("/api/admin/vault/unlock").send({ phrase: PHRASE, student: second.id });
  assert.deepEqual(one.body.students.map((s) => s.login), ["vault2"]);
  const cls = await admin.post("/api/admin/vault/unlock").send({ phrase: PHRASE, grade: 8, classLetter: "б" });
  assert.deepEqual(cls.body.students.map((s) => s.login), ["vault2"]);

  // Учень не має доступу до сейфа; учитель не зберігає власних копій.
  const { agent: student } = await registerStudent(app, "vault4", 9);
  assert.equal((await student.post("/api/admin/vault/unlock").send({ phrase: PHRASE })).status, 403);
  const teacher = await copies("admin");
  assert.equal(teacher.passwordEnc, undefined);
  assert.equal(teacher.passwordSealed, undefined);

  // Зміна фрази: стара перестає працювати, паролі ті самі.
  const NEXT = "нова довга фраза 47";
  assert.equal((await admin.post("/api/admin/vault/change").send({ old: "не та фраза зовсім", phrase: NEXT, confirm: NEXT })).status, 403);
  assert.equal((await admin.post("/api/admin/vault/change").send({ old: PHRASE, phrase: NEXT, confirm: NEXT })).status, 200);
  assert.equal((await admin.post("/api/admin/vault/unlock").send({ phrase: PHRASE })).status, 403);
  const again = await admin.post("/api/admin/vault/unlock").send({ phrase: NEXT, student: second.id });
  assert.equal(again.body.students[0].password, "secret12");

  // П'ять невдалих спроб — блокування на 5 хвилин, навіть для вірної фрази.
  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await admin.post("/api/admin/vault/unlock").send({ phrase: `помилка номер ${i}` })).status);
  assert.deepEqual(statuses, [403, 403, 403, 403, 429]);
  assert.equal((await admin.post("/api/admin/vault/unlock").send({ phrase: NEXT })).status, 429);
  assert.ok((await admin.get("/api/admin/vault")).body.lockedFor > 0);

  // Видалення (фразу забуто): копії стираються, далі — простий режим.
  assert.equal((await admin.post("/api/admin/vault/destroy").send({ confirm: "так" })).status, 400);
  assert.equal((await admin.post("/api/admin/vault/destroy").send({ confirm: "ВИДАЛИТИ" })).status, 200);
  const state = (await admin.get("/api/admin/vault")).body;
  assert.equal(state.configured, false);
  assert.equal(state.sealed, 0);
  assert.equal((await copies("vault2")).passwordSealed, undefined);
  await admin.post(`/api/admin/students/${second.id}/password`).send({ password: "plain123" });
  assert.deepEqual((await admin.get(`/api/admin/students/${second.id}/password`)).body, { vault: false, password: "plain123" });
});
