import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { setup, teardown, agentFor, registerStudent, defaultSchool } from "./helpers.js";

let app;
let admin;
let school;
before(async () => {
  app = await setup();
  admin = await agentFor(app, "admin", "admin12345");
  school = String((await defaultSchool())._id);
});
after(teardown);

async function makeTest(settings, grade) {
  const mk = async (body) => {
    const r = await admin.post("/api/admin/questions").send({ subject: "health", ...body });
    assert.equal(r.status, 201, r.text);
    return r.body.question;
  };
  const single = await mk({ text: "Номер екстреної допомоги?", options: [{ text: "112", correct: true }, { text: "911" }, { text: "000" }] });
  const multi = await mk({ text: "Що зміцнює імунітет?", type: "multiple", options: [{ text: "овочі", correct: true }, { text: "зарядка", correct: true }, { text: "паління" }] });
  const text = await mk({ text: "Номер рятувальників?", accepted: ["101"] });
  const order = await mk({ text: "Порядок дій", type: "order", options: ["перше", "друге", "третє"] });
  const t = await admin.post("/api/admin/tests").send({ title: `Миттєва ${Math.random()}`, subject: "health", questions: [single, multi, text, order].map((q) => q._id), settings });
  assert.equal(t.status, 201, t.text);
  const a = await admin.post("/api/admin/assignments").send({ kind: "test", test: t.body.test._id, targets: { classes: [{ school, grade }] } });
  assert.equal(a.status, 201, a.text);
  return { test: t.body.test, assignment: a.body.assignment, single, multi, text, order };
}

test("миттєва перевірка: зелений / червоний одразу, змінити відповідь не можна", async () => {
  const { test: t, assignment, single, multi, text, order } = await makeTest({}, 8);
  assert.equal(t.settings.instantFeedback, true);
  const { agent: student } = await registerStudent(app, "mytt8", 8);
  const start = await student.post(`/api/student/assignments/${assignment._id}/start`);
  const at = start.body.attempt;
  assert.equal(at.instantFeedback, true);
  const view = (id) => at.questions.find((q) => q.id === id);
  // Правильних відповідей до перевірки немає; вибір і текст позначено як «миттєві», упорядкування — ні.
  assert.ok(!JSON.stringify(at.questions).includes('"correct"'));
  assert.equal(view(single._id).instant, true);
  assert.equal(view(text._id).instant, true);
  assert.equal(view(order._id).instant, undefined);

  const idOf = (q, label) => view(q._id).options.find((o) => o.text === label).id;
  const check = (question, answer) => student.post(`/api/student/attempts/${at.id}/check`).send({ question, answer });

  // Неправильна відповідь: обраний варіант — неправильний, правильний позначено.
  const wrong = await check(single._id, [idOf(single, "911")]);
  assert.equal(wrong.status, 200, wrong.text);
  assert.equal(wrong.body.question.correct, false);
  assert.equal(wrong.body.question.locked, true);
  assert.equal(wrong.body.question.options.find((o) => o.text === "112").correct, true);
  assert.equal(wrong.body.question.options.find((o) => o.text === "911").correct, false);
  // Повторна перевірка з правильною відповіддю нічого не змінює.
  const again = await check(single._id, [idOf(single, "112")]);
  assert.equal(again.body.question.correct, false);
  assert.deepEqual(again.body.question.selected, [idOf(single, "911")]);
  // Автозбереження теж не змінює заблоковану відповідь.
  await student.put(`/api/student/attempts/${at.id}/answers`).send({ answers: { [single._id]: [idOf(single, "112")] } });

  // Кілька правильних і текстова відповідь.
  const m = await check(multi._id, [idOf(multi, "овочі"), idOf(multi, "зарядка")]);
  assert.equal(m.body.question.correct, true);
  assert.equal((await check(text._id, "")).status, 400);
  const tx = await check(text._id, " 101 ");
  assert.equal(tx.body.question.correct, true);
  assert.deepEqual(tx.body.question.accepted, ["101"]);
  // Упорядкування перевіряється лише після здачі.
  assert.equal((await check(order._id, [0, 1, 2])).status, 400);

  // Після перезавантаження сторінки перевірені запитання залишаються підсвіченими.
  const reload = (await student.get(`/api/student/attempts/${at.id}`)).body.attempt;
  const s = reload.questions.find((q) => q.id === single._id);
  assert.equal(s.locked, true);
  assert.equal(s.correct, false);
  assert.ok(!reload.questions.find((q) => q.id === order._id).options.some((o) => "correct" in o));

  const done = await student.post(`/api/student/attempts/${at.id}/submit`).send({ answers: { [single._id]: [idOf(single, "112")], [order._id]: [0, 1, 2] } });
  assert.equal(done.status, 200, done.text);
  // 0 (одна відповідь) + 1 + 1 + 1 (порядок) = 3 з 4.
  assert.equal(done.body.attempt.score, 3);
  assert.equal(done.body.attempt.maxScore, 4);
  assert.equal((await check(multi._id, [0])).status, 409);
});

test("миттєву перевірку можна вимкнути; без показу результату вона не діє", async () => {
  for (const [settings, grade] of [[{ instantFeedback: false }, 10], [{ showResults: "none" }, 11]]) {
    const { assignment, single } = await makeTest(settings, grade);
    const { agent: student } = await registerStudent(app, `nofb${grade}`, grade);
    const at = (await student.post(`/api/student/assignments/${assignment._id}/start`)).body.attempt;
    assert.equal(at.instantFeedback, false);
    assert.equal(at.questions.find((q) => q.id === single._id).instant, undefined);
    assert.equal((await student.post(`/api/student/attempts/${at.id}/check`).send({ question: single._id, answer: [0] })).status, 400);
  }
});
