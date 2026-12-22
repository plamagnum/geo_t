// Завдання-ігри модуля games/: видача, спроби, оцінка, розбір, прибирання.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import request from "supertest";
import { migrate } from "../src/seed.js";
import { Assignment, Submission } from "../src/models/index.js";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";

const GAMES = [
  { key: "volcano", title: "Вулкан", icon: "🌋", subject: "geography", graded: true },
  { key: "kepler9", title: "Кеплер", icon: "🛰", subject: "", graded: false }
];
const runs = new Map();
const deleted = [];
let down = false;
const games = http.createServer((req, res) => {
  const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    if (down) return send(500, { error: "зламалося" });
    const body = raw ? JSON.parse(raw) : null;
    if (req.url === "/games") return send(200, { games: GAMES });
    if (req.url === "/runs") {
      if (!runs.has(body.ref)) runs.set(body.ref, { id: `run${runs.size + 1}`, status: "playing", user: body.user, game: body.game, result: null });
      return send(200, { id: runs.get(body.ref).id, status: runs.get(body.ref).status });
    }
    if (req.url === "/runs/delete") { deleted.push(body); return send(200, { deleted: 1 }); }
    if (req.url.startsWith("/best/")) return send(200, { best: [{ game: "volcano", title: "Вулкан", subject: "geography", percent: 90, at: new Date() }] });
    const run = runs.get(req.url.split("/").pop());
    return run ? send(200, run) : send(404, { error: "немає" });
  });
});

let app; let admin; let school;
before(async () => {
  await new Promise((ok) => { games.listen(39117, "127.0.0.1", ok); });
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
  school = String((await defaultSchool())._id);
});
after(async () => { games.closeAllConnections(); games.close(); await teardown(); });

const finish = (ref, right, total = 10) => Object.assign(runs.get(ref), {
  status: "finished", finishedAt: new Date(),
  result: { percent: right * 100 / total, right, total, ending: "Усі встигли", kind: "win", answers: [{ scene: "a", question: "Чому?", picked: "Бо", correct: "Бо", right: true, why: "Так" }] }
});
const notify = (submission) => request(app).post("/api/internal/games/finished").send({ submission });
const lastRef = () => [...runs.keys()].at(-1);
const assign = (body = {}) => admin.post("/api/admin/assignments").send({ kind: "play", play: { game: "volcano", attempts: 2 }, targets: { classes: [{ school, grade: 6 }] }, ...body });

test("гра як завдання: спроби, оцінка за результатом, розбір", async () => {
  const { agent } = await registerStudent(app, "play6", 6, { classLetter: "А" });
  const created = await assign();
  assert.equal(created.status, 201, created.text);
  const a = created.body.assignment;
  assert.deepEqual([a.subject, a.play.title, a.play.icon, a.play.finalMark], ["geography", "Вулкан", "🌋", "best"]);

  const listed = (await agent.get("/api/student/assignments")).body.assignments.find((x) => x.id === a._id);
  assert.deepEqual([listed.title, listed.play.attempts, listed.attempts.length], ["Вулкан", 2, 0]);

  const first = await agent.post(`/api/student/assignments/${a._id}/play`);
  assert.equal(first.status, 200, first.text);
  assert.match(first.body.url, /^\/games\/#\/run\/run\d+$/);
  const ref = lastRef();
  assert.equal(runs.get(ref).user.name, "Учень play6");
  assert.equal((await agent.post(`/api/student/assignments/${a._id}/play`)).body.url, first.body.url, "незавершена спроба продовжується");

  // Повідомлення про гру, яку ще не закінчено, оцінки не дає — хто б його не надіслав.
  assert.deepEqual((await notify(ref)).body, { mark: null });
  finish(ref, 8);
  assert.deepEqual((await notify(ref)).body, { mark: 10 });
  finish(ref, 1);
  assert.deepEqual((await notify(ref)).body, { mark: 10 }, "оцінка ставиться один раз");

  const review = (await agent.get(`/api/student/plays/${ref}`)).body;
  assert.deepEqual([review.title, review.submission.mark, review.play.ending, review.play.answers.length], ["Вулкан", 10, "Усі встигли", 1]);
  const other = (await registerStudent(app, "play6b", 6)).agent;
  assert.equal((await other.get(`/api/student/plays/${ref}`)).status, 404);

  // Друга спроба: модуль закінчив гру, але сповістити не зміг — оцінка підтягується, коли учень повертається.
  await agent.post(`/api/student/assignments/${a._id}/play`);
  finish(lastRef(), 10);
  await agent.post(`/api/student/assignments/${a._id}/play`);
  const after2 = (await agent.get("/api/student/assignments")).body.assignments.find((x) => x.id === a._id);
  assert.deepEqual([after2.attempts.map((s) => s.mark), after2.final.mark, after2.final.mode], [[10, 12], 12, "best"]);
  assert.equal((await agent.post(`/api/student/assignments/${a._id}/play`)).status, 409);

  const sub = (await admin.get(`/api/admin/submissions/${ref}`)).body.submission;
  assert.deepEqual([sub.kind, sub.score, sub.maxScore, sub.play.answers[0].why, sub.assignment.title], ["play", 8, 10, "Так", "Вулкан"]);
  assert.match((await admin.get("/api/admin/submissions/export.csv")).text, /гра/);

  // Арена бачить оцінку за завдання й половинну нагороду за вільну гру.
  const me = (await agent.get("/api/auth/me")).body.user;
  const progress = (await request(app).get(`/api/internal/arena/progress/${me.id}`).set("Authorization", `Bearer ${process.env.ARENA_SHARED_SECRET}`)).body.results;
  assert.deepEqual(progress.map((r) => [r.title, r.mark, r.scale]).sort(), [["Вулкан", 12, undefined], ["Гра «Вулкан» (вільна)", 11, 0.5]].sort());

  await admin.delete(`/api/admin/submissions/${ref}`);
  assert.deepEqual(deleted.at(-1), { refs: [ref] });
  const retry = await agent.post(`/api/student/assignments/${a._id}/play`);
  assert.equal(retry.status, 200, "після видалення роботи спроба повертається");
  assert.equal((await admin.put(`/api/admin/assignments/${a._id}`).send({ ...a, play: { game: "volcano", attempts: 5, finalMark: "last" }, title: "Інша назва" })).status, 200);
  await admin.delete(`/api/admin/assignments/${a._id}`);
  assert.equal(deleted.at(-1).refs.length, 2);
});

test("завдання без терміну здачі справді без терміну (і старі виправляються під час запуску)", async () => {
  const made = await assign({ availableFrom: null, dueAt: null });
  assert.equal(made.body.assignment.dueAt, null);
  assert.ok(new Date(made.body.assignment.availableFrom) > new Date("2020-01-01"));
  const { user } = await registerStudent(app, "epoch6", 6);
  await Assignment.updateOne({ _id: made.body.assignment._id }, { $set: { dueAt: new Date(0) } });
  const sub = await Submission.create({ assignment: made.body.assignment._id, kind: "play", student: user.id, status: "checked", late: true });
  await migrate();
  assert.equal((await Assignment.findById(made.body.assignment._id)).dueAt, null);
  assert.equal((await Submission.findById(sub._id)).late, false);
  await admin.delete(`/api/admin/assignments/${made.body.assignment._id}`);
});

test("гру без оцінки чи невідому видати не можна; недоступний модуль не лишає порожньої роботи", async () => {
  assert.equal((await assign({ play: { game: "kepler9" } })).status, 400);
  assert.equal((await assign({ play: { game: "nope" } })).status, 400);
  assert.equal((await assign({ play: null })).status, 400);
  assert.equal((await notify("не-id")).status, 404);
  assert.equal((await notify("64b000000000000000000000")).status, 404);

  const a = (await assign()).body.assignment;
  const { agent } = await registerStudent(app, "play6c", 6);
  down = true;
  assert.equal((await agent.post(`/api/student/assignments/${a._id}/play`)).status, 502);
  // Терміни й класи можна міняти, навіть коли модуль ігор не відповідає.
  assert.equal((await admin.put(`/api/admin/assignments/${a._id}`).send({ ...a, note: "до п'ятниці" })).status, 200);
  down = false;
  assert.equal((await agent.get("/api/student/assignments")).body.assignments.find((x) => x.id === a._id).attempts.length, 0);
});
