import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";
import { Submission, ResetSubmission } from "../src/models/index.js";
import { studyProgress } from "../src/services/arena.js";

let app;
let admin;
let school;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
  school = String((await defaultSchool())._id);
});
after(teardown);

async function makeTest(settings) {
  const q = await admin.post("/api/admin/questions").send({ subject: "health", text: "Мити руки?", options: [{ text: "так", correct: true }, { text: "ні" }] });
  const t = await admin.post("/api/admin/tests").send({ title: "Скидання", subject: "health", questions: [q.body.question._id], settings });
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: t.body.test._id, targets: { classes: [{ school, grade: 6 }] } });
  assert.equal(a.status, 201, a.text);
  return a.body.assignment._id;
}
async function attempt(agent, id, right) {
  const start = await agent.post(`/api/student/assignments/${id}/start`);
  if (start.status !== 200) return start.status;
  const at = start.body.attempt;
  const [q] = at.questions;
  if (right) await agent.put(`/api/student/attempts/${at.id}/answers`).send({ answers: { [q.id]: [q.options.find((o) => o.text === "так").id] } });
  return (await agent.post(`/api/student/attempts/${at.id}/submit`).send({})).body.attempt.mark;
}
const finalsOf = async (id) => (await admin.get(`/api/admin/submissions/finals?assignment=${id}`)).body.rows;
const mineOf = async (agent, id) => (await agent.get("/api/student/assignments")).body.assignments.find((x) => x.id === id);

test("скидання: помилкові спроби не рахуються, спроби повертаються, усе можна відновити", async () => {
  const id = await makeTest({ maxAttempts: 4, finalMark: "average" });
  const { agent, user } = await registerStudent(app, "pomylky6", 6);
  assert.deepEqual([await attempt(agent, id, false), await attempt(agent, id, false), await attempt(agent, id, false), await attempt(agent, id, true)], [1, 1, 1, 12]);
  assert.equal(await attempt(agent, id, true), 409, "спроби вичерпано");
  let [row] = await finalsOf(id);
  assert.equal(row.final.mark, 4);

  // Перегляд: лише оцінки не вище 1; без класу, учня чи завдання — відмова.
  assert.equal((await admin.get("/api/admin/submissions/reset/preview?max=1")).status, 400);
  const preview = (await admin.get(`/api/admin/submissions/reset/preview?max=1&assignment=${id}`)).body;
  assert.deepEqual([preview.total, preview.submissions.map((s) => s.mark)], [3, [1, 1, 1]]);

  const ids = preview.submissions.map((s) => s.id);
  assert.equal((await agent.post("/api/admin/submissions/reset").send({ ids })).status, 403);
  assert.equal((await admin.post("/api/admin/submissions/reset").send({ ids: [] })).status, 400);
  assert.equal((await admin.post("/api/admin/submissions/reset").send({ ids })).body.reset, 3);
  assert.equal((await admin.post("/api/admin/submissions/reset").send({ ids })).body.reset, 0);

  [row] = await finalsOf(id);
  assert.deepEqual([row.final.mark, row.attempts.length], [12, 1]);
  let mine = await mineOf(agent, id);
  assert.deepEqual([mine.final.mark, mine.attempts.length], [12, 1]);
  assert.equal((await agent.get("/api/student/results")).body.results.length, 1);
  assert.equal((await admin.get("/api/admin/students?grade=6")).body.students.find((s) => s.id === user.id).average, 12);

  // Учень знову має спроби; номери не збігаються з тими, що лишилися.
  assert.equal(await attempt(agent, id, true), 12);
  const list = (await admin.get(`/api/admin/submissions/reset?assignment=${id}`)).body;
  assert.equal(list.total, 3);
  assert.ok(list.submissions[0].resetAt && list.submissions[0].student.name);

  assert.equal((await admin.post("/api/admin/submissions/restore").send({ ids })).body.restored, 3);
  [row] = await finalsOf(id);
  assert.deepEqual(row.attempts.map((x) => [x.attempt, x.mark]), [[1, 1], [2, 1], [3, 1], [4, 12], [5, 12]]);
  assert.equal(await ResetSubmission.countDocuments(), 0);
  mine = await mineOf(agent, id);
  assert.equal(mine.attempts.length, 5);
  const raw = await Submission.findById(ids[0]).lean();
  assert.ok(!("resetAt" in raw) && raw.items.length === 1);
});

test("скинути все: завдання як нове; повернення після нової спроби не плутає номерів", async () => {
  const id = await makeTest({ maxAttempts: 2, finalMark: "last" });
  const { agent, user } = await registerStudent(app, "vsezanovo6", 6);
  await attempt(agent, id, true);
  await attempt(agent, id, false);
  const progress = async () => (await studyProgress(user.id)).filter((x) => x.assignment === id).map((x) => x.mark);
  assert.deepEqual(await progress(), [12]);
  const ids = (await finalsOf(id))[0].attempts.map((x) => x.id);
  await admin.post("/api/admin/submissions/reset").send({ ids });
  assert.equal((await finalsOf(id)).length, 0);
  assert.deepEqual(await progress(), []);
  const mine = await mineOf(agent, id);
  assert.deepEqual([mine.final, mine.attempts.length], [null, 0]);

  // Незавершену спробу скинути не можна, а повернення її не ламає.
  const open = (await agent.post(`/api/student/assignments/${id}/start`)).body.attempt;
  assert.equal((await admin.post("/api/admin/submissions/reset").send({ ids: [open.id] })).body.reset, 0);
  await admin.post("/api/admin/submissions/restore").send({ ids });
  assert.equal((await agent.post(`/api/student/attempts/${open.id}/submit`).send({})).body.attempt.mark, 1);
  assert.deepEqual((await finalsOf(id))[0].attempts.map((x) => [x.attempt, x.mark]), [[1, 12], [2, 1], [3, 1]]);
});

test("скинуті роботи зникають разом з учнем і завданням; ігри не скидаються", async () => {
  const id = await makeTest({});
  const one = await registerStudent(app, "vydalyty6", 6);
  const two = await registerStudent(app, "zalyshyty6", 6);
  await attempt(one.agent, id, false);
  await attempt(two.agent, id, false);
  const [first] = await Submission.find({ assignment: id, student: one.user.id }).lean();
  const { _id, ...rest } = first;
  const game = await Submission.collection.insertOne({ ...rest, kind: "play", attempt: 9 });
  const all = (await Submission.find({ assignment: id })).map((s) => String(s._id));
  assert.equal((await admin.post("/api/admin/submissions/reset").send({ ids: all })).body.reset, 2);
  assert.ok(await Submission.exists({ _id: game.insertedId }));
  await admin.delete(`/api/admin/students/${one.user.id}`);
  assert.equal(await ResetSubmission.countDocuments({ assignment: id }), 1);
  await admin.delete(`/api/admin/assignments/${id}`);
  assert.equal(await ResetSubmission.countDocuments({ assignment: id }), 0);
});
