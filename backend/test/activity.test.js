import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";
import { Activity, Submission } from "../src/models/index.js";
import { cleanupActivity } from "../src/services/activity.js";

let app;
let admin;
let school;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
  school = String((await defaultSchool())._id);
});
after(teardown);

const PHONE = "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const from = (req, ip, ua) => req.set("X-Forwarded-For", ip).set("User-Agent", ua);
const wait = () => new Promise((r) => setTimeout(r, 50)); // журнал пишеться без очікування

test("журнал: входи, невдалі спроби, тест із двох пристроїв, зведення за IP, очищення", async () => {
  const { user } = await registerStudent(app, "devices8", 8);
  const pc = request.agent(app);
  const phone = request.agent(app);
  assert.equal((await from(pc.post("/api/auth/login"), "10.0.0.5", PC).send({ login: "devices8", password: "wrong-pass" })).status, 401);
  assert.equal((await from(pc.post("/api/auth/login"), "10.0.0.5", PC).send({ login: "nobody", password: "x" })).status, 401);
  assert.equal((await from(pc.post("/api/auth/login"), "10.0.0.5", PC).send({ login: "devices8", password: "secret12" })).status, 200);
  assert.equal((await from(phone.post("/api/auth/login"), "172.16.9.9", PHONE).send({ login: "devices8", password: "secret12" })).status, 200);

  const q = (await admin.post("/api/admin/questions").send({ text: "2+2?", options: [{ text: "4", correct: true }, { text: "5" }] })).body.question;
  const t = (await admin.post("/api/admin/tests").send({ title: "Пристрої", grade: 8, questions: [q._id] })).body.test;
  const a = (await admin.post("/api/admin/assignments").send({ kind: "test", test: t._id, targets: { classes: [{ school, grade: 8 }] } })).body.assignment;

  const start = await from(pc.post(`/api/student/assignments/${a._id}/start`), "10.0.0.5", PC);
  assert.equal(start.status, 200, start.text);
  const attempt = start.body.attempt;
  await from(pc.put(`/api/student/attempts/${attempt.id}/answers`), "10.0.0.5", PC).send({ answers: { [attempt.questions[0].id]: [0] } });
  await from(pc.put(`/api/student/attempts/${attempt.id}/answers`), "10.0.0.5", PC).send({ answers: { [attempt.questions[0].id]: [1] } });
  // Той самий тест відкрили з телефона й здали звідти.
  await from(phone.post(`/api/student/assignments/${a._id}/start`), "172.16.9.9", PHONE);
  assert.equal((await from(phone.post(`/api/student/attempts/${attempt.id}/submit`), "172.16.9.9", PHONE).send({})).status, 200);
  await wait();

  const sub = await Submission.findById(attempt.id).lean();
  assert.equal(sub.clients.length, 2);
  assert.deepEqual(sub.clients.map((c) => [c.ip, c.hits]), [["10.0.0.5", 3], ["172.16.9.9", 2]]);

  // Учитель: список робіт із кількістю пристроїв, подробиці роботи, CSV.
  const list = (await admin.get(`/api/admin/submissions?student=${user.id}`)).body.submissions;
  assert.deepEqual({ devices: list[0].devices, ips: list[0].ips }, { devices: 2, ips: 2 });
  assert.equal((await admin.get(`/api/admin/submissions/${attempt.id}`)).body.submission.clients[1].ua, PHONE);
  assert.match((await admin.get(`/api/admin/submissions/export.csv?student=${user.id}`)).text, /10\.0\.0\.5, 172\.16\.9\.9;2/);

  // Журнал учня, фільтри, учень не має доступу.
  const log = (await admin.get(`/api/admin/activity?student=${user.id}`)).body;
  const actions = log.rows.map((r) => r.action);
  for (const action of ["register", "login_failed", "login", "test_start", "test_submit"]) assert.ok(actions.includes(action), action);
  assert.equal(log.retentionDays, 180);
  assert.equal(log.rows.find((r) => r.action === "test_start").title, "Пристрої");
  const failed = (await admin.get("/api/admin/activity?action=login_failed")).body.rows;
  assert.deepEqual(failed.map((r) => r.login).sort(), ["devices8", "nobody"]);
  assert.equal((await admin.get("/api/admin/activity?ip=172.16.")).body.rows.every((r) => r.ip.startsWith("172.16.")), true);
  assert.equal((await pc.get("/api/admin/activity")).status, 403);

  const ips = (await admin.get("/api/admin/activity/ips")).body.ips;
  const home = ips.find((r) => r.ip === "10.0.0.5");
  assert.equal(home.failed, 2);
  assert.equal(home.users[0].login, "devices8");
  const mine = (await admin.get(`/api/admin/activity/user/${user.id}`)).body;
  assert.ok(mine.ips.some((r) => r.ip === "172.16.9.9") && mine.uas.some((r) => r.ua === PHONE));

  // Старі записи видаляються, відомості про пристрої в старих роботах — теж.
  await Activity.updateMany({}, { $set: { createdAt: new Date(Date.now() - 200 * 86400_000) } });
  await Submission.updateOne({ _id: attempt.id }, { $set: { "clients.$[].lastAt": new Date(Date.now() - 200 * 86400_000) } });
  const cleaned = await cleanupActivity(180);
  assert.ok(cleaned.logs >= 7);
  assert.equal(cleaned.submissions, 1);
  assert.equal((await Submission.findById(attempt.id).lean()).clients, undefined);
});
