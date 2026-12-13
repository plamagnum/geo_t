import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import jwt from "jsonwebtoken";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";

let app;
let admin;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
});
after(teardown);

const SECRET = process.env.ARENA_SHARED_SECRET;

async function assignmentWith(showResults, school) {
  const t = await admin.post("/api/admin/tests").send({ title: `Тест (${showResults})`, grade: 7, questions: [question], settings: { showResults, maxAttempts: 2 } });
  assert.equal(t.status, 201, t.text);
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: t.body.test._id, targets: { classes: [{ school, grade: 7 }] } });
  assert.equal(a.status, 201, a.text);
  return a.body.assignment;
}
let question;

async function pass(agent, assignment, answer) {
  const start = await agent.post(`/api/student/assignments/${assignment._id}/start`);
  assert.equal(start.status, 200, start.text);
  const { id, questions } = start.body.attempt;
  await agent.put(`/api/student/attempts/${id}/answers`).send({ answers: { [questions[0].id]: [answer] } });
  return (await agent.post(`/api/student/attempts/${id}/submit`).send({})).body.attempt;
}

test("арена: квиток для входу, внутрішній API з найкращими оцінками", async () => {
  assert.deepEqual((await request(app).get("/api/config")).body, { arena: "/arena/" });
  assert.equal((await request(app).post("/api/arena/ticket")).status, 401);

  const school = String((await defaultSchool())._id);
  const { agent, user } = await registerStudent(app, "hero7", 7, { classLetter: "А" });

  // Квиток: підписаний спільним секретом, лише для арени, живе 60 секунд.
  const ticketRes = await agent.post("/api/arena/ticket");
  assert.equal(ticketRes.status, 200);
  assert.match(ticketRes.body.url, /^\/arena\/#sso=/);
  const ticket = decodeURIComponent(ticketRes.body.url.split("#sso=")[1]);
  const payload = jwt.verify(ticket, SECRET, { audience: "arena", issuer: "geo" });
  assert.equal(payload.sub, String(user.id));
  assert.equal(payload.login, "hero7");
  assert.equal(payload.role, "student");
  assert.equal(payload.classLetter, "А");
  assert.equal(payload.exp - payload.iat, 60);
  assert.ok(payload.jti);
  assert.throws(() => jwt.verify(ticket, "інший секрет інший секрет інший секрет", { audience: "arena" }));
  assert.equal((await admin.post("/api/arena/ticket")).body.url.startsWith("/arena/#sso="), true);

  // Оцінки: найкраща з двох спроб; тест із прихованими результатами не враховується.
  const imported = await admin.post("/api/admin/questions/import").send({ data: { questions: [{ text: "Столиця України?", options: ["Київ", "Львів", "Одеса"], answer: 0 }] } });
  assert.equal(imported.status, 201, imported.text);
  question = (await admin.get("/api/admin/questions?limit=10")).body.questions[0]._id;
  const visible = await assignmentWith("score", school);
  const hidden = await assignmentWith("none", school);
  const options = (await agent.post(`/api/student/assignments/${visible._id}/start`)).body.attempt.questions[0].options;
  const right = options.find((o) => o.text === "Київ").id;
  const wrong = options.find((o) => o.text === "Львів").id;
  await agent.post(`/api/student/attempts/${(await agent.post(`/api/student/assignments/${visible._id}/start`)).body.attempt.id}/submit`).send({});
  const best = await pass(agent, visible, right);
  assert.equal(best.mark, 12);
  await pass(agent, hidden, wrong);

  const url = `/api/internal/arena/progress/${user.id}`;
  assert.equal((await request(app).get(url)).status, 401);
  assert.equal((await request(app).get(url).set("Authorization", "Bearer wrong-secret-wrong-secret-wrong-secret")).status, 401);
  // Кука учня чи вчителя не відкриває внутрішній API.
  assert.equal((await agent.get(url)).status, 401);
  assert.equal((await admin.get(url)).status, 401);
  const progress = await request(app).get(url).set("Authorization", `Bearer ${SECRET}`);
  assert.equal(progress.status, 200);
  assert.deepEqual(progress.body.user, { id: String(user.id), role: "student", active: true });
  assert.equal(progress.body.results.length, 1);
  assert.equal(progress.body.results[0].assignment, String(visible._id));
  assert.equal(progress.body.results[0].mark, 12);

  // Вимкнений учень: квиток не видається, API повідомляє active: false.
  await admin.put(`/api/admin/students/${user.id}`).send({ active: false });
  assert.equal((await agent.post("/api/arena/ticket")).status, 401);
  assert.equal((await request(app).get(url).set("Authorization", `Bearer ${SECRET}`)).body.user.active, false);
});
