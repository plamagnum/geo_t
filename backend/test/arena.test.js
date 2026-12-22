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
  assert.deepEqual((await request(app).get("/api/config")).body, { arena: "/arena/", codelab: null, games: "/games/" });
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

test("арена: запитання за золото — вибір учителем, класи, пауза після помилки, золото один раз", async () => {
  const mk = async (data) => (await admin.post("/api/admin/questions").send({ subject: "geography", ...data })).body.question;
  const single = await mk({ text: "Найбільше озеро світу?", options: [{ text: "Каспійське", correct: true }, { text: "Байкал" }, { text: "Світязь" }], explanation: "Каспійське море-озеро." });
  const text = await mk({ type: "text", text: "Столиця Польщі?", accepted: ["Варшава"] });
  const multi = await mk({ type: "multiple", text: "Материки в Південній півкулі повністю?", options: [{ text: "Австралія", correct: true }, { text: "Антарктида", correct: true }, { text: "Європа" }] });
  const order = await mk({ type: "order", text: "Від півночі на південь", options: [{ text: "Київ" }, { text: "Одеса" }] });
  const eleventh = await mk({ text: "Лише для 11 класу", options: [{ text: "так", correct: true }, { text: "ні" }] });

  const add = await admin.post("/api/admin/arena-questions").send({ ids: [single._id, text._id, multi._id, order._id], gold: 15 });
  assert.equal(add.status, 200, add.text);
  assert.deepEqual(add.body, { added: 3, skipped: 1 });
  assert.equal((await admin.post("/api/admin/arena-questions").send({ ids: [eleventh._id], gold: 50, grades: [11] })).body.added, 1);
  assert.equal((await admin.post("/api/admin/arena-questions").send({ ids: [single._id], gold: 0 })).status, 400);
  assert.equal((await admin.put(`/api/admin/arena-questions/${text._id}`).send({ gold: 20, grades: [8, 7, 8] })).body.arena.grades.join(), "7,8");

  const { agent, user } = await registerStudent(app, "quizzer", 7);
  const auth = (r) => r.set("Authorization", `Bearer ${SECRET}`);
  const base = `/api/internal/arena/quiz/${user.id}`;
  assert.equal((await agent.get(base)).status, 401);
  const first = await auth(request(app).get(base));
  assert.equal(first.status, 200, first.text);
  assert.equal(first.body.stats.total, 3); // order не підтримується, 11 клас — не для 7-го
  assert.equal(first.body.retryMinutes, 10);
  const q = first.body.question;
  assert.ok(q && !("correct" in (q.options[0] || {})) && !("accepted" in q) && !("explanation" in q));

  // Неправильна відповідь — пауза; повтор до кінця паузи не перевіряється навіть із правильною відповіддю.
  const right = (await auth(request(app).get(`${base}?skip=`))).body; // просто ще раз
  assert.ok(right.question);
  const answer = (id, value) => auth(request(app).post(`${base}/${id}`)).send({ answer: value });
  const wrong = await answer(single._id, [1]);
  assert.equal(wrong.body.status, "wrong");
  assert.ok(new Date(wrong.body.retryAt) > new Date(Date.now() + 9 * 60_000));
  assert.equal((await answer(single._id, [0])).body.status, "wait");
  // Паралельні спроби: перевіряється лише одна.
  const burst = await Promise.all([[0], [1]].map((v) => answer(multi._id, v)));
  assert.deepEqual(burst.map((r) => r.body.status).sort(), ["wait", "wrong"]);

  const ok = await answer(text._id, "  варшава ");
  assert.deepEqual({ status: ok.body.status, gold: ok.body.gold }, { status: "correct", gold: 20 });
  const again = await answer(text._id, "Варшава");
  assert.deepEqual({ status: again.body.status, gold: again.body.gold }, { status: "solved", gold: 20 });
  assert.equal((await answer(eleventh._id, [0])).status, 404);
  assert.equal((await answer("not-an-id", [0])).status, 404);

  // Пауза минула — можна відповісти знову; пояснення показується після правильної відповіді.
  const { ArenaAnswer } = await import("../src/models/index.js");
  await ArenaAnswer.updateOne({ student: user.id, question: single._id }, { $set: { retryAt: new Date(Date.now() - 1000) } });
  const solved = await answer(single._id, [0]);
  assert.equal(solved.body.status, "correct");
  assert.equal(solved.body.explanation, "Каспійське море-озеро.");

  const state = (await auth(request(app).get(base))).body;
  assert.deepEqual({ solved: state.stats.solved, waiting: state.stats.waiting, open: state.stats.open }, { solved: 2, waiting: 1, open: 0 });
  assert.equal(state.question, null);

  const list = (await admin.get("/api/admin/arena-questions")).body.questions;
  const row = list.find((x) => x._id === single._id);
  assert.deepEqual(row.stats, { tried: 1, solved: 1, wrong: 1, gold: 15 });

  // Прибрали з арени й повернули — золото вдруге не дадуть.
  assert.equal((await admin.delete(`/api/admin/arena-questions/${single._id}`)).status, 200);
  assert.equal((await answer(single._id, [0])).status, 404);
  await admin.post("/api/admin/arena-questions").send({ ids: [single._id], gold: 30 });
  assert.equal((await answer(single._id, [0])).body.status, "solved");

  // Вчитель і вимкнені учні запитань не отримують.
  const teacher = (await admin.get("/api/auth/me")).body.user;
  assert.equal((await auth(request(app).get(`/api/internal/arena/quiz/${teacher.id}`))).status, 403);
  await admin.delete(`/api/admin/students/${user.id}`);
  assert.equal(await ArenaAnswer.countDocuments({ student: user.id }), 0);
});
